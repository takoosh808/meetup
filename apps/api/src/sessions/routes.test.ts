import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../index";
import { ensureSchema, pool } from "../db";
import { rollRecurringSessions } from "./repository";

const app = createApp();
const testEmail = `test-sessions-${Date.now()}@example.com`;
let token = "";
let sessionId = "";

beforeAll(async () => {
  await ensureSchema();
  const signup = await request(app).post("/auth/signup").send({
    email: testEmail,
    password: "supersecret123",
    displayName: "Session Host",
  });
  token = signup.body.token;
});

afterAll(async () => {
  await pool.query("DELETE FROM users WHERE email = $1", [testEmail]);
  await pool.end();
});

const sessionPayload = {
  title: `Sunday Beach Volleyball ${Date.now()}`,
  activityType: "volleyball",
  description: "Open play at the south courts.",
  scheduledAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  broadcastRadiusM: 150,
  checkinRadiusM: 40,
  shutoffRadiusM: 300,
};

describe("session lifecycle", () => {
  it("requires authentication", async () => {
    const res = await request(app).post("/sessions").send(sessionPayload);
    expect(res.status).toBe(401);
  });

  it("rejects location updates without an RSVP", async () => {
    const res = await request(app)
      .post("/sessions/not-a-session/location")
      .set("Authorization", `Bearer ${token}`)
      .send({ latitude: 34.0195, longitude: -118.4912, accuracyM: 5 });
    expect(res.status).toBe(403);
  });

  it("validates session radius constraints", async () => {
    const res = await request(app)
      .post("/sessions")
      .set("Authorization", `Bearer ${token}`)
      .send({ ...sessionPayload, checkinRadiusM: 200, broadcastRadiusM: 100 });
    expect(res.status).toBe(400);
  });

  it("creates a scheduled session", async () => {
    const res = await request(app)
      .post("/sessions")
      .set("Authorization", `Bearer ${token}`)
      .send({
        ...sessionPayload,
        anchor: { latitude: 34.0195, longitude: -118.4912 },
      });
    expect(res.status).toBe(201);
    expect(res.body.session.title).toBe(sessionPayload.title);
    expect(res.body.session.status).toBe("scheduled");
    sessionId = res.body.session.id;
  });

  it("returns anchored sessions near a requested location", async () => {
    const res = await request(app)
      .get("/sessions/nearby?latitude=34.0195&longitude=-118.4912&radiusM=1000")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    const match = res.body.sessions.find((session: { id: string }) => session.id === sessionId);
    expect(match).toBeDefined();
    expect(match.title).toBe(sessionPayload.title);
    expect(match.map_latitude).toBe(34.0195);
    expect(match.map_longitude).toBe(-118.4912);
    expect(match.heading_there_count).toBe(0);
    expect(match.current_user_rsvp).toBeNull();
    expect(match.host_name).toBe("Session Host");
    expect(match.in_my_group).toBe(false);

  });

  it("lets guests browse nearby events without personal fields", async () => {
    const res = await request(app).get("/sessions/nearby?latitude=34.0195&longitude=-118.4912&radiusM=1000");
    expect(res.status).toBe(200);
    const match = res.body.sessions.find((session: { id: string }) => session.id === sessionId);
    expect(match.current_user_is_heading_there).toBeNull();
    expect(match.in_my_group).toBe(false);
    const expired = await request(app).get("/sessions/nearby?latitude=34.0195&longitude=-118.4912").set("Authorization", "Bearer junk");
    expect(expired.status).toBe(200);
    const rsvp = await request(app).post(`/sessions/${sessionId}/rsvp`);
    expect(rsvp.status).toBe(401);
  });

  it("toggles an RSVP and includes the aggregate count", async () => {
    const deniedDirections = await request(app)
      .get(`/sessions/${sessionId}/directions`)
      .set("Authorization", `Bearer ${token}`);
    expect(deniedDirections.status).toBe(200);
    expect(deniedDirections.body.anchor).toEqual({ latitude: 34.0195, longitude: -118.4912 });

    const rsvp = await request(app)
      .post(`/sessions/${sessionId}/rsvp`)
      .set("Authorization", `Bearer ${token}`);
    expect(rsvp.status).toBe(200);
    expect(rsvp.body.isHeadingThere).toBe(true);

    const directions = await request(app)
      .get(`/sessions/${sessionId}/directions`)
      .set("Authorization", `Bearer ${token}`);
    expect(directions.status).toBe(200);
    expect(directions.body.anchor).toEqual({ latitude: 34.0195, longitude: -118.4912 });

    const nearby = await request(app)
      .get("/sessions/nearby?latitude=34.0195&longitude=-118.4912&radiusM=1000")
      .set("Authorization", `Bearer ${token}`);
    const match = nearby.body.sessions.find((session: { id: string }) => session.id === sessionId);
    expect(match.heading_there_count).toBe(1);
    expect(match.current_user_rsvp).toBe("heading_there");
    expect(match.current_user_is_heading_there).toBe(true);

    const going = await request(app).get("/sessions/going").set("Authorization", `Bearer ${token}`);
    expect(going.body.sessions.map((session: { id: string }) => session.id)).toContain(sessionId);

    const checkedIn = await request(app)
      .post(`/sessions/${sessionId}/location`)
      .set("Authorization", `Bearer ${token}`)
      .send({ latitude: 34.0195, longitude: -118.4912, accuracyM: 5 });
    expect(checkedIn.status).toBe(200);
    expect(checkedIn.body.attendanceStatus).toBe("checked_in");

    const withCheckIn = await request(app)
      .get("/sessions/nearby?latitude=34.0195&longitude=-118.4912&radiusM=1000")
      .set("Authorization", `Bearer ${token}`);
    const checkedInMatch = withCheckIn.body.sessions.find(
      (session: { id: string }) => session.id === sessionId
    );
    expect(checkedInMatch.checked_in_count).toBe(1);
    expect(checkedInMatch.current_user_rsvp).toBe("checked_in");
    expect(checkedInMatch.current_user_is_heading_there).toBe(true);

    const notHeadingWhileCheckedIn = await request(app)
      .post(`/sessions/${sessionId}/rsvp`)
      .set("Authorization", `Bearer ${token}`);
    expect(notHeadingWhileCheckedIn.body.isHeadingThere).toBe(false);

    const checkedInNotHeading = await request(app)
      .get("/sessions/nearby?latitude=34.0195&longitude=-118.4912&radiusM=1000")
      .set("Authorization", `Bearer ${token}`);
    const checkedInNotHeadingMatch = checkedInNotHeading.body.sessions.find(
      (session: { id: string }) => session.id === sessionId
    );
    expect(checkedInNotHeadingMatch.current_user_rsvp).toBe("checked_in");
    expect(checkedInNotHeadingMatch.current_user_is_heading_there).toBe(false);

    await request(app)
      .post(`/sessions/${sessionId}/rsvp`)
      .set("Authorization", `Bearer ${token}`);

    const firstOutsideUpdate = await request(app)
      .post(`/sessions/${sessionId}/location`)
      .set("Authorization", `Bearer ${token}`)
      .send({ latitude: 34.025, longitude: -118.4912, accuracyM: 0 });
    expect(firstOutsideUpdate.status).toBe(200);
    expect(firstOutsideUpdate.body.attendanceStatus).toBe("checked_in");

    await pool.query(
      `UPDATE session_attendance
       SET outside_radius_since = now() - INTERVAL '2 minutes'
       WHERE session_id = $1 AND user_id = (SELECT id FROM users WHERE email = $2)`,
      [sessionId, testEmail]
    );

    const checkedOut = await request(app)
      .post(`/sessions/${sessionId}/location`)
      .set("Authorization", `Bearer ${token}`)
      .send({ latitude: 34.025, longitude: -118.4912, accuracyM: 0 });
    expect(checkedOut.status).toBe(200);
    expect(checkedOut.body.attendanceStatus).toBe("heading_there");

    const notHeadingThere = await request(app)
      .post(`/sessions/${sessionId}/rsvp`)
      .set("Authorization", `Bearer ${token}`);
    expect(notHeadingThere.body.isHeadingThere).toBe(false);
  });

  it("lists a host's sessions", async () => {
    const res = await request(app).get("/sessions/mine").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.sessions).toHaveLength(1);
    expect(res.body.sessions[0].id).toBe(sessionId);
    expect(res.body.sessions[0].has_anchor).toBe(true);
    expect(res.body.sessions[0].map_latitude).toBeCloseTo(34.0195);
  });

  it("edits an upcoming event and refuses to delete a live one", async () => {
    const created = await request(app).post("/sessions").set("Authorization", `Bearer ${token}`)
      .send({ ...sessionPayload, title: `${sessionPayload.title} edit`, anchor: { latitude: 34.0195, longitude: -118.4912 } });
    const id = created.body.session.id;

    const edited = await request(app).put(`/sessions/${id}`).set("Authorization", `Bearer ${token}`)
      .send({ ...sessionPayload, title: "Renamed game", recurrence: "weekly", repeatDays: [1, 3], timezone: "America/Los_Angeles", anchor: { latitude: 34.02, longitude: -118.49 } });
    expect(edited.status).toBe(200);
    expect(edited.body.session.title).toBe("Renamed game");
    expect(edited.body.session.recurrence).toBe("weekly");
    expect(edited.body.session.repeat_days).toEqual([1, 3]);

    await request(app).post(`/sessions/${id}/start`).set("Authorization", `Bearer ${token}`);
    const deleteLive = await request(app).delete(`/sessions/${id}`).set("Authorization", `Bearer ${token}`);
    expect(deleteLive.status).toBe(404);

    await request(app).post(`/sessions/${id}/end`).set("Authorization", `Bearer ${token}`);
    const deleted = await request(app).delete(`/sessions/${id}`).set("Authorization", `Bearer ${token}`);
    expect(deleted.status).toBe(204);

    // Ending a repeating event queued its next copy, rule intact.
    const next = await pool.query<{ scheduled_at: Date; status: string; recurrence: string; repeat_days: number[] }>(
      "SELECT scheduled_at, status, recurrence, repeat_days FROM sessions WHERE title = 'Renamed game' AND host_id = (SELECT id FROM users WHERE email = $1)",
      [testEmail]
    );
    expect(next.rows).toHaveLength(1);
    expect(next.rows[0]).toMatchObject({ status: "scheduled", recurrence: "weekly", repeat_days: [1, 3] });
    expect(next.rows[0].scheduled_at.getTime()).toBeGreaterThan(Date.now());
    await pool.query("DELETE FROM sessions WHERE title = 'Renamed game'");
  });

  it("moves an unstarted weekly event to next week once its window passes", async () => {
    const created = await request(app).post("/sessions").set("Authorization", `Bearer ${token}`).send({
      ...sessionPayload,
      title: `${sessionPayload.title} weekly`,
      recurrence: "weekly",
      scheduledAt: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
      anchor: { latitude: 34.0195, longitude: -118.4912 },
    });
    await rollRecurringSessions();
    const row = await pool.query<{ scheduled_at: Date }>("SELECT scheduled_at FROM sessions WHERE id = $1", [created.body.session.id]);
    const movedBy = row.rows[0].scheduled_at.getTime() - new Date(created.body.session.scheduled_at).getTime();
    expect(movedBy).toBe(7 * 24 * 3600 * 1000);
    await pool.query("DELETE FROM sessions WHERE id = $1", [created.body.session.id]);
  });

  it("returns 400 instead of crashing on a malformed session id", async () => {
    const res = await request(app).post("/sessions/not-a-uuid/start").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(400);
  });

  it("hides scheduled sessions whose time window has passed", async () => {
    const stale = await request(app)
      .post("/sessions")
      .set("Authorization", `Bearer ${token}`)
      .send({
        ...sessionPayload,
        title: `${sessionPayload.title} stale`,
        scheduledAt: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
        anchor: { latitude: 34.0195, longitude: -118.4912 },
      });
    const nearby = await request(app)
      .get("/sessions/nearby?latitude=34.0195&longitude=-118.4912&radiusM=1000")
      .set("Authorization", `Bearer ${token}`);
    expect(nearby.body.sessions.some((session: { id: string }) => session.id === stale.body.session.id)).toBe(false);
    await pool.query("DELETE FROM sessions WHERE id = $1", [stale.body.session.id]);
  });

  it("includes a coarse host location fix in the server-side check-in tolerance", async () => {
    const create = await request(app)
      .post("/sessions")
      .set("Authorization", `Bearer ${token}`)
      .send({
        ...sessionPayload,
        title: `${sessionPayload.title} coarse anchor`,
        anchor: { latitude: 34.0195, longitude: -118.4912, accuracyM: 100 },
      });
    const coarseSessionId = create.body.session.id;

    await request(app)
      .post(`/sessions/${coarseSessionId}/rsvp`)
      .set("Authorization", `Bearer ${token}`);

    const location = await request(app)
      .post(`/sessions/${coarseSessionId}/location`)
      .set("Authorization", `Bearer ${token}`)
      .send({ latitude: 34.0207, longitude: -118.4912, accuracyM: 5 });
    expect(location.status).toBe(200);
    expect(location.body.attendanceStatus).toBe("checked_in");
    expect(location.body.distanceM).toBeGreaterThan(130);
    expect(location.body.effectiveCheckinRadiusM).toBe(145);
  });

  it("restores a cancelled legacy RSVP when heading intent is turned back on", async () => {
    const create = await request(app)
      .post("/sessions")
      .set("Authorization", `Bearer ${token}`)
      .send({
        ...sessionPayload,
        title: `${sessionPayload.title} restored RSVP`,
        anchor: { latitude: 34.0195, longitude: -118.4912, accuracyM: 5 },
      });
    const restoredSessionId = create.body.session.id;

    await pool.query(
      `INSERT INTO session_attendance (session_id, user_id, rsvp_status, is_heading_there)
       VALUES ($1, (SELECT id FROM users WHERE email = $2), 'cancelled', false)`,
      [restoredSessionId, testEmail]
    );

    const headingThere = await request(app)
      .post(`/sessions/${restoredSessionId}/rsvp`)
      .set("Authorization", `Bearer ${token}`);
    expect(headingThere.body.isHeadingThere).toBe(true);

    const location = await request(app)
      .post(`/sessions/${restoredSessionId}/location`)
      .set("Authorization", `Bearer ${token}`)
      .send({ latitude: 34.0195, longitude: -118.4912, accuracyM: 5 });
    expect(location.status).toBe(200);
    expect(location.body.attendanceStatus).toBe("checked_in");
  });

  it("starts and ends a hosted session", async () => {
    const started = await request(app)
      .post(`/sessions/${sessionId}/start`)
      .set("Authorization", `Bearer ${token}`);
    expect(started.status).toBe(200);
    expect(started.body.session.status).toBe("live");

    const ended = await request(app)
      .post(`/sessions/${sessionId}/end`)
      .set("Authorization", `Bearer ${token}`);
    expect(ended.status).toBe(200);
    expect(ended.body.session.status).toBe("ended");
  });

  it("updates the remaining time limit for a live hosted session", async () => {
    const create = await request(app)
      .post("/sessions")
      .set("Authorization", `Bearer ${token}`)
      .send({
        ...sessionPayload,
        title: `${sessionPayload.title} timer`,
        anchor: { latitude: 34.0195, longitude: -118.4912 },
      });
    const sessionId = create.body.session.id;
    await request(app).post(`/sessions/${sessionId}/start`).set("Authorization", `Bearer ${token}`);
    const updated = await request(app)
      .post(`/sessions/${sessionId}/time-limit`)
      .set("Authorization", `Bearer ${token}`)
      .send({ remainingMinutes: 45 });
    expect(updated.status).toBe(200);
    expect(updated.body.session.duration_minutes).toBeGreaterThanOrEqual(45);
  });

  it("automatically ends hosting when the host leaves the shutoff radius", async () => {
    const create = await request(app)
      .post("/sessions")
      .set("Authorization", `Bearer ${token}`)
      .send({
        ...sessionPayload,
        title: `${sessionPayload.title} shutoff`,
        anchor: { latitude: 34.0195, longitude: -118.4912 },
      });
    const hostSessionId = create.body.session.id;

    await request(app)
      .post(`/sessions/${hostSessionId}/start`)
      .set("Authorization", `Bearer ${token}`);

    const notArrivedYet = await request(app)
      .post(`/sessions/${hostSessionId}/host-location`)
      .set("Authorization", `Bearer ${token}`)
      .send({ latitude: 34.03, longitude: -118.4912, accuracyM: 5 });
    expect(notArrivedYet.body.status).toBe("live");

    await request(app)
      .post(`/sessions/${hostSessionId}/host-location`)
      .set("Authorization", `Bearer ${token}`)
      .send({ latitude: 34.0195, longitude: -118.4912, accuracyM: 5 });

    const nearby = await request(app)
      .post(`/sessions/${hostSessionId}/host-location`)
      .set("Authorization", `Bearer ${token}`)
      .send({ latitude: 34.03, longitude: -118.4912, accuracyM: 5 });
    expect(nearby.status).toBe(200);
    expect(nearby.body.status).toBe("ended");

    const accuracy = await pool.query<{ anchor_accuracy_m: number }>(
      "SELECT anchor_accuracy_m FROM sessions WHERE id = $1",
      [hostSessionId]
    );
    expect(accuracy.rows[0].anchor_accuracy_m).toBe(5);
  });

  it("rejects a group session for a non-member", async () => {
    const group = await request(app)
      .post("/community/groups")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: `Private Group ${Date.now()}` });
    const otherEmail = `non-member-${Date.now()}@example.com`;
    const other = await request(app).post("/auth/signup").send({
      email: otherEmail,
      password: "supersecret123",
      displayName: "Non Member",
    });
    const rejected = await request(app)
      .post("/sessions")
      .set("Authorization", `Bearer ${other.body.token}`)
      .send({ ...sessionPayload, groupId: group.body.group.id, anchor: { latitude: 34.0195, longitude: -118.4912 } });
    expect(rejected.status).toBe(403);
    await pool.query("DELETE FROM users WHERE email = $1", [otherEmail]);
  });
});
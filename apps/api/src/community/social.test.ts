import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ensureSchema, pool } from "../db";
import { createApp } from "../index";

const app = createApp();
const stamp = Date.now();
const emails = ["a", "b", "c", "d"].map((n) => `social-${n}-${stamp}@example.com`);
const users: { token: string; id: string; name: string }[] = [];
const auth = (i: number) => ({ Authorization: `Bearer ${users[i].token}` });

beforeAll(async () => {
  await ensureSchema();
  for (const [i, email] of emails.entries()) {
    const name = `Social${"ABCD"[i]}${stamp}`;
    const res = await request(app).post("/auth/signup").send({ email, password: "supersecret123", displayName: name });
    users.push({ token: res.body.token, id: res.body.user.id, name });
  }
});

afterAll(async () => {
  await pool.query("DELETE FROM users WHERE email = ANY($1)", [emails]);
  await pool.end();
});

describe("discover feed", () => {
  it("posts with an event, shows to guests, and hides after reports", async () => {
    const session = await request(app).post("/sessions").set(auth(0)).send({
      title: "Chess in the park", activityType: "chess", scheduledAt: new Date(Date.now() + 3_600_000).toISOString(),
      anchor: { latitude: 34, longitude: -118 },
    });
    expect(session.status).toBe(201);

    const empty = await request(app).post("/community/posts").set(auth(0)).send({ body: "  " });
    expect(empty.body.error).toBe("Write something first");

    const posted = await request(app).post("/community/posts").set(auth(0))
      .send({ body: "Need two more players!", sessionId: session.body.session.id });
    expect(posted.status).toBe(201);
    const postId = posted.body.post.id;

    const guest = await request(app).get("/community/posts");
    const mine = guest.body.posts.find((p: { id: string }) => p.id === postId);
    expect(mine.author_name).toBe(users[0].name);
    expect(mine.session.title).toBe("Chess in the park");

    await request(app).post(`/community/posts/${postId}/report`).set(auth(1));
    const forReporter = await request(app).get("/community/posts").set(auth(1));
    expect(forReporter.body.posts.some((p: { id: string }) => p.id === postId)).toBe(false);
    expect((await request(app).get("/community/posts")).body.posts.some((p: { id: string }) => p.id === postId)).toBe(true);

    await request(app).post(`/community/posts/${postId}/report`).set(auth(2));
    await request(app).post(`/community/posts/${postId}/report`).set(auth(3));
    expect((await request(app).get("/community/posts")).body.posts.some((p: { id: string }) => p.id === postId)).toBe(false);
  });

  it("hides a blocked author's posts", async () => {
    const posted = await request(app).post("/community/posts").set(auth(2)).send({ body: "Board games tonight" });
    await request(app).post(`/community/users/${users[2].id}/block`).set(auth(3));
    const feed = await request(app).get("/community/posts").set(auth(3));
    expect(feed.body.posts.some((p: { id: string }) => p.id === posted.body.post.id)).toBe(false);
  });
});

describe("stories", () => {
  it("moves a weekly event's stories from before to during to a recap that points at next week", async () => {
    const created = await request(app).post("/sessions").set(auth(1)).send({
      title: `Hoops ${stamp}`, activityType: "basketball", scheduledAt: new Date(Date.now() + 3_600_000).toISOString(),
      recurrence: "weekly", anchor: { latitude: 34, longitude: -118 },
    });
    const id = created.body.session.id;
    const phaseOf = async (postId: string) =>
      (await request(app).get("/community/posts")).body.posts.find((p: { id: string }) => p.id === postId);

    const hype = await request(app).post("/community/posts").set(auth(1)).send({ body: "Who's in?", sessionId: id });
    expect((await phaseOf(hype.body.post.id)).phase).toBe("before");

    await request(app).post(`/sessions/${id}/start`).set(auth(1));
    expect((await phaseOf(hype.body.post.id)).phase).toBe("during");

    await request(app).post(`/sessions/${id}/end`).set(auth(1));
    // The hype post is stale now; only recaps written after the end show.
    expect(await phaseOf(hype.body.post.id)).toBeUndefined();
    const stranger = await request(app).post("/community/posts").set(auth(3)).send({ body: "Fun!", sessionId: id });
    expect(stranger.status).toBe(400);

    const recap = await request(app).post("/community/posts").set(auth(1)).send({ body: "Great run, same time next week", sessionId: id });
    const story = await phaseOf(recap.body.post.id);
    expect(story.phase).toBe("after");
    expect(story.next_session.title).toBe(`Hoops ${stamp}`);
    expect(new Date(story.next_session.scheduled_at).getTime()).toBeGreaterThan(Date.now());
  });
});

describe("people", () => {
  it("finds people by name and by what they play", async () => {
    const byName = await request(app).get(`/community/people?q=socialb${stamp}`).set(auth(0));
    expect(byName.body.people.map((p: { id: string }) => p.id)).toEqual([users[1].id]);

    // User A hosted a chess event above, so A is "into chess".
    const byActivity = await request(app).get("/community/people?activity=chess").set(auth(1));
    expect(byActivity.body.people.some((p: { id: string }) => p.id === users[0].id)).toBe(true);

    const tooShort = await request(app).get("/community/people?q=s").set(auth(0));
    expect(tooShort.body.people).toEqual([]);
  });

  it("suggests people from shared groups, minus friends and blocks", async () => {
    const group = await request(app).post("/community/groups").set(auth(0)).send({ name: `Chess club ${stamp}`, activityType: "chess" });
    for (const i of [1, 2, 3]) await request(app).post(`/community/groups/${group.body.group.id}/members`).set(auth(i)).send({});
    await request(app).post("/community/friends/requests").set(auth(0)).send({ userId: users[1].id });
    await request(app).post(`/community/users/${users[2].id}/block`).set(auth(0));

    const suggested = await request(app).get("/community/people/suggested").set(auth(0));
    const ids = suggested.body.people.map((p: { id: string }) => p.id);
    expect(ids).toContain(users[3].id);
    expect(ids).not.toContain(users[1].id);
    expect(ids).not.toContain(users[2].id);
  });

  it("shows a profile with shared groups and what they play, but not to someone they blocked", async () => {
    const profile = await request(app).get(`/community/users/${users[3].id}`).set(auth(0));
    expect(profile.body.profile.display_name).toBe(users[3].name);
    expect(profile.body.profile.friendship).toBeNull();
    expect(profile.body.profile.shared_groups.map((g: { name: string }) => g.name)).toEqual([`Chess club ${stamp}`]);
    expect(profile.body.profile.activities).toEqual(["chess"]);

    const blocked = await request(app).get(`/community/users/${users[0].id}`).set(auth(2));
    expect(blocked.status).toBe(404);
  });
});

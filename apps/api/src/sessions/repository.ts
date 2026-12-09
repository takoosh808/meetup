import { pool } from "../db";

export type SessionStatus = "scheduled" | "live" | "ended";

export interface SessionRecord {
  id: string;
  host_id: string;
  title: string;
  activity_type: string;
  description: string | null;
  status: SessionStatus;
  scheduled_at: string;
  broadcast_radius_m: number;
  checkin_radius_m: number;
  shutoff_radius_m: number;
  started_at: string | null;
  ended_at: string | null;
  created_at: string;
  map_latitude?: number;
  map_longitude?: number;
  heading_there_count?: number;
  current_user_rsvp?: "heading_there" | "checked_in" | "cancelled" | null;
  current_user_is_heading_there?: boolean | null;
  has_anchor?: boolean;
  checked_in_count?: number;
}

// Qualified so it works in joined queries too; every endpoint returns the same shape.
const sessionColumns = `
  sessions.id, sessions.host_id, sessions.title, sessions.activity_type,
  sessions.description, sessions.status, sessions.scheduled_at, sessions.duration_minutes,
  sessions.broadcast_radius_m, sessions.checkin_radius_m, sessions.shutoff_radius_m,
  sessions.started_at, sessions.ended_at, sessions.created_at,
  sessions.anchor_location IS NOT NULL AS has_anchor
`;

export async function createSession(params: {
  hostId: string;
  title: string;
  activityType: string;
  description?: string;
  scheduledAt: string;
  broadcastRadiusM: number;
  checkinRadiusM: number;
  shutoffRadiusM: number;
  durationMinutes: number;
  anchor?: { latitude: number; longitude: number; accuracyM: number };
  groupId?: string;
}): Promise<SessionRecord> {
  const result = await pool.query<SessionRecord>(
    `INSERT INTO sessions (
       host_id, title, activity_type, description, scheduled_at,
       broadcast_radius_m, checkin_radius_m, shutoff_radius_m, anchor_location, anchor_accuracy_m, group_id, duration_minutes
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
       CASE WHEN $9::double precision IS NULL OR $10::double precision IS NULL
         THEN NULL
         ELSE ST_SetSRID(ST_MakePoint($10, $9), 4326)::geography
      END, $11, $12, $13)
     RETURNING ${sessionColumns}`,
    [
      params.hostId,
      params.title,
      params.activityType,
      params.description ?? null,
      params.scheduledAt,
      params.broadcastRadiusM,
      params.checkinRadiusM,
      params.shutoffRadiusM,
      params.anchor?.latitude ?? null,
      params.anchor?.longitude ?? null,
      params.anchor?.accuracyM ?? 0,
      params.groupId ?? null,
      params.durationMinutes,
    ]
  );
  return result.rows[0];
}

export async function listSessionsByHost(hostId: string): Promise<SessionRecord[]> {
  const result = await pool.query<SessionRecord>(
    `SELECT ${sessionColumns},
       COUNT(attendance.user_id) FILTER (WHERE attendance.rsvp_status = 'checked_in')::integer AS checked_in_count,
      COUNT(attendance.user_id) FILTER (WHERE attendance.is_heading_there)::integer AS heading_there_count
     FROM sessions
     LEFT JOIN session_attendance attendance ON attendance.session_id = sessions.id
     WHERE sessions.host_id = $1
     GROUP BY sessions.id
    ORDER BY sessions.scheduled_at ASC`,
    [hostId]
  );
  return result.rows;
}

export async function transitionSession(
  sessionId: string,
  hostId: string,
  status: "live" | "ended"
): Promise<SessionRecord | null> {
  // Going live early pulls scheduled_at to now so the time window (scheduled_at + duration) starts when it really did.
  const timestampColumns = status === "live" ? "started_at = now(), scheduled_at = LEAST(scheduled_at, now())" : "ended_at = now()";
  const result = await pool.query<SessionRecord>(
    `UPDATE sessions
     SET status = $3, ${timestampColumns}
     WHERE id = $1 AND host_id = $2 AND status <> 'ended'
     RETURNING ${sessionColumns}`,
    [sessionId, hostId, status]
  );
  return result.rows[0] ?? null;
}

export async function listNearbySessions(params: {
  latitude: number;
  longitude: number;
  radiusM: number;
  userId: string;
}): Promise<SessionRecord[]> {
  const result = await pool.query<SessionRecord>(
     `SELECT ${sessionColumns},
      ROUND(ST_Y(sessions.anchor_location::geometry)::numeric, 4)::double precision AS map_latitude,
      ROUND(ST_X(sessions.anchor_location::geometry)::numeric, 4)::double precision AS map_longitude,
       COUNT(attendance.user_id) FILTER (WHERE attendance.is_heading_there)::integer
         AS heading_there_count,
       COUNT(attendance.user_id) FILTER (WHERE attendance.rsvp_status = 'checked_in')::integer
         AS checked_in_count,
       MAX(CASE WHEN attendance.user_id = $4 THEN attendance.rsvp_status END) AS current_user_rsvp,
       BOOL_OR(attendance.is_heading_there) FILTER (WHERE attendance.user_id = $4) AS current_user_is_heading_there
     FROM sessions
     LEFT JOIN session_attendance attendance ON attendance.session_id = sessions.id
     WHERE status IN ('scheduled', 'live')
       AND sessions.scheduled_at + sessions.duration_minutes * INTERVAL '1 minute' > now()
       AND sessions.anchor_location IS NOT NULL
       AND ST_DWithin(
         sessions.anchor_location,
         ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography,
         $3
       )
     GROUP BY sessions.id
    ORDER BY sessions.scheduled_at ASC
     LIMIT 100`,
    [params.latitude, params.longitude, params.radiusM, params.userId]
  );
  return result.rows;
}

export async function toggleRsvp(sessionId: string, userId: string): Promise<boolean> {
  const result = await pool.query<{ is_heading_there: boolean }>(
    `INSERT INTO session_attendance (session_id, user_id, rsvp_status, is_heading_there)
     SELECT $1, $2, 'heading_there', true
     WHERE EXISTS (
       SELECT 1 FROM sessions WHERE id = $1 AND status IN ('scheduled', 'live')
     )
     ON CONFLICT (session_id, user_id)
     DO UPDATE SET
       rsvp_status = CASE
         WHEN session_attendance.rsvp_status = 'cancelled' THEN 'heading_there'
         ELSE session_attendance.rsvp_status
       END,
       is_heading_there = CASE
         WHEN session_attendance.rsvp_status = 'cancelled' THEN true
         ELSE NOT session_attendance.is_heading_there
       END,
       outside_radius_since = CASE
         WHEN session_attendance.rsvp_status = 'cancelled' THEN NULL
         ELSE session_attendance.outside_radius_since
       END,
       updated_at = now()
     RETURNING is_heading_there`,
    [sessionId, userId]
  );
  if (!result.rows[0]) {
    throw new Error("Session not found or ended");
  }
  return result.rows[0].is_heading_there;
}

export async function getDirectionsAnchor(sessionId: string, userId: string): Promise<{
  latitude: number;
  longitude: number;
} | null> {
  const result = await pool.query<{ latitude: number; longitude: number }>(
    `SELECT
       ST_Y(sessions.anchor_location::geometry)::double precision AS latitude,
       ST_X(sessions.anchor_location::geometry)::double precision AS longitude
     FROM sessions
     LEFT JOIN session_attendance attendance
       ON attendance.session_id = sessions.id AND attendance.user_id = $2
     WHERE sessions.id = $1
       AND sessions.status IN ('scheduled', 'live')
       AND sessions.anchor_location IS NOT NULL
      AND (sessions.host_id = $2 OR attendance.rsvp_status IN ('heading_there', 'checked_in'))`,
    [sessionId, userId]
  );
  return result.rows[0] ?? null;
}

export async function updateAttendanceFromLocation(params: {
  sessionId: string;
  userId: string;
  latitude: number;
  longitude: number;
  accuracyM: number;
}): Promise<{
  attendanceStatus: "heading_there" | "checked_in";
  distanceM: number;
  checkinRadiusM: number;
  effectiveCheckinRadiusM: number;
}> {
  const result = await pool.query<{
    rsvp_status: "heading_there" | "checked_in";
    distance_m: number;
    checkin_radius_m: number;
    effective_checkin_radius_m: number;
  }>(
    `UPDATE session_attendance attendance
     SET rsvp_status = CASE
       WHEN geo.distance_m <= geo.enter_m THEN 'checked_in'
       WHEN attendance.rsvp_status = 'checked_in' AND geo.distance_m > geo.exit_m
         AND attendance.outside_radius_since <= now() - INTERVAL '2 minutes' THEN 'heading_there'
       ELSE attendance.rsvp_status
     END,
     outside_radius_since = CASE
       WHEN geo.distance_m <= geo.enter_m THEN NULL
       WHEN attendance.rsvp_status = 'checked_in' AND geo.distance_m > geo.exit_m THEN CASE
         WHEN attendance.outside_radius_since <= now() - INTERVAL '2 minutes' THEN NULL
         ELSE COALESCE(attendance.outside_radius_since, now())
       END
       ELSE NULL
     END,
     updated_at = now()
     FROM (
       SELECT id, checkin_radius_m,
         ST_Distance(anchor_location, ST_SetSRID(ST_MakePoint($4, $3), 4326)::geography) AS distance_m,
         checkin_radius_m + LEAST(GREATEST($5::double precision, 0), 100)
           + LEAST(GREATEST(anchor_accuracy_m, 0), 150) AS enter_m,
         -- leaving uses a fixed 20m slack instead of the phone's accuracy so a bad fix can't drop you
         checkin_radius_m + 20 + LEAST(GREATEST(anchor_accuracy_m, 0), 150) AS exit_m
       FROM sessions
       WHERE id = $1 AND status IN ('scheduled', 'live') AND anchor_location IS NOT NULL
     ) geo
     WHERE attendance.session_id = geo.id
       AND attendance.user_id = $2
       AND attendance.rsvp_status IN ('heading_there', 'checked_in')
     RETURNING attendance.rsvp_status, geo.distance_m, geo.checkin_radius_m,
       geo.enter_m AS effective_checkin_radius_m`,
    [params.sessionId, params.userId, params.latitude, params.longitude, params.accuracyM]
  );
  if (!result.rows[0]) {
    throw new Error("RSVP to this active session before sending location");
  }
  return {
    attendanceStatus: result.rows[0].rsvp_status,
    distanceM: result.rows[0].distance_m,
    checkinRadiusM: result.rows[0].checkin_radius_m,
    effectiveCheckinRadiusM: result.rows[0].effective_checkin_radius_m,
  };
}

export async function updateHostLocation(params: {
  sessionId: string;
  hostId: string;
  latitude: number;
  longitude: number;
  accuracyM: number;
}): Promise<"live" | "ended"> {
  const result = await pool.query<{ status: "live" | "ended" }>(
    `UPDATE sessions
     SET status = CASE WHEN geo.left_area THEN 'ended' ELSE 'live' END,
     ended_at = CASE WHEN geo.left_area THEN now() ELSE sessions.ended_at END,
     anchor_accuracy_m = GREATEST(sessions.anchor_accuracy_m, LEAST(GREATEST($5::double precision, 0), 150))
     FROM (
       SELECT id, NOT ST_DWithin(
         anchor_location,
         ST_SetSRID(ST_MakePoint($4, $3), 4326)::geography,
         shutoff_radius_m + LEAST(GREATEST($5::double precision, 0), 100)
       ) AS left_area
       FROM sessions WHERE id = $1
     ) geo
     WHERE sessions.id = geo.id
       AND sessions.host_id = $2
       AND sessions.status = 'live'
       AND sessions.anchor_location IS NOT NULL
     RETURNING sessions.status`,
    [params.sessionId, params.hostId, params.latitude, params.longitude, params.accuracyM]
  );
  if (!result.rows[0]) {
    throw new Error("Live anchored session not found");
  }
  return result.rows[0].status;
}

export async function isGroupMember(groupId: string, userId: string) {
  const result = await pool.query(
    "SELECT 1 FROM group_members WHERE group_id = $1 AND user_id = $2",
    [groupId, userId]
  );
  return result.rowCount === 1;
}

export async function updateLiveTimeLimit(sessionId: string, hostId: string, remainingMinutes: number) {
  const result = await pool.query<SessionRecord>(
    `UPDATE sessions
     SET duration_minutes = GREATEST(
       0,
       CEIL(EXTRACT(EPOCH FROM (now() - scheduled_at)) / 60)::integer + $3
     )
     WHERE id = $1 AND host_id = $2 AND status = 'live'
     RETURNING ${sessionColumns}`,
    [sessionId, hostId, remainingMinutes]
  );
  return result.rows[0] ?? null;
}
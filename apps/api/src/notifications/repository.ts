import { pool } from "../db";

export interface PushSubscriptionRecord {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export async function upsertPushSubscription(userId: string, subscription: PushSubscriptionRecord) {
  await pool.query(
    `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (endpoint) DO UPDATE SET
       user_id = EXCLUDED.user_id,
       p256dh = EXCLUDED.p256dh,
       auth = EXCLUDED.auth,
       updated_at = now()`,
    [userId, subscription.endpoint, subscription.p256dh, subscription.auth]
  );
}

export async function deletePushSubscription(userId: string, endpoint: string) {
  await pool.query("DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2", [userId, endpoint]);
}

export async function listPushSubscriptionsForSession(sessionId: string): Promise<PushSubscriptionRecord[]> {
  const result = await pool.query<PushSubscriptionRecord>(
    `SELECT DISTINCT push.endpoint, push.p256dh, push.auth
     FROM push_subscriptions push
     WHERE push.user_id IN (
       SELECT attendance.user_id
       FROM session_attendance attendance
       WHERE attendance.session_id = $1
         AND attendance.rsvp_status IN ('heading_there', 'checked_in')
       UNION
       SELECT members.user_id
       FROM sessions
       JOIN group_members members ON members.group_id = sessions.group_id
       WHERE sessions.id = $1
     )`,
    [sessionId]
  );
  return result.rows;
}

export async function upsertExpoToken(userId: string, token: string) {
  await pool.query(
    `INSERT INTO expo_push_tokens (token, user_id) VALUES ($1, $2)
     ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, updated_at = now()`,
    [token, userId]
  );
}

export async function deleteExpoTokens(tokens: string[], userId?: string) {
  await pool.query(
    "DELETE FROM expo_push_tokens WHERE token = ANY($1) AND ($2::uuid IS NULL OR user_id = $2)",
    [tokens, userId ?? null]
  );
}

// Same audience as web push: people going, plus members of the event's group.
export async function listExpoTokensForSession(sessionId: string): Promise<string[]> {
  const result = await pool.query<{ token: string }>(
    `SELECT DISTINCT token FROM expo_push_tokens
     WHERE user_id IN (
       SELECT user_id FROM session_attendance
       WHERE session_id = $1 AND rsvp_status IN ('heading_there', 'checked_in')
       UNION
       SELECT members.user_id FROM sessions
       JOIN group_members members ON members.group_id = sessions.group_id
       WHERE sessions.id = $1
     )`,
    [sessionId]
  );
  return result.rows.map((row) => row.token);
}

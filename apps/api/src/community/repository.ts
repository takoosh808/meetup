import { pool } from "../db";

export interface GroupRecord {
  id: string;
  name: string;
  description: string | null;
  role: "owner" | "member";
  member_count: number;
  owner_name: string;
  is_member: boolean;
  priority_updates: boolean;
  activity_type: string;
  upcoming_count: number;
}

export async function createGroup(ownerId: string, name: string, description?: string, activityType = "other") {
  const result = await pool.query<GroupRecord>(
    `WITH new_group AS (
       INSERT INTO groups (owner_id, name, description, activity_type) VALUES ($1, $2, $3, $4)
       RETURNING id, name, description, activity_type
     ), membership AS (
       INSERT INTO group_members (group_id, user_id, role)
       SELECT id, $1, 'owner' FROM new_group
     )
     SELECT id, name, description, activity_type, 'owner'::text AS role, 1::integer AS member_count,
       true AS is_member, false AS priority_updates, 0::integer AS upcoming_count
     FROM new_group`,
    [ownerId, name, description ?? null, activityType]
  );
  return result.rows[0];
}

export async function listGroupsForUser(userId: string | null, search = "") {
  const result = await pool.query<GroupRecord>(
    `SELECT groups.id, groups.name, groups.description, groups.activity_type,
       owner.display_name AS owner_name,
       COALESCE(membership.role, 'member') AS role,
       (SELECT COUNT(*) FROM group_members m WHERE m.group_id = groups.id)::integer AS member_count,
       (SELECT COUNT(*) FROM sessions s WHERE s.group_id = groups.id
         AND s.status IN ('scheduled', 'live'))::integer AS upcoming_count,
       membership.user_id IS NOT NULL AS is_member,
       COALESCE(membership.priority_updates, false) AS priority_updates
     FROM groups
     JOIN users owner ON owner.id = groups.owner_id
     LEFT JOIN group_members membership
       ON membership.group_id = groups.id AND membership.user_id = $1
     WHERE $2 = '' OR groups.name ILIKE '%' || $2 || '%'
     ORDER BY membership.user_id IS NOT NULL DESC, groups.created_at DESC
     LIMIT 60`,
    [userId, search.trim()]
  );
  return result.rows;
}

export async function removeGroupMember(groupId: string, userId: string) {
  // Owners can't leave their own group; they delete it instead.
  const result = await pool.query(
    "DELETE FROM group_members WHERE group_id = $1 AND user_id = $2 AND role <> 'owner'",
    [groupId, userId]
  );
  return result.rowCount === 1;
}

export async function addGroupMember(groupId: string, userId: string) {
  await pool.query(
    `INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)
     ON CONFLICT (group_id, user_id) DO NOTHING`,
    [groupId, userId]
  );
}

export async function setGroupPriority(groupId: string, userId: string, priority: boolean) {
  await pool.query(
    "UPDATE group_members SET priority_updates = $3 WHERE group_id = $1 AND user_id = $2",
    [groupId, userId, priority]
  );
}

export async function createFriendRequest(requesterId: string, addresseeId: string) {
  const result = await pool.query(
    `INSERT INTO friendships (requester_id, addressee_id)
     VALUES ($1, $2)
     ON CONFLICT (requester_id, addressee_id)
     DO UPDATE SET status = 'pending', updated_at = now()
     RETURNING status`,
    [requesterId, addresseeId]
  );
  return result.rows[0].status as string;
}

export async function listFriendships(userId: string) {
  const result = await pool.query(
    `SELECT friendships.requester_id, friendships.addressee_id, friendships.status,
       requester.display_name AS requester_name, addressee.display_name AS addressee_name,
      friendships.addressee_id = $1 AS incoming, friendships.priority_updates
     FROM friendships
     JOIN users requester ON requester.id = friendships.requester_id
     JOIN users addressee ON addressee.id = friendships.addressee_id
     WHERE requester_id = $1 OR addressee_id = $1
     ORDER BY friendships.updated_at DESC`,
    [userId]
  );
  return result.rows;
}

export async function setFriendPriority(userId: string, friendId: string, priority: boolean) {
  await pool.query(
    `UPDATE friendships SET priority_updates = $3
     WHERE status = 'accepted' AND ((requester_id = $1 AND addressee_id = $2)
       OR (requester_id = $2 AND addressee_id = $1))`,
    [userId, friendId, priority]
  );
}

export async function updateFriendRequest(userId: string, requesterId: string, status: "accepted" | "rejected") {
  const result = await pool.query(
    `UPDATE friendships SET status = $3, updated_at = now()
     WHERE requester_id = $1 AND addressee_id = $2
     RETURNING status`,
    [requesterId, userId, status]
  );
  return result.rows[0]?.status as string | undefined;
}

export async function isGroupOwner(groupId: string, userId: string) {
  const result = await pool.query("SELECT 1 FROM groups WHERE id = $1 AND owner_id = $2", [groupId, userId]);
  return result.rowCount === 1;
}

export async function findUserByUsername(displayName: string, currentUserId: string) {
  const result = await pool.query<{ id: string; display_name: string }>(
    `SELECT id, display_name FROM users
     WHERE lower(display_name) = lower($1) AND id <> $2
     LIMIT 1`,
    [displayName.trim(), currentUserId]
  );
  return result.rows[0] ?? null;
}

export async function listGroupEvents(groupId: string) {
  const result = await pool.query(
    `SELECT id, title, activity_type, status, scheduled_at, duration_minutes
     FROM sessions WHERE group_id = $1 AND status IN ('scheduled', 'live')
     ORDER BY scheduled_at ASC LIMIT 50`,
    [groupId]
  );
  return result.rows;
}

export async function listFriendEvents(userId: string, friendId: string) {
  const result = await pool.query(
    `SELECT id, title, activity_type, status, scheduled_at, duration_minutes
     FROM sessions WHERE host_id = $2 AND status IN ('scheduled', 'live')
       AND EXISTS (
         SELECT 1 FROM friendships WHERE status = 'accepted'
           AND ((requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1))
       )
     ORDER BY scheduled_at ASC LIMIT 50`,
    [userId, friendId]
  );
  return result.rows;
}
// Either direction: blocking hides both people from each other.
const notBlocked = (me: string, other: string) => `NOT EXISTS (
  SELECT 1 FROM user_blocks b
  WHERE (b.blocker_id = ${me} AND b.blocked_id = ${other}) OR (b.blocker_id = ${other} AND b.blocked_id = ${me})
)`;

const counts = (id: string) => `
  'heading_there_count', (SELECT COUNT(*) FROM session_attendance a WHERE a.session_id = ${id} AND a.is_heading_there)::int,
  'checked_in_count', (SELECT COUNT(*) FROM session_attendance a WHERE a.session_id = ${id} AND a.rsvp_status = 'checked_in')::int,
  'current_user_is_heading_there', (SELECT a.is_heading_there FROM session_attendance a WHERE a.session_id = ${id} AND a.user_id = $1)`;

// Stories: each post is "before", "during" or "after" its event, worked out as the feed loads.
// Hype posts drop off once the event ends; recaps and plain updates last 48 hours.
export async function listPosts(userId: string | null) {
  const result = await pool.query(
    `WITH story AS (
       SELECT posts.*, s.id AS sid,
         CASE WHEN s.id IS NULL THEN 'update'
              WHEN s.status = 'live' THEN 'during'
              WHEN s.status = 'ended' OR s.scheduled_at + s.duration_minutes * INTERVAL '1 minute' <= now() THEN 'after'
              ELSE 'before' END AS phase,
         COALESCE(s.ended_at, s.scheduled_at + s.duration_minutes * INTERVAL '1 minute') AS event_end
       FROM posts LEFT JOIN sessions s ON s.id = posts.session_id
       WHERE NOT posts.hidden
     )
     SELECT story.id, story.body, story.created_at, story.author_id, author.display_name AS author_name, story.phase,
       CASE WHEN s.id IS NOT NULL THEN json_build_object(
         'id', s.id, 'title', s.title, 'activity_type', s.activity_type, 'status', s.status,
         'scheduled_at', s.scheduled_at, 'duration_minutes', s.duration_minutes, ${counts("s.id")}
       ) END AS session,
       -- After an event: its next run (a repeat, or the host putting it on again under the same name).
       CASE WHEN story.phase = 'after' THEN (
         SELECT json_build_object('id', n.id, 'title', n.title, 'activity_type', n.activity_type, 'status', n.status,
           'scheduled_at', n.scheduled_at, 'duration_minutes', n.duration_minutes, ${counts("n.id")})
         FROM sessions n
         WHERE n.host_id = s.host_id AND n.title = s.title AND n.id <> s.id AND n.status <> 'ended' AND n.scheduled_at > s.scheduled_at
         ORDER BY n.scheduled_at LIMIT 1
       ) END AS next_session
     FROM story
     JOIN users author ON author.id = story.author_id
     LEFT JOIN sessions s ON s.id = story.sid
     WHERE (story.phase IN ('before', 'during')
            OR (story.created_at > now() - INTERVAL '48 hours'
                AND (story.phase = 'update' OR story.created_at >= story.event_end)))
       AND ($1::uuid IS NULL OR (${notBlocked("$1", "story.author_id")}
         AND NOT EXISTS (SELECT 1 FROM post_reports r WHERE r.post_id = story.id AND r.reporter_id = $1)))
     ORDER BY CASE story.phase WHEN 'during' THEN 0 WHEN 'before' THEN 1 ELSE 2 END,
       CASE WHEN story.phase = 'before' THEN s.scheduled_at END ASC,
       story.created_at DESC
     LIMIT 60`,
    [userId]
  );
  return result.rows;
}

export async function createPost(authorId: string, body: string, sessionId?: string) {
  const recent = await pool.query(
    "SELECT COUNT(*)::int AS n FROM posts WHERE author_id = $1 AND created_at > now() - INTERVAL '1 day'",
    [authorId]
  );
  if (recent.rows[0].n >= 10) return "rate_limited" as const;
  if (sessionId) {
    // Upcoming and live events are open to anyone; a recap only from the host or someone who went, within two days.
    const allowed = await pool.query(
      `SELECT 1 FROM sessions s
       WHERE s.id = $1 AND (
         (s.status IN ('scheduled', 'live') AND s.scheduled_at + s.duration_minutes * INTERVAL '1 minute' > now())
         OR (COALESCE(s.ended_at, s.scheduled_at + s.duration_minutes * INTERVAL '1 minute') > now() - INTERVAL '48 hours'
             AND (s.host_id = $2 OR EXISTS (SELECT 1 FROM session_attendance a WHERE a.session_id = s.id AND a.user_id = $2)))
       )`,
      [sessionId, authorId]
    );
    if (allowed.rowCount !== 1) return "no_session" as const;
  }
  const result = await pool.query<{ id: string }>(
    "INSERT INTO posts (author_id, body, session_id) VALUES ($1, $2, $3) RETURNING id",
    [authorId, body, sessionId ?? null]
  );
  return result.rows[0];
}

export async function deletePost(postId: string, authorId: string) {
  const result = await pool.query("DELETE FROM posts WHERE id = $1 AND author_id = $2", [postId, authorId]);
  return result.rowCount === 1;
}

// Hidden for the reporter at once; for everyone after three reports.
export async function reportPost(postId: string, reporterId: string) {
  await pool.query(
    `WITH report AS (
       INSERT INTO post_reports (post_id, reporter_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING post_id
     )
     UPDATE posts SET hidden = true
     WHERE id = $1 AND (SELECT COUNT(*) FROM post_reports WHERE post_id = $1) + (SELECT COUNT(*) FROM report) >= 3`,
    [postId, reporterId]
  );
}

export async function setBlocked(blockerId: string, blockedId: string, blocked: boolean) {
  await pool.query(
    blocked
      ? "INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING"
      : "DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2",
    [blockerId, blockedId]
  );
}

const friendshipStatus = `(
  SELECT f.status FROM friendships f
  WHERE (f.requester_id = $1 AND f.addressee_id = u.id) OR (f.requester_id = u.id AND f.addressee_id = $1)
  ORDER BY f.updated_at DESC LIMIT 1
)`;

// shortcut: ILIKE '%q%' scans users; add a pg_trgm index on display_name once there are many.
export async function searchPeople(userId: string, query: string, activity: string) {
  const pattern = `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const result = await pool.query(
    `SELECT u.id, u.display_name, ${friendshipStatus} AS friendship
     FROM users u
     WHERE u.id <> $1
       AND ($2 = '%%' OR u.display_name ILIKE $2)
       AND ($3 = '' OR EXISTS (
         SELECT 1 FROM group_members m JOIN groups g ON g.id = m.group_id WHERE m.user_id = u.id AND g.activity_type = $3
       ) OR EXISTS (
         SELECT 1 FROM sessions s WHERE s.host_id = u.id AND s.activity_type = $3
       ) OR EXISTS (
         SELECT 1 FROM session_attendance a JOIN sessions s ON s.id = a.session_id WHERE a.user_id = u.id AND s.activity_type = $3
       ))
       AND ${notBlocked("$1", "u.id")}
     ORDER BY ${friendshipStatus} = 'accepted' DESC NULLS LAST, u.display_name
     LIMIT 30`,
    [userId, pattern, activity]
  );
  return result.rows;
}

// People you share groups or events with, who aren't friends (or asked) yet.
export async function suggestPeople(userId: string) {
  const result = await pool.query(
    `WITH my_groups AS (SELECT group_id FROM group_members WHERE user_id = $1),
     my_events AS (
       SELECT session_id AS id FROM session_attendance WHERE user_id = $1
       UNION SELECT id FROM sessions WHERE host_id = $1
     ),
     shared AS (
       SELECT user_id, 'group' AS via FROM group_members WHERE group_id IN (SELECT group_id FROM my_groups)
       UNION ALL
       SELECT user_id, 'event' FROM session_attendance WHERE session_id IN (SELECT id FROM my_events)
       UNION ALL
       SELECT host_id, 'event' FROM sessions WHERE id IN (SELECT id FROM my_events)
     )
     SELECT u.id, u.display_name, COUNT(*)::int AS shared_count, BOOL_OR(shared.via = 'group') AS shares_group
     FROM shared JOIN users u ON u.id = shared.user_id
     WHERE u.id <> $1
       AND NOT EXISTS (
         SELECT 1 FROM friendships f
         WHERE (f.requester_id = $1 AND f.addressee_id = u.id) OR (f.requester_id = u.id AND f.addressee_id = $1)
       )
       AND ${notBlocked("$1", "u.id")}
     GROUP BY u.id
     ORDER BY shared_count DESC, u.display_name
     LIMIT 15`,
    [userId]
  );
  return result.rows;
}

export async function getProfile(viewerId: string, userId: string) {
  const result = await pool.query(
    `SELECT u.id, u.display_name, u.created_at, ${friendshipStatus} AS friendship,
       (SELECT COALESCE(json_agg(t.activity_type ORDER BY t.n DESC), '[]') FROM (
          SELECT activity_type, COUNT(*) AS n FROM (
            SELECT activity_type FROM sessions WHERE host_id = u.id
            UNION ALL SELECT s.activity_type FROM session_attendance a JOIN sessions s ON s.id = a.session_id WHERE a.user_id = u.id
            UNION ALL SELECT g.activity_type FROM group_members m JOIN groups g ON g.id = m.group_id WHERE m.user_id = u.id
          ) everything WHERE activity_type <> 'other' GROUP BY activity_type ORDER BY n DESC LIMIT 6
        ) t) AS activities,
       (SELECT COALESCE(json_agg(json_build_object('id', g.id, 'name', g.name, 'activity_type', g.activity_type)), '[]')
        FROM groups g
        WHERE EXISTS (SELECT 1 FROM group_members m WHERE m.group_id = g.id AND m.user_id = u.id)
          AND EXISTS (SELECT 1 FROM group_members m WHERE m.group_id = g.id AND m.user_id = $1)) AS shared_groups,
       (SELECT COALESCE(json_agg(e ORDER BY e.scheduled_at), '[]') FROM (
          SELECT id, title, activity_type, status, scheduled_at, duration_minutes FROM sessions
          WHERE host_id = u.id AND status <> 'ended' AND scheduled_at + duration_minutes * INTERVAL '1 minute' > now()
          ORDER BY scheduled_at LIMIT 5
        ) e) AS upcoming
     FROM users u
     WHERE u.id = $2 AND ${notBlocked("$1", "u.id")}`,
    [viewerId, userId]
  );
  return result.rows[0] ?? null;
}

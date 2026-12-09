import { Pool } from "pg";

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

export async function checkDatabaseConnection() {
  await pool.query("SELECT 1");
}

export async function ensureSchema() {
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock(394871)");
    await client.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto;`);
    await client.query(`CREATE EXTENSION IF NOT EXISTS postgis;`);
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        display_name TEXT NOT NULL,
        avatar_url TEXT,
        is_admin BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);
    await client.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT false;`);
    if (process.env.ADMIN_EMAIL) {
      await client.query("UPDATE users SET is_admin = true WHERE email = $1", [process.env.ADMIN_EMAIL.trim().toLowerCase()]);
    }
    await client.query(`
      CREATE TABLE IF NOT EXISTS sessions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        host_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        activity_type TEXT NOT NULL,
        description TEXT,
        status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'live', 'ended')),
        scheduled_at TIMESTAMPTZ NOT NULL,
        duration_minutes INTEGER NOT NULL DEFAULT 120,
        broadcast_radius_m INTEGER NOT NULL,
        checkin_radius_m INTEGER NOT NULL,
        shutoff_radius_m INTEGER NOT NULL,
        started_at TIMESTAMPTZ,
        ended_at TIMESTAMPTZ,
        anchor_accuracy_m DOUBLE PRECISION NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);
    await client.query(`ALTER TABLE sessions ADD COLUMN IF NOT EXISTS duration_minutes INTEGER NOT NULL DEFAULT 120;`);
    await client.query(`ALTER TABLE sessions ADD COLUMN IF NOT EXISTS anchor_accuracy_m DOUBLE PRECISION NOT NULL DEFAULT 0;`);
    await client.query(`
      ALTER TABLE sessions
      ADD COLUMN IF NOT EXISTS anchor_location geography(Point, 4326);
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS sessions_anchor_location_gix
      ON sessions USING GIST (anchor_location);
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS session_attendance (
        session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        rsvp_status TEXT NOT NULL DEFAULT 'heading_there'
          CHECK (rsvp_status IN ('heading_there', 'checked_in', 'cancelled')),
        outside_radius_since TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (session_id, user_id)
      );
    `);
    await client.query(`
      ALTER TABLE session_attendance
      ADD COLUMN IF NOT EXISTS outside_radius_since TIMESTAMPTZ;
    `);
    await client.query(`
      ALTER TABLE session_attendance
      ADD COLUMN IF NOT EXISTS is_heading_there BOOLEAN;
    `);
    await client.query(`
      UPDATE session_attendance
      SET is_heading_there = rsvp_status IN ('heading_there', 'checked_in')
      WHERE is_heading_there IS NULL;
    `);
    await client.query(`
      ALTER TABLE session_attendance
      ALTER COLUMN is_heading_there SET DEFAULT false,
      ALTER COLUMN is_heading_there SET NOT NULL;
    `);
    // Rebuilding this constraint locks and scans the table, so only do it while it's still the old one.
    await client.query(`
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'session_attendance_rsvp_status_check'
            AND pg_get_constraintdef(oid) LIKE '%cancelled%'
        ) THEN
          ALTER TABLE session_attendance DROP CONSTRAINT IF EXISTS session_attendance_rsvp_status_check;
          ALTER TABLE session_attendance ADD CONSTRAINT session_attendance_rsvp_status_check
            CHECK (rsvp_status IN ('heading_there', 'checked_in', 'cancelled'));
        END IF;
      END $$;
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS push_subscriptions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        endpoint TEXT UNIQUE NOT NULL,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS groups (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS group_members (
        group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
        priority_updates BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (group_id, user_id)
      );
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS friendships (
        requester_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        addressee_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
        priority_updates BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (requester_id, addressee_id),
        CHECK (requester_id <> addressee_id)
      );
    `);
    await client.query(`ALTER TABLE group_members ADD COLUMN IF NOT EXISTS priority_updates BOOLEAN NOT NULL DEFAULT false;`);
    await client.query(`ALTER TABLE friendships ADD COLUMN IF NOT EXISTS priority_updates BOOLEAN NOT NULL DEFAULT false;`);
    await client.query(`
      ALTER TABLE sessions
      ADD COLUMN IF NOT EXISTS group_id UUID REFERENCES groups(id) ON DELETE SET NULL;
    `);
    await client.query(`
      ALTER TABLE sessions ADD COLUMN IF NOT EXISTS host_seen_at TIMESTAMPTZ;
      ALTER TABLE groups ADD COLUMN IF NOT EXISTS activity_type TEXT NOT NULL DEFAULT 'other';
      CREATE TABLE IF NOT EXISTS expo_push_tokens (
        token TEXT PRIMARY KEY,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS expo_push_tokens_user_id_idx ON expo_push_tokens (user_id);
    `);
    await client.query(`
      ALTER TABLE sessions ADD COLUMN IF NOT EXISTS recurrence TEXT NOT NULL DEFAULT 'none'
        CHECK (recurrence IN ('none', 'daily', 'weekly', 'monthly'));
      ALTER TABLE sessions ADD COLUMN IF NOT EXISTS repeat_days SMALLINT[] NOT NULL DEFAULT '{}';
      ALTER TABLE sessions ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'UTC';
      -- One-time move from the old weekly flag; a no-op once the column is gone.
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'sessions' AND column_name = 'recurs_weekly') THEN
          UPDATE sessions SET recurrence = 'weekly', repeat_days = ARRAY[EXTRACT(DOW FROM scheduled_at)::smallint]
          WHERE recurs_weekly;
          ALTER TABLE sessions DROP COLUMN recurs_weekly;
        END IF;
      END $$;
      DROP INDEX IF EXISTS sessions_recurring_idx;
      CREATE INDEX IF NOT EXISTS sessions_repeating_idx ON sessions (status) WHERE recurrence <> 'none';

      CREATE TABLE IF NOT EXISTS posts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        author_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        session_id UUID REFERENCES sessions(id) ON DELETE SET NULL,
        body TEXT NOT NULL,
        hidden BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      -- People search and suggestions look these up by user.
      CREATE INDEX IF NOT EXISTS group_members_user_id_idx ON group_members (user_id);
      CREATE INDEX IF NOT EXISTS session_attendance_user_id_idx ON session_attendance (user_id);
      CREATE INDEX IF NOT EXISTS posts_feed_idx ON posts (created_at DESC) WHERE NOT hidden;
      CREATE TABLE IF NOT EXISTS post_reports (
        post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        reporter_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (post_id, reporter_id)
      );
      CREATE TABLE IF NOT EXISTS user_blocks (
        blocker_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        blocked_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (blocker_id, blocked_id),
        CHECK (blocker_id <> blocked_id)
      );
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS sessions_host_id_idx ON sessions (host_id);
      CREATE INDEX IF NOT EXISTS sessions_group_id_idx ON sessions (group_id) WHERE group_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS friendships_addressee_id_idx ON friendships (addressee_id);
      CREATE INDEX IF NOT EXISTS push_subscriptions_user_id_idx ON push_subscriptions (user_id);
      CREATE INDEX IF NOT EXISTS users_display_name_lower_idx ON users (lower(display_name));
    `);
  } finally {
    await client.query("SELECT pg_advisory_unlock(394871)");
    client.release();
  }
}

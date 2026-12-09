// Development only: fills the database with test people so Friends, Groups and Discover have something to show.
//   npm run seed:test-users            add them (safe to run again)
//   npm run seed:test-users -- --remove   delete them and everything they made
// Every real account is put in their groups and gets a few friend requests, so suggestions show up for you.
import bcrypt from "bcryptjs";
import pg from "pg";

if (process.env.NODE_ENV === "production") {
  console.error("Refusing to seed test users in production.");
  process.exit(1);
}

const DOMAIN = "test.meetup.example";
const PASSWORD = "testpass123";
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? "postgres://meetup:meetup@localhost:5432/meetup" });

const people = [
  ["Maya Chen", "volleyball"], ["Jordan Reyes", "basketball"], ["Priya Patel", "chess"], ["Sam Okafor", "soccer"],
  ["Lena Fischer", "pottery"], ["Diego Alvarez", "pickleball"], ["Aisha Rahman", "board_games"], ["Kenji Watanabe", "video_games"],
  ["Chloe Martin", "running"], ["Marcus Bell", "basketball"], ["Nora Lindqvist", "climbing"], ["Ravi Iyer", "cricket"],
  ["Zoe Adams", "karaoke"], ["Tomás Silva", "tennis"], ["Hana Kim", "dnd"], ["Owen Brooks", "volleyball"],
];

const groups = [
  { name: "Sunset Volleyball Crew", activity: "volleyball", members: [0, 3, 5, 15, 8], blurb: "Beach doubles most evenings. All levels." },
  { name: "Thursday Chess Club", activity: "chess", members: [2, 6, 7, 14], blurb: "Casual and rated games, boards provided." },
  { name: "Pickup Hoops", activity: "basketball", members: [1, 9, 3, 10], blurb: "Full court runs, winners stay on." },
  { name: "Clay & Coffee", activity: "pottery", members: [4, 12, 11], blurb: "Wheel and hand-building, bring an apron." },
];

// Stories in every phase: hype before, live during, a recap after (pointing at the next run), and a plain update.
const posts = [
  [0, "Need two more for beach doubles tonight. Beginners welcome!", "before"],
  [2, "Blitz boards are out, come grab a seat!", "during"],
  [9, "Great run yesterday, 12 of us. Same time next week!", "after"],
  [14, "Starting a new D&D one-shot, looking for 3 players. No experience needed.", "before"],
  [12, "Anyone know a karaoke place with private booths?", null],
];

const email = (name) => `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@${DOMAIN}`;

async function remove() {
  const { rowCount } = await pool.query("DELETE FROM users WHERE email LIKE $1", [`%@${DOMAIN}`]);
  console.log(`Removed ${rowCount} test users (their groups, events and posts went with them).`);
}

async function seed() {
  const hash = await bcrypt.hash(PASSWORD, 10);
  const ids = [];
  for (const [name] of people) {
    const { rows } = await pool.query(
      `INSERT INTO users (email, password_hash, display_name) VALUES ($1, $2, $3)
       ON CONFLICT (email) DO UPDATE SET display_name = EXCLUDED.display_name RETURNING id`,
      [email(name), hash, name]
    );
    ids.push(rows[0].id);
  }
  const real = (await pool.query("SELECT id FROM users WHERE email NOT LIKE $1", [`%@${DOMAIN}`])).rows.map((r) => r.id);

  for (const g of groups) {
    const owner = ids[g.members[0]];
    let { rows } = await pool.query("SELECT id FROM groups WHERE name = $1 AND owner_id = $2", [g.name, owner]);
    if (!rows.length) {
      ({ rows } = await pool.query(
        "INSERT INTO groups (owner_id, name, description, activity_type) VALUES ($1, $2, $3, $4) RETURNING id",
        [owner, g.name, g.blurb, g.activity]
      ));
    }
    const groupId = rows[0].id;
    const members = [...g.members.map((i) => ids[i]), ...real];
    for (const [n, userId] of members.entries()) {
      await pool.query(
        "INSERT INTO group_members (group_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
        [groupId, userId, n === 0 ? "owner" : "member"]
      );
    }
  }

  // Each test person hosts one upcoming game, so profiles and "Into <activity>" search have something to find.
  for (const [i, [name, activity]] of people.entries()) {
    const title = `${name.split(" ")[0]}'s ${activity.replace("_", " ")}`;
    await pool.query(
      `INSERT INTO sessions (host_id, title, activity_type, scheduled_at, broadcast_radius_m, checkin_radius_m, shutoff_radius_m)
       SELECT $1, $2, $3, date_trunc('hour', now()) + ($4 || ' hours')::interval, 150, 40, 300
       WHERE NOT EXISTS (SELECT 1 FROM sessions WHERE host_id = $1 AND title = $2 AND status <> 'ended')`,
      [ids[i], title, activity, 24 + i * 9]
    );
  }

  // Two incoming requests and one friend per real account; the rest stay as suggestions.
  for (const me of real) {
    for (const [i, status] of [[1, "pending"], [4, "pending"], [0, "accepted"]]) {
      await pool.query(
        "INSERT INTO friendships (requester_id, addressee_id, status) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
        [ids[i], me, status]
      );
    }
  }

  const hosted = async (i) => (await pool.query(
    "SELECT id, title FROM sessions WHERE host_id = $1 AND status <> 'ended' ORDER BY scheduled_at LIMIT 1", [ids[i]]
  )).rows[0];
  const crowd = async (sessionId, from, n, rsvp) => {
    for (const userId of ids.slice(from, from + n)) {
      await pool.query(
        `INSERT INTO session_attendance (session_id, user_id, rsvp_status, is_heading_there) VALUES ($1, $2, $3, true)
         ON CONFLICT DO NOTHING`,
        [sessionId, userId, rsvp]
      );
    }
  };

  for (const [i, body, phase] of posts) {
    let sessionId = null;
    if (phase) {
      const next = await hosted(i);
      if (phase === "before") {
        sessionId = next.id;
        await crowd(sessionId, 3, 4, "heading_there");
      } else if (phase === "during") {
        sessionId = next.id;
        await pool.query("UPDATE sessions SET status = 'live', scheduled_at = now() - INTERVAL '20 minutes' WHERE id = $1", [sessionId]);
        await crowd(sessionId, 4, 6, "checked_in");
      } else {
        // Yesterday's run of the same game; the upcoming one becomes "next time".
        const { rows } = await pool.query(
          `INSERT INTO sessions (host_id, title, activity_type, status, scheduled_at, ended_at, broadcast_radius_m, checkin_radius_m, shutoff_radius_m)
           SELECT host_id, title, activity_type, 'ended', now() - INTERVAL '26 hours', now() - INTERVAL '24 hours', 150, 40, 300
           FROM sessions WHERE id = $1
             AND NOT EXISTS (SELECT 1 FROM sessions WHERE host_id = $2 AND title = $3 AND status = 'ended')
           RETURNING id`,
          [next.id, ids[i], next.title]
        );
        sessionId = rows[0]?.id ?? (await pool.query(
          "SELECT id FROM sessions WHERE host_id = $1 AND title = $2 AND status = 'ended'", [ids[i], next.title]
        )).rows[0].id;
        await crowd(sessionId, 1, 8, "checked_in");
      }
    }
    // Replace any older copy so re-running picks up new phases.
    await pool.query("DELETE FROM posts WHERE author_id = $1 AND body = $2", [ids[i], body]);
    await pool.query("INSERT INTO posts (author_id, body, session_id) VALUES ($1, $2, $3)", [ids[i], body, sessionId]);
  }

  console.log(`Seeded ${ids.length} test users, ${groups.length} groups and ${posts.length} posts; linked ${real.length} real accounts.`);
  console.log(`Sign in as any of them with ${email(people[0][0])} / ${PASSWORD}.`);
}

try {
  await (process.argv.includes("--remove") ? remove() : seed());
} finally {
  await pool.end();
}

// Pure event logic: no React Native imports, so `npm test` runs it under plain Node.

type SessionStatus = "scheduled" | "live" | "ended";

export interface Session {
  id: string;
  title: string;
  activity_type: ActivityType;
  description: string | null;
  status: SessionStatus;
  scheduled_at: string;
  duration_minutes: number;
  broadcast_radius_m: number;
  checkin_radius_m: number;
  shutoff_radius_m: number;
  ended_at: string | null;
  recurrence: Recurrence;
  repeat_days: number[];
  group_id: string | null;
  map_latitude?: number;
  map_longitude?: number;
  heading_there_count?: number;
  checked_in_count?: number;
  current_user_rsvp?: "heading_there" | "checked_in" | "cancelled" | null;
  current_user_is_heading_there?: boolean | null;
  host_name?: string;
  group_name?: string | null;
  in_my_group?: boolean;
}

export type Setting = "outdoor" | "indoor";
export type Recurrence = "none" | "daily" | "weekly" | "monthly";

// Ids match the API's list in apps/api/src/sessions/schemas.ts.
export const activities = [
  { id: "volleyball", label: "Volleyball", icon: "volleyball", setting: "outdoor" },
  { id: "basketball", label: "Basketball", icon: "basketball", setting: "outdoor" },
  { id: "football", label: "Football", icon: "football", setting: "outdoor" },
  { id: "soccer", label: "Soccer", icon: "soccer", setting: "outdoor" },
  { id: "cricket", label: "Cricket", icon: "cricket", setting: "outdoor" },
  { id: "tennis", label: "Tennis", icon: "tennis", setting: "outdoor" },
  { id: "pickleball", label: "Pickleball", icon: "racquetball", setting: "outdoor" },
  { id: "running", label: "Running", icon: "run", setting: "outdoor" },
  { id: "cycling", label: "Cycling", icon: "bike", setting: "outdoor" },
  { id: "hiking", label: "Hiking", icon: "hiking", setting: "outdoor" },
  { id: "frisbee", label: "Ultimate frisbee", icon: "disc", setting: "outdoor" },
  { id: "golf", label: "Golf", icon: "golf", setting: "outdoor" },
  { id: "skateboarding", label: "Skateboarding", icon: "skateboard", setting: "outdoor" },
  { id: "outdoor_other", label: "Something else", icon: "pine-tree", setting: "outdoor" },
  { id: "chess", label: "Chess", icon: "chess-knight", setting: "indoor" },
  { id: "board_games", label: "Board games", icon: "dice-multiple", setting: "indoor" },
  { id: "pottery", label: "Pottery", icon: "pot-mix", setting: "indoor" },
  { id: "karaoke", label: "Karaoke", icon: "microphone-variant", setting: "indoor" },
  { id: "bar_hopping", label: "Bar hopping", icon: "glass-cocktail", setting: "indoor" },
  { id: "painting", label: "Painting", icon: "palette", setting: "indoor" },
  { id: "dnd", label: "D&D", icon: "dice-d20", setting: "indoor" },
  { id: "video_games", label: "Video games", icon: "controller", setting: "indoor" },
  { id: "bowling", label: "Bowling", icon: "bowling", setting: "indoor" },
  { id: "climbing", label: "Climbing gym", icon: "carabiner", setting: "indoor" },
  { id: "trivia", label: "Trivia night", icon: "head-question", setting: "indoor" },
  { id: "dancing", label: "Dancing", icon: "dance-ballroom", setting: "indoor" },
  { id: "indoor_other", label: "Something else", icon: "sofa", setting: "indoor" },
] as const satisfies readonly { id: string; label: string; icon: string; setting: Setting }[];

// "other" is from before the indoor/outdoor split; old events still carry it.
export type ActivityType = (typeof activities)[number]["id"] | "other";

const byId = new Map<string, (typeof activities)[number]>(activities.map((a) => [a.id, a]));
export const activityIcon = (id: string) => byId.get(id)?.icon ?? "account-group";
export const activityLabel = (id: string) => byId.get(id)?.label ?? "Other";
export const activitySetting = (id: string): Setting | null => byId.get(id)?.setting ?? null;

export const endsAt = (s: Pick<Session, "scheduled_at" | "duration_minutes">) =>
  new Date(s.scheduled_at).getTime() + s.duration_minutes * 60_000;

export type TimeFrame = "any" | "morning" | "afternoon" | "evening" | "night";

// Hours from local midnight; night runs past midnight into the next morning.
export const timeFrames: Record<Exclude<TimeFrame, "any">, { label: string; from: number; to: number }> = {
  morning: { label: "Morning", from: 6, to: 12 },
  afternoon: { label: "Afternoon", from: 12, to: 17 },
  evening: { label: "Evening", from: 17, to: 22 },
  night: { label: "Late night", from: 22, to: 30 },
};

export interface EventFilters {
  search: string;
  setting: Setting | "all";
  activity: ActivityType | "all";
  minInterested: number;
  minHere: number;
  myGroupsOnly: boolean;
  liveOnly: boolean;
  /** Local date as YYYY-MM-DD, or null for any day. */
  day: string | null;
  timeFrame: TimeFrame;
}

export const defaultFilters: EventFilters = {
  search: "", setting: "all", activity: "all", minInterested: 0, minHere: 0, myGroupsOnly: false, liveOnly: false,
  day: null, timeFrame: "any",
};

export const activeFilterCount = (f: EventFilters) =>
  [f.setting !== "all" || f.activity !== "all", f.minInterested > 0, f.minHere > 0, f.myGroupsOnly, f.liveOnly,
    f.day !== null || f.timeFrame !== "any"].filter(Boolean).length;

export const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const midnight = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
};

// Does the event overlap the chosen day and/or time of day (local time)?
export function matchesWhen(e: Pick<Session, "scheduled_at" | "duration_minutes">, day: string | null, frame: TimeFrame): boolean {
  if (day === null && frame === "any") return true;
  const start = new Date(e.scheduled_at).getTime();
  const end = endsAt(e);
  const base = midnight(day ?? dayKey(new Date(start)));
  const [from, to] = frame === "any" ? [0, 24] : [timeFrames[frame].from, timeFrames[frame].to];
  return start < base + to * 3_600_000 && end > base + from * 3_600_000;
}

export function filterEvents(events: Session[], f: EventFilters): Session[] {
  const q = f.search.trim().toLowerCase();
  return events.filter((e) =>
    (!q || e.title.toLowerCase().includes(q) || (e.group_name ?? "").toLowerCase().includes(q)) &&
    (f.setting === "all" || activitySetting(e.activity_type) === f.setting) &&
    (f.activity === "all" || e.activity_type === f.activity) &&
    matchesWhen(e, f.day, f.timeFrame) &&
    (e.heading_there_count ?? 0) >= f.minInterested &&
    (e.checked_in_count ?? 0) >= f.minHere &&
    (!f.myGroupsOnly || e.in_my_group === true) &&
    (!f.liveOnly || e.status === "live")
  );
}

// Live first, then your groups, then soonest.
export function rankEvents(events: Session[]): Session[] {
  // Copy then sort: Hermes has no Array.prototype.toSorted yet.
  return [...events].sort((a, b) =>
    Number(b.status === "live") - Number(a.status === "live") ||
    Number(b.in_my_group === true) - Number(a.in_my_group === true) ||
    new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime()
  );
}

export type HostTab = "now" | "upcoming" | "past";

export function hostTab(s: Session, now = Date.now()): HostTab {
  if (s.status === "live") return "now";
  if (s.status === "ended" || endsAt(s) <= now) return "past";
  return "upcoming";
}

export function splitHosted(sessions: Session[], now = Date.now()): Record<HostTab, Session[]> {
  const out: Record<HostTab, Session[]> = { now: [], upcoming: [], past: [] };
  for (const s of sessions) out[hostTab(s, now)].push(s);
  out.upcoming.sort((a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime());
  out.past.sort((a, b) => new Date(b.scheduled_at).getTime() - new Date(a.scheduled_at).getTime());
  return out;
}

export function formatWhen(s: Pick<Session, "status" | "scheduled_at" | "duration_minutes">, now = Date.now()): string {
  if (s.status === "live") {
    const left = Math.max(0, Math.round((endsAt(s) - now) / 60_000));
    return left >= 60 ? `Live · ${Math.floor(left / 60)}h ${left % 60}m left` : `Live · ${left} min left`;
  }
  const at = new Date(s.scheduled_at);
  const time = at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const days = Math.round((startOfDay(at) - startOfDay(new Date(now))) / 86_400_000);
  if (days === 0) return `Today ${time}`;
  if (days === 1) return `Tomorrow ${time}`;
  if (days > 1 && days < 7) return `${at.toLocaleDateString(undefined, { weekday: "short" })} ${time}`;
  return `${at.toLocaleDateString(undefined, { month: "short", day: "numeric" })} ${time}`;
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

// Map's visible span -> nearby search radius, bucketed so small pans reuse the cached query.
export function searchRadiusM(latitudeDelta: number): number {
  const half = (latitudeDelta * 111_000) / 2;
  const buckets = [1000, 2500, 5000, 10000, 25000, 50000];
  return buckets.find((b) => b >= half) ?? 50000;
}

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function describeRepeat(s: Pick<Session, "recurrence" | "repeat_days" | "scheduled_at">): string | null {
  if (s.recurrence === "daily") return "Every day";
  if (s.recurrence === "monthly") return `Monthly on the ${ordinal(new Date(s.scheduled_at).getDate())}`;
  if (s.recurrence === "weekly") {
    const days = s.repeat_days.length ? s.repeat_days : [new Date(s.scheduled_at).getDay()];
    return `Every ${[...days].sort().map((d) => WEEKDAY_SHORT[d]).join(", ")}`;
  }
  return null;
}

const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

export type Phase = "before" | "during" | "after" | "update";

// The badge at the top of a story.
export function storyLabel(phase: Phase, session: Pick<Session, "status" | "scheduled_at" | "duration_minutes"> | null, now = Date.now()): string {
  if (phase === "during") return "Live now";
  if (phase === "after") return "Recap";
  if (phase === "update" || !session) return "Update";
  const minutes = Math.round((new Date(session.scheduled_at).getTime() - now) / 60_000);
  if (minutes <= 0) return "Starting now";
  if (minutes < 60) return `Starts in ${minutes} min`;
  if (minutes < 12 * 60) return `Starts in ${Math.round(minutes / 60)}h`;
  return formatWhen(session, now);
}

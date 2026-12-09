// Pure event logic: no React Native imports, so `npm test` runs it under plain Node.

export type ActivityType = "volleyball" | "basketball" | "soccer" | "running" | "other";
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
  recurs_weekly: boolean;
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

export const activities: { id: ActivityType; label: string; icon: string }[] = [
  { id: "volleyball", label: "Volleyball", icon: "volleyball" },
  { id: "basketball", label: "Basketball", icon: "basketball" },
  { id: "soccer", label: "Soccer", icon: "soccer" },
  { id: "running", label: "Running", icon: "run" },
  { id: "other", label: "Other", icon: "account-group" },
];

export const activityIcon = (id: string) => activities.find((a) => a.id === id)?.icon ?? "account-group";
export const activityLabel = (id: string) => activities.find((a) => a.id === id)?.label ?? "Other";

export const endsAt = (s: Pick<Session, "scheduled_at" | "duration_minutes">) =>
  new Date(s.scheduled_at).getTime() + s.duration_minutes * 60_000;

export interface EventFilters {
  search: string;
  activity: ActivityType | "all";
  minInterested: number;
  minHere: number;
  myGroupsOnly: boolean;
  liveOnly: boolean;
}

export const defaultFilters: EventFilters = {
  search: "", activity: "all", minInterested: 0, minHere: 0, myGroupsOnly: false, liveOnly: false,
};

export const activeFilterCount = (f: EventFilters) =>
  [f.activity !== "all", f.minInterested > 0, f.minHere > 0, f.myGroupsOnly, f.liveOnly].filter(Boolean).length;

export function filterEvents(events: Session[], f: EventFilters): Session[] {
  const q = f.search.trim().toLowerCase();
  return events.filter((e) =>
    (!q || e.title.toLowerCase().includes(q) || (e.group_name ?? "").toLowerCase().includes(q)) &&
    (f.activity === "all" || e.activity_type === f.activity) &&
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

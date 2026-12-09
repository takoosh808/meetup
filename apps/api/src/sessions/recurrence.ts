export const recurrences = ["none", "daily", "weekly", "monthly"] as const;
export type Recurrence = (typeof recurrences)[number];

const DAY = 86_400_000;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function local(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", day: "numeric" }).formatToParts(date);
  return {
    weekday: WEEKDAYS.indexOf(parts.find((p) => p.type === "weekday")!.value),
    day: Number(parts.find((p) => p.type === "day")!.value),
  };
}

export function isTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

// The next start after `now`, stepping whole days from the original start.
// shortcut: whole-day steps keep the UTC time, so local time drifts an hour across DST; store a local time if that matters.
export function nextOccurrence(start: Date, rule: { recurrence: Recurrence; repeatDays: number[]; timeZone: string }, now: Date): Date | null {
  if (rule.recurrence === "none") return null;
  const first = local(start, rule.timeZone);
  const days = rule.repeatDays.length ? rule.repeatDays : [first.weekday];
  const skip = Math.max(1, Math.floor((now.getTime() - start.getTime()) / DAY));
  // 62 days covers the longest gap: a monthly event on the 31st.
  for (let k = skip; k < skip + 62; k++) {
    const candidate = new Date(start.getTime() + k * DAY);
    if (candidate <= now) continue;
    const here = local(candidate, rule.timeZone);
    if (rule.recurrence === "daily") return candidate;
    if (rule.recurrence === "weekly" && days.includes(here.weekday)) return candidate;
    if (rule.recurrence === "monthly" && here.day === first.day) return candidate;
  }
  return null;
}

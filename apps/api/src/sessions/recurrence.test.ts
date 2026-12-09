import { describe, expect, it } from "vitest";
import { nextOccurrence } from "./recurrence";

// Tuesday 2026-12-08, 19:00 in Los Angeles = Wednesday 03:00 UTC.
const start = new Date("2026-12-09T03:00:00Z");
const la = "America/Los_Angeles";

describe("nextOccurrence", () => {
  it("returns nothing for one-off events", () => {
    expect(nextOccurrence(start, { recurrence: "none", repeatDays: [], timeZone: la }, start)).toBeNull();
  });

  it("repeats daily at the same time", () => {
    const now = new Date("2026-12-09T05:00:00Z");
    expect(nextOccurrence(start, { recurrence: "daily", repeatDays: [], timeZone: la }, now)?.toISOString()).toBe("2026-12-10T03:00:00.000Z");
  });

  it("uses local weekdays, not UTC ones", () => {
    // Tuesdays and Thursdays in LA: after Tue Dec 8 comes Thu Dec 10 (= Fri 03:00 UTC).
    const next = nextOccurrence(start, { recurrence: "weekly", repeatDays: [2, 4], timeZone: la }, new Date("2026-12-09T05:00:00Z"));
    expect(next?.toISOString()).toBe("2026-12-11T03:00:00.000Z");
  });

  it("defaults weekly to the event's own weekday", () => {
    const next = nextOccurrence(start, { recurrence: "weekly", repeatDays: [], timeZone: la }, new Date("2026-12-09T05:00:00Z"));
    expect(next?.toISOString()).toBe("2026-12-16T03:00:00.000Z");
  });

  it("repeats monthly on the same local day of the month", () => {
    const next = nextOccurrence(start, { recurrence: "monthly", repeatDays: [], timeZone: la }, new Date("2026-12-09T05:00:00Z"));
    expect(next?.toISOString()).toBe("2027-01-09T03:00:00.000Z");
  });

  it("skips ahead when the series lapsed for weeks", () => {
    const next = nextOccurrence(start, { recurrence: "weekly", repeatDays: [2], timeZone: la }, new Date("2027-02-01T00:00:00Z"));
    expect(next?.toISOString()).toBe("2027-02-03T03:00:00.000Z");
  });
});

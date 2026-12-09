import assert from "node:assert/strict";
import { test } from "node:test";
import { dayKey, storyLabel, defaultFilters, describeRepeat, filterEvents, formatWhen, matchesWhen, rankEvents, searchRadiusM, splitHosted, type Session } from "./events.ts";

const base: Session = {
  id: "a", title: "Beach volleyball", activity_type: "volleyball", description: null, status: "scheduled",
  scheduled_at: new Date(Date.now() + 3_600_000).toISOString(), duration_minutes: 120,
  broadcast_radius_m: 150, checkin_radius_m: 40, shutoff_radius_m: 300, ended_at: null,
  recurrence: "none", repeat_days: [], group_id: null, heading_there_count: 3, checked_in_count: 0,
};

test("filters by search, activity, counts and groups", () => {
  const events: Session[] = [
    base,
    { ...base, id: "b", title: "Pickup hoops", activity_type: "basketball", heading_there_count: 12, checked_in_count: 6, in_my_group: true },
    { ...base, id: "c", title: "Morning run", activity_type: "running", group_name: "Volleyball Crew" },
  ];
  assert.deepEqual(filterEvents(events, { ...defaultFilters, search: "volley" }).map((e) => e.id), ["a", "c"]);
  assert.deepEqual(filterEvents(events, { ...defaultFilters, activity: "basketball" }).map((e) => e.id), ["b"]);
  assert.deepEqual(filterEvents(events, { ...defaultFilters, minInterested: 10 }).map((e) => e.id), ["b"]);
  assert.deepEqual(filterEvents(events, { ...defaultFilters, minHere: 5 }).map((e) => e.id), ["b"]);
  assert.deepEqual(filterEvents(events, { ...defaultFilters, myGroupsOnly: true }).map((e) => e.id), ["b"]);
});

test("ranks live first, then my groups, then soonest", () => {
  const later = { ...base, id: "later", scheduled_at: new Date(Date.now() + 9e6).toISOString() };
  const mine = { ...later, id: "mine", in_my_group: true };
  const live = { ...later, id: "live", status: "live" as const };
  assert.deepEqual(rankEvents([later, base, mine, live]).map((e) => e.id), ["live", "mine", "a", "later"]);
});

test("splits hosted events into now, upcoming and past", () => {
  const now = Date.now();
  const tabs = splitHosted([
    { ...base, id: "live", status: "live" },
    { ...base, id: "soon" },
    { ...base, id: "ended", status: "ended" },
    { ...base, id: "lapsed", scheduled_at: new Date(now - 5 * 3_600_000).toISOString() },
  ], now);
  assert.deepEqual(tabs.now.map((e) => e.id), ["live"]);
  assert.deepEqual(tabs.upcoming.map((e) => e.id), ["soon"]);
  assert.deepEqual(tabs.past.map((e) => e.id).sort(), ["ended", "lapsed"]);
});

test("formats live time left and relative days", () => {
  const now = Date.now();
  assert.equal(formatWhen({ status: "live", scheduled_at: new Date(now).toISOString(), duration_minutes: 45 }, now), "Live · 45 min left");
  assert.match(formatWhen({ status: "scheduled", scheduled_at: new Date(now + 86_400_000).toISOString(), duration_minutes: 60 }, now), /^Tomorrow /);
});

test("buckets the map span into a search radius", () => {
  assert.equal(searchRadiusM(0.01), 1000);
  assert.equal(searchRadiusM(0.05), 5000);
  assert.equal(searchRadiusM(5), 50000);
});

test("filters by indoor or outdoor", () => {
  const chess = { ...base, id: "chess", activity_type: "chess" as const };
  assert.deepEqual(filterEvents([base, chess], { ...defaultFilters, setting: "indoor" }).map((e) => e.id), ["chess"]);
  assert.deepEqual(filterEvents([base, chess], { ...defaultFilters, setting: "outdoor" }).map((e) => e.id), ["a"]);
});

test("matches a day and a time of day by overlap", () => {
  const at = (y: number, m: number, d: number, h: number) => new Date(y, m - 1, d, h).toISOString();
  const evening = { scheduled_at: at(2027, 3, 5, 18), duration_minutes: 120 };
  assert.equal(matchesWhen(evening, "2027-03-05", "any"), true);
  assert.equal(matchesWhen(evening, "2027-03-06", "any"), false);
  assert.equal(matchesWhen(evening, "2027-03-05", "evening"), true);
  assert.equal(matchesWhen(evening, "2027-03-05", "morning"), false);
  assert.equal(matchesWhen(evening, null, "evening"), true);
  // 23:00 to 01:00 is "late night" on the day it starts.
  assert.equal(matchesWhen({ scheduled_at: at(2027, 3, 5, 23), duration_minutes: 120 }, "2027-03-05", "night"), true);
  assert.equal(dayKey(new Date(2027, 0, 9)), "2027-01-09");
});

test("describes repeat rules", () => {
  const at = new Date(2027, 2, 2, 19).toISOString(); // a Tuesday, the 2nd
  assert.equal(describeRepeat({ recurrence: "none", repeat_days: [], scheduled_at: at }), null);
  assert.equal(describeRepeat({ recurrence: "weekly", repeat_days: [4, 2], scheduled_at: at }), "Every Tue, Thu");
  assert.equal(describeRepeat({ recurrence: "weekly", repeat_days: [], scheduled_at: at }), "Every Tue");
  assert.equal(describeRepeat({ recurrence: "monthly", repeat_days: [], scheduled_at: at }), "Monthly on the 2nd");
});

test("labels stories by where the event is", () => {
  const now = Date.UTC(2027, 2, 2, 12);
  const at = (min: number) => ({ status: "scheduled" as const, scheduled_at: new Date(now + min * 60_000).toISOString(), duration_minutes: 60 });
  assert.equal(storyLabel("before", at(45), now), "Starts in 45 min");
  assert.equal(storyLabel("before", at(150), now), "Starts in 3h");
  assert.equal(storyLabel("before", at(-5), now), "Starting now");
  assert.match(storyLabel("before", at(26 * 60), now), /^Tomorrow /);
  assert.equal(storyLabel("during", at(-5), now), "Live now");
  assert.equal(storyLabel("after", at(-120), now), "Recap");
  assert.equal(storyLabel("update", null, now), "Update");
});

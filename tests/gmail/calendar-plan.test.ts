// Calendar plan core. Validates: Requirements 15.16, 15.17
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CREATED_BY,
  cycleToEvents,
  fnv1a64,
  isComplete,
  isInfo,
  eventId,
  expandOccurrences,
  findConflicts,
  firstOccurrence,
  normalizePlan,
  parseTime,
  toGoogleEvent,
  weekdayOf,
  type PlanEvent,
} from "../../src/lib/calendar/plan.ts";

const TZ = "America/Los_Angeles";
const TODAY = "2025-01-06"; // a Monday

function plan(events: unknown[]): PlanEvent[] {
  const r = normalizePlan(events, { timezone: TZ, today: TODAY });
  assert.ok(r.ok, JSON.stringify(!r.ok && r.errors));
  return r.events;
}

/** "Monday code 8 AM to noon, gym at 4 PM, cook chicken and track 100 g protein.
 *  Tuesday no gym, code 4 PM to 8 PM, cook chicken." as a model would pass it. */
const USER_EXAMPLE = [
  { title: "Code", days: ["Monday"], start: "8 AM", end: "noon" },
  { title: "Gym", days: ["Monday"], start: "4 PM" },
  { title: "Cook chicken", days: ["Monday"], notes: "Track 100 g protein" },
  { title: "Code", days: ["Tuesday"], start: "4 PM", end: "8 PM" },
  { title: "Cook chicken", days: ["Tuesday"] },
];

test("parseTime handles am/pm, 24 h, noon, and midnight", () => {
  assert.equal(parseTime("8 AM"), "08:00");
  assert.equal(parseTime("4pm"), "16:00");
  assert.equal(parseTime("8:30 p.m."), "20:30");
  assert.equal(parseTime("12 PM"), "12:00");
  assert.equal(parseTime("12 AM"), "00:00");
  assert.equal(parseTime("16:00"), "16:00");
  assert.equal(parseTime("7:05"), "07:05");
  assert.equal(parseTime("noon"), "12:00");
  assert.equal(parseTime("Midnight"), "00:00");
  assert.equal(parseTime("8"), null);
  assert.equal(parseTime("13 pm"), null);
  assert.equal(parseTime("25:00"), null);
});

test("user example normalizes to the expected events", () => {
  const events = plan(USER_EXAMPLE);
  assert.equal(events.length, 5);
  const [monCode, gym, monCook, tueCode, tueCook] = events;

  assert.deepEqual(
    [monCode.days, monCode.start, monCode.end, monCode.recurrence, monCode.durationAssumed],
    [["MO"], "08:00", "12:00", "weekly", undefined],
  );
  assert.deepEqual([gym.days, gym.start, gym.end, gym.durationAssumed], [["MO"], "16:00", "17:00", true]);
  // Changed deliberately in 16.5 (Requirement 16.9): cooking with no time now
  // gets a suggested 13:00 reminder (15 min, 10-min popup) instead of missing start.
  assert.deepEqual(
    [monCook.days, monCook.missing, monCook.notes, monCook.start, monCook.end, monCook.kind, monCook.suggested, monCook.reminderMinutes],
    [["MO"], [], "Track 100 g protein", "13:00", "13:15", "reminder", { start: true }, 10],
  );
  assert.deepEqual([tueCode.days, tueCode.start, tueCode.end, tueCode.kind], [["TU"], "16:00", "20:00", "block"]);
  assert.deepEqual([tueCook.days, tueCook.missing, tueCook.start, tueCook.suggested], [["TU"], [], "13:00", { start: true }]);
  assert.deepEqual([monCode.kind, gym.kind, gym.suggested], ["block", "block", undefined]);
  assert.equal(events.some((e) => e.title === "Gym" && e.days.includes("TU")), false);

  assert.equal(new Set(events.map((e) => e.key)).size, 5);
  assert.match(toGoogleEvent(monCode, { timezone: TZ, startDate: TODAY }).recurrence![0], /BYDAY=MO$/);
});

test("missing start blocks creation when no default applies", () => {
  const [call] = plan([{ title: "Call the bank", days: ["Monday"] }]);
  assert.deepEqual([call.missing, call.start, call.suggested, call.kind], [["start"], undefined, undefined, "block"]);
  assert.throws(() => toGoogleEvent(call, { timezone: TZ, startDate: TODAY }), /event_incomplete/);
  assert.equal(expandOccurrences([call], { today: TODAY }).length, 0);
});

test("end before start is an error; midnight end is allowed", () => {
  const bad = normalizePlan([{ title: "X", days: ["MO"], start: "5 PM", end: "3 PM" }], { timezone: TZ, today: TODAY });
  assert.ok(!bad.ok);
  assert.equal(bad.errors[0].code, "end_before_start");
  const [late] = plan([{ title: "Late", days: ["FR"], start: "10 PM", end: "midnight" }]);
  const g = toGoogleEvent(late, { timezone: TZ, startDate: "2025-01-10" });
  assert.equal(g.start.dateTime, "2025-01-10T22:00:00");
  assert.equal(g.end.dateTime, "2025-01-11T00:00:00");
});

test("titles are capped at 100 characters and limits are enforced", () => {
  const [e] = plan([{ title: "a".repeat(150), days: ["MO"], start: "9am" }]);
  assert.equal(e.title.length, 100);
  const many = Array.from({ length: 31 }, (_, i) => ({ title: `E${i}`, days: ["MO"] }));
  const r = normalizePlan(many, { timezone: TZ, today: TODAY });
  assert.ok(!r.ok);
  assert.equal(r.errors[0].code, "too_many_events");
});

test("Google body has wall-clock times, timezone, RRULE with UNTIL, reminder, notes", () => {
  const [e] = plan([
    { title: "Run", days: ["WE", "mo"], start: "6:30am", end: "7:15am", until: "2025-03-31", reminderMinutes: 10, notes: "Easy pace" },
  ]);
  assert.deepEqual(e.days, ["MO", "WE"]);
  const g = toGoogleEvent(e, { timezone: TZ, startDate: TODAY });
  assert.deepEqual(g.start, { dateTime: "2025-01-06T06:30:00", timeZone: TZ });
  assert.deepEqual(g.end, { dateTime: "2025-01-06T07:15:00", timeZone: TZ });
  assert.deepEqual(g.recurrence, ["RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20250331T235959Z"]);
  assert.deepEqual(g.reminders, { useDefault: false, overrides: [{ method: "popup", minutes: 10 }] });
  assert.equal(g.description, `Easy pace\n\n${CREATED_BY}`);

  const [once] = plan([{ title: "Dentist", date: "2025-01-09", start: "3pm" }]);
  assert.equal(once.recurrence, "once");
  const og = toGoogleEvent(once, { timezone: TZ, startDate: "2025-01-09" });
  assert.equal(og.recurrence, undefined);
  assert.equal(og.reminders, undefined);
});

test("firstOccurrence picks the next matching local day", () => {
  const [tue, mon, once, later] = plan([
    { title: "A", days: ["TU"], start: "9am" },
    { title: "B", days: ["MO"], start: "9am" },
    { title: "C", date: "2025-01-20", start: "9am" },
    { title: "D", days: ["MO"], date: "2025-01-15", start: "9am" },
  ]);
  assert.equal(firstOccurrence(tue, TODAY, TZ), "2025-01-07");
  assert.equal(firstOccurrence(mon, TODAY, TZ), "2025-01-06");
  assert.equal(firstOccurrence(once, TODAY, TZ), "2025-01-20");
  assert.equal(firstOccurrence(later, TODAY, TZ), "2025-01-20");
  assert.equal(weekdayOf("2025-01-20"), "MO");
});

test("eventId is deterministic, base32hex, 26–40 chars, and input-sensitive", () => {
  const a = eventId("plan1", "k1", "sub");
  assert.equal(a, eventId("plan1", "k1", "sub"));
  assert.match(a, /^[a-v0-9]{26,40}$/);
  const others = [eventId("plan2", "k1", "sub"), eventId("plan1", "k2", "sub"), eventId("plan1", "k1", "sub2")];
  for (const o of others) {
    assert.notEqual(o, a);
    assert.match(o, /^[a-v0-9]{26,40}$/);
  }
  // Property: random inputs always give valid, distinct IDs.
  const seen = new Set<string>();
  for (let i = 0; i < 500; i++) {
    const id = eventId(`p${i % 7}`, `k${i}`, `s${Math.random()}`);
    assert.match(id, /^[a-v0-9]{26,40}$/);
    seen.add(id);
  }
  assert.equal(seen.size, 500);
});

test("conflicts include calendar overlaps, plan-internal overlaps, and ignore own events", () => {
  const events = plan([
    { title: "Code", days: ["MO"], start: "8 AM", end: "noon" },
    { title: "Standup", days: ["MO"], start: "11:30", end: "12:30" },
  ]);
  const occ = expandOccurrences(events, { today: TODAY });
  assert.equal(occ.length, 4); // two Mondays in 14 days, two events each
  const existing = [
    { id: "abc", summary: "Dentist", start: "2025-01-06T09:00", end: "2025-01-06T10:00", htmlLink: "https://www.google.com/calendar/event?eid=x" },
    { id: "free", summary: "Lunch", start: "2025-01-06T13:00", end: "2025-01-06T14:00" },
    { id: "own", summary: "Code", start: "2025-01-13T08:00", end: "2025-01-13T12:00" },
  ];
  const conflicts = findConflicts(occ, existing, { ignoreIds: new Set(["own"]) });
  const calendar = conflicts.filter((c) => c.conflictsWith.source === "calendar");
  assert.deepEqual(calendar.map((c) => [c.eventKey, c.occurrenceStart, c.conflictsWith.summary]), [
    [events[0].key, "2025-01-06T08:00", "Dentist"],
  ]);
  assert.equal(calendar[0].conflictsWith.htmlLink, existing[0].htmlLink);
  const internal = conflicts.filter((c) => c.conflictsWith.source === "plan");
  assert.equal(internal.length, 2);
  assert.ok(internal.every((c) => c.eventKey === events[0].key && c.conflictsWith.eventKey === events[1].key));
});

// ---------- Requirement 16.9: recurrence kinds, suggested times, reminders ----------

test("suggested defaults: workout 08:00 block, cooking 13:00 and coding 14:00 reminders", () => {
  const [gym, lunch, code, other] = plan([
    { title: "Gym", days: ["MO"] },
    { title: "Lunch prep", days: ["MO"] },
    { title: "Code for 5 hours", days: ["MO"] },
    { title: "Call the bank", days: ["MO"] },
  ]);
  assert.deepEqual(
    [gym.start, gym.end, gym.kind, gym.suggested, gym.durationAssumed, gym.reminderMinutes],
    ["08:00", "09:00", "block", { start: true }, true, undefined],
  );
  assert.deepEqual([lunch.start, lunch.end, lunch.kind, lunch.suggested], ["13:00", "13:15", "reminder", { start: true }]);
  // A "code for 5 hours" goal is a 15-min reminder, not a 5-hour block.
  assert.deepEqual(
    [code.start, code.end, code.kind, code.suggested, code.reminderMinutes, code.missing],
    ["14:00", "14:15", "reminder", { start: true }, 10, []],
  );
  assert.deepEqual([other.missing, other.suggested], [["start"], undefined]);
  // Defaults are configurable.
  const r = normalizePlan([{ title: "Gym", days: ["MO"] }], { timezone: TZ, today: TODAY, defaults: [] });
  assert.ok(r.ok);
  assert.deepEqual(r.events[0].missing, ["start"]);
});

test("coding becomes a block when asked explicitly or given start and end; user reminder kept", () => {
  const [ranged, timeBlock, explicit, user] = plan([
    { title: "Code for 5 hours", days: ["TU"], start: "2 PM", end: "7 PM" },
    { title: "Time-block coding", days: ["WE"] },
    { title: "Study", days: ["TH"], start: "9 AM", kind: "block" },
    { title: "Study", days: ["FR"], start: "9 AM", reminderMinutes: 30 },
  ]);
  assert.deepEqual([ranged.kind, ranged.start, ranged.end, ranged.suggested], ["block", "14:00", "19:00", undefined]);
  assert.deepEqual([timeBlock.kind, timeBlock.start, timeBlock.end], ["block", "14:00", "15:00"]);
  assert.deepEqual([explicit.kind, explicit.end, explicit.reminderMinutes], ["block", "10:00", undefined]);
  assert.deepEqual([user.kind, user.end, user.reminderMinutes], ["reminder", "09:15", 30]);
  const g = toGoogleEvent(user, { timezone: TZ, startDate: "2025-01-10" });
  assert.deepEqual(g.reminders, { useDefault: false, overrides: [{ method: "popup", minutes: 30 }] });
});

test("daily and interval RRULEs with UNTIL; interval first occurrence is the anchor", () => {
  const [daily, every3, late] = plan([
    { title: "Stretch", recurrence: "daily", days: ["MO"], start: "7 AM", until: "2025-02-01" },
    { title: "Long walk", recurrence: "interval", intervalDays: 3, startDate: "2025-01-08", start: "6 PM" },
    { title: "Swim", recurrence: "interval", intervalDays: 4, startDate: "2025-01-01", start: "6 AM" },
  ]);
  assert.deepEqual(daily.days, []);
  const dg = toGoogleEvent(daily, { timezone: TZ, startDate: firstOccurrence(daily, TODAY, TZ)! });
  assert.deepEqual(dg.recurrence, ["RRULE:FREQ=DAILY;UNTIL=20250201T235959Z"]);
  assert.equal(dg.start.dateTime, "2025-01-06T07:00:00");

  assert.equal(firstOccurrence(every3, TODAY, TZ), "2025-01-08");
  const ig = toGoogleEvent(every3, { timezone: TZ, startDate: "2025-01-08" });
  assert.deepEqual(ig.recurrence, ["RRULE:FREQ=DAILY;INTERVAL=3"]);
  assert.equal(ig.start.dateTime, "2025-01-08T18:00:00");
  // A past anchor rolls forward on the cycle: 01-01 + 4k ≥ 01-06 → 01-09.
  assert.equal(firstOccurrence(late, TODAY, TZ), "2025-01-09");

  const occ = expandOccurrences([daily, every3], { today: TODAY });
  assert.equal(occ.filter((o) => o.eventKey === daily.key).length, 14);
  assert.deepEqual(
    occ.filter((o) => o.eventKey === every3.key).map((o) => o.start.slice(0, 10)),
    ["2025-01-08", "2025-01-11", "2025-01-14", "2025-01-17"],
  );

  const bad = normalizePlan([{ title: "X", recurrence: "interval", intervalDays: 1, start: "9am" }], { timezone: TZ, today: TODAY });
  assert.ok(!bad.ok);
  assert.equal(bad.errors[0].code, "invalid_interval");
});

test("cycleToEvents gives interval events with day offsets; rest is an info row", () => {
  const raw = cycleToEvents(["Dips + pull-ups", "Push + legs", "Rest"], TODAY);
  assert.deepEqual(raw.map((e) => [e.intervalDays, e.startDate]), [
    [3, "2025-01-06"],
    [3, "2025-01-07"],
    [3, "2025-01-08"],
  ]);
  const [a, b, rest] = plan(raw);
  assert.deepEqual([a.kind, a.start, a.suggested, b.start], ["block", "08:00", { start: true }, "08:00"]);
  assert.match(a.assumption ?? "", /3-day cycle/);
  assert.deepEqual([rest.kind, rest.start, rest.missing, isInfo(rest), isComplete(rest)], ["info", undefined, [], true, false]);
  assert.equal(firstOccurrence(rest, TODAY, TZ), "2025-01-08");

  const occ = expandOccurrences([a, b, rest], { today: TODAY });
  assert.ok(occ.every((o) => o.eventKey !== rest.key));
  assert.deepEqual(occ.slice(0, 2).map((o) => o.start), ["2025-01-06T08:00", "2025-01-07T08:00"]);
  const existing = [{ summary: "All day thing", start: "2025-01-08T07:00", end: "2025-01-08T10:00" }];
  assert.deepEqual(findConflicts(occ, existing), []); // rest day (01-08) has no occurrence
  assert.throws(() => cycleToEvents(["Only one"], TODAY), /invalid_cycle_length/);

  const timed = plan(cycleToEvents(["Dips", "Legs", "Rest"], TODAY, "7 AM"));
  assert.deepEqual(timed.map((e) => e.start), ["07:00", "07:00", undefined]);
  assert.equal(timed[0].suggested, undefined);

  // The weekly reading of the same cycle stays possible.
  const weekly = plan([
    { title: "Dips + pull-ups", days: ["MO", "TH", "SU"], assumption: "Mapped the 3-day cycle onto weekdays." },
    { title: "Push + legs", days: ["TU", "FR"] },
    { title: "Rest", days: ["WE", "SA"] },
  ]);
  assert.deepEqual(weekly.map((e) => [e.recurrence, e.kind, e.days.join(",")]), [
    ["weekly", "block", "MO,TH,SU"],
    ["weekly", "block", "TU,FR"],
    ["weekly", "info", "WE,SA"],
  ]);
  assert.equal(weekly[0].assumption, "Mapped the 3-day cycle onto weekdays.");
});

test("event keys are deterministic, include recurrence fields, and keep legacy keys for weekly blocks", () => {
  const input = { title: "Walk", recurrence: "interval", intervalDays: 3, startDate: "2025-01-08", start: "6 PM" };
  const [k1] = plan([input]);
  const [k2] = plan([input]);
  const [k3] = plan([{ ...input, intervalDays: 4 }]);
  const [k4] = plan([{ ...input, startDate: "2025-01-09" }]);
  assert.equal(k1.key, k2.key);
  assert.notEqual(k1.key, k3.key);
  assert.notEqual(k1.key, k4.key);

  const [legacy] = plan([{ title: "Code", days: ["MO"], start: "8 AM", end: "noon" }]);
  const expected = fnv1a64(JSON.stringify(["Code", ["MO"], "", "08:00", "12:00", "", "", "weekly", ""]))
    .toString(16)
    .padStart(16, "0");
  assert.equal(legacy.key, expected);
});

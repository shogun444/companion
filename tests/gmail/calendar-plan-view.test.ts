import { test } from "node:test";
import assert from "node:assert/strict";
import { cycleToEvents, normalizePlan, type Weekday } from "../../src/lib/calendar/plan.ts";
import {
  formatDuration,
  formatPlanDate,
  formatPlanTime,
  groupPlanRows,
  patternOf,
  type PatternFields,
} from "../../src/lib/calendar/plan-view.ts";

const TODAY = "2025-01-05"; // a Sunday

function plan(raw: unknown[]) {
  const r = normalizePlan(raw, { timezone: "Asia/Kolkata", today: TODAY });
  assert.ok(r.ok, JSON.stringify(!r.ok && r.errors));
  return r.events;
}

test("formatters are locale-free", () => {
  assert.equal(formatPlanDate("2025-01-05"), "Sun 5 Jan");
  assert.equal(formatPlanTime("08:00"), "8:00 AM");
  assert.equal(formatPlanTime("00:30"), "12:30 AM");
  assert.equal(formatPlanTime("13:05"), "1:05 PM");
  assert.equal(formatDuration(60), "1 h");
  assert.equal(formatDuration(15), "15 min");
  assert.equal(formatDuration(90), "1 h 30 min");
});

test("groupPlanRows groups the spec routine by schedule pattern", () => {
  const events = plan([
    { title: "Weighted dips + pull-ups", days: ["SU", "MO", "TH"], recurrence: "weekly" },
    { title: "Push + legs", days: ["TU", "FR"], recurrence: "weekly" },
    { title: "Rest day", days: ["WE", "SA"], recurrence: "weekly", kind: "info" },
    { title: "Coding goal", recurrence: "daily", kind: "reminder" },
    { title: "Cook chicken", recurrence: "daily", kind: "reminder", notes: "aim for 100 g protein" },
  ]);
  const groups = groupPlanRows(events);
  assert.deepEqual(
    groups.map((g) => g.label),
    ["Monday, Thursday, Sunday", "Tuesday, Friday", "Wednesday, Saturday", "Every day"],
  );
  // Inside a group rows are ordered by start time: cooking 13:00 before coding 14:00.
  assert.deepEqual(groups[3].items.map((e) => e.title), ["Cook chicken", "Coding goal"]);
});

test("interval, one-time, all-week, and undated rows get their own labels", () => {
  const events = plan([
    ...cycleToEvents(["Dips", "Push", "Rest"], "2025-01-06", "08:00"),
    { title: "Dentist", date: "2025-01-09", start: "10:00", recurrence: "once" },
    { title: "Walk", days: ["MO", "TU", "WE", "TH", "FR", "SA", "SU"], start: "06:00" },
    { title: "Read", start: "21:00" },
  ]);
  const labels = groupPlanRows(events).map((g) => g.label);
  assert.deepEqual(labels, [
    "Every 3 days starting Mon 6 Jan",
    "Every 3 days starting Tue 7 Jan",
    "Every 3 days starting Wed 8 Jan",
    "Thu 9 Jan",
    "Every day",
    "Day needed",
  ]);
  assert.equal(
    patternOf({ recurrence: "weekly", days: ["MO"], until: "2025-02-28" }).label,
    "Monday, until Fri 28 Feb",
  );
});

test("grouping keeps every row exactly once and rows in a group share one pattern", () => {
  const days: Weekday[] = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
  const recurrences = ["weekly", "daily", "interval", "once"] as const;
  let seed = 7;
  const rand = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  for (let run = 0; run < 200; run++) {
    const rows: (PatternFields & { id: number })[] = Array.from({ length: rand(12) }, (_, id) => ({
      id,
      recurrence: recurrences[rand(4)],
      days: days.filter(() => rand(3) === 0),
      date: rand(2) ? `2025-01-${String(5 + rand(20)).padStart(2, "0")}` : undefined,
      startDate: "2025-01-06",
      intervalDays: 2 + rand(3),
      start: rand(3) ? `${String(rand(24)).padStart(2, "0")}:00` : undefined,
    }));
    const groups = groupPlanRows(rows);
    const ids = groups.flatMap((g) => g.items.map((r) => r.id)).sort((a, b) => a - b);
    assert.deepEqual(ids, rows.map((r) => r.id));
    for (const g of groups) for (const r of g.items) assert.equal(patternOf(r).id, g.id);
    const last = groups.findIndex((g) => g.id === "needs-day");
    assert.ok(last === -1 || last === groups.length - 1);
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createParser } from "@openuidev/lang-core";
import { isComplete, normalizePlan } from "../../src/lib/calendar/plan.ts";

const spec = JSON.parse(
  fs.readFileSync(new URL("../../src/generated/spec.json", import.meta.url), "utf8"),
);
const parser = createParser(spec.schema, "root");

type Node = { type: string; typeName: string; props: Record<string, unknown> };

// "Gym Monday and Wednesday 7 AM, lunch at noon on Monday, cook chicken on
// Monday for 40 g protein, no gym on Sunday."
const PROGRAM = `root = CalendarPlan([
  {title: "Gym", days: ["MO"], start: "07:00", recurrence: "weekly"},
  {title: "Gym", days: ["WE"], start: "7 AM", recurrence: "weekly"},
  {title: "Lunch", days: ["MO"], start: "noon", end: "13:00", recurrence: "weekly"},
  {title: "Cook chicken", days: ["MO"], recurrence: "weekly", notes: "40 g protein"}
], "Asia/Kolkata")`;

test("spec registers CalendarPlan", () => {
  assert.ok(JSON.stringify(spec).includes("CalendarPlan"));
});

test("CalendarPlan program parses and normalizes into the expected rows", () => {
  const result = parser.parse(PROGRAM);
  assert.deepEqual(result.meta.errors, []);
  assert.equal(result.meta.incomplete, false);
  const root = result.root as unknown as Node;
  assert.equal(root.typeName, "CalendarPlan");
  assert.equal(root.props.timezone, "Asia/Kolkata");
  const events = root.props.events as unknown[];
  assert.equal(events.length, 4);

  const plan = normalizePlan(events, { timezone: "Asia/Kolkata", today: "2025-01-06" });
  assert.ok(plan.ok);
  const [gymMon, gymWed, lunch, cook] = plan.events;

  assert.deepEqual([gymMon.days, gymMon.start, gymMon.end], [["MO"], "07:00", "08:00"]);
  assert.equal(gymMon.durationAssumed, true);
  assert.deepEqual([gymWed.days, gymWed.start, gymWed.durationAssumed], [["WE"], "07:00", true]);
  assert.deepEqual([lunch.start, lunch.end, lunch.durationAssumed], ["12:00", "13:00", undefined]);

  // Since 16.5 (Requirement 16.9) cooking without a time gets a suggested
  // 13:00 reminder (15 min) instead of a missing start.
  assert.equal(cook.title, "Cook chicken");
  assert.deepEqual([cook.start, cook.end, cook.kind, cook.suggested], ["13:00", "13:15", "reminder", { start: true }]);
  assert.deepEqual(cook.missing, []);
  assert.equal(cook.notes, "40 g protein");
  assert.equal(isComplete(cook), true);

  assert.ok(plan.events.every((e) => e.recurrence === "weekly"));
  assert.ok(!plan.events.some((e) => e.days.includes("SU")));
});

// Spec routine (Requirements 16.8, 16.9): weekly cycle Mon/Thu/Sun dips +
// pull-ups, Tue/Fri push + legs, Wed/Sat rest; cook chicken daily for 100 g
// protein; a daily coding goal.
const ROUTINE = `root = CalendarPlan([
  {title: "Weighted dips + pull-ups", days: ["MO", "TH", "SU"], start: "08:00", suggested: {start: true}, recurrence: "weekly"},
  {title: "Push + legs", days: ["TU", "FR"], recurrence: "weekly"},
  {title: "Rest day", days: ["WE", "SA"], recurrence: "weekly", kind: "info"},
  {title: "Cook chicken", recurrence: "daily", kind: "reminder", notes: "aim for 100 g protein"},
  {title: "Coding goal", recurrence: "daily", kind: "reminder"}
], "Asia/Kolkata")`;

test("routine program parses and normalizes with suggested times, info rows, and daily reminders", () => {
  const result = parser.parse(ROUTINE);
  assert.deepEqual(result.meta.errors, []);
  assert.equal(result.meta.incomplete, false);
  const root = result.root as unknown as Node;
  assert.equal(root.typeName, "CalendarPlan");
  const events = root.props.events as unknown[];
  assert.equal(events.length, 5);

  const plan = normalizePlan(events, { timezone: "Asia/Kolkata", today: "2025-01-06" });
  assert.ok(plan.ok);
  const [dips, push, rest, cook, coding] = plan.events;

  assert.deepEqual([dips.days, dips.start, dips.end, dips.kind], [["MO", "TH", "SU"], "08:00", "09:00", "block"]);
  assert.deepEqual(dips.suggested, { start: true });
  assert.deepEqual([push.days, push.start, push.suggested], [["TU", "FR"], "08:00", { start: true }]);

  assert.equal(rest.kind, "info");
  assert.deepEqual(rest.days, ["WE", "SA"]);
  assert.equal(rest.start, undefined);
  assert.equal(isComplete(rest), false);

  assert.deepEqual([cook.recurrence, cook.kind, cook.start, cook.end], ["daily", "reminder", "13:00", "13:15"]);
  assert.equal(cook.notes, "aim for 100 g protein");
  assert.equal(cook.reminderMinutes, 10);
  assert.deepEqual([coding.recurrence, coding.kind, coding.start, coding.end], ["daily", "reminder", "14:00", "14:15"]);

  for (const e of [dips, push, cook, coding]) assert.equal(isComplete(e), true);
});

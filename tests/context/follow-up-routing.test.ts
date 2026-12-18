import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createParser } from "@openuidev/lang-core";
import {
  ASK_NOT_PLACES,
  ASK_WHICH_PLACES,
  ASK_WHICH_PR,
  ASK_WHICH_RESULTS,
  buildPlacesCalendarProgram,
  detectFollowUp,
  routeFollowUpText,
} from "../../src/lib/follow-up-routing.ts";
import type { ConversationContext } from "../../src/lib/conversation-context.ts";
import { normalizePlan } from "../../src/lib/calendar/plan.ts";

const full: ConversationContext = {
  github: { owner: "thesysdev", pr: { owner: "thesysdev", repo: "openui", number: 42 }, turnIndex: 1 },
  gmail: { messageId: "18f0a1", threadId: "18f0a0", subject: "Lunch" },
  results: { turnId: "turn-a-9", kind: "places" },
};

test("open this/that PR opens the selected PR; without one, asks", () => {
  for (const text of ["open this PR", "Open that pull request", "please open the PR", "show me that PR again"]) {
    assert.deepEqual(routeFollowUpText(text, full), { kind: "open-pr", pr: { owner: "thesysdev", repo: "openui", number: 42 } }, text);
  }
  assert.deepEqual(routeFollowUpText("open this PR", {}), { kind: "ask", text: ASK_WHICH_PR });
  assert.equal(detectFollowUp("open a PR against main to fix the bug"), null);
});

test("reply to that email uses the selected message, else the existing reply flow", () => {
  assert.deepEqual(routeFollowUpText("reply to that email and say yes", full), {
    kind: "reply",
    messageId: "18f0a1",
    threadId: "18f0a0",
    instruction: "and say yes",
    explicit: false,
  });
  assert.deepEqual(routeFollowUpText("reply to this email", {}), { kind: "reply-fallback", instruction: "", explicit: false });
});

test("email these places / export these use the selected results turn", () => {
  for (const text of ["email these places to myself", "export these", "Export these places", "export them to gmail"]) {
    assert.deepEqual(routeFollowUpText(text, full), { kind: "export", turnId: "turn-a-9" }, text);
  }
  assert.deepEqual(routeFollowUpText("export these", {}), { kind: "ask", text: ASK_WHICH_RESULTS });
  assert.equal(detectFollowUp("export my GitHub data as CSV"), null);
});

test("add these places to my calendar → calendar route; ambiguous → one question", () => {
  for (const text of ["add these places to my calendar", "Put them on my calendar", "add the top 3 places to my google calendar"]) {
    assert.deepEqual(routeFollowUpText(text, full), { kind: "calendar", turnId: "turn-a-9" }, text);
  }
  assert.deepEqual(routeFollowUpText("add these places to my calendar", {}), { kind: "ask", text: ASK_WHICH_PLACES });
  assert.deepEqual(
    routeFollowUpText("add these to my calendar", { results: { turnId: "turn-a-1", kind: "movies" } }),
    { kind: "ask", text: ASK_NOT_PLACES },
  );
  // A new schedule is a normal chat request, not a follow-up.
  assert.equal(detectFollowUp("add gym on Monday at 7 to my calendar"), null);
});

test("normal chat and send-it are not follow-ups", () => {
  for (const text of ["What did reviewers say?", "send it", "Show the top five organizations", ""]) {
    assert.equal(detectFollowUp(text), null, text);
  }
});

const spec = JSON.parse(fs.readFileSync(new URL("../../src/generated/spec.json", import.meta.url), "utf8"));
const parser = createParser(spec.schema, "root");

test("places → CalendarPlan: one-time events, no times or dates, notes = address + source link", () => {
  const program = buildPlacesCalendarProgram(
    [
      { name: "Lama by Yeti", address: "Vega Circle Ext, Sevoke Rd", sourceUrl: "https://www.tripadvisor.com/x" },
      { name: "Dakini Cafe", sourceUrl: "javascript:alert(1)" },
      { name: "Lama by Yeti" },
      { name: "  " },
    ],
    "Asia/Kolkata",
  );
  assert.ok(program);
  assert.doesNotMatch(program, /\b(?:start|end|date|days|startDate)\s*:/);
  assert.doesNotMatch(program, /javascript:/);

  const parsed = parser.parse(program);
  assert.deepEqual(parsed.meta.errors, []);
  const root = parsed.root as unknown as { typeName: string; props: { events: Record<string, unknown>[]; timezone?: string } };
  assert.equal(root.typeName, "CalendarPlan");
  assert.equal(root.props.timezone, "Asia/Kolkata");
  assert.deepEqual(root.props.events, [
    { title: "Lama by Yeti", recurrence: "once", kind: "block", notes: "Vega Circle Ext, Sevoke Rd\nhttps://www.tripadvisor.com/x" },
    { title: "Dakini Cafe", recurrence: "once", kind: "block" },
  ]);

  // The card asks for the missing time and date; nothing is invented.
  const plan = normalizePlan(root.props.events, { timezone: "Asia/Kolkata", today: "2026-01-10" });
  assert.equal(plan.ok, true);
  const rows = plan.ok ? plan.events : [];
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.equal(row.start, undefined);
    assert.equal(row.date, undefined);
    assert.ok(row.missing.includes("start"));
  }
  assert.equal(buildPlacesCalendarProgram([]), null);
});

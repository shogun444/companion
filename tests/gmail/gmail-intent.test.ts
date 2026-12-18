import { test } from "node:test";
import assert from "node:assert/strict";
import { detectGmailIntent } from "../../src/lib/gmail/gmail-intent.ts";
// Validates: Requirements 14.9

const positives: [string, "check" | "unread" | "attention"][] = [
  ["Check my Gmail", "check"],
  ["check gmail", "check"],
  ["check my email", "check"],
  ["Check my emails", "check"],
  ["check my inbox", "check"],
  ["check my mail", "check"],
  ["Any new emails?", "check"],
  ["What\u2019s new in my inbox", "check"],
  ["what's new in my inbox?", "check"],
  ["Summarize my emails", "check"],
  ["summarize my inbox", "check"],
  ["summarise my gmail", "check"],
  ["Summarize unread mail", "unread"],
  ["show unread emails", "unread"],
  ["What needs my attention?", "attention"],
  ["what needs my attention in my inbox", "attention"],
  ["What's important?", "attention"],
  ["did I get any emails", "check"],
  ["Scan my inbox", "check"],
];

const negatives = [
  "",
  "   ",
  "draft an email to Sarah about the launch",
  "Reply to Sarah's email",
  "respond to the last email",
  "send an email to my boss",
  "forward this email to Tom",
  "write an email thanking the team",
  "compose a message in gmail",
  "create a Gmail mock UI",
  "what is gmail?",
  "how do I set up gmail",
  "connect my gmail",
  "what's the weather today?",
  "summarize this article",
  "show me a chart of sales",
  "is this important?",
];

for (const [text, kind] of positives) {
  test(`detects ${kind}: ${JSON.stringify(text)}`, () => {
    assert.deepEqual(detectGmailIntent(text), { kind });
  });
}

for (const text of negatives) {
  test(`ignores ${JSON.stringify(text)}`, () => {
    assert.equal(detectGmailIntent(text), null);
  });
}

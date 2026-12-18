import { test } from "node:test";
import assert from "node:assert/strict";
import {
  formatShortTimestamp,
  mergeGmailItems,
  summaryToInboxItem,
} from "../../src/lib/gmail/inbox-items.ts";
import { persistableItems } from "../../src/lib/gmail/persistence.ts";
import type { ThreadSummary } from "../../src/lib/gmail/types.ts";

// Validates: Requirements 8.1, 8.2, 8.5

const NOW = new Date(2025, 11, 16, 15, 0, 0); // Dec 16, 3:00 PM local

function summary(overrides: Partial<ThreadSummary> = {}): ThreadSummary {
  return {
    id: "18c2a1b3d4",
    from: { name: "Shadow", email: "shadow@main.com" },
    to: [{ name: "", email: "me@example.com" }],
    subject: "Landing page",
    date: new Date(2025, 11, 16, 9, 5).toISOString(),
    snippet: "Hi there",
    messageCount: 3,
    ...overrides,
  };
}

test("summaryToInboxItem maps a summary to a live Gmail item", () => {
  const item = summaryToInboxItem(summary(), NOW);
  assert.deepEqual(item, {
    id: "gmail:18c2a1b3d4",
    slug: "gmail:18c2a1b3d4",
    channel: "gmail",
    sender: "Shadow",
    handleOrEmail: "shadow@main.com",
    subject: "Landing page",
    timestamp: "9:05 AM",
    status: "needs_reply",
    messages: [],
    source: "gmail",
    gmail: { threadId: "18c2a1b3d4", snippet: "Hi there", messageCount: 3 },
  });
});

test("sender falls back to the email local part when there is no name", () => {
  const item = summaryToInboxItem(summary({ from: { name: "", email: "aman@koli.mail.com" } }), NOW);
  assert.equal(item.sender, "aman");
});

test("formatShortTimestamp uses time today and 'Mon D' otherwise", () => {
  assert.equal(formatShortTimestamp(new Date(2025, 11, 16, 0, 7).toISOString(), NOW), "12:07 AM");
  assert.equal(formatShortTimestamp(new Date(2025, 11, 16, 13, 30).toISOString(), NOW), "1:30 PM");
  assert.equal(formatShortTimestamp(new Date(2025, 10, 3, 13, 30).toISOString(), NOW), "Nov 3");
  assert.equal(formatShortTimestamp("not a date", NOW), "");
  assert.equal(formatShortTimestamp("", NOW), "");
});

test("mergeGmailItems appends a page without duplicates, preserving order", () => {
  const a = summaryToInboxItem(summary({ id: "a" }), NOW);
  const b = summaryToInboxItem(summary({ id: "b" }), NOW);
  const c = summaryToInboxItem(summary({ id: "c" }), NOW);
  assert.deepEqual(mergeGmailItems([a, b], [b, c]).map((i) => i.id), ["gmail:a", "gmail:b", "gmail:c"]);
});

test("mapped Gmail items are excluded from persistence", () => {
  const live = summaryToInboxItem(summary(), NOW);
  const demo = { ...live, id: "gmail-partnership", source: undefined };
  assert.deepEqual(persistableItems([live, demo]).map((i) => i.id), ["gmail-partnership"]);
});

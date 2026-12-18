// Maps Gmail ThreadSummary records to sidebar InboxItems. Pure and client-safe:
// relative imports only, so Node's native type stripping can load it in tests.
// Gmail items produced here live in React state only and are never persisted.

import type { InboxItem } from "../inbox-store.ts";
import { displayName } from "./addresses.ts";
import type { ThreadSummary } from "./types.ts";

export const GMAIL_ITEM_PREFIX = "gmail:";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Short timestamp matching the fixtures: "11:20 AM" for today, otherwise "Mon D".
 * Uses the viewer's local time zone. Returns "" for an unparseable date.
 */
export function formatShortTimestamp(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return "";
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    const h = d.getHours();
    const m = d.getMinutes();
    const hour12 = h % 12 === 0 ? 12 : h % 12;
    return `${hour12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
  }
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

export function summaryToInboxItem(summary: ThreadSummary, now: Date = new Date()): InboxItem {
  const id = `${GMAIL_ITEM_PREFIX}${summary.id}`;
  return {
    id,
    slug: id,
    channel: "gmail",
    sender: displayName(summary.from) || "(unknown sender)",
    handleOrEmail: summary.from.email,
    subject: summary.subject,
    timestamp: formatShortTimestamp(summary.date, now),
    status: "needs_reply",
    messages: [],
    source: "gmail",
    gmail: {
      threadId: summary.id,
      snippet: summary.snippet,
      messageCount: summary.messageCount,
    },
  };
}

/** Appends a page of items, dropping any whose id is already present. */
export function mergeGmailItems(existing: readonly InboxItem[], incoming: readonly InboxItem[]): InboxItem[] {
  const seen = new Set(existing.map((i) => i.id));
  const out = [...existing];
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      out.push(item);
    }
  }
  return out;
}

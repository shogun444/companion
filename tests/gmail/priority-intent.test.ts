import { test } from "node:test";
import assert from "node:assert/strict";
import { detectGmailIntent, digestRequestFor, requestedSize } from "../../src/lib/gmail/gmail-intent.ts";
import { detectActionIntent } from "../../src/lib/gmail/action-intent.ts";
import { gmailSearchQuery } from "../../src/lib/gmail/gmail-search.ts";
import { planDigest, type DigestDeps } from "../../src/lib/gmail/digest-plan.ts";
import { buildDigestContext, digestHeading, type DigestMeta } from "../../src/lib/gmail/summary-context.ts";
import { classifyRequest } from "../../src/lib/component-policy.ts";
import type { MessageDetail, MessageSummary } from "../../src/lib/gmail/types.ts";
// Validates: Requirements 18.4

/** The exact browser sentence plus the user's own variants (typo kept on purpose). */
const PRIORITY_REQUESTS: [string, number | undefined][] = [
  ["find the top 5 emails that need priority", 5],
  ["find the latest mails and list them in priority order", undefined],
  ["find the latest emails on my gmail and organize them in prority", undefined],
  ["which emails need priority", undefined],
  ["list my latest emails in priority order", undefined],
  ["organize my emails by priority", undefined],
  ["find the latest emails and organize them in priority", undefined],
  ["most important emails", undefined],
  ["top 3 emails that need attention", 3],
];

for (const [text, size] of PRIORITY_REQUESTS) {
  test(`priority, never a draft: ${JSON.stringify(text)}`, () => {
    assert.equal(detectActionIntent(text), null);
    assert.equal(gmailSearchQuery(text), null, "must reach the digest, not a search");
    const intent = detectGmailIntent(text);
    assert.deepEqual(intent, size ? { kind: "priority", size } : { kind: "priority" });
    const req = digestRequestFor(intent!);
    assert.equal(req.mode, "latest");
    assert.equal(req.priority, true);
    assert.equal(req.size, size);
    assert.equal(classifyRequest(text), "gmail");
  });
}

test('"what needs my attention" is a ranked read', () => {
  const intent = detectGmailIntent("What needs my attention?");
  assert.deepEqual(intent, { kind: "attention" });
  assert.deepEqual(digestRequestFor(intent!), { mode: "latest", priority: true });
});

test('"Check Gmail — summarize my 5 latest emails" reads the 5 latest, never a draft', () => {
  const text = "Check Gmail — summarize my 5 latest emails";
  assert.equal(detectActionIntent(text), null);
  assert.equal(gmailSearchQuery(text), null);
  const intent = detectGmailIntent(text);
  assert.deepEqual(intent, { kind: "check", size: 5 });
  assert.deepEqual(digestRequestFor(intent!), { mode: "latest", size: 5 });
  assert.equal(classifyRequest(text), "gmail");
});

test("plain check keeps the new-since-last-check digest", () => {
  assert.deepEqual(digestRequestFor({ kind: "check" }), { mode: "new" });
});

test("requested size is capped at 10", () => {
  assert.equal(requestedSize("top 25 emails that need priority"), 10);
  assert.equal(requestedSize("top five emails"), 5);
  assert.equal(requestedSize("organize my emails"), null);
});

test("explicit compose requests still draft", () => {
  for (const text of [
    "draft an email to Sarah about the launch",
    "write an email to aman@koli.mail.com accepting the project",
    "compose a message to my boss",
    "send an email to John about lunch",
  ]) {
    assert.equal(detectGmailIntent(text), null, text);
    assert.equal(classifyRequest(text), "action", text);
  }
  assert.deepEqual(detectActionIntent("reply to this email saying yes"), {
    kind: "reply",
    instruction: "saying yes",
    explicit: false,
  });
  assert.deepEqual(detectActionIntent("send it"), { kind: "send" });
});

test("a topic search drops a trailing ranking clause", () => {
  assert.deepEqual(gmailSearchQuery("emails about rent and rank them by priority"), {
    query: '"rent"',
    label: 'Emails about "rent"',
  });
});

// ---------- digest: latest + priority ----------

function summary(id: string, internalDate: number): MessageSummary {
  return {
    id,
    threadId: `t${id}`,
    from: { name: "S", email: "s@example.com" },
    to: [],
    cc: [],
    subject: `Subject ${id}`,
    date: "",
    internalDate,
    snippet: "",
    labelIds: ["INBOX"],
  };
}

function deps(mailbox: MessageSummary[], calls: string[], store = new Map<string, string>()): DigestDeps {
  return {
    storage: { get: (k) => store.get(k) ?? null, set: (k, v) => void store.set(k, v) },
    now: () => 1000,
    fetchJson: async (url) => {
      calls.push(url);
      const u = new URL(url, "http://x");
      if (u.pathname === "/api/gmail/status") return { status: 200, body: { state: "connected", email: "me@example.com" } };
      if (u.pathname === "/api/gmail/messages") {
        const limit = Number(u.searchParams.get("limit"));
        return { status: 200, body: { messages: mailbox.slice(0, limit) } };
      }
      const id = decodeURIComponent(u.pathname.split("/").pop() ?? "");
      const m = mailbox.find((x) => x.id === id);
      const detail: MessageDetail | undefined = m && ({ ...m, body: `Body ${id}` } as MessageDetail);
      return detail ? { status: 200, body: { message: detail } } : { status: 404, body: {} };
    },
  };
}

test("latest mode honours size, flags priority, and never changes digest state", async () => {
  const mailbox = Array.from({ length: 12 }, (_, i) => summary(`m${i}`, 100 - i));
  const calls: string[] = [];
  const store = new Map<string, string>();
  const result = await planDigest({ mode: "latest", size: 7, priority: true }, deps(mailbox, calls, store));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.messages.length, 7);
  assert.equal(result.meta.kind, "latest");
  assert.equal(result.meta.priority, true);
  assert.ok(calls.some((c) => c.includes("limit=7")));
  result.commit();
  assert.equal(store.size, 0, "a ranked read never marks messages seen");
});

test("latest mode caps size at 10", async () => {
  const mailbox = Array.from({ length: 15 }, (_, i) => summary(`m${i}`, 100 - i));
  const calls: string[] = [];
  const result = await planDigest({ mode: "latest", size: 50 }, deps(mailbox, calls));
  assert.equal(result.ok && result.messages.length, 10);
});

test("priority digest context asks for a ranked list", () => {
  const meta: DigestMeta = { account: "me@example.com", kind: "latest", count: 2, remaining: 0, fallback: false, hasOlder: false, priority: true };
  assert.match(digestHeading(meta), /ranked by priority$/);
  const ctx = buildDigestContext([{ ...summary("a", 2), body: "x" } as MessageDetail], meta);
  assert.match(ctx, /RANKED BY PRIORITY/);
  assert.doesNotMatch(ctx, /EmailComposerCard\(/);
});

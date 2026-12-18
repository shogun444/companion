import { test } from "node:test";
import assert from "node:assert/strict";
import {
  contextLine,
  createContextStore,
  createStaleGuard,
  parseGithubContextDetail,
  reduceContext,
  resultsKindOf,
  type ContextAction,
  type ConversationContext,
} from "../../src/lib/conversation-context.ts";

test("reducer stores Gmail IDs and a one-line subject, never other fields", () => {
  const s = reduceContext({}, {
    type: "gmail",
    messageId: "18f0a1",
    threadId: "18f0a0",
    subject: "Invoice\r\nBcc: x@y.z",
    // An untyped caller passing a body must not get it stored.
    ...({ body: "secret body" } as object),
  } as ContextAction);
  assert.deepEqual(s, { gmail: { messageId: "18f0a1", threadId: "18f0a0", subject: "Invoice Bcc: x@y.z" } });
  assert.equal(reduceContext(s, { type: "gmail", messageId: "bad id with spaces" }), s);
});

test("reducer: draft pointer, doc, results, calendar, pending, reset", () => {
  let s: ConversationContext = {};
  s = reduceContext(s, { type: "draft", draftId: "turn-gmail-draft-1" });
  s = reduceContext(s, { type: "doc", docId: "doc-abc" });
  s = reduceContext(s, { type: "results", turnId: "turn-a-1", kind: "places" });
  s = reduceContext(s, { type: "calendar", turnId: "turn-a-2" });
  s = reduceContext(s, { type: "pending", pending: { kind: "send", turnId: "turn-gmail-draft-1" } });
  assert.deepEqual(s, {
    draftId: "turn-gmail-draft-1",
    docId: "doc-abc",
    results: { turnId: "turn-a-1", kind: "places" },
    calendarTurnId: "turn-a-2",
    pending: { kind: "send", turnId: "turn-gmail-draft-1" },
  });
  s = reduceContext(s, { type: "pending", pending: null });
  s = reduceContext(s, { type: "draft", draftId: null });
  assert.equal(s.pending, undefined);
  assert.equal(s.draftId, undefined);
  assert.deepEqual(reduceContext(s, { type: "reset" }), {});
});

test("GitHub filters: newer turn wins, older remount ignored, selected PR kept on re-render", () => {
  let s: ConversationContext = {};
  s = reduceContext(s, { type: "github", filters: { owner: "thesysdev", year: 2025, state: "merged" }, turnIndex: 3 });
  s = reduceContext(s, { type: "githubPr", pr: { owner: "thesysdev", repo: "openui", number: 42 } });
  // The same turn re-renders: the selected PR stays.
  s = reduceContext(s, { type: "github", filters: { owner: "thesysdev", year: 2025, state: "merged" }, turnIndex: 3, onlyPr: { owner: "thesysdev", repo: "other", number: 1 } });
  assert.deepEqual(s.github?.pr, { owner: "thesysdev", repo: "openui", number: 42 });
  // An older turn remounting can't overwrite.
  const older = reduceContext(s, { type: "github", filters: { login: "someone" }, turnIndex: 1 });
  assert.equal(older, s);
  // A newer turn replaces filters and drops the old PR unless it shows one PR.
  s = reduceContext(s, { type: "github", filters: { repo: "thesysdev/openui", year: 2024 }, turnIndex: 5, onlyPr: { owner: "thesysdev", repo: "openui", number: 7 } });
  assert.deepEqual(s.github, { repo: "thesysdev/openui", year: 2024, turnIndex: 5, pr: { owner: "thesysdev", repo: "openui", number: 7 } });
  // Invalid values are dropped.
  s = reduceContext(s, { type: "github", filters: { owner: "bad owner!", year: 1900 } as never, turnIndex: 6 });
  assert.deepEqual(s.github, { turnIndex: 6 });
});

test("store isolates chats and notifies subscribers with a version bump", () => {
  const store = createContextStore();
  let calls = 0;
  const off = store.subscribe(() => calls++);
  const v0 = store.getVersion();
  store.dispatch("chat-a", { type: "doc", docId: "doc-a" });
  store.dispatch("chat-b", { type: "github", filters: { owner: "acme" }, turnIndex: 0 });
  store.dispatch(null, { type: "doc", docId: "doc-x" });
  assert.equal(store.get("chat-a").docId, "doc-a");
  assert.equal(store.get("chat-a").github, undefined);
  assert.equal(store.get("chat-b").docId, undefined);
  assert.equal(store.get("chat-c").docId, undefined);
  assert.equal(calls, 2);
  assert.equal(store.getVersion(), v0 + 2);
  // No-op dispatch: no notification.
  store.dispatch("chat-a", { type: "doc", docId: "doc-a" });
  assert.equal(calls, 2);
  store.clear("chat-a");
  assert.deepEqual(store.get("chat-a"), {});
  off();
});

test("property: random dispatches to one chat never change another chat", () => {
  let seed = 7;
  const rand = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  const actions = (i: number): ContextAction[] => [
    { type: "doc", docId: `doc-${i}` },
    { type: "gmail", messageId: `m${i}`, threadId: `t${i}`, subject: `S ${i}` },
    { type: "results", turnId: `turn-${i}`, kind: (["places", "products", "movies"] as const)[i % 3] },
    { type: "github", filters: { owner: `org${i % 5}`, year: 2020 + (i % 5) }, turnIndex: i },
    { type: "githubPr", pr: { owner: "o", repo: "r", number: i + 1 } },
    { type: "calendar", turnId: `cal-${i}` },
  ];
  for (let run = 0; run < 100; run++) {
    const store = createContextStore();
    const model: Record<string, ConversationContext> = { a: {}, b: {}, c: {} };
    for (let step = 0; step < 30; step++) {
      const chat = ["a", "b", "c"][rand(3)];
      const options = actions(rand(50));
      const action = options[rand(options.length)];
      store.dispatch(chat, action);
      model[chat] = reduceContext(model[chat], action);
    }
    for (const chat of ["a", "b", "c"]) assert.deepEqual(store.get(chat), model[chat]);
  }
});

test("outbound context line has filters, PR, doc, subject + id, draft, results, and no bodies", () => {
  const ctx: ConversationContext = {
    github: { owner: "thesysdev", year: 2025, state: "merged", pr: { owner: "thesysdev", repo: "openui", number: 42 }, turnIndex: 2 },
    docId: "doc-sales",
    gmail: { messageId: "18f0a1", threadId: "18f0a0", subject: "Q3 invoice" },
    results: { turnId: "turn-a-9", kind: "places" },
  };
  const line = contextLine(ctx, { hasActiveDraft: true });
  assert.match(line, /^Conversation context: /);
  assert.match(line, /GitHub filters \{owner: thesysdev, year: 2025, state: merged\}/);
  assert.match(line, /selected PR thesysdev\/openui#42/);
  assert.match(line, /active document fileId doc-sales/);
  assert.match(line, /selected Gmail message subject "Q3 invoice" \(id 18f0a1\)/);
  assert.match(line, /active draft: yes/);
  assert.match(line, /selected results: turn turn-a-9 \(places\)/);
  assert.equal(line.includes("\n"), false);
  assert.equal(line.includes("turnIndex"), false);

  // Bodies passed by an untyped caller never reach the line.
  const withBody = reduceContext({}, { type: "gmail", messageId: "abc", ...({ body: "PRIVATE BODY" } as object) } as ContextAction);
  assert.equal(contextLine(withBody, { hasActiveDraft: false }).includes("PRIVATE"), false);
  assert.match(contextLine({}, { hasActiveDraft: true }), /active draft: yes/);
  assert.equal(contextLine({}, { hasActiveDraft: false }), "");
});

test("component event details are validated", () => {
  assert.deepEqual(
    parseGithubContextDetail({ kind: "github", chatId: "ch-1", turnId: "turn-a-1", filters: { repo: "acme/web", state: "open" }, onlyPr: { owner: "acme", repo: "web", number: 3 } }),
    { kind: "github", chatId: "ch-1", turnId: "turn-a-1", filters: { repo: "acme/web", state: "open" }, onlyPr: { owner: "acme", repo: "web", number: 3 } },
  );
  assert.equal(parseGithubContextDetail({ kind: "github", chatId: "", turnId: "t" }), null);
  assert.equal(parseGithubContextDetail({ kind: "other" }), null);
  assert.equal(parseGithubContextDetail(null), null);
});

test("results kind comes from the card domain", () => {
  assert.equal(resultsKindOf('root = DecisionCard("T", "L", "S", [], [], "movie")'), "movies");
  assert.equal(resultsKindOf('root = DecisionCard("T", "L", "S", [], [], "product")'), "products");
  assert.equal(resultsKindOf('root = ReviewRankCard("T", "L", "S", [])'), "places");
});

test("stale guard: newer request or chat switch makes earlier results stale", () => {
  const guard = createStaleGuard();
  const first = guard.begin("chat-a");
  assert.equal(first("chat-a"), false);
  const second = guard.begin("chat-a");
  assert.equal(first("chat-a"), true, "superseded by a newer request");
  assert.equal(second("chat-a"), false);
  // Gmail check started in chat A, user switched to B: the reply must not land.
  assert.equal(second("chat-b"), true, "user switched chats");
  assert.equal(second("chat-a"), false);
  guard.cancel();
  assert.equal(second("chat-a"), true, "cancelled");

  // Home composer (no chat) stays current until a chat opens.
  const home = guard.begin(null);
  assert.equal(home(null), false);
  assert.equal(home("chat-a"), true);
});

test("stale guards are independent per writer", () => {
  const digest = createStaleGuard();
  const reply = createStaleGuard();
  const d = digest.begin("chat-a");
  reply.begin("chat-a");
  assert.equal(d("chat-a"), false);
});

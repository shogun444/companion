import { test } from "node:test";
import assert from "node:assert/strict";
import {
  activeDraft,
  activeDraftId,
  adoptGeneratedDraft,
  applyDraftEdit,
  createChatGuard,
  createRequestGuard,
  draftForTurn,
  emptyDraftSession,
  markDraftSent,
  needsReplaceConfirm,
  registerDraft,
  removeDraft,
  resolveRecipients,
  sendBlockReason,
  sendToSelf,
  setDraftAccount,
  setDraftStatus,
  type DraftFields,
  type DraftSessionState,
  type RegisterInput,
} from "../../src/lib/gmail/draft-session.ts";
import { replyAddress } from "../../src/lib/gmail/draft-builder.ts";
import { toMessageSummary } from "../../src/lib/gmail/gmail-api.ts";

// Validates: Requirements 16.12, 16.13, 17.1, 17.2, 17.3, 17.5

function keys() {
  let n = 0;
  return () => `key-${++n}`;
}
function ids() {
  let n = 0;
  return () => `gen-${++n}`;
}

const ACCOUNT = "owner@gmail.com";
const INITIAL: DraftFields = { to: ["a@x.com"], subject: "Re: Hi", body: "Hi A,\n\nBest," };

function host(draftId: string, chatId = "chat", fields: DraftFields = INITIAL): RegisterInput {
  return { draftId, chatId, turnId: draftId, account: ACCOUNT, origin: "host", fields, messageId: "m1", threadId: "t1" };
}

test("a registered draft is clean until its content differs from the initial fields", () => {
  const k = keys();
  let s = registerDraft(emptyDraftSession(), host("d1"), k);
  assert.equal(activeDraftId(s, "chat"), "d1");
  assert.equal(needsReplaceConfirm(s, "chat"), false);

  // The card's mount event repeats the initial fields: still clean, same key.
  s = applyDraftEdit(s, "d1", { ...INITIAL, tone: "Concise" }, k);
  assert.equal(activeDraft(s, "chat")?.dirty, false);
  assert.equal(activeDraft(s, "chat")?.idempotencyKey, "key-1");

  s = applyDraftEdit(s, "d1", { ...INITIAL, body: "Hi A,\n\nSure!\n\nBest," }, k);
  assert.equal(needsReplaceConfirm(s, "chat"), true);
  assert.equal(activeDraft(s, "chat")?.body, "Hi A,\n\nSure!\n\nBest,");

  s = applyDraftEdit(s, "d1", INITIAL, k);
  assert.equal(needsReplaceConfirm(s, "chat"), false);
});

test("idempotency key is stable across repeated sends and changes only on content edits", () => {
  const k = keys();
  let s = registerDraft(emptyDraftSession(), host("d1"), k);
  const first = s.drafts.d1.idempotencyKey;
  // Repeated clicks re-apply the same fields.
  s = applyDraftEdit(s, "d1", INITIAL, k);
  s = applyDraftEdit(s, "d1", INITIAL, k);
  assert.equal(s.drafts.d1.idempotencyKey, first);
  s = applyDraftEdit(s, "d1", { ...INITIAL, tone: "Warm" }, k);
  assert.equal(s.drafts.d1.idempotencyKey, first, "tone-only change keeps the key");
  s = applyDraftEdit(s, "d1", { ...INITIAL, to: ["A@X.com "] }, k);
  assert.equal(s.drafts.d1.idempotencyKey, first, "case/space-only recipient change keeps the key");
  s = applyDraftEdit(s, "d1", { ...INITIAL, subject: "Re: Hi!" }, k);
  assert.notEqual(s.drafts.d1.idempotencyKey, first);
  // A failed send keeps the key for the retry.
  const second = s.drafts.d1.idempotencyKey;
  s = setDraftStatus(s, "d1", "error");
  assert.equal(s.drafts.d1.idempotencyKey, second);
});

test("one active draft per chat; a new draft replaces the previous one", () => {
  const k = keys();
  let s = registerDraft(emptyDraftSession(), host("d1"), k);
  s = registerDraft(s, host("d2"), k);
  assert.equal(activeDraftId(s, "chat"), "d2");
  assert.equal(activeDraftId(s, "other"), null);

  s = applyDraftEdit(s, "d2", { ...INITIAL, body: "edited" }, k);
  assert.equal(needsReplaceConfirm(s, "chat"), true);
  assert.equal(needsReplaceConfirm(markDraftSent(s, "d2"), "chat"), false);

  s = removeDraft(s, "d2");
  assert.equal(activeDraftId(s, "chat"), null);
  assert.equal(draftForTurn(s, "d2"), null);
});

test("edits to unknown or sent drafts are ignored", () => {
  const k = keys();
  assert.deepEqual(applyDraftEdit(emptyDraftSession(), "d9", INITIAL, k), emptyDraftSession());
  const s = markDraftSent(registerDraft(emptyDraftSession(), host("d1"), k), "d1");
  assert.equal(applyDraftEdit(s, "d1", { ...INITIAL, body: "late" }, k), s);
});

test("adopting a model card with valid recipients makes it a verified active draft", () => {
  const props = {
    recipients: ["Aman Koli <Aman@Koli.mail.com>", "shadow@main.com"],
    subject: "Project",
    draft: "Hi both,\n\nLet's start.",
    draftId: "model-made-up-id",
  };
  const { state, draft } = adoptGeneratedDraft(
    emptyDraftSession(),
    props,
    { account: ACCOUNT, chatId: "chat", turnId: "turn-a-1" },
    keys(),
    ids(),
  );
  assert.equal(draft.draftId, "gen-1", "host assigns the ID; the model's draftId is ignored");
  assert.equal(state.drafts["model-made-up-id"], undefined);
  assert.deepEqual(draft.to, ["aman@koli.mail.com", "shadow@main.com"]);
  assert.equal(draft.verified, true);
  assert.equal(draft.origin, "generated");
  assert.equal(activeDraftId(state, "chat"), "gen-1");
  assert.equal(draftForTurn(state, "turn-a-1")?.draftId, "gen-1");

  // Remounting the card adopts nothing new.
  const again = adoptGeneratedDraft(state, props, { account: ACCOUNT, chatId: "chat", turnId: "turn-a-1" }, keys(), ids());
  assert.equal(again.state, state);
});

test("adopting a card with invalid or missing recipients or an empty body leaves it unverified", () => {
  const ctx = { account: ACCOUNT, chatId: "chat", turnId: "t" };
  for (const props of [
    { recipients: ["Aman"], subject: "s", draft: "body" },
    { recipients: [], subject: "s", draft: "body" },
    { recipients: ["a@x.com"], subject: "s", draft: "   " },
  ]) {
    const { draft } = adoptGeneratedDraft(emptyDraftSession(), props, ctx, keys(), ids());
    assert.equal(draft.verified, false, JSON.stringify(props));
  }
});

test('"me", "myself", "my email", and the account name become the connected address', () => {
  const ctx = { account: ACCOUNT, accountName: "Sayan Das" };
  assert.deepEqual(resolveRecipients(["me"], ctx), [ACCOUNT]);
  assert.deepEqual(resolveRecipients(["Myself", "my email"], ctx), [ACCOUNT]);
  assert.deepEqual(resolveRecipients(["Sayan Das", "b@y.com"], ctx), [ACCOUNT, "b@y.com"]);
  assert.deepEqual(resolveRecipients(["me"], { account: "" }), ["me"], "unknown account: kept for the user to fix");

  const { draft } = adoptGeneratedDraft(
    emptyDraftSession(),
    { recipients: ["me"], subject: "Notes", draft: "Hello" },
    { account: ACCOUNT, chatId: "c", turnId: "t" },
    keys(),
    ids(),
  );
  assert.deepEqual(draft.to, [ACCOUNT]);
  assert.equal(draft.verified, true);
});

test("a draft adopted before the status loaded resolves 'me' once the account is known", () => {
  const k = keys();
  let { state } = adoptGeneratedDraft(
    emptyDraftSession(),
    { recipients: ["me"], subject: "Notes", draft: "Hello" },
    { account: "", chatId: "c", turnId: "t" },
    k,
    ids(),
  );
  assert.equal(state.drafts["gen-1"].verified, false);
  state = setDraftAccount(state, "gen-1", ACCOUNT, k);
  assert.deepEqual(state.drafts["gen-1"].to, [ACCOUNT]);
  assert.equal(state.drafts["gen-1"].verified, true);
  assert.equal(state.drafts["gen-1"].dirty, false);
});

test("send it to me replaces the recipients and the key", () => {
  const k = keys();
  let s: DraftSessionState = registerDraft(emptyDraftSession(), host("d1"), k);
  const before = s.drafts.d1.idempotencyKey;
  s = sendToSelf(s, "d1", k);
  assert.deepEqual(s.drafts.d1.to, [ACCOUNT]);
  assert.notEqual(s.drafts.d1.idempotencyKey, before);
});

test("reply recipient prefers the validated Reply-To over From and never uses a name", () => {
  assert.equal(replyAddress({ from: { email: "Sender@X.com" }, replyTo: "support@x.com" }), "support@x.com");
  assert.equal(replyAddress({ from: { email: "Sender@X.com" } }), "sender@x.com");
  assert.equal(replyAddress({ from: { email: "" } }), "");
});

test("message mapping exposes a validated Reply-To address only", () => {
  const msg = (replyTo: string) => ({
    id: "abc123",
    threadId: "abc123",
    internalDate: "1700000000000",
    payload: { headers: [{ name: "From", value: "Shop <noreply@shop.com>" }, { name: "Reply-To", value: replyTo }] },
  });
  assert.equal(toMessageSummary(msg('"Help Desk" <Help@Shop.com>'))?.replyTo, "help@shop.com");
  assert.equal(toMessageSummary(msg("Help Desk"))?.replyTo, undefined, "a display name is never a recipient");
});

test("send block reasons", () => {
  const ok = { to: ["a@x.com"], body: "Hi", status: "editing" as const, verified: true };
  const ready = { state: "connected", canSend: true };
  const cases: [Parameters<typeof sendBlockReason>[0], Parameters<typeof sendBlockReason>[1], string | null, string | undefined][] = [
    [ok, ready, null, undefined],
    [null, ready, "unverified", undefined],
    [ok, { state: "disconnected" }, "disconnected", "/connectors"],
    [ok, { state: "expired" }, "disconnected", "/connectors"],
    [ok, null, "disconnected", undefined],
    [ok, { state: "connected", canSend: false }, "send_permission_missing", "/api/gmail/auth/start?mode=send"],
    [{ ...ok, to: [] }, ready, "invalid_recipient", undefined],
    [{ ...ok, to: ["Aman"] }, ready, "invalid_recipient", undefined],
    [{ ...ok, body: " " }, ready, "empty_body", undefined],
    [{ ...ok, verified: false }, ready, "unverified", undefined],
    [{ ...ok, status: "sending" }, ready, "sending", undefined],
    [{ ...ok, status: "sent" }, ready, "sent", undefined],
    [{ ...ok, status: "sent" }, { state: "disconnected" }, "sent", undefined],
    [{ ...ok, status: "error" }, ready, "error", undefined],
  ];
  for (const [draft, status, code, href] of cases) {
    const block = sendBlockReason(draft, status);
    assert.equal(block?.code ?? null, code, JSON.stringify({ draft, status }));
    if (block) assert.ok(block.label.length > 0);
    assert.equal(block?.action?.href, href, JSON.stringify({ draft, status }));
  }
  assert.equal(sendBlockReason({ ...ok, to: [] }, ready)?.action?.focus, "recipient");
  assert.equal(sendBlockReason({ ...ok, body: "" }, ready)?.action?.focus, "body");
  assert.equal(sendBlockReason({ ...ok, status: "error" }, ready)?.action?.retry, true);
});

test("request guard: only the latest token is current", () => {
  const g = createRequestGuard();
  const a = g.next();
  const b = g.next();
  assert.equal(g.isLatest(a), false);
  assert.equal(g.isLatest(b), true);
  g.cancel();
  assert.equal(g.isLatest(b), false);
});

test("chat guard: a result is stale after a newer request or a chat switch", () => {
  const g = createChatGuard();
  const first = g.begin("chat-a");
  const second = g.begin("chat-a");
  assert.equal(g.isCurrent(first, "chat-a"), false, "older token");
  assert.equal(g.isCurrent(second, "chat-a"), true);
  assert.equal(g.isCurrent(second, "chat-b"), false, "user switched chats");
});

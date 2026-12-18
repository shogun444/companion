import { test } from "node:test";
import assert from "node:assert/strict";
import {
  adoptGeneratedDraft,
  emptyDraftSession,
  markDraftSent,
  activeDraft,
} from "../../src/lib/gmail/draft-session.ts";
import {
  findComposerProps,
  lastComposerTurnId,
  NO_DRAFT_TEXT,
  routeSendIntent,
  sendOpenDecision,
  type FlowTurn,
} from "../../src/lib/gmail/send-flow.ts";

// Validates: Requirements 17.1, 17.4, 17.5

const READY = { state: "connected", canSend: true };
const CARD = 'root = Col([frame])\nframe = ChannelFrame("gmail", "Draft", "a@x.com", "Now", "Draft", null, [EmailComposerCard(["a@x.com"], "Hi", "Hello")])';

function keys() {
  let n = 0;
  return () => `key-${++n}`;
}

test("send it routes to the chat's active draft", () => {
  const route = routeSendIntent({ active: { draftId: "d1" }, composerTurnId: "turn-a-1", toSelf: false, hasResults: false });
  assert.deepEqual(route, { kind: "active", draftId: "d1" });
});

test("without an active draft, the latest composer card is adopted", () => {
  const turns: FlowTurn[] = [
    { id: "u1", role: "user", content: "draft an email to a@x.com" },
    { id: "a1", role: "assistant", content: CARD },
    { id: "a2", role: "assistant", content: "Sure." },
  ];
  const turnId = lastComposerTurnId(turns);
  assert.equal(turnId, "a1");
  assert.deepEqual(routeSendIntent({ active: null, composerTurnId: turnId, toSelf: false, hasResults: false }), {
    kind: "adopt",
    turnId: "a1",
  });
});

test("no draft at all gives the local no-draft reply; 'send it to me' with results exports", () => {
  assert.deepEqual(routeSendIntent({ active: null, composerTurnId: null, toSelf: false, hasResults: true }), {
    kind: "reply",
    text: NO_DRAFT_TEXT,
  });
  assert.deepEqual(routeSendIntent({ active: null, composerTurnId: null, toSelf: true, hasResults: true }), { kind: "export" });
  assert.equal(lastComposerTurnId([{ id: "a", role: "assistant", content: "plain prose" }]), null);
});

test("a ready draft opens the modal; repeating send it after it was sent answers 'already sent'", () => {
  let { state, draft } = adoptGeneratedDraft(
    emptyDraftSession(),
    { recipients: ["a@x.com"], subject: "Hi", draft: "Hello" },
    { account: "me@gmail.com", chatId: "c", turnId: "a1" },
    keys(),
    () => "gen-1",
  );
  assert.deepEqual(sendOpenDecision(draft, READY), { kind: "modal", block: null });
  state = markDraftSent(state, draft.draftId);
  draft = activeDraft(state, "c")!;
  const again = sendOpenDecision(draft, READY);
  assert.equal(again.kind, "reply");
  assert.equal(again.kind === "reply" && again.block.code, "sent");
});

test("connection and permission problems open the modal with the reason; draft problems answer locally", () => {
  const ok = { to: ["a@x.com"], body: "Hi", status: "editing" as const, verified: true };
  const noPerm = sendOpenDecision(ok, { state: "connected", canSend: false });
  assert.equal(noPerm.kind, "modal");
  assert.equal(noPerm.kind === "modal" && noPerm.block?.code, "send_permission_missing");
  const bad = sendOpenDecision({ ...ok, to: ["Aman"] }, READY);
  assert.equal(bad.kind === "reply" && bad.block.code, "invalid_recipient");
});

test("findComposerProps reads the card from a parsed tree", () => {
  const tree = {
    type: "element",
    typeName: "Col",
    props: {
      children: [
        { type: "element", typeName: "ChannelFrame", props: { children: [{ type: "element", typeName: "EmailComposerCard", props: { recipients: ["me"] } }] } },
      ],
    },
  };
  assert.deepEqual(findComposerProps(tree), { recipients: ["me"] });
  assert.equal(findComposerProps({ type: "element", typeName: "Text", props: {} }), null);
});

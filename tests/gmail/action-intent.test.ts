import { test } from "node:test";
import assert from "node:assert/strict";
import { detectActionIntent, emailResultCount, emailResultTarget } from "../../src/lib/gmail/action-intent.ts";

// Validates: Requirements 16.12, 16.14

test("send intents use the current draft", () => {
  for (const text of ["send this email", "Send it", "send the draft", "OK, send it now", "send this reply via Gmail", "send."]) {
    assert.deepEqual(detectActionIntent(text), { kind: "send" }, text);
  }
});

// Validates: Requirements 17.3, 17.4
test("more send phrasings use the current draft", () => {
  for (const text of ["okay send it now", "yes send", "Yes, send it", "sure, send it", "go ahead and send the email", "send it please"]) {
    assert.deepEqual(detectActionIntent(text), { kind: "send" }, text);
  }
});

test("send-to-self phrasings are send intents with toSelf", () => {
  for (const text of ["send it to me", "Send it to myself", "send this to myself", "send the draft to me", "email me this", "email it to me", "ok send it to my email"]) {
    assert.deepEqual(detectActionIntent(text), { kind: "send", toSelf: true }, text);
  }
});

test("new-draft and other requests are not send intents", () => {
  for (const text of [
    "send an email to John about lunch",
    "send John a message",
    "send this to my manager",
    "how do I send an email?",
    "what's the weather",
  ]) {
    assert.notEqual(detectActionIntent(text)?.kind, "send", text);
  }
});

test("export intents", () => {
  for (const text of [
    "email me these restaurants",
    "Email me these places",
    "send these restaurants to my email",
    "export to Gmail",
    "export these results to my email",
    "mail me the results",
    "email me the calendar plan",
    "draft an email with these results",
    "turn this report into a Gmail draft",
    "Draft a beautiful email containing these five restaurants, with the same photos, formatted cards, food recommendations, locations and source links. Show me before sending.",
    "Email these results.",
    "Send the first three.",
    "Send the GitHub PR report.",
    "Email these movie recommendations.",
    "Send this chart.",
  ]) {
    assert.deepEqual(detectActionIntent(text), { kind: "export" }, text);
  }
  assert.equal(detectActionIntent("email me a summary of quantum physics"), null);
  assert.equal(detectActionIntent("send an email to John about lunch"), null);
});

test("rich export understands a requested subset without confusing format instructions for results", () => {
  assert.equal(emailResultCount("Send the first three."), 3);
  assert.equal(emailResultTarget("Send this chart."), "data");
  assert.equal(emailResultTarget("Email these movie recommendations."), "movies");
  assert.equal(emailResultTarget("Send the GitHub PR report."), "github");
  assert.equal(detectActionIntent("Draft a beautiful email to Sam about lunch"), null);
});

test("reply intents carry the instruction and the explicit flag", () => {
  assert.deepEqual(detectActionIntent("reply to this email"), { kind: "reply", instruction: "", explicit: false });
  assert.deepEqual(detectActionIntent("Reply to that email saying I'll be there at 5"), {
    kind: "reply",
    instruction: "saying I'll be there at 5",
    explicit: false,
  });
  assert.deepEqual(detectActionIntent("draft a reply to this email anyway, decline politely"), {
    kind: "reply",
    instruction: "decline politely",
    explicit: true,
  });
  assert.equal(detectActionIntent("reply to John"), null);
});

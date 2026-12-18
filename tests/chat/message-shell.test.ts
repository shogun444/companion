import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanActivitySnippet } from "../../src/lib/gmail/text-clean.ts";
import { messageBodyMaxWidth, messageLayout, type LayoutTurn } from "../../src/lib/message-layout.ts";
// Validates: Requirements 18.1, 18.2, 18.3

const greeting: LayoutTurn = { role: "assistant", content: "Hi! What should I call you?", localOnly: true };
const localProse: LayoutTurn = { role: "assistant", content: "No new messages since 9:41 AM.", localOnly: true };
const localProgram: LayoutTurn = {
  role: "assistant",
  content: 'root = GmailSearch("Priority", [])',
  leadIn: "Here are your top emails.",
  localOnly: true,
};
const modelProgram: LayoutTurn = { role: "assistant", content: 'root = DecisionCard("Pick one", [])' };
const streaming: LayoutTurn = { role: "assistant", content: "root = Card(", streaming: true };

test("greeting, local prose, local program, model program and streaming share one assistant layout", () => {
  const layouts = [greeting, localProse, localProgram, modelProgram, streaming].map((t) => messageLayout(t, "Muse"));
  for (const layout of layouts) {
    assert.deepEqual(layout, { role: "assistant", variant: "plain", align: "start", author: "Muse", header: true });
  }
});

test("assistant author falls back to OpenUI when no name is saved", () => {
  assert.equal(messageLayout(greeting).author, "OpenUI");
  assert.equal(messageLayout(greeting, "   ").author, "OpenUI");
});

test("user turns are right-aligned bubbles without a header; status is an inline line", () => {
  assert.deepEqual(messageLayout({ role: "user", content: "hi" }, "Muse"), {
    role: "user",
    variant: "bubble",
    align: "end",
    header: false,
  });
  const status = messageLayout({ role: "status" }, "Muse");
  assert.equal(status.variant, "inline");
  assert.equal(status.header, false);
});

test("body width: 760 default, 960 for stage cards, 1400 with the map split", () => {
  assert.equal(messageBodyMaxWidth("Plain prose reply"), 760);
  assert.equal(messageBodyMaxWidth('root = ChannelFrame("slack", [])'), 960);
  assert.equal(messageBodyMaxWidth("anything", true), 1400);
});

test("streaming never changes an assistant turn's layout", () => {
  const contents = ["", "prose", 'root = GmailSearch("x", [])', "Let me look up that.\nroot = Card("];
  for (const content of contents) {
    for (const leadIn of [undefined, "", "Here you go."]) {
      for (const localOnly of [undefined, true]) {
        for (const name of [undefined, null, "Muse"]) {
          const base: LayoutTurn = { role: "assistant", content, leadIn, localOnly };
          assert.deepEqual(messageLayout({ ...base, streaming: true }, name), messageLayout(base, name));
        }
      }
    }
  }
});

test("incoming batches use a single chat shell and open the original email by row", () => {
  const chat = readFileSync(new URL("../../src/components/cloud-chat.tsx", import.meta.url), "utf8");
  const activity = chat.split("if (turn.emailEvent) {")[1]?.split('if (turn.role === "user")')[0] ?? "";
  assert.equal(activity.match(/<ChatMessage\b/g)?.length, 1);
  assert.match(activity, /entry\.emailEvent\.showDivider/);
  assert.match(activity, /setDrawer\(\{ sources, index: sourceIndex \}\)/);
  assert.doesNotMatch(activity, /OpenUISantaLogo|New messages from last read|maxWidth/);
  assert.equal(cleanActivitySnippet("Sounds good! Sent with Slashy On Thu, Dec 17, 2026, someone wrote: Old reply"), "Sounds good!");
  assert.equal(cleanActivitySnippet("Thanks. On Thu, Dec 17, 2026, someone wrote: Old reply"), "Thanks.");
  assert.equal(cleanActivitySnippet("On Thursday we can confirm the schedule."), "On Thursday we can confirm the schedule.");
});

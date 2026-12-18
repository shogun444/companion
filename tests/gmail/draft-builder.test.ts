import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createParser } from "@openuidev/lang-core";
import {
  buildDraftProgram,
  buildReplyContext,
  DRAFT_HELPER_TEXT,
  toOpenUIString,
} from "../../src/lib/gmail/draft-builder.ts";
import type {
  Address,
  ThreadDetail,
  ThreadMessage,
} from "../../src/lib/gmail/types.ts";

const spec = JSON.parse(
  fs.readFileSync(new URL("../../src/generated/spec.json", import.meta.url), "utf8"),
);
const parser = createParser(spec.schema, "root");

const SELF = "me@example.com";
const BODY_MARKER = "SECRET-BODY-TEXT-42";

function message(
  partial: Partial<ThreadMessage> & { from: Address; internalDate: number },
): ThreadMessage {
  return {
    id: `m${partial.internalDate}`,
    to: [],
    cc: [],
    subject: "",
    date: "",
    body: BODY_MARKER,
    ...partial,
  };
}

type Node = { type: string; typeName: string; props: Record<string, unknown> };

function collectElements(value: unknown, out: Node[] = []): Node[] {
  if (Array.isArray(value)) {
    for (const v of value) collectElements(v, out);
  } else if (value && typeof value === "object") {
    const node = value as Node;
    if (node.type === "element") out.push(node);
    for (const v of Object.values(node.props ?? {})) collectElements(v, out);
  }
  return out;
}

const HOSTILE_NAME =
  'Ana "The \\ Boss"\nO\'Neil 😀 नमस्ते \u2028\u2029"); root = Text("pwned';
const HOSTILE_SUBJECT = 'Budget "Q3" \\ review\nनमस्ते 🚀"); root = Text("pwned';

test("draft program round-trips through the lang-core parser with hostile text", () => {
  const detail: ThreadDetail = {
    id: "18c0ffee00000001",
    subject: HOSTILE_SUBJECT,
    messages: [
      message({
        from: { name: "Old", email: "old@example.com" },
        internalDate: 2,
      }),
      message({
        from: { name: HOSTILE_NAME, email: "Ana@Example.com" },
        to: [{ name: "", email: SELF }],
        cc: [{ name: "Bo", email: "bo@example.com" }],
        internalDate: 5,
        date: "Dec 16, 4:02 PM",
      }),
    ],
  };
  const ctx = buildReplyContext(detail, SELF);
  const program = buildDraftProgram(detail, ctx);
  const result = parser.parse(program);

  assert.deepEqual(result.meta.errors, []);
  assert.equal(result.meta.incomplete, false);
  assert.equal(result.meta.statementCount, 3);

  const nodes = collectElements(result.root);
  assert.deepEqual(
    nodes.map((n) => n.typeName),
    ["Col", "ChannelFrame", "EmailComposerCard"],
  );

  const frame = nodes[1].props;
  assert.equal(frame.channel, "gmail");
  assert.equal(frame.sender, HOSTILE_NAME.trim());
  assert.equal(frame.handleOrEmail, "ana@example.com");
  assert.equal(frame.timestamp, "Dec 16, 4:02 PM");
  assert.equal(frame.subject, ctx.subject);
  // Real Gmail drafts carry no invented "needs reply" status (Requirement 15.2).
  assert.equal(frame.status ?? null, null);

  const card = nodes[2].props;
  assert.deepEqual(card.recipients, ctx.recipients);
  assert.equal(card.subject, ctx.subject);
  assert.equal(card.draft, ctx.draft);
  assert.equal(card.summaryRightValue, "2");
  assert.equal(card.helperText, DRAFT_HELPER_TEXT);
  assert.equal(card.defaultTone, "Concise");

  assert.ok(!program.includes(BODY_MARKER));
  assert.ok(!/\b(Markdown|HtmlView|Link|Image)\(/.test(program));
  assert.ok(!program.includes("\u2028") && !program.includes("\u2029"));
});

test("timestampLabel option overrides the message date", () => {
  const detail: ThreadDetail = {
    id: "t1",
    subject: "Hi",
    messages: [
      message({ from: { name: "A", email: "a@x.com" }, internalDate: 1, date: "raw" }),
    ],
  };
  const program = buildDraftProgram(detail, buildReplyContext(detail, SELF), {
    timestampLabel: "Today 9:00 AM",
  });
  const frame = collectElements(parser.parse(program).root)[1].props;
  assert.equal(frame.timestamp, "Today 9:00 AM");
});

test("recipients: latest From + To + Cc, case-insensitive dedupe, self excluded", () => {
  const detail: ThreadDetail = {
    id: "t2",
    subject: "x",
    messages: [
      // Out of order on purpose: the latest is chosen by internalDate.
      message({
        from: { name: "Zed", email: "zed@x.com" },
        to: [{ name: "", email: "c@x.com" }, { name: "", email: "ME@example.com" }],
        cc: [{ name: "", email: "Zed@X.com" }, { name: "", email: "d@x.com" }],
        internalDate: 9,
      }),
      message({ from: { name: "Early", email: "early@x.com" }, internalDate: 1 }),
    ],
  };
  assert.deepEqual(buildReplyContext(detail, SELF).recipients, [
    "zed@x.com",
    "c@x.com",
    "d@x.com",
  ]);
});

test("self-sent thread yields no recipients", () => {
  const detail: ThreadDetail = {
    id: "t3",
    subject: "note",
    messages: [
      message({
        from: { name: "Me", email: SELF },
        to: [{ name: "", email: "Me@Example.com" }],
        internalDate: 1,
      }),
    ],
  };
  assert.deepEqual(buildReplyContext(detail, SELF).recipients, []);
});

test("subject gets one Re: prefix", () => {
  const make = (subject: string): ThreadDetail => ({
    id: "t4",
    subject,
    messages: [message({ from: { name: "A", email: "a@x.com" }, internalDate: 1 })],
  });
  assert.equal(buildReplyContext(make("Lunch"), SELF).subject, "Re: Lunch");
  assert.equal(buildReplyContext(make("RE: x"), SELF).subject, "RE: x");
  assert.equal(buildReplyContext(make("re:y"), SELF).subject, "re:y");
  assert.equal(
    buildReplyContext(make("(no subject)"), SELF).subject,
    "Re: (no subject)",
  );
  assert.equal(buildReplyContext(make(""), SELF).subject, "Re: (no subject)");
});

test("draft is the starter template only, with no body text", () => {
  const detail: ThreadDetail = {
    id: "t5",
    subject: "x",
    messages: [
      message({ from: { name: "", email: "sam.lee@x.com" }, internalDate: 1 }),
    ],
  };
  const { draft } = buildReplyContext(detail, SELF);
  assert.equal(draft, "Hi sam.lee,\n\n\n\nBest,");
  assert.ok(!draft.includes(BODY_MARKER));
});

test("toOpenUIString escapes quotes, backslashes, newlines, and separators", () => {
  assert.equal(toOpenUIString('a"b\\c\nd'), '"a\\"b\\\\c\\nd"');
  assert.equal(toOpenUIString("x\u2028y\u2029"), '"x\\u2028y\\u2029"');
  const parsed = parser.parse(
    `root = EmailComposerCard([], ${toOpenUIString("😀 नमस्ते\u2028")}, "d")`,
  );
  assert.deepEqual(parsed.meta.errors, []);
  assert.equal(
    (parsed.root as unknown as Node).props.subject,
    "😀 नमस्ते\u2028",
  );
});

// Draft_Builder: turns a Gmail Thread_Detail into a local, non-AI OpenUI Lang
// program that renders the existing ChannelFrame + EmailComposerCard.
// Pure and client-safe: relative imports only, no `server-only`, no `node:`.
import { displayName } from "./addresses.ts";
import type { ReplyContext, ThreadDetail, ThreadMessage } from "./types.ts";

export const DRAFT_HELPER_TEXT =
  "Loaded from Gmail · starter template, not AI-generated";

const EMPTY_MESSAGE: ThreadMessage = {
  id: "",
  from: { name: "", email: "" },
  to: [],
  cc: [],
  subject: "",
  date: "",
  internalDate: 0,
  body: "",
};

function latestMessage(detail: ThreadDetail): ThreadMessage {
  const messages = Array.isArray(detail?.messages) ? detail.messages : [];
  if (messages.length === 0) return EMPTY_MESSAGE;
  // Stable sort by internalDate ascending; the last entry is the latest.
  const sorted = messages
    .map((m, i) => ({ m, i }))
    .sort(
      (a, b) =>
        (Number(a.m.internalDate) || 0) - (Number(b.m.internalDate) || 0) ||
        a.i - b.i,
    );
  return sorted[sorted.length - 1].m;
}

function normalize(email: unknown): string {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

function replySubject(raw: string): string {
  const subject = raw.trim() === "" ? "(no subject)" : raw.trim();
  return /^re:/i.test(subject) ? subject : `Re: ${subject}`;
}

/**
 * Address a reply goes to: the server-validated `Reply-To`, else the sender's
 * email. Never a display name (Requirement 17.2).
 */
export function replyAddress(message: { from?: { email?: string }; replyTo?: string }): string {
  const replyTo = normalize(message?.replyTo);
  return replyTo || normalize(message?.from?.email);
}

/** Builds recipients, subject, and the Starter_Template draft. No AI content. */
export function buildReplyContext(
  detail: ThreadDetail,
  selfEmail: string,
): ReplyContext {
  const latest = latestMessage(detail);
  const self = normalize(selfEmail);
  const seen = new Set<string>();
  const recipients: string[] = [];
  const primary = { name: latest.from?.name ?? "", email: replyAddress(latest) };
  const candidates = [primary, ...(latest.to ?? []), ...(latest.cc ?? [])];
  for (const address of candidates) {
    const email = normalize(address?.email);
    if (email === "" || email === self || seen.has(email)) continue;
    seen.add(email);
    recipients.push(email);
  }
  // A self-sent thread would leave nobody; the From fallback is also self
  // there, so the list correctly stays empty.
  if (recipients.length === 0) {
    const from = replyAddress(latest);
    if (from !== "" && from !== self) recipients.push(from);
  }

  const threadSubject =
    typeof detail?.subject === "string" && detail.subject.trim() !== ""
      ? detail.subject
      : (latest.subject ?? "");

  const name = displayName(latest.from).trim();
  const greeting = name === "" ? "Hi," : `Hi ${name},`;

  return {
    recipients,
    subject: replySubject(threadSubject),
    draft: `${greeting}\n\n\n\nBest,`,
  };
}

/**
 * Encodes a value as an OpenUI Lang string literal. JSON string escaping is
 * accepted by the lang-core tokenizer; U+2028/U+2029 are escaped too so the
 * literal never contains a raw line or paragraph separator.
 */
export function toOpenUIString(value: string): string {
  const text = typeof value === "string" ? value : String(value ?? "");
  return JSON.stringify(text)
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * OpenUI Lang for the reply composer. Emits only Col, ChannelFrame, and
 * EmailComposerCard, and never includes message bodies.
 */
export function buildDraftProgram(
  detail: ThreadDetail,
  ctx: ReplyContext,
  opts?: {
    timestampLabel?: string;
    /** Replaces DRAFT_HELPER_TEXT (for example for an AI-written body). */
    helperText?: string;
    /** Host draft ID; enables DraftEdited events and sending. */
    draftId?: string;
    /** Replaces the default "Messages: N" summary cell. */
    summaryRight?: { label: string; value: string };
  },
): string {
  const latest = latestMessage(detail);
  const sender = displayName(latest.from);
  const senderEmail = normalize(latest.from?.email);
  const timestamp = opts?.timestampLabel ?? latest.date ?? "";
  const count = Array.isArray(detail?.messages) ? detail.messages.length : 0;
  const s = toOpenUIString;
  const recipients = `[${ctx.recipients.map(s).join(", ")}]`;
  const right = opts?.summaryRight ?? { label: "Messages", value: String(count) };
  const helper = opts?.helperText ?? DRAFT_HELPER_TEXT;
  // Optional trailing args follow the zod prop order: …, defaultTone, draftId.
  const tail = opts?.draftId ? `"Concise", ${s(opts.draftId)}` : `"Concise"`;

  return [
    "root = Col([frame])",
    `frame = ChannelFrame("gmail", ${s(sender)}, ${s(senderEmail)}, ${s(timestamp)}, ${s(ctx.subject)}, null, [card])`,
    `card = EmailComposerCard(${recipients}, ${s(ctx.subject)}, ${s(ctx.draft)}, "From", ${s(sender)}, ${s(right.label)}, ${s(right.value)}, ${s(helper)}, ${tail})`,
  ].join("\n");
}

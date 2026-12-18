/**
 * Natural-language Gmail intent detection: pure, client-safe (Requirement 14.9).
 *
 * Deliberately conservative. A false negative just sends the message to normal
 * chat; a false positive would start a Gmail fetch the user did not ask for.
 *
 * Rules, applied in order to the normalized text:
 * 1. Empty or longer than 200 characters → null.
 * 2. Any action verb (draft, write, compose, reply, respond, send, forward,
 *    create, build, make, design, mock, generate) → null. Those requests go
 *    to normal chat, which can draft an email UI.
 * 3. Questions about Gmail itself ("what is gmail", "how do I…", "set up",
 *    "connect", "integrate") → null.
 * 4. "needs my attention" (with or without mail words), "important" plus a
 *    mail word, or a bare "what's important?" → `attention`.
 * 5. A mail word (gmail, email(s), e-mail(s), inbox, mail, mailbox) plus a
 *    read trigger (check, summarize, scan, show, list, review, read,
 *    "go through", "catch me up", "any new", "what's new", "did I get",
 *    "do I have", "new emails"/"new mail") → `unread` when "unread" appears,
 *    otherwise `check`.
 * 6. Anything else → null.
 *
 * Ranking phrasings ("top 5 emails that need priority", "organize my emails
 * by priority", "most important emails") return `priority`, checked before
 * rule 4. Any intent carries `size` when the user named a count (1–10).
 */

import type { DigestRequest } from "./digest-plan.ts";

export type GmailIntentKind = "check" | "unread" | "attention" | "priority";
export interface GmailIntent {
  kind: GmailIntentKind;
  /** Batch size the user asked for ("top 5", "my 3 latest"), 1–10. Absent when none was named. */
  size?: number;
}

const MAX_LENGTH = 200;
/** Largest batch a typed request can ask for. */
export const MAX_INTENT_SIZE = 10;

export const ACTION_VERB =
  /\b(draft|drafting|write|writing|compose|composing|reply|replying|respond|responding|send|sending|forward|forwarding|create|build|make|design|mock|mockup|generate)\b/;

export const ABOUT_GMAIL =
  /\bwhat(\s+is|'s)\s+(a\s+|an\s+)?(gmail|e-?mail|inbox)\b|\bhow\s+(do|does|can|could|should|to)\b|\bset\s?up\b|\bconnect\b|\bintegrat/;

export const MAIL_WORD = /\b(gmail|e-?mails?|inbox|mails?|mailbox)\b/;

const READ_TRIGGER =
  /\b(check|summari[sz]e|scan|show|list|review|read|find|get|fetch|pull)\b|\bgo through\b|\bcatch me up\b|\bany(thing)?\s+new\b|\bwhat('s|\s+is)\s+new\b|\bdid\s+i\s+(get|receive)\b|\bdo\s+i\s+have\b|\bnew\s+(e-?mails?|mails?)\b/;

const ATTENTION = /\bneeds?\s+my\s+attention\b/;
const BARE_IMPORTANT = /^(what('s|\s+is)|anything)\s+important\??$/;

/** "priority" and common typos, "prioritize", "rank", "most important", "need attention", "urgent". */
const PRIORITY =
  /\b(priority|priorities|prority|priorty|proirity|prioritie?s|prioriti[sz]e[ds]?|prioriti[sz]ing|rank|ranked|ranking|urgent|urgency)\b|\bmost\s+(important|urgent|pressing)\b|\bby\s+importance\b|\bin\s+order\s+of\s+importance\b|\bneeds?\s+(?!my\b)(?:\w+\s+)?attention\b/;
/** "organize/sort/triage my emails" ask for a ranked view too. */
const ORGANIZE = /\b(organi[sz]e|organi[sz]ing|sort|triage)\b/;

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};
const NUM = "(\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten)";
const SIZE_BEFORE = new RegExp(`\\b(?:top|latest|last|recent|newest|first)\\s+${NUM}\\b`);
const SIZE_AFTER = new RegExp(
  `\\b${NUM}\\s+(?:(?:most\\s+)?(?:latest|last|recent|newest|new|important|unread|top)\\s+)?(?:e-?mails?|mails?|messages?)\\b`,
);

/** The batch size the user named, clamped to 1–10; null when none. */
export function requestedSize(text: string): number | null {
  const t = normalize(text);
  const m = SIZE_BEFORE.exec(t) ?? SIZE_AFTER.exec(t);
  if (!m) return null;
  const raw = m[1];
  const n = /^\d+$/.test(raw) ? Number(raw) : NUMBER_WORDS[raw];
  if (!Number.isFinite(n) || n < 1) return null;
  return Math.min(MAX_INTENT_SIZE, Math.floor(n));
}


export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The digest request for an intent. Priority and attention read the newest
 * inbox messages (seen or not) ranked by priority; a named count reads that
 * many latest messages; otherwise the "new since last check" digest.
 */
export function digestRequestFor(intent: GmailIntent): DigestRequest {
  const size = intent.size ? { size: Math.min(MAX_INTENT_SIZE, intent.size) } : {};
  if (intent.kind === "priority" || intent.kind === "attention") {
    return { mode: "latest", priority: true, ...size };
  }
  if (intent.kind === "unread") return { mode: "unread", ...size };
  return intent.size ? { mode: "latest", ...size } : { mode: "new" };
}

export function detectGmailIntent(text: string): GmailIntent | null {
  if (typeof text !== "string") return null;
  const t = normalize(text);
  if (!t || t.length > MAX_LENGTH) return null;
  if (ACTION_VERB.test(t)) return null;
  if (ABOUT_GMAIL.test(t)) return null;

  const hasMailWord = MAIL_WORD.test(t);
  const size = requestedSize(t);
  const withSize = (kind: GmailIntentKind): GmailIntent => (size ? { kind, size } : { kind });
  // Ranking / organizing phrasings ("top 5 emails that need priority").
  if (hasMailWord && (PRIORITY.test(t) || ORGANIZE.test(t))) return withSize("priority");
  if (ATTENTION.test(t) || BARE_IMPORTANT.test(t) || (hasMailWord && /\bimportant\b/.test(t))) {
    return withSize("attention");
  }
  if (hasMailWord && READ_TRIGGER.test(t)) {
    return withSize(/\bunread\b/.test(t) ? "unread" : "check");
  }
  return null;
}

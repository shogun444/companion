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
 */

export type GmailIntentKind = "check" | "unread" | "attention";
export interface GmailIntent {
  kind: GmailIntentKind;
}

const MAX_LENGTH = 200;

export const ACTION_VERB =
  /\b(draft|drafting|write|writing|compose|composing|reply|replying|respond|responding|send|sending|forward|forwarding|create|build|make|design|mock|mockup|generate)\b/;

export const ABOUT_GMAIL =
  /\bwhat(\s+is|'s)\s+(a\s+|an\s+)?(gmail|e-?mail|inbox)\b|\bhow\s+(do|does|can|could|should|to)\b|\bset\s?up\b|\bconnect\b|\bintegrat/;

export const MAIL_WORD = /\b(gmail|e-?mails?|inbox|mail|mailbox)\b/;

const READ_TRIGGER =
  /\b(check|summari[sz]e|scan|show|list|review|read)\b|\bgo through\b|\bcatch me up\b|\bany(thing)?\s+new\b|\bwhat('s|\s+is)\s+new\b|\bdid\s+i\s+(get|receive)\b|\bdo\s+i\s+have\b|\bnew\s+(e-?mails?|mail)\b/;

const ATTENTION = /\bneeds?\s+my\s+attention\b/;
const BARE_IMPORTANT = /^(what('s|\s+is)|anything)\s+important\??$/;

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function detectGmailIntent(text: string): GmailIntent | null {
  if (typeof text !== "string") return null;
  const t = normalize(text);
  if (!t || t.length > MAX_LENGTH) return null;
  if (ACTION_VERB.test(t)) return null;
  if (ABOUT_GMAIL.test(t)) return null;

  const hasMailWord = MAIL_WORD.test(t);
  if (ATTENTION.test(t) || BARE_IMPORTANT.test(t) || (hasMailWord && /\bimportant\b/.test(t))) {
    return { kind: "attention" };
  }
  if (hasMailWord && READ_TRIGGER.test(t)) {
    return { kind: /\bunread\b/.test(t) ? "unread" : "check" };
  }
  return null;
}

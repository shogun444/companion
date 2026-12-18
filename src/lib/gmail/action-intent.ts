// Send / export / reply intent detection for typed messages (Requirements
// 16.10, 16.12, 16.14). Pure and client-safe: no imports.
//
// Deliberately strict. A false negative sends the text to normal chat; a
// false positive would open a send flow the user did not ask for.
// - send: the whole message is "send it" / "send this email" / "send the
//   draft" (optionally "ok", "please", "now", "via gmail"). "send an email to
//   John about lunch" is a new-draft request and is NOT a send. "send it to
//   me" / "email me this" is a send with `toSelf` (Requirement 17.3).
// - export: "email me these places", "send these restaurants to my email",
//   "export to Gmail".
// - reply: "reply to this email …" / "draft a reply to that email …"; the
//   rest of the message becomes the instruction. "anyway" marks an explicit
//   request that skips the automated-message warning.

export type ActionIntent =
  | { kind: "send"; toSelf?: true }
  | { kind: "export" }
  | { kind: "reply"; instruction: string; explicit: boolean };

const MAX_LENGTH = 200;
const MAX_INSTRUCTION = 500;

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

const PREFIX =
  "(?:(?:ok(?:ay)?|yes|yeah|yep|sure|great|perfect|cool|nice|looks good|lgtm|alright|all right)[,!.]?\\s+)*(?:please\\s+)?(?:(?:can|could|would) you\\s+)?(?:go ahead and\\s+|just\\s+)?";
const OBJECT = "(?:\\s+(?:it|this|that|the|my))?(?:\\s+(?:email|e-mail|mail|draft|reply|message))?";
const VIA = "(?:\\s+(?:via|with|through|from|in|using)\\s+gmail)?";
const TAIL = "(?:\\s+(?:now|please|already|right away))*";

const SEND = new RegExp(`^${PREFIX}send${OBJECT}${VIA}${TAIL}$`);
const SELF = "(?:me|myself|my (?:own )?(?:e-?mail|gmail|inbox|address|e-?mail address))";
/** "send it to me", "send the draft to myself", "email this to me". */
const SEND_SELF = new RegExp(
  `^${PREFIX}(?:send|e-?mail|mail|forward)(?:\\s+(?:it|this|that|the (?:draft|email|e-mail|message|reply)|this (?:draft|email|e-mail|message|reply)|my draft))?\\s+to\\s+${SELF}${VIA}${TAIL}$`,
);
/** "email me this", "mail me the draft", "send me it". */
const EMAIL_ME_THIS = new RegExp(
  `^${PREFIX}(?:send|e-?mail|mail)\\s+(?:me|myself)\\s+(?:it|this|that|the (?:draft|email|e-mail|message)|this (?:draft|email|e-mail|message))${VIA}${TAIL}$`,
);

const RESULTS_WORD =
  /\b(?:these|those|them|results?|places?|restaurants?|cafes?|caf\u00e9s?|hotels?|spots?|options?|picks?|recommendations?|bars?|shops?|attractions?|list|profiles?|movies?|tables?|charts?|calendar plans?|reports?|pull requests?)\b/;
const EMAIL_ME = /\b(?:e-?mail|mail|send)\s+(?:(?:it|this|them|these|those|the\s+\w+|this\s+\w+|these\s+\w+)\s+to\s+)?(?:me|myself)\b/;
const SEND_TO_MY_EMAIL =
  /\b(?:send|email|mail|forward)\s+(?:these|those|the|this|them|it|all)\b.*\bto\s+(?:my\s+)?(?:e-?mail|gmail|inbox|mail)\b/;
const EXPORT = /\bexport\b.*\b(?:to|via|into|in)\s+(?:my\s+)?(?:gmail|e-?mail|inbox|mail)\b/;
const DRAFT_RESULTS = new RegExp(
  `^${PREFIX}(?:(?:turn|convert) (?:these results|this report|this chart|this table|this calendar plan) into an? (?:e-?mail|gmail draft)|(?:draft|compose) an? e-?mail (?:with|from|of) (?:these results|this report|this chart|this table|this calendar plan))${TAIL}$`,
);
const RESULT_REFERENCE = "(?:results?|restaurants?|places?|recommendations?|movies?|profiles?|(?:github\\s+)?(?:pr|pull request) report|charts?|tables?|calendar (?:plan|schedule))";
const RICH_DRAFT_REQUEST = new RegExp(
  `^${PREFIX}(?:(?:draft|compose|write|prepare)\\b[^.!?]{0,55}\\be-?mail\\b[^.!?]{0,150}\\b(?:these|those|this|the|existing|above)\\b[^.!?]{0,40}\\b${RESULT_REFERENCE}\\b|(?:email|send|export)\\s+(?:me\\s+)?(?:these|those|this|the)\\b[^.!?]{0,40}\\b${RESULT_REFERENCE}\\b|(?:email|send)\\s+(?:me\\s+)?the first (?:[1-9]\\d?|one|two|three|four|five|six)(?:\\s+${RESULT_REFERENCE})?(?:$|[,.!?]))`,
);

export type EmailResultTarget = "places" | "movies" | "profile" | "github" | "data" | "calendar" | "any";
const RESULT_COUNTS = ["", "one", "two", "three", "four", "five", "six"];

export function emailResultTarget(text: string): EmailResultTarget {
  if (/\b(?:(?:github\s+)?(?:pr|pull request) report)\b/i.test(text)) return "github";
  if (/\bcalendar (?:plan|schedule)\b/i.test(text)) return "calendar";
  if (/\b(?:movies?|films?)\b/i.test(text)) return "movies";
  if (/\b(?:restaurants?|places?)\b/i.test(text)) return "places";
  if (/\b(?:charts?|tables?)\b/i.test(text)) return "data";
  if (/\bprofiles?\b/i.test(text)) return "profile";
  return "any";
}

export function emailResultCount(text: string): number | undefined {
  const count = /\b(?:first|top|these|those)\s+([1-9]\d?|one|two|three|four|five|six)\b/i.exec(text)?.[1].toLowerCase();
  if (!count) return undefined;
  const word = RESULT_COUNTS.indexOf(count);
  return word > 0 ? word : Number(count);
}

export const RICH_DRAFT_FOLLOW_UP = /^(?:(?:include|keep) all (?:the )?images|add (?:the )?source links|(?:make|keep) the introduction shorter|shorten the introduction|(?:open|show|review) (?:the|my) (?:rich )?draft)[.!]?$/i;

const REPLY =
  /^(?:please\s+)?(?:(?:can you\s+|could you\s+)?)(?:(?:draft|write|compose)\s+(?:a\s+|an\s+)?(?:reply|response|answer)\s+to|reply\s+to|respond\s+to|answer)\s+(?:this|that|the)\s+(?:e-?mail|mail|message|one)\b(.*)$/;

/**
 * Reading requests that use "email(s)" as a noun ("find the top 5 emails that
 * need priority", "list my emails", "which emails need attention") are never
 * send, export, or reply actions (Requirement 18.4).
 */
const READING =
  /^(?:please\s+)?(?:(?:can|could|would) you\s+)?(?:find|list|show|rank|organi[sz]e|prioriti[sz]e|sort|summari[sz]e|check|scan|review|get|fetch|which|what)\b/;

export function detectActionIntent(text: string): ActionIntent | null {
  if (typeof text !== "string") return null;
  const t = normalize(text).replace(/[.!?]+$/, "").trim();
  if (!t || t.length > 1000) return null;
  if (READING.test(t)) return null;
  if (RICH_DRAFT_REQUEST.test(t)) return { kind: "export" };
  if (t.length > MAX_LENGTH) return null;

  // Pronoun/draft objects ("send it to me") refer to the current draft; the
  // host falls back to exporting results when the chat has no draft.
  if (SEND_SELF.test(t) || EMAIL_ME_THIS.test(t)) return { kind: "send", toSelf: true };
  if (EXPORT.test(t) || DRAFT_RESULTS.test(t) || SEND_TO_MY_EMAIL.test(t) || (EMAIL_ME.test(t) && RESULTS_WORD.test(t))) {
    return { kind: "export" };
  }
  if (SEND.test(t)) return { kind: "send" };

  const reply = REPLY.exec(t);
  if (reply) {
    // Instruction keeps the user's original casing: take the same tail from the raw text.
    const raw = text.replace(/\s+/g, " ").trim().replace(/[.!?]+$/, "");
    const tail = raw.slice(raw.length - reply[1].length);
    const explicit = /\banyway\b/i.test(tail);
    const instruction = tail
      .replace(/\banyway\b/gi, " ")
      .replace(/^[\s,:;\-–—]+/, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_INSTRUCTION);
    return { kind: "reply", instruction, explicit };
  }
  return null;
}

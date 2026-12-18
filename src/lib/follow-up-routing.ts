// Deterministic local routing for clear follow-ups (Requirement 17.12). Pure
// and client-safe: decides from the typed text and the chat's conversation
// context only, never calls the model. Runs after "send it" routing.
//
// - "open this/that PR"            → the selected PR (drawer)
// - "reply to that/this email"     → the existing reply flow with the selected message
// - "email these places to myself" / "export these" → the existing export flow
// - "add these places to my calendar" → a local CalendarPlan built from the results
// A follow-up whose reference can't be resolved gets one short local question.
import { detectActionIntent } from "./gmail/action-intent.ts";
import type { ConversationContext, PrRef } from "./conversation-context.ts";

export type FollowUpIntent =
  | { kind: "open-pr" }
  | { kind: "reply"; instruction: string; explicit: boolean }
  | { kind: "export" }
  | { kind: "calendar" };

export type FollowUpRoute =
  | { kind: "open-pr"; pr: PrRef }
  | { kind: "reply"; messageId: string; threadId?: string; instruction: string; explicit: boolean }
  /** No message in context: the existing reply flow resolves the target (open drawer, last email turn). */
  | { kind: "reply-fallback"; instruction: string; explicit: boolean }
  | { kind: "export"; turnId: string }
  | { kind: "calendar"; turnId: string }
  | { kind: "ask"; text: string };

export const ASK_WHICH_PR = "Which pull request? Click one in the list, or name it like owner/repo#123.";
export const ASK_WHICH_RESULTS = "Which results? Ask me to find some places first, then I can export them.";
export const ASK_WHICH_PLACES = "Which places? Ask me to find some places first, then I can add them to your calendar.";
export const ASK_NOT_PLACES = "Those results aren't places. Which places should I add to your calendar?";

const MAX_LENGTH = 200;

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.!?]+$/, "")
    .trim();
}

const PREFIX = "(?:(?:ok(?:ay)?|yes|sure|great|cool|nice)[,!.]?\\s+)*(?:please\\s+)?(?:(?:can|could|would) you\\s+)?(?:go ahead and\\s+|just\\s+)?";
const TAIL = "(?:\\s+(?:again|now|please|for me))*";
const NOUN =
  "(?:places?|restaurants?|cafes?|caf\\u00e9s?|spots?|hotels?|bars?|picks?|options?|results?|recommendations?|attractions?)";
const COUNT = "(?:\\d{1,2}|two|three|four|five|six|top \\d{1,2}|top (?:two|three|four|five|six))";
/** "these", "these places", "the top 3 places", "them", "all of them". */
const OBJ = `(?:(?:all\\s+)?(?:these|those)(?:\\s+${COUNT})?(?:\\s+${NOUN})?|them|all of (?:them|these|those)|the\\s+(?:${COUNT}\\s+)?${NOUN}|all\\s+${NOUN})`;

const OPEN_PR = new RegExp(
  `^${PREFIX}(?:open|show(?: me)?|view|pull up)\\s+(?:this|that|the|the selected|this selected)\\s+(?:pr|pull request)${TAIL}$`,
);
const CALENDAR = new RegExp(
  `^${PREFIX}(?:add|put|save|schedule)\\s+${OBJ}\\s+(?:to|on|in|into)\\s+(?:my\\s+)?(?:google\\s+)?calendar${TAIL}$`,
);
const EXPORT_BARE = new RegExp(`^${PREFIX}export\\s+${OBJ}${TAIL}$`);

/** Classifies a typed follow-up, or null for normal chat. */
export function detectFollowUp(text: string): FollowUpIntent | null {
  if (typeof text !== "string") return null;
  const t = normalize(text);
  if (!t || t.length > MAX_LENGTH) return null;
  if (OPEN_PR.test(t)) return { kind: "open-pr" };
  if (CALENDAR.test(t)) return { kind: "calendar" };
  if (EXPORT_BARE.test(t)) return { kind: "export" };
  const action = detectActionIntent(text);
  if (action?.kind === "export") return { kind: "export" };
  if (action?.kind === "reply") return { kind: "reply", instruction: action.instruction, explicit: action.explicit };
  return null;
}

/** Resolves a follow-up against the chat's context. */
export function routeFollowUp(intent: FollowUpIntent, ctx: ConversationContext): FollowUpRoute {
  switch (intent.kind) {
    case "open-pr":
      return ctx.github?.pr ? { kind: "open-pr", pr: ctx.github.pr } : { kind: "ask", text: ASK_WHICH_PR };
    case "reply": {
      const messageId = ctx.gmail?.messageId;
      if (!messageId) return { kind: "reply-fallback", instruction: intent.instruction, explicit: intent.explicit };
      return {
        kind: "reply",
        messageId,
        ...(ctx.gmail?.threadId ? { threadId: ctx.gmail.threadId } : {}),
        instruction: intent.instruction,
        explicit: intent.explicit,
      };
    }
    case "export":
      return ctx.results ? { kind: "export", turnId: ctx.results.turnId } : { kind: "ask", text: ASK_WHICH_RESULTS };
    case "calendar":
      if (!ctx.results) return { kind: "ask", text: ASK_WHICH_PLACES };
      if (ctx.results.kind !== "places") return { kind: "ask", text: ASK_NOT_PLACES };
      return { kind: "calendar", turnId: ctx.results.turnId };
  }
}

/** Convenience: classify and route in one step. */
export function routeFollowUpText(text: string, ctx: ConversationContext): FollowUpRoute | null {
  const intent = detectFollowUp(text);
  return intent ? routeFollowUp(intent, ctx) : null;
}

// ---------- places → CalendarPlan ----------

export interface PlaceForCalendar {
  name: string;
  address?: string;
  sourceUrl?: string;
}

const MAX_PLACES = 30;
const TITLE_MAX = 100;
const NOTES_MAX = 500;

function oneLine(s: string): string {
  return s.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
}

function safeHttps(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A CalendarPlan program with one one-time event per place. No date, start,
 * or end is set, so the card asks for them ("Time needed"). Notes hold the
 * address and the source link.
 */
export function buildPlacesCalendarProgram(places: readonly PlaceForCalendar[], timezone?: string): string | null {
  const events: string[] = [];
  const seen = new Set<string>();
  for (const p of places) {
    if (events.length >= MAX_PLACES) break;
    const title = oneLine(typeof p?.name === "string" ? p.name : "").slice(0, TITLE_MAX).trim();
    if (!title || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());
    const notes = [p.address ? oneLine(p.address) : "", safeHttps(p.sourceUrl) ?? ""].filter(Boolean).join("\n").slice(0, NOTES_MAX);
    events.push(
      `{title: ${JSON.stringify(title)}, recurrence: "once", kind: "block"${notes ? `, notes: ${JSON.stringify(notes)}` : ""}}`,
    );
  }
  if (events.length === 0) return null;
  const tz = typeof timezone === "string" && /^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(timezone) ? `, ${JSON.stringify(timezone)}` : "";
  return `root = CalendarPlan([\n  ${events.join(",\n  ")}\n]${tz})`;
}

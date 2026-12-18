// Pure routing decisions for typed "send it" requests and composer cards
// (Requirements 17.1, 17.4, 17.5). Client-safe; relative imports only.
import { sendBlockReason, type ActiveDraft, type SendBlock, type SendStatusInput } from "./draft-session.ts";

export const NO_DRAFT_TEXT = "There's no draft in this chat yet \u2014 ask me to draft an email first.";

/** Minimal turn shape the router reads. */
export interface FlowTurn {
  id: string;
  role: string;
  content: string;
  gmailDraft?: { draftId: string; sent?: boolean };
}

const COMPOSER_RE = /\bEmailComposerCard\s*\(/;
export const EMAIL_RESULTS_RE = /\b(?:Card|Image|DecisionCard|ReviewRankCard|EntityDeepDiveCard|CalendarPlan|(?:Data)?Table|(?:Data)?Chart|DataKpi|GithubPullRequests)\s*\(/;

/** Earlier turns are eligible only when this chat explicitly refers back to them. */
export function earlierDraftResults(turns: readonly FlowTurn[], draftIndex: number): FlowTurn | undefined {
  if (draftIndex <= 0 || turns[draftIndex]?.gmailDraft) return undefined;
  const preceding = turns.slice(0, draftIndex);
  const request = preceding.findLast((turn) => turn.role === "user")?.content ?? "";
  if (!/\b(?:this|that|these|those|same|previous|above|earlier)\s+(?:results?|draft|email|plan|report|recommendations?|itinerary|cards?|charts?|places?|photos?)\b/i.test(request)) return undefined;
  return preceding.findLast((turn) => turn.role === "assistant" && EMAIL_RESULTS_RE.test(turn.content));
}

export function hasComposer(content: string): boolean {
  return typeof content === "string" && COMPOSER_RE.test(content);
}

/** The latest assistant turn that renders an EmailComposerCard, or null. */
export function lastComposerTurnId(turns: readonly FlowTurn[]): string | null {
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i];
    if (t.role === "assistant" && (t.gmailDraft || hasComposer(t.content))) return t.id;
  }
  return null;
}

export function hasResultsTurn(turns: readonly FlowTurn[]): boolean {
  return turns.some((t) => t.role === "assistant" && EMAIL_RESULTS_RE.test(t.content));
}

type ElementNode = { type: "element"; typeName: string; props: Record<string, unknown> };

function isElement(value: unknown): value is ElementNode {
  return (
    !!value &&
    typeof value === "object" &&
    (value as { type?: unknown }).type === "element" &&
    typeof (value as { typeName?: unknown }).typeName === "string"
  );
}

/** Depth-first search of a parsed program for the first EmailComposerCard's props. */
export function findComposerProps(root: unknown, depth = 0): Record<string, unknown> | null {
  if (depth > 40 || !root || typeof root !== "object") return null;
  if (Array.isArray(root)) {
    for (const v of root) {
      const found = findComposerProps(v, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (isElement(root) && root.typeName === "EmailComposerCard") return root.props ?? {};
  const values = isElement(root) ? Object.values(root.props ?? {}) : Object.values(root as Record<string, unknown>);
  for (const v of values) {
    const found = findComposerProps(v, depth + 1);
    if (found) return found;
  }
  return null;
}

export type SendRoute =
  /** Use the chat's active draft. */
  | { kind: "active"; draftId: string }
  /** Adopt the card in this turn first, then use it. */
  | { kind: "adopt"; turnId: string }
  /** "Send this to me" with no draft but place results: export them to self. */
  | { kind: "export" }
  | { kind: "reply"; text: string };

/**
 * Typed "send it": the active draft wins; otherwise the latest composer card
 * in the chat is adopted; otherwise a local "no draft yet" reply. Never a
 * model call.
 */
export function routeSendIntent(input: {
  active: Pick<ActiveDraft, "draftId"> | null;
  composerTurnId: string | null;
  toSelf: boolean;
  hasResults: boolean;
}): SendRoute {
  if (input.active) return { kind: "active", draftId: input.active.draftId };
  if (input.composerTurnId) return { kind: "adopt", turnId: input.composerTurnId };
  if (input.toSelf && input.hasResults) return { kind: "export" };
  return { kind: "reply", text: NO_DRAFT_TEXT };
}

export type SendOpen =
  /** Open the confirmation modal; `block` (connection/permission/error) is shown in it. */
  | { kind: "modal"; block: SendBlock | null }
  /** Don't open the modal; answer locally with the reason. */
  | { kind: "reply"; block: SendBlock };

const MODAL_BLOCKS = new Set<SendBlock["code"]>(["disconnected", "send_permission_missing", "error"]);

/** Whether a send request for this draft opens the modal or gets a local reason. */
export function sendOpenDecision(
  draft: Pick<ActiveDraft, "to" | "body" | "status" | "verified"> & { cc?: string[] } | null,
  status: SendStatusInput | null,
): SendOpen {
  const block = sendBlockReason(draft, status);
  if (!block) return { kind: "modal", block: null };
  if (MODAL_BLOCKS.has(block.code) && !(block.code === "disconnected" && !block.action)) {
    return { kind: "modal", block };
  }
  return { kind: "reply", block };
}

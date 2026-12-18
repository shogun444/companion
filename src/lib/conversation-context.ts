// Typed per-conversation context (Requirement 17.12). Pure reducer plus a
// small in-memory store keyed by chat ID. Session memory only: never written
// to localStorage, IndexedDB, or chat turns.
//
// Holds IDs, filters, and subjects only. Email bodies, draft text, document
// contents, and PR contents are never stored here; the active draft lives in
// draft-session and is referenced by `draftId`.
import { createChatGuard, type ChatGuard } from "./gmail/draft-session.ts";

export type ResultsKind = "places" | "products" | "movies";
export type PendingKind = "send" | "export" | "calendar";
export type GithubPrState = "all" | "merged" | "open" | "closed";

export interface PrRef {
  owner: string;
  repo: string;
  number: number;
}

export interface GithubContext {
  login?: string;
  owner?: string;
  /** "owner/name". */
  repo?: string;
  year?: number;
  state?: GithubPrState;
  pr?: PrRef;
  /** Index of the chat turn the filters came from; older turns can't overwrite newer ones. */
  turnIndex?: number;
}

export interface ConversationContext {
  gmail?: { messageId?: string; threadId?: string; subject?: string };
  /** Pointer into draft-session; the draft itself is not copied. */
  draftId?: string;
  results?: { turnId: string; kind: ResultsKind };
  github?: GithubContext;
  docId?: string;
  calendarTurnId?: string;
  pending?: { kind: PendingKind; turnId: string };
}

export interface GithubFilters {
  login?: string;
  owner?: string;
  repo?: string;
  year?: number;
  state?: GithubPrState;
}

export type ContextAction =
  | { type: "gmail"; messageId?: string; threadId?: string; subject?: string }
  | { type: "draft"; draftId: string | null }
  | { type: "results"; turnId: string; kind: ResultsKind }
  | { type: "github"; filters: GithubFilters; turnIndex: number; onlyPr?: PrRef | null }
  | { type: "githubPr"; pr: PrRef }
  | { type: "doc"; docId: string | null }
  | { type: "calendar"; turnId: string }
  | { type: "pending"; pending: { kind: PendingKind; turnId: string } | null }
  | { type: "reset" };

// ---------- sanitizers ----------

const ID_RE = /^[A-Za-z0-9_.:-]{1,200}$/;
const OWNER_RE = /^[A-Za-z0-9-]{1,39}$/;
const REPO_RE = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/;
const REPO_PART_RE = /^[A-Za-z0-9_.-]{1,100}$/;
const LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const SUBJECT_MAX = 150;

function id(v: unknown): string | undefined {
  return typeof v === "string" && ID_RE.test(v) ? v : undefined;
}

/** One line, no control characters, capped. */
export function cleanSubject(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const s = v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return s ? s.slice(0, SUBJECT_MAX) : undefined;
}

export function cleanPr(v: unknown): PrRef | undefined {
  if (!v || typeof v !== "object") return undefined;
  const { owner, repo, number } = v as Record<string, unknown>;
  if (typeof owner !== "string" || !OWNER_RE.test(owner)) return undefined;
  if (typeof repo !== "string" || !REPO_PART_RE.test(repo)) return undefined;
  if (typeof number !== "number" || !Number.isInteger(number) || number < 1) return undefined;
  return { owner, repo, number };
}

export function cleanFilters(v: unknown): GithubFilters {
  const out: GithubFilters = {};
  if (!v || typeof v !== "object") return out;
  const r = v as Record<string, unknown>;
  if (typeof r.owner === "string" && OWNER_RE.test(r.owner)) out.owner = r.owner;
  if (typeof r.repo === "string" && REPO_RE.test(r.repo)) out.repo = r.repo;
  if (typeof r.login === "string" && LOGIN_RE.test(r.login)) out.login = r.login;
  if (typeof r.year === "number" && Number.isInteger(r.year) && r.year >= 2008 && r.year <= 2100) out.year = r.year;
  if (r.state === "all" || r.state === "merged" || r.state === "open" || r.state === "closed") out.state = r.state;
  return out;
}

function sameFilters(a: GithubFilters, b: GithubFilters): boolean {
  return a.owner === b.owner && a.repo === b.repo && a.login === b.login && a.year === b.year && a.state === b.state;
}

function filtersOf(g: GithubContext | undefined): GithubFilters {
  const out: GithubFilters = {};
  if (!g) return out;
  if (g.owner) out.owner = g.owner;
  if (g.repo) out.repo = g.repo;
  if (g.login) out.login = g.login;
  if (g.year !== undefined) out.year = g.year;
  if (g.state) out.state = g.state;
  return out;
}

function without<K extends keyof ConversationContext>(ctx: ConversationContext, key: K): ConversationContext {
  if (!(key in ctx)) return ctx;
  const next = { ...ctx };
  delete next[key];
  return next;
}

// ---------- reducer ----------

/** Pure. Invalid input leaves the state unchanged. */
export function reduceContext(state: ConversationContext, action: ContextAction): ConversationContext {
  switch (action.type) {
    case "reset":
      return {};
    case "gmail": {
      const messageId = id(action.messageId);
      const threadId = id(action.threadId);
      if (!messageId && !threadId) return state;
      const subject = cleanSubject(action.subject);
      return {
        ...state,
        gmail: { ...(messageId ? { messageId } : {}), ...(threadId ? { threadId } : {}), ...(subject ? { subject } : {}) },
      };
    }
    case "draft": {
      const draftId = id(action.draftId);
      if (!draftId) return without(state, "draftId");
      return state.draftId === draftId ? state : { ...state, draftId };
    }
    case "results": {
      const turnId = id(action.turnId);
      if (!turnId || !["places", "products", "movies"].includes(action.kind)) return state;
      if (state.results?.turnId === turnId && state.results.kind === action.kind) return state;
      return { ...state, results: { turnId, kind: action.kind } };
    }
    case "github": {
      const filters = cleanFilters(action.filters);
      const turnIndex = Number.isInteger(action.turnIndex) && action.turnIndex >= 0 ? action.turnIndex : 0;
      const prev = state.github;
      // A remounted older turn never overwrites the latest turn's filters.
      if (prev?.turnIndex !== undefined && turnIndex < prev.turnIndex) return state;
      const onlyPr = cleanPr(action.onlyPr);
      if (prev && prev.turnIndex === turnIndex && sameFilters(filtersOf(prev), filters)) {
        // Same turn re-rendered: keep a PR the user selected; adopt a sole PR only when none is selected.
        if (prev.pr || !onlyPr) return state;
        return { ...state, github: { ...prev, pr: onlyPr } };
      }
      return { ...state, github: { ...filters, turnIndex, ...(onlyPr ? { pr: onlyPr } : {}) } };
    }
    case "githubPr": {
      const pr = cleanPr(action.pr);
      if (!pr) return state;
      const prev = state.github ?? {};
      if (prev.pr && prev.pr.owner === pr.owner && prev.pr.repo === pr.repo && prev.pr.number === pr.number) return state;
      return { ...state, github: { ...prev, pr } };
    }
    case "doc": {
      const docId = id(action.docId);
      if (!docId) return without(state, "docId");
      return state.docId === docId ? state : { ...state, docId };
    }
    case "calendar": {
      const turnId = id(action.turnId);
      if (!turnId || state.calendarTurnId === turnId) return state;
      return { ...state, calendarTurnId: turnId };
    }
    case "pending": {
      if (!action.pending) return without(state, "pending");
      const turnId = id(action.pending.turnId);
      const kind = action.pending.kind;
      if (!turnId || (kind !== "send" && kind !== "export" && kind !== "calendar")) return state;
      return { ...state, pending: { kind, turnId } };
    }
    default:
      return state;
  }
}

// ---------- store ----------

export interface ContextStore {
  get(chatId: string | null | undefined): ConversationContext;
  dispatch(chatId: string | null | undefined, action: ContextAction): void;
  /** Forgets one chat (archive / delete). */
  clear(chatId: string): void;
  subscribe(listener: () => void): () => void;
  getVersion(): number;
}

const EMPTY: ConversationContext = Object.freeze({}) as ConversationContext;

export function createContextStore(): ContextStore {
  const byChat = new Map<string, ConversationContext>();
  const listeners = new Set<() => void>();
  let version = 0;
  const emit = () => {
    version += 1;
    for (const l of listeners) l();
  };
  return {
    get: (chatId) => (chatId ? byChat.get(chatId) ?? EMPTY : EMPTY),
    dispatch: (chatId, action) => {
      if (!chatId) return;
      const prev = byChat.get(chatId) ?? EMPTY;
      const next = reduceContext(prev, action);
      if (next === prev) return;
      byChat.set(chatId, next);
      emit();
    },
    clear: (chatId) => {
      if (byChat.delete(chatId)) emit();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getVersion: () => version,
  };
}

/** The app's session store (memory only). */
export const conversationContext: ContextStore = createContextStore();

// ---------- component events ----------

/** Window event components dispatch with their resolved props. */
export const CONTEXT_EVENT = "smart-inbox:context";

export interface GithubContextDetail {
  kind: "github";
  chatId: string;
  turnId: string;
  filters: GithubFilters;
  /** The only PR the component shows, when it shows exactly one. */
  onlyPr?: PrRef;
}

/** Validates an untrusted `smart-inbox:context` event detail. */
export function parseGithubContextDetail(detail: unknown): GithubContextDetail | null {
  if (!detail || typeof detail !== "object") return null;
  const d = detail as Record<string, unknown>;
  if (d.kind !== "github") return null;
  const chatId = id(d.chatId);
  const turnId = id(d.turnId);
  if (!chatId || !turnId) return null;
  const onlyPr = cleanPr(d.onlyPr);
  return { kind: "github", chatId, turnId, filters: cleanFilters(d.filters), ...(onlyPr ? { onlyPr } : {}) };
}

// ---------- outbound context line ----------

function filterText(g: GithubContext): string {
  const parts: string[] = [];
  if (g.owner) parts.push(`owner: ${g.owner}`);
  if (g.repo) parts.push(`repo: ${g.repo}`);
  if (g.login) parts.push(`login: ${g.login}`);
  if (g.year !== undefined) parts.push(`year: ${g.year}`);
  if (g.state) parts.push(`state: ${g.state}`);
  return `{${parts.join(", ")}}`;
}

/**
 * One compact line for the outbound prompt (never saved in turns):
 * GitHub filters, selected PR, document fileId, Gmail subject + id, whether
 * a draft is active, and the selected results turn. "" when there is nothing.
 */
export function contextLine(ctx: ConversationContext, opts: { hasActiveDraft: boolean }): string {
  const parts: string[] = [];
  const g = ctx.github;
  if (g && Object.keys(filtersOf(g)).length > 0) parts.push(`GitHub filters ${filterText(g)}`);
  if (g?.pr) parts.push(`selected PR ${g.pr.owner}/${g.pr.repo}#${g.pr.number}`);
  if (ctx.docId) parts.push(`active document fileId ${ctx.docId}`);
  if (ctx.gmail?.messageId || ctx.gmail?.threadId) {
    const subject = ctx.gmail.subject ? `subject ${JSON.stringify(ctx.gmail.subject)} ` : "";
    parts.push(`selected Gmail message ${subject}(id ${ctx.gmail.messageId ?? ctx.gmail.threadId})`);
  }
  if (ctx.results) parts.push(`selected results: turn ${ctx.results.turnId} (${ctx.results.kind})`);
  if (ctx.calendarTurnId) parts.push(`calendar plan: turn ${ctx.calendarTurnId}`);
  if (parts.length === 0 && !opts.hasActiveDraft) return "";
  parts.push(`active draft: ${opts.hasActiveDraft ? "yes" : "no"}`);
  return `Conversation context: ${parts.join("; ")}.`;
}

// ---------- results kind ----------

const RESULTS_RE = /\b(?:DecisionCard|ReviewRankCard)\s*\(/;

/** True when an assistant program renders DecisionCard / ReviewRankCard. */
export function isResultsProgram(content: string): boolean {
  return typeof content === "string" && RESULTS_RE.test(content);
}

/** Results kind from the card's `domain` argument; places by default. */
export function resultsKindOf(content: string): ResultsKind {
  const m = /,\s*"(movie|product|place|trip|general)"\s*\)/.exec(content ?? "");
  if (m?.[1] === "movie") return "movies";
  if (m?.[1] === "product") return "products";
  return "places";
}

// ---------- stale-result guards ----------

/**
 * One guard per async writer. `begin(chatId)` returns `isStale(activeChatId)`:
 * true once a newer request started on this guard or the active chat is no
 * longer the one the request started in. `null` chat means the home composer.
 */
export interface StaleGuard {
  begin(chatId: string | null): (activeChatId: string | null) => boolean;
  cancel(): void;
}

export function createStaleGuard(inner: ChatGuard = createChatGuard()): StaleGuard {
  return {
    begin: (chatId) => {
      const ticket = inner.begin(chatId ?? "");
      return (activeChatId) => !inner.isCurrent(ticket, activeChatId ?? "");
    },
    cancel: () => inner.cancel(),
  };
}

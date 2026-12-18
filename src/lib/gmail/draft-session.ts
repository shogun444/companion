// Authoritative active Gmail draft per chat (Requirements 16.12, 17.1–17.5).
// Pure and client-safe: no imports, so plain `node --test` can load it. The
// host keeps one `DraftSessionState` in memory (never in browser storage),
// registers host-built drafts, adopts model-generated composer cards, and
// applies the composer's `DraftEdited` events.
//
// A model-supplied `draftId` is never trusted: the host assigns every draft
// ID and maps it to the chat turn that rendered the card.

export type DraftStatus = "editing" | "sending" | "sent" | "error";

export interface DraftFields {
  to: string[];
  cc?: string[];
  subject: string;
  body: string;
  tone?: string;
}

export interface ActiveDraft {
  draftId: string;
  chatId: string;
  /** Chat turn that renders the card. */
  turnId: string;
  /** Connected Gmail account (lowercase), or "" when not connected. */
  account: string;
  /** "host": built by the app from a Gmail message; "generated": adopted model card. */
  origin: "host" | "generated";
  to: string[];
  cc: string[];
  subject: string;
  body: string;
  tone?: string;
  messageId?: string;
  threadId?: string;
  status: DraftStatus;
  /** Every recipient is a valid email address, there is at least one, and the body is not empty. */
  verified: boolean;
  /** One key per draft version; regenerated only when the content changes. */
  idempotencyKey: string;
  /** Fields the draft was created with; `dirty` compares against these. */
  initial: DraftFields;
  dirty: boolean;
}

export interface DraftSessionState {
  /** chatId → draftId of that chat's active draft. */
  active: Readonly<Record<string, string>>;
  /** draftId → draft. */
  drafts: Readonly<Record<string, ActiveDraft>>;
  /** turnId → draftId (host-side mapping the card reads its draft ID from). */
  byTurn: Readonly<Record<string, string>>;
}

export function emptyDraftSession(): DraftSessionState {
  return { active: {}, drafts: {}, byTurn: {} };
}

// ---------- Recipients ----------

// Mirrors `isValidEmailAddress` in rfc2822.ts, so whatever the host verifies
// the send route accepts. Duplicated because that module imports node:crypto.
const LOCAL = "[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*";
const LABEL = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?";
const ADDRESS_RE = new RegExp(`^${LOCAL}@${LABEL}(?:\\.${LABEL})+$`);

export function isValidEmail(value: unknown): value is string {
  return typeof value === "string" && value.length <= 254 && ADDRESS_RE.test(value);
}

/** Words a model or user writes for "the connected account". */
const SELF_ALIASES = new Set([
  "me",
  "myself",
  "self",
  "to me",
  "my email",
  "my e-mail",
  "my address",
  "my email address",
  "my gmail",
  "my inbox",
  "my own email",
  "my account",
  "your email",
  "your email address",
]);

export interface RecipientContext {
  /** Connected account email; "" when unknown. */
  account: string;
  /** Optional account display name; treated as the account too. */
  accountName?: string;
}

function normalizeAlias(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/^[\s"'([{<]+|[\s"')\]}>.,;:!?]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** True when `raw` names the account holder ("me", "my email", their name, their address). */
export function isSelfReference(raw: string, ctx: RecipientContext): boolean {
  const alias = normalizeAlias(raw);
  if (!alias) return false;
  if (SELF_ALIASES.has(alias)) return true;
  const account = ctx.account.trim().toLowerCase();
  if (account && alias === account) return true;
  const name = normalizeAlias(ctx.accountName ?? "");
  return Boolean(name) && alias === name;
}

/** Extracts the address from `Name <a@b.com>` or `mailto:a@b.com`; otherwise the trimmed text. */
export function extractAddress(raw: string): string {
  const text = raw.trim();
  const angled = /<([^<>]+)>\s*$/.exec(text);
  const candidate = (angled ? angled[1] : text).trim().replace(/^mailto:/i, "");
  return isValidEmail(candidate) ? candidate.toLowerCase() : text;
}

/**
 * Normalizes recipient strings: self references become the account email
 * (when known), `Name <addr>` becomes `addr`, valid addresses are lowercased,
 * duplicates are dropped. Invalid entries are kept so the user can fix them.
 */
export function resolveRecipients(raw: unknown, ctx: RecipientContext): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[,;]/) : [];
  const account = ctx.account.trim().toLowerCase();
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (typeof item !== "string" || !item.trim()) continue;
    const value = account && isSelfReference(item, ctx) ? account : extractAddress(item);
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

function cleanFields(fields: DraftFields, ctx: RecipientContext): Required<Omit<DraftFields, "tone">> & { tone?: string } {
  const out: Required<Omit<DraftFields, "tone">> & { tone?: string } = {
    to: resolveRecipients(fields?.to, ctx),
    cc: resolveRecipients(fields?.cc, ctx),
    subject: typeof fields?.subject === "string" ? fields.subject : "",
    body: typeof fields?.body === "string" ? fields.body : "",
  };
  if (typeof fields?.tone === "string") out.tone = fields.tone;
  return out;
}

/** At least one recipient, every address valid, and a non-empty body. */
export function isVerifiable(fields: { to: string[]; cc?: string[]; body: string }): boolean {
  return (
    fields.to.length > 0 &&
    fields.to.every(isValidEmail) &&
    (fields.cc ?? []).every(isValidEmail) &&
    fields.body.trim() !== ""
  );
}

/** Same recipients (case-insensitive, in order), cc, subject, and body. Tone is ignored. */
export function sameContent(a: DraftFields, b: DraftFields): boolean {
  const norm = (x: string[] | undefined) =>
    (Array.isArray(x) ? x : []).map((s) => (typeof s === "string" ? s.trim().toLowerCase() : "")).filter(Boolean);
  const eq = (x: string[], y: string[]) => x.length === y.length && x.every((v, i) => v === y[i]);
  return (
    eq(norm(a?.to), norm(b?.to)) &&
    eq(norm(a?.cc), norm(b?.cc)) &&
    (a?.subject ?? "") === (b?.subject ?? "") &&
    (a?.body ?? "") === (b?.body ?? "")
  );
}

function fieldsOf(d: ActiveDraft): DraftFields {
  return { to: d.to, cc: d.cc, subject: d.subject, body: d.body, ...(d.tone !== undefined ? { tone: d.tone } : {}) };
}

// ---------- Registration and adoption ----------

export interface RegisterInput {
  draftId: string;
  chatId: string;
  turnId: string;
  account: string;
  origin: ActiveDraft["origin"];
  fields: DraftFields;
  messageId?: string;
  threadId?: string;
  /** "sent" for drafts restored from history that Gmail already sent. */
  status?: DraftStatus;
  accountName?: string;
}

/**
 * Registers a draft and makes it the chat's active draft (a new draft
 * replaces the previous one as active). Not dirty, fresh idempotency key.
 */
export function registerDraft(state: DraftSessionState, input: RegisterInput, newKey: () => string): DraftSessionState {
  const account = (input.account ?? "").trim().toLowerCase();
  const f = cleanFields(input.fields, { account, accountName: input.accountName });
  const draft: ActiveDraft = {
    draftId: input.draftId,
    chatId: input.chatId,
    turnId: input.turnId,
    account,
    origin: input.origin,
    to: f.to,
    cc: f.cc,
    subject: f.subject,
    body: f.body,
    ...(f.tone !== undefined ? { tone: f.tone } : {}),
    ...(input.messageId ? { messageId: input.messageId } : {}),
    ...(input.threadId ? { threadId: input.threadId } : {}),
    status: input.status ?? "editing",
    verified: isVerifiable(f),
    idempotencyKey: newKey(),
    initial: { to: f.to, cc: f.cc, subject: f.subject, body: f.body },
    dirty: false,
  };
  return {
    active: { ...state.active, [input.chatId]: input.draftId },
    drafts: { ...state.drafts, [input.draftId]: draft },
    byTurn: { ...state.byTurn, [input.turnId]: input.draftId },
  };
}

/** Props of a model-rendered EmailComposerCard. Any `draftId` in them is ignored. */
export interface GeneratedDraftProps {
  recipients?: unknown;
  cc?: unknown;
  subject?: unknown;
  draft?: unknown;
  defaultTone?: unknown;
  draftId?: unknown;
}

export interface AdoptContext {
  account: string;
  accountName?: string;
  chatId: string;
  turnId: string;
  /** The turn was already sent (restored from history). */
  sent?: boolean;
}

/**
 * Adopts a model-generated composer card as the chat's active draft with a
 * host-assigned ID. `verified` is true only when every recipient is a valid
 * email and the body is not empty; "me"/"myself"/the account name become the
 * connected account's address. Idempotent per turn: a remounted card gets
 * the same draft back.
 */
export function adoptGeneratedDraft(
  state: DraftSessionState,
  props: GeneratedDraftProps,
  ctx: AdoptContext,
  newKey: () => string,
  newId: () => string,
): { state: DraftSessionState; draft: ActiveDraft } {
  const existingId = state.byTurn[ctx.turnId];
  const existing = existingId ? state.drafts[existingId] : undefined;
  if (existing) return { state, draft: existing };
  const fields: DraftFields = {
    to: Array.isArray(props?.recipients) ? props.recipients.filter((r): r is string => typeof r === "string") : [],
    cc: Array.isArray(props?.cc) ? props.cc.filter((r): r is string => typeof r === "string") : [],
    subject: typeof props?.subject === "string" ? props.subject : "",
    body: typeof props?.draft === "string" ? props.draft : "",
    ...(typeof props?.defaultTone === "string" ? { tone: props.defaultTone } : {}),
  };
  const draftId = newId();
  const next = registerDraft(
    state,
    {
      draftId,
      chatId: ctx.chatId,
      turnId: ctx.turnId,
      account: ctx.account,
      accountName: ctx.accountName,
      origin: "generated",
      fields,
      ...(ctx.sent ? { status: "sent" as const } : {}),
    },
    newKey,
  );
  return { state: next, draft: next.drafts[draftId] };
}

/**
 * Applies the card's latest fields to a registered draft. Unknown drafts and
 * sent drafts are ignored. The key changes only when the content changes; a
 * content change clears a previous send error.
 */
export function applyDraftEdit(
  state: DraftSessionState,
  draftId: string,
  fields: DraftFields,
  newKey: () => string,
): DraftSessionState {
  const prev = state.drafts[draftId];
  if (!prev || prev.status === "sent" || prev.status === "sending") return state;
  const f = cleanFields({ ...fields, cc: fields.cc ?? prev.cc }, { account: prev.account });
  const changed = !sameContent(fieldsOf(prev), f);
  if (!changed && prev.tone === f.tone) return state;
  const next: ActiveDraft = {
    ...prev,
    to: f.to,
    cc: f.cc,
    subject: f.subject,
    body: f.body,
    ...(f.tone !== undefined ? { tone: f.tone } : {}),
    verified: isVerifiable(f),
    dirty: !sameContent(prev.initial, f),
    idempotencyKey: changed ? newKey() : prev.idempotencyKey,
    status: changed && prev.status === "error" ? "editing" : prev.status,
  };
  return { ...state, drafts: { ...state.drafts, [draftId]: next } };
}

/**
 * Sets the connected account on a draft registered before the Gmail status
 * loaded, and re-resolves "me"-style recipients against it. An unedited draft
 * takes the resolved fields as its initial fields.
 */
export function setDraftAccount(
  state: DraftSessionState,
  draftId: string,
  account: string,
  newKey: () => string,
): DraftSessionState {
  const prev = state.drafts[draftId];
  const acct = (account ?? "").trim().toLowerCase();
  if (!prev || !acct || prev.account === acct || prev.status === "sent") return state;
  const withAccount: DraftSessionState = { ...state, drafts: { ...state.drafts, [draftId]: { ...prev, account: acct } } };
  const next = applyDraftEdit(withAccount, draftId, fieldsOf(prev), newKey);
  if (prev.dirty) return next;
  const d = next.drafts[draftId];
  return {
    ...next,
    drafts: { ...next.drafts, [draftId]: { ...d, initial: { to: d.to, cc: d.cc, subject: d.subject, body: d.body }, dirty: false } },
  };
}

/** "Send it to me": replaces the recipients with the connected account. */
export function sendToSelf(state: DraftSessionState, draftId: string, newKey: () => string): DraftSessionState {
  const d = state.drafts[draftId];
  if (!d || !d.account) return state;
  return applyDraftEdit(state, draftId, { ...fieldsOf(d), to: [d.account], cc: [] }, newKey);
}

export function setActiveDraft(state: DraftSessionState, chatId: string, draftId: string): DraftSessionState {
  if (state.active[chatId] === draftId) return state;
  return { ...state, active: { ...state.active, [chatId]: draftId } };
}

export function activeDraftId(state: DraftSessionState, chatId: string): string | null {
  const id = state.active[chatId];
  return id && state.drafts[id] ? id : null;
}

export function activeDraft(state: DraftSessionState, chatId: string): ActiveDraft | null {
  const id = activeDraftId(state, chatId);
  return id ? state.drafts[id] : null;
}

export function draftForTurn(state: DraftSessionState, turnId: string): ActiveDraft | null {
  const id = state.byTurn[turnId];
  return (id && state.drafts[id]) || null;
}

/** True when starting a new draft would discard the user's unsent edits. */
export function needsReplaceConfirm(state: DraftSessionState, chatId: string): boolean {
  const d = activeDraft(state, chatId);
  return Boolean(d && d.dirty && d.status !== "sent");
}

/** Forgets a draft and clears any chat or turn that points at it. */
export function removeDraft(state: DraftSessionState, draftId: string): DraftSessionState {
  const pointed = Object.values(state.active).includes(draftId) || Object.values(state.byTurn).includes(draftId);
  if (!state.drafts[draftId] && !pointed) return state;
  const drafts = { ...state.drafts };
  delete drafts[draftId];
  const active: Record<string, string> = {};
  for (const [chat, id] of Object.entries(state.active)) if (id !== draftId) active[chat] = id;
  const byTurn: Record<string, string> = {};
  for (const [turn, id] of Object.entries(state.byTurn)) if (id !== draftId) byTurn[turn] = id;
  return { active, drafts, byTurn };
}

export function setDraftStatus(state: DraftSessionState, draftId: string, status: DraftStatus): DraftSessionState {
  const prev = state.drafts[draftId];
  if (!prev || prev.status === status || prev.status === "sent") return state;
  return { ...state, drafts: { ...state.drafts, [draftId]: { ...prev, status } } };
}

export function markDraftSent(state: DraftSessionState, draftId: string): DraftSessionState {
  return setDraftStatus(state, draftId, "sent");
}

// ---------- Send availability ----------

export type SendBlockCode =
  | "disconnected"
  | "send_permission_missing"
  | "invalid_recipient"
  | "empty_body"
  | "unverified"
  | "sending"
  | "sent"
  | "error";

export interface SendBlockAction {
  label: string;
  /** Navigate here (Connectors, or the incremental send authorization). */
  href?: string;
  /** Focus this composer field. */
  focus?: "recipient" | "body";
  /** Try the send again. */
  retry?: boolean;
}

export interface SendBlock {
  code: SendBlockCode;
  label: string;
  action?: SendBlockAction;
}

export interface SendStatusInput {
  /** Gmail connection state; null/undefined while it is still loading. */
  state?: string | null;
  canSend?: boolean;
}

export const CONNECTORS_URL = "/connectors";
export const ALLOW_SENDING_URL = "/api/gmail/auth/start?mode=send";

/**
 * Why the draft can't be sent right now, with the next action, or null when
 * it can. Order: missing draft, sent, sending, connection, permission,
 * recipients, body, verification, previous error.
 */
export function sendBlockReason(
  draft: Pick<ActiveDraft, "to" | "body" | "status" | "verified"> & { cc?: string[] } | null,
  status: SendStatusInput | null,
): SendBlock | null {
  if (!draft) {
    return { code: "unverified", label: "This draft isn't linked to your Gmail yet. Ask me to draft it again." };
  }
  if (draft.status === "sent") return { code: "sent", label: "This draft was already sent." };
  if (draft.status === "sending") return { code: "sending", label: "Sending…" };
  const state = status?.state ?? null;
  if (state !== "connected") {
    if (state === null) return { code: "disconnected", label: "Checking your Gmail connection…" };
    if (state === "expired") {
      return {
        code: "disconnected",
        label: "Your Gmail connection expired.",
        action: { label: "Reconnect Gmail", href: CONNECTORS_URL },
      };
    }
    return { code: "disconnected", label: "Gmail isn't connected.", action: { label: "Connect Gmail", href: CONNECTORS_URL } };
  }
  if (status?.canSend !== true) {
    return {
      code: "send_permission_missing",
      label: "Sending isn't allowed for this Gmail account yet.",
      action: { label: "Allow sending", href: ALLOW_SENDING_URL },
    };
  }
  const to = Array.isArray(draft.to) ? draft.to : [];
  const bad = [...to, ...(draft.cc ?? [])].find((a) => !isValidEmail(a));
  if (to.length === 0 || bad !== undefined) {
    return {
      code: "invalid_recipient",
      label: to.length === 0 ? "Add a recipient email address." : `\u201c${bad}\u201d isn't a valid email address.`,
      action: { label: "Fix recipient", focus: "recipient" },
    };
  }
  if (typeof draft.body !== "string" || draft.body.trim() === "") {
    return { code: "empty_body", label: "Write a message before sending.", action: { label: "Edit message", focus: "body" } };
  }
  if (!draft.verified) {
    return { code: "unverified", label: "This draft isn't linked to your Gmail yet. Ask me to draft it again." };
  }
  if (draft.status === "error") {
    return { code: "error", label: "The last send failed.", action: { label: "Try again", retry: true } };
  }
  return null;
}

// ---------- Stale-result guards ----------

/** Stale-result guard: only the latest token's async result may be applied. */
export interface RequestGuard {
  next(): number;
  isLatest(token: number): boolean;
  /** Invalidates every outstanding token. */
  cancel(): void;
}

export function createRequestGuard(): RequestGuard {
  let latest = 0;
  return {
    next: () => ++latest,
    isLatest: (token) => token === latest,
    cancel: () => {
      latest += 1;
    },
  };
}

export interface ChatTicket {
  chatId: string;
  token: number;
}

/**
 * Guard keyed by `{ chatId, token }`: a result is current only while it is
 * the latest request and the user is still in the chat it started in.
 */
export interface ChatGuard {
  begin(chatId: string): ChatTicket;
  isCurrent(ticket: ChatTicket, activeChatId: string | null): boolean;
  cancel(): void;
}

export function createChatGuard(): ChatGuard {
  const inner = createRequestGuard();
  return {
    begin: (chatId) => ({ chatId, token: inner.next() }),
    isCurrent: (ticket, activeChatId) => inner.isLatest(ticket.token) && ticket.chatId === activeChatId,
    cancel: () => inner.cancel(),
  };
}

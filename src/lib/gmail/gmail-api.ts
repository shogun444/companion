// Gmail API helpers for the Gmail integration. No `server-only` and relative
// imports only, so plain `node --test` can load it. `fetch` is injectable for
// tests. Inputs from Google are untrusted; mappers never throw.
//
// Security: results and logs carry only an HTTP status or a fixed code. Token
// values and Google response bodies are never logged or returned.

import type {
  Address,
  MessageDetail,
  MessageSummary,
  ThreadDetail,
  ThreadMessage,
  ThreadSummary,
} from "./types.ts";
import { isValidPageToken, isValidThreadId } from "./oauth-checks.ts";
import { decodeEncodedWords, parseAddress, parseAddressList } from "./addresses.ts";
import { decodeEntities, extractBody, extractHtml } from "./mime.ts";
import { isValidEmailAddress } from "./rfc2822.ts";
import { cleanInvisible, cleanSnippet } from "./text-clean.ts";

export { isValidPageToken, isValidThreadId };

/** Gmail message IDs share the thread ID format. */
export const isValidMessageId = isValidThreadId;

/** Gmail history IDs: 1–20 ASCII digits. */
export function isValidHistoryId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9]{1,20}$/.test(value);
}

export const GMAIL_API_BASE = "https://gmail.googleapis.com/gmail/v1/users/me";
const TIMEOUT_MS = 10_000;
const METADATA_HEADERS = ["From", "To", "Cc", "Subject", "Date"] as const;

export type FetchLike = typeof fetch;

export type GmailErrorCode =
  | "invalid_thread_id"
  | "invalid_page_token"
  | "invalid_message_id"
  | "invalid_ids"
  | "invalid_history_id"
  | "invalid_query"
  | "unauthorized"
  | "not_found"
  | "gmail_unavailable";

export type GmailResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: 400 | 401 | 404 | 502; code: GmailErrorCode };

type Failure = Extract<GmailResult<never>, { ok: false }>;

const INVALID_THREAD_ID: Failure = { ok: false, status: 400, code: "invalid_thread_id" };
const INVALID_PAGE_TOKEN: Failure = { ok: false, status: 400, code: "invalid_page_token" };
const INVALID_MESSAGE_ID: Failure = { ok: false, status: 400, code: "invalid_message_id" };
const INVALID_IDS: Failure = { ok: false, status: 400, code: "invalid_ids" };
const INVALID_HISTORY_ID: Failure = { ok: false, status: 400, code: "invalid_history_id" };
const INVALID_QUERY: Failure = { ok: false, status: 400, code: "invalid_query" };
const UNAUTHORIZED: Failure = { ok: false, status: 401, code: "unauthorized" };

export const MAX_SEARCH_QUERY_LENGTH = 200;

/** A trimmed Gmail search query: 1–200 chars, no control characters. */
export function isValidSearchQuery(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= MAX_SEARCH_QUERY_LENGTH &&
    value === value.trim() &&
    !/[\u0000-\u001f\u007f-\u009f]/.test(value)
  );
}
const NOT_FOUND: Failure = { ok: false, status: 404, code: "not_found" };
const UNAVAILABLE: Failure = { ok: false, status: 502, code: "gmail_unavailable" };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function gmailGet(
  url: string,
  accessToken: string,
  fetchImpl: FetchLike,
): Promise<GmailResult<Record<string, unknown>>> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    console.warn("[gmail] api error:", "network_error");
    return UNAVAILABLE;
  }

  if (!res.ok) {
    console.warn("[gmail] api error:", res.status);
    // Drain without reading the body into anything we keep.
    res.body?.cancel().catch(() => {});
    if (res.status === 401) return UNAUTHORIZED;
    if (res.status === 404) return NOT_FOUND;
    return UNAVAILABLE;
  }

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    console.warn("[gmail] api error:", "bad_json");
    return UNAVAILABLE;
  }
  if (!isObject(body)) {
    console.warn("[gmail] api error:", "bad_json");
    return UNAVAILABLE;
  }
  return { ok: true, data: body };
}

function clampMaxResults(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 10;
  return Math.min(20, Math.max(1, Math.trunc(value)));
}

export async function listThreads(
  accessToken: string,
  opts: { pageToken?: string; fetchImpl?: FetchLike; maxResults?: number } = {},
): Promise<GmailResult<{ threads: ThreadSummary[]; nextPageToken?: string }>> {
  if (opts.pageToken !== undefined && !isValidPageToken(opts.pageToken)) {
    return INVALID_PAGE_TOKEN;
  }
  const fetchImpl = opts.fetchImpl ?? fetch;

  const listUrl = new URL(`${GMAIL_API_BASE}/threads`);
  listUrl.searchParams.set("labelIds", "INBOX");
  listUrl.searchParams.set("maxResults", String(clampMaxResults(opts.maxResults)));
  if (opts.pageToken !== undefined) listUrl.searchParams.set("pageToken", opts.pageToken);

  const list = await gmailGet(listUrl.toString(), accessToken, fetchImpl);
  if (!list.ok) return list;

  const ids: string[] = [];
  if (Array.isArray(list.data.threads)) {
    for (const entry of list.data.threads) {
      if (isObject(entry) && isValidThreadId(entry.id)) ids.push(entry.id);
    }
  }

  const summaries = await Promise.all(
    ids.map(async (id) => {
      const url = new URL(`${GMAIL_API_BASE}/threads/${id}`);
      url.searchParams.set("format", "metadata");
      for (const h of METADATA_HEADERS) url.searchParams.append("metadataHeaders", h);
      const res = await gmailGet(url.toString(), accessToken, fetchImpl);
      return res.ok ? toThreadSummary(res.data) : null;
    }),
  );

  const data: { threads: ThreadSummary[]; nextPageToken?: string } = {
    threads: summaries.filter((s): s is ThreadSummary => s !== null),
  };
  if (isValidPageToken(list.data.nextPageToken)) {
    data.nextPageToken = list.data.nextPageToken;
  }
  return { ok: true, data };
}

export async function getThread(
  accessToken: string,
  id: string,
  opts: { fetchImpl?: FetchLike } = {},
): Promise<GmailResult<ThreadDetail>> {
  if (!isValidThreadId(id)) return INVALID_THREAD_ID;
  const url = new URL(`${GMAIL_API_BASE}/threads/${id}`);
  url.searchParams.set("format", "full");
  const res = await gmailGet(url.toString(), accessToken, opts.fetchImpl ?? fetch);
  if (!res.ok) return res;
  const detail = toThreadDetail(res.data);
  if (!detail) {
    console.warn("[gmail] api error:", "bad_thread");
    return UNAVAILABLE;
  }
  return { ok: true, data: detail };
}

// ---------------------------------------------------------------------------
// Pure mappers

interface RawMessage {
  id: string;
  internalDate: number;
  headers: Map<string, string>;
  snippet: string;
  payload: unknown;
}

function readHeaders(payload: unknown): Map<string, string> {
  const map = new Map<string, string>();
  if (!isObject(payload) || !Array.isArray(payload.headers)) return map;
  for (const h of payload.headers) {
    if (!isObject(h) || typeof h.name !== "string" || typeof h.value !== "string") continue;
    const key = h.name.trim().toLowerCase();
    if (!map.has(key)) map.set(key, h.value);
  }
  return map;
}

function readInternalDate(value: unknown): number {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : 0;
}

function readMessages(thread: unknown): RawMessage[] {
  if (!isObject(thread) || !Array.isArray(thread.messages)) return [];
  const out: RawMessage[] = [];
  for (const m of thread.messages) {
    try {
      if (!isObject(m) || typeof m.id !== "string" || m.id === "") continue;
      out.push({
        id: m.id,
        internalDate: readInternalDate(m.internalDate),
        headers: readHeaders(m.payload),
        snippet: typeof m.snippet === "string" ? m.snippet : "",
        payload: m.payload,
      });
    } catch {
      // Skip unusable messages.
    }
  }
  return out;
}

function toIso(internalDate: number, dateHeader: string | undefined): string {
  if (internalDate > 0) {
    const d = new Date(internalDate);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  if (dateHeader) {
    const d = new Date(dateHeader);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  return "";
}

function subjectOf(m: RawMessage | undefined): string {
  const raw = m?.headers.get("subject");
  return raw ? cleanInvisible(decodeEncodedWords(raw)) : "";
}

function sortAscending(messages: RawMessage[]): RawMessage[] {
  // Stable sort keeps Gmail's order for equal timestamps.
  return [...messages].sort((a, b) => a.internalDate - b.internalDate);
}

export function toThreadSummary(thread: unknown): ThreadSummary | null {
  try {
    if (!isObject(thread) || !isValidThreadId(thread.id)) return null;
    const messages = sortAscending(readMessages(thread));
    if (messages.length === 0) return null;
    const first = messages[0];
    const latest = messages[messages.length - 1];

    const rawSnippet =
      typeof thread.snippet === "string" && thread.snippet !== ""
        ? thread.snippet
        : latest.snippet;

    return {
      id: thread.id,
      from: parseAddress(latest.headers.get("from")),
      to: parseAddressList(latest.headers.get("to")),
      subject: subjectOf(latest) || subjectOf(first) || "(no subject)",
      date: toIso(latest.internalDate, latest.headers.get("date")),
      snippet: cleanSnippet(decodeEntities(rawSnippet)),
      messageCount: messages.length,
    };
  } catch {
    return null;
  }
}

/** First `Reply-To` address when it is a valid bare email; never a display name. */
export function readReplyTo(value: string | undefined): string | undefined {
  const email = parseAddress(value).email;
  return email && isValidEmailAddress(email) ? email : undefined;
}

function toMessage(m: RawMessage): ThreadMessage {
  const from: Address = parseAddress(m.headers.get("from"));
  const message: ThreadMessage = {
    id: m.id,
    from,
    to: parseAddressList(m.headers.get("to")),
    cc: parseAddressList(m.headers.get("cc")),
    subject: subjectOf(m),
    date: toIso(m.internalDate, m.headers.get("date")),
    internalDate: m.internalDate,
    body: extractBody(m.payload),
  };
  const replyTo = readReplyTo(m.headers.get("reply-to"));
  if (replyTo) message.replyTo = replyTo;
  return message;
}

export function toThreadDetail(thread: unknown): ThreadDetail | null {
  try {
    if (!isObject(thread) || !isValidThreadId(thread.id)) return null;
    const raw = sortAscending(readMessages(thread));
    const messages: ThreadMessage[] = [];
    for (const m of raw) {
      try {
        messages.push(toMessage(m));
      } catch {
        // Skip unusable messages.
      }
    }
    if (messages.length === 0) return null;
    const subject = messages.find((m) => m.subject !== "")?.subject ?? "(no subject)";
    return { id: thread.id, subject, messages };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Message-level API (P0)

const MESSAGE_METADATA_HEADERS = [
  "From",
  "To",
  "Cc",
  "Subject",
  "Date",
  "List-Unsubscribe",
  "Reply-To",
  "Message-ID",
  "References",
] as const;

/** One `<local@domain>` msg-id: printable ASCII, no spaces or angle brackets inside. */
const MSG_ID_RE = /^<[\x21-\x3b\x3d\x3f-\x7e]{1,250}>$/;
const MAX_REFERENCES = 20;

/** Returns the header's single msg-id, or undefined when absent or malformed. */
export function readMsgId(value: string | undefined): string | undefined {
  const v = value?.trim();
  return v && MSG_ID_RE.test(v) ? v : undefined;
}

/** Keeps the well-formed msg-ids of a References header (last 20), space-joined. */
export function readReferences(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const ids = (value.match(/<[^<>\s]*>/g) ?? []).filter((id) => MSG_ID_RE.test(id));
  return ids.length > 0 ? ids.slice(-MAX_REFERENCES).join(" ") : undefined;
}
const MAX_MESSAGE_BATCH = 20;
const MAX_HISTORY_PAGES = 5;
const MAX_HISTORY_IDS = 200;
const MAX_LIST_UNSUBSCRIBE_CHARS = 2000;

const SYSTEM_LABELS = new Set([
  "INBOX",
  "UNREAD",
  "IMPORTANT",
  "STARRED",
  "SENT",
  "SPAM",
  "TRASH",
  "DRAFT",
]);

export type MessageFilter = "inbox" | "unread";

function clampLimit(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(MAX_MESSAGE_BATCH, Math.max(1, Math.trunc(value)));
}

function readHistoryId(value: unknown): string | null {
  const s = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value;
  return isValidHistoryId(s) ? s : null;
}

function readLabels(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const label of value) {
    if (typeof label !== "string") continue;
    if ((SYSTEM_LABELS.has(label) || /^CATEGORY_[A-Z_]{1,32}$/.test(label)) && !out.includes(label)) {
      out.push(label);
    }
  }
  return out;
}

function messageMetadataUrl(id: string): string {
  const url = new URL(`${GMAIL_API_BASE}/messages/${id}`);
  url.searchParams.set("format", "metadata");
  for (const h of MESSAGE_METADATA_HEADERS) url.searchParams.append("metadataHeaders", h);
  return url.toString();
}

/**
 * Fetches metadata for each ID in parallel, keeping input order and skipping
 * failed or unusable messages. A Gmail 401 on any request fails the batch so
 * the caller can mark the session expired.
 */
async function fetchMetadataBatch(
  ids: string[],
  accessToken: string,
  fetchImpl: FetchLike,
): Promise<GmailResult<MessageSummary[]>> {
  const results = await Promise.all(
    ids.map((id) => gmailGet(messageMetadataUrl(id), accessToken, fetchImpl)),
  );
  const messages: MessageSummary[] = [];
  for (const res of results) {
    if (!res.ok) {
      if (res.status === 401) return UNAUTHORIZED;
      continue;
    }
    const summary = toMessageSummary(res.data);
    if (summary) messages.push(summary);
  }
  return { ok: true, data: messages };
}

export async function getProfile(
  accessToken: string,
  opts: { fetchImpl?: FetchLike } = {},
): Promise<GmailResult<{ emailAddress: string; historyId: string }>> {
  const res = await gmailGet(`${GMAIL_API_BASE}/profile`, accessToken, opts.fetchImpl ?? fetch);
  if (!res.ok) return res;
  const email = res.data.emailAddress;
  const historyId = readHistoryId(res.data.historyId);
  if (typeof email !== "string" || email.trim() === "" || email.length > 320 || !historyId) {
    console.warn("[gmail] api error:", "bad_profile");
    return UNAVAILABLE;
  }
  return { ok: true, data: { emailAddress: email.trim(), historyId } };
}

export async function listMessages(
  accessToken: string,
  opts: {
    limit?: number;
    pageToken?: string;
    filter?: MessageFilter;
    /** Gmail search query. When set, all mail except spam/trash is searched (no INBOX label). */
    q?: string;
    fetchImpl?: FetchLike;
  } = {},
): Promise<GmailResult<{ messages: MessageSummary[]; nextPageToken?: string }>> {
  if (opts.pageToken !== undefined && !isValidPageToken(opts.pageToken)) {
    return INVALID_PAGE_TOKEN;
  }
  const fetchImpl = opts.fetchImpl ?? fetch;

  const listUrl = new URL(`${GMAIL_API_BASE}/messages`);
  if (opts.q !== undefined) {
    if (!isValidSearchQuery(opts.q)) return INVALID_QUERY;
    // messages.list excludes SPAM and TRASH unless includeSpamTrash=true.
    const q = opts.filter === "unread" ? `is:unread ${opts.q}` : opts.q;
    listUrl.searchParams.set("q", q);
  } else {
    listUrl.searchParams.append("labelIds", "INBOX");
    if (opts.filter === "unread") listUrl.searchParams.append("labelIds", "UNREAD");
  }
  listUrl.searchParams.set("maxResults", String(clampLimit(opts.limit, 5)));
  if (opts.pageToken !== undefined) listUrl.searchParams.set("pageToken", opts.pageToken);

  const list = await gmailGet(listUrl.toString(), accessToken, fetchImpl);
  if (!list.ok) return list;

  const ids: string[] = [];
  if (Array.isArray(list.data.messages)) {
    for (const entry of list.data.messages) {
      if (isObject(entry) && isValidMessageId(entry.id) && !ids.includes(entry.id)) {
        ids.push(entry.id);
      }
    }
  }

  const batch = await fetchMetadataBatch(ids.slice(0, MAX_MESSAGE_BATCH), accessToken, fetchImpl);
  if (!batch.ok) return batch;

  const data: { messages: MessageSummary[]; nextPageToken?: string } = { messages: batch.data };
  if (isValidPageToken(list.data.nextPageToken)) data.nextPageToken = list.data.nextPageToken;
  return { ok: true, data };
}

export async function getMessagesMeta(
  accessToken: string,
  ids: string[],
  opts: { fetchImpl?: FetchLike } = {},
): Promise<GmailResult<{ messages: MessageSummary[] }>> {
  if (!Array.isArray(ids) || ids.length > MAX_MESSAGE_BATCH || !ids.every((id) => isValidMessageId(id))) {
    return INVALID_IDS;
  }
  const unique = [...new Set(ids)];
  const batch = await fetchMetadataBatch(unique, accessToken, opts.fetchImpl ?? fetch);
  if (!batch.ok) return batch;
  return { ok: true, data: { messages: batch.data } };
}

export type HistoryResult = { messageIds: string[]; historyId: string } | { expired: true };

export async function listHistory(
  accessToken: string,
  startHistoryId: string,
  opts: { fetchImpl?: FetchLike } = {},
): Promise<GmailResult<HistoryResult>> {
  if (!isValidHistoryId(startHistoryId)) return INVALID_HISTORY_ID;
  const fetchImpl = opts.fetchImpl ?? fetch;

  const messageIds: string[] = [];
  const seen = new Set<string>();
  let historyId = startHistoryId;
  let pageToken: string | undefined;

  for (let page = 0; page < MAX_HISTORY_PAGES; page += 1) {
    const url = new URL(`${GMAIL_API_BASE}/history`);
    url.searchParams.set("startHistoryId", startHistoryId);
    url.searchParams.set("historyTypes", "messageAdded");
    url.searchParams.set("labelId", "INBOX");
    if (pageToken !== undefined) url.searchParams.set("pageToken", pageToken);

    const res = await gmailGet(url.toString(), accessToken, fetchImpl);
    if (!res.ok) {
      if (res.status === 404) return { ok: true, data: { expired: true } };
      return res;
    }

    historyId = readHistoryId(res.data.historyId) ?? historyId;

    if (Array.isArray(res.data.history)) {
      for (const record of res.data.history) {
        if (!isObject(record) || !Array.isArray(record.messagesAdded)) continue;
        for (const added of record.messagesAdded) {
          if (messageIds.length >= MAX_HISTORY_IDS) break;
          if (!isObject(added) || !isObject(added.message)) continue;
          const { id, labelIds } = added.message;
          if (!isValidMessageId(id) || seen.has(id)) continue;
          if (Array.isArray(labelIds) && !labelIds.includes("INBOX")) continue;
          seen.add(id);
          messageIds.push(id);
        }
      }
    }

    if (messageIds.length >= MAX_HISTORY_IDS) break;
    if (!isValidPageToken(res.data.nextPageToken)) break;
    pageToken = res.data.nextPageToken;
  }

  return { ok: true, data: { messageIds, historyId } };
}

export async function getMessage(
  accessToken: string,
  id: string,
  opts: { fetchImpl?: FetchLike } = {},
): Promise<GmailResult<MessageDetail & { html?: string }>> {
  if (!isValidMessageId(id)) return INVALID_MESSAGE_ID;
  const url = new URL(`${GMAIL_API_BASE}/messages/${id}`);
  url.searchParams.set("format", "full");
  const res = await gmailGet(url.toString(), accessToken, opts.fetchImpl ?? fetch);
  if (!res.ok) return res;
  const detail = toMessageDetail(res.data);
  if (!detail) {
    console.warn("[gmail] api error:", "bad_message");
    return UNAVAILABLE;
  }
  const html = extractHtml(res.data.payload);
  return { ok: true, data: html ? { ...detail, html } : detail };
}

export function toMessageSummary(msg: unknown): MessageSummary | null {
  try {
    if (!isObject(msg) || !isValidMessageId(msg.id)) return null;
    const threadId = isValidThreadId(msg.threadId) ? msg.threadId : msg.id;
    const internalDate = readInternalDate(msg.internalDate);
    const headers = readHeaders(msg.payload);
    const raw: RawMessage = {
      id: msg.id,
      internalDate,
      headers,
      snippet: typeof msg.snippet === "string" ? msg.snippet : "",
      payload: msg.payload,
    };
    const summary: MessageSummary = {
      id: msg.id,
      threadId,
      from: parseAddress(headers.get("from")),
      to: parseAddressList(headers.get("to")),
      cc: parseAddressList(headers.get("cc")),
      subject: subjectOf(raw) || "(no subject)",
      date: toIso(internalDate, headers.get("date")),
      internalDate,
      snippet: cleanSnippet(decodeEntities(raw.snippet)),
      labelIds: readLabels(msg.labelIds),
    };
    const unsub = headers.get("list-unsubscribe")?.trim();
    if (unsub) summary.listUnsubscribe = unsub.slice(0, MAX_LIST_UNSUBSCRIBE_CHARS);
    const rfcMessageId = readMsgId(headers.get("message-id"));
    if (rfcMessageId) summary.rfcMessageId = rfcMessageId;
    const references = readReferences(headers.get("references"));
    if (references) summary.references = references;
    const replyTo = readReplyTo(headers.get("reply-to"));
    if (replyTo) summary.replyTo = replyTo;
    return summary;
  } catch {
    return null;
  }
}

export function toMessageDetail(msg: unknown): MessageDetail | null {
  try {
    const summary = toMessageSummary(msg);
    if (!summary || !isObject(msg)) return null;
    return { ...summary, body: extractBody(msg.payload) };
  } catch {
    return null;
  }
}

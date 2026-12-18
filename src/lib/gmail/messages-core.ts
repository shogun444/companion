// Core logic for GET /api/gmail/messages, GET /api/gmail/messages/[messageId],
// and GET /api/gmail/sync. No `server-only` and relative `.ts` imports only,
// so plain `node --test` can load it. Config, token refresh, and fetch are
// injected, exactly like threads-core.ts, whose pre-flight and error mapping
// this module reuses.
//
// Order of checks: config → Sec-Fetch-Site → input validation (before any
// refresh or Gmail call) → access token → Gmail call.
//
// Security: error bodies carry only fixed codes and messages. Raw HTML from
// `getMessage` is never returned to the browser.

import {
  getMessage,
  getMessagesMeta,
  getProfile,
  isValidHistoryId,
  isValidMessageId,
  isValidPageToken,
  isValidSearchQuery,
  listHistory,
  listMessages,
  type MessageFilter,
} from "./gmail-api.ts";
import { buildMessageView, type MessageView } from "./message-view.ts";
import type { CookieJar } from "./session-core.ts";
import {
  authorize,
  errorResponse,
  gmailFailure,
  json,
  parseLimit,
  type ThreadsDeps,
} from "./threads-core.ts";
import type { MessageDetail, MessageSummary } from "./types.ts";

export type MessagesDeps = ThreadsDeps;

const MAX_IDS = 20;

/** Parses `ids=a,b,c`: 1–20 valid, comma-separated IDs, deduplicated in order. Null when invalid. */
export function parseIds(raw: string): string[] | null {
  const parts = raw.split(",");
  if (parts.length === 0 || parts.length > MAX_IDS) return null;
  const out: string[] = [];
  for (const id of parts) {
    if (!isValidMessageId(id)) return null;
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

// ---------- GET /api/gmail/messages ----------

export async function handleListMessages(
  req: Request,
  jar: CookieJar,
  deps: MessagesDeps,
): Promise<Response> {
  const params = new URL(req.url).searchParams;
  const rawIds = params.get("ids");

  if (rawIds !== null) {
    // IDs mode: limit, pageToken, and filter are ignored.
    const ids = parseIds(rawIds);
    const auth = await authorize(req, jar, deps, () =>
      ids === null ? errorResponse("invalid_ids", 400) : null,
    );
    if (auth instanceof Response) return auth;
    const result = await getMessagesMeta(auth.token, ids!, { fetchImpl: deps.fetchImpl });
    if (!result.ok) return gmailFailure(result, jar, auth);
    return json({ messages: result.data.messages }, 200);
  }

  const rawToken = params.get("pageToken");
  const pageToken = rawToken === null || rawToken === "" ? undefined : rawToken;
  const rawLimit = params.get("limit");
  const limit = parseLimit(rawLimit);
  const rawFilter = params.get("filter");
  const filter: MessageFilter | null =
    rawFilter === null || rawFilter === "inbox" ? "inbox" : rawFilter === "unread" ? "unread" : null;
  // Search query: trimmed, 1–200 chars, no control characters. With `q`, all
  // mail except spam/trash is searched; `filter=unread` adds `is:unread`.
  const rawQ = params.get("q");
  const q = rawQ === null ? undefined : rawQ.trim();

  const auth = await authorize(req, jar, deps, () => {
    if (q !== undefined && !isValidSearchQuery(q)) return errorResponse("invalid_query", 400);
    if (pageToken !== undefined && !isValidPageToken(pageToken)) {
      return errorResponse("invalid_page_token", 400);
    }
    if (rawLimit !== null && limit === null) return errorResponse("invalid_limit", 400);
    if (filter === null) return errorResponse("invalid_filter", 400);
    return null;
  });
  if (auth instanceof Response) return auth;

  const result = await listMessages(auth.token, {
    limit: limit ?? undefined,
    pageToken,
    filter: filter!,
    q,
    fetchImpl: deps.fetchImpl,
  });
  if (!result.ok) return gmailFailure(result, jar, auth);

  const body: { messages: MessageSummary[]; nextPageToken?: string } = {
    messages: result.data.messages,
  };
  if (result.data.nextPageToken) body.nextPageToken = result.data.nextPageToken;
  return json(body, 200);
}

// ---------- GET /api/gmail/messages/[messageId] ----------

export async function handleGetMessage(
  req: Request,
  jar: CookieJar,
  messageId: string,
  deps: MessagesDeps,
): Promise<Response> {
  const auth = await authorize(req, jar, deps, () =>
    isValidMessageId(messageId) ? null : errorResponse("invalid_message_id", 400),
  );
  if (auth instanceof Response) return auth;

  const result = await getMessage(auth.token, messageId, { fetchImpl: deps.fetchImpl });
  if (!result.ok) return gmailFailure(result, jar, auth);

  // `html` is untrusted raw markup and must never leave the server.
  const { html, ...message } = result.data;
  // The view is built from inert blocks only; `html` itself is never returned.
  const body: { message: MessageDetail; view: MessageView } = {
    message,
    view: buildMessageView(html, message),
  };
  return json(body, 200);
}

// ---------- GET /api/gmail/sync ----------

export async function handleSync(
  req: Request,
  jar: CookieJar,
  deps: MessagesDeps,
): Promise<Response> {
  const rawSince = new URL(req.url).searchParams.get("since");
  const since = rawSince === null || rawSince === "" ? undefined : rawSince;

  const auth = await authorize(req, jar, deps, () =>
    since !== undefined && !isValidHistoryId(since) ? errorResponse("invalid_history_id", 400) : null,
  );
  if (auth instanceof Response) return auth;

  const profile = await getProfile(auth.token, { fetchImpl: deps.fetchImpl });
  if (!profile.ok) return gmailFailure(profile, jar, auth);
  const account = profile.data.emailAddress.toLowerCase();
  const historyId = profile.data.historyId;

  if (since === undefined) return json({ account, historyId }, 200);

  const history = await listHistory(auth.token, since, { fetchImpl: deps.fetchImpl });
  if (!history.ok) return gmailFailure(history, jar, auth);
  if ("expired" in history.data) return json({ account, historyId, expired: true }, 200);
  return json({ account, historyId, newIds: history.data.messageIds }, 200);
}

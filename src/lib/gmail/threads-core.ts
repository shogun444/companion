// Core logic for GET /api/gmail/threads and GET /api/gmail/threads/[threadId].
// No `server-only` and relative `.ts` imports only, so plain `node --test` can
// load it. Config, token refresh, and fetch are injected.
//
// Order of checks: config → Sec-Fetch-Site → input validation (before any
// refresh or Gmail call) → access token → Gmail call.
//
// Cookies: handlers write through the CookieJar they are given. Route files
// pass a recording jar from oauth-flow.ts and call `applyCookies` on the
// returned Response, so refreshed access cookies and expired markings reach
// the browser.
//
// Security: error bodies and logs carry only fixed codes and messages. Tokens,
// Google response bodies, and email addresses never appear in them.

import { deriveKey } from "./cookie-crypto.ts";
import { isConfigError, type GmailConfig, type GmailConfigError } from "./config.ts";
import {
  getThread,
  isValidPageToken,
  isValidThreadId,
  listThreads,
  type FetchLike,
  type GmailResult,
} from "./gmail-api.ts";
import {
  ACCESS_COOKIE,
  ROOT_PATH,
  getAccessToken,
  writeSession,
  type CookieJar,
  type RefreshFn,
} from "./session-core.ts";
import type { GmailSession } from "./types.ts";
import { readAppSession } from "../session/app-session.ts";

export interface ThreadsDeps {
  cfg: GmailConfig | GmailConfigError;
  refresh: RefreshFn;
  fetchImpl?: FetchLike;
  now?: number;
}

export type ThreadsErrorCode =
  | "server_misconfigured"
  | "forbidden_origin"
  | "invalid_page_token"
  | "invalid_limit"
  | "invalid_thread_id"
  | "invalid_message_id"
  | "invalid_filter"
  | "invalid_ids"
  | "invalid_history_id"
  | "invalid_query"
  | "not_connected"
  | "not_found"
  | "gmail_unavailable";

/** Shared by the thread and message routes. */
export type GmailRouteErrorCode = ThreadsErrorCode;

const MESSAGES: Record<ThreadsErrorCode, string> = {
  server_misconfigured: "Gmail is not configured on the server.",
  forbidden_origin: "Cross-site request rejected.",
  invalid_page_token: "Invalid page token.",
  invalid_limit: "Invalid limit.",
  invalid_thread_id: "Invalid thread ID.",
  invalid_message_id: "Invalid message ID.",
  invalid_filter: "Invalid filter.",
  invalid_ids: "Invalid message IDs.",
  invalid_history_id: "Invalid history ID.",
  invalid_query: "Invalid search query.",
  not_connected: "Gmail is not connected.",
  not_found: "Thread not found.",
  gmail_unavailable: "Gmail is unavailable. Try again later.",
};

export function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export function errorResponse(
  code: ThreadsErrorCode,
  status: number,
  state?: "disconnected" | "expired",
): Response {
  const body: { error: { code: ThreadsErrorCode; message: string }; state?: string } = {
    error: { code, message: MESSAGES[code] },
  };
  if (state) body.state = state;
  return json(body, status);
}

export type Authorized = {
  token: string;
  /** App session that owns the connector cookies. */
  uid: string;
  session: GmailSession;
  key: Buffer;
  secure: boolean;
  cfg: GmailConfig;
};

/**
 * Shared pre-flight: config, Sec-Fetch-Site, input validation, then access token.
 * Returns a Response to send as-is, or the authorized context.
 */
export async function authorize(
  req: Request,
  jar: CookieJar,
  deps: ThreadsDeps,
  validate: () => Response | null,
): Promise<Response | Authorized> {
  const { cfg } = deps;
  if (isConfigError(cfg)) return errorResponse("server_misconfigured", 503);

  if (req.headers.get("sec-fetch-site")?.trim().toLowerCase() === "cross-site") {
    return errorResponse("forbidden_origin", 403);
  }

  const invalid = validate();
  if (invalid) return invalid;

  const key = deriveKey(cfg.sessionSecret);
  const secure = cfg.redirectUri.protocol === "https:";
  // Connector cookies only count for the app session that owns them.
  const uid = readAppSession(jar, key);
  let access: Awaited<ReturnType<typeof getAccessToken>>;
  try {
    access = await getAccessToken(jar, key, uid, cfg, {
      refresh: deps.refresh,
      now: deps.now,
      secure,
    });
  } catch {
    console.warn("[gmail] threads error:", "refresh_failed");
    return errorResponse("gmail_unavailable", 502);
  }
  if ("state" in access) return errorResponse("not_connected", 401, access.state);
  // getAccessToken never succeeds without a uid; this narrows the type.
  if (!uid) return errorResponse("not_connected", 401, "disconnected");
  return { token: access.token, uid, session: access.session, key, secure, cfg };
}

/** Maps a Gmail failure to a response. A Gmail 401 marks the session expired. */
const PASS_THROUGH_400 = new Set<ThreadsErrorCode>([
  "invalid_page_token",
  "invalid_message_id",
  "invalid_ids",
  "invalid_history_id",
  "invalid_query",
]);

export function gmailFailure(
  result: Extract<GmailResult<unknown>, { ok: false }>,
  jar: CookieJar,
  auth: Authorized,
): Response {
  if (result.status === 401) {
    writeSession(jar, auth.key, auth.uid, { ...auth.session, expired: true }, auth.secure);
    jar.delete({ name: ACCESS_COOKIE, path: ROOT_PATH });
    return errorResponse("not_connected", 401, "expired");
  }
  if (result.status === 404) return errorResponse("not_found", 404);
  if (result.status === 400) {
    const code = result.code as ThreadsErrorCode;
    return errorResponse(PASS_THROUGH_400.has(code) ? code : "invalid_thread_id", 400);
  }
  return errorResponse("gmail_unavailable", 502);
}

// ---------- GET /api/gmail/threads ----------

/** Parses `limit`: 1–2 ASCII digits, value 1..20. Returns null when invalid or absent. */
export function parseLimit(raw: string | null): number | null {
  if (raw === null || !/^[0-9]{1,2}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 1 && n <= 20 ? n : null;
}

export async function handleListThreads(
  req: Request,
  jar: CookieJar,
  deps: ThreadsDeps,
): Promise<Response> {
  const params = new URL(req.url).searchParams;
  const raw = params.get("pageToken");
  const pageToken = raw === null || raw === "" ? undefined : raw;
  const rawLimit = params.get("limit");
  const limit = parseLimit(rawLimit);

  const auth = await authorize(req, jar, deps, () => {
    if (pageToken !== undefined && !isValidPageToken(pageToken)) {
      return errorResponse("invalid_page_token", 400);
    }
    if (rawLimit !== null && limit === null) return errorResponse("invalid_limit", 400);
    return null;
  });
  if (auth instanceof Response) return auth;

  const result = await listThreads(auth.token, {
    pageToken,
    fetchImpl: deps.fetchImpl,
    maxResults: limit ?? undefined,
  });
  if (!result.ok) return gmailFailure(result, jar, auth);

  const body: { threads: typeof result.data.threads; nextPageToken?: string } = {
    threads: result.data.threads,
  };
  if (result.data.nextPageToken) body.nextPageToken = result.data.nextPageToken;
  return json(body, 200);
}

// ---------- GET /api/gmail/threads/[threadId] ----------

export async function handleGetThread(
  req: Request,
  jar: CookieJar,
  threadId: string,
  deps: ThreadsDeps,
): Promise<Response> {
  const auth = await authorize(req, jar, deps, () =>
    isValidThreadId(threadId) ? null : errorResponse("invalid_thread_id", 400),
  );
  if (auth instanceof Response) return auth;

  const result = await getThread(auth.token, threadId, { fetchImpl: deps.fetchImpl });
  if (!result.ok) return gmailFailure(result, jar, auth);
  return json(result.data, 200);
}

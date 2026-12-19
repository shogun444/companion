// Pure logic for GET /api/gmail/status and POST /api/gmail/disconnect.
// No `server-only` and relative imports only, so plain `node --test` can load
// it. Route handlers inject the cookie jar, config, and revoke function.
// Responses carry only PublicStatus fields or fixed error messages; tokens
// never appear in a body, header, or log line.

import { deriveKey } from "./cookie-crypto.ts";
import { isConfigError, type GmailConfig, type GmailConfigError } from "./config.ts";
import { clearAll, readSession, sameOrigin, toPublicStatus, type CookieJar } from "./session-core.ts";
import { isErrorCode, type PublicStatus } from "./types.ts";
import { readAppSession } from "../session/app-session.ts";

export const NO_STORE_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  "Cache-Control": "no-store",
});

export interface JsonResult<T> {
  status: number;
  body: T;
}

export type ForbiddenBody = { error: { code: "forbidden_origin"; message: string } };

/** Copies only the whitelisted PublicStatus keys, so nothing else can reach the browser. */
function sanitizeStatus(s: PublicStatus): PublicStatus {
  const out: PublicStatus = { state: s.state };
  if (s.email !== undefined) out.email = s.email;
  if (s.picture !== undefined) out.picture = s.picture;
  if (s.connectedAt !== undefined) out.connectedAt = s.connectedAt;
  if (s.scopes !== undefined) out.scopes = [...s.scopes];
  if (s.calendar !== undefined) out.calendar = s.calendar === true;
  if (s.canSend !== undefined) out.canSend = s.canSend === true;
  if (s.error !== undefined) out.error = s.error;
  return out;
}

export function handleStatus(
  requestUrl: URL,
  jar: CookieJar,
  cfg: GmailConfig | GmailConfigError,
): JsonResult<PublicStatus> {
  if (isConfigError(cfg)) {
    return { status: 200, body: { state: "error", error: cfg.error } };
  }
  const key = deriveKey(cfg.sessionSecret);
  // No app session, or cookies sealed for another one: not connected.
  const session = readSession(jar, key, readAppSession(jar, key));
  const raw = requestUrl.searchParams.get("error");
  const error = isErrorCode(raw) ? raw : undefined;
  return { status: 200, body: sanitizeStatus(toPublicStatus(session, error)) };
}

export async function handleDisconnect(
  req: Request,
  jar: CookieJar,
  cfg: GmailConfig | GmailConfigError,
  deps: { revoke: (token: string) => Promise<boolean> },
): Promise<JsonResult<{ state: "disconnected" } | ForbiddenBody>> {
  if (isConfigError(cfg)) {
    // No canonical origin is known, and the cookies cannot be decrypted.
    // Clearing them is harmless and leaves the browser in a clean state.
    clearAll(jar);
    return { status: 200, body: { state: "disconnected" } };
  }
  if (!sameOrigin(req, cfg.appOrigin)) {
    return {
      status: 403,
      body: { error: { code: "forbidden_origin", message: "Cross-origin request rejected." } },
    };
  }
  const key = deriveKey(cfg.sessionSecret);
  const session = readSession(jar, key, readAppSession(jar, key));
  if (session) {
    try {
      await deps.revoke(session.refreshToken); // best effort
    } catch {
      // revokeToken never throws; guard anyway so cookies are always cleared.
    }
  }
  clearAll(jar);
  return { status: 200, body: { state: "disconnected" } };
}

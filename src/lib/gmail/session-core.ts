// Pure cookie/session logic for the Gmail integration. No `server-only` and
// relative imports only, so plain `node --test` can load it. It works on a
// minimal CookieJar interface that route handlers adapt from Next's cookies().
// Holds no module-level token state and never logs token values.

import { seal, unseal } from "./cookie-crypto.ts";
import { needsRefresh } from "./oauth-checks.ts";
import type {
  AccessState,
  ErrorCode,
  GmailSession,
  OAuthTransaction,
  PublicStatus,
} from "./types.ts";

export const SESSION_COOKIE = "si_gmail_session";
export const ACCESS_COOKIE = "si_gmail_access";
export const TX_COOKIE = "si_gmail_tx";

export const ROOT_PATH = "/";
export const TX_PATH = "/api/gmail";
export const SESSION_MAX_AGE = 30 * 24 * 60 * 60; // 30 days, seconds
export const TX_MAX_AGE = 600; // 10 minutes, seconds
export const TX_MAX_AGE_MS = TX_MAX_AGE * 1000;
export const MIN_ACCESS_MAX_AGE = 60;

export interface CookieOpts {
  httpOnly: true;
  sameSite: "lax";
  path: string;
  secure: boolean;
  maxAge: number;
}

export interface CookieJar {
  get(name: string): { value: string } | undefined;
  set(name: string, value: string, opts: CookieOpts): void;
  delete(opts: { name: string; path: string }): void;
}

/** Structural match for `refreshAccessToken` in google-core.ts. */
export type RefreshResult =
  | { ok: true; accessToken: string; expiresAt: number; scopes?: string[] }
  | { ok: false; invalidGrant: true }
  | { ok: false; invalidGrant?: false; error: string };

export type RefreshFn = (args: {
  refreshToken: string;
  clientId: string;
  clientSecret: string;
  now?: number;
}) => Promise<RefreshResult>;

export function cookieOpts(path: string, maxAge: number, secure: boolean): CookieOpts {
  return { httpOnly: true, sameSite: "lax", path, secure, maxAge };
}

export function isSecureRequest(url: URL): boolean {
  return url.protocol === "https:";
}

// ---------- shape validation ----------

function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.length > 0;
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function isSession(v: unknown): v is GmailSession {
  if (!v || typeof v !== "object") return false;
  const s = v as Record<string, unknown>;
  return (
    s.v === 1 &&
    isNonEmptyString(s.sub) &&
    isNonEmptyString(s.email) &&
    isNonEmptyString(s.refreshToken) &&
    Array.isArray(s.scopes) &&
    s.scopes.every((x) => typeof x === "string") &&
    isFiniteNumber(s.connectedAt) &&
    (s.expired === undefined || typeof s.expired === "boolean")
  );
}

function isAccess(v: unknown): v is AccessState {
  if (!v || typeof v !== "object") return false;
  const a = v as Record<string, unknown>;
  return (
    a.v === 1 &&
    isNonEmptyString(a.sub) &&
    isNonEmptyString(a.accessToken) &&
    isFiniteNumber(a.expiresAt)
  );
}

function isTransaction(v: unknown): v is OAuthTransaction {
  if (!v || typeof v !== "object") return false;
  const t = v as Record<string, unknown>;
  return (
    isNonEmptyString(t.state) &&
    isNonEmptyString(t.nonce) &&
    isNonEmptyString(t.verifier) &&
    isFiniteNumber(t.createdAt)
  );
}

/** Unseal a cookie (AAD = cookie name). Deletes it when present but invalid. */
function readSealed<T>(
  jar: CookieJar,
  key: Buffer,
  name: string,
  path: string,
  valid: (v: unknown) => v is T,
): T | null {
  const raw = jar.get(name)?.value;
  if (!raw) return null;
  const value = unseal<unknown>(raw, key, name);
  if (value === null || !valid(value)) {
    jar.delete({ name, path });
    return null;
  }
  return value;
}

// ---------- session ----------

export function readSession(jar: CookieJar, key: Buffer): GmailSession | null {
  return readSealed(jar, key, SESSION_COOKIE, ROOT_PATH, isSession);
}

export function writeSession(
  jar: CookieJar,
  key: Buffer,
  s: GmailSession,
  secure: boolean,
): void {
  // Explicit field list: nothing else (e.g. an ID token) can leak into the cookie.
  const value: GmailSession = {
    v: 1,
    sub: s.sub,
    email: s.email,
    refreshToken: s.refreshToken,
    scopes: [...s.scopes],
    connectedAt: s.connectedAt,
    ...(s.expired ? { expired: true } : {}),
  };
  jar.set(
    SESSION_COOKIE,
    seal(value, key, SESSION_COOKIE),
    cookieOpts(ROOT_PATH, SESSION_MAX_AGE, secure),
  );
}

// ---------- access ----------

export function readAccess(jar: CookieJar, key: Buffer, sub: string): AccessState | null {
  const a = readSealed(jar, key, ACCESS_COOKIE, ROOT_PATH, isAccess);
  if (!a || a.sub !== sub) return null;
  return a;
}

export function writeAccess(
  jar: CookieJar,
  key: Buffer,
  a: AccessState,
  secure: boolean,
  now: number = Date.now(),
): void {
  const value: AccessState = {
    v: 1,
    sub: a.sub,
    accessToken: a.accessToken,
    expiresAt: a.expiresAt,
  };
  const maxAge = Math.max(MIN_ACCESS_MAX_AGE, Math.floor((a.expiresAt - now) / 1000));
  jar.set(
    ACCESS_COOKIE,
    seal(value, key, ACCESS_COOKIE),
    cookieOpts(ROOT_PATH, maxAge, secure),
  );
}

// ---------- OAuth transaction ----------

export function writeTransaction(
  jar: CookieJar,
  key: Buffer,
  tx: OAuthTransaction,
  secure: boolean,
): void {
  const value: OAuthTransaction = {
    state: tx.state,
    nonce: tx.nonce,
    verifier: tx.verifier,
    createdAt: tx.createdAt,
  };
  jar.set(TX_COOKIE, seal(value, key, TX_COOKIE), cookieOpts(TX_PATH, TX_MAX_AGE, secure));
}

/** Returns the transaction, or null when absent, invalid, or older than 10 minutes. */
export function readTransaction(
  jar: CookieJar,
  key: Buffer,
  now: number = Date.now(),
): OAuthTransaction | null {
  const tx = readSealed(jar, key, TX_COOKIE, TX_PATH, isTransaction);
  if (!tx) return null;
  const age = now - tx.createdAt;
  if (age < 0 || age > TX_MAX_AGE_MS) return null;
  return tx;
}

export function clearTransaction(jar: CookieJar): void {
  jar.delete({ name: TX_COOKIE, path: TX_PATH });
}

export function clearAll(jar: CookieJar): void {
  jar.delete({ name: SESSION_COOKIE, path: ROOT_PATH });
  jar.delete({ name: ACCESS_COOKIE, path: ROOT_PATH });
  clearTransaction(jar);
}

// ---------- public status ----------

export function toPublicStatus(s: GmailSession | null, error?: ErrorCode): PublicStatus {
  if (s) {
    const base = { email: s.email, connectedAt: s.connectedAt, scopes: [...s.scopes] };
    return s.expired ? { state: "expired", ...base } : { state: "connected", ...base };
  }
  if (error) return { state: "error", error };
  return { state: "disconnected" };
}

// ---------- origin check ----------

export function sameOrigin(req: Request, appOrigin: string): boolean {
  const origin = req.headers.get("origin");
  return origin !== null && origin.length > 0 && origin === appOrigin;
}

// ---------- access token retrieval ----------

export async function getAccessToken(
  jar: CookieJar,
  key: Buffer,
  cfg: { clientId: string; clientSecret: string },
  deps: { refresh: RefreshFn; now?: number; secure: boolean },
): Promise<{ token: string; session: GmailSession } | { state: "disconnected" | "expired" }> {
  const now = deps.now ?? Date.now();
  const session = readSession(jar, key);
  if (!session) return { state: "disconnected" };
  if (session.expired) return { state: "expired" };

  const access = readAccess(jar, key, session.sub);
  if (access && !needsRefresh(access.expiresAt, now)) {
    return { token: access.accessToken, session };
  }

  const result = await deps.refresh({
    refreshToken: session.refreshToken,
    clientId: cfg.clientId,
    clientSecret: cfg.clientSecret,
    now,
  });

  if (result.ok) {
    writeAccess(
      jar,
      key,
      { v: 1, sub: session.sub, accessToken: result.accessToken, expiresAt: result.expiresAt },
      deps.secure,
      now,
    );
    return { token: result.accessToken, session };
  }
  if (result.invalidGrant) {
    writeSession(jar, key, { ...session, expired: true }, deps.secure);
    jar.delete({ name: ACCESS_COOKIE, path: ROOT_PATH });
    return { state: "expired" };
  }
  throw new Error("refresh_failed");
}

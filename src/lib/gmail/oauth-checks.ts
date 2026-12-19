// Pure OAuth helpers for the Gmail integration. No `server-only`, no `@/`
// imports, and only type imports from siblings, so Node's native type
// stripping can load this module directly in tests.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { AuthMode, OAuthTransaction } from "./types";

export const READ_SCOPES = [
  "openid",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
  "https://www.googleapis.com/auth/gmail.readonly",
] as const;

export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events";

/** Incremental Calendar request. Gmail scopes come back via include_granted_scopes. */
export const CALENDAR_SCOPES = [
  "openid",
  "https://www.googleapis.com/auth/userinfo.email",
  CALENDAR_SCOPE,
] as const;

export const SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";

/** Incremental Gmail send request. Earlier scopes come back via include_granted_scopes. */
export const SEND_SCOPES = [
  "openid",
  "https://www.googleapis.com/auth/userinfo.email",
  SEND_SCOPE,
] as const;

/** Combined one-click grant covering Gmail read, Gmail send, and Calendar events. */
export const ALL_SCOPES = [
  "openid",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
  "https://www.googleapis.com/auth/gmail.readonly",
  SEND_SCOPE,
  CALENDAR_SCOPE,
] as const;

const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";

/** Minimal config shape needed to build the authorization URL. */
export interface AuthUrlConfig {
  clientId: string;
  redirectUri: URL;
}

/** Shape of the ID token payload fields this module checks. */
export interface IdentityPayload {
  sub?: unknown;
  email?: unknown;
  picture?: unknown;
  email_verified?: unknown;
  nonce?: unknown;
}

function randomToken(): string {
  return randomBytes(32).toString("base64url");
}

export function createTransaction(
  now: number = Date.now(),
  mode: AuthMode = "read",
): OAuthTransaction {
  return {
    state: randomToken(),
    nonce: randomToken(),
    verifier: randomToken(),
    createdAt: now,
    ...(mode === "calendar" || mode === "send" || mode === "all" ? { mode } : {}),
  };
}

export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function buildAuthUrl(
  tx: OAuthTransaction,
  cfg: AuthUrlConfig,
  loginHint?: string,
): URL {
  const url = new URL(GOOGLE_AUTH_ENDPOINT);
  const p = url.searchParams;
  p.set("client_id", cfg.clientId);
  p.set("redirect_uri", cfg.redirectUri.toString());
  p.set("response_type", "code");
  const scopes =
    tx.mode === "calendar"
      ? CALENDAR_SCOPES
      : tx.mode === "send"
        ? SEND_SCOPES
        : tx.mode === "all"
          ? ALL_SCOPES
          : READ_SCOPES;
  p.set("scope", scopes.join(" "));
  p.set("access_type", "offline");
  p.set("prompt", "consent");
  p.set("include_granted_scopes", "true");
  p.set("state", tx.state);
  p.set("nonce", tx.nonce);
  p.set("code_challenge", pkceChallenge(tx.verifier));
  p.set("code_challenge_method", "S256");
  if (loginHint) p.set("login_hint", loginHint);
  return url;
}

/** Origin and pathname must match exactly; the query string is ignored. */
export function matchesRedirectUri(requestUrl: URL, redirectUri: URL): boolean {
  return (
    requestUrl.origin === redirectUri.origin &&
    requestUrl.pathname === redirectUri.pathname
  );
}

/** Constant-time string comparison. False for empty, non-string, or different-length input. */
export function statesMatch(a: unknown, b: unknown): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length === 0 || b.length === 0) return false;
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

export function checkIdentity(
  payload: IdentityPayload | undefined,
  nonce: string,
): { sub: string; email: string; picture?: string } | null {
  if (!payload) return null;
  if (!statesMatch(payload.nonce, nonce)) return null;
  if (payload.email_verified !== true) return null;
  const { sub, email } = payload;
  if (typeof sub !== "string" || sub.length === 0) return null;
  if (typeof email !== "string") return null;
  const normalized = email.trim().toLowerCase();
  if (normalized.length === 0) return null;
  const picture = payload.picture;
  if (typeof picture === "string" && picture.length <= 600 && /^https:\/\/(?:[a-z0-9-]+\.)*googleusercontent\.com\//i.test(picture)) {
    return { sub, email: normalized, picture };
  }
  return { sub, email: normalized };
}

export function parseList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length > 0);
}

export function isAllowed(email: string, list: readonly string[]): boolean {
  if (list.length === 0) return false;
  const normalized = email.trim().toLowerCase();
  if (normalized.length === 0) return false;
  return list.some((entry) => entry.trim().toLowerCase() === normalized);
}

export function needsRefresh(expiresAt: number, now: number): boolean {
  return expiresAt - now <= 60_000;
}

const THREAD_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const PAGE_TOKEN_RE = /^[A-Za-z0-9_-]{1,256}$/;

export function isValidThreadId(id: unknown): id is string {
  return typeof id === "string" && THREAD_ID_RE.test(id);
}

export function isValidPageToken(token: unknown): token is string {
  return typeof token === "string" && PAGE_TOKEN_RE.test(token);
}

// GitHub App user authorization (Requirement 16.7). No `server-only` and
// relative `.ts` imports only, so plain `node --test` can load it. `fetchImpl`,
// `env`, and `now` are injectable for tests.
//
// Flow: GET /api/github/auth/start → github.com/login/oauth/authorize (state +
// PKCE S256) → GET /api/github/callback → code exchange → GET /user → sealed
// `si_github` cookie bound to the app session uid. Expiring user tokens (8 h)
// are refreshed with the refresh token when within 5 minutes of expiry.
//
// Logging: fixed error codes only. Never tokens, codes, or secrets.

import { randomBytes } from "node:crypto";
import { deriveKey, seal, unseal } from "../gmail/cookie-crypto.ts";
import { cookieOpts, type CookieJar } from "../gmail/session-core.ts";
import { pkceChallenge, statesMatch, matchesRedirectUri } from "../gmail/oauth-checks.ts";
import {
  APP_MAX_AGE,
  boundAad,
  ensureAppSession,
  readAppSession,
} from "../session/app-session.ts";
import { USER_AGENT, type FetchLike } from "./client.ts";
import {
  isGithubConfigError,
  isValidLogin,
  loadGithubConfig,
  type GithubConfig,
} from "./config.ts";

type Env = Record<string, string | undefined>;

export const GITHUB_COOKIE = "si_github";
export const GITHUB_TX_COOKIE = "si_github_tx";
export const GITHUB_COOKIE_PATH = "/";
export const GITHUB_TX_PATH = "/api/github";
export const GITHUB_TX_MAX_AGE = 600; // 10 minutes, seconds
export const GITHUB_KEY_PURPOSE = "smart-inbox-github-v1";
export const REFRESH_WINDOW_MS = 5 * 60_000;
export const MAX_COOKIE_BYTES = 4000;

export const GITHUB_AUTHORIZE_URL = "https://github.com/login/oauth/authorize";
export const GITHUB_TOKEN_URL = "https://github.com/login/oauth/access_token";
export const GITHUB_USER_URL = "https://api.github.com/user";
const API_VERSION = "2022-11-28";
const TIMEOUT_MS = 10_000;

export type GithubAuthError =
  | "github_unconfigured"
  | "redirect_mismatch"
  | "consent_denied"
  | "state_mismatch"
  | "token_exchange_failed"
  | "identity_invalid"
  | "cookie_too_large";

export interface GithubTransaction {
  v: 1;
  state: string;
  verifier: string;
  createdAt: number;
}

export interface GithubConnection {
  v: 1;
  uid: string;
  id: number;
  login: string;
  accessToken: string;
  refreshToken?: string;
  /** ms epoch; absent when the app issues non-expiring tokens. */
  expiresAt?: number;
  refreshExpiresAt?: number;
  connectedAt: number;
}

export interface GithubOAuthDeps {
  env?: Env;
  fetchImpl?: FetchLike;
  now?: number;
}

// ---------- keys and small helpers ----------

/** Key for `si_github` and `si_github_tx`, separate from the Gmail cookie key. */
export function githubKey(sessionSecret: string): Buffer {
  return deriveKey(sessionSecret, GITHUB_KEY_PURPOSE);
}

/** Key for the shared `si_app` session cookie (same derivation as Gmail). */
function appKey(cfg: GithubConfig): Buffer {
  return deriveKey(cfg.sessionSecret);
}

function isSecure(cfg: GithubConfig): boolean {
  return cfg.redirectUri.protocol === "https:";
}

function randomToken(): string {
  return randomBytes(32).toString("base64url");
}

function redirect(location: string): Response {
  return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "no-store" } });
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/** Origin for redirects when config is missing: GITHUB_/GOOGLE_REDIRECT_URI origin, else relative. */
function fallbackOrigin(env: Env): string {
  for (const raw of [env.GITHUB_REDIRECT_URI, env.GOOGLE_REDIRECT_URI]) {
    try {
      const url = new URL(raw?.trim() ?? "");
      if (url.protocol === "http:" || url.protocol === "https:") return url.origin;
    } catch {
      // try the next one
    }
  }
  return "";
}

function errorRedirect(origin: string, code: GithubAuthError, where: string): Response {
  console.warn(`[github] ${where} rejected:`, code);
  return redirect(`${origin}/connectors?github_error=${code}`);
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.length > 0;
}

function isTransaction(v: unknown): v is GithubTransaction {
  if (!v || typeof v !== "object") return false;
  const t = v as Record<string, unknown>;
  return t.v === 1 && isNonEmptyString(t.state) && isNonEmptyString(t.verifier) && isFiniteNumber(t.createdAt);
}

function isConnection(v: unknown): v is GithubConnection {
  if (!v || typeof v !== "object") return false;
  const c = v as Record<string, unknown>;
  return (
    c.v === 1 &&
    isNonEmptyString(c.uid) &&
    typeof c.id === "number" &&
    Number.isSafeInteger(c.id) &&
    c.id > 0 &&
    isValidLogin(c.login) &&
    isNonEmptyString(c.accessToken) &&
    (c.refreshToken === undefined || isNonEmptyString(c.refreshToken)) &&
    (c.expiresAt === undefined || isFiniteNumber(c.expiresAt)) &&
    (c.refreshExpiresAt === undefined || isFiniteNumber(c.refreshExpiresAt)) &&
    isFiniteNumber(c.connectedAt)
  );
}

// ---------- cookies ----------

function clearTransaction(jar: CookieJar): void {
  jar.delete({ name: GITHUB_TX_COOKIE, path: GITHUB_TX_PATH });
}

export function clearGithubCookie(jar: CookieJar): void {
  jar.delete({ name: GITHUB_COOKIE, path: GITHUB_COOKIE_PATH });
}

function readTransaction(jar: CookieJar, key: Buffer, uid: string | null, now: number): GithubTransaction | null {
  const raw = jar.get(GITHUB_TX_COOKIE)?.value;
  if (!raw || !uid) return null;
  const tx = unseal<unknown>(raw, key, boundAad(GITHUB_TX_COOKIE, uid));
  if (!isTransaction(tx)) return null;
  const age = now - tx.createdAt;
  return age >= 0 && age <= GITHUB_TX_MAX_AGE * 1000 ? tx : null;
}

/**
 * The connection for this app session, or null. A cookie that does not
 * decrypt for `uid` (tampered, foreign browser, no app session) is deleted.
 */
export function readGithubConnection(jar: CookieJar, key: Buffer, uid: string | null): GithubConnection | null {
  const raw = jar.get(GITHUB_COOKIE)?.value;
  if (!raw) return null;
  const value = uid ? unseal<unknown>(raw, key, boundAad(GITHUB_COOKIE, uid)) : null;
  if (!uid || !isConnection(value) || value.uid !== uid) {
    clearGithubCookie(jar);
    return null;
  }
  return value;
}

/** Seals and writes `si_github`. Returns false (writing nothing) when it would exceed MAX_COOKIE_BYTES. */
export function writeGithubConnection(
  jar: CookieJar,
  key: Buffer,
  c: GithubConnection,
  secure: boolean,
  now: number,
): boolean {
  // Explicit field list: nothing else from GitHub's responses reaches the cookie.
  const value: GithubConnection = {
    v: 1,
    uid: c.uid,
    id: c.id,
    login: c.login,
    accessToken: c.accessToken,
    ...(c.refreshToken ? { refreshToken: c.refreshToken } : {}),
    ...(c.expiresAt !== undefined ? { expiresAt: c.expiresAt } : {}),
    ...(c.refreshExpiresAt !== undefined ? { refreshExpiresAt: c.refreshExpiresAt } : {}),
    connectedAt: c.connectedAt,
  };
  const sealed = seal(value, key, boundAad(GITHUB_COOKIE, c.uid));
  if (Buffer.byteLength(`${GITHUB_COOKIE}=${sealed}`, "utf8") > MAX_COOKIE_BYTES) return false;
  // Lives as long as the token can be used (refresh token, else access token), capped by the app session.
  const until = c.refreshToken ? (c.refreshExpiresAt ?? c.expiresAt) : c.expiresAt;
  const seconds = until === undefined ? APP_MAX_AGE : Math.floor((until - now) / 1000);
  const maxAge = Math.min(APP_MAX_AGE, Math.max(60, seconds));
  jar.set(GITHUB_COOKIE, sealed, cookieOpts(GITHUB_COOKIE_PATH, maxAge, secure));
  return true;
}

// ---------- GitHub HTTP ----------

type TokenSet = {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  refreshExpiresAt?: number;
};

/** Parses a token endpoint body. GitHub reports errors as 200 with an `error` field. */
export function parseTokenResponse(body: unknown, now: number): TokenSet | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (b.error !== undefined || !isNonEmptyString(b.access_token)) return null;
  const out: TokenSet = { accessToken: b.access_token };
  if (isNonEmptyString(b.refresh_token)) out.refreshToken = b.refresh_token;
  const exp = Number(b.expires_in);
  if (b.expires_in !== undefined && Number.isFinite(exp) && exp > 0) out.expiresAt = now + exp * 1000;
  const rexp = Number(b.refresh_token_expires_in);
  if (b.refresh_token_expires_in !== undefined && Number.isFinite(rexp) && rexp > 0) {
    out.refreshExpiresAt = now + rexp * 1000;
  }
  return out;
}

async function postToken(params: Record<string, string>, fetchImpl: FetchLike, now: number): Promise<TokenSet | null> {
  try {
    const res = await fetchImpl(GITHUB_TOKEN_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": USER_AGENT,
      },
      body: new URLSearchParams(params).toString(),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      res.body?.cancel().catch(() => {});
      return null;
    }
    return parseTokenResponse(await res.json().catch(() => null), now);
  } catch {
    return null;
  }
}

async function fetchUser(token: string, fetchImpl: FetchLike): Promise<{ id: number; login: string } | null> {
  try {
    const res = await fetchImpl(GITHUB_USER_URL, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": API_VERSION,
        "User-Agent": USER_AGENT,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      res.body?.cancel().catch(() => {});
      return null;
    }
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body.id !== "number" || !Number.isSafeInteger(body.id) || body.id <= 0) return null;
    if (!isValidLogin(body.login)) return null;
    return { id: body.id, login: body.login };
  } catch {
    return null;
  }
}

/** DELETE /applications/{client_id}/grant with basic auth. Best effort; never throws. */
export async function revokeGrant(cfg: GithubConfig, accessToken: string, fetchImpl: FetchLike = fetch): Promise<boolean> {
  try {
    const basic = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`, "utf8").toString("base64");
    const res = await fetchImpl(`https://api.github.com/applications/${encodeURIComponent(cfg.clientId)}/grant`, {
      method: "DELETE",
      headers: {
        Authorization: `Basic ${basic}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": API_VERSION,
        "User-Agent": USER_AGENT,
      },
      body: JSON.stringify({ access_token: accessToken }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    res.body?.cancel().catch(() => {});
    if (!res.ok) console.warn("[github] revoke failed:", res.status);
    return res.ok;
  } catch {
    console.warn("[github] revoke failed:", "network_error");
    return false;
  }
}

// ---------- GET /api/github/auth/start ----------

export function startGithubAuth(req: Request, jar: CookieJar, deps: GithubOAuthDeps = {}): Response {
  const env = deps.env ?? process.env;
  const cfg = loadGithubConfig(env);
  if (isGithubConfigError(cfg)) return errorRedirect(fallbackOrigin(env), "github_unconfigured", "auth start");

  const reqUrl = new URL(req.url);
  if (reqUrl.origin !== cfg.appOrigin) {
    // Cookies are host-scoped: move to the canonical origin before setting any.
    return redirect(`${cfg.appOrigin}${reqUrl.pathname}${reqUrl.search}`);
  }

  const now = deps.now ?? Date.now();
  const secure = isSecure(cfg);
  const uid = ensureAppSession(jar, appKey(cfg), secure, now);
  const tx: GithubTransaction = { v: 1, state: randomToken(), verifier: randomToken(), createdAt: now };
  jar.set(
    GITHUB_TX_COOKIE,
    seal(tx, githubKey(cfg.sessionSecret), boundAad(GITHUB_TX_COOKIE, uid)),
    cookieOpts(GITHUB_TX_PATH, GITHUB_TX_MAX_AGE, secure),
  );

  const url = new URL(GITHUB_AUTHORIZE_URL);
  url.searchParams.set("client_id", cfg.clientId);
  url.searchParams.set("redirect_uri", cfg.redirectUri.toString());
  url.searchParams.set("state", tx.state);
  url.searchParams.set("code_challenge", pkceChallenge(tx.verifier));
  url.searchParams.set("code_challenge_method", "S256");
  return redirect(url.toString());
}

// ---------- GET /api/github/callback ----------

export async function handleGithubCallback(req: Request, jar: CookieJar, deps: GithubOAuthDeps = {}): Promise<Response> {
  try {
    return await runCallback(req, jar, deps);
  } finally {
    // The transaction cookie is single-use on every path.
    clearTransaction(jar);
  }
}

async function runCallback(req: Request, jar: CookieJar, deps: GithubOAuthDeps): Promise<Response> {
  const env = deps.env ?? process.env;
  const cfg = loadGithubConfig(env);
  if (isGithubConfigError(cfg)) return errorRedirect(fallbackOrigin(env), "github_unconfigured", "callback");

  const now = deps.now ?? Date.now();
  const key = githubKey(cfg.sessionSecret);
  const fail = (code: GithubAuthError) => errorRedirect(cfg.appOrigin, code, "callback");

  const reqUrl = new URL(req.url);
  if (!matchesRedirectUri(reqUrl, cfg.redirectUri)) return fail("redirect_mismatch");
  const q = reqUrl.searchParams;
  if (q.has("error")) return fail("consent_denied");

  // A transaction sealed for another browser's app session does not decrypt here.
  const uid = readAppSession(jar, appKey(cfg));
  const tx = readTransaction(jar, key, uid, now);
  if (!uid || !tx || !statesMatch(q.get("state"), tx.state)) return fail("state_mismatch");
  const code = q.get("code");
  if (!code) return fail("state_mismatch");

  const fetchImpl = deps.fetchImpl ?? fetch;
  const tokens = await postToken(
    {
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      code,
      redirect_uri: cfg.redirectUri.toString(),
      code_verifier: tx.verifier,
    },
    fetchImpl,
    now,
  );
  if (!tokens) return fail("token_exchange_failed");

  const user = await fetchUser(tokens.accessToken, fetchImpl);
  if (!user) {
    await revokeGrant(cfg, tokens.accessToken, fetchImpl);
    return fail("identity_invalid");
  }

  const written = writeGithubConnection(
    jar,
    key,
    { v: 1, uid, id: user.id, login: user.login, ...tokens, connectedAt: now },
    isSecure(cfg),
    now,
  );
  if (!written) {
    await revokeGrant(cfg, tokens.accessToken, fetchImpl);
    return fail("cookie_too_large");
  }
  return redirect(`${cfg.appOrigin}/connectors?github=connected`);
}

// ---------- token retrieval with refresh ----------

export type GithubTokenResult =
  | { ok: true; token: string; connection: GithubConnection }
  | { ok: false; state: "disconnected" | "expired" };

/**
 * The user's access token. Refreshes when within 5 minutes of expiry; a
 * failed or impossible refresh clears the cookie and reports `expired`.
 */
export async function getGithubToken(
  jar: CookieJar,
  key: Buffer,
  uid: string | null,
  deps: GithubOAuthDeps & { cfg: GithubConfig },
): Promise<GithubTokenResult> {
  const now = deps.now ?? Date.now();
  const conn = readGithubConnection(jar, key, uid);
  if (!conn || !uid) return { ok: false, state: "disconnected" };
  if (conn.expiresAt === undefined || conn.expiresAt - now > REFRESH_WINDOW_MS) {
    return { ok: true, token: conn.accessToken, connection: conn };
  }

  const canRefresh = conn.refreshToken && (conn.refreshExpiresAt === undefined || conn.refreshExpiresAt > now);
  if (!canRefresh) {
    if (conn.expiresAt > now) return { ok: true, token: conn.accessToken, connection: conn };
    clearGithubCookie(jar);
    return { ok: false, state: "expired" };
  }

  const tokens = await postToken(
    {
      client_id: deps.cfg.clientId,
      client_secret: deps.cfg.clientSecret,
      grant_type: "refresh_token",
      refresh_token: conn.refreshToken as string,
    },
    deps.fetchImpl ?? fetch,
    now,
  );
  if (!tokens) {
    console.warn("[github] refresh failed:", "expired");
    clearGithubCookie(jar);
    return { ok: false, state: "expired" };
  }
  const next: GithubConnection = {
    v: 1,
    uid,
    id: conn.id,
    login: conn.login,
    accessToken: tokens.accessToken,
    // GitHub rotates refresh tokens; keep the old one only if none came back.
    refreshToken: tokens.refreshToken ?? conn.refreshToken,
    expiresAt: tokens.expiresAt,
    refreshExpiresAt: tokens.refreshToken ? tokens.refreshExpiresAt : conn.refreshExpiresAt,
    connectedAt: conn.connectedAt,
  };
  if (!writeGithubConnection(jar, key, next, isSecure(deps.cfg), now)) {
    clearGithubCookie(jar);
    return { ok: false, state: "expired" };
  }
  return { ok: true, token: next.accessToken, connection: next };
}

/** Config, keys, and uid for a request. Null when GitHub is not configured. */
export function githubContext(
  jar: CookieJar,
  env: Env = process.env,
): { cfg: GithubConfig; key: Buffer; uid: string | null } | null {
  const cfg = loadGithubConfig(env);
  if (isGithubConfigError(cfg)) return null;
  return { cfg, key: githubKey(cfg.sessionSecret), uid: readAppSession(jar, appKey(cfg)) };
}

// ---------- revoke (disconnect and logout) ----------

/** Revokes this browser's GitHub grant best effort. Does not clear the cookie. */
export async function revokeGithubConnection(jar: CookieJar, deps: GithubOAuthDeps = {}): Promise<void> {
  const ctx = githubContext(jar, deps.env ?? process.env);
  if (!ctx) return;
  const conn = readGithubConnection(jar, ctx.key, ctx.uid);
  if (conn) await revokeGrant(ctx.cfg, conn.accessToken, deps.fetchImpl ?? fetch);
}

// ---------- POST /api/github/disconnect ----------

function sameOrigin(req: Request, expected: string): boolean {
  if (req.headers.get("sec-fetch-site")?.trim().toLowerCase() === "cross-site") return false;
  const origin = req.headers.get("origin");
  return origin !== null && origin.length > 0 && origin === expected;
}

export async function disconnectGithub(req: Request, jar: CookieJar, deps: GithubOAuthDeps = {}): Promise<Response> {
  const env = deps.env ?? process.env;
  const cfg = loadGithubConfig(env);
  const expected = isGithubConfigError(cfg) ? new URL(req.url).origin : cfg.appOrigin;
  if (!sameOrigin(req, expected)) {
    return json({ error: { code: "forbidden_origin", message: "Cross-origin request rejected." } }, 403);
  }
  try {
    await revokeGithubConnection(jar, deps);
  } catch {
    // Best effort: the cookie is cleared regardless.
  }
  clearGithubCookie(jar);
  return json({ ok: true });
}

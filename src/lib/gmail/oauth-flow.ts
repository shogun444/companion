// OAuth start/callback core for the Gmail integration. No `server-only` and
// relative `.ts` imports only, so plain `node --test` can load it. Network
// calls and ID-token verification are injectable for tests.
//
// Cookies: handlers write through a CookieJar. `requestCookieJar` reads the
// request's Cookie header and records every set/delete; `applyCookies` turns
// the recorded operations into `Set-Cookie` headers on the returned Response.
// This keeps cookie output explicit on redirects instead of relying on
// Next.js merging `cookies()` mutations into the response.
//
// Logging: only fixed error codes. Never tokens, secrets, or rejected emails.

import { loadGmailConfig, isConfigError } from "./config.ts";
import type { GmailConfig } from "./config.ts";
import { deriveKey } from "./cookie-crypto.ts";
import {
  exchangeCode,
  revokeToken,
  type FetchLike,
  type IdTokenVerifier,
} from "./google-core.ts";
import {
  buildAuthUrl,
  checkIdentity,
  createTransaction,
  isAllowed,
  matchesRedirectUri,
  statesMatch,
} from "./oauth-checks.ts";
import {
  clearTransaction,
  readTransaction,
  writeAccess,
  writeSession,
  writeTransaction,
  type CookieJar,
  type CookieOpts,
} from "./session-core.ts";
import type { ErrorCode } from "./types.ts";

type Env = Record<string, string | undefined>;

export const GMAIL_READ_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";

// ---------- cookie jar backed by a Request, recording mutations ----------

export type CookieOp =
  | { kind: "set"; name: string; value: string; opts: CookieOpts }
  | { kind: "delete"; name: string; path: string };

export interface RecordingJar extends CookieJar {
  readonly ops: CookieOp[];
}

export function parseCookieHeader(header: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!header) return map;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (name && !map.has(name)) map.set(name, value);
  }
  return map;
}

export function requestCookieJar(req: Request): RecordingJar {
  const values = parseCookieHeader(req.headers.get("cookie"));
  const ops: CookieOp[] = [];
  return {
    ops,
    get(name) {
      const value = values.get(name);
      return value ? { value } : undefined;
    },
    set(name, value, opts) {
      values.set(name, value);
      ops.push({ kind: "set", name, value, opts: { ...opts } });
    },
    delete({ name, path }) {
      values.delete(name);
      ops.push({ kind: "delete", name, path });
    },
  };
}

export function serializeCookieOp(op: CookieOp): string {
  if (op.kind === "delete") {
    return `${op.name}=; Path=${op.path}; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax`;
  }
  const { opts } = op;
  let out = `${op.name}=${op.value}; Path=${opts.path}; Max-Age=${Math.floor(opts.maxAge)}`;
  if (opts.httpOnly) out += "; HttpOnly";
  out += "; SameSite=Lax";
  if (opts.secure) out += "; Secure";
  return out;
}

/** Appends one Set-Cookie header per recorded operation, last write per cookie+path wins. */
export function applyCookies(res: Response, jar: RecordingJar): Response {
  const last = new Map<string, CookieOp>();
  for (const op of jar.ops) {
    const path = op.kind === "set" ? op.opts.path : op.path;
    const key = `${op.name}\u0000${path}`;
    last.delete(key); // keep insertion order = order of final write
    last.set(key, op);
  }
  for (const op of last.values()) res.headers.append("Set-Cookie", serializeCookieOp(op));
  return res;
}

// ---------- responses ----------

function redirect(location: string): Response {
  return new Response(null, {
    status: 302,
    headers: { Location: location, "Cache-Control": "no-store" },
  });
}

/** Origin of GOOGLE_REDIRECT_URI when it parses, else "" (same-origin relative). */
function fallbackOrigin(env: Env): string {
  const raw = env.GOOGLE_REDIRECT_URI?.trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url.origin : "";
  } catch {
    return "";
  }
}

function errorRedirect(origin: string, code: ErrorCode, where: string): Response {
  console.warn(`[gmail] ${where} rejected:`, code);
  return redirect(`${origin}/connectors?error=${code}`);
}

// ---------- GET /api/gmail/auth/start ----------

export function startAuth(
  req: Request,
  jar: CookieJar,
  deps: { env?: Env; now?: number } = {},
): Response {
  const env = deps.env ?? process.env;
  const cfg = loadGmailConfig(env);
  if (isConfigError(cfg)) return errorRedirect(fallbackOrigin(env), cfg.error, "auth start");

  const reqUrl = new URL(req.url);
  if (reqUrl.origin !== cfg.appOrigin) {
    // Cookies are host-scoped: move to the canonical origin before setting any.
    return redirect(`${cfg.appOrigin}${reqUrl.pathname}${reqUrl.search}`);
  }

  const tx = createTransaction(deps.now ?? Date.now());
  const key = deriveKey(cfg.sessionSecret);
  writeTransaction(jar, key, tx, cfg.redirectUri.protocol === "https:");
  return redirect(buildAuthUrl(tx, cfg).toString());
}

// ---------- GET /api/gmail/callback ----------

export interface CallbackDeps {
  env?: Env;
  fetchImpl?: FetchLike;
  verifyIdToken: IdTokenVerifier;
  now?: number;
}

export async function handleCallback(
  req: Request,
  jar: CookieJar,
  deps: CallbackDeps,
): Promise<Response> {
  try {
    return await runCallback(req, jar, deps);
  } finally {
    // Requirement 3.10: the transaction cookie is single-use on every path.
    clearTransaction(jar);
  }
}

async function runCallback(
  req: Request,
  jar: CookieJar,
  deps: CallbackDeps,
): Promise<Response> {
  const env = deps.env ?? process.env;
  const cfg = loadGmailConfig(env);
  if (isConfigError(cfg)) return errorRedirect(fallbackOrigin(env), cfg.error, "callback");

  const now = deps.now ?? Date.now();
  const key = deriveKey(cfg.sessionSecret);
  const tx = readTransaction(jar, key, now);
  const fail = (code: ErrorCode) => errorRedirect(cfg.appOrigin, code, "callback");

  const reqUrl = new URL(req.url);
  if (!matchesRedirectUri(reqUrl, cfg.redirectUri)) return fail("redirect_mismatch");

  const q = reqUrl.searchParams;
  if (q.has("error")) return fail("consent_denied");
  if (!tx || !statesMatch(q.get("state"), tx.state)) return fail("state_mismatch");

  const code = q.get("code");
  if (!code) return fail("state_mismatch");

  const fetchImpl = deps.fetchImpl ?? fetch;
  const exchanged = await exchangeCode({
    code,
    verifier: tx.verifier,
    clientId: cfg.clientId,
    clientSecret: cfg.clientSecret,
    redirectUri: cfg.redirectUri,
    fetchImpl,
    now,
  });
  if (!exchanged.ok) return fail("token_exchange_failed");
  const tokens = exchanged.tokens;

  // Revokes the grant we are about to discard (refresh token revokes the whole grant).
  const discard = async (errorCode: ErrorCode) => {
    await revokeToken(tokens.refreshToken ?? tokens.accessToken, fetchImpl);
    return fail(errorCode);
  };

  if (!tokens.idToken) return discard("identity_invalid");
  const payload = await deps.verifyIdToken(tokens.idToken, cfg.clientId);
  if (!payload) return discard("identity_invalid");
  const identity = checkIdentity(payload, tx.nonce);
  if (!identity) return discard("identity_invalid");

  if (!isAllowed(identity.email, cfg.allowlist)) return discard("account_not_allowed");

  // The user can uncheck the Gmail permission on the consent screen.
  if (!tokens.scopes.includes(GMAIL_READ_SCOPE)) return discard("consent_denied");
  if (!tokens.refreshToken) return discard("token_exchange_failed");

  writeConnected(jar, key, cfg, identity, tokens.refreshToken, tokens, now);
  return redirect(`${cfg.appOrigin}/connectors?connected=1`);
}

function writeConnected(
  jar: CookieJar,
  key: Buffer,
  cfg: GmailConfig,
  identity: { sub: string; email: string },
  refreshToken: string,
  tokens: { accessToken: string; expiresAt: number; scopes: string[] },
  now: number,
): void {
  const secure = cfg.redirectUri.protocol === "https:";
  // The ID token is deliberately not stored anywhere.
  writeSession(
    jar,
    key,
    {
      v: 1,
      sub: identity.sub,
      email: identity.email,
      refreshToken,
      scopes: [...tokens.scopes],
      connectedAt: now,
    },
    secure,
  );
  writeAccess(
    jar,
    key,
    { v: 1, sub: identity.sub, accessToken: tokens.accessToken, expiresAt: tokens.expiresAt },
    secure,
    now,
  );
}

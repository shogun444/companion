// App session ownership, logout, and allowlist modes. Fake values only.
// Validates: Requirements 16.5, 16.6
import { test } from "node:test";
import assert from "node:assert/strict";
import { deriveKey } from "../../src/lib/gmail/cookie-crypto.ts";
import { isConfigError, loadGmailConfig, type GmailConfig } from "../../src/lib/gmail/config.ts";
import { REVOKE_ENDPOINT, TOKEN_ENDPOINT } from "../../src/lib/gmail/google-core.ts";
import { CALENDAR_SCOPE } from "../../src/lib/gmail/oauth-checks.ts";
import {
  applyCookies,
  handleCallback,
  requestCookieJar,
  startAuth,
} from "../../src/lib/gmail/oauth-flow.ts";
import {
  ACCESS_COOKIE,
  SESSION_COOKIE,
  readSession,
  writeAccess,
  writeSession,
  writeTransaction,
  type CookieJar,
  type RefreshFn,
} from "../../src/lib/gmail/session-core.ts";
import { handleStatus } from "../../src/lib/gmail/status-core.ts";
import { handleListThreads } from "../../src/lib/gmail/threads-core.ts";
import type { GmailSession } from "../../src/lib/gmail/types.ts";
import { handleCalendarStatus, handleConflicts } from "../../src/lib/calendar/routes-core.ts";
import { APP_COOKIE, ensureAppSession, readAppSession } from "../../src/lib/session/app-session.ts";
import { handleLogout } from "../../src/lib/session/logout-core.ts";
import { seedAppSession, UID, UID_B } from "./app-session-helper.ts";

const SECRET = "multi-user-fake-secret-0123456789-abcdef";
const KEY = deriveKey(SECRET);
const ORIGIN = "http://localhost:3000";
const REDIRECT = `${ORIGIN}/api/gmail/callback`;
const START = `${ORIGIN}/api/gmail/auth/start`;
const NOW = 1_700_000_000_000;
const REFRESH = "1//fake-refresh-A";
const ACCESS = "ya29.fake-access-A";
const BASE_ENV = {
  GOOGLE_CLIENT_ID: "fake-client.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "fake-client-secret",
  GOOGLE_REDIRECT_URI: REDIRECT,
  GMAIL_SESSION_SECRET: SECRET,
};
const ENV = { ...BASE_ENV, GMAIL_ALLOWED_ACCOUNTS: "a@example.com" };
const CFG = loadGmailConfig(ENV) as GmailConfig;

const SESSION_A: GmailSession = {
  v: 1,
  sub: "sub-A",
  email: "a@example.com",
  refreshToken: REFRESH,
  scopes: ["openid", "https://www.googleapis.com/auth/gmail.readonly", CALENDAR_SCOPE],
  connectedAt: NOW - 1000,
};

/** Map-backed jar that serializes to a Cookie header. */
function memoryJar(): CookieJar & { values: Map<string, string>; header(): string } {
  const values = new Map<string, string>();
  return {
    values,
    get: (n) => (values.has(n) ? { value: values.get(n)! } : undefined),
    set: (n, v) => void values.set(n, v),
    delete: ({ name }) => void values.delete(name),
    header: () => [...values].map(([n, v]) => `${n}=${v}`).join("; "),
  };
}

/** Browser A after connecting: its app session plus Gmail cookies sealed for UID. */
function browserA() {
  const jar = memoryJar();
  seedAppSession(jar, KEY, UID);
  writeSession(jar, KEY, UID, SESSION_A, false);
  writeAccess(jar, KEY, UID, { v: 1, sub: SESSION_A.sub, accessToken: ACCESS, expiresAt: NOW + 3600_000 }, false, NOW);
  return jar;
}

/** A's connector cookies, but B's si_app. */
function foreignCookieHeader(): string {
  const a = browserA();
  const b = memoryJar();
  seedAppSession(b, KEY, UID_B);
  return `${APP_COOKIE}=${b.values.get(APP_COOKIE)}; ${SESSION_COOKIE}=${a.values.get(SESSION_COOKIE)}; ${ACCESS_COOKIE}=${a.values.get(ACCESS_COOKIE)}`;
}

const failingFetch = (async () => assert.fail("no Google call expected")) as typeof fetch;
const failingRefresh: RefreshFn = async () => assert.fail("no refresh expected");

function setCookies(res: Response): string[] {
  return res.headers.getSetCookie();
}
function cookieNamed(res: Response, name: string): string | undefined {
  return setCookies(res).find((c) => c.startsWith(`${name}=`));
}
function cookieValue(setCookie: string): string {
  return setCookie.slice(setCookie.indexOf("=") + 1).split(";")[0];
}
function errorOf(res: Response): string | null {
  assert.equal(res.status, 302);
  return new URL(res.headers.get("location")!).searchParams.get("error");
}

// ---------- app session ----------

test("ensureAppSession creates an HttpOnly, Lax, 30-day si_app once and reuses it", () => {
  const writes: { name: string; opts: unknown }[] = [];
  const jar = memoryJar();
  const recording: CookieJar = {
    get: jar.get,
    set: (n, v, o) => {
      writes.push({ name: n, opts: o });
      jar.set(n, v, o);
    },
    delete: jar.delete,
  };
  const uid = ensureAppSession(recording, KEY, true, NOW);
  assert.match(uid, /^[A-Za-z0-9_-]{22}$/);
  assert.deepEqual(writes, [
    { name: APP_COOKIE, opts: { httpOnly: true, sameSite: "lax", path: "/", secure: true, maxAge: 2_592_000 } },
  ]);
  assert.equal(ensureAppSession(recording, KEY, true, NOW), uid);
  assert.equal(writes.length, 1, "an existing app session is not rewritten");
  assert.equal(readAppSession(jar, KEY), uid);
  assert.ok(!jar.values.get(APP_COOKIE)!.includes(uid), "uid is sealed");
});

test("readAppSession rejects missing, tampered, or foreign-key cookies; ensure replaces them", () => {
  const jar = memoryJar();
  assert.equal(readAppSession(jar, KEY), null);
  jar.set(APP_COOKIE, "tampered", {} as never);
  assert.equal(readAppSession(jar, KEY), null);
  seedAppSession(jar, deriveKey("another-fake-secret-9876543210-zyxwvut"));
  assert.equal(readAppSession(jar, KEY), null);
  const uid = ensureAppSession(jar, KEY, false, NOW);
  assert.notEqual(uid, UID);
  assert.equal(readAppSession(jar, KEY), uid);
});

// ---------- connector ownership ----------

test("A's connector cookies with B's si_app → 401 disconnected, no refresh, no Gmail fetch", async () => {
  const req = new Request(`${ORIGIN}/api/gmail/threads`, { headers: { cookie: foreignCookieHeader() } });
  const jar = requestCookieJar(req);
  const res = await handleListThreads(req, jar, { cfg: CFG, refresh: failingRefresh, fetchImpl: failingFetch, now: NOW });
  assert.equal(res.status, 401);
  const body = (await res.json()) as { state?: string; error: { code: string } };
  assert.equal(body.error.code, "not_connected");
  assert.equal(body.state, "disconnected");

  const statusJar = requestCookieJar(req);
  assert.deepEqual(handleStatus(new URL(`${ORIGIN}/api/gmail/status`), statusJar, CFG).body, {
    state: "disconnected",
  });
});

test("A's connector cookies with no si_app → disconnected", async () => {
  const a = browserA();
  a.values.delete(APP_COOKIE);
  const req = new Request(`${ORIGIN}/api/gmail/threads`, { headers: { cookie: a.header() } });
  const res = await handleListThreads(req, requestCookieJar(req), {
    cfg: CFG,
    refresh: failingRefresh,
    fetchImpl: failingFetch,
    now: NOW,
  });
  assert.equal(res.status, 401);
});

test("copying A's si_gmail_session into B's jar is rejected and the cookie deleted", () => {
  const a = browserA();
  const b = memoryJar();
  seedAppSession(b, KEY, UID_B);
  b.values.set(SESSION_COOKIE, a.values.get(SESSION_COOKIE)!);
  assert.equal(readSession(b, KEY, readAppSession(b, KEY)), null);
  assert.equal(b.values.has(SESSION_COOKIE), false);
  // A itself still reads its own session.
  assert.equal(readSession(a, KEY, readAppSession(a, KEY))?.email, "a@example.com");
});

test("calendar routes reject a foreign session", async () => {
  const cookie = foreignCookieHeader();
  const deps = { cfg: CFG, refresh: failingRefresh, fetchImpl: failingFetch, now: NOW };

  const statusReq = new Request(`${ORIGIN}/api/calendar/status`, { headers: { cookie } });
  const status = await handleCalendarStatus(statusReq, requestCookieJar(statusReq), deps);
  assert.deepEqual(await status.json(), { connected: false, calendar: false });

  const conflictsReq = new Request(`${ORIGIN}/api/calendar/conflicts`, {
    method: "POST",
    headers: { cookie, origin: ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({
      events: [{ title: "Gym", days: ["Monday"], start: "4 PM" }],
      timezone: "America/Los_Angeles",
    }),
  });
  const conflicts = await handleConflicts(conflictsReq, requestCookieJar(conflictsReq), deps);
  assert.equal(conflicts.status, 401);
});

// ---------- OAuth transaction binding ----------

function tokenStub() {
  const calls: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url === TOKEN_ENDPOINT) {
      return Response.json({
        access_token: "ya29.fake-new-access",
        refresh_token: "1//fake-new-refresh",
        id_token: "eyJ.fake.id",
        expires_in: 3599,
        scope: "openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/gmail.readonly",
        token_type: "Bearer",
      });
    }
    if (url === REVOKE_ENDPOINT) return new Response(null, { status: 200 });
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

/** startAuth in one browser, callback with `appCookie` (default: the same browser's si_app). */
async function connect(env: Record<string, string>, email: string, appCookie?: (startApp: string) => string) {
  const startReq = new Request(START);
  const startJar = requestCookieJar(startReq);
  const s = applyCookies(startAuth(startReq, startJar, { env, now: NOW }), startJar);
  const tx = cookieNamed(s, "si_gmail_tx");
  const app = cookieNamed(s, APP_COOKIE);
  assert.ok(tx && app, "start sets the tx and app session cookies");
  assert.match(app, /; HttpOnly; SameSite=Lax/);
  const loc = new URL(s.headers.get("location")!);
  const state = loc.searchParams.get("state")!;
  const nonce = loc.searchParams.get("nonce")!;
  const appValue = appCookie ? appCookie(cookieValue(app)) : cookieValue(app);
  const req = new Request(`${REDIRECT}?state=${encodeURIComponent(state)}&code=fake-code`, {
    headers: { cookie: `si_gmail_tx=${cookieValue(tx)}; ${APP_COOKIE}=${appValue}` },
  });
  const jar = requestCookieJar(req);
  const net = tokenStub();
  const res = applyCookies(
    await handleCallback(req, jar, {
      env,
      fetchImpl: net.fetchImpl,
      now: NOW,
      verifyIdToken: async () => ({ sub: "sub-new", email, email_verified: true, nonce }),
    }),
    jar,
  );
  return { res, net };
}

test("callback with A's tx but B's si_app → state_mismatch, no token exchange", async () => {
  const b = memoryJar();
  seedAppSession(b, KEY, UID_B);
  const { res, net } = await connect(ENV, "a@example.com", () => b.values.get(APP_COOKIE)!);
  assert.equal(errorOf(res), "state_mismatch");
  assert.equal(net.calls.length, 0);
  assert.equal(cookieNamed(res, SESSION_COOKIE), undefined);
});

test("callback without any si_app → state_mismatch", async () => {
  const jarA = memoryJar();
  writeTransaction(jarA, KEY, UID, { state: "st", nonce: "n", verifier: "v", createdAt: NOW }, false);
  const req = new Request(`${REDIRECT}?state=st&code=c`, {
    headers: { cookie: `si_gmail_tx=${jarA.values.get("si_gmail_tx")}` },
  });
  const jar = requestCookieJar(req);
  const net = tokenStub();
  const res = await handleCallback(req, jar, {
    env: ENV,
    fetchImpl: net.fetchImpl,
    now: NOW,
    verifyIdToken: async () => assert.fail("verifier must not run"),
  });
  assert.equal(errorOf(res), "state_mismatch");
  assert.equal(net.calls.length, 0);
});

test("same-browser callback (tx and si_app from one start) connects", async () => {
  const { res } = await connect(ENV, "a@example.com");
  assert.equal(res.headers.get("location"), `${ORIGIN}/connectors?connected=1`);
  assert.ok(cookieNamed(res, SESSION_COOKIE));
});

// ---------- allowlist modes ----------

test("allowlist modes: enforced, any account, unconfigured", async () => {
  const enforced = loadGmailConfig({ ...ENV, GMAIL_ALLOW_ANY_ACCOUNT: "1" });
  assert.ok(!isConfigError(enforced));
  assert.deepEqual(enforced.allowlist, ["a@example.com"]);
  assert.equal(enforced.allowAny, undefined, "a set allowlist wins over the flag");

  const any = loadGmailConfig({ ...BASE_ENV, GMAIL_ALLOW_ANY_ACCOUNT: "1" });
  assert.ok(!isConfigError(any));
  assert.equal(any.allowAny, true);
  assert.deepEqual(any.allowlist, []);

  assert.deepEqual(loadGmailConfig(BASE_ENV), { error: "allowlist_unconfigured" });
  assert.deepEqual(loadGmailConfig({ ...BASE_ENV, GMAIL_ALLOW_ANY_ACCOUNT: "true" }), {
    error: "allowlist_unconfigured",
  });

  // Enforced: another account is refused even with the flag set.
  const refused = await connect({ ...ENV, GMAIL_ALLOW_ANY_ACCOUNT: "1" }, "stranger@example.com");
  assert.equal(errorOf(refused.res), "account_not_allowed");
  // Any: a verified account outside any list connects.
  const allowed = await connect({ ...BASE_ENV, GMAIL_ALLOW_ANY_ACCOUNT: "1" }, "stranger@example.com");
  assert.equal(allowed.res.headers.get("location"), `${ORIGIN}/connectors?connected=1`);
  // Unconfigured: start refuses.
  const startReq = new Request(START);
  const startJar = requestCookieJar(startReq);
  assert.equal(errorOf(startAuth(startReq, startJar, { env: BASE_ENV })), "allowlist_unconfigured");
});

// ---------- logout ----------

function logoutRequest(cookie: string, origin?: string): Request {
  const headers: Record<string, string> = { cookie };
  if (origin !== undefined) headers.origin = origin;
  return new Request(`${ORIGIN}/api/session/logout`, { method: "POST", headers });
}

test("logout requires a same-origin Origin and keeps cookies otherwise", async () => {
  const a = browserA();
  for (const origin of [undefined, "https://evil.example", "http://127.0.0.1:3000"]) {
    const req = logoutRequest(a.header(), origin);
    const jar = requestCookieJar(req);
    let revoked = 0;
    const r = await handleLogout(req, jar, CFG, { revoke: async () => (revoked++, true) });
    assert.equal(r.status, 403);
    assert.equal(revoked, 0);
    assert.equal(jar.ops.length, 0, "no cookie is touched");
  }
});

test("logout revokes the refresh token and clears every connector cookie and si_app", async () => {
  const a = browserA();
  writeTransaction(a, KEY, UID, { state: "s", nonce: "n", verifier: "v", createdAt: NOW }, false);
  a.values.set("si_github", "opaque-github-cookie");
  const req = logoutRequest(a.header(), ORIGIN);
  const jar = requestCookieJar(req);
  const revoked: string[] = [];
  const r = await handleLogout(req, jar, CFG, { revoke: async (t) => (revoked.push(t), false) });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true });
  assert.deepEqual(revoked, [REFRESH]);

  const res = applyCookies(new Response(JSON.stringify(r.body)), jar);
  const cleared = setCookies(res);
  for (const [name, path] of [
    [SESSION_COOKIE, "/"],
    [ACCESS_COOKIE, "/"],
    ["si_gmail_tx", "/api/gmail"],
    ["si_github", "/"],
    [APP_COOKIE, "/"],
  ]) {
    const c = cleared.find((x) => x.startsWith(`${name}=;`));
    assert.ok(c, `${name} cleared`);
    assert.match(c, new RegExp(`Path=${path.replace(/\//g, "\\/")};`));
    assert.match(c, /Max-Age=0/);
  }
  assert.ok(!cleared.join("\n").includes(REFRESH));
});

test("logout without a session or with broken config still clears cookies", async () => {
  const req = logoutRequest("", ORIGIN);
  const jar = requestCookieJar(req);
  const r = await handleLogout(req, jar, { error: "server_misconfigured" }, {
    revoke: async () => assert.fail("nothing to revoke"),
  });
  assert.equal(r.status, 200);
  const names = jar.ops.map((op) => op.name);
  assert.ok(names.includes(APP_COOKIE) && names.includes(SESSION_COOKIE));
  assert.ok(!names.includes("si_github"), "si_github is only cleared when present");
});

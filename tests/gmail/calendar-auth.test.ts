// Incremental Calendar authorization (Requirement 15.15).
// Fake env and fake tokens only. Network and ID-token verification are stubbed.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyCookies,
  handleCallback,
  requestCookieJar,
  startAuth,
} from "../../src/lib/gmail/oauth-flow.ts";
import { deriveKey } from "../../src/lib/gmail/cookie-crypto.ts";
import { CALENDAR_SCOPE } from "../../src/lib/gmail/oauth-checks.ts";
import {
  readAccess,
  readSession,
  toPublicStatus,
  writeSession,
} from "../../src/lib/gmail/session-core.ts";
import { REVOKE_ENDPOINT, TOKEN_ENDPOINT } from "../../src/lib/gmail/google-core.ts";
import type { GmailSession } from "../../src/lib/gmail/types.ts";
import { seedAppSession, UID } from "./app-session-helper.ts";

const CLIENT_ID = "test-client.apps.googleusercontent.com";
const SECRET = "s".repeat(40);
const KEY = deriveKey(SECRET);
const REDIRECT = "http://localhost:3000/api/gmail/callback";
const START = "http://localhost:3000/api/gmail/auth/start";
const ENV = {
  GOOGLE_CLIENT_ID: CLIENT_ID,
  GOOGLE_CLIENT_SECRET: "fake-client-secret",
  GOOGLE_REDIRECT_URI: REDIRECT,
  GMAIL_SESSION_SECRET: SECRET,
  GMAIL_ALLOWED_ACCOUNTS: "allowed@example.com,other@example.com",
};

const OPENID = "openid";
const EMAIL = "https://www.googleapis.com/auth/userinfo.email";
const GMAIL = "https://www.googleapis.com/auth/gmail.readonly";
const OLD_REFRESH = "1//OLD-REFRESH-TOKEN";
const NEW_REFRESH = "1//NEW-REFRESH-TOKEN";
const NEW_ACCESS = "ya29.NEW-ACCESS-TOKEN";
const SUB = "1234567890";
const CONNECTED_AT = 1_700_000_000_000;

function sessionCookie(overrides: Partial<GmailSession> = {}): string {
  const jar = requestCookieJar(new Request(START));
  // The session belongs to browser A's app session.
  seedAppSession(jar, KEY);
  writeSession(
    jar,
    KEY,
    UID,
    {
      v: 1,
      sub: SUB,
      email: "allowed@example.com",
      refreshToken: OLD_REFRESH,
      scopes: [OPENID, EMAIL, GMAIL],
      connectedAt: CONNECTED_AT,
      ...overrides,
    },
    false,
  );
  return jar.ops.map((op) => (op.kind === "set" ? `${op.name}=${op.value}` : "")).join("; ");
}

function cookieNamed(res: Response, name: string): string | undefined {
  return res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`));
}

function cookieValue(setCookie: string): string {
  return setCookie.slice(setCookie.indexOf("=") + 1).split(";")[0];
}

function errorOf(res: Response): string | null {
  assert.equal(res.status, 302);
  return new URL(res.headers.get("location")!).searchParams.get("error");
}

function start(url: string, cookie?: string) {
  const req = new Request(url, cookie ? { headers: { cookie } } : undefined);
  const jar = requestCookieJar(req);
  return applyCookies(startAuth(req, jar, { env: ENV }), jar);
}

function stubFetch(scope: string) {
  const calls: { url: string; body: URLSearchParams }[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: new URLSearchParams(String(init?.body ?? "")) });
    if (url === TOKEN_ENDPOINT) {
      return Response.json({
        access_token: NEW_ACCESS,
        refresh_token: NEW_REFRESH,
        id_token: "eyJFAKE.ID.TOKEN",
        expires_in: 3599,
        scope,
        token_type: "Bearer",
      });
    }
    if (url === REVOKE_ENDPOINT) return new Response(null, { status: 200 });
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  return { fetchImpl, revokes: () => calls.filter((c) => c.url === REVOKE_ENDPOINT) };
}

/** Runs start (optionally calendar mode) and the callback with the given existing session. */
async function flow(opts: {
  mode?: "calendar";
  session?: string;
  sub?: string;
  email?: string;
  scope: string;
}) {
  const startUrl = opts.mode ? `${START}?mode=calendar` : START;
  const s = start(startUrl, opts.session);
  const tx = cookieNamed(s, "si_gmail_tx");
  assert.ok(tx, "start must set a tx cookie");
  const loc = new URL(s.headers.get("location")!);
  const state = loc.searchParams.get("state")!;
  const nonce = loc.searchParams.get("nonce")!;

  const net = stubFetch(opts.scope);
  // A new app session is created by start when the browser has none.
  const app = cookieNamed(s, "si_app");
  const cookie = [`si_gmail_tx=${cookieValue(tx)}`, app ? `si_app=${cookieValue(app)}` : "", opts.session]
    .filter(Boolean)
    .join("; ");
  const req = new Request(`${REDIRECT}?state=${encodeURIComponent(state)}&code=fake-code`, {
    headers: { cookie },
  });
  const jar = requestCookieJar(req);
  const res = applyCookies(
    await handleCallback(req, jar, {
      env: ENV,
      fetchImpl: net.fetchImpl,
      verifyIdToken: async () => ({
        sub: opts.sub ?? SUB,
        email: opts.email ?? "allowed@example.com",
        email_verified: true,
        nonce,
      }),
    }),
    jar,
  );
  return { res, net };
}

function readBack(res: Response) {
  const session = cookieNamed(res, "si_gmail_session");
  const access = cookieNamed(res, "si_gmail_access");
  assert.ok(session && access, "both cookies must be rewritten");
  const jar = requestCookieJar(
    new Request(REDIRECT, {
      headers: {
        cookie: `${sessionCookie().split("; ")[0]}; si_gmail_session=${cookieValue(session)}; si_gmail_access=${cookieValue(access)}`,
      },
    }),
  );
  const s = readSession(jar, KEY, UID);
  assert.ok(s);
  return { s, a: readAccess(jar, KEY, UID, s.sub) };
}

function assertNoSessionWrites(res: Response) {
  assert.equal(cookieNamed(res, "si_gmail_session"), undefined);
  assert.equal(cookieNamed(res, "si_gmail_access"), undefined);
}

test("calendar start without a Gmail session redirects with calendar_requires_gmail", () => {
  const res = start(`${START}?mode=calendar`);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(errorOf(res), "calendar_requires_gmail");
  assert.equal(cookieNamed(res, "si_gmail_tx"), undefined);
});

test("calendar start with an expired session is refused", () => {
  const res = start(`${START}?mode=calendar`, sessionCookie({ expired: true }));
  assert.equal(errorOf(res), "calendar_requires_gmail");
});

test("calendar auth URL requests exactly openid, email, calendar.events with login_hint", () => {
  const res = start(`${START}?mode=calendar`, sessionCookie());
  const p = new URL(res.headers.get("location")!).searchParams;
  assert.deepEqual(p.get("scope")!.split(" ").sort(), [OPENID, CALENDAR_SCOPE, EMAIL].sort());
  assert.equal(p.get("include_granted_scopes"), "true");
  assert.equal(p.get("prompt"), "consent");
  assert.equal(p.get("login_hint"), "allowed@example.com");
});

test("read-mode auth URL is unchanged and has no login_hint", () => {
  const p = new URL(start(START).headers.get("location")!).searchParams;
  assert.deepEqual(p.get("scope")!.split(" ").sort(), [OPENID, GMAIL, EMAIL, "https://www.googleapis.com/auth/userinfo.profile"].sort());
  assert.equal(p.get("login_hint"), null);
});

test("calendar callback for the same account stores the returned scope union", async () => {
  const { res, net } = await flow({
    mode: "calendar",
    session: sessionCookie(),
    scope: `${OPENID} ${EMAIL} ${GMAIL} ${CALENDAR_SCOPE}`,
  });
  assert.equal(res.headers.get("location"), "http://localhost:3000/connectors?connected=1");
  assert.equal(net.revokes().length, 0);
  const { s, a } = readBack(res);
  assert.deepEqual([...s.scopes].sort(), [OPENID, EMAIL, GMAIL, CALENDAR_SCOPE].sort());
  assert.equal(s.refreshToken, NEW_REFRESH);
  assert.equal(s.connectedAt, CONNECTED_AT);
  assert.equal(a?.accessToken, NEW_ACCESS);
  assert.equal(toPublicStatus(s).calendar, true);
});

test("calendar callback for a different account is rejected without touching the session", async () => {
  const { res, net } = await flow({
    mode: "calendar",
    session: sessionCookie(),
    sub: "999",
    email: "other@example.com",
    scope: `${OPENID} ${EMAIL} ${GMAIL} ${CALENDAR_SCOPE}`,
  });
  assert.equal(errorOf(res), "account_mismatch");
  const revokes = net.revokes();
  assert.equal(revokes.length, 1);
  assert.equal(revokes[0].body.get("token"), NEW_REFRESH);
  assertNoSessionWrites(res);
});

test("calendar callback without calendar.events gives consent_denied without revoking", async () => {
  const { res, net } = await flow({
    mode: "calendar",
    session: sessionCookie(),
    scope: `${OPENID} ${EMAIL} ${GMAIL}`,
  });
  assert.equal(errorOf(res), "consent_denied");
  assert.equal(net.revokes().length, 0);
  assertNoSessionWrites(res);
});

test("calendar callback without gmail.readonly gives consent_denied without revoking", async () => {
  const { res, net } = await flow({
    mode: "calendar",
    session: sessionCookie(),
    scope: `${OPENID} ${EMAIL} ${CALENDAR_SCOPE}`,
  });
  assert.equal(errorOf(res), "consent_denied");
  assert.equal(net.revokes().length, 0);
  assertNoSessionWrites(res);
});

test("read-mode callback for a different account than the session gives account_mismatch", async () => {
  const { res, net } = await flow({
    session: sessionCookie(),
    sub: "999",
    email: "other@example.com",
    scope: `${OPENID} ${EMAIL} ${GMAIL}`,
  });
  assert.equal(errorOf(res), "account_mismatch");
  assert.equal(net.revokes().length, 1);
  assertNoSessionWrites(res);
});

test("read-mode reconnect keeps a calendar scope Google returned", async () => {
  const { res } = await flow({
    session: sessionCookie(),
    scope: `${OPENID} ${EMAIL} ${GMAIL} ${CALENDAR_SCOPE}`,
  });
  assert.equal(errorOf(res), null);
  const { s } = readBack(res);
  assert.ok(s.scopes.includes(CALENDAR_SCOPE));
});

test("public status calendar flag follows the granted scopes", () => {
  const base: GmailSession = {
    v: 1,
    sub: SUB,
    email: "allowed@example.com",
    refreshToken: OLD_REFRESH,
    scopes: [OPENID, EMAIL, GMAIL],
    connectedAt: CONNECTED_AT,
  };
  assert.equal(toPublicStatus(base).calendar, false);
  assert.equal(toPublicStatus({ ...base, scopes: [...base.scopes, CALENDAR_SCOPE] }).calendar, true);
  assert.equal(toPublicStatus(null).calendar, undefined);
});

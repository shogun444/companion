// Callback integration tests for startAuth / handleCallback.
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
import { readSession, readAccess } from "../../src/lib/gmail/session-core.ts";
import { readAppSession } from "../../src/lib/session/app-session.ts";
import { REVOKE_ENDPOINT, TOKEN_ENDPOINT } from "../../src/lib/gmail/google-core.ts";

const CLIENT_ID = "test-client.apps.googleusercontent.com";
const SECRET = "s".repeat(40);
const REDIRECT = "http://localhost:3000/api/gmail/callback";
const START = "http://localhost:3000/api/gmail/auth/start";

const ENV = {
  GOOGLE_CLIENT_ID: CLIENT_ID,
  GOOGLE_CLIENT_SECRET: "fake-client-secret",
  GOOGLE_REDIRECT_URI: REDIRECT,
  GMAIL_SESSION_SECRET: SECRET,
  GMAIL_ALLOWED_ACCOUNTS: "Allowed@Example.com",
};

const ACCESS_TOKEN = "ya29.FAKE-ACCESS-TOKEN-0123456789";
const REFRESH_TOKEN = "1//FAKE-REFRESH-TOKEN-0123456789";
const ID_TOKEN = "eyJFAKE.ID-TOKEN.0123456789";
const ALL_SCOPES =
  "openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/gmail.readonly";

type Call = { url: string; body: URLSearchParams };

function stubFetch(scope = ALL_SCOPES) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: new URLSearchParams(String(init?.body ?? "")) });
    if (url === TOKEN_ENDPOINT) {
      return Response.json({
        access_token: ACCESS_TOKEN,
        refresh_token: REFRESH_TOKEN,
        id_token: ID_TOKEN,
        expires_in: 3599,
        scope,
        token_type: "Bearer",
      });
    }
    if (url === REVOKE_ENDPOINT) return new Response(null, { status: 200 });
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  return {
    calls,
    fetchImpl,
    tokenCalls: () => calls.filter((c) => c.url === TOKEN_ENDPOINT),
    revokeCalls: () => calls.filter((c) => c.url === REVOKE_ENDPOINT),
  };
}

function verifierReturning(payload: (nonce: string) => Record<string, unknown> | null) {
  const seen: { idToken: string; audience: string }[] = [];
  let nonce = "";
  const fn = async (idToken: string, audience: string) => {
    seen.push({ idToken, audience });
    return payload(nonce);
  };
  return { fn, seen, setNonce: (n: string) => (nonce = n) };
}

function setCookies(res: Response): string[] {
  return res.headers.getSetCookie();
}

function cookieNamed(res: Response, name: string): string | undefined {
  return setCookies(res).find((c) => c.startsWith(`${name}=`));
}

function cookieValue(setCookie: string): string {
  return setCookie.slice(setCookie.indexOf("=") + 1).split(";")[0];
}

function assertNoStore(res: Response) {
  assert.equal(res.headers.get("cache-control"), "no-store");
}

function assertTxDeleted(res: Response) {
  const tx = cookieNamed(res, "si_gmail_tx");
  assert.ok(tx, "tx cookie must be deleted");
  assert.match(tx, /Path=\/api\/gmail/);
  assert.match(tx, /Max-Age=0/);
  assert.equal(cookieValue(tx), "");
}

function assertNoSessionCookies(res: Response) {
  for (const c of setCookies(res)) {
    if (c.startsWith("si_gmail_session=") || c.startsWith("si_gmail_access=")) {
      // Only deletions would be acceptable; handlers here should set nothing.
      assert.fail(`unexpected cookie: ${c.split("=")[0]}`);
    }
  }
}

function start(env: Record<string, string> = ENV, url = START) {
  const req = new Request(url);
  const jar = requestCookieJar(req);
  return applyCookies(startAuth(req, jar, { env }), jar);
}

/** Runs startAuth, then the callback with the captured tx cookie. */
async function flow(opts: {
  env?: Record<string, string>;
  callbackUrl?: (state: string) => string;
  payload?: (nonce: string) => Record<string, unknown> | null;
  scope?: string;
}) {
  const env = opts.env ?? ENV;
  const startRes = start(env);
  assertNoStore(startRes);
  const txCookie = cookieNamed(startRes, "si_gmail_tx");
  assert.ok(txCookie);
  // startAuth creates the app session that the transaction is bound to.
  const appCookie = cookieNamed(startRes, "si_app");
  assert.ok(appCookie);
  const location = new URL(startRes.headers.get("location")!);
  const state = location.searchParams.get("state")!;
  const nonce = location.searchParams.get("nonce")!;

  const net = stubFetch(opts.scope);
  const verifier = verifierReturning(
    opts.payload ??
      ((n) => ({ sub: "1234567890", email: "allowed@example.com", email_verified: true, nonce: n })),
  );
  verifier.setNonce(nonce);

  const url = opts.callbackUrl
    ? opts.callbackUrl(state)
    : `${REDIRECT}?state=${encodeURIComponent(state)}&code=fake-auth-code`;
  const req = new Request(url, {
    headers: { cookie: `si_gmail_tx=${cookieValue(txCookie)}; si_app=${cookieValue(appCookie)}` },
  });
  const jar = requestCookieJar(req);
  const res = applyCookies(
    await handleCallback(req, jar, { env, fetchImpl: net.fetchImpl, verifyIdToken: verifier.fn }),
    jar,
  );
  assertNoStore(res);
  return { res, net, verifier, state, nonce, location, appCookie: cookieValue(appCookie) };
}

function errorOf(res: Response): string | null {
  assert.equal(res.status, 302);
  return new URL(res.headers.get("location")!, "http://x").searchParams.get("error");
}

test("start on 127.0.0.1 redirects to the canonical origin without cookies", () => {
  const res = start(ENV, "http://127.0.0.1:3000/api/gmail/auth/start");
  assert.equal(res.status, 302);
  assertNoStore(res);
  assert.equal(res.headers.get("location"), START);
  assert.deepEqual(setCookies(res), []);
});

test("start sets the tx cookie with the expected attributes", () => {
  const res = start();
  assert.equal(res.status, 302);
  assertNoStore(res);
  const tx = cookieNamed(res, "si_gmail_tx");
  assert.ok(tx);
  assert.match(tx, /; HttpOnly/);
  assert.match(tx, /; SameSite=Lax/);
  assert.match(tx, /; Path=\/api\/gmail(;|$)/);
  assert.match(tx, /; Max-Age=600(;|$)/);
  assert.doesNotMatch(tx, /Secure/);
  const loc = new URL(res.headers.get("location")!);
  assert.equal(loc.origin + loc.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(loc.searchParams.get("redirect_uri"), REDIRECT);
});

test("state mismatch is rejected before any token request", async () => {
  const { res, net } = await flow({
    callbackUrl: () => `${REDIRECT}?state=wrong-state&code=fake-auth-code`,
  });
  assert.equal(errorOf(res), "state_mismatch");
  assert.equal(net.calls.length, 0);
  assertNoSessionCookies(res);
  assertTxDeleted(res);
});

test("redirect mismatch on another host or path is rejected", async () => {
  for (const base of [
    "http://127.0.0.1:3000/api/gmail/callback",
    "http://localhost:3000/api/gmail/other",
  ]) {
    const { res, net } = await flow({
      callbackUrl: (s) => `${base}?state=${encodeURIComponent(s)}&code=fake-auth-code`,
    });
    assert.equal(errorOf(res), "redirect_mismatch", base);
    assert.equal(net.calls.length, 0);
    assertNoSessionCookies(res);
    assertTxDeleted(res);
  }
});

test("Google error parameter maps to consent_denied", async () => {
  const { res, net } = await flow({
    callbackUrl: (s) => `${REDIRECT}?error=access_denied&state=${encodeURIComponent(s)}`,
  });
  assert.equal(errorOf(res), "consent_denied");
  assert.equal(net.calls.length, 0);
  assertNoSessionCookies(res);
  assertTxDeleted(res);
});

test("rejected ID token gives identity_invalid and revokes", async () => {
  const { res, net, verifier } = await flow({ payload: () => null });
  assert.equal(errorOf(res), "identity_invalid");
  assert.deepEqual(verifier.seen, [{ idToken: ID_TOKEN, audience: CLIENT_ID }]);
  assert.equal(net.revokeCalls().length, 1);
  assertNoSessionCookies(res);
  assertTxDeleted(res);
});

test("nonce mismatch gives identity_invalid", async () => {
  const { res, net } = await flow({
    payload: () => ({ sub: "1", email: "allowed@example.com", email_verified: true, nonce: "other" }),
  });
  assert.equal(errorOf(res), "identity_invalid");
  assert.equal(net.revokeCalls().length, 1);
  assertNoSessionCookies(res);
});

test("non-allowlisted account is rejected and its refresh token revoked", async () => {
  const { res, net } = await flow({
    payload: (n) => ({ sub: "2", email: "intruder@example.com", email_verified: true, nonce: n }),
  });
  assert.equal(errorOf(res), "account_not_allowed");
  assert.doesNotMatch(res.headers.get("location")!, /intruder/);
  const revokes = net.revokeCalls();
  assert.equal(revokes.length, 1);
  assert.equal(revokes[0].body.get("token"), REFRESH_TOKEN);
  assertNoSessionCookies(res);
  assertTxDeleted(res);
});

test("standalone wildcard accepts verified accounts and still rejects unverified identities", async () => {
  const env = { ...ENV, GMAIL_ALLOWED_ACCOUNTS: " * " };
  for (const verified of [true, false]) {
    const { res } = await flow({
      env,
      payload: (nonce) => ({ sub: "42", email: "new@example.org", email_verified: verified, nonce }),
    });
    if (verified) assert.ok(cookieNamed(res, "si_gmail_session"));
    else {
      assert.equal(errorOf(res), "identity_invalid");
      assertNoSessionCookies(res);
    }
  }
});

test("allowlist comparison is case-insensitive", async () => {
  const { res, net } = await flow({
    payload: (n) => ({ sub: "3", email: "ALLOWED@example.com", email_verified: true, nonce: n }),
  });
  assert.equal(res.headers.get("location"), "http://localhost:3000/connectors?connected=1");
  assert.equal(net.revokeCalls().length, 0);
  assert.ok(cookieNamed(res, "si_gmail_session"));
});

test("empty allowlist and short secret refuse start and callback", async () => {
  const cases: [Record<string, string>, string][] = [
    [{ ...ENV, GMAIL_ALLOWED_ACCOUNTS: " , " }, "allowlist_unconfigured"],
    [{ ...ENV, GMAIL_SESSION_SECRET: "short-secret" }, "server_misconfigured"],
  ];
  for (const [env, code] of cases) {
    const s = start(env);
    assertNoStore(s);
    assert.equal(errorOf(s), code);
    assert.equal(cookieNamed(s, "si_gmail_tx"), undefined);

    const net = stubFetch();
    const req = new Request(`${REDIRECT}?state=a&code=b`, { headers: { cookie: "si_gmail_tx=abc" } });
    const jar = requestCookieJar(req);
    const res = applyCookies(
      await handleCallback(req, jar, {
        env,
        fetchImpl: net.fetchImpl,
        verifyIdToken: async () => assert.fail("verifier must not run"),
      }),
      jar,
    );
    assertNoStore(res);
    assert.equal(errorOf(res), code);
    assert.equal(net.calls.length, 0);
    assertNoSessionCookies(res);
    assertTxDeleted(res);
  }
});

test("successful connect sets encrypted session and access cookies", async () => {
  const { res, net, location, appCookie } = await flow({});
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "http://localhost:3000/connectors?connected=1");
  assertTxDeleted(res);

  const tokenCalls = net.tokenCalls();
  assert.equal(tokenCalls.length, 1);
  const body = tokenCalls[0].body;
  assert.equal(body.get("redirect_uri"), REDIRECT);
  assert.equal(body.get("grant_type"), "authorization_code");
  assert.equal(body.get("code"), "fake-auth-code");
  const verifier = body.get("code_verifier");
  assert.ok(verifier && verifier.length >= 43);
  // The verifier must be the one whose S256 challenge was sent to Google.
  const { createHash } = await import("node:crypto");
  assert.equal(
    createHash("sha256").update(verifier).digest("base64url"),
    location.searchParams.get("code_challenge"),
  );
  assert.equal(net.revokeCalls().length, 0);

  const session = cookieNamed(res, "si_gmail_session");
  const access = cookieNamed(res, "si_gmail_access");
  assert.ok(session && access);
  for (const c of [session, access]) {
    assert.match(c, /; HttpOnly/);
    assert.match(c, /; SameSite=Lax/);
    assert.match(c, /; Path=\/(;|$)/);
    assert.doesNotMatch(c, /Secure/);
  }

  const exposed = [res.headers.get("location")!, ...setCookies(res)].join("\n");
  for (const secret of [ACCESS_TOKEN, REFRESH_TOKEN, ID_TOKEN, "fake-client-secret", SECRET]) {
    assert.ok(!exposed.includes(secret), "raw secret leaked");
  }

  const key = deriveKey(SECRET);
  const jar = requestCookieJar(
    new Request(REDIRECT, {
      headers: {
        cookie: `si_app=${appCookie}; si_gmail_session=${cookieValue(session)}; si_gmail_access=${cookieValue(access)}`,
      },
    }),
  );
  const uid = readAppSession(jar, key);
  assert.ok(uid);
  const s = readSession(jar, key, uid);
  assert.ok(s);
  assert.equal(s.email, "allowed@example.com");
  assert.equal(s.refreshToken, REFRESH_TOKEN);
  assert.ok(!("idToken" in s));
  assert.ok(!JSON.stringify(s).includes(ID_TOKEN));
  const a = readAccess(jar, key, uid, s.sub);
  assert.ok(a);
  assert.equal(a.accessToken, ACCESS_TOKEN);
});

test("missing gmail.readonly scope gives consent_denied and revokes", async () => {
  const { res, net } = await flow({
    scope: "openid https://www.googleapis.com/auth/userinfo.email",
  });
  assert.equal(errorOf(res), "consent_denied");
  assert.equal(net.revokeCalls().length, 1);
  assertNoSessionCookies(res);
  assertTxDeleted(res);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { deriveKey } from "../../src/lib/gmail/cookie-crypto.ts";
import {
  ACCESS_COOKIE,
  SESSION_COOKIE,
  TX_COOKIE,
  clearAll,
  getAccessToken,
  readAccess,
  readSession,
  readTransaction,
  sameOrigin,
  toPublicStatus,
  writeAccess,
  writeSession,
  writeTransaction,
  type CookieJar,
  type CookieOpts,
  type RefreshFn,
} from "../../src/lib/gmail/session-core.ts";
import type { AccessState, GmailSession } from "../../src/lib/gmail/types.ts";

// Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.6, 5.8, 5.9, 5.10, 5.12
// Fake values only.

const KEY = deriveKey("fake-session-secret-0123456789-abcdefgh");
const CFG = { clientId: "fake-client.apps.example", clientSecret: "fake-client-secret" };
const NOW = 1_700_000_000_000;
const UID = "uid-browser-A_00000000"; // app session uid that owns the connector cookies

interface Stored {
  value: string;
  opts: CookieOpts;
}

class MemoryJar implements CookieJar {
  store = new Map<string, Stored>();
  deleted: { name: string; path: string }[] = [];
  get(name: string) {
    const c = this.store.get(name);
    return c ? { value: c.value } : undefined;
  }
  set(name: string, value: string, opts: CookieOpts) {
    this.store.set(name, { value, opts });
  }
  delete(opts: { name: string; path: string }) {
    this.deleted.push(opts);
    this.store.delete(opts.name);
  }
}

function session(over: Partial<GmailSession> = {}): GmailSession {
  return {
    v: 1,
    sub: "111222333444555666777",
    email: "demo@example.com",
    refreshToken: "1//fake-refresh-token-value",
    scopes: ["openid", "https://www.googleapis.com/auth/gmail.readonly"],
    connectedAt: NOW - 1000,
    ...over,
  };
}

function access(over: Partial<AccessState> = {}): AccessState {
  return {
    v: 1,
    sub: "111222333444555666777",
    accessToken: "ya29.fake-access-token-value",
    expiresAt: NOW + 3600_000,
    ...over,
  };
}

function serializeSetCookie(name: string, s: Stored): string {
  const parts = [`${name}=${s.value}`, `Path=${s.opts.path}`, `Max-Age=${s.opts.maxAge}`];
  if (s.opts.httpOnly) parts.push("HttpOnly");
  parts.push("SameSite=Lax");
  if (s.opts.secure) parts.push("Secure");
  return parts.join("; ");
}

test("session round trip uses HttpOnly, SameSite=Lax, Path=/, 30-day Max-Age", () => {
  const jar = new MemoryJar();
  writeSession(jar, KEY, UID, session(), true);
  const c = jar.store.get(SESSION_COOKIE)!;
  assert.deepEqual(c.opts, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: true,
    maxAge: 30 * 24 * 60 * 60,
  });
  assert.deepEqual(readSession(jar, KEY, UID), session());
});

test("writeSession never persists extra fields such as an ID token", () => {
  const jar = new MemoryJar();
  const withIdToken = { ...session(), idToken: "eyJ.fake-id-token" } as GmailSession;
  writeSession(jar, KEY, UID, withIdToken, false);
  const read = readSession(jar, KEY, UID) as unknown as Record<string, unknown>;
  assert.equal("idToken" in read, false);
});

test("tampered session cookie is deleted and returns null", () => {
  const jar = new MemoryJar();
  writeSession(jar, KEY, UID, session(), false);
  const c = jar.store.get(SESSION_COOKIE)!;
  const flipped = (c.value[5] === "A" ? "B" : "A");
  c.value = c.value.slice(0, 5) + flipped + c.value.slice(6);
  assert.equal(readSession(jar, KEY, UID), null);
  assert.equal(jar.store.has(SESSION_COOKIE), false);
  assert.deepEqual(jar.deleted, [{ name: SESSION_COOKIE, path: "/" }]);
});

test("a sealed access cookie placed under the session name is rejected (AAD binding)", () => {
  const jar = new MemoryJar();
  writeAccess(jar, KEY, UID, access(), false, NOW);
  jar.store.set(SESSION_COOKIE, jar.store.get(ACCESS_COOKIE)!);
  assert.equal(readSession(jar, KEY, UID), null);
  assert.equal(jar.store.has(SESSION_COOKIE), false);
});

test("access cookie with mismatched sub is ignored", () => {
  const jar = new MemoryJar();
  writeAccess(jar, KEY, UID, access({ sub: "999" }), false, NOW);
  assert.equal(readAccess(jar, KEY, UID, "111222333444555666777"), null);
  assert.deepEqual(readAccess(jar, KEY, UID, "999"), access({ sub: "999" }));
});

test("writeAccess Max-Age follows token lifetime with a 60s floor", () => {
  const jar = new MemoryJar();
  writeAccess(jar, KEY, UID, access({ expiresAt: NOW + 3599_500 }), false, NOW);
  assert.equal(jar.store.get(ACCESS_COOKIE)!.opts.maxAge, 3599);
  writeAccess(jar, KEY, UID, access({ expiresAt: NOW + 5_000 }), false, NOW);
  assert.equal(jar.store.get(ACCESS_COOKIE)!.opts.maxAge, 60);
});

test("transaction cookie uses /api/gmail path and expires after 10 minutes", () => {
  const jar = new MemoryJar();
  const tx = { state: "s", nonce: "n", verifier: "v", createdAt: NOW };
  writeTransaction(jar, KEY, UID, tx, false);
  const c = jar.store.get(TX_COOKIE)!;
  assert.equal(c.opts.path, "/api/gmail");
  assert.equal(c.opts.maxAge, 600);
  assert.deepEqual(readTransaction(jar, KEY, UID, NOW + 599_000), tx);
  assert.equal(readTransaction(jar, KEY, UID, NOW + 600_001), null);
});

test("clearAll deletes session, access, and transaction cookies with their paths", () => {
  const jar = new MemoryJar();
  clearAll(jar);
  assert.deepEqual(jar.deleted, [
    { name: SESSION_COOKIE, path: "/" },
    { name: ACCESS_COOKIE, path: "/" },
    { name: TX_COOKIE, path: "/api/gmail" },
  ]);
});

test("toPublicStatus exposes only whitelisted keys and no token values", () => {
  const s = session();
  const cases = [
    toPublicStatus(s),
    toPublicStatus(s, "state_mismatch"),
    toPublicStatus({ ...s, expired: true }),
    toPublicStatus(null, "account_not_allowed"),
    toPublicStatus(null),
  ];
  const allowed = new Set(["state", "email", "connectedAt", "scopes", "calendar", "canSend", "error"]);
  for (const status of cases) {
    const json = JSON.stringify(status);
    assert.equal(json.includes(s.refreshToken), false);
    assert.equal(json.includes(access().accessToken), false);
    assert.equal(json.includes(s.sub), false);
    for (const k of Object.keys(status)) assert.ok(allowed.has(k), `unexpected key ${k}`);
  }
  assert.equal(cases[0].state, "connected");
  assert.equal(cases[1].state, "connected");
  assert.equal(cases[1].error, undefined);
  assert.equal(cases[2].state, "expired");
  assert.deepEqual(cases[3], { state: "error", error: "account_not_allowed" });
  assert.deepEqual(cases[4], { state: "disconnected" });
});

test("sameOrigin requires an exact Origin header", () => {
  const origin = "http://localhost:3000";
  const req = (h?: string) =>
    new Request("http://localhost:3000/api/gmail/disconnect", {
      method: "POST",
      headers: h ? { origin: h } : {},
    });
  assert.equal(sameOrigin(req(origin), origin), true);
  assert.equal(sameOrigin(req("http://127.0.0.1:3000"), origin), false);
  assert.equal(sameOrigin(req("https://evil.example"), origin), false);
  assert.equal(sameOrigin(req(), origin), false);
});

test("getAccessToken: disconnected without session, expired with expired session", async () => {
  const refresh: RefreshFn = async () => assert.fail("refresh must not be called");
  assert.deepEqual(
    await getAccessToken(new MemoryJar(), KEY, UID, CFG, { refresh, now: NOW, secure: false }),
    { state: "disconnected" },
  );
  const jar = new MemoryJar();
  writeSession(jar, KEY, UID, session({ expired: true }), false);
  assert.deepEqual(await getAccessToken(jar, KEY, UID, CFG, { refresh, now: NOW, secure: false }), {
    state: "expired",
  });
});

test("getAccessToken returns a valid access cookie without refreshing", async () => {
  const jar = new MemoryJar();
  writeSession(jar, KEY, UID, session(), false);
  writeAccess(jar, KEY, UID, access(), false, NOW);
  const refresh: RefreshFn = async () => assert.fail("refresh must not be called");
  const r = await getAccessToken(jar, KEY, UID, CFG, { refresh, now: NOW, secure: false });
  assert.ok("token" in r);
  assert.equal(r.token, access().accessToken);
});

test("getAccessToken refreshes near expiry and rewrites the access cookie", async () => {
  const jar = new MemoryJar();
  writeSession(jar, KEY, UID, session(), false);
  writeAccess(jar, KEY, UID, access({ expiresAt: NOW + 30_000 }), false, NOW);
  let calls = 0;
  const refresh: RefreshFn = async (args) => {
    calls++;
    assert.equal(args.refreshToken, session().refreshToken);
    assert.equal(args.clientId, CFG.clientId);
    return { ok: true, accessToken: "ya29.fake-new-access", expiresAt: NOW + 3600_000 };
  };
  const r = await getAccessToken(jar, KEY, UID, CFG, { refresh, now: NOW, secure: true });
  assert.equal(calls, 1);
  assert.ok("token" in r);
  assert.equal(r.token, "ya29.fake-new-access");
  const rewritten = readAccess(jar, KEY, UID, session().sub);
  assert.equal(rewritten?.accessToken, "ya29.fake-new-access");
  assert.equal(jar.store.get(ACCESS_COOKIE)!.opts.secure, true);
});

test("getAccessToken on invalid_grant marks session expired and drops access cookie", async () => {
  const jar = new MemoryJar();
  writeSession(jar, KEY, UID, session(), false);
  const refresh: RefreshFn = async () => ({ ok: false, invalidGrant: true });
  const r = await getAccessToken(jar, KEY, UID, CFG, { refresh, now: NOW, secure: false });
  assert.deepEqual(r, { state: "expired" });
  assert.equal(readSession(jar, KEY, UID)?.expired, true);
  assert.equal(jar.store.has(ACCESS_COOKIE), false);
  assert.equal(toPublicStatus(readSession(jar, KEY, UID)).state, "expired");
});

test("refresh replaces stale Calendar scope when Google returns the effective scopes", async () => {
  const jar = new MemoryJar();
  const gmailScope = "https://www.googleapis.com/auth/gmail.readonly";
  const calendarScope = "https://www.googleapis.com/auth/calendar.events";
  writeSession(jar, KEY, UID, session({ scopes: [gmailScope, calendarScope] }), false);
  const refresh: RefreshFn = async () => ({
    ok: true,
    accessToken: "ya29.fake-new-access",
    expiresAt: NOW + 3600_000,
    scopes: [gmailScope],
  });
  const result = await getAccessToken(jar, KEY, UID, CFG, { refresh, now: NOW, secure: false });
  assert.ok("token" in result);
  assert.deepEqual(result.session.scopes, [gmailScope]);
  assert.deepEqual(readSession(jar, KEY, UID)?.scopes, [gmailScope]);
});

test("getAccessToken throws refresh_failed on other errors without token data", async () => {
  const jar = new MemoryJar();
  writeSession(jar, KEY, UID, session(), false);
  const refresh: RefreshFn = async () => ({ ok: false, error: "server_error" });
  await assert.rejects(
    getAccessToken(jar, KEY, UID, CFG, { refresh, now: NOW, secure: false }),
    (err: Error) => err.message === "refresh_failed",
  );
});

test("worst-case Set-Cookie headers stay within 4,000 bytes", (t) => {
  const jar = new MemoryJar();
  const sub = "1".repeat(21);
  const email = `${"a".repeat(64)}@${"b".repeat(185)}.com`; // 254 chars
  assert.equal(email.length, 254);
  writeSession(
    jar,
    KEY,
    UID,
    {
      v: 1,
      sub,
      email,
      refreshToken: "r".repeat(512),
      scopes: [
        "openid",
        "https://www.googleapis.com/auth/userinfo.email",
        "https://www.googleapis.com/auth/gmail.readonly",
      ],
      connectedAt: NOW,
    },
    true,
  );
  writeAccess(jar, KEY, UID, { v: 1, sub, accessToken: "a".repeat(2048), expiresAt: NOW + 3600_000 }, true, NOW);

  for (const name of [SESSION_COOKIE, ACCESS_COOKIE]) {
    const header = serializeSetCookie(name, jar.store.get(name)!);
    const bytes = Buffer.byteLength(header, "utf8");
    t.diagnostic(`${name} Set-Cookie: ${bytes} bytes`);
    assert.ok(bytes <= 4000, `${name} is ${bytes} bytes`);
  }
});

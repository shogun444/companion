import { test } from "node:test";
import assert from "node:assert/strict";
import { deriveKey } from "../../src/lib/gmail/cookie-crypto.ts";
import type { GmailConfig } from "../../src/lib/gmail/config.ts";
import {
  ACCESS_COOKIE,
  SESSION_COOKIE,
  TX_COOKIE,
  writeAccess,
  writeSession,
  writeTransaction,
  type CookieJar,
  type CookieOpts,
} from "../../src/lib/gmail/session-core.ts";
import { handleDisconnect, handleStatus } from "../../src/lib/gmail/status-core.ts";
import type { GmailSession } from "../../src/lib/gmail/types.ts";
import { seedAppSession, UID } from "./app-session-helper.ts";

// Validates: Requirements 2.1, 2.4, 2.5, 2.8, 5.6, 5.12
// Fake values only.

const SECRET = "fake-session-secret-0123456789-abcdefgh";
const KEY = deriveKey(SECRET);
const ORIGIN = "http://localhost:3000";
const CFG: GmailConfig = {
  clientId: "fake-client.apps.example",
  clientSecret: "fake-client-secret",
  redirectUri: new URL(`${ORIGIN}/api/gmail/callback`),
  appOrigin: ORIGIN,
  sessionSecret: SECRET,
  allowlist: ["demo@example.com"],
};
const REFRESH = "fake-refresh-token-value";
const ACCESS = "fake-access-token-value";
const NOW = Date.now();

class MemoryJar implements CookieJar {
  store = new Map<string, { value: string; opts: CookieOpts }>();
  deleted: string[] = [];
  get(name: string) {
    const c = this.store.get(name);
    return c ? { value: c.value } : undefined;
  }
  set(name: string, value: string, opts: CookieOpts) {
    this.store.set(name, { value, opts });
  }
  delete(opts: { name: string; path: string }) {
    this.deleted.push(opts.name);
    this.store.delete(opts.name);
  }
}

function session(extra: Partial<GmailSession> = {}): GmailSession {
  return {
    v: 1,
    sub: "1234",
    email: "demo@example.com",
    refreshToken: REFRESH,
    scopes: ["openid", "https://www.googleapis.com/auth/gmail.readonly"],
    connectedAt: NOW,
    ...extra,
  };
}

function connectedJar(extra: Partial<GmailSession> = {}): MemoryJar {
  const jar = new MemoryJar();
  seedAppSession(jar, KEY);
  writeSession(jar, KEY, UID, session(extra), false);
  writeAccess(jar, KEY, UID, { v: 1, sub: "1234", accessToken: ACCESS, expiresAt: NOW + 3_600_000 }, false, NOW);
  writeTransaction(jar, KEY, UID, { state: "s", nonce: "n", verifier: "v", createdAt: NOW }, false);
  return jar;
}

function post(origin?: string): Request {
  const headers: Record<string, string> = {};
  if (origin !== undefined) headers.origin = origin;
  return new Request(`${ORIGIN}/api/gmail/disconnect`, { method: "POST", headers });
}

const STATUS_URL = new URL(`${ORIGIN}/api/gmail/status`);

test("disconnect rejects a wrong or missing Origin with 403 and keeps cookies", async () => {
  for (const origin of [undefined, "", "http://evil.example", "http://127.0.0.1:3000"]) {
    const jar = connectedJar();
    let revoked = 0;
    const res = await handleDisconnect(post(origin), jar, CFG, {
      revoke: async () => {
        revoked++;
        return true;
      },
    });
    assert.equal(res.status, 403);
    assert.deepEqual(res.body, {
      error: { code: "forbidden_origin", message: "Cross-origin request rejected." },
    });
    assert.equal(revoked, 0);
    assert.deepEqual(jar.deleted, []);
    assert.ok(jar.store.has(SESSION_COOKIE) && jar.store.has(ACCESS_COOKIE));
  }
});

test("disconnect revokes the refresh token and clears all three cookies", async () => {
  const jar = connectedJar();
  const revoked: string[] = [];
  const res = await handleDisconnect(post(ORIGIN), jar, CFG, {
    revoke: async (t) => {
      revoked.push(t);
      return false; // best effort: failure still disconnects
    },
  });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { state: "disconnected" });
  assert.deepEqual(revoked, [REFRESH]);
  for (const name of [SESSION_COOKIE, ACCESS_COOKIE, TX_COOKIE]) {
    assert.ok(jar.deleted.includes(name), `${name} deleted`);
  }
  // Disconnect keeps the browser's app session; Logout removes it.
  assert.deepEqual([...jar.store.keys()], ["si_app"]);
  assert.ok(!JSON.stringify(res.body).includes(REFRESH));
});

test("disconnect with broken config still clears cookies", async () => {
  const jar = connectedJar();
  const res = await handleDisconnect(post(ORIGIN), jar, { error: "server_misconfigured" }, {
    revoke: async () => true,
  });
  assert.equal(res.status, 200);
  assert.deepEqual([...jar.store.keys()], ["si_app"]);
});

test("status returns only whitelisted keys and no token values", () => {
  const res = handleStatus(STATUS_URL, connectedJar(), CFG);
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(res.body).sort(), ["calendar", "canSend", "connectedAt", "email", "scopes", "state"]);
  assert.equal(res.body.state, "connected");
  assert.equal(res.body.email, "demo@example.com");
  const json = JSON.stringify(res.body);
  assert.ok(!json.includes(REFRESH) && !json.includes(ACCESS) && !json.includes(SECRET));

  const expired = handleStatus(STATUS_URL, connectedJar({ expired: true }), CFG);
  assert.equal(expired.body.state, "expired");
  assert.ok(!JSON.stringify(expired.body).includes(REFRESH));
});

test("status exposes the connected account's stored profile photo", () => {
  const picture = "https://lh3.googleusercontent.com/a/profile";
  const result = handleStatus(STATUS_URL, connectedJar({ picture }), CFG);
  assert.equal(result.body.picture, picture);
  assert.equal(result.body.email, "demo@example.com");
});

test("status echoes only known error codes", () => {
  const known = new URL(`${STATUS_URL}?error=account_not_allowed`);
  assert.deepEqual(handleStatus(known, new MemoryJar(), CFG).body, {
    state: "error",
    error: "account_not_allowed",
  });
  for (const bad of ["<script>", "toString", "__proto__", ""]) {
    const url = new URL(STATUS_URL);
    url.searchParams.set("error", bad);
    assert.deepEqual(handleStatus(url, new MemoryJar(), CFG).body, { state: "disconnected" });
  }
});

test("status reports config errors and deletes a tampered session cookie", () => {
  assert.deepEqual(handleStatus(STATUS_URL, new MemoryJar(), { error: "allowlist_unconfigured" }), {
    status: 200,
    body: { state: "error", error: "allowlist_unconfigured" },
  });

  const jar = new MemoryJar();
  jar.set(SESSION_COOKIE, "tampered-value", { httpOnly: true, sameSite: "lax", path: "/", secure: false, maxAge: 60 });
  assert.deepEqual(handleStatus(STATUS_URL, jar, CFG).body, { state: "disconnected" });
  assert.ok(jar.deleted.includes(SESSION_COOKIE));
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ALL_SCOPES,
  READ_SCOPES,
  buildAuthUrl,
  checkIdentity,
  createTransaction,
  isAllowed,
  isValidPageToken,
  isValidThreadId,
  matchesRedirectUri,
  needsRefresh,
  parseList,
  statesMatch,
} from "../../src/lib/gmail/oauth-checks.ts";

// Validates: Requirements 3.2, 3.5, 3.7, 4.2, 4.4, 4.5, 5.1, 5.4, 5.6, 5.8
// Fake values only. Cookie crypto, cookie size, and public status are covered
// in cookie-crypto.test.ts and session-core.test.ts.

const REDIRECT = new URL("http://localhost:3000/api/gmail/callback");
const CFG = { clientId: "fake-client-id.apps.example", redirectUri: REDIRECT };

test("statesMatch: equal, different, length, empty, and non-string inputs", () => {
  const a = "fake-state-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
  assert.equal(statesMatch(a, a), true);
  assert.equal(statesMatch(a, a.slice(0, -1) + "B"), false);
  assert.equal(statesMatch(a, a + "A"), false);
  assert.equal(statesMatch(a, a.slice(0, -1)), false);
  assert.equal(statesMatch("", ""), false);
  assert.equal(statesMatch(a, ""), false);
  for (const bad of [undefined, null, 42, {}, [a]]) {
    assert.equal(statesMatch(bad, a), false);
    assert.equal(statesMatch(a, bad), false);
  }
});

test("matchesRedirectUri: only exact origin and path match", () => {
  const ok = (u: string) => matchesRedirectUri(new URL(u), REDIRECT);
  assert.equal(ok("http://localhost:3000/api/gmail/callback"), true);
  assert.equal(ok("http://localhost:3000/api/gmail/callback?code=x&state=y"), true);
  assert.equal(ok("http://localhost:3001/api/gmail/callback"), false);
  assert.equal(ok("http://127.0.0.1:3000/api/gmail/callback"), false);
  assert.equal(ok("https://localhost:3000/api/gmail/callback"), false);
  assert.equal(ok("http://localhost:3000/api/gmail/other"), false);
  assert.equal(ok("http://localhost:3000/api/gmail/callback/"), false);
});

test("buildAuthUrl: read-only scopes, PKCE S256, and exact parameters", () => {
  const tx = createTransaction();
  const url = buildAuthUrl(tx, CFG);
  const p = url.searchParams;
  assert.equal(url.protocol, "https:");
  assert.equal(url.host, "accounts.google.com");
  assert.equal(url.pathname, "/o/oauth2/v2/auth");

  const scopes = p.get("scope")!.split(" ");
  assert.deepEqual([...scopes].sort(), [...READ_SCOPES].sort());
  assert.equal(scopes.length, 4);
  assert.deepEqual([...READ_SCOPES].sort(), [
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/userinfo.email",
    "https://www.googleapis.com/auth/userinfo.profile",
    "openid",
  ]);
  assert.equal(/gmail\.(send|modify|compose)|mail\.google\.com/.test(p.get("scope")!), false);

  assert.equal(p.get("client_id"), CFG.clientId);
  assert.equal(p.get("redirect_uri"), "http://localhost:3000/api/gmail/callback");
  assert.equal(p.get("response_type"), "code");
  assert.equal(p.get("access_type"), "offline");
  assert.equal(p.get("prompt"), "consent");
  assert.equal(p.get("state"), tx.state);
  assert.equal(p.get("nonce"), tx.nonce);
  assert.equal(p.get("code_challenge_method"), "S256");
  const expected = createHash("sha256").update(tx.verifier).digest("base64url");
  assert.equal(p.get("code_challenge"), expected);
  assert.equal(p.has("code_verifier"), false);
  assert.equal(url.toString().includes(tx.verifier), false);
});

test("buildAuthUrl: mode=all includes read, send, and calendar scopes in one consent screen", () => {
  const tx = createTransaction(1, "all");
  const url = buildAuthUrl(tx, CFG);
  const scopes = url.searchParams.get("scope")!.split(" ");
  assert.deepEqual([...scopes].sort(), [...ALL_SCOPES].sort());
  assert.equal(scopes.includes("https://www.googleapis.com/auth/gmail.readonly"), true);
  assert.equal(scopes.includes("https://www.googleapis.com/auth/gmail.send"), true);
  assert.equal(scopes.includes("https://www.googleapis.com/auth/calendar.events"), true);
});

test("createTransaction: distinct base64url values of at least 43 chars", () => {
  const a = createTransaction(1);
  const b = createTransaction(1);
  assert.equal(a.createdAt, 1);
  const values = [a.state, a.nonce, a.verifier, b.state, b.nonce, b.verifier];
  assert.equal(new Set(values).size, values.length);
  for (const v of values) {
    assert.match(v, /^[A-Za-z0-9_-]{43,}$/);
  }
});

test("parseList/isAllowed: normalized exact matching only", () => {
  const list = parseList("  Test@Gmail.com , ,other@example.com,");
  assert.deepEqual(list, ["test@gmail.com", "other@example.com"]);
  assert.equal(isAllowed("test@gmail.com", list), true);
  assert.equal(isAllowed("  TEST@GMAIL.COM ", list), true);
  assert.equal(isAllowed("evil-test@gmail.com", list), false);
  assert.equal(isAllowed("test@gmail.com.evil.com", list), false);
  assert.equal(isAllowed("est@gmail.com", list), false);
  assert.equal(isAllowed("", list), false);

  assert.deepEqual(parseList(undefined), []);
  assert.deepEqual(parseList(""), []);
  assert.deepEqual(parseList(" , , "), []);
  assert.equal(isAllowed("test@gmail.com", []), false);
  assert.equal(isAllowed("test@gmail.com", parseList(" , ")), false);
});

test("checkIdentity: requires nonce match, verified email, sub, and email", () => {
  const nonce = "fake-nonce-value-0123456789";
  const good = { sub: "123", email: " Test@Gmail.COM ", email_verified: true, nonce };
  assert.deepEqual(checkIdentity(good, nonce), { sub: "123", email: "test@gmail.com" });
  assert.equal(checkIdentity({ ...good, nonce: "other-nonce" }, nonce), null);
  assert.equal(checkIdentity({ ...good, nonce: undefined }, nonce), null);
  assert.equal(checkIdentity({ ...good, email_verified: false }, nonce), null);
  assert.equal(checkIdentity({ ...good, email_verified: "true" }, nonce), null);
  assert.equal(checkIdentity({ ...good, email_verified: undefined }, nonce), null);
  assert.equal(checkIdentity({ ...good, email: undefined }, nonce), null);
  assert.equal(checkIdentity({ ...good, email: "  " }, nonce), null);
  assert.equal(checkIdentity({ ...good, sub: undefined }, nonce), null);
  assert.equal(checkIdentity({ ...good, sub: "" }, nonce), null);
  assert.equal(checkIdentity(undefined, nonce), null);
});

test("needsRefresh: refreshes within 60 seconds of expiry", () => {
  const now = 1_700_000_000_000;
  assert.equal(needsRefresh(now + 60_001, now), false);
  assert.equal(needsRefresh(now + 60_000, now), true);
  assert.equal(needsRefresh(now, now), true);
  assert.equal(needsRefresh(now - 1, now), true);
});

test("isValidThreadId / isValidPageToken boundaries", () => {
  assert.equal(isValidThreadId("18c2f0a1b2c3d4e5"), true);
  assert.equal(isValidThreadId("a".repeat(64)), true);
  assert.equal(isValidThreadId("a".repeat(65)), false);
  for (const bad of ["", "../etc", "..%2F", "a/b", "a b", "a.b", "a?x=1", undefined, 5]) {
    assert.equal(isValidThreadId(bad), false, String(bad));
  }
  assert.equal(isValidPageToken("a".repeat(256)), true);
  assert.equal(isValidPageToken("a".repeat(257)), false);
  for (const bad of ["", "../", "tok&x=1", "tok=", null]) {
    assert.equal(isValidPageToken(bad), false, String(bad));
  }
});

test("static: Gmail lib sources avoid localStorage, raw HTML, and module-level token state", () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), "../../src/lib/gmail");
  const files = readdirSync(dir).filter((f) => f.endsWith(".ts"));
  assert.ok(files.length > 0);
  for (const f of files) {
    const src = readFileSync(join(dir, f), "utf8");
    assert.equal(src.includes("localStorage"), false, `${f} uses localStorage`);
    assert.equal(src.includes("dangerouslySetInnerHTML"), false, `${f} uses dangerouslySetInnerHTML`);
    assert.equal(/^let\s+\w*(token|session)/im.test(src), false, `${f} has module-level token state`);
  }
});

test("verified accounts retain only Google-hosted profile photos", () => {
  const identity = { sub: "123", email: "person@example.org", email_verified: true, nonce: "n" };
  const picture = "https://lh3.googleusercontent.com/a/photo";
  assert.equal(checkIdentity({ ...identity, picture }, "n")?.picture, picture);
  assert.equal(checkIdentity({ ...identity, picture: "https://evil.example/photo" }, "n")?.picture, undefined);
});

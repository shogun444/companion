import { test } from "node:test";
import assert from "node:assert/strict";
import {
  exchangeCode,
  refreshAccessToken,
  revokeToken,
  verifyIdToken,
  TOKEN_ENDPOINT,
  type FetchLike,
} from "../../src/lib/gmail/google-core.ts";
// Validates: Requirements 3.9, 5.6, 5.10

type Call = { url: string; init: RequestInit };

function stubFetch(status: number, body: unknown, calls: Call[] = []): FetchLike {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }) as FetchLike;
}

const throwingFetch = (async () => {
  throw new TypeError("fetch failed");
}) as FetchLike;

const base = {
  clientId: "fake-client-id",
  clientSecret: "fake-client-secret",
};

test("exchangeCode parses tokens and sends exact redirect_uri and code_verifier", async () => {
  const calls: Call[] = [];
  const redirectUri = new URL("http://localhost:3000/api/gmail/callback");
  const result = await exchangeCode({
    ...base,
    code: "fake-code",
    verifier: "fake-verifier",
    redirectUri,
    now: 1_000,
    fetchImpl: stubFetch(
      200,
      {
        access_token: "fake-access",
        expires_in: 3599,
        refresh_token: "fake-refresh",
        id_token: "fake-id",
        scope: "openid https://www.googleapis.com/auth/gmail.readonly",
        token_type: "Bearer",
      },
      calls,
    ),
  });

  assert.deepEqual(result, {
    ok: true,
    tokens: {
      accessToken: "fake-access",
      expiresAt: 1_000 + 3599 * 1000,
      refreshToken: "fake-refresh",
      idToken: "fake-id",
      scopes: ["openid", "https://www.googleapis.com/auth/gmail.readonly"],
    },
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, TOKEN_ENDPOINT);
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.cache, "no-store");
  assert.ok(calls[0].init.signal);
  const form = new URLSearchParams(String(calls[0].init.body));
  assert.equal(form.get("grant_type"), "authorization_code");
  assert.equal(form.get("code"), "fake-code");
  assert.equal(form.get("code_verifier"), "fake-verifier");
  assert.equal(form.get("redirect_uri"), redirectUri.toString());
  assert.equal(form.get("client_id"), "fake-client-id");
  assert.equal(form.get("client_secret"), "fake-client-secret");
});

test("exchangeCode returns only the Google error code", async () => {
  const result = await exchangeCode({
    ...base,
    code: "fake-code",
    verifier: "fake-verifier",
    redirectUri: new URL("http://localhost:3000/api/gmail/callback"),
    fetchImpl: stubFetch(400, {
      error: "invalid_grant",
      error_description: "Bad Request with fake-client-secret",
    }),
  });
  assert.deepEqual(result, { ok: false, error: "invalid_grant" });
});

test("exchangeCode reports network_error when fetch throws", async () => {
  const result = await exchangeCode({
    ...base,
    code: "c",
    verifier: "v",
    redirectUri: new URL("http://localhost:3000/api/gmail/callback"),
    fetchImpl: throwingFetch,
  });
  assert.deepEqual(result, { ok: false, error: "network_error" });
});

test("refreshAccessToken maps invalid_grant to invalidGrant", async () => {
  const result = await refreshAccessToken({
    ...base,
    refreshToken: "fake-refresh",
    fetchImpl: stubFetch(400, { error: "invalid_grant" }),
  });
  assert.deepEqual(result, { ok: false, invalidGrant: true });
});

test("refreshAccessToken success computes expiresAt", async () => {
  const calls: Call[] = [];
  const result = await refreshAccessToken({
    ...base,
    refreshToken: "fake-refresh",
    now: 5_000,
    fetchImpl: stubFetch(200, { access_token: "fake-access-2", expires_in: 3600 }, calls),
  });
  assert.deepEqual(result, { ok: true, accessToken: "fake-access-2", expiresAt: 5_000 + 3_600_000 });
  const form = new URLSearchParams(String(calls[0].init.body));
  assert.equal(form.get("grant_type"), "refresh_token");
  assert.equal(form.get("refresh_token"), "fake-refresh");
});

test("revokeToken never throws on network error", async () => {
  assert.equal(await revokeToken("fake-token", throwingFetch), false);
  assert.equal(await revokeToken("fake-token", stubFetch(200, {})), true);
});

test("google-auth-library loads under plain node", async () => {
  const { OAuth2Client } = await import("google-auth-library");
  assert.equal(typeof OAuth2Client, "function");
  assert.equal(typeof verifyIdToken, "function");
});

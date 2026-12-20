import { test } from "node:test";
import assert from "node:assert/strict";
import {
  configMissingNames,
  isConfigError,
  loadGmailConfig,
} from "../../src/lib/gmail/config.ts";

// Fake values only.
const SECRET = "x".repeat(32);
const base = {
  GOOGLE_CLIENT_ID: "doc-id.apps.example",
  GOOGLE_CLIENT_SECRET: "doc-secret",
  GOOGLE_REDIRECT_URI: "http://localhost:3000/api/gmail/callback",
  GMAIL_SESSION_SECRET: SECRET,
  GMAIL_ALLOWED_ACCOUNTS: "tester@example.com",
};

function ok(env: Record<string, string | undefined>) {
  const cfg = loadGmailConfig(env);
  if (isConfigError(cfg)) throw new Error(`unexpected ${cfg.error}`);
  return cfg;
}

test("documented names are preferred over fallbacks", () => {
  const cfg = ok({ ...base, ClientID: "fallback-id", Clientsecret: "fallback-secret" });
  assert.equal(cfg.clientId, "doc-id.apps.example");
  assert.equal(cfg.clientSecret, "doc-secret");
  assert.equal(cfg.appOrigin, "http://localhost:3000");
  assert.equal(cfg.redirectUri.pathname, "/api/gmail/callback");
});

test("fallback names work when documented names are absent", () => {
  const cfg = ok({
    ...base,
    GOOGLE_CLIENT_ID: undefined,
    GOOGLE_CLIENT_SECRET: "",
    ClientID: "fallback-id",
    Clientsecret: "fallback-secret",
  });
  assert.equal(cfg.clientId, "fallback-id");
  assert.equal(cfg.clientSecret, "fallback-secret");
});

test("short session secret is server_misconfigured", () => {
  const env = { ...base, GMAIL_SESSION_SECRET: "x".repeat(31) };
  assert.deepEqual(loadGmailConfig(env), { error: "server_misconfigured" });
  assert.deepEqual(configMissingNames(env), ["GMAIL_SESSION_SECRET"]);
});

test("missing or invalid redirect URI is server_misconfigured", () => {
  for (const value of [undefined, "", "not a url", "ftp://localhost/cb"]) {
    assert.deepEqual(
      loadGmailConfig({ ...base, GOOGLE_REDIRECT_URI: value }),
      { error: "server_misconfigured" },
    );
  }
});

test("missing credentials take priority over an empty allowlist", () => {
  const env = { ...base, GOOGLE_CLIENT_ID: undefined, GMAIL_ALLOWED_ACCOUNTS: "" };
  assert.deepEqual(loadGmailConfig(env), { error: "server_misconfigured" });
  assert.deepEqual(configMissingNames(env), ["GOOGLE_CLIENT_ID", "GMAIL_ALLOWED_ACCOUNTS"]);
});

test("empty allowlist is allowlist_unconfigured", () => {
  for (const value of [undefined, "", " , ,"]) {
    assert.deepEqual(
      loadGmailConfig({ ...base, GMAIL_ALLOWED_ACCOUNTS: value }),
      { error: "allowlist_unconfigured" },
    );
  }
});

test("allowlist parsing trims, lowercases, and drops empties", () => {
  const cfg = ok({ ...base, GMAIL_ALLOWED_ACCOUNTS: " Tester@Example.COM , ,other@example.com " });
  assert.deepEqual(cfg.allowlist, ["tester@example.com", "other@example.com"]);
});

test("diagnostics never contain values", () => {
  const names = configMissingNames({ GMAIL_SESSION_SECRET: "short-secret-value" });
  assert.ok(!names.join(",").includes("short-secret-value"));
});

test("Vercel production redirects OAuth to the production origin instead of loopback", () => {
  const env = { ...base, GOOGLE_REDIRECT_URI: "http://localhost:3000/api/gmail/callback",
    VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "app.example.org" };
  assert.equal(ok(env).redirectUri.href,"https://app.example.org/api/gmail/callback");
  assert.equal(ok({...env,VERCEL_ENV:"development"}).appOrigin,"http://localhost:3000");
  assert.equal(ok({...env,GOOGLE_REDIRECT_URI:"https://other.example.org/api/gmail/callback"}).appOrigin,"https://other.example.org");
});

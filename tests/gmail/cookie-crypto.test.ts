import { test } from "node:test";
import assert from "node:assert/strict";
import { deriveKey, seal, unseal } from "../../src/lib/gmail/cookie-crypto.ts";

// Validates: Requirements 5.1, 5.8
const SECRET = "test-secret-0123456789-abcdefghijklmnop";
const OTHER_SECRET = "another-secret-0123456789-abcdefghijkl";
const AAD = "si_gmail_session";
const value = {
  v: 1,
  sub: "1234567890",
  email: "demo@example.com",
  refreshToken: "1//0g-refresh-token",
  scopes: ["openid", "https://www.googleapis.com/auth/gmail.readonly"],
  connectedAt: 1_700_000_000_000,
};

test("seal/unseal round trip returns the original value", () => {
  const key = deriveKey(SECRET);
  assert.deepEqual(unseal(seal(value, key, AAD), key, AAD), value);
  assert.deepEqual(unseal(seal(value, key), key), value);
});

test("sealing twice produces different tokens (random IV)", () => {
  const key = deriveKey(SECRET);
  assert.notEqual(seal(value, key, AAD), seal(value, key, AAD));
});

test("every single-character flip is rejected", () => {
  const key = deriveKey(SECRET);
  const token = seal(value, key, AAD);
  for (let i = 0; i < token.length; i++) {
    const flipped = token[i] === "A" ? "B" : "A";
    const tampered = token.slice(0, i) + flipped + token.slice(i + 1);
    assert.equal(unseal(tampered, key, AAD), null, `flip at index ${i}`);
  }
});

test("truncated tokens are rejected", () => {
  const key = deriveKey(SECRET);
  const token = seal(value, key, AAD);
  for (const len of [0, 1, 10, 37, token.length - 1]) {
    assert.equal(unseal(token.slice(0, len), key, AAD), null, `length ${len}`);
  }
});

test("a different secret or purpose cannot unseal", () => {
  const token = seal(value, deriveKey(SECRET), AAD);
  assert.equal(unseal(token, deriveKey(OTHER_SECRET), AAD), null);
  assert.equal(unseal(token, deriveKey(SECRET, "other-purpose"), AAD), null);
});

test("a different or missing AAD cannot unseal", () => {
  const key = deriveKey(SECRET);
  const token = seal(value, key, AAD);
  assert.equal(unseal(token, key, "si_gmail_access"), null);
  assert.equal(unseal(token, key), null);
  assert.equal(unseal(seal(value, key), key, AAD), null);
});

test("garbage input returns null without throwing", () => {
  const key = deriveKey(SECRET);
  const inputs: unknown[] = ["", "not base64!", "====", "a.b.c", "A".repeat(500), null, undefined, 42, {}, []];
  for (const input of inputs) {
    assert.doesNotThrow(() => unseal(input as string, key, AAD));
    assert.equal(unseal(input as string, key, AAD), null);
  }
});

test("deriveKey returns 32 bytes and rejects short secrets", () => {
  assert.equal(deriveKey(SECRET).length, 32);
  assert.throws(() => deriveKey("short"));
  assert.throws(() => deriveKey("x".repeat(31)));
  assert.doesNotThrow(() => deriveKey("x".repeat(32)));
});

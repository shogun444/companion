// Pure module: AES-256-GCM sealing for Gmail session cookies.
// Only depends on node:crypto so Node can run its tests directly.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

const SALT = "smart-inbox-gmail-cookie-salt";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

export const MIN_SECRET_LENGTH = 32;

/** HKDF-SHA256 key derivation. Throws when the secret is shorter than 32 characters. */
export function deriveKey(secret: string, purpose = "smart-inbox-gmail-v1"): Buffer {
  if (typeof secret !== "string" || secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`Session secret must be at least ${MIN_SECRET_LENGTH} characters`);
  }
  return Buffer.from(hkdfSync("sha256", secret, SALT, purpose, KEY_BYTES));
}

/** Encrypts JSON-serializable data. Output: base64url(iv | ciphertext | tag). */
export function seal(data: unknown, key: Buffer, aad?: string): string {
  const json = JSON.stringify(data);
  if (json === undefined) throw new Error("Value is not JSON-serializable");
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
  if (aad !== undefined) cipher.setAAD(Buffer.from(aad, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(json, "utf8"), cipher.final()]);
  return Buffer.concat([iv, ciphertext, cipher.getAuthTag()]).toString("base64url");
}

/** Decrypts a sealed token. Returns null on any failure and never throws. */
export function unseal<T>(token: string, key: Buffer, aad?: string): T | null {
  try {
    if (typeof token !== "string" || !BASE64URL.test(token)) return null;
    const raw = Buffer.from(token, "base64url");
    // Reject non-canonical encodings so every character change is detected.
    if (raw.toString("base64url") !== token) return null;
    if (raw.length <= IV_BYTES + TAG_BYTES) return null;
    const iv = raw.subarray(0, IV_BYTES);
    const tag = raw.subarray(raw.length - TAG_BYTES);
    const ciphertext = raw.subarray(IV_BYTES, raw.length - TAG_BYTES);
    const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
    if (aad !== undefined) decipher.setAAD(Buffer.from(aad, "utf8"));
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    return JSON.parse(plain) as T;
  } catch {
    return null;
  }
}

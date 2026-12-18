// Per-browser app session (Requirement 16.5). Pure module: no `server-only`
// and relative `.ts` imports only, so plain `node --test` can load it.
//
// `si_app` holds a sealed `{ v: 1, uid, createdAt }`. Every connector cookie is
// sealed with AAD `${cookieName}:${uid}`, so a connector cookie copied into a
// browser with a different (or no) app session cannot be decrypted there.

import { randomBytes } from "node:crypto";
import { seal, unseal } from "../gmail/cookie-crypto.ts";
import type { CookieJar } from "../gmail/session-core.ts";

export const APP_COOKIE = "si_app";
export const APP_PATH = "/";
export const APP_MAX_AGE = 30 * 24 * 60 * 60; // 30 days, seconds

export interface AppSession {
  v: 1;
  /** base64url of 16 random bytes. */
  uid: string;
  createdAt: number;
}

const UID_RE = /^[A-Za-z0-9_-]{22}$/;

export function isValidUid(v: unknown): v is string {
  return typeof v === "string" && UID_RE.test(v);
}

function isAppSession(v: unknown): v is AppSession {
  if (!v || typeof v !== "object") return false;
  const s = v as Record<string, unknown>;
  return s.v === 1 && isValidUid(s.uid) && typeof s.createdAt === "number" && Number.isFinite(s.createdAt);
}

export function newUid(): string {
  return randomBytes(16).toString("base64url");
}

/** AAD for a connector cookie owned by `uid`. */
export function boundAad(cookieName: string, uid: string): string {
  return `${cookieName}:${uid}`;
}

/** The uid from a valid `si_app` cookie, or null. Never throws. */
export function readAppSession(jar: CookieJar, key: Buffer): string | null {
  const raw = jar.get(APP_COOKIE)?.value;
  if (!raw) return null;
  const value = unseal<unknown>(raw, key, APP_COOKIE);
  return isAppSession(value) ? value.uid : null;
}

/** Returns the existing uid, or creates and writes a new app session when missing or invalid. */
export function ensureAppSession(
  jar: CookieJar,
  key: Buffer,
  secure: boolean,
  now: number = Date.now(),
): string {
  const existing = readAppSession(jar, key);
  if (existing) return existing;
  const value: AppSession = { v: 1, uid: newUid(), createdAt: now };
  jar.set(APP_COOKIE, seal(value, key, APP_COOKIE), {
    httpOnly: true,
    sameSite: "lax",
    path: APP_PATH,
    secure,
    maxAge: APP_MAX_AGE,
  });
  return value.uid;
}

export function clearAppSession(jar: CookieJar): void {
  jar.delete({ name: APP_COOKIE, path: APP_PATH });
}

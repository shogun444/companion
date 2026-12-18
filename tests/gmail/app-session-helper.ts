// Test helper (not a test file): seeds an `si_app` app session cookie so
// connector cookies sealed for `uid` can be read. Fake values only.
import { seal } from "../../src/lib/gmail/cookie-crypto.ts";
import type { CookieJar } from "../../src/lib/gmail/session-core.ts";
import { APP_COOKIE, APP_MAX_AGE, APP_PATH } from "../../src/lib/session/app-session.ts";

/** Browser A's app session uid (22 base64url chars, like a real one). */
export const UID = "uid-browser-A_00000000";
/** Browser B's app session uid. */
export const UID_B = "uid-browser-B_00000000";

export function seedAppSession(jar: CookieJar, key: Buffer, uid: string = UID, now = 0): void {
  jar.set(APP_COOKIE, seal({ v: 1, uid, createdAt: now }, key, APP_COOKIE), {
    httpOnly: true,
    sameSite: "lax",
    path: APP_PATH,
    secure: false,
    maxAge: APP_MAX_AGE,
  });
}

// Test helper (not a test file): fake GitHub App env and cookie jars holding a
// sealed `si_github` connection bound to an app session. Fake values only.
import { deriveKey } from "../../src/lib/gmail/cookie-crypto.ts";
import { requestCookieJar, type RecordingJar } from "../../src/lib/gmail/oauth-flow.ts";
import {
  githubKey,
  writeGithubConnection,
  type GithubConnection,
} from "../../src/lib/github/oauth.ts";
import { seedAppSession, UID } from "../gmail/app-session-helper.ts";

export { UID, UID_B } from "../gmail/app-session-helper.ts";

export const SECRET = "test-session-secret-0123456789-abcdefghij";
export const CLIENT_ID = "Iv23liFAKEclient";
export const CLIENT_SECRET = "fake-client-secret-value";
export const ORIGIN = "http://localhost";
export const GH_ENV: Record<string, string> = {
  GITHUB_APP_CLIENT_ID: CLIENT_ID,
  GITHUB_APP_CLIENT_SECRET: CLIENT_SECRET,
  GITHUB_REDIRECT_URI: `${ORIGIN}/api/github/callback`,
  GMAIL_SESSION_SECRET: SECRET,
};

export const APP_KEY = deriveKey(SECRET);
export const GH_KEY = githubKey(SECRET);

/** An empty recording jar (optionally seeded from a Cookie header). */
export function emptyJar(cookie?: string): RecordingJar {
  return requestCookieJar(new Request(`${ORIGIN}/`, { headers: cookie ? { cookie } : {} }));
}

/** A jar with an app session for `uid` and, unless `conn` is null, a GitHub connection. */
export function connectedJar(
  uid: string = UID,
  conn: Partial<GithubConnection> | null = {},
  now = 0,
): RecordingJar {
  const jar = emptyJar();
  seedAppSession(jar, APP_KEY, uid, now);
  if (conn) {
    writeGithubConnection(
      jar,
      GH_KEY,
      { v: 1, uid, id: 42, login: "octo", accessToken: "ghu_FAKEaccess000000000000", connectedAt: now, ...conn },
      false,
      now,
    );
  }
  jar.ops.length = 0;
  return jar;
}

/** Cookie header carrying the jar's current values (for building requests). */
export function cookieHeader(jar: RecordingJar, names: string[]): string {
  return names
    .map((n) => {
      const v = jar.get(n)?.value;
      return v ? `${n}=${v}` : "";
    })
    .filter(Boolean)
    .join("; ");
}

// Core logic for POST /api/session/logout (Requirement 16.5). No
// `server-only` and relative `.ts` imports only, so plain `node --test` can
// load it. Revokes the Google grant best effort, then clears every connector
// cookie and the app session on this browser. Never logs or returns tokens.

import { deriveKey } from "../gmail/cookie-crypto.ts";
import { isConfigError, type GmailConfig, type GmailConfigError } from "../gmail/config.ts";
import { clearAll, readSession, type CookieJar } from "../gmail/session-core.ts";
import { clearAppSession, readAppSession } from "./app-session.ts";

/** GitHub App connection cookie (same name as GITHUB_COOKIE in github/oauth.ts). Cleared when present. */
export const GITHUB_COOKIE = "si_github";

export type LogoutBody =
  | { ok: true }
  | { error: { code: "forbidden_origin"; message: string } };

/**
 * Same-origin check: the Origin header must equal the canonical app origin
 * (from GOOGLE_REDIRECT_URI), or the request URL's origin when Gmail is not
 * configured. A cross-site Sec-Fetch-Site is always rejected.
 */
function isSameOrigin(req: Request, cfg: GmailConfig | GmailConfigError): boolean {
  if (req.headers.get("sec-fetch-site")?.trim().toLowerCase() === "cross-site") return false;
  const origin = req.headers.get("origin");
  if (!origin) return false;
  const expected = isConfigError(cfg) ? new URL(req.url).origin : cfg.appOrigin;
  return origin === expected;
}

export async function handleLogout(
  req: Request,
  jar: CookieJar,
  cfg: GmailConfig | GmailConfigError,
  deps: {
    revoke: (token: string) => Promise<boolean>;
    /** Revokes this browser's GitHub App grant best effort (reads `si_github` itself). */
    revokeGithub?: (jar: CookieJar) => Promise<void>;
  },
): Promise<{ status: number; body: LogoutBody }> {
  if (!isSameOrigin(req, cfg)) {
    return {
      status: 403,
      body: { error: { code: "forbidden_origin", message: "Cross-origin request rejected." } },
    };
  }
  if (!isConfigError(cfg)) {
    const key = deriveKey(cfg.sessionSecret);
    const session = readSession(jar, key, readAppSession(jar, key));
    if (session) {
      try {
        await deps.revoke(session.refreshToken); // best effort
      } catch {
        // Cookies are cleared regardless.
      }
    }
  }
  if (deps.revokeGithub && jar.get(GITHUB_COOKIE)) {
    try {
      await deps.revokeGithub(jar); // best effort, before the app session is cleared
    } catch {
      // Cookies are cleared regardless.
    }
  }
  clearAll(jar);
  if (jar.get(GITHUB_COOKIE)) jar.delete({ name: GITHUB_COOKIE, path: "/" });
  clearAppSession(jar);
  return { status: 200, body: { ok: true } };
}

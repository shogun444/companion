import "server-only";

// Server adapter for the Gmail session layer. All cookie logic lives in
// session-core.ts; this module only binds it to Next.js 16's async cookies().

import { cookies } from "next/headers";
import { deriveKey } from "./cookie-crypto.ts";
import type { CookieJar, CookieOpts } from "./session-core.ts";

export * from "./session-core.ts";

/** Adapts `await cookies()` to the minimal CookieJar interface. */
export async function cookieJar(): Promise<CookieJar> {
  const store = await cookies();
  return {
    get(name: string) {
      const c = store.get(name);
      return c ? { value: c.value } : undefined;
    },
    set(name: string, value: string, opts: CookieOpts) {
      store.set(name, value, opts);
    },
    delete(opts: { name: string; path: string }) {
      // Non-default paths (si_gmail_tx at /api/gmail) must be passed explicitly.
      store.delete({ name: opts.name, path: opts.path });
    },
  };
}

/** Cookie encryption key derived from GMAIL_SESSION_SECRET. Not cached at module level. */
export function sessionKey(cfg: { sessionSecret: string }): Buffer {
  return deriveKey(cfg.sessionSecret);
}

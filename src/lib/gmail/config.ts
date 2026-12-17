// Gmail OAuth server configuration loader.
// Pure module: no `@/` imports and no `server-only`, so plain `node --test`
// can load it. It never logs or returns secret values; diagnostics report
// variable NAMES only.

export interface GmailConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: URL;
  /** `redirectUri.origin`, the canonical app origin. */
  appOrigin: string;
  sessionSecret: string;
  allowlist: string[];
}

export type GmailConfigError = {
  error: "server_misconfigured" | "allowlist_unconfigured";
};

type Env = Record<string, string | undefined>;

export const MIN_SESSION_SECRET_LENGTH = 32;

// Same semantics as `parseList` in oauth-checks.ts. Kept local so this module
// has no dependency on a file being written in parallel.
function parseAllowlist(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function readClientId(env: Env): string | undefined {
  return nonEmpty(env.GOOGLE_CLIENT_ID) ?? nonEmpty(env.ClientID);
}

function readClientSecret(env: Env): string | undefined {
  return nonEmpty(env.GOOGLE_CLIENT_SECRET) ?? nonEmpty(env.Clientsecret);
}

function readRedirectUri(env: Env): URL | undefined {
  const raw = nonEmpty(env.GOOGLE_REDIRECT_URI);
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    return url;
  } catch {
    return undefined;
  }
}

function readSessionSecret(env: Env): string | undefined {
  const secret = env.GMAIL_SESSION_SECRET;
  if (!secret || secret.length < MIN_SESSION_SECRET_LENGTH) return undefined;
  return secret;
}

/**
 * Names of missing or invalid variables, for setup hints. Never includes values.
 * Credential names are reported by their documented name.
 */
export function configMissingNames(env: Env = process.env): string[] {
  const missing: string[] = [];
  if (!readClientId(env)) missing.push("GOOGLE_CLIENT_ID");
  if (!readClientSecret(env)) missing.push("GOOGLE_CLIENT_SECRET");
  if (!readRedirectUri(env)) missing.push("GOOGLE_REDIRECT_URI");
  if (!readSessionSecret(env)) missing.push("GMAIL_SESSION_SECRET");
  if (parseAllowlist(env.GMAIL_ALLOWED_ACCOUNTS).length === 0) {
    missing.push("GMAIL_ALLOWED_ACCOUNTS");
  }
  return missing;
}

export function loadGmailConfig(
  env: Env = process.env,
): GmailConfig | GmailConfigError {
  const clientId = readClientId(env);
  const clientSecret = readClientSecret(env);
  const redirectUri = readRedirectUri(env);
  const sessionSecret = readSessionSecret(env);
  if (!clientId || !clientSecret || !redirectUri || !sessionSecret) {
    return { error: "server_misconfigured" };
  }

  const allowlist = parseAllowlist(env.GMAIL_ALLOWED_ACCOUNTS);
  if (allowlist.length === 0) return { error: "allowlist_unconfigured" };

  return {
    clientId,
    clientSecret,
    redirectUri,
    appOrigin: redirectUri.origin,
    sessionSecret,
    allowlist,
  };
}

export function isConfigError(
  value: GmailConfig | GmailConfigError,
): value is GmailConfigError {
  return "error" in value;
}

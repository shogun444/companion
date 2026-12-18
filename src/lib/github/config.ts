// GitHub App (user authorization) configuration loader.
// Pure module: no `@/` imports and no `server-only`, so plain `node --test`
// can load it. It never logs or returns secret values; diagnostics report
// variable NAMES only.
//
// Each user authorizes the GitHub App and gets their own user access token
// (Requirement 16.7). There is no global developer token.

export interface GithubConfig {
  clientId: string;
  clientSecret: string;
  /** GITHUB_REDIRECT_URI, or `<GOOGLE_REDIRECT_URI origin>/api/github/callback`. */
  redirectUri: URL;
  /** `redirectUri.origin`, the canonical app origin for GitHub cookies. */
  appOrigin: string;
  /** GMAIL_SESSION_SECRET; GitHub cookies use a separately derived key. */
  sessionSecret: string;
}

export type GithubConfigError = { error: "github_unconfigured"; missing: string[] };

type Env = Record<string, string | undefined>;

export const GITHUB_CALLBACK_PATH = "/api/github/callback";
export const DEFAULT_GITHUB_REDIRECT_URI = `http://localhost:3000${GITHUB_CALLBACK_PATH}`;
const MIN_SESSION_SECRET_LENGTH = 32;

const LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

export function isValidLogin(value: unknown): value is string {
  return typeof value === "string" && LOGIN_RE.test(value);
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && !/\s/.test(trimmed) ? trimmed : undefined;
}

function httpUrl(raw: string | undefined): URL | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url : undefined;
  } catch {
    return undefined;
  }
}

/** Explicit GITHUB_REDIRECT_URI, else derived from GOOGLE_REDIRECT_URI's origin, else localhost. */
function readRedirectUri(env: Env): URL | undefined {
  const explicit = env.GITHUB_REDIRECT_URI?.trim();
  if (explicit) return httpUrl(explicit);
  const google = httpUrl(env.GOOGLE_REDIRECT_URI?.trim());
  return new URL(google ? `${google.origin}${GITHUB_CALLBACK_PATH}` : DEFAULT_GITHUB_REDIRECT_URI);
}

export function loadGithubConfig(env: Env = process.env): GithubConfig | GithubConfigError {
  const clientId = nonEmpty(env.GITHUB_APP_CLIENT_ID);
  const clientSecret = nonEmpty(env.GITHUB_APP_CLIENT_SECRET);
  const redirectUri = readRedirectUri(env);
  const secret = env.GMAIL_SESSION_SECRET;
  const sessionSecret = secret && secret.length >= MIN_SESSION_SECRET_LENGTH ? secret : undefined;

  const missing: string[] = [];
  if (!clientId) missing.push("GITHUB_APP_CLIENT_ID");
  if (!clientSecret) missing.push("GITHUB_APP_CLIENT_SECRET");
  if (!redirectUri) missing.push("GITHUB_REDIRECT_URI");
  if (!sessionSecret) missing.push("GMAIL_SESSION_SECRET");
  if (!clientId || !clientSecret || !redirectUri || !sessionSecret) {
    return { error: "github_unconfigured", missing };
  }
  return { clientId, clientSecret, redirectUri, appOrigin: redirectUri.origin, sessionSecret };
}

export function isGithubConfigError(
  value: GithubConfig | GithubConfigError,
): value is GithubConfigError {
  return "error" in value;
}

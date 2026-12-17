// Google OAuth network helpers. No `server-only` and relative imports only, so
// plain `node --test` can load it. `fetch` and the ID-token verifier are
// injectable for tests. Server code should import from `./google` instead.
//
// Security: results and logs carry only Google's `error` code string (or
// "network_error" / "bad_response"). Token values, response bodies, and
// secrets are never logged or returned in errors.

export const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
export const REVOKE_ENDPOINT = "https://oauth2.googleapis.com/revoke";
const TIMEOUT_MS = 10_000;

export interface TokenResponse {
  accessToken: string;
  expiresAt: number;
  refreshToken?: string;
  idToken?: string;
  scopes: string[];
}

export type FetchLike = typeof fetch;

export type IdTokenVerifier = (
  idToken: string,
  audience: string,
) => Promise<Record<string, unknown> | null>;

type PostResult =
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; error: string };

// Google error codes are short ASCII identifiers. Anything else is reported
// as "bad_response" so an unexpected body can never leak through.
function safeErrorCode(value: unknown): string {
  return typeof value === "string" && /^[a-z_]{1,64}$/.test(value)
    ? value
    : "bad_response";
}

async function postForm(
  url: string,
  params: Record<string, string>,
  fetchImpl: FetchLike,
): Promise<PostResult> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params).toString(),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return { ok: false, error: "network_error" };
  }

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { ok: false, error: "bad_response" };
  }
  if (!body || typeof body !== "object") {
    return { ok: false, error: "bad_response" };
  }
  const record = body as Record<string, unknown>;
  if (!res.ok || "error" in record) {
    return { ok: false, error: safeErrorCode(record.error) };
  }
  return { ok: true, body: record };
}

function parseScopes(value: unknown): string[] {
  return typeof value === "string"
    ? value.split(" ").filter((s) => s.length > 0)
    : [];
}

function readExpiresIn(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null;
}

export async function exchangeCode(args: {
  code: string;
  verifier: string;
  clientId: string;
  clientSecret: string;
  redirectUri: URL;
  fetchImpl?: FetchLike;
  now?: number;
}): Promise<{ ok: true; tokens: TokenResponse } | { ok: false; error: string }> {
  const result = await postForm(
    TOKEN_ENDPOINT,
    {
      grant_type: "authorization_code",
      code: args.code,
      code_verifier: args.verifier,
      client_id: args.clientId,
      client_secret: args.clientSecret,
      redirect_uri: args.redirectUri.toString(),
    },
    args.fetchImpl ?? fetch,
  );
  if (!result.ok) {
    console.warn("[gmail] token exchange failed:", result.error);
    return result;
  }

  const { body } = result;
  const expiresIn = readExpiresIn(body.expires_in);
  if (typeof body.access_token !== "string" || !body.access_token || expiresIn === null) {
    console.warn("[gmail] token exchange failed:", "bad_response");
    return { ok: false, error: "bad_response" };
  }

  const now = args.now ?? Date.now();
  const tokens: TokenResponse = {
    accessToken: body.access_token,
    expiresAt: now + expiresIn * 1000,
    scopes: parseScopes(body.scope),
  };
  if (typeof body.refresh_token === "string" && body.refresh_token) {
    tokens.refreshToken = body.refresh_token;
  }
  if (typeof body.id_token === "string" && body.id_token) {
    tokens.idToken = body.id_token;
  }
  return { ok: true, tokens };
}

export async function refreshAccessToken(args: {
  refreshToken: string;
  clientId: string;
  clientSecret: string;
  fetchImpl?: FetchLike;
  now?: number;
}): Promise<
  | { ok: true; accessToken: string; expiresAt: number; scopes?: string[] }
  | { ok: false; invalidGrant: true }
  | { ok: false; invalidGrant?: false; error: string }
> {
  const result = await postForm(
    TOKEN_ENDPOINT,
    {
      grant_type: "refresh_token",
      refresh_token: args.refreshToken,
      client_id: args.clientId,
      client_secret: args.clientSecret,
    },
    args.fetchImpl ?? fetch,
  );
  if (!result.ok) {
    if (result.error === "invalid_grant") return { ok: false, invalidGrant: true };
    console.warn("[gmail] token refresh failed:", result.error);
    return { ok: false, invalidGrant: false, error: result.error };
  }

  const { body } = result;
  const expiresIn = readExpiresIn(body.expires_in);
  if (typeof body.access_token !== "string" || !body.access_token || expiresIn === null) {
    console.warn("[gmail] token refresh failed:", "bad_response");
    return { ok: false, invalidGrant: false, error: "bad_response" };
  }

  const now = args.now ?? Date.now();
  const out: { ok: true; accessToken: string; expiresAt: number; scopes?: string[] } = {
    ok: true,
    accessToken: body.access_token,
    expiresAt: now + expiresIn * 1000,
  };
  if (typeof body.scope === "string") out.scopes = parseScopes(body.scope);
  return out;
}

/** Best-effort revocation. Never throws; returns true only on a 2xx response. */
export async function revokeToken(
  token: string,
  fetchImpl: FetchLike = fetch,
): Promise<boolean> {
  try {
    const res = await fetchImpl(REVOKE_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }).toString(),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) console.warn("[gmail] token revoke failed:", res.status);
    return res.ok;
  } catch {
    console.warn("[gmail] token revoke failed:", "network_error");
    return false;
  }
}

/**
 * Verifies a Google ID token (signature against Google's certificates, plus
 * `aud`, `iss`, and `exp`) and returns its payload, or null on any failure.
 * The client is created per call, so no state is shared across requests.
 */
export const verifyIdToken: IdTokenVerifier = async (idToken, audience) => {
  try {
    const { OAuth2Client } = await import("google-auth-library");
    const client = new OAuth2Client(audience);
    const ticket = await client.verifyIdToken({ idToken, audience });
    const payload = ticket.getPayload();
    return payload ? (payload as unknown as Record<string, unknown>) : null;
  } catch {
    console.warn("[gmail] id token verification failed");
    return null;
  }
};

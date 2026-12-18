// GitHub GraphQL/REST client for the GitHub connector. No `server-only` and
// relative imports only, so plain `node --test` can load it. `fetchImpl`,
// `sleep`, and `random` are injectable for tests.
//
// Security: results and logs carry only an HTTP status, a fixed code, or
// sanitized GraphQL error messages. Token values and response bodies are
// never logged or returned. Cache keys use a SHA-256 prefix of the token,
// never the raw token.

import { createHash } from "node:crypto";

export const GITHUB_GRAPHQL_URL = "https://api.github.com/graphql";
export const GITHUB_REST_BASE = "https://api.github.com";
export const USER_AGENT = "smart-inbox-demo";
export const TIMEOUT_MS = 10_000;
export const MAX_RETRIES = 3;
export const MAX_RETRY_AFTER_MS = 10_000;
const BACKOFF_BASE_MS = 500;
const BACKOFF_JITTER_MS = 250;
const MAX_ERROR_MESSAGES = 3;
const MAX_ERROR_CHARS = 200;

export type FetchLike = typeof fetch;

export type GithubErrorCode =
  | "invalid_input"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "rate_limited"
  | "graphql_error"
  | "github_unavailable";

export type GithubFailure = {
  ok: false;
  status: 400 | 401 | 403 | 404 | 429 | 502;
  code: GithubErrorCode;
  /** Sanitized GraphQL error messages (graphql_error only). */
  messages?: string[];
  /** ISO time when the rate limit resets, when GitHub reported it. */
  resetAt?: string;
};

export type GithubResult<T> = { ok: true; data: T } | GithubFailure;

export interface RequestOptions {
  token: string;
  fetchImpl?: FetchLike;
  signal?: AbortSignal;
  /** Injectable delay for tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Injectable jitter source in [0, 1). */
  random?: () => number;
  cache?: GithubCache;
  /** Cache namespace from `cacheScope(uid, tokenHash)`; prefixes every cache key. */
  cacheScope?: string;
}

const INVALID_INPUT: GithubFailure = { ok: false, status: 400, code: "invalid_input" };
const UNAUTHORIZED: GithubFailure = { ok: false, status: 401, code: "unauthorized" };
const FORBIDDEN: GithubFailure = { ok: false, status: 403, code: "forbidden" };
const NOT_FOUND: GithubFailure = { ok: false, status: 404, code: "not_found" };
const UNAVAILABLE: GithubFailure = { ok: false, status: 502, code: "github_unavailable" };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Exponential backoff with jitter for attempt 0, 1, 2… */
export function backoffMs(attempt: number, random: () => number = Math.random): number {
  return BACKOFF_BASE_MS * 2 ** attempt + Math.floor(random() * BACKOFF_JITTER_MS);
}

const TOKEN_PATTERN = /\b(?:gh[pousr]_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,})\b/g;

/** Strips control characters and token-like strings, collapses whitespace, caps length. */
export function sanitizeMessage(value: unknown, token?: string): string {
  if (typeof value !== "string") return "";
  let s = value;
  if (token && token.length >= 4) s = s.split(token).join("[redacted]");
  s = s
    .replace(TOKEN_PATTERN, "[redacted]")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s.length > MAX_ERROR_CHARS ? `${s.slice(0, MAX_ERROR_CHARS - 1)}…` : s;
}

function resetAtFrom(headers: Headers): string | undefined {
  const raw = headers.get("x-ratelimit-reset");
  if (!raw || !/^[0-9]{1,12}$/.test(raw)) return undefined;
  const d = new Date(Number(raw) * 1000);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

function retryAfterMs(headers: Headers): number | null {
  const raw = headers.get("retry-after")?.trim();
  if (!raw) return null;
  if (/^[0-9]{1,6}$/.test(raw)) return Number(raw) * 1000;
  const date = Date.parse(raw);
  if (Number.isNaN(date)) return null;
  return Math.max(0, date - Date.now());
}

function rateLimited(headers: Headers): GithubFailure {
  const failure: GithubFailure = { ok: false, status: 429, code: "rate_limited" };
  const resetAt = resetAtFrom(headers);
  if (resetAt) failure.resetAt = resetAt;
  return failure;
}

function timeoutSignal(signal: AbortSignal | undefined): AbortSignal {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

/**
 * Sends one logical request with retries. Returns the parsed JSON object body
 * on 2xx. Never reads error bodies into anything it keeps.
 */
async function send(
  url: string,
  init: { method: "GET" | "POST"; body?: string; accept: string; anonymous?: boolean },
  opts: RequestOptions,
): Promise<GithubResult<unknown>> {
  if (!init.anonymous && (typeof opts.token !== "string" || opts.token.trim() === "")) return UNAUTHORIZED;
  const fetchImpl = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? defaultSleep;
  const random = opts.random ?? Math.random;

  for (let attempt = 0; ; attempt += 1) {
    const canRetry = attempt < MAX_RETRIES;
    let res: Response;
    try {
      const headers: Record<string, string> = {
        Accept: init.accept,
        "User-Agent": USER_AGENT,
      };
      if (!init.anonymous) headers.Authorization = `Bearer ${opts.token}`;
      if (init.body !== undefined) headers["Content-Type"] = "application/json";
      res = await fetchImpl(url, {
        method: init.method,
        headers,
        body: init.body,
        cache: "no-store",
        signal: timeoutSignal(opts.signal),
      });
    } catch {
      console.warn("[github] api error:", "network_error");
      if (opts.signal?.aborted || !canRetry) return UNAVAILABLE;
      await sleep(backoffMs(attempt, random));
      continue;
    }

    if (res.ok) {
      let body: unknown;
      try {
        body = await res.json();
      } catch {
        console.warn("[github] api error:", "bad_json");
        return UNAVAILABLE;
      }
      return { ok: true, data: body };
    }

    console.warn("[github] api error:", res.status);
    res.body?.cancel().catch(() => {});

    if (res.status === 401) return UNAUTHORIZED;
    if (res.status === 404) return NOT_FOUND;

    if (res.status === 403 || res.status === 429) {
      // Unauthenticated limits are tiny (search: 10/min); report instead of waiting.
      // Public endpoints only fail with 403/429 for rate limits.
      if (init.anonymous) return rateLimited(res.headers);
      const wait = retryAfterMs(res.headers);
      if (wait !== null) {
        if (!canRetry) return rateLimited(res.headers);
        await sleep(Math.min(wait, MAX_RETRY_AFTER_MS));
        continue;
      }
      if (res.headers.get("x-ratelimit-remaining") === "0" || res.status === 429) {
        return rateLimited(res.headers);
      }
      return FORBIDDEN;
    }

    if ((res.status === 502 || res.status === 503 || res.status === 504) && canRetry) {
      await sleep(backoffMs(attempt, random));
      continue;
    }
    return UNAVAILABLE;
  }
}

/** POST a GraphQL query. Successful responses are cached when `opts.cache` is set. */
export async function graphql<T>(
  query: string,
  variables: Record<string, unknown>,
  opts: RequestOptions,
): Promise<GithubResult<T>> {
  if (typeof query !== "string" || query.trim() === "") return INVALID_INPUT;
  const key = opts.cache ? scopedKey(opts, cacheKey(opts.token ?? "", query, variables)) : "";
  if (opts.cache) {
    const hit = opts.cache.get(key);
    if (hit !== undefined) return { ok: true, data: hit as T };
  }

  const res = await send(
    GITHUB_GRAPHQL_URL,
    { method: "POST", body: JSON.stringify({ query, variables }), accept: "application/json" },
    opts,
  );
  if (!res.ok) return res;
  if (!isObject(res.data)) {
    console.warn("[github] api error:", "bad_json");
    return UNAVAILABLE;
  }

  const errors = res.data.errors;
  if (Array.isArray(errors) && errors.length > 0) {
    const types = errors.map((e) => (isObject(e) && typeof e.type === "string" ? e.type : ""));
    if (types.includes("RATE_LIMITED")) return { ok: false, status: 429, code: "rate_limited" };
    if (types.includes("NOT_FOUND")) return NOT_FOUND;
    const messages = errors
      .slice(0, MAX_ERROR_MESSAGES)
      .map((e) => sanitizeMessage(isObject(e) ? e.message : undefined, opts.token))
      .filter((m) => m !== "");
    console.warn("[github] api error:", "graphql_error");
    return { ok: false, status: 502, code: "graphql_error", messages };
  }

  if (!isObject(res.data.data)) {
    console.warn("[github] api error:", "bad_json");
    return UNAVAILABLE;
  }
  const data = res.data.data;
  logRateLimit(data.rateLimit);
  if (opts.cache) opts.cache.set(key, data);
  return { ok: true, data: data as T };
}

function logRateLimit(value: unknown): void {
  if (!isObject(value)) return;
  const { cost, remaining } = value;
  if (typeof cost === "number" && typeof remaining === "number") {
    console.info("[github] rate limit:", { cost, remaining });
  }
}

const NAME_RE = /^[A-Za-z0-9_.-]{1,100}$/;

export function isValidRepoPart(value: unknown): value is string {
  return typeof value === "string" && NAME_RE.test(value) && value !== "." && value !== "..";
}

const REST_PATH_RE =
  /^\/repos\/([^/?#]+)\/([^/?#]+)(?:\/pulls\/[1-9][0-9]{0,8}(?:\/(?:commits|reviews|comments|files))?)?(?:\?(?:per_page|page)=[0-9]{1,3}(?:&(?:per_page|page)=[0-9]{1,3})?)?$/;

/** Validates a REST path against the small allowlist this connector uses. */
export function isAllowedRestPath(path: unknown): path is string {
  if (typeof path !== "string") return false;
  const m = REST_PATH_RE.exec(path);
  return m !== null && isValidRepoPart(m[1]) && isValidRepoPart(m[2]);
}

/** GET an allowlisted REST path such as `/repos/{owner}/{repo}/pulls/{n}/commits`. */
export async function rest<T>(path: string, opts: RequestOptions): Promise<GithubResult<T>> {
  if (!isAllowedRestPath(path)) return INVALID_INPUT;
  const key = opts.cache ? scopedKey(opts, cacheKey(opts.token ?? "", `REST ${path}`, {})) : "";
  if (opts.cache) {
    const hit = opts.cache.get(key);
    if (hit !== undefined) return { ok: true, data: hit as T };
  }
  const res = await send(
    `${GITHUB_REST_BASE}${path}`,
    { method: "GET", accept: "application/vnd.github+json" },
    opts,
  );
  if (!res.ok) return res;
  if (opts.cache) opts.cache.set(key, res.data);
  return { ok: true, data: res.data as T };
}

const PUBLIC_USER_RE = /^\/users\/([A-Za-z0-9-]{1,39})$/;
const PUBLIC_REPO_RE = /^\/repos\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9_.-]{1,100})$/;
const PUBLIC_SEARCH_RE = /^\/search\/issues\?q=([^&#]{1,600})&per_page=([0-9]{1,3})$/;
const SEARCH_Q_RE = /^[A-Za-z0-9:._/\- ]{1,256}$/;

/** Allowlist for unauthenticated REST: `/users/{login}`, `/repos/{owner}/{repo}`, and `/search/issues?q=…&per_page=N`. */
export function isAllowedPublicPath(path: unknown): path is string {
  if (typeof path !== "string") return false;
  if (PUBLIC_USER_RE.test(path)) return true;
  const repo = PUBLIC_REPO_RE.exec(path);
  if (repo) return isValidRepoPart(repo[2]);
  const m = PUBLIC_SEARCH_RE.exec(path);
  if (!m) return false;
  let q: string;
  try {
    q = decodeURIComponent(m[1].replace(/\+/g, " "));
  } catch {
    return false;
  }
  const perPage = Number(m[2]);
  return SEARCH_Q_RE.test(q) && perPage >= 1 && perPage <= 100;
}

/**
 * GET an allowlisted public REST path WITHOUT any token. Used only for public
 * username lookups when this browser has no GitHub connection. GitHub limits
 * these calls (search: 10/min per IP); 403/429 become `rate_limited`.
 */
export async function publicRest<T>(path: string, opts: Omit<RequestOptions, "token">): Promise<GithubResult<T>> {
  if (!isAllowedPublicPath(path)) return INVALID_INPUT;
  const key = opts.cache ? scopedKey(opts, `PUBLIC ${path}`) : "";
  if (opts.cache) {
    const hit = opts.cache.get(key);
    if (hit !== undefined) return { ok: true, data: hit as T };
  }
  const res = await send(
    `${GITHUB_REST_BASE}${path}`,
    { method: "GET", accept: "application/vnd.github+json", anonymous: true },
    { ...opts, token: "" },
  );
  if (!res.ok) return res;
  if (opts.cache) opts.cache.set(key, res.data);
  return { ok: true, data: res.data as T };
}

// ---------------------------------------------------------------------------
// Concurrency and cache helpers

/** Maps with at most `limit` concurrent calls, keeping input order. */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  const width = Math.max(1, Math.min(Math.trunc(limit) || 1, items.length));
  let next = 0;
  async function worker(): Promise<void> {
    while (next < items.length) {
      const i = next;
      next += 1;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: width }, () => worker()));
  return results;
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Token hash prefix (16 hex chars) + query hash + variables. Never the raw token. */
export function cacheKey(token: string, query: string, variables: Record<string, unknown>): string {
  return `${sha256Hex(token).slice(0, 16)}:${sha256Hex(query).slice(0, 16)}:${JSON.stringify(variables)}`;
}

/** Cache namespace for one app session and token: `${uid}:${tokenHash}`. Keeps users' cache entries apart. */
export function cacheScope(uid: string, tokenHash: string): string {
  return `${uid}:${tokenHash}`;
}

/** 16-hex-char SHA-256 prefix of a token, for cache scoping. Never the raw token. */
export function tokenHash(token: string): string {
  return sha256Hex(token).slice(0, 16);
}

function scopedKey(opts: { cacheScope?: string }, key: string): string {
  return opts.cacheScope ? `${opts.cacheScope}|${key}` : key;
}

export interface GithubCache {
  get(key: string): unknown;
  set(key: string, value: unknown): void;
  keys(): string[];
  clear(): void;
}

export function createCache(
  ttlMs = 300_000,
  max = 200,
  now: () => number = Date.now,
): GithubCache {
  const store = new Map<string, { value: unknown; expires: number }>();
  return {
    get(key) {
      const entry = store.get(key);
      if (!entry) return undefined;
      if (entry.expires <= now()) {
        store.delete(key);
        return undefined;
      }
      return entry.value;
    },
    set(key, value) {
      store.delete(key);
      store.set(key, { value, expires: now() + ttlMs });
      while (store.size > max) {
        const oldest = store.keys().next().value;
        if (oldest === undefined) break;
        store.delete(oldest);
      }
    },
    keys() {
      return [...store.keys()];
    },
    clear() {
      store.clear();
    },
  };
}

// Core logic for the /api/github/* route handlers. No `server-only` and
// relative `.ts` imports only, so plain `node --test` can load it. Env, fetch,
// sleep, and the cache are injectable.
//
// Order of checks: config → Sec-Fetch-Site → input validation (before any
// GitHub call) → the user's token from the `si_github` cookie (401
// github_not_connected / github_expired) → GitHub calls.
//
// Filters (owner, repo, login, year/from/to, state, number, reviewDecision,
// conflicts, reviewer) are validated here and applied in the data layer: the
// PR search query, the contribution repository breakdown, and the PRs that
// review themes analyze.
//
// Scope: with no `login`, or `login` equal to the connected login, data is the
// connected account's (`scope: "connected"`). Any other `login` is a public
// profile lookup (`scope: "public"`): with a connection it uses the user's
// token against that login; with no connection, contributions and pull
// requests use GitHub's unauthenticated public REST endpoints. The connected
// account is never substituted for a requested username.
//
// Security: response bodies are built from mapped data and fixed messages
// only. The token never appears in a response or a log line. There is no
// global developer token: every call uses the signed-in browser's own grant.

import { bountyEvidence, VERIFICATION_UNAVAILABLE } from "./bounties.ts";
import {
  cacheScope,
  createCache,
  isValidRepoPart,
  tokenHash,
  mapLimit,
  type FetchLike,
  type GithubCache,
  type GithubFailure,
  type GithubResult,
  type RequestOptions,
} from "./client.ts";
import { isValidLogin } from "./config.ts";
import type { CookieJar } from "../gmail/session-core.ts";
import { summarizePrs, type OwnerType, type PrDetail, type PrSearchResult, type PrSummary } from "./mappers.ts";
import { getGithubToken, githubContext } from "./oauth.ts";
import {
  fetchAuthoredPrs,
  fetchContributions,
  fetchOwnerType,
  fetchPrDetail,
  fetchPublicOwnerType,
  fetchPublicPrs,
  fetchPublicRepoOwner,
  fetchRepoOwner,
  isValidOwner,
  isValidRepoSlug,
  MIN_YEAR,
  reposInScope,
  yearRange,
  type OwnerInfo,
  type PrSearchFilters,
  type PrStateFilter,
  type ReviewDecisionFilter,
  type YearRange,
} from "./queries.ts";
import { reviewThemes, type ReviewCommentInput } from "./review-themes.ts";

export type { CookieJar, PrStateFilter };

export interface GithubRouteDeps {
  env?: Record<string, string | undefined>;
  fetchImpl?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  cache?: GithubCache;
  now?: Date;
}

/** One cache for all requests in this server process. Keys hold a token hash, never the token. */
const sharedCache = createCache();

export const DETAIL_CONCURRENCY = 3;
export const THEMES_DEFAULT_LIMIT = 20;
export const THEMES_MIN_LIMIT = 10;
export const THEMES_MAX_LIMIT = 50;
export const BOUNTY_PR_LIMIT = 20;

export const BOUNTY_NOTE =
  "Bounty awards and payments need an award record (Drips Wave, GrantFox, or an export). None is connected, so no payout is verified.";

export const PUBLIC_NOTE =
  "Public profile without a GitHub connection: counts come from GitHub's public pull request search. Commits and the contribution calendar need a connected account.";

export const COMMIT_CAP_NOTE =
  "Commit counts come from GitHub's per-repository breakdown, which covers at most the top 50 repositories.";

export type GithubScope = "connected" | "public";

export type GithubRouteErrorCode =
  | "github_unconfigured"
  | "github_not_connected"
  | "github_expired"
  | "forbidden_origin"
  | "invalid_year"
  | "invalid_state"
  | "invalid_limit"
  | "invalid_owner"
  | "invalid_repo"
  | "invalid_number"
  | "invalid_login"
  | "invalid_range"
  | "invalid_review_decision"
  | "invalid_conflicts"
  | "invalid_reviewer"
  | "invalid_input"
  | "owner_not_found"
  | "login_not_found"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "rate_limited"
  | "public_rate_limited"
  | "github_unavailable";

const MESSAGES: Record<GithubRouteErrorCode, string> = {
  github_unconfigured: "GitHub App credentials aren't configured on this server.",
  github_not_connected: "Connect GitHub on the Connectors page.",
  github_expired: "GitHub authorization expired. Reconnect GitHub on the Connectors page.",
  forbidden_origin: "Cross-site request rejected.",
  invalid_year: "Invalid year.",
  invalid_state: "Invalid state. Use all, merged, open, or closed.",
  invalid_limit: "Invalid limit. Use a number from 10 to 50.",
  invalid_owner: "Invalid repository owner.",
  invalid_repo: "Invalid repository name.",
  invalid_number: "Invalid pull request number.",
  invalid_login: "Invalid GitHub username.",
  invalid_range: "Invalid date range. Use from/to as YYYY-MM-DD with from on or before to.",
  invalid_review_decision: "Invalid review decision. Use changes_requested, approved, or review_required.",
  invalid_conflicts: "Invalid conflicts filter. Use true or false.",
  invalid_reviewer: "Invalid reviewer username.",
  invalid_input: "Invalid input.",
  owner_not_found: "No access to this owner or it doesn't exist.",
  login_not_found: "This GitHub user doesn't exist.",
  unauthorized: "GitHub rejected the authorization. Reconnect GitHub on the Connectors page.",
  forbidden: "The GitHub App can't read this resource. Install it on the repository or organization.",
  not_found: "Not found on GitHub.",
  rate_limited: "GitHub rate limit reached. Try again later.",
  public_rate_limited:
    "GitHub's public API limit was reached (about 10 searches a minute without sign-in). Try again in a minute, or connect GitHub.",
  github_unavailable: "GitHub is unavailable. Try again later.",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export function errorResponse(code: GithubRouteErrorCode, status: number, resetAt?: string): Response {
  const body: { error: { code: GithubRouteErrorCode; message: string }; resetAt?: string } = {
    error: { code, message: MESSAGES[code] },
  };
  if (resetAt) body.resetAt = resetAt;
  return json(body, status);
}

/** 404 `{ error: { code: "owner_not_found", message, owner } }`. `owner` is a validated owner or `owner/name`. */
export function ownerNotFound(owner: string): Response {
  return json(
    { error: { code: "owner_not_found", message: `No access to ${owner} or it doesn't exist.`, owner } },
    404,
  );
}

function loginNotFound(login: string): Response {
  return json({ error: { code: "login_not_found", message: `GitHub user ${login} doesn't exist.`, login } }, 404);
}

/** Maps a client failure to a response. GraphQL and unknown errors become a generic 502. */
export function failureResponse(f: GithubFailure, anonymous = false): Response {
  switch (f.code) {
    case "invalid_input":
      return errorResponse("invalid_input", 400);
    case "unauthorized":
      return errorResponse("unauthorized", 401);
    case "forbidden":
      return errorResponse("forbidden", 403);
    case "not_found":
      return errorResponse("not_found", 404);
    case "rate_limited":
      return errorResponse(anonymous ? "public_rate_limited" : "rate_limited", 429, f.resetAt);
    default:
      return errorResponse("github_unavailable", 502);
  }
}

type PublicOpts = Omit<RequestOptions, "token"> & { now: Date };

type Ctx = {
  /** Connected login, or null for an anonymous public lookup. */
  connectedLogin: string | null;
  /** Token options; null when anonymous. */
  opts: (RequestOptions & { now: Date }) | null;
  publicOpts: PublicOpts;
  url: URL;
  now: Date;
};

/**
 * Config, then Sec-Fetch-Site, then `validate`, then the user's token from the
 * `si_github` cookie (refreshed when near expiry). Without a connection the
 * request continues anonymously only when `allowPublic` and a `login` is
 * requested; otherwise 401. Caches are scoped by app session uid and token
 * hash (`<uid>:public` for anonymous lookups).
 */
async function preflight(
  req: Request,
  jar: CookieJar,
  deps: GithubRouteDeps,
  validate?: (url: URL, now: Date) => Response | null,
  allowPublic = false,
): Promise<Response | Ctx> {
  const gh = githubContext(jar, deps.env ?? process.env);
  if (!gh) return errorResponse("github_unconfigured", 503);
  if (req.headers.get("sec-fetch-site")?.trim().toLowerCase() === "cross-site") {
    return errorResponse("forbidden_origin", 403);
  }
  const url = new URL(req.url);
  const now = deps.now ?? new Date();
  const invalid = validate?.(url, now);
  if (invalid) return invalid;
  const cache = deps.cache ?? sharedCache;
  const publicOpts: PublicOpts = {
    fetchImpl: deps.fetchImpl,
    sleep: deps.sleep,
    cache,
    cacheScope: cacheScope(gh.uid ?? "anon", "public"),
    now,
  };
  const auth = await getGithubToken(jar, gh.key, gh.uid, {
    cfg: gh.cfg,
    env: deps.env,
    fetchImpl: deps.fetchImpl,
    now: now.getTime(),
  });
  if (!auth.ok) {
    if (allowPublic && isValidLogin(url.searchParams.get("login"))) {
      return { connectedLogin: null, opts: null, publicOpts, url, now };
    }
    return errorResponse(auth.state === "expired" ? "github_expired" : "github_not_connected", 401);
  }
  return {
    connectedLogin: auth.connection.login,
    url,
    now,
    publicOpts,
    opts: {
      token: auth.token,
      fetchImpl: deps.fetchImpl,
      sleep: deps.sleep,
      cache,
      cacheScope: cacheScope(auth.connection.uid, tokenHash(auth.token)),
      now,
    },
  };
}

/** `?year=YYYY`; absent or empty means the current UTC year. Null when invalid. */
export function parseYear(raw: string | null, now: Date = new Date()): number | null {
  if (raw === null || raw === "") return now.getUTCFullYear();
  if (!/^[0-9]{4}$/.test(raw)) return null;
  const year = Number(raw);
  return yearRange(year, now) ? year : null;
}

const STATES = new Set<PrStateFilter>(["all", "merged", "open", "closed"]);

export function parseState(raw: string | null): PrStateFilter | null {
  if (raw === null || raw === "") return "all";
  return STATES.has(raw as PrStateFilter) ? (raw as PrStateFilter) : null;
}

export function parseThemesLimit(raw: string | null): number | null {
  if (raw === null || raw === "") return THEMES_DEFAULT_LIMIT;
  if (!/^[0-9]{2}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= THEMES_MIN_LIMIT && n <= THEMES_MAX_LIMIT ? n : null;
}

export function parsePrNumber(raw: string | null): number | null {
  return raw !== null && /^[1-9][0-9]{0,8}$/.test(raw) ? Number(raw) : null;
}

/** Validated request filters. */
export interface GithubFilters {
  year: number;
  /** Requested username; absent means the connected account. */
  login?: string;
  owner?: string;
  repo?: string;
  state: PrStateFilter;
  /** True when `state` was given explicitly. */
  stateGiven: boolean;
  from?: string;
  to?: string;
  number?: number;
  reviewDecision?: ReviewDecisionFilter;
  conflicts?: boolean;
  reviewer?: string;
}

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DECISIONS = new Set<ReviewDecisionFilter>(["changes_requested", "approved", "review_required"]);

function validDay(raw: string): boolean {
  const m = DAY_RE.exec(raw);
  if (!m) return false;
  const d = new Date(`${raw}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === raw && Number(m[1]) >= MIN_YEAR;
}

/** Validates every filter before any GitHub call. Returns a 400 Response for the first invalid one. */
export function parseFilters(url: URL, now: Date): GithubFilters | Response {
  const p = url.searchParams;
  const get = (k: string) => {
    const v = p.get(k);
    return v === null || v === "" ? null : v;
  };
  const yearRaw = p.get("year");
  let year = parseYear(yearRaw, now);
  if (year === null) return errorResponse("invalid_year", 400);
  const state = parseState(p.get("state"));
  if (state === null) return errorResponse("invalid_state", 400);
  const f: GithubFilters = { year, state, stateGiven: get("state") !== null };

  const login = get("login");
  if (login !== null) {
    if (!isValidLogin(login)) return errorResponse("invalid_login", 400);
    f.login = login;
  }
  const owner = get("owner");
  if (owner !== null) {
    if (!isValidOwner(owner)) return errorResponse("invalid_owner", 400);
    f.owner = owner;
  }
  const repo = get("repo");
  if (repo !== null) {
    if (!isValidRepoSlug(repo)) return errorResponse("invalid_repo", 400);
    if (f.owner && repo.split("/")[0].toLowerCase() !== f.owner.toLowerCase()) {
      return errorResponse("invalid_repo", 400);
    }
    f.repo = repo;
  }
  const from = get("from");
  const to = get("to");
  if (from !== null || to !== null) {
    if ((from !== null && !validDay(from)) || (to !== null && !validDay(to))) return errorResponse("invalid_range", 400);
    if (from !== null && to !== null && from > to) return errorResponse("invalid_range", 400);
    if (from !== null && from > now.toISOString().slice(0, 10)) return errorResponse("invalid_range", 400);
    if (from !== null) f.from = from;
    if (to !== null) f.to = to;
    // An explicit range picks the year when no year was given.
    if ((yearRaw === null || yearRaw === "") && from !== null) {
      year = Number(from.slice(0, 4));
      f.year = year;
    }
  }
  const number = get("number");
  if (number !== null) {
    const n = parsePrNumber(number);
    if (n === null) return errorResponse("invalid_number", 400);
    f.number = n;
  }
  const decision = get("reviewDecision");
  if (decision !== null) {
    if (!DECISIONS.has(decision as ReviewDecisionFilter)) return errorResponse("invalid_review_decision", 400);
    f.reviewDecision = decision as ReviewDecisionFilter;
  }
  const conflicts = get("conflicts");
  if (conflicts !== null) {
    if (conflicts !== "true" && conflicts !== "false") return errorResponse("invalid_conflicts", 400);
    f.conflicts = conflicts === "true";
  }
  const reviewer = get("reviewer");
  if (reviewer !== null) {
    if (!isValidLogin(reviewer)) return errorResponse("invalid_reviewer", 400);
    f.reviewer = reviewer;
  }
  return f;
}

function filtersOnly(extra?: (url: URL, now: Date) => Response | null) {
  return (url: URL, now: Date): Response | null => {
    const f = parseFilters(url, now);
    if (f instanceof Response) return f;
    return extra ? extra(url, now) : null;
  };
}

/** Whose data: the connected account, or a public profile. Never the connected account for another username. */
function target(ctx: Ctx, f: GithubFilters): { login: string; scope: GithubScope } {
  const connected = ctx.connectedLogin;
  if (!f.login) return { login: connected as string, scope: "connected" };
  if (connected && f.login.toLowerCase() === connected.toLowerCase()) return { login: connected, scope: "connected" };
  return { login: f.login, scope: "public" };
}

type Resolved = { owner?: OwnerInfo; repo?: string; label: string };

/**
 * Resolves the owner (org vs user, cached) or repository. Unknown or
 * inaccessible → 404 owner_not_found. Rate limits keep their own status.
 */
async function resolveScope(ctx: Ctx, f: GithubFilters): Promise<Resolved | Response> {
  if (!f.repo && !f.owner) return { label: "" };
  const anonymous = ctx.opts === null;
  const fail = (res: GithubFailure, what: string): Response =>
    res.code === "not_found" || res.code === "forbidden" ? ownerNotFound(what) : failureResponse(res, anonymous);
  if (f.repo) {
    const res = ctx.opts ? await fetchRepoOwner(f.repo, ctx.opts) : await fetchPublicRepoOwner(f.repo, ctx.publicOpts);
    if (!res.ok) return fail(res, f.repo);
    return { owner: { login: res.data.login, type: res.data.type }, repo: res.data.repo, label: `in ${res.data.repo}` };
  }
  const owner = f.owner as string;
  const res = ctx.opts ? await fetchOwnerType(owner, ctx.opts) : await fetchPublicOwnerType(owner, ctx.publicOpts);
  if (!res.ok) return fail(res, owner);
  return { owner: res.data, label: `in ${res.data.login}` };
}

/** For a public lookup, confirms the username exists (cached). */
async function checkPublicLogin(ctx: Ctx, login: string): Promise<Response | null> {
  const res = ctx.opts ? await fetchOwnerType(login, ctx.opts) : await fetchPublicOwnerType(login, ctx.publicOpts);
  if (res.ok) return res.data.type === "User" ? null : loginNotFound(login);
  return res.code === "not_found" ? loginNotFound(login) : failureResponse(res, ctx.opts === null);
}

function searchFilters(f: GithubFilters, r: Resolved, withState: boolean): PrSearchFilters {
  const out: PrSearchFilters = {};
  if (r.repo) out.repo = r.repo;
  else if (r.owner) {
    out.owner = r.owner.login;
    out.ownerType = r.owner.type;
  }
  if (withState && f.state !== "all") out.state = f.state;
  if (f.from) out.from = f.from;
  if (f.to) out.to = f.to;
  if (f.reviewDecision) out.reviewDecision = f.reviewDecision;
  if (f.reviewer) out.reviewer = f.reviewer;
  return out;
}

/** Filters the search cannot express: PR number and merge conflicts. */
function postFilter(prs: readonly PrSummary[], f: GithubFilters): PrSummary[] {
  return prs.filter(
    (pr) =>
      (f.number === undefined || pr.number === f.number) &&
      (f.conflicts === undefined || (pr.mergeable === "CONFLICTING") === f.conflicts),
  );
}

async function searchPrs(
  ctx: Ctx,
  login: string,
  f: GithubFilters,
  r: Resolved,
  withState: boolean,
): Promise<GithubResult<PrSearchResult>> {
  const filters = searchFilters(f, r, withState);
  const res = ctx.opts
    ? await fetchAuthoredPrs(login, f.year, { ...ctx.opts, filters })
    : await fetchPublicPrs(login, f.year, { ...ctx.publicOpts, filters });
  if (!res.ok) return res;
  if (f.number === undefined && f.conflicts === undefined) return res;
  const prs = postFilter(res.data.prs, f);
  return { ok: true, data: { ...res.data, prs, counts: summarizePrs(prs) } };
}

/** Echo of the applied filters for the UI. */
function appliedFilters(f: GithubFilters, r: Resolved) {
  const out: Record<string, string | number | boolean> = {};
  if (r.owner) out.owner = r.owner.login;
  if (r.repo) out.repo = r.repo;
  if (f.from) out.from = f.from;
  if (f.to) out.to = f.to;
  if (f.number !== undefined) out.number = f.number;
  if (f.reviewDecision) out.reviewDecision = f.reviewDecision;
  if (f.conflicts !== undefined) out.conflicts = f.conflicts;
  if (f.reviewer) out.reviewer = f.reviewer;
  return out;
}

function matchesState(pr: PrSummary, state: PrStateFilter): boolean {
  if (state === "all") return true;
  if (state === "merged") return pr.merged;
  if (state === "open") return pr.state === "OPEN";
  return !pr.merged && pr.state === "CLOSED";
}

function recency(pr: PrSummary): number {
  const t = Date.parse(pr.mergedAt ?? pr.closedAt ?? pr.createdAt ?? "");
  return Number.isNaN(t) ? 0 : t;
}

function prParts(pr: PrSummary): { owner: string; repo: string } | null {
  const [owner, repo] = pr.repository.nameWithOwner.split("/");
  return isValidRepoPart(owner) && isValidRepoPart(repo) ? { owner, repo } : null;
}

/**
 * Fetches PR details with at most DETAIL_CONCURRENCY requests in flight.
 * After the first rate-limit failure, remaining PRs are skipped.
 */
async function fetchDetails(
  prs: readonly PrSummary[],
  opts: RequestOptions,
): Promise<{ details: { pr: PrSummary; detail: PrDetail }[]; rateLimited: boolean; failed: number }> {
  let rateLimited = false;
  let failed = 0;
  const results = await mapLimit(prs, DETAIL_CONCURRENCY, async (pr) => {
    if (rateLimited) return null;
    const parts = prParts(pr);
    if (!parts) {
      failed += 1;
      return null;
    }
    const res = await fetchPrDetail(parts.owner, parts.repo, pr.number, opts);
    if (res.ok) return { pr, detail: res.data };
    if (res.code === "rate_limited") rateLimited = true;
    failed += 1;
    return null;
  });
  const details = results.filter((r): r is { pr: PrSummary; detail: PrDetail } => r !== null);
  return { details, rateLimited, failed };
}

// ---------- GET /api/github/status ----------

export type GithubStatusBody = {
  configured: boolean;
  connected: boolean;
  login?: string;
  url?: string;
  expiresAt?: number;
  expired?: true;
};

/** `{ configured, connected, login?, url?, expiresAt? }`. Reads the cookie only; no GitHub API call unless a refresh is due. */
export async function handleGithubStatus(req: Request, jar: CookieJar, deps: GithubRouteDeps = {}): Promise<Response> {
  const gh = githubContext(jar, deps.env ?? process.env);
  if (!gh) return json({ configured: false, connected: false } satisfies GithubStatusBody);
  if (req.headers.get("sec-fetch-site")?.trim().toLowerCase() === "cross-site") {
    return errorResponse("forbidden_origin", 403);
  }
  const auth = await getGithubToken(jar, gh.key, gh.uid, {
    cfg: gh.cfg,
    fetchImpl: deps.fetchImpl,
    now: (deps.now ?? new Date()).getTime(),
  });
  if (!auth.ok) {
    const body: GithubStatusBody = { configured: true, connected: false };
    if (auth.state === "expired") body.expired = true;
    return json(body);
  }
  const { login, expiresAt } = auth.connection;
  const body: GithubStatusBody = { configured: true, connected: true, login, url: `https://github.com/${login}` };
  if (expiresAt !== undefined) body.expiresAt = expiresAt;
  return json(body);
}

// ---------- GET /api/github/contributions ----------

/** Contributions limited to an owner or repository, or a public lookup without a token. */
export interface ScopedContributions {
  kind: "scoped";
  scope: GithubScope;
  login: string;
  year: number;
  owner?: string;
  ownerType?: OwnerType;
  repo?: string;
  /** "in thesysdev", "in owner/name", or "" for an unscoped public lookup. */
  label: string;
  /** Null when unavailable (public lookup without a token). */
  commits: number | null;
  pullRequests: number;
  counts: { merged: number; open: number; closedUnmerged: number };
  repositories: { nameWithOwner: string; url: string; commits: number | null; pullRequests: number }[];
  partial: boolean;
  notes: string[];
  profileUrl: string;
  sourceUrl: string;
}

/** Contribution range: the year, or from/to when both fall in that year. Null when the range spans years. */
function contributionRange(f: GithubFilters, now: Date): YearRange | null {
  const base = yearRange(f.year, now);
  if (!base) return null;
  if (!f.from && !f.to) return base;
  const from = f.from ?? `${f.year}-01-01`;
  const to = f.to ?? `${f.year}-12-31`;
  if (from.slice(0, 4) !== String(f.year) || to.slice(0, 4) !== String(f.year)) return null;
  const end = new Date(`${to}T23:59:59Z`);
  return {
    year: f.year,
    from: new Date(`${from}T00:00:00Z`).toISOString(),
    to: (end.getTime() > now.getTime() ? now : end).toISOString(),
  };
}

export async function handleContributions(req: Request, jar: CookieJar, deps: GithubRouteDeps = {}): Promise<Response> {
  const ctx = await preflight(req, jar, deps, filtersOnly(), true);
  if (ctx instanceof Response) return ctx;
  const f = parseFilters(ctx.url, ctx.now) as GithubFilters;
  const range = contributionRange(f, ctx.now);
  if (!range) return errorResponse("invalid_range", 400);
  const { login, scope } = target(ctx, f);
  if (scope === "public") {
    const missing = await checkPublicLogin(ctx, login);
    if (missing) return missing;
  }
  const resolved = await resolveScope(ctx, f);
  if (resolved instanceof Response) return resolved;
  const scoped = Boolean(resolved.owner);

  if (ctx.opts && !scoped) {
    const res = await fetchContributions(login, f.year, { ...ctx.opts, range });
    return res.ok ? json({ ...res.data, scope, login }) : failureResponse(res);
  }

  const prs = await searchPrs(ctx, login, f, resolved, false);
  if (!prs.ok) return failureResponse(prs, ctx.opts === null);
  const notes: string[] = [];
  let commitRepos: { nameWithOwner: string; url: string; commits: number }[] = [];
  let commits: number | null = null;
  if (ctx.opts) {
    const contrib = await fetchContributions(login, f.year, { ...ctx.opts, range });
    if (!contrib.ok) return failureResponse(contrib);
    commitRepos = reposInScope(contrib.data.repositories, { owner: resolved.owner?.login, repo: resolved.repo });
    commits = commitRepos.reduce((sum, r) => sum + r.commits, 0);
    notes.push(COMMIT_CAP_NOTE);
  } else {
    notes.push(PUBLIC_NOTE);
  }

  const rows = new Map<string, ScopedContributions["repositories"][number]>();
  for (const r of commitRepos) {
    rows.set(r.nameWithOwner.toLowerCase(), { nameWithOwner: r.nameWithOwner, url: r.url, commits: r.commits, pullRequests: 0 });
  }
  for (const pr of prs.data.prs) {
    const key = pr.repository.nameWithOwner.toLowerCase();
    const row = rows.get(key) ?? {
      nameWithOwner: pr.repository.nameWithOwner,
      url: pr.repository.url,
      commits: ctx.opts ? 0 : null,
      pullRequests: 0,
    };
    row.pullRequests += 1;
    rows.set(key, row);
  }
  const repositories = [...rows.values()]
    .filter((r) => (r.commits ?? 0) + r.pullRequests > 0)
    .sort(
      (a, b) =>
        (b.commits ?? 0) + b.pullRequests - ((a.commits ?? 0) + a.pullRequests) ||
        a.nameWithOwner.localeCompare(b.nameWithOwner),
    );

  const { merged, open, closedUnmerged } = prs.data.counts;
  const body: ScopedContributions = {
    kind: "scoped",
    scope,
    login,
    year: f.year,
    label: resolved.label,
    commits,
    pullRequests: prs.data.partial ? prs.data.issueCount : prs.data.prs.length,
    counts: { merged, open, closedUnmerged },
    repositories,
    partial: prs.data.partial,
    notes,
    profileUrl: `https://github.com/${login}`,
    sourceUrl: prs.data.sourceUrl,
  };
  if (resolved.owner) {
    body.owner = resolved.owner.login;
    body.ownerType = resolved.owner.type;
  }
  if (resolved.repo) body.repo = resolved.repo;
  return json(body);
}

// ---------- GET /api/github/pull-requests ----------

export async function handlePullRequests(req: Request, jar: CookieJar, deps: GithubRouteDeps = {}): Promise<Response> {
  const ctx = await preflight(req, jar, deps, filtersOnly(), true);
  if (ctx instanceof Response) return ctx;
  const f = parseFilters(ctx.url, ctx.now) as GithubFilters;
  const { login, scope } = target(ctx, f);
  if (scope === "public") {
    const missing = await checkPublicLogin(ctx, login);
    if (missing) return missing;
  }
  const resolved = await resolveScope(ctx, f);
  if (resolved instanceof Response) return resolved;
  // State is applied to the list below so the counts cover every state in scope.
  const res = await searchPrs(ctx, login, f, resolved, false);
  if (!res.ok) return failureResponse(res, ctx.opts === null);
  const { merged, open, closedUnmerged, conflicts, changesRequested } = res.data.counts;
  return json({
    year: f.year,
    login: res.data.login,
    scope,
    label: resolved.label,
    filters: appliedFilters(f, resolved),
    state: f.state,
    total: res.data.counts.total,
    issueCount: res.data.issueCount,
    counts: { merged, open, closedUnmerged, conflicts, changesRequested },
    // REST search (public, no token) has no review decision or mergeability.
    detailed: ctx.opts !== null,
    prs: res.data.prs.filter((pr) => matchesState(pr, f.state)),
    partial: res.data.partial,
    sourceUrl: res.data.sourceUrl,
  });
}

// ---------- GET /api/github/pull-request ----------

export async function handlePullRequest(req: Request, jar: CookieJar, deps: GithubRouteDeps = {}): Promise<Response> {
  const ctx = await preflight(req, jar, deps, (url) => {
    const p = url.searchParams;
    if (!isValidRepoPart(p.get("owner"))) return errorResponse("invalid_owner", 400);
    if (!isValidRepoPart(p.get("repo"))) return errorResponse("invalid_repo", 400);
    if (parsePrNumber(p.get("number")) === null) return errorResponse("invalid_number", 400);
    return null;
  });
  if (ctx instanceof Response) return ctx;
  const opts = ctx.opts as RequestOptions;
  const p = ctx.url.searchParams;
  const res = await fetchPrDetail(p.get("owner") as string, p.get("repo") as string, parsePrNumber(p.get("number")) as number, opts);
  return res.ok ? json(res.data) : failureResponse(res);
}

// ---------- GET /api/github/review-themes ----------

export async function handleReviewThemes(req: Request, jar: CookieJar, deps: GithubRouteDeps = {}): Promise<Response> {
  const ctx = await preflight(
    req,
    jar,
    deps,
    filtersOnly((url) => (parseThemesLimit(url.searchParams.get("limit")) === null ? errorResponse("invalid_limit", 400) : null)),
  );
  if (ctx instanceof Response) return ctx;
  const opts = ctx.opts as RequestOptions & { now: Date };
  const f = parseFilters(ctx.url, ctx.now) as GithubFilters;
  const limit = parseThemesLimit(ctx.url.searchParams.get("limit")) as number;
  const { login, scope } = target(ctx, f);
  if (scope === "public") {
    const missing = await checkPublicLogin(ctx, login);
    if (missing) return missing;
  }
  const resolved = await resolveScope(ctx, f);
  if (resolved instanceof Response) return resolved;
  // An explicit state goes into the search; by default only finished PRs are analyzed.
  const list = await searchPrs(ctx, login, f, resolved, f.stateGiven);
  if (!list.ok) return failureResponse(list);

  const candidates = (f.stateGiven ? list.data.prs : list.data.prs.filter((pr) => pr.state !== "OPEN")).sort(
    (a, b) => recency(b) - recency(a),
  );
  const selected = candidates.slice(0, limit);
  const { details, rateLimited, failed } = await fetchDetails(selected, opts);

  const comments: ReviewCommentInput[] = [];
  for (const { detail } of details) {
    const base = { prUrl: detail.url, prTitle: detail.title };
    for (const r of [...detail.reviews, ...detail.coderabbit.reviews]) {
      comments.push({ ...base, author: r.author, body: r.body, url: r.url });
    }
    for (const c of [...detail.reviewComments, ...detail.issueComments, ...detail.coderabbit.comments]) {
      const input: ReviewCommentInput = { ...base, author: c.author, body: c.body, url: c.url };
      if (c.path !== undefined) {
        input.path = c.path;
        input.line = c.line ?? null;
      }
      comments.push(input);
    }
  }
  const themes = reviewThemes(comments, { excludeAuthors: [login] });

  return json({
    year: f.year,
    login,
    scope,
    label: resolved.label,
    filters: appliedFilters(f, resolved),
    themes: themes.human,
    coderabbitThemes: themes.coderabbit,
    items: themes.items.human,
    coderabbitItems: themes.items.coderabbit,
    analyzedPrs: details.length,
    totalPrs: candidates.length,
    prUrls: details.map((d) => d.detail.url),
    partial: list.data.partial || rateLimited || failed > 0 || candidates.length > selected.length,
    rateLimited,
    sourceUrl: list.data.sourceUrl,
  });
}

// ---------- GET /api/github/bounties ----------

export async function handleBounties(req: Request, jar: CookieJar, deps: GithubRouteDeps = {}): Promise<Response> {
  const ctx = await preflight(req, jar, deps, filtersOnly());
  if (ctx instanceof Response) return ctx;
  const opts = ctx.opts as RequestOptions & { now: Date };
  const f = parseFilters(ctx.url, ctx.now) as GithubFilters;
  const { login, scope } = target(ctx, f);
  if (scope === "public") {
    const missing = await checkPublicLogin(ctx, login);
    if (missing) return missing;
  }
  const resolved = await resolveScope(ctx, f);
  if (resolved instanceof Response) return resolved;
  const list = await searchPrs(ctx, login, f, resolved, f.stateGiven);
  if (!list.ok) return failureResponse(list);

  // Labels and comments come from PR details, so only the most recent PRs are checked.
  const recent = [...list.data.prs].sort((a, b) => recency(b) - recency(a)).slice(0, BOUNTY_PR_LIMIT);
  const { details, rateLimited, failed } = await fetchDetails(recent, opts);
  const labelsByPr: Record<string, string[]> = {};
  const commentsByPr: Record<string, { author: string; body: string }[]> = {};
  for (const { detail } of details) {
    labelsByPr[detail.url] = detail.labels;
    commentsByPr[detail.url] = detail.issueComments.map((c) => ({ author: c.author, body: c.body }));
  }
  const evidence = bountyEvidence(
    details.map(({ detail }) => ({ url: detail.url, merged: detail.merged })),
    labelsByPr,
    commentsByPr,
  );

  return json({
    year: f.year,
    login,
    scope,
    label: resolved.label,
    filters: appliedFilters(f, resolved),
    evidence,
    verification: "unavailable",
    award: VERIFICATION_UNAVAILABLE,
    note: BOUNTY_NOTE,
    analyzedPrs: details.length,
    totalPrs: list.data.prs.length,
    partial: list.data.partial || rateLimited || failed > 0 || list.data.prs.length > recent.length,
    rateLimited,
    sourceUrl: list.data.sourceUrl,
  });
}

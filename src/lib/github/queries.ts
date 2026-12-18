// Bounded GitHub GraphQL queries and the fetchers that run them. No
// `server-only` and relative imports only, so plain `node --test` can load it.
// All variables are validated before a request is sent.

import {
  graphql,
  isValidRepoPart,
  publicRest,
  type GithubFailure,
  type GithubResult,
  type RequestOptions,
} from "./client.ts";
import { isValidLogin } from "./config.ts";
import {
  summarizePrs,
  toContributions,
  toPrDetail,
  toPrSummary,
  toPrSummaryFromRest,
  type ContributionRepository,
  type Contributions,
  type OwnerType,
  type PrDetail,
  type PrSearchResult,
  type PrSummary,
} from "./mappers.ts";

export const MIN_YEAR = 2008;
export const PR_PAGE_SIZE = 50;
export const MAX_PR_PAGES = 10;

const INVALID_INPUT: GithubFailure = { ok: false, status: 400, code: "invalid_input" };
const NOT_FOUND: GithubFailure = { ok: false, status: 404, code: "not_found" };

export const VIEWER_QUERY = `query Viewer { viewer { login name url } }`;

const REPO_FIELDS = `repository { nameWithOwner url owner { login __typename } isPrivate }`;

export const CONTRIBUTIONS_QUERY = `query Contributions($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) {
    contributionsCollection(from: $from, to: $to) {
      totalCommitContributions
      totalPullRequestContributions
      totalPullRequestReviewContributions
      totalIssueContributions
      totalRepositoryContributions
      restrictedContributionsCount
      contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } }
      commitContributionsByRepository(maxRepositories: 50) { ${REPO_FIELDS} contributions { totalCount } }
      pullRequestContributionsByRepository(maxRepositories: 50) { ${REPO_FIELDS} contributions { totalCount } }
    }
  }
}`;

export const PR_SEARCH_QUERY = `query AuthoredPrs($q: String!, $after: String) {
  search(query: $q, type: ISSUE, first: ${PR_PAGE_SIZE}, after: $after) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on PullRequest {
        id number title url state merged mergedAt createdAt closedAt isDraft
        repository { nameWithOwner url owner { login __typename } }
        reviewDecision mergeable additions deletions changedFiles
        reviews(first: 0) { totalCount }
        comments(first: 0) { totalCount }
      }
    }
  }
}`;

export const PR_DETAIL_QUERY = `query PrDetail($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      title url state merged mergedAt createdAt baseRefName headRefName baseRefOid headRefOid
      mergeable reviewDecision author { login }
      reviews(first: 50) { nodes { author { login } state submittedAt url body } }
      reviewThreads(first: 50) { nodes { isResolved comments(first: 10) { nodes { author { login } body url createdAt path line originalLine } } } }
      comments(first: 50) { nodes { author { login } body url createdAt } }
      commits(first: 100) { nodes { commit { oid messageHeadline committedDate url parents(first: 2) { nodes { oid } } } } }
      timelineItems(first: 50, itemTypes: [PULL_REQUEST_COMMIT, REVIEW_REQUESTED_EVENT, PULL_REQUEST_REVIEW, MERGED_EVENT, CLOSED_EVENT, REOPENED_EVENT, HEAD_REF_FORCE_PUSHED_EVENT, LABELED_EVENT]) {
        nodes {
          __typename
          ... on MergedEvent { createdAt url }
          ... on ClosedEvent { createdAt url }
          ... on ReopenedEvent { createdAt }
          ... on ReviewRequestedEvent { createdAt }
          ... on PullRequestReview { submittedAt state author { login } url }
          ... on HeadRefForcePushedEvent { createdAt }
          ... on LabeledEvent { createdAt label { name } }
        }
      }
      labels(first: 20) { nodes { name } }
    }
  }
}`;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export interface YearRange {
  year: number;
  /** ISO DateTime, Jan 1 00:00:00Z. */
  from: string;
  /** ISO DateTime, min(Dec 31 23:59:59Z, now). */
  to: string;
}

/** Bounds a calendar year to [Jan 1, min(Dec 31, now)]; null for years < 2008 or in the future. */
export function yearRange(year: unknown, now: Date = new Date()): YearRange | null {
  if (typeof year !== "number" || !Number.isInteger(year)) return null;
  const current = now.getUTCFullYear();
  if (year < MIN_YEAR || year > current) return null;
  const from = new Date(Date.UTC(year, 0, 1, 0, 0, 0));
  const end = new Date(Date.UTC(year, 11, 31, 23, 59, 59));
  const to = end.getTime() > now.getTime() ? now : end;
  return { year, from: from.toISOString(), to: to.toISOString() };
}

export async function fetchViewer(
  opts: RequestOptions,
): Promise<GithubResult<{ login: string; name: string; url: string }>> {
  const res = await graphql<{ viewer?: unknown }>(VIEWER_QUERY, {}, opts);
  if (!res.ok) return res;
  const v = res.data.viewer;
  if (!isObject(v) || !isValidLogin(v.login)) return { ok: false, status: 502, code: "github_unavailable" };
  return {
    ok: true,
    data: {
      login: v.login,
      name: typeof v.name === "string" ? v.name.slice(0, 200) : "",
      url: `https://github.com/${v.login}`,
    },
  };
}

export async function fetchContributions(
  login: string,
  year: number,
  opts: RequestOptions & { now?: Date; range?: YearRange },
): Promise<GithubResult<Contributions>> {
  if (!isValidLogin(login)) return INVALID_INPUT;
  const range = opts.range && opts.range.year === year ? opts.range : yearRange(year, opts.now);
  if (!range) return INVALID_INPUT;
  const res = await graphql<{ user?: unknown }>(
    CONTRIBUTIONS_QUERY,
    { login, from: range.from, to: range.to },
    opts,
  );
  if (!res.ok) return res;
  const mapped = toContributions(res.data, { login, ...range });
  return mapped ? { ok: true, data: mapped } : NOT_FOUND;
}

// ---------------------------------------------------------------------------
// Filters

export type PrStateFilter = "all" | "merged" | "open" | "closed";
export type ReviewDecisionFilter = "changes_requested" | "approved" | "review_required";

/** Owner (org or user) login: GitHub's 39-char limit, letters, digits, and hyphens. */
export const OWNER_RE = /^[A-Za-z0-9-]{1,39}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidOwner(value: unknown): value is string {
  return typeof value === "string" && OWNER_RE.test(value);
}

/** `owner/name` with a valid owner and repository name. */
export function isValidRepoSlug(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const parts = value.split("/");
  return parts.length === 2 && isValidOwner(parts[0]) && isValidRepoPart(parts[1]);
}

/** Search filters that go into the GitHub PR search query. All values must be validated first. */
export interface PrSearchFilters {
  /** Org or user login. Ignored when `repo` is set. */
  owner?: string;
  /** Decides `org:` vs `user:`; resolved with `fetchOwnerType`. Defaults to `org:`. */
  ownerType?: OwnerType;
  /** `owner/name`. */
  repo?: string;
  state?: PrStateFilter;
  /** YYYY-MM-DD; default Jan 1 of the year. */
  from?: string;
  /** YYYY-MM-DD; default Dec 31 of the year. */
  to?: string;
  reviewDecision?: ReviewDecisionFilter;
  /** Login of a reviewer (`reviewed-by:`). */
  reviewer?: string;
}

const REVIEW_QUALIFIER: Record<ReviewDecisionFilter, string> = {
  changes_requested: "review:changes_requested",
  approved: "review:approved",
  review_required: "review:required",
};

const STATE_QUALIFIER: Record<Exclude<PrStateFilter, "all">, string> = {
  merged: "is:merged",
  open: "is:open",
  closed: "is:closed is:unmerged",
};

/**
 * GitHub search query for PRs authored by `login`. With no filters this is
 * `author:<login> is:pr created:<year>-01-01..<year>-12-31`. Invalid filter
 * values are dropped, never interpolated.
 */
export function prSearchQuery(login: string, year: number, f: PrSearchFilters = {}): string {
  const parts = [`author:${login}`, "is:pr"];
  if (f.repo !== undefined && isValidRepoSlug(f.repo)) parts.push(`repo:${f.repo}`);
  else if (f.owner !== undefined && isValidOwner(f.owner)) {
    parts.push(`${f.ownerType === "User" ? "user" : "org"}:${f.owner}`);
  }
  if (f.state && f.state !== "all" && STATE_QUALIFIER[f.state]) parts.push(STATE_QUALIFIER[f.state]);
  if (f.reviewDecision && REVIEW_QUALIFIER[f.reviewDecision]) parts.push(REVIEW_QUALIFIER[f.reviewDecision]);
  if (f.reviewer !== undefined && isValidLogin(f.reviewer)) parts.push(`reviewed-by:${f.reviewer}`);
  const from = f.from !== undefined && DAY_RE.test(f.from) ? f.from : `${year}-01-01`;
  const to = f.to !== undefined && DAY_RE.test(f.to) ? f.to : `${year}-12-31`;
  parts.push(`created:${from}..${to}`);
  return parts.join(" ");
}

export function prSearchUrl(q: string): string {
  return `https://github.com/search?type=pullrequests&q=${encodeURIComponent(q)}`;
}

// ---------------------------------------------------------------------------
// Owner type (org vs user)

export const OWNER_TYPE_QUERY = `query OwnerType($login: String!) { repositoryOwner(login: $login) { __typename login } }`;

export interface OwnerInfo {
  login: string;
  type: OwnerType;
}

/** Resolves an owner to Organization or User. Cached through `opts.cache`. Missing owner → not_found. */
export async function fetchOwnerType(owner: string, opts: RequestOptions): Promise<GithubResult<OwnerInfo>> {
  if (!isValidOwner(owner)) return INVALID_INPUT;
  const res = await graphql<{ repositoryOwner?: unknown }>(OWNER_TYPE_QUERY, { login: owner }, opts);
  if (!res.ok) return res;
  const o = res.data.repositoryOwner;
  if (!isObject(o) || (o.__typename !== "Organization" && o.__typename !== "User")) return NOT_FOUND;
  const login = typeof o.login === "string" && isValidOwner(o.login) ? o.login : owner;
  return { ok: true, data: { login, type: o.__typename } };
}

/** Same as `fetchOwnerType` through unauthenticated REST `/users/{login}`. */
export async function fetchPublicOwnerType(
  owner: string,
  opts: Omit<RequestOptions, "token">,
): Promise<GithubResult<OwnerInfo>> {
  if (!isValidOwner(owner)) return INVALID_INPUT;
  const res = await publicRest<unknown>(`/users/${owner}`, opts);
  if (!res.ok) return res;
  const o = res.data;
  if (!isObject(o) || (o.type !== "Organization" && o.type !== "User")) return NOT_FOUND;
  const login = typeof o.login === "string" && isValidOwner(o.login) ? o.login : owner;
  return { ok: true, data: { login, type: o.type } };
}

export const REPO_INFO_QUERY = `query RepoInfo($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) { nameWithOwner owner { login __typename } }
}`;

/** Resolves `owner/name` to its canonical name and owner type. Missing or inaccessible → not_found. */
export async function fetchRepoOwner(
  slug: string,
  opts: RequestOptions,
): Promise<GithubResult<OwnerInfo & { repo: string }>> {
  if (!isValidRepoSlug(slug)) return INVALID_INPUT;
  const [owner, name] = slug.split("/");
  const res = await graphql<{ repository?: unknown }>(REPO_INFO_QUERY, { owner, name }, opts);
  if (!res.ok) return res;
  const r = res.data.repository;
  if (!isObject(r) || !isObject(r.owner)) return NOT_FOUND;
  const type: OwnerType = r.owner.__typename === "Organization" ? "Organization" : "User";
  const repo = typeof r.nameWithOwner === "string" && isValidRepoSlug(r.nameWithOwner) ? r.nameWithOwner : slug;
  return { ok: true, data: { login: repo.split("/")[0], type, repo } };
}

/** Same as `fetchRepoOwner` through unauthenticated REST `/repos/{owner}/{repo}`. */
export async function fetchPublicRepoOwner(
  slug: string,
  opts: Omit<RequestOptions, "token">,
): Promise<GithubResult<OwnerInfo & { repo: string }>> {
  if (!isValidRepoSlug(slug)) return INVALID_INPUT;
  const res = await publicRest<unknown>(`/repos/${slug}`, opts);
  if (!res.ok) return res;
  const r = res.data;
  if (!isObject(r) || !isObject(r.owner)) return NOT_FOUND;
  const type: OwnerType = r.owner.type === "Organization" ? "Organization" : "User";
  const repo = typeof r.full_name === "string" && isValidRepoSlug(r.full_name) ? r.full_name : slug;
  return { ok: true, data: { login: repo.split("/")[0], type, repo } };
}

// ---------------------------------------------------------------------------
// Scoped contributions

export interface ContributionScope {
  owner?: string;
  repo?: string;
}

/** Keeps only repositories in the scope (owner or `owner/name`, case-insensitive). */
export function reposInScope(repos: readonly ContributionRepository[], scope: ContributionScope): ContributionRepository[] {
  const repo = scope.repo?.toLowerCase();
  const owner = scope.owner?.toLowerCase();
  return repos.filter((r) =>
    repo ? r.nameWithOwner.toLowerCase() === repo : owner ? r.owner.toLowerCase() === owner : true,
  );
}

export async function fetchAuthoredPrs(
  login: string,
  year: number,
  opts: RequestOptions & { now?: Date; maxPages?: number; filters?: PrSearchFilters },
): Promise<GithubResult<PrSearchResult>> {
  if (!isValidLogin(login)) return INVALID_INPUT;
  if (!yearRange(year, opts.now)) return INVALID_INPUT;
  const maxPages = Math.min(MAX_PR_PAGES, Math.max(1, Math.trunc(opts.maxPages ?? MAX_PR_PAGES)));
  const q = prSearchQuery(login, year, opts.filters);

  const byId = new Map<string, PrSummary>();
  let issueCount = 0;
  let after: string | null = null;
  let partial = false;

  for (let page = 0; page < maxPages; page += 1) {
    const res: GithubResult<{ search?: unknown }> = await graphql<{ search?: unknown }>(
      PR_SEARCH_QUERY,
      { q, after },
      opts,
    );
    if (!res.ok) {
      // Keep what was already fetched when a later page fails.
      if (page === 0) return res;
      partial = true;
      break;
    }
    const search = res.data.search;
    if (!isObject(search)) break;
    if (typeof search.issueCount === "number" && Number.isFinite(search.issueCount)) {
      issueCount = Math.max(0, Math.trunc(search.issueCount));
    }
    if (Array.isArray(search.nodes)) {
      for (const node of search.nodes) {
        const pr = toPrSummary(node);
        if (pr && !byId.has(pr.id)) byId.set(pr.id, pr);
      }
    }
    const info = isObject(search.pageInfo) ? search.pageInfo : {};
    const hasNext = info.hasNextPage === true && typeof info.endCursor === "string" && info.endCursor !== "";
    if (!hasNext) break;
    if (page === maxPages - 1) {
      partial = true;
      break;
    }
    after = info.endCursor as string;
  }

  const prs = [...byId.values()];
  return {
    ok: true,
    data: { year, login, issueCount, prs, counts: summarizePrs(prs), partial, sourceUrl: prSearchUrl(q) },
  };
}

export const PUBLIC_PR_PAGE_SIZE = 100;

/**
 * Public PR search for `login` WITHOUT a token (REST `/search/issues`, one
 * page of 100). GitHub allows about 10 unauthenticated searches a minute.
 */
export async function fetchPublicPrs(
  login: string,
  year: number,
  opts: Omit<RequestOptions, "token"> & { now?: Date; filters?: PrSearchFilters },
): Promise<GithubResult<PrSearchResult>> {
  if (!isValidLogin(login)) return INVALID_INPUT;
  if (!yearRange(year, opts.now)) return INVALID_INPUT;
  const q = prSearchQuery(login, year, opts.filters);
  const path = `/search/issues?q=${encodeURIComponent(q).replace(/%20/g, "+")}&per_page=${PUBLIC_PR_PAGE_SIZE}`;
  const res = await publicRest<unknown>(path, opts);
  if (!res.ok) return res;
  const body = res.data;
  if (!isObject(body)) return { ok: false, status: 502, code: "github_unavailable" };
  const byId = new Map<string, PrSummary>();
  if (Array.isArray(body.items)) {
    for (const item of body.items) {
      const pr = toPrSummaryFromRest(item);
      if (pr && !byId.has(pr.id)) byId.set(pr.id, pr);
    }
  }
  const prs = [...byId.values()];
  const issueCount =
    typeof body.total_count === "number" && Number.isFinite(body.total_count) ? Math.max(0, Math.trunc(body.total_count)) : prs.length;
  const partial = issueCount > prs.length || body.incomplete_results === true;
  return {
    ok: true,
    data: { year, login, issueCount, prs, counts: summarizePrs(prs), partial, sourceUrl: prSearchUrl(q) },
  };
}

export async function fetchPrDetail(
  owner: string,
  repo: string,
  number: number,
  opts: RequestOptions,
): Promise<GithubResult<PrDetail>> {
  if (!isValidRepoPart(owner) || !isValidRepoPart(repo)) return INVALID_INPUT;
  if (!Number.isInteger(number) || number < 1 || number > 999_999_999) return INVALID_INPUT;
  const res = await graphql<{ repository?: unknown }>(PR_DETAIL_QUERY, { owner, repo, number }, opts);
  if (!res.ok) return res;
  const repository = res.data.repository;
  const detail = isObject(repository) ? toPrDetail(repository.pullRequest, { owner, repo, number }) : null;
  return detail ? { ok: true, data: detail } : NOT_FOUND;
}

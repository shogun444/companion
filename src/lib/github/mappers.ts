// Pure mappers from GitHub GraphQL responses to connector view models.
// Inputs from GitHub are untrusted; mappers never throw. URLs are kept only
// when they point at https://github.com. Bodies are truncated.

export const MAX_BODY_CHARS = 2_000;
const CODERABBIT_RE = /^coderabbit/i;
const OID_RE = /^[0-9a-f]{40}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown, max = 500): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : 0;
}

function nodes(value: unknown): unknown[] {
  return isObject(value) && Array.isArray(value.nodes) ? value.nodes : [];
}

/** Keeps only https://github.com URLs. */
export function githubUrl(value: unknown): string {
  if (typeof value !== "string" || value.length > 2_000) return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "github.com" ? url.toString() : "";
  } catch {
    return "";
  }
}

function isoOrNull(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function truncateBody(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.length > MAX_BODY_CHARS ? `${value.slice(0, MAX_BODY_CHARS - 1)}…` : value;
}

function authorLogin(value: unknown): string {
  return isObject(value) && typeof value.login === "string" && value.login !== ""
    ? value.login.slice(0, 100)
    : "ghost";
}

export function isCoderabbit(login: string): boolean {
  return CODERABBIT_RE.test(login);
}

// ---------------------------------------------------------------------------
// Contributions

export type OwnerType = "User" | "Organization";

export interface ContributionRepository {
  nameWithOwner: string;
  url: string;
  owner: string;
  ownerType: OwnerType;
  isPrivate: boolean;
  commits: number;
  pullRequests: number;
}

export interface Contributions {
  year: number;
  total: number;
  byType: {
    commits: number;
    pullRequests: number;
    reviews: number;
    issues: number;
    repositories: number;
    restricted: number;
  };
  calendarWeeks: { date: string; count: number }[][];
  monthly: { month: string; count: number }[];
  repositories: ContributionRepository[];
  organizations: { login: string; url: string; repositories: number; contributions: number }[];
  sourceUrl: string;
}

function readRepo(value: unknown): Omit<ContributionRepository, "commits" | "pullRequests"> | null {
  if (!isObject(value) || typeof value.nameWithOwner !== "string") return null;
  const name = value.nameWithOwner;
  if (!/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(name)) return null;
  const owner = isObject(value.owner) && typeof value.owner.login === "string" ? value.owner.login : name.split("/")[0];
  const ownerType: OwnerType =
    isObject(value.owner) && value.owner.__typename === "Organization" ? "Organization" : "User";
  return {
    nameWithOwner: name,
    url: githubUrl(value.url) || `https://github.com/${name}`,
    owner: owner.slice(0, 100),
    ownerType,
    isPrivate: value.isPrivate === true,
  };
}

export function toContributions(
  data: unknown,
  ctx: { login: string; year: number; from: string; to: string },
): Contributions | null {
  try {
    if (!isObject(data) || !isObject(data.user)) return null;
    const c = data.user.contributionsCollection;
    if (!isObject(c)) return null;
    const prefix = `${ctx.year}-`;

    const calendar = isObject(c.contributionCalendar) ? c.contributionCalendar : {};
    const calendarWeeks: { date: string; count: number }[][] = [];
    const byMonth = new Map<string, number>();
    if (Array.isArray(calendar.weeks)) {
      for (const week of calendar.weeks) {
        if (!isObject(week) || !Array.isArray(week.contributionDays)) continue;
        const days: { date: string; count: number }[] = [];
        for (const day of week.contributionDays) {
          if (!isObject(day) || typeof day.date !== "string" || !DATE_RE.test(day.date)) continue;
          const count = num(day.contributionCount);
          days.push({ date: day.date, count });
          if (day.date.startsWith(prefix)) {
            const month = day.date.slice(0, 7);
            byMonth.set(month, (byMonth.get(month) ?? 0) + count);
          }
        }
        if (days.length > 0) calendarWeeks.push(days);
      }
    }

    const lastMonth = Number(ctx.to.slice(5, 7)) || 12;
    const monthly: { month: string; count: number }[] = [];
    for (let m = 1; m <= lastMonth; m += 1) {
      const month = `${ctx.year}-${String(m).padStart(2, "0")}`;
      monthly.push({ month, count: byMonth.get(month) ?? 0 });
    }

    const repos = new Map<string, ContributionRepository>();
    const addRepos = (list: unknown, field: "commits" | "pullRequests") => {
      if (!Array.isArray(list)) return;
      for (const entry of list) {
        if (!isObject(entry)) continue;
        const repo = readRepo(entry.repository);
        if (!repo) continue;
        const count = isObject(entry.contributions) ? num(entry.contributions.totalCount) : 0;
        const existing = repos.get(repo.nameWithOwner) ?? { ...repo, commits: 0, pullRequests: 0 };
        existing[field] += count;
        repos.set(repo.nameWithOwner, existing);
      }
    };
    addRepos(c.commitContributionsByRepository, "commits");
    addRepos(c.pullRequestContributionsByRepository, "pullRequests");
    const repositories = [...repos.values()].sort(
      (a, b) =>
        b.commits + b.pullRequests - (a.commits + a.pullRequests) ||
        a.nameWithOwner.localeCompare(b.nameWithOwner),
    );

    const orgs = new Map<string, { login: string; url: string; repositories: number; contributions: number }>();
    for (const r of repositories) {
      if (r.ownerType !== "Organization") continue;
      const org = orgs.get(r.owner) ?? {
        login: r.owner,
        url: `https://github.com/${r.owner}`,
        repositories: 0,
        contributions: 0,
      };
      org.repositories += 1;
      org.contributions += r.commits + r.pullRequests;
      orgs.set(r.owner, org);
    }
    const organizations = [...orgs.values()].sort(
      (a, b) => b.contributions - a.contributions || a.login.localeCompare(b.login),
    );

    const fromDate = ctx.from.slice(0, 10);
    const toDate = ctx.to.slice(0, 10);
    return {
      year: ctx.year,
      total: num(calendar.totalContributions),
      byType: {
        commits: num(c.totalCommitContributions),
        pullRequests: num(c.totalPullRequestContributions),
        reviews: num(c.totalPullRequestReviewContributions),
        issues: num(c.totalIssueContributions),
        repositories: num(c.totalRepositoryContributions),
        restricted: num(c.restrictedContributionsCount),
      },
      calendarWeeks,
      monthly,
      repositories,
      organizations,
      sourceUrl: `https://github.com/${encodeURIComponent(ctx.login)}?tab=overview&from=${fromDate}&to=${toDate}`,
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Pull request search

export type PrState = "OPEN" | "CLOSED" | "MERGED";

export interface PrSummary {
  id: string;
  number: number;
  title: string;
  url: string;
  state: PrState;
  merged: boolean;
  mergedAt: string | null;
  createdAt: string | null;
  closedAt: string | null;
  isDraft: boolean;
  repository: { nameWithOwner: string; url: string; owner: string; ownerType: OwnerType };
  reviewDecision: string | null;
  mergeable: string | null;
  additions: number;
  deletions: number;
  changedFiles: number;
  reviewCount: number;
  commentCount: number;
}

export interface PrCounts {
  total: number;
  merged: number;
  open: number;
  closedUnmerged: number;
  conflicts: number;
  changesRequested: number;
}

export interface PrSearchResult {
  year: number;
  login: string;
  issueCount: number;
  prs: PrSummary[];
  counts: PrCounts;
  /** True when the page cap was hit or a later page failed. */
  partial: boolean;
  sourceUrl: string;
}

const ENUM_RE = /^[A-Z_]{1,40}$/;

function enumOrNull(value: unknown): string | null {
  return typeof value === "string" && ENUM_RE.test(value) ? value : null;
}

export function toPrSummary(node: unknown): PrSummary | null {
  try {
    if (!isObject(node) || typeof node.id !== "string" || node.id === "" || node.id.length > 200) return null;
    const number = num(node.number);
    const url = githubUrl(node.url);
    const repo = readRepo(node.repository);
    if (number < 1 || !url || !repo) return null;
    const merged = node.merged === true;
    const state: PrState = merged ? "MERGED" : node.state === "OPEN" ? "OPEN" : node.state === "MERGED" ? "MERGED" : "CLOSED";
    return {
      id: node.id,
      number,
      title: str(node.title, 300) || "(untitled)",
      url,
      state,
      merged: merged || state === "MERGED",
      mergedAt: isoOrNull(node.mergedAt),
      createdAt: isoOrNull(node.createdAt),
      closedAt: isoOrNull(node.closedAt),
      isDraft: node.isDraft === true,
      repository: { nameWithOwner: repo.nameWithOwner, url: repo.url, owner: repo.owner, ownerType: repo.ownerType },
      reviewDecision: enumOrNull(node.reviewDecision),
      mergeable: enumOrNull(node.mergeable),
      additions: num(node.additions),
      deletions: num(node.deletions),
      changedFiles: num(node.changedFiles),
      reviewCount: isObject(node.reviews) ? num(node.reviews.totalCount) : 0,
      commentCount: isObject(node.comments) ? num(node.comments.totalCount) : 0,
    };
  } catch {
    return null;
  }
}

const REST_REPO_URL_RE = /^https:\/\/api\.github\.com\/repos\/([A-Za-z0-9_.-]{1,100})\/([A-Za-z0-9_.-]{1,100})$/;

/**
 * Maps one unauthenticated REST `/search/issues` item to a PR summary. REST
 * search has no review decision, mergeability, or diff stats; those stay
 * null/0 and the UI does not show them for public lookups.
 */
export function toPrSummaryFromRest(item: unknown): PrSummary | null {
  try {
    if (!isObject(item) || !isObject(item.pull_request)) return null;
    const number = num(item.number);
    const url = githubUrl(item.html_url);
    const m = typeof item.repository_url === "string" ? REST_REPO_URL_RE.exec(item.repository_url) : null;
    if (number < 1 || !url || !m) return null;
    const nameWithOwner = `${m[1]}/${m[2]}`;
    const mergedAt = isoOrNull(item.pull_request.merged_at);
    const state: PrState = mergedAt ? "MERGED" : item.state === "open" ? "OPEN" : "CLOSED";
    return {
      id: `rest:${typeof item.id === "number" ? item.id : nameWithOwner + "#" + number}`,
      number,
      title: str(item.title, 300) || "(untitled)",
      url,
      state,
      merged: state === "MERGED",
      mergedAt,
      createdAt: isoOrNull(item.created_at),
      closedAt: isoOrNull(item.closed_at),
      isDraft: item.draft === true,
      // REST search does not say whether the owner is an organization.
      repository: { nameWithOwner, url: `https://github.com/${nameWithOwner}`, owner: m[1], ownerType: "User" },
      reviewDecision: null,
      mergeable: null,
      additions: 0,
      deletions: 0,
      changedFiles: 0,
      reviewCount: 0,
      commentCount: num(item.comments),
    };
  } catch {
    return null;
  }
}

export function summarizePrs(prs: readonly PrSummary[]): PrCounts {
  const counts: PrCounts = { total: prs.length, merged: 0, open: 0, closedUnmerged: 0, conflicts: 0, changesRequested: 0 };
  for (const pr of prs) {
    if (pr.merged) counts.merged += 1;
    else if (pr.state === "OPEN") counts.open += 1;
    else counts.closedUnmerged += 1;
    if (pr.mergeable === "CONFLICTING") counts.conflicts += 1;
    if (pr.reviewDecision === "CHANGES_REQUESTED") counts.changesRequested += 1;
  }
  return counts;
}

// ---------------------------------------------------------------------------
// Pull request detail

export interface PrReview {
  author: string;
  state: string | null;
  submittedAt: string | null;
  url: string;
  body: string;
}

export interface PrComment {
  author: string;
  body: string;
  url: string;
  createdAt: string | null;
  /** Review-thread comments only. */
  path?: string;
  /** Review-thread comments only: `line`, else `originalLine` (null when outdated with no line). */
  line?: number | null;
  resolved?: boolean;
}

export interface TimelineEntry {
  type: string;
  at: string | null;
  url?: string;
  actor?: string;
  state?: string;
  label?: string;
}

export interface CommitNode {
  oid: string;
  short: string;
  message: string;
  date: string | null;
  url: string;
  parents: string[];
}

export interface PrDetail {
  owner: string;
  repo: string;
  number: number;
  title: string;
  url: string;
  state: PrState;
  merged: boolean;
  mergedAt: string | null;
  createdAt: string | null;
  author: string;
  baseRefName: string;
  headRefName: string;
  mergeable: string | null;
  reviewDecision: string | null;
  /** Human (non-CodeRabbit) reviews. */
  reviews: PrReview[];
  /** Human review-thread comments, flattened. */
  reviewComments: PrComment[];
  /** Human conversation comments. */
  issueComments: PrComment[];
  coderabbit: { reviews: PrReview[]; comments: PrComment[] };
  timeline: TimelineEntry[];
  commitGraph: { nodes: CommitNode[]; base: string | null; head: string | null };
  labels: string[];
}

function toReview(value: unknown): PrReview | null {
  if (!isObject(value)) return null;
  return {
    author: authorLogin(value.author),
    state: enumOrNull(value.state),
    submittedAt: isoOrNull(value.submittedAt),
    url: githubUrl(value.url),
    body: truncateBody(value.body),
  };
}

function toComment(value: unknown, thread?: { resolved: boolean }): PrComment | null {
  if (!isObject(value)) return null;
  const comment: PrComment = {
    author: authorLogin(value.author),
    body: truncateBody(value.body),
    url: githubUrl(value.url),
    createdAt: isoOrNull(value.createdAt),
  };
  if (thread) {
    comment.path = str(value.path, 500);
    const line = num(value.line) || num(value.originalLine);
    comment.line = line > 0 ? line : null;
    comment.resolved = thread.resolved;
  }
  return comment;
}

function toTimeline(value: unknown): TimelineEntry | null {
  if (!isObject(value) || typeof value.__typename !== "string" || !/^[A-Za-z]{1,60}$/.test(value.__typename)) {
    return null;
  }
  const entry: TimelineEntry = {
    type: value.__typename,
    at: isoOrNull(value.createdAt) ?? isoOrNull(value.submittedAt),
  };
  const url = githubUrl(value.url);
  if (url) entry.url = url;
  if (isObject(value.author)) entry.actor = authorLogin(value.author);
  const state = enumOrNull(value.state);
  if (state) entry.state = state;
  if (isObject(value.label) && typeof value.label.name === "string") entry.label = value.label.name.slice(0, 100);
  return entry;
}

function toCommit(value: unknown): CommitNode | null {
  if (!isObject(value) || !isObject(value.commit)) return null;
  const c = value.commit;
  if (typeof c.oid !== "string" || !OID_RE.test(c.oid)) return null;
  const parents: string[] = [];
  for (const p of nodes(c.parents)) {
    if (isObject(p) && typeof p.oid === "string" && OID_RE.test(p.oid)) parents.push(p.oid);
  }
  return {
    oid: c.oid,
    short: c.oid.slice(0, 7),
    message: str(c.messageHeadline, 300),
    date: isoOrNull(c.committedDate),
    url: githubUrl(c.url),
    parents,
  };
}

function collect<T>(list: unknown[], map: (v: unknown) => T | null): T[] {
  const out: T[] = [];
  for (const item of list) {
    const mapped = map(item);
    if (mapped) out.push(mapped);
  }
  return out;
}

export function toPrDetail(
  pr: unknown,
  ctx: { owner: string; repo: string; number: number },
): PrDetail | null {
  try {
    if (!isObject(pr)) return null;
    const url = githubUrl(pr.url) || `https://github.com/${ctx.owner}/${ctx.repo}/pull/${ctx.number}`;

    const allReviews = collect(nodes(pr.reviews), toReview);
    const threadComments: PrComment[] = [];
    for (const thread of nodes(pr.reviewThreads)) {
      if (!isObject(thread)) continue;
      const resolved = thread.isResolved === true;
      threadComments.push(...collect(nodes(thread.comments), (c) => toComment(c, { resolved })));
    }
    const conversation = collect(nodes(pr.comments), (c) => toComment(c));

    const human = <T extends { author: string }>(list: T[]) => list.filter((x) => !isCoderabbit(x.author));
    const bot = <T extends { author: string }>(list: T[]) => list.filter((x) => isCoderabbit(x.author));

    const merged = pr.merged === true;
    const state: PrState = merged ? "MERGED" : pr.state === "OPEN" ? "OPEN" : pr.state === "MERGED" ? "MERGED" : "CLOSED";
    const base = typeof pr.baseRefOid === "string" && OID_RE.test(pr.baseRefOid) ? pr.baseRefOid : null;
    const head = typeof pr.headRefOid === "string" && OID_RE.test(pr.headRefOid) ? pr.headRefOid : null;

    return {
      owner: ctx.owner,
      repo: ctx.repo,
      number: ctx.number,
      title: str(pr.title, 300) || "(untitled)",
      url,
      state,
      merged: merged || state === "MERGED",
      mergedAt: isoOrNull(pr.mergedAt),
      createdAt: isoOrNull(pr.createdAt),
      author: authorLogin(pr.author),
      baseRefName: str(pr.baseRefName, 255),
      headRefName: str(pr.headRefName, 255),
      mergeable: enumOrNull(pr.mergeable),
      reviewDecision: enumOrNull(pr.reviewDecision),
      reviews: human(allReviews),
      reviewComments: human(threadComments),
      issueComments: human(conversation),
      coderabbit: { reviews: bot(allReviews), comments: [...bot(threadComments), ...bot(conversation)] },
      timeline: collect(nodes(pr.timelineItems), toTimeline),
      commitGraph: { nodes: collect(nodes(pr.commits), toCommit), base, head },
      labels: collect(nodes(pr.labels), (l) =>
        isObject(l) && typeof l.name === "string" && l.name !== "" ? l.name.slice(0, 100) : null,
      ),
    };
  } catch {
    return null;
  }
}

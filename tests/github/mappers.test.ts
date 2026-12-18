import { test } from "node:test";
import assert from "node:assert/strict";
import type { FetchLike } from "../../src/lib/github/client.ts";
import { toContributions, toPrDetail } from "../../src/lib/github/mappers.ts";
import {
  fetchAuthoredPrs,
  fetchContributions,
  fetchPrDetail,
  prSearchQuery,
  yearRange,
} from "../../src/lib/github/queries.ts";

const TOKEN = "ghp_FAKEtoken1234567890abcdef";
const NOW = new Date("2026-03-15T12:00:00Z");

test("yearRange bounds the year and rejects out-of-range years", () => {
  assert.deepEqual(yearRange(2025, NOW), {
    year: 2025,
    from: "2025-01-01T00:00:00.000Z",
    to: "2025-12-31T23:59:59.000Z",
  });
  assert.equal(yearRange(2026, NOW)?.to, NOW.toISOString());
  assert.equal(yearRange(2007, NOW), null);
  assert.equal(yearRange(2027, NOW), null);
  assert.equal(yearRange(2025.5, NOW), null);
});

function repo(name: string, type: "User" | "Organization", isPrivate = false) {
  return {
    nameWithOwner: name,
    url: `https://github.com/${name}`,
    owner: { login: name.split("/")[0], __typename: type },
    isPrivate,
  };
}

const contributionsData = {
  user: {
    contributionsCollection: {
      totalCommitContributions: 30,
      totalPullRequestContributions: 6,
      totalPullRequestReviewContributions: 4,
      totalIssueContributions: 2,
      totalRepositoryContributions: 1,
      restrictedContributionsCount: 5,
      contributionCalendar: {
        totalContributions: 48,
        weeks: [
          {
            contributionDays: [
              { date: "2025-12-31", contributionCount: 9 },
              { date: "2026-01-01", contributionCount: 2 },
              { date: "2026-01-02", contributionCount: 3 },
            ],
          },
          { contributionDays: [{ date: "2026-02-10", contributionCount: 4 }, { date: "bad", contributionCount: 99 }] },
        ],
      },
      commitContributionsByRepository: [
        { repository: repo("acme/api", "Organization"), contributions: { totalCount: 20 } },
        { repository: repo("acme/secret", "Organization", true), contributions: { totalCount: 5 } },
        { repository: repo("octo/dotfiles", "User"), contributions: { totalCount: 5 } },
      ],
      pullRequestContributionsByRepository: [
        { repository: repo("acme/api", "Organization"), contributions: { totalCount: 4 } },
        { repository: repo("other/lib", "Organization"), contributions: { totalCount: 2 } },
      ],
    },
  },
};

test("contributions mapper: monthly sums, orgs, private repos, source url", () => {
  const range = yearRange(2026, NOW)!;
  const c = toContributions(contributionsData, { login: "octo", ...range })!;
  assert.equal(c.total, 48);
  assert.deepEqual(c.byType, { commits: 30, pullRequests: 6, reviews: 4, issues: 2, repositories: 1, restricted: 5 });
  assert.deepEqual(c.monthly, [
    { month: "2026-01", count: 5 },
    { month: "2026-02", count: 4 },
    { month: "2026-03", count: 0 },
  ]);
  assert.equal(c.calendarWeeks.length, 2);
  assert.equal(c.calendarWeeks[1].length, 1);
  const api = c.repositories.find((r) => r.nameWithOwner === "acme/api")!;
  assert.deepEqual([api.commits, api.pullRequests], [20, 4]);
  assert.equal(c.repositories.find((r) => r.nameWithOwner === "acme/secret")?.isPrivate, true);
  assert.deepEqual(c.organizations, [
    { login: "acme", url: "https://github.com/acme", repositories: 2, contributions: 29 },
    { login: "other", url: "https://github.com/other", repositories: 1, contributions: 2 },
  ]);
  assert.equal(c.sourceUrl, "https://github.com/octo?tab=overview&from=2026-01-01&to=2026-03-15");
});

test("fetchContributions rejects bad years and logins without calling GitHub", async () => {
  let calls = 0;
  const impl = (async () => {
    calls += 1;
    return new Response("{}");
  }) as FetchLike;
  const r1 = await fetchContributions("octo", 2007, { token: TOKEN, fetchImpl: impl, now: NOW });
  const r2 = await fetchContributions("bad login", 2025, { token: TOKEN, fetchImpl: impl, now: NOW });
  assert.equal(r1.ok, false);
  assert.equal(r2.ok, false);
  assert.equal(calls, 0);
});

function prNode(id: string, n: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    number: n,
    title: `PR ${n}`,
    url: `https://github.com/acme/api/pull/${n}`,
    state: "CLOSED",
    merged: false,
    createdAt: "2025-02-01T00:00:00Z",
    repository: repo("acme/api", "Organization"),
    reviews: { totalCount: 2 },
    comments: { totalCount: 1 },
    ...extra,
  };
}

test("PR search paginates, dedupes, counts, and reports partial at cap", async () => {
  const pages = [
    {
      nodes: [
        prNode("A", 1, { merged: true, state: "MERGED" }),
        prNode("B", 2, { state: "OPEN", mergeable: "CONFLICTING" }),
      ],
      pageInfo: { hasNextPage: true, endCursor: "c1" },
    },
    {
      nodes: [prNode("B", 2, { state: "OPEN" }), prNode("C", 3, { reviewDecision: "CHANGES_REQUESTED" })],
      pageInfo: { hasNextPage: true, endCursor: "c2" },
    },
    { nodes: [prNode("D", 4)], pageInfo: { hasNextPage: false, endCursor: null } },
  ];
  const vars: unknown[] = [];
  const impl = (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    vars.push(body.variables);
    const page = pages[vars.length - 1];
    return new Response(JSON.stringify({ data: { search: { issueCount: 4, ...page } } }));
  }) as FetchLike;

  const capped = await fetchAuthoredPrs("octo", 2025, { token: TOKEN, fetchImpl: impl, now: NOW, maxPages: 2 });
  assert.ok(capped.ok);
  if (!capped.ok) return;
  assert.equal(capped.data.partial, true);
  assert.deepEqual(capped.data.prs.map((p) => p.id), ["A", "B", "C"]);
  assert.deepEqual(capped.data.counts, { total: 3, merged: 1, open: 1, closedUnmerged: 1, conflicts: 1, changesRequested: 1 });
  assert.deepEqual(vars, [
    { q: prSearchQuery("octo", 2025), after: null },
    { q: "author:octo is:pr created:2025-01-01..2025-12-31", after: "c1" },
  ]);

  vars.length = 0;
  const full = await fetchAuthoredPrs("octo", 2025, { token: TOKEN, fetchImpl: impl, now: NOW });
  assert.ok(full.ok);
  if (!full.ok) return;
  assert.equal(full.data.partial, false);
  assert.equal(full.data.prs.length, 4);
  assert.equal(full.data.issueCount, 4);
});

const oid = (c: string) => c.repeat(40);

const prDetailNode = {
  title: "Add feature",
  url: "https://github.com/acme/api/pull/7",
  state: "MERGED",
  merged: true,
  mergedAt: "2025-03-02T00:00:00Z",
  createdAt: "2025-03-01T00:00:00Z",
  baseRefName: "main",
  headRefName: "feat",
  baseRefOid: oid("a"),
  headRefOid: oid("c"),
  mergeable: "UNKNOWN",
  reviewDecision: "APPROVED",
  author: { login: "octo" },
  reviews: {
    nodes: [
      { author: { login: "alice" }, state: "APPROVED", submittedAt: "2025-03-01T10:00:00Z", url: "https://github.com/acme/api/pull/7#r1", body: "LGTM" },
      { author: { login: "coderabbitai" }, state: "COMMENTED", url: "https://github.com/acme/api/pull/7#r2", body: "x".repeat(3000) },
    ],
  },
  reviewThreads: {
    nodes: [
      {
        isResolved: true,
        comments: {
          nodes: [
            { author: { login: "coderabbitai" }, body: "Add a test", url: "https://github.com/acme/api/pull/7#c1", path: "a.ts" },
            { author: { login: "bob" }, body: "rename this", url: "https://github.com/acme/api/pull/7#c2", path: "b.ts" },
          ],
        },
      },
    ],
  },
  comments: { nodes: [{ author: null, body: "hi", url: "https://evil.example/x" }] },
  commits: {
    nodes: [
      { commit: { oid: oid("b"), messageHeadline: "one", committedDate: "2025-03-01T01:00:00Z", url: "https://github.com/acme/api/commit/b", parents: { nodes: [{ oid: oid("a") }] } } },
      { commit: { oid: oid("c"), messageHeadline: "merge", url: "https://github.com/acme/api/commit/c", parents: { nodes: [{ oid: oid("b") }, { oid: oid("d") }] } } },
      { commit: { oid: "nothex", messageHeadline: "bad" } },
    ],
  },
  timelineItems: {
    nodes: [
      { __typename: "LabeledEvent", createdAt: "2025-03-01T00:00:01Z", label: { name: "bounty" } },
      { __typename: "MergedEvent", createdAt: "2025-03-02T00:00:00Z", url: "https://github.com/acme/api/pull/7#event" },
    ],
  },
  labels: { nodes: [{ name: "bounty" }, { name: "" }] },
};

test("PR detail mapper separates CodeRabbit, builds commit graph, truncates bodies", () => {
  const d = toPrDetail(prDetailNode, { owner: "acme", repo: "api", number: 7 })!;
  assert.equal(d.state, "MERGED");
  assert.deepEqual(d.reviews.map((r) => r.author), ["alice"]);
  assert.deepEqual(d.reviewComments.map((c) => c.author), ["bob"]);
  assert.equal(d.reviewComments[0].resolved, true);
  assert.equal(d.coderabbit.reviews.length, 1);
  assert.equal(d.coderabbit.reviews[0].body.length, 2000);
  assert.deepEqual(d.coderabbit.comments.map((c) => c.body), ["Add a test"]);
  assert.equal(d.issueComments[0].author, "ghost");
  assert.equal(d.issueComments[0].url, "");
  assert.deepEqual(d.commitGraph.nodes.map((n) => [n.short, n.parents.length]), [["bbbbbbb", 1], ["ccccccc", 2]]);
  assert.equal(d.commitGraph.base, oid("a"));
  assert.equal(d.commitGraph.head, oid("c"));
  assert.deepEqual(d.timeline.map((t) => t.type), ["LabeledEvent", "MergedEvent"]);
  assert.equal(d.timeline[0].label, "bounty");
  assert.deepEqual(d.labels, ["bounty"]);
});

test("fetchPrDetail validates input and maps missing PR to not_found", async () => {
  const impl = (async () => new Response(JSON.stringify({ data: { repository: { pullRequest: null } } }))) as FetchLike;
  assert.equal((await fetchPrDetail("acme", "../x", 1, { token: TOKEN, fetchImpl: impl })).ok, false);
  assert.equal((await fetchPrDetail("acme", "api", 0, { token: TOKEN, fetchImpl: impl })).ok, false);
  const missing = await fetchPrDetail("acme", "api", 7, { token: TOKEN, fetchImpl: impl });
  assert.deepEqual(missing, { ok: false, status: 404, code: "not_found" });
});

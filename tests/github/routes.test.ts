import { test } from "node:test";
import assert from "node:assert/strict";
import { createCache, type FetchLike } from "../../src/lib/github/client.ts";
import {
  BOUNTY_NOTE,
  handleBounties,
  handleContributions,
  handleGithubStatus,
  handlePullRequest,
  handlePullRequests,
  handleReviewThemes,
  type GithubRouteDeps,
} from "../../src/lib/github/routes-core.ts";
import { connectedJar, GH_ENV, UID } from "./github-helper.ts";

// Fake token only.
const TOKEN = "ghu_FAKEtoken1234567890abcdef";
const NOW = new Date("2025-06-15T12:00:00Z");
const ENV = GH_ENV;
/** Browser A, connected as octo with the fake user token. */
const jar = () => connectedJar(UID, { accessToken: TOKEN, login: "octo" });

type Handler = (vars: Record<string, unknown>) => Promise<Response> | Response;

function gql(data: unknown): Response {
  return new Response(JSON.stringify({ data }), { status: 200 });
}

function stub(handlers: Partial<Record<"Viewer" | "Contributions" | "AuthoredPrs" | "PrDetail", Handler>>) {
  const calls: { op: string; vars: Record<string, unknown> }[] = [];
  const impl = (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { query: string; variables: Record<string, unknown> };
    const op = /query (\w+)/.exec(body.query)?.[1] ?? "";
    calls.push({ op, vars: body.variables });
    const h = handlers[op as keyof typeof handlers];
    if (!h) return new Response(null, { status: 500 });
    return h(body.variables);
  }) as FetchLike;
  return { impl, calls };
}

function deps(fetchImpl: FetchLike, env: Record<string, string | undefined> = ENV): GithubRouteDeps {
  return { env, fetchImpl, sleep: async () => {}, cache: createCache(), now: NOW };
}

const req = (path: string, headers: Record<string, string> = {}) =>
  new Request(`http://localhost/api/github/${path}`, { headers });

async function body(res: Response): Promise<{ text: string; data: Record<string, any> }> {
  const text = await res.text();
  return { text, data: JSON.parse(text) };
}

function prNode(i: number, state: "MERGED" | "OPEN" | "CLOSED", extra: Record<string, unknown> = {}) {
  return {
    id: `PR_${i}`,
    number: i,
    title: `PR ${i}`,
    url: `https://github.com/acme/app/pull/${i}`,
    state,
    merged: state === "MERGED",
    mergedAt: state === "MERGED" ? `2025-03-${String((i % 27) + 1).padStart(2, "0")}T00:00:00Z` : null,
    createdAt: `2025-02-${String((i % 27) + 1).padStart(2, "0")}T00:00:00Z`,
    closedAt: state === "OPEN" ? null : `2025-03-${String((i % 27) + 1).padStart(2, "0")}T00:00:00Z`,
    isDraft: false,
    repository: { nameWithOwner: "acme/app", url: "https://github.com/acme/app", owner: { login: "acme", __typename: "Organization" } },
    reviewDecision: i === 2 ? "CHANGES_REQUESTED" : "APPROVED",
    mergeable: i === 3 ? "CONFLICTING" : "MERGEABLE",
    additions: 1,
    deletions: 1,
    changedFiles: 1,
    reviews: { totalCount: 1 },
    comments: { totalCount: 1 },
    ...extra,
  };
}

function search(nodes: unknown[]) {
  return () => gql({ search: { issueCount: nodes.length, pageInfo: { hasNextPage: false, endCursor: null }, nodes } });
}

function prDetail(n: number, labels: string[] = []) {
  return {
    repository: {
      pullRequest: {
        title: `PR ${n}`,
        url: `https://github.com/acme/app/pull/${n}`,
        state: "MERGED",
        merged: true,
        author: { login: "octo" },
        reviews: { nodes: [{ author: { login: "alice" }, state: "COMMENTED", body: "Please add a test for this", url: `https://github.com/acme/app/pull/${n}#r1` }] },
        reviewThreads: { nodes: [{ isResolved: true, comments: { nodes: [{ author: { login: "coderabbitai" }, body: "Possible null dereference bug", url: `https://github.com/acme/app/pull/${n}#c1`, path: "a.ts" }] } }] },
        comments: { nodes: [{ author: { login: "octo" }, body: "fixed the test", url: `https://github.com/acme/app/pull/${n}#c2` }] },
        commits: { nodes: [] },
        timelineItems: { nodes: [] },
        labels: { nodes: labels.map((name) => ({ name })) },
      },
    },
  };
}

test("unconfigured: 503 github_unconfigured with no network call", async () => {
  const { impl, calls } = stub({});
  for (const h of [handleContributions, handlePullRequests, handleReviewThemes, handleBounties]) {
    const res = await h(req("x?year=2025"), jar(), deps(impl, {}));
    assert.equal(res.status, 503);
    assert.equal(res.headers.get("cache-control"), "no-store");
    const { data } = await body(res);
    assert.equal(data.error.code, "github_unconfigured");
    assert.equal(data.error.message, "GitHub App credentials aren't configured on this server.");
  }
  const status = await body(await handleGithubStatus(req("status"), jar(), deps(impl, {})));
  assert.deepEqual(status.data, { configured: false, connected: false });
  assert.equal(calls.length, 0);
});

test("invalid input is rejected with 400 before any fetch", async () => {
  const { impl, calls } = stub({});
  const cases: [typeof handleContributions, string, string][] = [
    [handleContributions, "contributions?year=20x5", "invalid_year"],
    [handleContributions, "contributions?year=2007", "invalid_year"],
    [handleContributions, "contributions?year=2026", "invalid_year"],
    [handlePullRequests, "pull-requests?state=draft", "invalid_state"],
    [handleReviewThemes, "review-themes?limit=5", "invalid_limit"],
    [handleReviewThemes, "review-themes?limit=51", "invalid_limit"],
    [handlePullRequest, "pull-request?owner=a%2Fb&repo=app&number=1", "invalid_owner"],
    [handlePullRequest, "pull-request?owner=acme&repo=..&number=1", "invalid_repo"],
    [handlePullRequest, "pull-request?owner=acme&repo=app&number=0", "invalid_number"],
    [handlePullRequest, "pull-request?owner=acme&repo=app&number=1e3", "invalid_number"],
    [handleBounties, "bounties?year=abcd", "invalid_year"],
  ];
  for (const [h, path, code] of cases) {
    const res = await h(req(path), jar(), deps(impl));
    assert.equal(res.status, 400, path);
    assert.equal((await body(res)).data.error.code, code, path);
  }
  assert.equal(calls.length, 0);
});

test("cross-site requests are rejected with 403", async () => {
  const { impl, calls } = stub({});
  const res = await handleContributions(req("contributions", { "sec-fetch-site": "cross-site" }), jar(), deps(impl));
  assert.equal(res.status, 403);
  assert.equal(calls.length, 0);
});

test("status: login from the cookie, no GitHub call; not connected without a cookie", async () => {
  const { impl, calls } = stub({});
  const a = await body(await handleGithubStatus(req("status"), jar(), deps(impl)));
  assert.deepEqual(a.data, { configured: true, connected: true, login: "octo", url: "https://github.com/octo" });
  assert.ok(!a.text.includes(TOKEN));

  const b = await body(await handleGithubStatus(req("status"), connectedJar(UID, null), deps(impl)));
  assert.deepEqual(b.data, { configured: true, connected: false });
  assert.equal(calls.length, 0);
});

test("a GitHub 401 maps to unauthorized without leaking the token", async () => {
  const { impl } = stub({ Contributions: () => new Response(null, { status: 401 }) });
  const res = await handleContributions(req("contributions?year=2025"), jar(), deps(impl));
  assert.equal(res.status, 401);
  const { text, data } = await body(res);
  assert.equal(data.error.code, "unauthorized");
  assert.ok(!text.includes(TOKEN));
});

test("contributions happy path, default year, no token in body", async () => {
  const { impl, calls } = stub({
    Contributions: () =>
      gql({
        user: {
          contributionsCollection: {
            totalCommitContributions: 7,
            totalPullRequestContributions: 2,
            contributionCalendar: { totalContributions: 9, weeks: [{ contributionDays: [{ date: "2025-01-02", contributionCount: 9 }] }] },
            commitContributionsByRepository: [],
            pullRequestContributionsByRepository: [],
          },
        },
      }),
  });
  const res = await handleContributions(req("contributions"), jar(), deps(impl));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const { text, data } = await body(res);
  assert.equal(data.year, 2025);
  assert.equal(data.total, 9);
  assert.equal(data.byType.commits, 7);
  assert.equal(calls[0].vars.login, "octo");
  assert.ok(!text.includes(TOKEN));
});

test("contributions: rate limit maps to 429 with resetAt; GraphQL error to generic 502", async () => {
  const limited = stub({ Contributions: () => new Response(null, { status: 429, headers: { "x-ratelimit-reset": "1750000000" } }) });
  const a = await handleContributions(req("contributions?year=2025"), jar(), deps(limited.impl));
  assert.equal(a.status, 429);
  const ad = (await body(a)).data;
  assert.equal(ad.error.code, "rate_limited");
  assert.equal(ad.resetAt, new Date(1750000000 * 1000).toISOString());

  const broken = stub({ Contributions: () => new Response(JSON.stringify({ errors: [{ message: `bad ${TOKEN}` }] }), { status: 200 }) });
  const b = await handleContributions(req("contributions?year=2025"), jar(), deps(broken.impl));
  assert.equal(b.status, 502);
  const { text, data } = await body(b);
  assert.equal(data.error.code, "github_unavailable");
  assert.ok(!text.includes(TOKEN));
});

test("pull requests: state filter keeps full counts", async () => {
  const nodes = [prNode(1, "MERGED"), prNode(2, "OPEN"), prNode(3, "CLOSED"), prNode(4, "MERGED")];
  const { impl } = stub({ AuthoredPrs: search(nodes) });
  const merged = (await body(await handlePullRequests(req("pull-requests?year=2025&state=merged"), jar(), deps(impl)))).data;
  assert.deepEqual(merged.prs.map((p: { number: number }) => p.number), [1, 4]);
  assert.equal(merged.total, 4);
  assert.deepEqual(merged.counts, { merged: 2, open: 1, closedUnmerged: 1, conflicts: 1, changesRequested: 1 });
  assert.equal(merged.partial, false);

  const closed = (await body(await handlePullRequests(req("pull-requests?year=2025&state=closed"), jar(), deps(impl)))).data;
  assert.deepEqual(closed.prs.map((p: { number: number }) => p.number), [3]);
  const open = (await body(await handlePullRequests(req("pull-requests?year=2025&state=open"), jar(), deps(impl)))).data;
  assert.deepEqual(open.prs.map((p: { number: number }) => p.number), [2]);
});

test("pull request detail: happy path", async () => {
  const { impl, calls } = stub({ PrDetail: () => gql(prDetail(9)) });
  const res = await handlePullRequest(req("pull-request?owner=acme&repo=app&number=9"), jar(), deps(impl));
  assert.equal(res.status, 200);
  const { data } = await body(res);
  assert.equal(data.number, 9);
  assert.equal(data.coderabbit.comments.length, 1);
  assert.deepEqual(calls[0].vars, { owner: "acme", repo: "app", number: 9 });
});

test("review themes: at most 3 detail requests in flight, limit respected", async () => {
  const nodes = Array.from({ length: 15 }, (_, i) => prNode(i + 1, i === 0 ? "OPEN" : "MERGED"));
  let inFlight = 0;
  let maxInFlight = 0;
  const { impl, calls } = stub({
    AuthoredPrs: search(nodes),
    PrDetail: async (vars) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight -= 1;
      return gql(prDetail(vars.number as number));
    },
  });
  const res = await handleReviewThemes(req("review-themes?year=2025&limit=10"), jar(), deps(impl));
  assert.equal(res.status, 200);
  const { data } = await body(res);
  assert.ok(maxInFlight <= 3, `max in flight ${maxInFlight}`);
  assert.equal(calls.filter((c) => c.op === "PrDetail").length, 10);
  assert.equal(data.analyzedPrs, 10);
  assert.equal(data.totalPrs, 14);
  assert.equal(data.partial, true);
  assert.equal(data.themes[0].theme, "Tests");
  assert.ok(data.themes[0].examples.every((e: { url: string; author: string }) => e.url.startsWith("https://github.com/") && e.author !== "octo"));
  assert.ok(data.coderabbitThemes.some((t: { theme: string }) => t.theme === "Logic/bug"));
});

test("review themes: stops early and returns partial on rate limit", async () => {
  const nodes = Array.from({ length: 20 }, (_, i) => prNode(i + 1, "MERGED"));
  let detailCalls = 0;
  const { impl } = stub({
    AuthoredPrs: search(nodes),
    PrDetail: (vars) => {
      detailCalls += 1;
      if (detailCalls > 2) return new Response(JSON.stringify({ errors: [{ type: "RATE_LIMITED", message: "slow down" }] }), { status: 200 });
      return gql(prDetail(vars.number as number));
    },
  });
  const res = await handleReviewThemes(req("review-themes?year=2025"), jar(), deps(impl));
  assert.equal(res.status, 200);
  const { data } = await body(res);
  assert.equal(data.partial, true);
  assert.equal(data.rateLimited, true);
  assert.equal(data.analyzedPrs, 2);
  assert.ok(detailCalls < 20, `detail calls ${detailCalls}`);
});

test("bounties: labels are evidence only, never a verified award", async () => {
  const nodes = [prNode(1, "MERGED"), prNode(2, "MERGED"), prNode(3, "CLOSED")];
  const { impl } = stub({
    AuthoredPrs: search(nodes),
    PrDetail: (vars) => gql(prDetail(vars.number as number, vars.number === 1 ? ["💎 Bounty"] : [])),
  });
  const res = await handleBounties(req("bounties?year=2025"), jar(), deps(impl));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const { text, data } = await body(res);
  assert.equal(data.verification, "unavailable");
  assert.equal(data.note, BOUNTY_NOTE);
  const byUrl = Object.fromEntries(data.evidence.map((e: { prUrl: string; status: string }) => [e.prUrl, e.status]));
  assert.equal(byUrl["https://github.com/acme/app/pull/1"], "bounty_label_only");
  for (const e of data.evidence) assert.equal(e.award, "verification unavailable");
  assert.ok(!/payment_verified|award_verified/.test(text));
  assert.ok(!text.includes(TOKEN));
});

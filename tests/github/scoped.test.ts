// Scoped GitHub filters (owner, repo, login, state, …), public lookups, and
// review-theme accuracy (Requirement 17.7–17.9). Fake tokens and fixtures only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createCache, isAllowedPublicPath, type FetchLike } from "../../src/lib/github/client.ts";
import { prSearchQuery } from "../../src/lib/github/queries.ts";
import {
  handleContributions,
  handlePullRequests,
  handleReviewThemes,
  type GithubRouteDeps,
} from "../../src/lib/github/routes-core.ts";
import { actionableText, reviewThemes, type ReviewCommentInput } from "../../src/lib/github/review-themes.ts";
import { connectedJar, GH_ENV, UID, UID_B } from "./github-helper.ts";

const TOKEN = "ghu_FAKEscoped1234567890abcdef";
const NOW = new Date("2026-06-15T12:00:00Z");
const jar = (login = "jonjakson1999", uid = UID) => connectedJar(uid, { accessToken: TOKEN, login });
const anonJar = () => connectedJar(UID, null);

type Call = { kind: "graphql" | "rest"; op: string; vars: Record<string, unknown>; url: string; auth: string | null };
type Gql = (vars: Record<string, unknown>) => Response;
type Rest = (url: URL) => Response;

function gql(data: unknown): Response {
  return new Response(JSON.stringify({ data }), { status: 200 });
}

function stub(graphql: Record<string, Gql> = {}, rest: Rest = () => new Response(null, { status: 500 })) {
  const calls: Call[] = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    if (url.endsWith("/graphql")) {
      const body = JSON.parse(String(init?.body)) as { query: string; variables: Record<string, unknown> };
      const op = /query (\w+)/.exec(body.query)?.[1] ?? "";
      calls.push({ kind: "graphql", op, vars: body.variables, url, auth: headers.get("authorization") });
      return graphql[op]?.(body.variables) ?? new Response(null, { status: 500 });
    }
    calls.push({ kind: "rest", op: new URL(url).pathname, vars: {}, url, auth: headers.get("authorization") });
    return rest(new URL(url));
  }) as FetchLike;
  return { impl, calls };
}

function deps(fetchImpl: FetchLike, cache = createCache()): GithubRouteDeps {
  return { env: GH_ENV, fetchImpl, sleep: async () => {}, cache, now: NOW };
}

const req = (path: string) => new Request(`http://localhost/api/github/${path}`);

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON bodies under test
async function read(res: Response): Promise<Record<string, any>> {
  return JSON.parse(await res.text());
}

function repoRef(name: string, type: "Organization" | "User" = "Organization") {
  return { nameWithOwner: name, url: `https://github.com/${name}`, owner: { login: name.split("/")[0], __typename: type }, isPrivate: false };
}

function prNode(n: number, repo: string, state: "MERGED" | "OPEN" | "CLOSED") {
  return {
    id: `PR_${repo}_${n}`,
    number: n,
    title: `PR ${n}`,
    url: `https://github.com/${repo}/pull/${n}`,
    state,
    merged: state === "MERGED",
    mergedAt: state === "MERGED" ? "2026-03-02T00:00:00Z" : null,
    createdAt: "2026-03-01T00:00:00Z",
    closedAt: state === "OPEN" ? null : "2026-03-02T00:00:00Z",
    repository: repoRef(repo),
    reviews: { totalCount: 1 },
    comments: { totalCount: 0 },
  };
}

const search = (nodes: unknown[]) => () =>
  gql({ search: { issueCount: nodes.length, pageInfo: { hasNextPage: false, endCursor: null }, nodes } });
const owner = (type: "Organization" | "User" | null, login = "thesysdev") => () =>
  gql({ repositoryOwner: type ? { __typename: type, login } : null });

const contributions = () =>
  gql({
    user: {
      contributionsCollection: {
        totalCommitContributions: 500,
        totalPullRequestContributions: 90,
        contributionCalendar: { totalContributions: 700, weeks: [] },
        commitContributionsByRepository: [
          { repository: repoRef("thesysdev/openui"), contributions: { totalCount: 12 } },
          { repository: repoRef("thesysdev/skills"), contributions: { totalCount: 3 } },
          { repository: repoRef("other/lib"), contributions: { totalCount: 400 } },
        ],
        pullRequestContributionsByRepository: [{ repository: repoRef("other/lib"), contributions: { totalCount: 80 } }],
      },
    },
  });

// ---------- query building ----------

test("prSearchQuery: default is unchanged; each filter adds its qualifier", () => {
  assert.equal(prSearchQuery("octo", 2025), "author:octo is:pr created:2025-01-01..2025-12-31");
  const cases: [Parameters<typeof prSearchQuery>[2], string][] = [
    [{ owner: "thesysdev", ownerType: "Organization" }, "author:octo is:pr org:thesysdev created:2025-01-01..2025-12-31"],
    [{ owner: "shogun444", ownerType: "User" }, "author:octo is:pr user:shogun444 created:2025-01-01..2025-12-31"],
    [{ owner: "acme", repo: "acme/app" }, "author:octo is:pr repo:acme/app created:2025-01-01..2025-12-31"],
    [{ state: "merged" }, "author:octo is:pr is:merged created:2025-01-01..2025-12-31"],
    [{ state: "open" }, "author:octo is:pr is:open created:2025-01-01..2025-12-31"],
    [{ state: "closed" }, "author:octo is:pr is:closed is:unmerged created:2025-01-01..2025-12-31"],
    [{ state: "all" }, "author:octo is:pr created:2025-01-01..2025-12-31"],
    [{ from: "2025-03-01", to: "2025-04-30" }, "author:octo is:pr created:2025-03-01..2025-04-30"],
    [{ reviewDecision: "changes_requested" }, "author:octo is:pr review:changes_requested created:2025-01-01..2025-12-31"],
    [{ reviewDecision: "review_required" }, "author:octo is:pr review:required created:2025-01-01..2025-12-31"],
    [{ reviewer: "alice" }, "author:octo is:pr reviewed-by:alice created:2025-01-01..2025-12-31"],
    [
      { owner: "thesysdev", ownerType: "Organization", state: "merged", reviewDecision: "approved", from: "2025-02-01" },
      "author:octo is:pr org:thesysdev is:merged review:approved created:2025-02-01..2025-12-31",
    ],
    // Invalid values are dropped, never interpolated.
    [{ owner: "bad owner", repo: "x", reviewer: "a b", from: "2025-1-1" }, "author:octo is:pr created:2025-01-01..2025-12-31"],
  ];
  for (const [filters, expected] of cases) assert.equal(prSearchQuery("octo", 2025, filters), expected);
});

test("filter validation rejects bad values with 400 before any GitHub call", async () => {
  const { impl, calls } = stub();
  const bad: [string, string][] = [
    ["pull-requests?owner=thesys_dev", "invalid_owner"],
    ["pull-requests?owner=a%3Aorg", "invalid_owner"],
    ["pull-requests?repo=thesysdev", "invalid_repo"],
    ["pull-requests?owner=acme&repo=other/app", "invalid_repo"],
    ["pull-requests?login=-bad-", "invalid_login"],
    ["pull-requests?from=2026-02-30", "invalid_range"],
    ["pull-requests?from=2026-03-01&to=2026-02-01", "invalid_range"],
    ["pull-requests?reviewDecision=rejected", "invalid_review_decision"],
    ["pull-requests?conflicts=yes", "invalid_conflicts"],
    ["pull-requests?reviewer=a%20b", "invalid_reviewer"],
    ["pull-requests?number=0", "invalid_number"],
    ["contributions?from=2025-12-01&to=2026-01-31", "invalid_range"],
  ];
  for (const [path, code] of bad) {
    const h = path.startsWith("contributions") ? handleContributions : handlePullRequests;
    const res = await h(req(path), jar(), deps(impl));
    assert.equal(res.status, 400, path);
    assert.equal((await read(res)).error.code, code, path);
  }
  assert.equal(calls.filter((c) => c.op !== "Contributions").length, 0);
});

// ---------- owner resolution ----------

test("owner type is resolved once and cached; user owners use user:", async () => {
  const { impl, calls } = stub({
    OwnerType: owner("User", "shogun444"),
    AuthoredPrs: search([prNode(1, "shogun444/tool", "MERGED")]),
  });
  const d = deps(impl);
  for (let i = 0; i < 2; i += 1) {
    const res = await handlePullRequests(req("pull-requests?year=2026&owner=shogun444&state=merged"), jar(), d);
    assert.equal(res.status, 200);
  }
  assert.equal(calls.filter((c) => c.op === "OwnerType").length, 1);
  const q = calls.find((c) => c.op === "AuthoredPrs")!.vars.q;
  assert.equal(q, "author:jonjakson1999 is:pr user:shogun444 created:2026-01-01..2026-12-31");
});

test("unknown or inaccessible owner → 404 owner_not_found, no PR search", async () => {
  const { impl, calls } = stub({ OwnerType: owner(null) });
  const res = await handlePullRequests(req("pull-requests?owner=nope-org"), jar(), deps(impl));
  assert.equal(res.status, 404);
  const body = await read(res);
  assert.equal(body.error.code, "owner_not_found");
  assert.equal(body.error.owner, "nope-org");
  assert.match(body.error.message, /No access to nope-org or it doesn't exist/);
  assert.equal(calls.some((c) => c.op === "AuthoredPrs"), false);

  const missingRepo = stub({ RepoInfo: () => gql({ repository: null }) });
  const r2 = await handleReviewThemes(req("review-themes?repo=thesysdev/missing"), jar(), deps(missingRepo.impl));
  assert.equal(r2.status, 404);
  assert.equal((await read(r2)).error.owner, "thesysdev/missing");
});

// ---------- scoped contributions ----------

test("contributions in an org only include that org's repositories and PRs", async () => {
  const { impl, calls } = stub({
    OwnerType: owner("Organization"),
    Contributions: contributions,
    AuthoredPrs: search([
      prNode(1, "thesysdev/openui", "MERGED"),
      prNode(2, "thesysdev/openui", "OPEN"),
      prNode(3, "thesysdev/skills", "CLOSED"),
    ]),
  });
  const res = await handleContributions(req("contributions?year=2026&owner=thesysdev"), jar(), deps(impl));
  assert.equal(res.status, 200);
  const d = await read(res);
  assert.equal(d.kind, "scoped");
  assert.equal(d.scope, "connected");
  assert.equal(d.label, "in thesysdev");
  assert.equal(d.commits, 15);
  assert.equal(d.pullRequests, 3);
  assert.deepEqual(d.counts, { merged: 1, open: 1, closedUnmerged: 1 });
  assert.deepEqual(d.repositories.map((r: { nameWithOwner: string }) => r.nameWithOwner), ["thesysdev/openui", "thesysdev/skills"]);
  assert.ok(!JSON.stringify(d).includes("other/lib"));
  assert.ok(!JSON.stringify(d).includes(TOKEN));
  assert.match(String(calls.find((c) => c.op === "AuthoredPrs")!.vars.q), /org:thesysdev/);
});

// ---------- public lookups ----------

test("connected account asking for another username: public scope with that login, never the connected one", async () => {
  const { impl, calls } = stub({
    OwnerType: (vars) => gql({ repositoryOwner: { __typename: "User", login: vars.login } }),
    AuthoredPrs: search([prNode(5, "thesysdev/openui", "MERGED")]),
  });
  const res = await handlePullRequests(req("pull-requests?year=2026&login=shogun444"), jar("jonjakson1999"), deps(impl));
  const d = await read(res);
  assert.equal(d.scope, "public");
  assert.equal(d.login, "shogun444");
  const q = String(calls.find((c) => c.op === "AuthoredPrs")!.vars.q);
  assert.match(q, /^author:shogun444 /);
  assert.ok(!q.includes("jonjakson1999"));

  // Same login as the connection (any case) is the connected scope.
  const own = await read(await handlePullRequests(req("pull-requests?year=2026&login=JonJakson1999"), jar("jonjakson1999"), deps(impl)));
  assert.equal(own.scope, "connected");
  assert.equal(own.login, "jonjakson1999");
});

function restItem(n: number, repo: string, merged: boolean, state = "closed") {
  return {
    id: 1000 + n,
    number: n,
    title: `Public PR ${n}`,
    html_url: `https://github.com/${repo}/pull/${n}`,
    repository_url: `https://api.github.com/repos/${repo}`,
    state,
    created_at: "2026-02-01T00:00:00Z",
    closed_at: state === "open" ? null : "2026-02-03T00:00:00Z",
    comments: 2,
    pull_request: { merged_at: merged ? "2026-02-03T00:00:00Z" : null },
  };
}

test("no GitHub connection + login: unauthenticated public REST, labelled public", async () => {
  const { impl, calls } = stub({}, (url) => {
    if (url.pathname === "/users/shogun444") return new Response(JSON.stringify({ login: "shogun444", type: "User" }));
    if (url.pathname === "/users/thesysdev") return new Response(JSON.stringify({ login: "thesysdev", type: "Organization" }));
    if (url.pathname === "/search/issues") {
      return new Response(
        JSON.stringify({
          total_count: 3,
          incomplete_results: false,
          items: [restItem(1, "thesysdev/openui", true), restItem(2, "thesysdev/openui", false, "open"), restItem(3, "thesysdev/skills", false)],
        }),
      );
    }
    return new Response(null, { status: 404 });
  });
  const res = await handleContributions(req("contributions?year=2026&login=shogun444&owner=thesysdev"), anonJar(), deps(impl));
  assert.equal(res.status, 200);
  const d = await read(res);
  assert.equal(d.scope, "public");
  assert.equal(d.login, "shogun444");
  assert.equal(d.label, "in thesysdev");
  assert.equal(d.commits, null);
  assert.deepEqual(d.counts, { merged: 1, open: 1, closedUnmerged: 1 });
  assert.equal(calls.every((c) => c.kind === "rest" && c.auth === null), true);
  const searchUrl = new URL(calls.find((c) => c.op === "/search/issues")!.url);
  assert.equal(searchUrl.searchParams.get("q"), "author:shogun444 is:pr org:thesysdev created:2026-01-01..2026-12-31");

  const prs = await read(await handlePullRequests(req("pull-requests?year=2026&login=shogun444&state=merged"), anonJar(), deps(impl)));
  assert.equal(prs.scope, "public");
  assert.equal(prs.detailed, false);
  assert.deepEqual(prs.prs.map((p: { number: number }) => p.number), [1]);

  // Without a login, no connection is still 401; themes always need a connection.
  assert.equal((await handlePullRequests(req("pull-requests?year=2026"), anonJar(), deps(impl))).status, 401);
  assert.equal((await handleReviewThemes(req("review-themes?login=shogun444"), anonJar(), deps(impl))).status, 401);
});

test("public REST rate limit (403/429) → 429 public_rate_limited without retrying", async () => {
  for (const status of [403, 429]) {
    const { impl, calls } = stub({}, (url) =>
      url.pathname.startsWith("/users/")
        ? new Response(JSON.stringify({ login: "shogun444", type: "User" }))
        : new Response(null, { status, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1781000000" } }),
    );
    const res = await handlePullRequests(req("pull-requests?year=2026&login=shogun444"), anonJar(), deps(impl));
    assert.equal(res.status, 429);
    const body = await read(res);
    assert.equal(body.error.code, "public_rate_limited");
    assert.ok(body.resetAt);
    assert.equal(calls.filter((c) => c.op === "/search/issues").length, 1);
  }
  const missing = stub({}, () => new Response(null, { status: 404 }));
  const res = await handlePullRequests(req("pull-requests?login=ghost-user-x"), anonJar(), deps(missing.impl));
  assert.equal(res.status, 404);
  assert.equal((await read(res)).error.code, "login_not_found");
});

test("public REST allowlist", () => {
  assert.ok(isAllowedPublicPath("/users/shogun444"));
  assert.ok(isAllowedPublicPath("/repos/thesysdev/openui"));
  assert.ok(isAllowedPublicPath("/search/issues?q=author%3Ashogun444+is%3Apr&per_page=100"));
  assert.ok(!isAllowedPublicPath("/user"));
  assert.ok(!isAllowedPublicPath("/search/issues?q=author%3Ax&per_page=500"));
  assert.ok(!isAllowedPublicPath("/search/issues?q=%22%3Cscript%3E&per_page=10"));
});

// ---------- cache isolation ----------

test("cache keys separate filters, requested logins, and app sessions", async () => {
  const { impl, calls } = stub({
    OwnerType: (vars) => gql({ repositoryOwner: { __typename: "Organization", login: vars.login } }),
    AuthoredPrs: search([prNode(1, "thesysdev/openui", "MERGED")]),
  });
  const cache = createCache();
  const d = deps(impl, cache);
  const paths = [
    "pull-requests?year=2026&owner=thesysdev",
    "pull-requests?year=2026&owner=acme",
    "pull-requests?year=2026&owner=thesysdev&reviewDecision=approved",
  ];
  for (const p of paths) await handlePullRequests(req(p), jar(), d);
  // Browser B, same login and filters: its own namespace, so a fresh GitHub call.
  await handlePullRequests(req("pull-requests?year=2026&owner=thesysdev"), jar("jonjakson1999", UID_B), d);
  const searches = calls.filter((c) => c.op === "AuthoredPrs").map((c) => c.vars.q);
  assert.equal(searches.length, 4);
  assert.equal(new Set(searches).size, 3);
  const keys = cache.keys();
  assert.ok(keys.some((k) => k.startsWith(`${UID}:`)) && keys.some((k) => k.startsWith(`${UID_B}:`)));
  assert.ok(keys.every((k) => !k.includes(TOKEN)));
  // A repeat with the same filters is a cache hit.
  await handlePullRequests(req(paths[0]), jar(), d);
  assert.equal(calls.filter((c) => c.op === "AuthoredPrs").length, 4);
});

// ---------- review themes accuracy ----------

const PR = "https://github.com/thesysdev/openui/pull/42";
const WALKTHROUGH = `<!-- This is an auto-generated comment: summarize by coderabbit.ai -->
<!-- walkthrough_start -->

## 📝 Walkthrough

## Walkthrough
Adds error handling to the parser and new tests for the streaming renderer. Fixes a null bug.

## Changes
| Cohort / File(s) | Summary |
|---|---|
| **Parser** <br> \`src/parser.ts\` | Handle errors, add type guards |

<details>
<summary>🪧 Tips</summary>
Chat: there are 3 ways to chat with CodeRabbit. Thank you for using CodeRabbit!
</details>

<!-- walkthrough_end -->`;

const SUMMARY = `<!-- This is an auto-generated comment: release notes by coderabbit.ai -->
## Summary by CodeRabbit
* **Bug Fixes**
  * Fixed a null pointer error in the renderer; added tests.`;

const REVIEW_BODY = `**Actionable comments posted: 1**

<details>
<summary>🧹 Nitpick comments (2)</summary>
Consider renaming this variable and add a test.
</details>

<details>
<summary>📜 Review details</summary>
Configuration used: CodeRabbit UI
</details>`;

const INLINE = `_⚠️ Potential issue_

**Unhandled error when the stream closes early.**

If \`reader.read()\` rejects, the promise is never caught and the renderer hangs.

<details>
<summary>🔧 Proposed fix</summary>

\`\`\`diff
- await reader.read()
+ try { await reader.read() } catch (e) { onError(e) }
\`\`\`
</details>

<!-- This is an auto-generated comment by CodeRabbit -->`;

const REFACTOR = `_🛠️ Refactor suggestion_

**Extract the duplicated parsing logic into a helper.**

<!-- This is an auto-generated comment by CodeRabbit -->`;

const cr = (body: string, n: number, extra: Partial<ReviewCommentInput> = {}): ReviewCommentInput => ({
  author: "coderabbitai",
  body,
  url: `${PR}#c${n}`,
  prUrl: PR,
  prTitle: "Streaming parser",
  ...extra,
});

test("CodeRabbit walkthrough/summary/review boilerplate produces no themes", () => {
  assert.equal(actionableText(WALKTHROUGH), "");
  assert.equal(actionableText(SUMMARY), "");
  assert.equal(actionableText(REVIEW_BODY), "");
  const t = reviewThemes([cr(WALKTHROUGH, 1), cr(SUMMARY, 2), cr(REVIEW_BODY, 3)]);
  assert.deepEqual(t.coderabbit, []);
  assert.deepEqual(t.items.coderabbit, []);
});

test("inline ⚠️ Potential issue comment with path/line becomes a sourced item with explicit severity", () => {
  const t = reviewThemes([
    cr(WALKTHROUGH, 1),
    cr(INLINE, 2, { path: "src/stream.ts", line: 88 }),
    cr(REFACTOR, 3, { path: "src/parser.ts", line: null }),
  ]);
  const [first, second] = t.items.coderabbit;
  assert.equal(t.items.coderabbit.length, 2);
  assert.deepEqual(
    { ...first, themes: undefined },
    {
      excerpt: "Unhandled error when the stream closes early.",
      url: `${PR}#c2`,
      author: "coderabbitai",
      isBot: true,
      path: "src/stream.ts",
      line: 88,
      prUrl: PR,
      prTitle: "Streaming parser",
      severity: "issue",
      severityLabel: "Potential issue",
      themes: undefined,
    },
  );
  assert.deepEqual(first.themes, ["Error handling"]);
  assert.equal(second.severity, "refactor");
  assert.equal(second.severityLabel, "Refactor suggestion");
  assert.equal(second.line, undefined);
  assert.deepEqual(t.coderabbit.map((x) => x.theme), ["Error handling", "Duplication"]);
});

test("human vs bot: CI bots dropped, no severity for humans, keywords in code/links/quotes ignored", () => {
  const human = (author: string, body: string, n: number, extra: Partial<ReviewCommentInput> = {}): ReviewCommentInput => ({
    author,
    body,
    url: `${PR}#h${n}`,
    prUrl: PR,
    prTitle: "Streaming parser",
    ...extra,
  });
  const t = reviewThemes([
    human("vercel[bot]", "Deployment failed with an error", 1),
    human("github-actions", "Tests failed", 2),
    human("codecov", "Coverage dropped by 2%", 3),
    human("netlify", "Deploy preview error", 4),
    human("dependabot", "Bump to fix a security bug", 5),
    human("alice", "> the test is flaky\n\nLooks good to me", 6),
    human("bob", "See [error docs](https://github.com/x/error-handling) and `throw new Error()`", 7),
    human("carol", "_⚠️ Potential issue_ This loop is off-by-one when the list is empty.", 8, { path: "src/list.ts", line: 4 }),
  ]);
  assert.deepEqual(t.items.coderabbit, []);
  assert.deepEqual(t.items.human.map((i) => i.author), ["carol"]);
  const carol = t.items.human[0];
  assert.equal(carol.severity, undefined);
  assert.equal(carol.isBot, false);
  assert.equal(carol.path, "src/list.ts");
  assert.equal(carol.line, 4);
  assert.deepEqual(t.human.map((x) => x.theme), ["Logic/bug"]);
});

test("review themes route: scoped search, inline line passed through, partial and rate-limit flags kept", async () => {
  const detail = (n: number) => ({
    repository: {
      pullRequest: {
        title: `Streaming ${n}`,
        url: `https://github.com/thesysdev/openui/pull/${n}`,
        state: "MERGED",
        merged: true,
        author: { login: "jonjakson1999" },
        reviews: { nodes: [{ author: { login: "coderabbitai" }, state: "COMMENTED", body: REVIEW_BODY, url: `https://github.com/thesysdev/openui/pull/${n}#r1` }] },
        reviewThreads: {
          nodes: [
            {
              isResolved: false,
              comments: {
                nodes: [
                  { author: { login: "coderabbitai" }, body: INLINE, url: `https://github.com/thesysdev/openui/pull/${n}#d1`, path: "src/stream.ts", line: null, originalLine: 41 },
                ],
              },
            },
          ],
        },
        comments: { nodes: [{ author: { login: "coderabbitai[bot]" }, body: WALKTHROUGH, url: `https://github.com/thesysdev/openui/pull/${n}#ic1` }] },
        commits: { nodes: [] },
        timelineItems: { nodes: [] },
        labels: { nodes: [] },
      },
    },
  });
  let detailCalls = 0;
  const { impl, calls } = stub({
    OwnerType: owner("Organization"),
    AuthoredPrs: search([prNode(1, "thesysdev/openui", "MERGED"), prNode(2, "thesysdev/openui", "MERGED")]),
    PrDetail: (vars) => {
      detailCalls += 1;
      if (detailCalls > 1) return new Response(JSON.stringify({ errors: [{ type: "RATE_LIMITED", message: "slow" }] }), { status: 200 });
      return gql(detail(vars.number as number));
    },
  });
  const res = await handleReviewThemes(req("review-themes?year=2026&owner=thesysdev"), jar(), deps(impl));
  assert.equal(res.status, 200);
  const d = await read(res);
  assert.equal(d.label, "in thesysdev");
  assert.equal(d.scope, "connected");
  assert.match(String(calls.find((c) => c.op === "AuthoredPrs")!.vars.q), /org:thesysdev/);
  assert.equal(d.partial, true);
  assert.equal(d.rateLimited, true);
  assert.equal(d.coderabbitItems.length, 1);
  assert.equal(d.coderabbitItems[0].path, "src/stream.ts");
  assert.equal(d.coderabbitItems[0].line, 41);
  assert.equal(d.coderabbitItems[0].severity, "issue");
  assert.match(d.coderabbitItems[0].prTitle, /^Streaming /);
  assert.deepEqual(d.items, []);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cacheKey,
  createCache,
  graphql,
  isAllowedRestPath,
  mapLimit,
  rest,
  type FetchLike,
} from "../../src/lib/github/client.ts";
import { isGithubConfigError, loadGithubConfig } from "../../src/lib/github/config.ts";

// Fake token only.
const TOKEN = "ghp_FAKEtoken1234567890abcdef";

type Reply = { status: number; body?: unknown; headers?: Record<string, string> };

function stubFetch(replies: Reply[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const r = replies[Math.min(calls.length - 1, replies.length - 1)];
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), {
      status: r.status,
      headers: r.headers,
    });
  }) as FetchLike;
  return { impl, calls };
}

function captureConsole() {
  const lines: string[] = [];
  const orig = { warn: console.warn, info: console.info, error: console.error, log: console.log };
  const rec = (...args: unknown[]) => {
    lines.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
  };
  console.warn = rec;
  console.info = rec;
  console.error = rec;
  console.log = rec;
  return {
    lines,
    restore() {
      Object.assign(console, orig);
    },
  };
}

const ok = { status: 200, body: { data: { viewer: { login: "octo" } } } };

test("config requires GitHub App credentials, ignores GITHUB_TOKEN, and reports names only", () => {
  const missing = loadGithubConfig({ GITHUB_TOKEN: TOKEN });
  assert.ok(isGithubConfigError(missing));
  assert.deepEqual(missing, {
    error: "github_unconfigured",
    missing: ["GITHUB_APP_CLIENT_ID", "GITHUB_APP_CLIENT_SECRET", "GMAIL_SESSION_SECRET"],
  });
  const secret = "s".repeat(32);
  const cfg = loadGithubConfig({
    GITHUB_APP_CLIENT_ID: " Iv23liFAKE ",
    GITHUB_APP_CLIENT_SECRET: "fake-secret",
    GMAIL_SESSION_SECRET: secret,
    GOOGLE_REDIRECT_URI: "https://inbox.example.com/api/gmail/callback",
  });
  assert.ok(!isGithubConfigError(cfg));
  assert.equal(cfg.clientId, "Iv23liFAKE");
  assert.equal(cfg.redirectUri.toString(), "https://inbox.example.com/api/github/callback");
  assert.equal(cfg.appOrigin, "https://inbox.example.com");
  const explicit = loadGithubConfig({
    GITHUB_APP_CLIENT_ID: "Iv23liFAKE",
    GITHUB_APP_CLIENT_SECRET: "fake-secret",
    GMAIL_SESSION_SECRET: secret,
    GITHUB_REDIRECT_URI: "http://localhost:3000/api/github/callback",
  });
  assert.ok(!isGithubConfigError(explicit));
  assert.equal(explicit.appOrigin, "http://localhost:3000");
});

test("graphql sends bearer token, user agent, no-store", async () => {
  const { impl, calls } = stubFetch([ok]);
  const res = await graphql("query { viewer { login } }", {}, { token: TOKEN, fetchImpl: impl });
  assert.equal(res.ok, true);
  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(calls[0].url, "https://api.github.com/graphql");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(headers.Authorization, `Bearer ${TOKEN}`);
  assert.equal(headers["User-Agent"], "smart-inbox-demo");
  assert.equal(calls[0].init.cache, "no-store");
  assert.ok(calls[0].init.signal);
});

test("retries 502 with exponential backoff then succeeds", async () => {
  const { impl, calls } = stubFetch([{ status: 502 }, { status: 503 }, ok]);
  const waits: number[] = [];
  const res = await graphql("query { viewer { login } }", {}, {
    token: TOKEN,
    fetchImpl: impl,
    sleep: async (ms) => void waits.push(ms),
    random: () => 0,
  });
  assert.equal(res.ok, true);
  assert.equal(calls.length, 3);
  assert.deepEqual(waits, [500, 1000]);
});

test("gives up after 3 retries on persistent 504", async () => {
  const { impl, calls } = stubFetch([{ status: 504 }]);
  const res = await graphql("query { x }", {}, { token: TOKEN, fetchImpl: impl, sleep: async () => {} });
  assert.deepEqual(res, { ok: false, status: 502, code: "github_unavailable" });
  assert.equal(calls.length, 4);
});

test("403 retry-after is honored and capped at 10 s", async () => {
  const { impl, calls } = stubFetch([
    { status: 403, headers: { "retry-after": "2" } },
    { status: 429, headers: { "retry-after": "120" } },
    ok,
  ]);
  const waits: number[] = [];
  const res = await graphql("query { x }", {}, { token: TOKEN, fetchImpl: impl, sleep: async (ms) => void waits.push(ms) });
  assert.equal(res.ok, true);
  assert.equal(calls.length, 3);
  assert.deepEqual(waits, [2000, 10_000]);
});

test("x-ratelimit-remaining 0 without retry-after gives up with reset time", async () => {
  const { impl, calls } = stubFetch([
    { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1767225600" } },
  ]);
  const res = await graphql("query { x }", {}, { token: TOKEN, fetchImpl: impl, sleep: async () => {} });
  assert.deepEqual(res, { ok: false, status: 429, code: "rate_limited", resetAt: "2026-01-01T00:00:00.000Z" });
  assert.equal(calls.length, 1);
});

test("401 maps to unauthorized without retry", async () => {
  const { impl, calls } = stubFetch([{ status: 401, body: { message: "Bad credentials" } }]);
  const res = await graphql("query { x }", {}, { token: TOKEN, fetchImpl: impl });
  assert.deepEqual(res, { ok: false, status: 401, code: "unauthorized" });
  assert.equal(calls.length, 1);
});

test("GraphQL errors are sanitized, capped at 3, and never contain the token", async () => {
  const cap = captureConsole();
  try {
    const long = "x".repeat(500);
    const { impl } = stubFetch([
      {
        status: 200,
        body: {
          errors: [
            { message: `Field bad\n\tfor ${TOKEN}` },
            { message: "leak github_pat_ABCDEFGHIJ1234567890 here" },
            { message: long },
            { message: "fourth" },
          ],
        },
      },
    ]);
    const res = await graphql("query { x }", {}, { token: TOKEN, fetchImpl: impl });
    assert.equal(res.ok, false);
    if (res.ok) return;
    assert.equal(res.code, "graphql_error");
    assert.equal(res.messages?.length, 3);
    assert.equal(res.messages?.[0], "Field bad for [redacted]");
    assert.equal(res.messages?.[1], "leak [redacted] here");
    assert.ok((res.messages?.[2].length ?? 0) <= 200);
    assert.ok(!JSON.stringify(res).includes(TOKEN));
  } finally {
    cap.restore();
  }
  assert.ok(cap.lines.every((l) => !l.includes(TOKEN)));
});

test("token never appears in results or logs across failures", async () => {
  const cap = captureConsole();
  const results: unknown[] = [];
  try {
    for (const status of [401, 403, 404, 500, 502]) {
      const { impl } = stubFetch([{ status, body: { message: TOKEN } }]);
      results.push(await graphql("query { x }", { t: 1 }, { token: TOKEN, fetchImpl: impl, sleep: async () => {} }));
    }
    const throwing = (async () => {
      throw new Error(`boom ${TOKEN}`);
    }) as FetchLike;
    results.push(await graphql("query { x }", {}, { token: TOKEN, fetchImpl: throwing, sleep: async () => {} }));
  } finally {
    cap.restore();
  }
  assert.ok(!JSON.stringify(results).includes(TOKEN));
  assert.ok(cap.lines.length > 0);
  assert.ok(cap.lines.every((l) => !l.includes(TOKEN)));
});

test("cache key never contains the raw token and cache serves hits", async () => {
  const key = cacheKey(TOKEN, "query { x }", { a: 1 });
  assert.ok(!key.includes(TOKEN));
  assert.match(key, /^[0-9a-f]{16}:/);
  assert.notEqual(key, cacheKey("other", "query { x }", { a: 1 }));

  const cache = createCache();
  const { impl, calls } = stubFetch([ok]);
  await graphql("query { x }", { a: 1 }, { token: TOKEN, fetchImpl: impl, cache });
  const second = await graphql("query { x }", { a: 1 }, { token: TOKEN, fetchImpl: impl, cache });
  assert.equal(second.ok, true);
  assert.equal(calls.length, 1);
  assert.ok(cache.keys().every((k) => !k.includes(TOKEN)));
});

test("cache expires after ttl and evicts beyond max", () => {
  let now = 0;
  const cache = createCache(1000, 2, () => now);
  cache.set("a", 1);
  cache.set("b", 2);
  cache.set("c", 3);
  assert.deepEqual(cache.keys(), ["b", "c"]);
  now = 1000;
  assert.equal(cache.get("b"), undefined);
});

test("rest validates paths and owner/repo", async () => {
  assert.ok(isAllowedRestPath("/repos/octo/hello.js/pulls/12/commits"));
  assert.ok(isAllowedRestPath("/repos/octo/repo/pulls/1/commits?per_page=100"));
  assert.ok(!isAllowedRestPath("/repos/../x/pulls/1"));
  assert.ok(!isAllowedRestPath("/repos/octo/repo/pulls/1/merge"));
  assert.ok(!isAllowedRestPath("/user"));
  assert.ok(!isAllowedRestPath(`/repos/${"a".repeat(101)}/r`));
  const { impl, calls } = stubFetch([{ status: 200, body: [{ sha: "x" }] }]);
  const bad = await rest("/repos/a b/c/pulls/1/commits", { token: TOKEN, fetchImpl: impl });
  assert.equal(bad.ok, false);
  const good = await rest("/repos/octo/repo/pulls/1/commits", { token: TOKEN, fetchImpl: impl });
  assert.deepEqual(good, { ok: true, data: [{ sha: "x" }] });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.github.com/repos/octo/repo/pulls/1/commits");
});

test("mapLimit keeps order and bounds concurrency", async () => {
  let active = 0;
  let peak = 0;
  const out = await mapLimit([1, 2, 3, 4, 5, 6, 7, 8, 9], 4, async (n) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 5));
    active -= 1;
    return n * 2;
  });
  assert.deepEqual(out, [2, 4, 6, 8, 10, 12, 14, 16, 18]);
  assert.ok(peak <= 4);
});

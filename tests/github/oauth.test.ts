// GitHub App user authorization (Requirement 16.7). Fake tokens only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { unseal } from "../../src/lib/gmail/cookie-crypto.ts";
import { pkceChallenge } from "../../src/lib/gmail/oauth-checks.ts";
import { applyCookies, requestCookieJar, type RecordingJar } from "../../src/lib/gmail/oauth-flow.ts";
import { createCache, type FetchLike } from "../../src/lib/github/client.ts";
import { loadGithubConfig, type GithubConfig } from "../../src/lib/github/config.ts";
import {
  disconnectGithub,
  getGithubToken,
  GITHUB_COOKIE,
  GITHUB_TX_COOKIE,
  handleGithubCallback,
  revokeGithubConnection,
  startGithubAuth,
  type GithubConnection,
} from "../../src/lib/github/oauth.ts";
import { handleContributions, handleGithubStatus } from "../../src/lib/github/routes-core.ts";
import { boundAad, readAppSession } from "../../src/lib/session/app-session.ts";
import { handleLogout } from "../../src/lib/session/logout-core.ts";
import { seedAppSession } from "../gmail/app-session-helper.ts";
import {
  APP_KEY,
  CLIENT_ID,
  CLIENT_SECRET,
  connectedJar,
  emptyJar,
  GH_ENV,
  GH_KEY,
  ORIGIN,
  SECRET,
  UID,
  UID_B,
} from "./github-helper.ts";

const NOW = Date.parse("2025-06-15T12:00:00Z");
const START = `${ORIGIN}/api/github/auth/start`;
const CALLBACK = `${ORIGIN}/api/github/callback`;
const ACCESS = "ghu_FAKEaccessTOKENvalue000000000000";
const REFRESH = "ghr_FAKErefreshTOKENvalue00000000000000000000000000000000000000000000";
const CFG = loadGithubConfig(GH_ENV) as GithubConfig;

type Call = { url: string; method: string; headers: Headers; body: string };

/** Routes token, user, revoke, and GraphQL calls to canned replies. */
function stubNet(replies: {
  token?: () => unknown;
  user?: () => Response;
  graphql?: () => Response;
} = {}) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, method: init?.method ?? "GET", headers: new Headers(init?.headers), body: String(init?.body ?? "") });
    if (url === "https://github.com/login/oauth/access_token") {
      return new Response(JSON.stringify(replies.token?.() ?? { error: "bad_verification_code" }), { status: 200 });
    }
    if (url === "https://api.github.com/user") return replies.user?.() ?? new Response(null, { status: 401 });
    if (url.includes("/applications/")) return new Response(null, { status: 204 });
    if (url === "https://api.github.com/graphql") return replies.graphql?.() ?? new Response(null, { status: 500 });
    return new Response(null, { status: 404 });
  }) as FetchLike;
  return { fetchImpl, calls };
}

const goodTokens = () => ({
  access_token: ACCESS,
  expires_in: 28800,
  refresh_token: REFRESH,
  refresh_token_expires_in: 15897600,
  token_type: "bearer",
  scope: "",
});
const goodUser = () => new Response(JSON.stringify({ id: 42, login: "octo", name: "Octo" }), { status: 200 });

function setCookies(res: Response): string[] {
  return res.headers.getSetCookie();
}
function cookieNamed(res: Response, name: string): string | undefined {
  return setCookies(res).find((c) => c.startsWith(`${name}=`));
}
function cookieValue(setCookie: string): string {
  return setCookie.slice(setCookie.indexOf("=") + 1).split(";")[0];
}
function errorOf(res: Response): string | null {
  return new URL(res.headers.get("location")!).searchParams.get("github_error");
}
function assertTxDeleted(res: Response) {
  const tx = cookieNamed(res, GITHUB_TX_COOKIE);
  assert.ok(tx, "tx cookie must be deleted");
  assert.match(tx, /Path=\/api\/github;/);
  assert.match(tx, /Max-Age=0/);
  assert.equal(cookieValue(tx), "");
}

function start(url = START) {
  const req = new Request(url);
  const jar = requestCookieJar(req);
  return applyCookies(startGithubAuth(req, jar, { env: GH_ENV, now: NOW }), jar);
}

/** Runs start, then the callback with the captured cookies (optionally another browser's app session). */
async function flow(opts: { query?: (state: string) => string; appCookie?: string; net?: ReturnType<typeof stubNet> } = {}) {
  const s = start();
  const tx = cookieValue(cookieNamed(s, GITHUB_TX_COOKIE)!);
  const app = opts.appCookie ?? cookieValue(cookieNamed(s, "si_app")!);
  const state = new URL(s.headers.get("location")!).searchParams.get("state")!;
  const query = opts.query ? opts.query(state) : `code=fake-code&state=${encodeURIComponent(state)}`;
  const req = new Request(`${CALLBACK}?${query}`, { headers: { cookie: `${GITHUB_TX_COOKIE}=${tx}; si_app=${app}` } });
  const jar = requestCookieJar(req);
  const net = opts.net ?? stubNet({ token: goodTokens, user: goodUser });
  const res = applyCookies(await handleGithubCallback(req, jar, { env: GH_ENV, fetchImpl: net.fetchImpl, now: NOW + 1000 }), jar);
  return { res, net, app, startRes: s };
}

function captureConsole() {
  const lines: string[] = [];
  const orig = { warn: console.warn, info: console.info, error: console.error, log: console.log };
  const rec = (...args: unknown[]) => lines.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
  Object.assign(console, { warn: rec, info: rec, error: rec, log: rec });
  return { lines, restore: () => Object.assign(console, orig) };
}

// ---------- start ----------

test("start sets a 10-minute tx cookie bound to the app session uid, with PKCE S256", () => {
  const res = start();
  assert.equal(res.status, 302);
  const loc = new URL(res.headers.get("location")!);
  assert.equal(`${loc.origin}${loc.pathname}`, "https://github.com/login/oauth/authorize");
  assert.equal(loc.searchParams.get("client_id"), CLIENT_ID);
  assert.equal(loc.searchParams.get("redirect_uri"), CALLBACK);
  assert.equal(loc.searchParams.get("code_challenge_method"), "S256");

  const txSet = cookieNamed(res, GITHUB_TX_COOKIE)!;
  assert.match(txSet, /Path=\/api\/github; Max-Age=600; HttpOnly; SameSite=Lax/);
  const jar = requestCookieJar(
    new Request(START, { headers: { cookie: `si_app=${cookieValue(cookieNamed(res, "si_app")!)}` } }),
  );
  const uid = readAppSession(jar, APP_KEY)!;
  assert.ok(uid);
  const tx = unseal<{ state: string; verifier: string }>(cookieValue(txSet), GH_KEY, boundAad(GITHUB_TX_COOKIE, uid));
  assert.ok(tx);
  assert.equal(loc.searchParams.get("state"), tx.state);
  assert.equal(loc.searchParams.get("code_challenge"), pkceChallenge(tx.verifier));
  assert.equal(unseal(cookieValue(txSet), GH_KEY, boundAad(GITHUB_TX_COOKIE, UID_B)), null);
});

test("start on a non-canonical origin redirects there first without cookies; unconfigured redirects with an error", () => {
  const res = start("http://127.0.0.1/api/github/auth/start");
  assert.equal(res.headers.get("location"), START);
  assert.deepEqual(setCookies(res), []);

  const req = new Request(START);
  const jar = requestCookieJar(req);
  const un = applyCookies(startGithubAuth(req, jar, { env: { GITHUB_TOKEN: "ghp_FAKE" } }), jar);
  assert.equal(un.headers.get("location"), "/connectors?github_error=github_unconfigured");
  assert.deepEqual(setCookies(un), []);
});

// ---------- callback ----------

test("callback: state mismatch is rejected before any network call and deletes the tx", async () => {
  const { res, net } = await flow({ query: () => "code=fake-code&state=wrong" });
  assert.equal(errorOf(res), "state_mismatch");
  assert.equal(net.calls.length, 0);
  assert.equal(cookieNamed(res, GITHUB_COOKIE), undefined);
  assertTxDeleted(res);
});

test("callback: a tx from another browser's app session (foreign uid) is rejected", async () => {
  const other = emptyJar();
  seedAppSession(other, APP_KEY, UID_B);
  const { res, net } = await flow({ appCookie: other.get("si_app")!.value });
  assert.equal(errorOf(res), "state_mismatch");
  assert.equal(net.calls.length, 0);
  assertTxDeleted(res);
});

test("callback: consent denied (error param) and redirect mismatch", async () => {
  const denied = await flow({ query: (s) => `error=access_denied&state=${s}` });
  assert.equal(errorOf(denied.res), "consent_denied");
  assert.equal(denied.net.calls.length, 0);
  assertTxDeleted(denied.res);

  const req = new Request("http://localhost/api/github/other?code=a&state=b");
  const jar = requestCookieJar(req);
  const res = applyCookies(await handleGithubCallback(req, jar, { env: GH_ENV, now: NOW }), jar);
  assert.equal(errorOf(res), "redirect_mismatch");
  assertTxDeleted(res);
});

test("callback success: code + verifier exchange, sealed si_github without raw tokens, tx deleted", async () => {
  const log = captureConsole();
  let out;
  try {
    out = await flow();
  } finally {
    log.restore();
  }
  const { res, net, app } = out;
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), `${ORIGIN}/connectors?github=connected`);

  const tokenCall = net.calls.find((c) => c.url === "https://github.com/login/oauth/access_token")!;
  const params = new URLSearchParams(tokenCall.body);
  assert.equal(params.get("client_id"), CLIENT_ID);
  assert.equal(params.get("client_secret"), CLIENT_SECRET);
  assert.equal(params.get("code"), "fake-code");
  assert.equal(params.get("redirect_uri"), CALLBACK);
  assert.ok(params.get("code_verifier"));
  assert.equal(tokenCall.headers.get("accept"), "application/json");
  const userCall = net.calls.find((c) => c.url === "https://api.github.com/user")!;
  assert.equal(userCall.headers.get("authorization"), `Bearer ${ACCESS}`);

  const gh = cookieNamed(res, GITHUB_COOKIE)!;
  assert.match(gh, /^si_github=[^;]+; Path=\/; Max-Age=\d+; HttpOnly; SameSite=Lax$/); // http: no Secure
  assert.ok(gh.length <= 4100);
  assertTxDeleted(res);
  const exposed = [res.headers.get("location")!, ...setCookies(res), ...log.lines].join("\n");
  for (const secret of [ACCESS, REFRESH, CLIENT_SECRET, SECRET, "fake-code"]) {
    assert.ok(!exposed.includes(secret), "raw secret leaked");
  }

  const uid = readAppSession(requestCookieJar(new Request(START, { headers: { cookie: `si_app=${app}` } })), APP_KEY)!;
  const conn = unseal<GithubConnection>(cookieValue(gh), GH_KEY, boundAad(GITHUB_COOKIE, uid))!;
  assert.deepEqual(conn, {
    v: 1,
    uid,
    id: 42,
    login: "octo",
    accessToken: ACCESS,
    refreshToken: REFRESH,
    expiresAt: NOW + 1000 + 28800 * 1000,
    refreshExpiresAt: NOW + 1000 + 15897600 * 1000,
    connectedAt: NOW + 1000,
  });
});

test("callback: token exchange error and invalid user are rejected; a bad user revokes the grant", async () => {
  const ex = await flow({ net: stubNet({ token: () => ({ error: "bad_verification_code" }) }) });
  assert.equal(errorOf(ex.res), "token_exchange_failed");
  assert.equal(cookieNamed(ex.res, GITHUB_COOKIE), undefined);

  const bad = await flow({ net: stubNet({ token: goodTokens, user: () => new Response("{}", { status: 200 }) }) });
  assert.equal(errorOf(bad.res), "identity_invalid");
  assert.equal(bad.net.calls.filter((c) => c.method === "DELETE").length, 1);
  assertTxDeleted(bad.res);
});

// ---------- token refresh ----------

test("refresh near expiry: grant_type=refresh_token, rotated tokens written back", async () => {
  const jar = connectedJar(UID, { accessToken: "ghu_FAKEold", refreshToken: "ghr_FAKEold", expiresAt: NOW + 4 * 60_000 }, NOW);
  const net = stubNet({ token: () => ({ ...goodTokens(), access_token: "ghu_FAKEnew", refresh_token: "ghr_FAKEnew" }) });
  const result = await getGithubToken(jar, GH_KEY, UID, { cfg: CFG, fetchImpl: net.fetchImpl, now: NOW });
  assert.ok(result.ok);
  assert.equal(result.token, "ghu_FAKEnew");
  const params = new URLSearchParams(net.calls[0].body);
  assert.equal(params.get("grant_type"), "refresh_token");
  assert.equal(params.get("refresh_token"), "ghr_FAKEold");
  assert.equal(params.get("client_secret"), CLIENT_SECRET);
  const written = unseal<GithubConnection>(jar.get(GITHUB_COOKIE)!.value, GH_KEY, boundAad(GITHUB_COOKIE, UID))!;
  assert.equal(written.refreshToken, "ghr_FAKEnew");
  assert.equal(written.expiresAt, NOW + 28800 * 1000);

  // Far from expiry: no network call.
  const fresh = connectedJar(UID, { refreshToken: "ghr_FAKEold", expiresAt: NOW + 60 * 60_000 }, NOW);
  const quiet = stubNet();
  assert.ok((await getGithubToken(fresh, GH_KEY, UID, { cfg: CFG, fetchImpl: quiet.fetchImpl, now: NOW })).ok);
  assert.equal(quiet.calls.length, 0);
});

test("refresh failure clears si_github and reports expired; the data route returns 401 github_expired", async () => {
  const jar = connectedJar(UID, { refreshToken: "ghr_FAKEold", expiresAt: NOW + 60_000 }, NOW);
  const net = stubNet({ token: () => ({ error: "bad_refresh_token" }) });
  const result = await getGithubToken(jar, GH_KEY, UID, { cfg: CFG, fetchImpl: net.fetchImpl, now: NOW });
  assert.deepEqual(result, { ok: false, state: "expired" });
  assert.ok(jar.ops.some((op) => op.kind === "delete" && op.name === GITHUB_COOKIE && op.path === "/"));
  assert.equal(jar.get(GITHUB_COOKIE), undefined);

  const jar2 = connectedJar(UID, { refreshToken: "ghr_FAKEold", expiresAt: NOW + 60_000 }, NOW);
  const res = await handleContributions(new Request(`${ORIGIN}/api/github/contributions?year=2025`), jar2, {
    env: GH_ENV,
    fetchImpl: net.fetchImpl,
    now: new Date(NOW),
  });
  assert.equal(res.status, 401);
  assert.equal(((await res.json()) as { error: { code: string } }).error.code, "github_expired");
});

// ---------- data routes ----------

test("data routes return 401 github_not_connected without a cookie, or with another browser's cookie", async () => {
  const net = stubNet();
  const url = `${ORIGIN}/api/github/contributions?year=2025`;
  const deps = { env: GH_ENV, fetchImpl: net.fetchImpl, now: new Date(NOW), cache: createCache() };
  for (const jar of [emptyJar(), connectedJar(UID, null)]) {
    const res = await handleContributions(new Request(url), jar, deps);
    assert.equal(res.status, 401);
    assert.equal(((await res.json()) as { error: { code: string } }).error.code, "github_not_connected");
  }
  // A cookie sealed for browser A, presented with browser B's app session, is cleared.
  const a = connectedJar(UID);
  const b = connectedJar(UID_B, null);
  b.set(GITHUB_COOKIE, a.get(GITHUB_COOKIE)!.value, { httpOnly: true, sameSite: "lax", path: "/", secure: false, maxAge: 60 });
  const res = await handleContributions(new Request(url), b, deps);
  assert.equal(res.status, 401);
  assert.equal(b.get(GITHUB_COOKIE), undefined);
  assert.equal(net.calls.length, 0);
});

test("two users' caches don't collide, and responses carry no token", async () => {
  const contributions = () =>
    new Response(
      JSON.stringify({
        data: {
          user: {
            contributionsCollection: {
              totalCommitContributions: 1,
              totalPullRequestContributions: 0,
              contributionCalendar: { totalContributions: 1, weeks: [] },
              commitContributionsByRepository: [],
              pullRequestContributionsByRepository: [],
            },
          },
        },
      }),
      { status: 200 },
    );
  const net = stubNet({ graphql: contributions });
  const cache = createCache();
  const deps = { env: GH_ENV, fetchImpl: net.fetchImpl, now: new Date(NOW), cache, sleep: async () => {} };
  const url = `${ORIGIN}/api/github/contributions?year=2025`;
  const jars: RecordingJar[] = [
    connectedJar(UID, { accessToken: ACCESS }),
    connectedJar(UID_B, { accessToken: ACCESS, login: "hubot" }),
  ];
  for (const jar of jars) {
    const res = await handleContributions(new Request(url), jar, deps);
    assert.equal(res.status, 200);
    assert.ok(!(await res.text()).includes(ACCESS));
  }
  // Same token, different app sessions: two GitHub calls and two cache namespaces.
  assert.equal(net.calls.length, 2);
  const keys = cache.keys();
  assert.equal(keys.length, 2);
  assert.ok(keys.some((k) => k.startsWith(`${UID}:`)));
  assert.ok(keys.some((k) => k.startsWith(`${UID_B}:`)));
  assert.ok(keys.every((k) => !k.includes(ACCESS)));
  // A repeat request from browser A is served from its own cache entry.
  await handleContributions(new Request(url), connectedJar(UID, { accessToken: ACCESS }), deps);
  assert.equal(net.calls.length, 2);

  const status = await handleGithubStatus(new Request(`${ORIGIN}/api/github/status`), jars[0], deps);
  const text = await status.text();
  assert.ok(!text.includes(ACCESS));
  assert.equal((JSON.parse(text) as { login: string }).login, "octo");
});

// ---------- disconnect and logout ----------

test("disconnect requires a same-origin Origin header; then revokes the grant and clears the cookie", async () => {
  const net = stubNet();
  const noOrigin = connectedJar(UID, { accessToken: ACCESS });
  const rejected = await disconnectGithub(new Request(`${ORIGIN}/api/github/disconnect`, { method: "POST" }), noOrigin, {
    env: GH_ENV,
    fetchImpl: net.fetchImpl,
  });
  assert.equal(rejected.status, 403);
  assert.equal(net.calls.length, 0);
  assert.ok(noOrigin.get(GITHUB_COOKIE));

  const foreign = await disconnectGithub(
    new Request(`${ORIGIN}/api/github/disconnect`, { method: "POST", headers: { origin: "https://evil.example" } }),
    noOrigin,
    { env: GH_ENV, fetchImpl: net.fetchImpl },
  );
  assert.equal(foreign.status, 403);

  const jar = connectedJar(UID, { accessToken: ACCESS });
  const res = await disconnectGithub(
    new Request(`${ORIGIN}/api/github/disconnect`, { method: "POST", headers: { origin: ORIGIN } }),
    jar,
    { env: GH_ENV, fetchImpl: net.fetchImpl },
  );
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.deepEqual(JSON.parse(text), { ok: true });
  assert.ok(!text.includes(ACCESS));
  assert.equal(net.calls.length, 1);
  const call = net.calls[0];
  assert.equal(call.method, "DELETE");
  assert.equal(call.url, `https://api.github.com/applications/${CLIENT_ID}/grant`);
  assert.equal(call.headers.get("authorization"), `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64")}`);
  assert.deepEqual(JSON.parse(call.body), { access_token: ACCESS });
  assert.equal(jar.get(GITHUB_COOKIE), undefined);
  assert.ok(jar.ops.some((op) => op.kind === "delete" && op.name === GITHUB_COOKIE));
});

test("logout revokes the GitHub grant best effort and clears si_github", async () => {
  const net = stubNet();
  const jar = connectedJar(UID, { accessToken: ACCESS });
  const { status } = await handleLogout(
    new Request(`${ORIGIN}/api/session/logout`, { method: "POST", headers: { origin: ORIGIN } }),
    jar,
    { error: "server_misconfigured" },
    { revoke: async () => true, revokeGithub: (j) => revokeGithubConnection(j, { env: GH_ENV, fetchImpl: net.fetchImpl }) },
  );
  assert.equal(status, 200);
  assert.equal(net.calls.filter((c) => c.method === "DELETE").length, 1);
  assert.equal(jar.get(GITHUB_COOKIE), undefined);

  // A failing revoke still logs out.
  const jar2 = connectedJar(UID, { accessToken: ACCESS });
  const out = await handleLogout(
    new Request(`${ORIGIN}/api/session/logout`, { method: "POST", headers: { origin: ORIGIN } }),
    jar2,
    { error: "server_misconfigured" },
    { revoke: async () => true, revokeGithub: async () => { throw new Error("network"); } },
  );
  assert.equal(out.status, 200);
  assert.equal(jar2.get(GITHUB_COOKIE), undefined);
});

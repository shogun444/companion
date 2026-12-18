import { test } from "node:test";
import assert from "node:assert/strict";
import { deriveKey, unseal } from "../../src/lib/gmail/cookie-crypto.ts";
import { loadGmailConfig, type GmailConfig } from "../../src/lib/gmail/config.ts";
import { applyCookies, requestCookieJar } from "../../src/lib/gmail/oauth-flow.ts";
import {
  ACCESS_COOKIE,
  SESSION_COOKIE,
  writeAccess,
  writeSession,
  type CookieJar,
  type CookieOpts,
  type RefreshFn,
  type RefreshResult,
} from "../../src/lib/gmail/session-core.ts";
import { handleGetThread, handleListThreads } from "../../src/lib/gmail/threads-core.ts";
import type { FetchLike } from "../../src/lib/gmail/gmail-api.ts";
import type { GmailSession } from "../../src/lib/gmail/types.ts";
import { seedAppSession, UID } from "./app-session-helper.ts";
import { boundAad } from "../../src/lib/session/app-session.ts";
// Route-level integration tests for the Gmail thread endpoints.
// Validates: Requirements 6.4, 6.6, 6.8, 7.2, 7.3, 7.4, 7.5, 7.6

const SECRET = "test-session-secret-0123456789-abcdefghij"; // 40+ chars, fake
const OTHER_SECRET = "another-fake-secret-9876543210-zyxwvutsrq";
const ACCESS_TOKEN = "ya29.fake-access-token-AAAA";
const NEW_ACCESS_TOKEN = "ya29.fake-refreshed-token-BBBB";
const REFRESH_TOKEN = "1//fake-refresh-token-CCCC";
const NOW = 1_700_000_000_000;
const ORIGIN = "http://localhost:3000";

const cfg = loadGmailConfig({
  GOOGLE_CLIENT_ID: "fake-client-id.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "fake-client-secret",
  GOOGLE_REDIRECT_URI: `${ORIGIN}/api/gmail/callback`,
  GMAIL_SESSION_SECRET: SECRET,
  GMAIL_ALLOWED_ACCOUNTS: "tester@example.com",
}) as GmailConfig;
assert.ok(!("error" in cfg));
const KEY = deriveKey(SECRET);

const SESSION: GmailSession = {
  v: 1,
  sub: "sub-123",
  email: "tester@example.com",
  refreshToken: REFRESH_TOKEN,
  scopes: ["openid", "https://www.googleapis.com/auth/gmail.readonly"],
  connectedAt: NOW - 1000,
};

// ---------- helpers ----------

/** Seals cookies via the real writers and returns a Cookie header value. */
function cookieHeader(
  opts: { session?: GmailSession; accessExpiresAt?: number; key?: Buffer } = {},
): string {
  const values = new Map<string, string>();
  const seed: CookieJar = {
    get: (name) => (values.has(name) ? { value: values.get(name)! } : undefined),
    set: (name: string, value: string, _o: CookieOpts) => void values.set(name, value),
    delete: ({ name }) => void values.delete(name),
  };
  const key = opts.key ?? KEY;
  seedAppSession(seed, key);
  if (opts.session) writeSession(seed, key, UID, opts.session, false);
  if (opts.accessExpiresAt !== undefined) {
    writeAccess(
      seed,
      key,
      UID,
      { v: 1, sub: SESSION.sub, accessToken: ACCESS_TOKEN, expiresAt: opts.accessExpiresAt },
      false,
      NOW,
    );
  }
  return [...values].map(([n, v]) => `${n}=${v}`).join("; ");
}

const validCookies = () => cookieHeader({ session: SESSION, accessExpiresAt: NOW + 3600_000 });

function makeRequest(path: string, cookie: string, headers: Record<string, string> = {}): Request {
  const h = new Headers(headers);
  if (cookie) h.set("cookie", cookie);
  return new Request(`${ORIGIN}${path}`, { headers: h });
}

type Call = { url: URL; init: RequestInit };

function gmailStub(
  routes: (url: URL) => Response,
): { fetchImpl: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push({ url, init: init ?? {} });
    return routes(url);
  }) as FetchLike;
  return { fetchImpl, calls };
}

function refreshStub(result: RefreshResult): { refresh: RefreshFn; calls: number } {
  const state = { calls: 0, refresh: (async () => {
    state.calls += 1;
    return result;
  }) as RefreshFn };
  return state;
}

const jsonRes = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");

function metaThread(id: string, ts: number) {
  return {
    id,
    snippet: `snippet ${id}`,
    messages: [
      {
        id: `${id}-m1`,
        internalDate: String(ts),
        payload: {
          headers: [
            { name: "From", value: "Ann <ann@example.com>" },
            { name: "To", value: "tester@example.com" },
            { name: "Subject", value: `Subject ${id}` },
          ],
        },
      },
    ],
  };
}

const inboxRoutes = (url: URL): Response => {
  if (url.pathname.endsWith("/threads")) {
    return jsonRes(200, { threads: [{ id: "t2" }, { id: "t1" }], nextPageToken: "pg_2" });
  }
  const id = url.pathname.split("/").pop()!;
  return jsonRes(200, metaThread(id, id === "t2" ? 2000 : 1000));
};

const notCalled = () => {
  throw new Error("fetch must not be called");
};

/** Runs a handler with a recording jar and applies its cookie ops, like a route file. */
async function run(
  req: Request,
  handler: "list" | { threadId: string },
  deps: { fetchImpl: FetchLike; refresh: RefreshFn },
): Promise<{ res: Response; text: string; body: Record<string, unknown>; setCookies: string[] }> {
  const jar = requestCookieJar(req);
  const depsFull = { cfg, refresh: deps.refresh, fetchImpl: deps.fetchImpl, now: NOW };
  const raw =
    handler === "list"
      ? await handleListThreads(req, jar, depsFull)
      : await handleGetThread(req, jar, handler.threadId, depsFull);
  const res = applyCookies(raw, jar);
  const text = await res.text();
  assert.equal(res.headers.get("cache-control"), "no-store");
  for (const secret of [ACCESS_TOKEN, NEW_ACCESS_TOKEN, REFRESH_TOKEN, SECRET]) {
    assert.ok(!text.includes(secret), "response body must not contain tokens or secrets");
  }
  return { res, text, body: JSON.parse(text), setCookies: res.headers.getSetCookie() };
}

function setCookieFor(setCookies: string[], name: string): string | undefined {
  return setCookies.find((c) => c.startsWith(`${name}=`));
}

function cookieValue(setCookie: string): string {
  return setCookie.slice(setCookie.indexOf("=") + 1, setCookie.indexOf(";"));
}

// ---------- tests ----------

test("no session cookie → 401 disconnected, no refresh, no Gmail fetch", async () => {
  const gmail = gmailStub(notCalled);
  const r = refreshStub({ ok: false, error: "unused" });
  for (const handler of ["list", { threadId: "t1" }] as const) {
    const { res, body } = await run(makeRequest("/api/gmail/threads", ""), handler, {
      fetchImpl: gmail.fetchImpl,
      refresh: r.refresh,
    });
    assert.equal(res.status, 401);
    assert.equal(body.state, "disconnected");
    assert.equal((body.error as { code: string }).code, "not_connected");
  }
  assert.equal(gmail.calls.length, 0);
  assert.equal(r.calls, 0);
});

test("expired session → 401 expired, no refresh, no Gmail fetch", async () => {
  const gmail = gmailStub(notCalled);
  const r = refreshStub({ ok: false, error: "unused" });
  const cookie = cookieHeader({ session: { ...SESSION, expired: true }, accessExpiresAt: NOW + 3600_000 });
  const { res, body } = await run(makeRequest("/api/gmail/threads", cookie), "list", {
    fetchImpl: gmail.fetchImpl,
    refresh: r.refresh,
  });
  assert.equal(res.status, 401);
  assert.equal(body.state, "expired");
  assert.equal(gmail.calls.length, 0);
  assert.equal(r.calls, 0);
});

test("invalid thread id or pageToken → 400 before any refresh or Gmail fetch", async () => {
  const gmail = gmailStub(notCalled);
  const r = refreshStub({ ok: false, error: "unused" });
  // Access cookie near expiry: a refresh would happen if validation ran later.
  const cookie = cookieHeader({ session: SESSION, accessExpiresAt: NOW + 10_000 });
  const deps = { fetchImpl: gmail.fetchImpl, refresh: r.refresh };

  for (const threadId of ["../etc", "a".repeat(65), "", "t1?x=1"]) {
    const { res, body } = await run(makeRequest("/api/gmail/threads/x", cookie), { threadId }, deps);
    assert.equal(res.status, 400);
    assert.equal((body.error as { code: string }).code, "invalid_thread_id");
  }
  for (const token of ["bad token!", "a/b", "x".repeat(600)]) {
    const path = `/api/gmail/threads?pageToken=${encodeURIComponent(token)}`;
    const { res, body } = await run(makeRequest(path, cookie), "list", deps);
    assert.equal(res.status, 400);
    assert.equal((body.error as { code: string }).code, "invalid_page_token");
  }
  assert.equal(gmail.calls.length, 0);
  assert.equal(r.calls, 0);
});

test("Sec-Fetch-Site: cross-site → 403", async () => {
  const gmail = gmailStub(notCalled);
  const r = refreshStub({ ok: false, error: "unused" });
  const req = makeRequest("/api/gmail/threads", validCookies(), { "Sec-Fetch-Site": "cross-site" });
  const { res, body } = await run(req, "list", { fetchImpl: gmail.fetchImpl, refresh: r.refresh });
  assert.equal(res.status, 403);
  assert.equal((body.error as { code: string }).code, "forbidden_origin");
  assert.equal(gmail.calls.length, 0);
  assert.equal(r.calls, 0);
});

test("valid session + access cookie → threads listed with the stored access token, no refresh", async () => {
  const gmail = gmailStub(inboxRoutes);
  const r = refreshStub({ ok: false, error: "unused" });
  const { res, body, setCookies } = await run(
    makeRequest("/api/gmail/threads", validCookies(), { "Sec-Fetch-Site": "same-origin" }),
    "list",
    { fetchImpl: gmail.fetchImpl, refresh: r.refresh },
  );
  assert.equal(res.status, 200);
  const threads = body.threads as Array<{ id: string; subject: string }>;
  assert.deepEqual(threads.map((t) => t.id), ["t2", "t1"]);
  assert.equal(threads[0].subject, "Subject t2");
  assert.equal(body.nextPageToken, "pg_2");
  assert.equal(r.calls, 0);
  assert.equal(gmail.calls.length, 3);
  for (const c of gmail.calls) {
    assert.equal((c.init.headers as Record<string, string>).Authorization, `Bearer ${ACCESS_TOKEN}`);
  }
  assert.equal(setCookieFor(setCookies, ACCESS_COOKIE), undefined);
  assert.equal(setCookieFor(setCookies, SESSION_COOKIE), undefined);
});

test("pageToken is forwarded to Gmail", async () => {
  const gmail = gmailStub(inboxRoutes);
  const r = refreshStub({ ok: false, error: "unused" });
  const { res } = await run(makeRequest("/api/gmail/threads?pageToken=pg_2", validCookies()), "list", {
    fetchImpl: gmail.fetchImpl,
    refresh: r.refresh,
  });
  assert.equal(res.status, 200);
  assert.equal(gmail.calls[0].url.searchParams.get("pageToken"), "pg_2");
});

test("limit=5 is forwarded to Gmail as maxResults; default stays 10", async () => {
  const r = refreshStub({ ok: false, error: "unused" });
  const limited = gmailStub(inboxRoutes);
  const { res } = await run(makeRequest("/api/gmail/threads?limit=5", validCookies()), "list", {
    fetchImpl: limited.fetchImpl,
    refresh: r.refresh,
  });
  assert.equal(res.status, 200);
  assert.equal(limited.calls[0].url.pathname.endsWith("/threads"), true);
  assert.equal(limited.calls[0].url.searchParams.get("maxResults"), "5");

  const plain = gmailStub(inboxRoutes);
  await run(makeRequest("/api/gmail/threads", validCookies()), "list", {
    fetchImpl: plain.fetchImpl,
    refresh: r.refresh,
  });
  assert.equal(plain.calls[0].url.searchParams.get("maxResults"), "10");
});

test("invalid limit → 400 before any refresh or Gmail fetch", async () => {
  const gmail = gmailStub(notCalled);
  const r = refreshStub({ ok: false, error: "unused" });
  // Access cookie near expiry: a refresh would happen if validation ran later.
  const cookie = cookieHeader({ session: SESSION, accessExpiresAt: NOW + 10_000 });
  for (const limit of ["0", "21", "abc", "-1", "", "5.5", "005"]) {
    const path = `/api/gmail/threads?limit=${encodeURIComponent(limit)}`;
    const { res, body } = await run(makeRequest(path, cookie), "list", {
      fetchImpl: gmail.fetchImpl,
      refresh: r.refresh,
    });
    assert.equal(res.status, 400, `limit=${limit}`);
    assert.equal((body.error as { code: string }).code, "invalid_limit");
    assert.equal((body.error as { message: string }).message, "Invalid limit.");
  }
  assert.equal(gmail.calls.length, 0);
  assert.equal(r.calls, 0);
});

test("access cookie near expiry → one refresh, new access Set-Cookie, refreshed token used", async () => {
  const gmail = gmailStub(inboxRoutes);
  const r = refreshStub({ ok: true, accessToken: NEW_ACCESS_TOKEN, expiresAt: NOW + 3600_000 });
  const cookie = cookieHeader({ session: SESSION, accessExpiresAt: NOW + 30_000 });
  const { res, setCookies } = await run(makeRequest("/api/gmail/threads", cookie), "list", {
    fetchImpl: gmail.fetchImpl,
    refresh: r.refresh,
  });
  assert.equal(res.status, 200);
  assert.equal(r.calls, 1);
  for (const c of gmail.calls) {
    assert.equal((c.init.headers as Record<string, string>).Authorization, `Bearer ${NEW_ACCESS_TOKEN}`);
  }
  const access = setCookieFor(setCookies, ACCESS_COOKIE);
  assert.ok(access, "access cookie rewritten");
  assert.match(access, /; HttpOnly/);
  assert.match(access, /; SameSite=Lax/);
  assert.match(access, /; Path=\//);
  assert.ok(!access.includes(NEW_ACCESS_TOKEN), "cookie value is sealed");
  const sealed = unseal<{ accessToken: string }>(cookieValue(access), KEY, boundAad(ACCESS_COOKIE, UID));
  assert.equal(sealed?.accessToken, NEW_ACCESS_TOKEN);
});

test("refresh invalid_grant → 401 expired and session rewritten with expired:true", async () => {
  const gmail = gmailStub(notCalled);
  const r = refreshStub({ ok: false, invalidGrant: true });
  const cookie = cookieHeader({ session: SESSION }); // no access cookie → refresh needed
  const { res, body, setCookies } = await run(makeRequest("/api/gmail/threads", cookie), "list", {
    fetchImpl: gmail.fetchImpl,
    refresh: r.refresh,
  });
  assert.equal(res.status, 401);
  assert.equal(body.state, "expired");
  assert.equal(r.calls, 1);
  assert.equal(gmail.calls.length, 0);
  const session = setCookieFor(setCookies, SESSION_COOKIE);
  assert.ok(session);
  assert.equal(unseal<GmailSession>(cookieValue(session), KEY, boundAad(SESSION_COOKIE, UID))?.expired, true);
});

test("Gmail 401 → 401 expired, session marked expired, access cookie deleted", async () => {
  const gmail = gmailStub(() => jsonRes(401, { error: { message: "Invalid Credentials" } }));
  const r = refreshStub({ ok: false, error: "unused" });
  const { res, body, setCookies } = await run(
    makeRequest("/api/gmail/threads/t1", validCookies()),
    { threadId: "t1" },
    { fetchImpl: gmail.fetchImpl, refresh: r.refresh },
  );
  assert.equal(res.status, 401);
  assert.equal(body.state, "expired");
  const session = setCookieFor(setCookies, SESSION_COOKIE);
  assert.ok(session);
  assert.equal(unseal<GmailSession>(cookieValue(session), KEY, boundAad(SESSION_COOKIE, UID))?.expired, true);
  const access = setCookieFor(setCookies, ACCESS_COOKIE);
  assert.ok(access);
  assert.match(access, /^si_gmail_access=; .*Max-Age=0/);
});

test("Gmail 500 with a leaky body → 502 generic error without Google's body", async () => {
  const leak = "ya29.leaked-google-token-ZZZZ";
  const googleText = "Backend Error from googleapis internal";
  const gmail = gmailStub(() => jsonRes(500, { error: { message: googleText, token: leak } }));
  const r = refreshStub({ ok: false, error: "unused" });
  for (const handler of ["list", { threadId: "t1" }] as const) {
    const { res, text, body } = await run(makeRequest("/api/gmail/threads", validCookies()), handler, {
      fetchImpl: gmail.fetchImpl,
      refresh: r.refresh,
    });
    assert.equal(res.status, 502);
    assert.equal((body.error as { code: string }).code, "gmail_unavailable");
    assert.ok(!text.includes(leak));
    assert.ok(!text.includes(googleText));
  }
});

test("thread detail → messages ascending with bodies decoded from multipart payloads", async () => {
  const thread = {
    id: "t9",
    messages: [
      {
        id: "m2",
        internalDate: "2000",
        payload: {
          mimeType: "multipart/mixed",
          headers: [{ name: "From", value: "Bob <bob@example.com>" }, { name: "Subject", value: "Re: Plan" }],
          parts: [
            { mimeType: "text/plain", filename: "notes.txt", body: { data: b64("ATTACHMENT") } },
            {
              mimeType: "multipart/alternative",
              parts: [
                { mimeType: "text/html", body: { data: b64("<p>html reply</p>") } },
                { mimeType: "text/plain", body: { data: b64("plain reply") } },
              ],
            },
          ],
        },
      },
      {
        id: "m1",
        internalDate: "1000",
        payload: {
          mimeType: "text/html",
          headers: [{ name: "From", value: "Ann <ann@example.com>" }, { name: "Subject", value: "Plan" }],
          body: { data: b64("<script>alert(1)</script><p>first &amp; only</p>") },
        },
      },
    ],
  };
  const gmail = gmailStub(() => jsonRes(200, thread));
  const r = refreshStub({ ok: false, error: "unused" });
  const { res, body } = await run(makeRequest("/api/gmail/threads/t9", validCookies()), { threadId: "t9" }, {
    fetchImpl: gmail.fetchImpl,
    refresh: r.refresh,
  });
  assert.equal(res.status, 200);
  assert.equal(gmail.calls.length, 1);
  assert.equal(gmail.calls[0].url.searchParams.get("format"), "full");
  const messages = body.messages as Array<{ id: string; body: string }>;
  assert.equal(body.id, "t9");
  assert.equal(body.subject, "Plan");
  assert.deepEqual(messages.map((m) => m.id), ["m1", "m2"]);
  assert.equal(messages[0].body, "first & only");
  assert.equal(messages[1].body, "plain reply");
});

test("Gmail 404 on detail → 404 not_found", async () => {
  const gmail = gmailStub(() => jsonRes(404, {}));
  const r = refreshStub({ ok: false, error: "unused" });
  const { res, body } = await run(makeRequest("/api/gmail/threads/t1", validCookies()), { threadId: "t1" }, {
    fetchImpl: gmail.fetchImpl,
    refresh: r.refresh,
  });
  assert.equal(res.status, 404);
  assert.equal((body.error as { code: string }).code, "not_found");
});

test("cookies sealed with a different secret → disconnected and deleted", async () => {
  const gmail = gmailStub(notCalled);
  const r = refreshStub({ ok: false, error: "unused" });
  const cookie = cookieHeader({
    session: SESSION,
    accessExpiresAt: NOW + 3600_000,
    key: deriveKey(OTHER_SECRET),
  });
  const { res, body, setCookies } = await run(makeRequest("/api/gmail/threads", cookie), "list", {
    fetchImpl: gmail.fetchImpl,
    refresh: r.refresh,
  });
  assert.equal(res.status, 401);
  assert.equal(body.state, "disconnected");
  assert.equal(gmail.calls.length, 0);
  assert.equal(r.calls, 0);
  const session = setCookieFor(setCookies, SESSION_COOKIE);
  assert.ok(session);
  assert.match(session, /^si_gmail_session=; .*Max-Age=0/);
});

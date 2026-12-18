import { test } from "node:test";
import assert from "node:assert/strict";
import { deriveKey, unseal } from "../../src/lib/gmail/cookie-crypto.ts";
import { loadGmailConfig, type GmailConfig } from "../../src/lib/gmail/config.ts";
import { applyCookies, requestCookieJar } from "../../src/lib/gmail/oauth-flow.ts";
import {
  SESSION_COOKIE,
  writeAccess,
  writeSession,
  type CookieJar,
  type RefreshFn,
  type RefreshResult,
} from "../../src/lib/gmail/session-core.ts";
import { handleGetMessage, handleListMessages, handleSync } from "../../src/lib/gmail/messages-core.ts";
import { toMessageSummary, type FetchLike } from "../../src/lib/gmail/gmail-api.ts";
import { buildMessageView, parseListUnsubscribe } from "../../src/lib/gmail/message-view.ts";
import type { GmailSession } from "../../src/lib/gmail/types.ts";
import { seedAppSession, UID } from "./app-session-helper.ts";
import { boundAad } from "../../src/lib/session/app-session.ts";
// Route-level tests for the message-level Gmail endpoints.
// Validates: Requirements 14.11, 14.12

const SECRET = "test-session-secret-0123456789-abcdefghij"; // fake
const ACCESS_TOKEN = "ya29.fake-access-token-AAAA";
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

function cookieHeader(accessExpiresAt: number): string {
  const values = new Map<string, string>();
  const seed: CookieJar = {
    get: (name) => (values.has(name) ? { value: values.get(name)! } : undefined),
    set: (name: string, value: string) => void values.set(name, value),
    delete: ({ name }) => void values.delete(name),
  };
  seedAppSession(seed, KEY);
  writeSession(seed, KEY, UID, SESSION, false);
  writeAccess(seed, KEY, UID, { v: 1, sub: SESSION.sub, accessToken: ACCESS_TOKEN, expiresAt: accessExpiresAt }, false, NOW);
  return [...values].map(([n, v]) => `${n}=${v}`).join("; ");
}

const validCookies = () => cookieHeader(NOW + 3600_000);
/** Near expiry: a refresh would run if validation happened after auth. */
const nearExpiryCookies = () => cookieHeader(NOW + 10_000);

function makeRequest(path: string, cookie: string): Request {
  return new Request(`${ORIGIN}${path}`, { headers: { cookie } });
}

type Call = { url: URL; init: RequestInit };

function gmailStub(routes: (url: URL) => Response): { fetchImpl: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push({ url, init: init ?? {} });
    return routes(url);
  }) as FetchLike;
  return { fetchImpl, calls };
}

function refreshStub(result: RefreshResult = { ok: false, error: "unused" }) {
  const state = {
    calls: 0,
    refresh: (async () => {
      state.calls += 1;
      return result;
    }) as RefreshFn,
  };
  return state;
}

const jsonRes = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");

const notCalled = () => {
  throw new Error("fetch must not be called");
};

function metaMessage(id: string, ts: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    threadId: `th${id}`,
    internalDate: String(ts),
    snippet: `snippet &amp; ${id}`,
    labelIds: ["INBOX", "UNREAD", "Label_42", "CATEGORY_PROMOTIONS"],
    payload: {
      headers: [
        { name: "From", value: "Ann <ann@example.com>" },
        { name: "To", value: "tester@example.com" },
        { name: "Cc", value: "Bob <bob@example.com>" },
        { name: "Subject", value: `Subject ${id}` },
        { name: "List-Unsubscribe", value: "  <https://example.com/unsub?u=1>, <mailto:u@example.com>  " },
      ],
    },
    ...extra,
  };
}

/** /messages list + per-message metadata. */
const inboxRoutes = (url: URL): Response => {
  if (url.pathname.endsWith("/messages")) {
    return jsonRes(200, { messages: [{ id: "m2" }, { id: "m1" }], nextPageToken: "pg_2" });
  }
  const id = url.pathname.split("/").pop()!;
  return jsonRes(200, metaMessage(id, id === "m2" ? 2000 : 1000));
};

type Handler =
  | "list"
  | "sync"
  | { messageId: string };

async function run(
  req: Request,
  handler: Handler,
  deps: { fetchImpl: FetchLike; refresh: RefreshFn },
): Promise<{ res: Response; text: string; body: Record<string, unknown>; setCookies: string[] }> {
  const jar = requestCookieJar(req);
  const full = { cfg, refresh: deps.refresh, fetchImpl: deps.fetchImpl, now: NOW };
  const raw =
    handler === "list"
      ? await handleListMessages(req, jar, full)
      : handler === "sync"
        ? await handleSync(req, jar, full)
        : await handleGetMessage(req, jar, handler.messageId, full);
  const res = applyCookies(raw, jar);
  const text = await res.text();
  assert.equal(res.headers.get("cache-control"), "no-store");
  for (const secret of [ACCESS_TOKEN, REFRESH_TOKEN, SECRET]) {
    assert.ok(!text.includes(secret), "response body must not contain tokens or secrets");
  }
  return { res, text, body: JSON.parse(text), setCookies: res.headers.getSetCookie() };
}

const code = (body: Record<string, unknown>) => (body.error as { code: string }).code;

// ---------- list ----------

test("inbox list: URL shape, metadata headers, order kept, labels filtered, List-Unsubscribe captured", async () => {
  const gmail = gmailStub(inboxRoutes);
  const r = refreshStub();
  const { res, body } = await run(makeRequest("/api/gmail/messages", validCookies()), "list", {
    fetchImpl: gmail.fetchImpl,
    refresh: r.refresh,
  });
  assert.equal(res.status, 200);
  const listUrl = gmail.calls[0].url;
  assert.ok(listUrl.pathname.endsWith("/users/me/messages"));
  assert.deepEqual(listUrl.searchParams.getAll("labelIds"), ["INBOX"]);
  assert.equal(listUrl.searchParams.get("maxResults"), "5");
  assert.equal(listUrl.searchParams.get("pageToken"), null);

  assert.equal(gmail.calls.length, 3);
  const metaUrl = gmail.calls[1].url;
  assert.equal(metaUrl.searchParams.get("format"), "metadata");
  assert.deepEqual(metaUrl.searchParams.getAll("metadataHeaders"), [
    "From", "To", "Cc", "Subject", "Date", "List-Unsubscribe", "Reply-To", "Message-ID", "References",
  ]);
  for (const c of gmail.calls) {
    assert.equal((c.init.headers as Record<string, string>).Authorization, `Bearer ${ACCESS_TOKEN}`);
    assert.equal(c.init.cache, "no-store");
  }

  const messages = body.messages as Array<Record<string, unknown>>;
  assert.deepEqual(messages.map((m) => m.id), ["m2", "m1"]);
  const m = messages[0];
  assert.equal(m.threadId, "thm2");
  assert.equal(m.subject, "Subject m2");
  assert.equal(m.snippet, "snippet & m2");
  assert.equal(m.internalDate, 2000);
  assert.equal(m.date, new Date(2000).toISOString());
  assert.deepEqual(m.labelIds, ["INBOX", "UNREAD", "CATEGORY_PROMOTIONS"]);
  assert.deepEqual(m.cc, [{ name: "Bob", email: "bob@example.com" }]);
  assert.equal(m.listUnsubscribe, "<https://example.com/unsub?u=1>, <mailto:u@example.com>");
  assert.equal(body.nextPageToken, "pg_2");
  assert.equal(r.calls, 0);
});

test("unread list with limit and pageToken; failed metadata fetch is skipped", async () => {
  const gmail = gmailStub((url) => {
    if (url.pathname.endsWith("/messages")) {
      return jsonRes(200, { messages: [{ id: "m3" }, { id: "bad" }, { id: "m1" }] });
    }
    const id = url.pathname.split("/").pop()!;
    return id === "bad" ? jsonRes(500, {}) : jsonRes(200, metaMessage(id, 1000));
  });
  const { res, body } = await run(
    makeRequest("/api/gmail/messages?filter=unread&limit=12&pageToken=pg_2", validCookies()),
    "list",
    { fetchImpl: gmail.fetchImpl, refresh: refreshStub().refresh },
  );
  assert.equal(res.status, 200);
  const listUrl = gmail.calls[0].url;
  assert.deepEqual(listUrl.searchParams.getAll("labelIds"), ["INBOX", "UNREAD"]);
  assert.equal(listUrl.searchParams.get("maxResults"), "12");
  assert.equal(listUrl.searchParams.get("pageToken"), "pg_2");
  assert.deepEqual((body.messages as Array<{ id: string }>).map((m) => m.id), ["m3", "m1"]);
  assert.equal(body.nextPageToken, undefined);
});

test("search: q is trimmed, URL-encoded, and searches all mail (no INBOX label)", async () => {
  const gmail = gmailStub(inboxRoutes);
  const q = 'from:stripe (invoice OR receipt) "late fee" & more';
  const { res, body } = await run(
    makeRequest(`/api/gmail/messages?q=${encodeURIComponent(`  ${q}  `)}`, validCookies()),
    "list",
    { fetchImpl: gmail.fetchImpl, refresh: refreshStub().refresh },
  );
  assert.equal(res.status, 200);
  const listUrl = gmail.calls[0].url;
  assert.equal(listUrl.searchParams.get("q"), q);
  assert.deepEqual(listUrl.searchParams.getAll("labelIds"), []);
  assert.equal(listUrl.searchParams.get("includeSpamTrash"), null);
  assert.ok(listUrl.search.includes("q=from%3Astripe"));
  assert.ok(!listUrl.search.includes('"'));
  assert.deepEqual((body.messages as Array<{ id: string }>).map((m) => m.id), ["m2", "m1"]);
});

test("search with filter=unread prepends is:unread", async () => {
  const gmail = gmailStub(inboxRoutes);
  const { res } = await run(
    makeRequest("/api/gmail/messages?filter=unread&q=from%3Astripe", validCookies()),
    "list",
    { fetchImpl: gmail.fetchImpl, refresh: refreshStub().refresh },
  );
  assert.equal(res.status, 200);
  const listUrl = gmail.calls[0].url;
  assert.equal(listUrl.searchParams.get("q"), "is:unread from:stripe");
  assert.deepEqual(listUrl.searchParams.getAll("labelIds"), []);
});

test("invalid q → 400 invalid_query before any refresh or Gmail fetch", async () => {
  const gmail = gmailStub(notCalled);
  const r = refreshStub();
  for (const raw of ["", "   ", "a".repeat(201), "from:x\u0000", "a\nb", "tab\there", "x\u007f"]) {
    const { res, body } = await run(
      makeRequest(`/api/gmail/messages?q=${encodeURIComponent(raw)}`, nearExpiryCookies()),
      "list",
      { fetchImpl: gmail.fetchImpl, refresh: r.refresh },
    );
    assert.equal(res.status, 400, JSON.stringify(raw));
    assert.equal(code(body), "invalid_query");
  }
  assert.equal(gmail.calls.length, 0);
  assert.equal(r.calls, 0);
});

test("ids mode fetches metadata only for the given ids, ignoring limit/pageToken/filter", async () => {
  const gmail = gmailStub((url) => jsonRes(200, metaMessage(url.pathname.split("/").pop()!, 1000)));
  const { res, body } = await run(
    makeRequest("/api/gmail/messages?ids=a1,b2,a1&limit=999&filter=nope&pageToken=bad!", validCookies()),
    "list",
    { fetchImpl: gmail.fetchImpl, refresh: refreshStub().refresh },
  );
  assert.equal(res.status, 200);
  assert.deepEqual(gmail.calls.map((c) => c.url.pathname.split("/").pop()), ["a1", "b2"]);
  assert.deepEqual((body.messages as Array<{ id: string }>).map((m) => m.id), ["a1", "b2"]);
});

test("invalid filter, ids, limit, or pageToken → 400 before any refresh or Gmail fetch", async () => {
  const gmail = gmailStub(notCalled);
  const r = refreshStub();
  const cases: Array<[string, string]> = [
    ["/api/gmail/messages?filter=all", "invalid_filter"],
    ["/api/gmail/messages?filter=", "invalid_filter"],
    ["/api/gmail/messages?ids=", "invalid_ids"],
    ["/api/gmail/messages?ids=a1,,b2", "invalid_ids"],
    ["/api/gmail/messages?ids=../x", "invalid_ids"],
    [`/api/gmail/messages?ids=${Array.from({ length: 21 }, (_, i) => `m${i}`).join(",")}`, "invalid_ids"],
    ["/api/gmail/messages?limit=21", "invalid_limit"],
    ["/api/gmail/messages?pageToken=a%2Fb", "invalid_page_token"],
  ];
  for (const [path, expected] of cases) {
    const { res, body } = await run(makeRequest(path, nearExpiryCookies()), "list", {
      fetchImpl: gmail.fetchImpl,
      refresh: r.refresh,
    });
    assert.equal(res.status, 400, path);
    assert.equal(code(body), expected, path);
  }
  for (const id of ["../etc", "a".repeat(65), "m1?x=1"]) {
    const { res, body } = await run(makeRequest("/api/gmail/messages/x", nearExpiryCookies()), { messageId: id }, {
      fetchImpl: gmail.fetchImpl,
      refresh: r.refresh,
    });
    assert.equal(res.status, 400);
    assert.equal(code(body), "invalid_message_id");
  }
  for (const since of ["abc", "-1", "1".repeat(21), "12.5"]) {
    const { res, body } = await run(
      makeRequest(`/api/gmail/sync?since=${encodeURIComponent(since)}`, nearExpiryCookies()),
      "sync",
      { fetchImpl: gmail.fetchImpl, refresh: r.refresh },
    );
    assert.equal(res.status, 400, since);
    assert.equal(code(body), "invalid_history_id");
  }
  assert.equal(gmail.calls.length, 0);
  assert.equal(r.calls, 0);
});

test("no session cookie → 401 disconnected for all message routes", async () => {
  const gmail = gmailStub(notCalled);
  for (const handler of ["list", "sync", { messageId: "m1" }] as const) {
    const { res, body } = await run(makeRequest("/api/gmail/messages", ""), handler, {
      fetchImpl: gmail.fetchImpl,
      refresh: refreshStub().refresh,
    });
    assert.equal(res.status, 401);
    assert.equal(body.state, "disconnected");
  }
  assert.equal(gmail.calls.length, 0);
});

test("Gmail 401 on a metadata fetch → 401 expired and session marked expired", async () => {
  const gmail = gmailStub(() => jsonRes(401, {}));
  const { res, body, setCookies } = await run(makeRequest("/api/gmail/messages?ids=m1", validCookies()), "list", {
    fetchImpl: gmail.fetchImpl,
    refresh: refreshStub().refresh,
  });
  assert.equal(res.status, 401);
  assert.equal(body.state, "expired");
  const session = setCookies.find((c) => c.startsWith(`${SESSION_COOKIE}=`))!;
  const value = session.slice(session.indexOf("=") + 1, session.indexOf(";"));
  assert.equal(unseal<GmailSession>(value, KEY, boundAad(SESSION_COOKIE, UID))?.expired, true);
});

// ---------- detail ----------

test("message detail decodes the plain-text body and never returns html", async () => {
  const html = "<p>visible <b>bold</b></p><script>secret-html-marker()</script>";
  const msg = {
    ...metaMessage("m9", 5000),
    payload: {
      mimeType: "multipart/alternative",
      headers: metaMessage("m9", 5000).payload.headers,
      parts: [
        { mimeType: "text/plain", body: { data: b64("Hello there\r\nLine 2") } },
        { mimeType: "text/html", body: { data: b64(html) } },
      ],
    },
  };
  const gmail = gmailStub(() => jsonRes(200, msg));
  const { res, text, body } = await run(makeRequest("/api/gmail/messages/m9", validCookies()), { messageId: "m9" }, {
    fetchImpl: gmail.fetchImpl,
    refresh: refreshStub().refresh,
  });
  assert.equal(res.status, 200);
  assert.equal(gmail.calls[0].url.searchParams.get("format"), "full");
  const message = body.message as Record<string, unknown>;
  assert.equal(message.id, "m9");
  assert.equal(message.body, "Hello there\nLine 2");
  assert.equal(message.listUnsubscribe, "<https://example.com/unsub?u=1>, <mailto:u@example.com>");
  assert.equal("html" in message, false);
  assert.ok(!text.includes("secret-html-marker"));
  assert.ok(!text.includes("<script"));
});

// ---------- safe view (Requirements 14.20, 14.23) ----------

function fullMessage(id: string, parts: Array<{ mimeType: string; data: string }>, headers?: unknown[]) {
  const base = metaMessage(id, 5000);
  return {
    ...base,
    payload: {
      mimeType: parts.length > 1 ? "multipart/alternative" : parts[0].mimeType,
      headers: headers ?? base.payload.headers,
      ...(parts.length > 1
        ? { parts: parts.map((p) => ({ mimeType: p.mimeType, body: { data: b64(p.data) } })) }
        : { body: { data: b64(parts[0].data) } }),
    },
  };
}

test("HTML message → view blocks from HTML, script removed, no html key anywhere", async () => {
  const html =
    "<html><head><style>.x{}</style></head><body><p>VISIBLE_P_MARKER_7f3a</p>" +
    "<script>SCRIPT_MARKER_9c1e()</script><p><a href=\"https://example.com/a\">Docs</a></p></body></html>";
  const gmail = gmailStub(() => jsonRes(200, fullMessage("m7", [
    { mimeType: "text/plain", data: "plain fallback" },
    { mimeType: "text/html", data: html },
  ])));
  const { res, text, body } = await run(makeRequest("/api/gmail/messages/m7", validCookies()), { messageId: "m7" }, {
    fetchImpl: gmail.fetchImpl,
    refresh: refreshStub().refresh,
  });
  assert.equal(res.status, 200);
  assert.equal("html" in body, false);
  assert.equal("html" in (body.message as object), false);
  assert.ok(!text.includes("SCRIPT_MARKER_9c1e"));
  assert.ok(!text.includes("<script") && !text.includes("<p>"));
  const view = body.view as Record<string, unknown>;
  assert.deepEqual(Object.keys(view).sort(), [
    "blocks", "footerStart", "imageCount", "plainText", "truncated", "unsubscribeUrl",
  ]);
  const blocks = view.blocks as Array<{ t: string; href?: string; runs?: Array<{ text: string; href?: string }> }>;
  assert.ok(blocks.some((b) => b.runs?.some((r) => r.text.includes("VISIBLE_P_MARKER_7f3a"))));
  // A lone anchor in its own block becomes a button.
  assert.ok(blocks.some((b) => b.t === "btn" && b.href === "https://example.com/a"));
  assert.equal(view.plainText, "plain fallback");
  assert.equal(view.truncated, false);
  assert.equal(view.unsubscribeUrl, "https://example.com/unsub?u=1");
});

test("text-only message → textToBlocks with autolinks; plainText is the body", async () => {
  const headers = metaMessage("m8", 1).payload.headers.filter((h) => h.name !== "List-Unsubscribe");
  const gmail = gmailStub(() =>
    jsonRes(200, fullMessage("m8", [{ mimeType: "text/plain", data: "Hello\n\nSee https://example.org/x now" }], headers)),
  );
  const { res, body } = await run(makeRequest("/api/gmail/messages/m8", validCookies()), { messageId: "m8" }, {
    fetchImpl: gmail.fetchImpl,
    refresh: refreshStub().refresh,
  });
  assert.equal(res.status, 200);
  const view = body.view as { blocks: Array<{ t: string; runs: Array<{ text: string; href?: string }> }>; plainText: string; unsubscribeUrl: unknown };
  assert.equal(view.blocks.length, 2);
  assert.equal(view.blocks[0].runs[0].text, "Hello");
  assert.ok(view.blocks[1].runs.some((r) => r.href === "https://example.org/x"));
  assert.equal(view.plainText, "Hello\n\nSee https://example.org/x now");
  assert.equal(view.unsubscribeUrl, null);
});

test("parseListUnsubscribe picks the first safe https entry only", () => {
  assert.equal(parseListUnsubscribe("<mailto:x@y.com>, <https://example.com/u?id=1>"), "https://example.com/u?id=1");
  assert.equal(parseListUnsubscribe("<https://a.com/1>, <https://b.com/2>"), "https://a.com/1");
  assert.equal(parseListUnsubscribe("<mailto:x@y.com>"), null);
  assert.equal(parseListUnsubscribe("<javascript:alert(1)>"), null);
  assert.equal(parseListUnsubscribe("<http://example.com/u>"), null);
  assert.equal(parseListUnsubscribe("https://example.com/no-brackets"), null);
  assert.equal(parseListUnsubscribe("<javascript:x>, <http://e.com>, <https://ok.com/u>"), "https://ok.com/u");
  assert.equal(parseListUnsubscribe(undefined), null);
  assert.equal(parseListUnsubscribe(""), null);
});

test("buildMessageView falls back to text blocks when HTML is empty", () => {
  const view = buildMessageView("   ", { body: "Just text" });
  assert.deepEqual(view.blocks, [{ t: "p", runs: [{ text: "Just text" }] }]);
  assert.equal(view.unsubscribeUrl, null);
});

test("Gmail 404 / 500 on detail → 404 not_found / 502 without Google's body", async () => {
  const notFound = gmailStub(() => jsonRes(404, {}));
  const a = await run(makeRequest("/api/gmail/messages/m1", validCookies()), { messageId: "m1" }, {
    fetchImpl: notFound.fetchImpl,
    refresh: refreshStub().refresh,
  });
  assert.equal(a.res.status, 404);
  assert.equal(code(a.body), "not_found");

  const leak = "Backend Error from googleapis internal";
  const broken = gmailStub(() => jsonRes(500, { error: { message: leak } }));
  const b = await run(makeRequest("/api/gmail/messages/m1", validCookies()), { messageId: "m1" }, {
    fetchImpl: broken.fetchImpl,
    refresh: refreshStub().refresh,
  });
  assert.equal(b.res.status, 502);
  assert.ok(!b.text.includes(leak));
});

// ---------- sync ----------

test("sync without since → account (lowercased) and current historyId only", async () => {
  const gmail = gmailStub((url) => {
    assert.ok(url.pathname.endsWith("/users/me/profile"));
    return jsonRes(200, { emailAddress: "Tester@Example.com", historyId: "98765" });
  });
  const { res, body } = await run(makeRequest("/api/gmail/sync", validCookies()), "sync", {
    fetchImpl: gmail.fetchImpl,
    refresh: refreshStub().refresh,
  });
  assert.equal(res.status, 200);
  assert.deepEqual(body, { account: "tester@example.com", historyId: "98765" });
  assert.equal(gmail.calls.length, 1);
});

test("sync with since: history paging, INBOX filter, dedupe, profile historyId returned", async () => {
  const pages: Record<string, unknown> = {
    first: {
      historyId: "200",
      nextPageToken: "p2",
      history: [
        { messagesAdded: [{ message: { id: "n1", labelIds: ["INBOX", "UNREAD"] } }] },
        { messagesAdded: [{ message: { id: "sent1", labelIds: ["SENT"] } }, { message: { id: "n2" } }] },
      ],
    },
    p2: {
      historyId: "250",
      history: [{ messagesAdded: [{ message: { id: "n1", labelIds: ["INBOX"] } }, { message: { id: "n3", labelIds: ["INBOX"] } }] }],
    },
  };
  const gmail = gmailStub((url) => {
    if (url.pathname.endsWith("/profile")) return jsonRes(200, { emailAddress: "tester@example.com", historyId: "300" });
    return jsonRes(200, pages[url.searchParams.get("pageToken") ?? "first"]);
  });
  const { res, body } = await run(makeRequest("/api/gmail/sync?since=100", validCookies()), "sync", {
    fetchImpl: gmail.fetchImpl,
    refresh: refreshStub().refresh,
  });
  assert.equal(res.status, 200);
  assert.deepEqual(body, { account: "tester@example.com", historyId: "300", newIds: ["n1", "n2", "n3"] });
  const historyCalls = gmail.calls.filter((c) => c.url.pathname.endsWith("/history"));
  assert.equal(historyCalls.length, 2);
  const q = historyCalls[0].url.searchParams;
  assert.equal(q.get("startHistoryId"), "100");
  assert.equal(q.get("historyTypes"), "messageAdded");
  assert.equal(q.get("labelId"), "INBOX");
  assert.equal(historyCalls[1].url.searchParams.get("pageToken"), "p2");
});

test("history stops at 5 pages and caps ids at 200", async () => {
  let page = 0;
  const gmail = gmailStub((url) => {
    if (url.pathname.endsWith("/profile")) return jsonRes(200, { emailAddress: "tester@example.com", historyId: "9" });
    page += 1;
    const history = Array.from({ length: 30 }, (_, i) => ({
      messagesAdded: [{ message: { id: `p${page}x${i}`, labelIds: ["INBOX"] } }],
    }));
    return jsonRes(200, { historyId: String(page), nextPageToken: `tok${page}`, history });
  });
  const a = await run(makeRequest("/api/gmail/sync?since=1", validCookies()), "sync", {
    fetchImpl: gmail.fetchImpl,
    refresh: refreshStub().refresh,
  });
  assert.equal(page, 5);
  assert.equal((a.body.newIds as string[]).length, 150);

  page = 0;
  const big = gmailStub((url) => {
    if (url.pathname.endsWith("/profile")) return jsonRes(200, { emailAddress: "tester@example.com", historyId: "9" });
    page += 1;
    const history = Array.from({ length: 150 }, (_, i) => ({
      messagesAdded: [{ message: { id: `q${page}x${i}` } }],
    }));
    return jsonRes(200, { historyId: String(page), nextPageToken: `tok${page}`, history });
  });
  const b = await run(makeRequest("/api/gmail/sync?since=1", validCookies()), "sync", {
    fetchImpl: big.fetchImpl,
    refresh: refreshStub().refresh,
  });
  assert.equal(page, 2);
  assert.equal((b.body.newIds as string[]).length, 200);
});

test("history 404 → expired:true with the current profile historyId", async () => {
  const gmail = gmailStub((url) =>
    url.pathname.endsWith("/profile")
      ? jsonRes(200, { emailAddress: "tester@example.com", historyId: "777" })
      : jsonRes(404, {}),
  );
  const { res, body } = await run(makeRequest("/api/gmail/sync?since=5", validCookies()), "sync", {
    fetchImpl: gmail.fetchImpl,
    refresh: refreshStub().refresh,
  });
  assert.equal(res.status, 200);
  assert.deepEqual(body, { account: "tester@example.com", historyId: "777", expired: true });
});

// ---------- mapper ----------

test("toMessageSummary rejects unusable input and truncates List-Unsubscribe", () => {
  assert.equal(toMessageSummary(null), null);
  assert.equal(toMessageSummary({ id: "../x" }), null);
  const long = toMessageSummary({
    id: "m1",
    payload: { headers: [{ name: "List-Unsubscribe", value: `<https://e.com/${"a".repeat(3000)}>` }] },
  });
  assert.equal(long?.listUnsubscribe?.length, 2000);
  assert.equal(long?.threadId, "m1");
  assert.equal(long?.subject, "(no subject)");
  assert.deepEqual(long?.labelIds, []);
});

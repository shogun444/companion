import { test } from "node:test";
import assert from "node:assert/strict";
import {
  listThreads,
  getThread,
  toThreadSummary,
  toThreadDetail,
  GMAIL_API_BASE,
  type FetchLike,
} from "../../src/lib/gmail/gmail-api.ts";
// Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7

type Call = { url: string; init: RequestInit };
const TOKEN = "fake-access-token-xyz";

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function router(
  routes: (url: URL) => Response | Promise<Response>,
  calls: Call[] = [],
): FetchLike {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return routes(new URL(String(input)));
  }) as FetchLike;
}

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");

function meta(id: string, from: string, subject: string, ts: number) {
  return {
    id,
    snippet: "It&#39;s fine &amp; good",
    messages: [
      {
        id: `${id}-m1`,
        internalDate: String(ts),
        payload: {
          headers: [
            { name: "FROM", value: from },
            { name: "To", value: "Me <me@example.com>, b@example.com" },
            { name: "subject", value: subject },
          ],
        },
      },
    ],
  };
}

test("listThreads keeps Gmail order, maps summaries, and passes nextPageToken", async () => {
  const calls: Call[] = [];
  const fetchImpl = router((url) => {
    if (url.pathname.endsWith("/threads")) {
      return json(200, {
        threads: [{ id: "t2" }, { id: "bad/id" }, { id: "t1" }],
        nextPageToken: "next_123",
      });
    }
    if (url.pathname.endsWith("/t2")) return json(200, meta("t2", "Ann <ann@example.com>", "Newer", 2000));
    if (url.pathname.endsWith("/t1")) return json(200, meta("t1", "bob@example.com", "Older", 1000));
    return json(404, {});
  }, calls);

  const res = await listThreads(TOKEN, { fetchImpl });
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.deepEqual(res.data.threads.map((t) => t.id), ["t2", "t1"]);
  assert.equal(res.data.nextPageToken, "next_123");
  const t2 = res.data.threads[0];
  assert.deepEqual(t2.from, { name: "Ann", email: "ann@example.com" });
  assert.equal(t2.to.length, 2);
  assert.equal(t2.subject, "Newer");
  assert.equal(t2.snippet, "It's fine & good");
  assert.equal(t2.messageCount, 1);
  assert.equal(t2.date, new Date(2000).toISOString());

  const list = new URL(calls[0].url);
  assert.equal(list.origin + list.pathname, `${GMAIL_API_BASE}/threads`);
  assert.equal(list.searchParams.get("labelIds"), "INBOX");
  assert.equal(list.searchParams.get("maxResults"), "10");
  const detail = new URL(calls[1].url);
  assert.equal(detail.searchParams.get("format"), "metadata");
  assert.deepEqual(detail.searchParams.getAll("metadataHeaders"), ["From", "To", "Cc", "Subject", "Date"]);
  assert.equal(calls.length, 3, "invalid id is never fetched");
  for (const c of calls) {
    assert.equal((c.init.headers as Record<string, string>).Authorization, `Bearer ${TOKEN}`);
    assert.equal(c.init.cache, "no-store");
  }
});

test("listThreads skips a thread whose metadata fetch fails", async () => {
  const fetchImpl = router((url) => {
    if (url.pathname.endsWith("/threads")) return json(200, { threads: [{ id: "a" }, { id: "b" }] });
    if (url.pathname.endsWith("/a")) return json(500, {});
    return json(200, meta("b", "b@example.com", "B", 1));
  });
  const res = await listThreads(TOKEN, { fetchImpl, maxResults: 99 });
  assert.equal(res.ok, true);
  if (res.ok) assert.deepEqual(res.data.threads.map((t) => t.id), ["b"]);
});

test("invalid pageToken returns 400 without fetching", async () => {
  const calls: Call[] = [];
  const res = await listThreads(TOKEN, { pageToken: "bad token!", fetchImpl: router(() => json(200, {}), calls) });
  assert.deepEqual(res, { ok: false, status: 400, code: "invalid_page_token" });
  assert.equal(calls.length, 0);
});

test("getThread with an invalid id returns 400 without fetching", async () => {
  const calls: Call[] = [];
  const res = await getThread(TOKEN, "../etc", { fetchImpl: router(() => json(200, {}), calls) });
  assert.deepEqual(res, { ok: false, status: 400, code: "invalid_thread_id" });
  assert.equal(calls.length, 0);
});

test("Gmail 401 maps to unauthorized, 404 to not_found, 500 and network to gmail_unavailable", async () => {
  assert.deepEqual(
    await getThread(TOKEN, "t1", { fetchImpl: router(() => json(401, { error: "x" })) }),
    { ok: false, status: 401, code: "unauthorized" },
  );
  assert.deepEqual(
    await getThread(TOKEN, "t1", { fetchImpl: router(() => json(404, {})) }),
    { ok: false, status: 404, code: "not_found" },
  );
  assert.deepEqual(
    await listThreads(TOKEN, { fetchImpl: router(() => json(500, {})) }),
    { ok: false, status: 502, code: "gmail_unavailable" },
  );
  const throwing = (async () => { throw new TypeError("fetch failed"); }) as FetchLike;
  assert.deepEqual(
    await getThread(TOKEN, "t1", { fetchImpl: throwing }),
    { ok: false, status: 502, code: "gmail_unavailable" },
  );
});

test("error results never contain Google response bodies or the token", async () => {
  const leak = "ya29.fake-leaked-token-value";
  const res = await getThread(TOKEN, "t1", {
    fetchImpl: router(() => json(403, { error: { message: leak, token: leak } })),
  });
  const text = JSON.stringify(res);
  assert.ok(!text.includes(leak));
  assert.ok(!text.includes(TOKEN));
  assert.deepEqual(res, { ok: false, status: 502, code: "gmail_unavailable" });
});

test("getThread returns messages in chronological order with decoded bodies", async () => {
  const thread = {
    id: "t9",
    messages: [
      {
        id: "m2",
        internalDate: "2000",
        payload: {
          mimeType: "text/plain",
          headers: [{ name: "From", value: "B <b@example.com>" }, { name: "Subject", value: "Re: Hi" }],
          body: { data: b64("second") },
        },
      },
      {
        id: "m1",
        internalDate: "1000",
        payload: {
          mimeType: "text/plain",
          headers: [
            { name: "From", value: "A <a@example.com>" },
            { name: "Cc", value: "c@example.com" },
            { name: "Subject", value: "=?UTF-8?B?SGkg8J+Riw==?=" },
          ],
          body: { data: b64("first") },
        },
      },
      "garbage",
    ],
  };
  const res = await getThread(TOKEN, "t9", { fetchImpl: router(() => json(200, thread)) });
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.deepEqual(res.data.messages.map((m) => m.id), ["m1", "m2"]);
  assert.equal(res.data.subject, "Hi 👋");
  assert.equal(res.data.messages[0].body, "first");
  assert.deepEqual(res.data.messages[0].cc, [{ name: "", email: "c@example.com" }]);
  assert.equal(res.data.messages[1].internalDate, 2000);
});

test("mappers return null on malformed input instead of throwing", () => {
  for (const bad of [null, undefined, 42, "x", [], {}, { id: "t1" }, { id: "t1", messages: [] }, { id: "../x", messages: [{ id: "m" }] }]) {
    assert.equal(toThreadSummary(bad), null);
    assert.equal(toThreadDetail(bad), null);
  }
  const s = toThreadSummary({ id: "t1", messages: [{ id: "m1" }] });
  assert.equal(s?.subject, "(no subject)");
  assert.equal(s?.date, "");
});

// Validates: Requirements 16.4
test("toThreadSummary strips invisible preheader padding from snippet and subject", () => {
  const raw = meta("t9", "Shop <shop@example.com>", "\u200BBig\u00A0\u00A0sale\u034F", 1000);
  raw.snippet = "Big sale &amp; more" + "\u034F\u200C ".repeat(300);
  const s = toThreadSummary(raw);
  assert.equal(s?.snippet, "Big sale & more");
  assert.equal(s?.subject, "Big sale");
});

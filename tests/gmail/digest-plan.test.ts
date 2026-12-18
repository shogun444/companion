import { test } from "node:test";
import assert from "node:assert/strict";
import { planDigest, type DigestDeps, type DigestResult } from "../../src/lib/gmail/digest-plan.ts";
import { digestStorageKey, parseDigestState, type DigestState } from "../../src/lib/gmail/digest-state.ts";
import type { MessageSummary } from "../../src/lib/gmail/types.ts";
// Validates: Requirements 14.11, 14.12, 14.13, 14.14, 14.16

const ACCOUNT = "me@example.com";
const KEY = digestStorageKey(ACCOUNT);

function summary(id: string, internalDate: number, labelIds = ["INBOX"]): MessageSummary {
  return {
    id,
    threadId: `t${id}`,
    from: { name: "S", email: "s@example.com" },
    to: [],
    cc: [],
    subject: `Subject ${id}`,
    date: "",
    internalDate,
    snippet: "",
    labelIds,
  };
}

interface Fake {
  mailbox: MessageSummary[]; // newest first
  unread?: MessageSummary[];
  historyId: string;
  newIds?: string[];
  expired?: boolean;
  failDetail?: Set<string>;
  status?: string;
}

function setup(fake: Fake, stored?: Partial<DigestState>) {
  const store = new Map<string, string>();
  if (stored) {
    store.set(KEY, JSON.stringify({ v: 1, historyId: null, seenIds: [], pendingIds: [], updatedAt: 1, ...stored }));
  }
  const calls: string[] = [];
  const byId = new Map(fake.mailbox.map((m) => [m.id, m]));
  const page = (list: MessageSummary[], limit: number, token: string | null) => {
    const start = token ? Number(token) : 0;
    const slice = list.slice(start, start + limit);
    const next = start + limit < list.length ? String(start + limit) : undefined;
    return { messages: slice, ...(next ? { nextPageToken: next } : {}) };
  };
  const deps: DigestDeps = {
    storage: { get: (k) => store.get(k) ?? null, set: (k, v) => void store.set(k, v) },
    now: () => 1000,
    fetchJson: async (url) => {
      calls.push(url);
      const u = new URL(url, "http://x");
      if (u.pathname === "/api/gmail/status") {
        return { status: 200, body: { state: fake.status ?? "connected", email: ACCOUNT } };
      }
      if (u.pathname === "/api/gmail/sync") {
        const since = u.searchParams.get("since");
        if (!since) return { status: 200, body: { account: ACCOUNT, historyId: fake.historyId } };
        if (fake.expired) return { status: 200, body: { account: ACCOUNT, historyId: fake.historyId, expired: true } };
        return { status: 200, body: { account: ACCOUNT, historyId: fake.historyId, newIds: fake.newIds ?? [] } };
      }
      if (u.pathname === "/api/gmail/messages") {
        const ids = u.searchParams.get("ids");
        if (ids !== null) {
          return { status: 200, body: { messages: ids.split(",").map((i) => byId.get(i)).filter(Boolean) } };
        }
        const filter = u.searchParams.get("filter") ?? "inbox";
        const list = filter === "unread" ? fake.unread ?? [] : fake.mailbox;
        return { status: 200, body: page(list, Number(u.searchParams.get("limit")), u.searchParams.get("pageToken")) };
      }
      const m = u.pathname.match(/^\/api\/gmail\/messages\/(.+)$/);
      if (m) {
        const id = decodeURIComponent(m[1]);
        if (fake.failDetail?.has(id)) return { status: 502, body: { error: {} } };
        const s = byId.get(id) ?? (fake.unread ?? []).find((x) => x.id === id);
        return s ? { status: 200, body: { message: { ...s, body: `BODY ${id}` } } } : { status: 404, body: {} };
      }
      return { status: 404, body: {} };
    },
  };
  const state = () => parseDigestState(store.get(KEY) ?? null);
  return { deps, store, calls, state };
}

function ok(r: DigestResult) {
  assert.equal(r.ok, true, JSON.stringify(r));
  return r as Extract<DigestResult, { ok: true }>;
}

const mailbox = (n: number) => Array.from({ length: n }, (_, i) => summary(`m${String(n - i).padStart(3, "0")}`, (n - i) * 1000));

test("first check: latest 5, kind latest, nothing stored until commit", async () => {
  const env = setup({ mailbox: mailbox(8), historyId: "500" });
  const r = ok(await planDigest({ mode: "new" }, env.deps));
  assert.equal(r.meta.kind, "latest");
  assert.equal(r.messages.length, 5);
  assert.deepEqual(r.messages.map((m) => m.id), ["m008", "m007", "m006", "m005", "m004"]);
  assert.equal(r.meta.hasOlder, true);
  assert.equal(r.nextPageToken, "5");
  assert.equal(env.store.has(KEY), false);
  r.commit();
  const s = env.state();
  assert.equal(s.historyId, "500");
  assert.deepEqual(s.seenIds, ["m008", "m007", "m006", "m005", "m004"]);
});

test("declining (no commit) leaves stored state unchanged", async () => {
  const env = setup({ mailbox: mailbox(8), historyId: "600", newIds: ["m008", "m007"] }, { historyId: "500", seenIds: ["m001"] });
  const before = env.store.get(KEY);
  const r = ok(await planDigest({ mode: "new" }, env.deps));
  assert.equal(r.messages.length, 2);
  assert.equal(env.store.get(KEY), before);
});

test("new with queue > 5: newest 5 first, rest pending, continue drains them", async () => {
  const box = mailbox(12);
  const env = setup(
    { mailbox: box, historyId: "900", newIds: box.slice(0, 8).map((m) => m.id).reverse() },
    { historyId: "500", seenIds: ["m001"] },
  );
  const r = ok(await planDigest({ mode: "new" }, env.deps));
  assert.equal(r.meta.kind, "new");
  assert.deepEqual(r.messages.map((m) => m.id), ["m012", "m011", "m010", "m009", "m008"]);
  assert.equal(r.meta.remaining, 3);
  assert.ok(env.calls.some((c) => c.startsWith("/api/gmail/sync?since=500")));
  r.commit();
  let s = env.state();
  assert.equal(s.historyId, "900");
  assert.deepEqual([...s.pendingIds].sort(), ["m005", "m006", "m007"]);

  const c = ok(await planDigest({ mode: "continue" }, env.deps));
  assert.deepEqual(c.messages.map((m) => m.id), ["m007", "m006", "m005"]);
  assert.equal(c.meta.remaining, 0);
  assert.ok(!env.calls.slice(-6).some((u) => u.startsWith("/api/gmail/sync")));
  c.commit();
  s = env.state();
  assert.deepEqual(s.pendingIds, []);
  assert.equal(s.historyId, "900");
  assert.equal(new Set(s.seenIds).size, s.seenIds.length);

  const again = await planDigest({ mode: "continue" }, env.deps);
  assert.equal(again.ok, false);
  assert.equal(!again.ok && again.reason, "empty");
});

test("details that fail to load stay pending instead of being dropped", async () => {
  const box = mailbox(3);
  const env = setup(
    { mailbox: box, historyId: "700", newIds: box.map((m) => m.id), failDetail: new Set(["m002"]) },
    { historyId: "500" },
  );
  const r = ok(await planDigest({ mode: "new" }, env.deps));
  assert.deepEqual(r.messages.map((m) => m.id), ["m003", "m001"]);
  r.commit();
  assert.deepEqual(env.state().pendingIds, ["m002"]);
  assert.ok(!env.state().seenIds.includes("m002"));
});

test("expired history: latest 20 minus seen, fallback flagged", async () => {
  const env = setup({ mailbox: mailbox(25), historyId: "999", expired: true }, { historyId: "1", seenIds: ["m025", "m024"] });
  const r = ok(await planDigest({ mode: "new" }, env.deps));
  assert.equal(r.meta.fallback, true);
  assert.deepEqual(r.messages.map((m) => m.id), ["m023", "m022", "m021", "m020", "m019"]);
  assert.equal(r.meta.remaining, 13);
  assert.ok(env.calls.includes("/api/gmail/messages?limit=20&filter=inbox"));
  r.commit();
  assert.equal(env.state().historyId, "999");
});

test("empty: no new messages returns empty and only advances the history ID", async () => {
  const env = setup({ mailbox: mailbox(3), historyId: "800", newIds: ["m003"] }, { historyId: "500", seenIds: ["m003"], updatedAt: 42 });
  const r = await planDigest({ mode: "new" }, env.deps);
  assert.deepEqual(r, { ok: false, reason: "empty", account: ACCOUNT, lastCheckedAt: 42 });
  const s = env.state();
  assert.equal(s.historyId, "800");
  assert.deepEqual(s.seenIds, ["m003"]);
  assert.ok(!env.calls.some((c) => c.startsWith("/api/gmail/messages")));
});

test("unread: includes seen messages and commit does not mark them seen", async () => {
  const unread = [summary("u2", 2000, ["INBOX", "UNREAD"]), summary("u1", 1000, ["INBOX", "UNREAD"])];
  const env = setup({ mailbox: mailbox(2), unread, historyId: "5" }, { historyId: "5", seenIds: ["u2"] });
  const before = env.store.get(KEY);
  const r = ok(await planDigest({ mode: "unread" }, env.deps));
  assert.equal(r.meta.kind, "unread");
  assert.deepEqual(r.messages.map((m) => m.id), ["u2", "u1"]);
  r.commit();
  assert.equal(env.store.get(KEY), before);
});

test("older: pages with the token and skips seen messages", async () => {
  const env = setup({ mailbox: mailbox(12), historyId: "5" }, { historyId: "5", seenIds: ["m007"] });
  const r = ok(await planDigest({ mode: "older", pageToken: "5" }, env.deps));
  assert.equal(r.meta.kind, "older");
  assert.deepEqual(r.messages.map((m) => m.id), ["m006", "m005", "m004", "m003"]);
  assert.equal(r.nextPageToken, "10");
  r.commit();
  assert.ok(env.state().seenIds.includes("m006"));
});

test("not connected and expired states short-circuit without Gmail calls", async () => {
  const a = setup({ mailbox: [], historyId: "1", status: "disconnected" });
  assert.deepEqual(await planDigest({ mode: "new" }, a.deps), { ok: false, reason: "not_connected" });
  const b = setup({ mailbox: [], historyId: "1", status: "expired" });
  assert.deepEqual(await planDigest({ mode: "new" }, b.deps), { ok: false, reason: "expired" });
  assert.equal(a.calls.length + b.calls.length, 2);
});

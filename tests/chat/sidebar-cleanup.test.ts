import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyArchive,
  CURATED_SAMPLE_IDS,
  planSidebarCleanup,
  runSidebarCleanupOnce,
  SAMPLE_VISIBILITY,
  SIDEBAR_CLEANUP_FLAG_KEY,
  SIDEBAR_CLEANUP_TITLES,
} from "../../src/lib/sidebar-cleanup.ts";
import type { InboxItem } from "../../src/lib/inbox-store.ts";
// Validates: Requirements 18.5

function chat(id: string, subject: string, firstUser = subject, extra: Partial<InboxItem> = {}): InboxItem {
  return {
    id,
    slug: id,
    channel: "gmail",
    sender: "OpenUI",
    handleOrEmail: "workspace",
    subject,
    timestamp: "now",
    status: "needs_reply",
    messages: [{ id: `${id}-u`, role: "user", content: firstUser, timestamp: "now" }],
    ...extra,
  };
}

const opts = { titles: SIDEBAR_CLEANUP_TITLES, curatedIds: CURATED_SAMPLE_IDS };

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
  };
}

test("at most six curated samples, all known sample ids", () => {
  assert.ok(CURATED_SAMPLE_IDS.length > 0 && CURATED_SAMPLE_IDS.length <= 6);
  for (const id of CURATED_SAMPLE_IDS) assert.equal(SAMPLE_VISIBILITY[id]?.hidden, false);
});

test("archives listed titles (trim, case-insensitive), hidden samples; keeps curated and assistant", () => {
  const items = [
    chat("assistant-home", "hey"),
    chat("a", "  HEY "),
    chat("b", "Check Gmail — summarize my 5 latest emails"),
    chat("c", "plan a trip to goa"),
    chat("d", "something else", "what is genUI?"),
    chat("slack-budget", "Q4 Gateway & Search Budget Split"),
    chat("gmail-partnership", "Freelance Partnership"),
  ];
  const ids = planSidebarCleanup(items, opts);
  assert.deepEqual(ids.sort(), ["a", "b", "d", "slack-budget"]);
});

test("duplicates keep the newest (first) visible", () => {
  const items = [chat("new", "draft a memo"), chat("mid", "Draft a memo"), chat("old", "draft a memo")];
  assert.deepEqual(planSidebarCleanup(items, opts).sort(), ["mid", "old"]);
});

test("skips live Gmail items and already-archived items", () => {
  const items = [
    chat("g", "hey", "hey", { source: "gmail" }),
    chat("x", "hey", "hey", { status: "archived" }),
  ];
  assert.deepEqual(planSidebarCleanup(items, opts), []);
});

test("runs once per flag; second run changes nothing", () => {
  const storage = memoryStorage();
  const items = [chat("a", "hey"), chat("b", "real chat")];
  const first = runSidebarCleanupOnce(items, storage, opts);
  assert.equal(first.changed, true);
  assert.equal(storage.getItem(SIDEBAR_CLEANUP_FLAG_KEY), "1");
  assert.equal(first.items.find((i) => i.id === "a")?.status, "archived");
  const restored = first.items.map((i) => ({ ...i, status: "needs_reply" as const }));
  const second = runSidebarCleanupOnce(restored, storage, opts);
  assert.equal(second.changed, false);
  assert.equal(second.items, restored, "a user's unarchive is not undone");
});

// Small seeded PRNG (mulberry32) so failures are reproducible.
function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomItems(rand: () => number): InboxItem[] {
  const ids = ["assistant-home", ...Object.keys(SAMPLE_VISIBILITY), "c1", "c2", "c3", "c4", "c5"];
  const subjects = [...SIDEBAR_CLEANUP_TITLES, "dup", "Dup ", "real chat", ""];
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
  return ids
    .filter(() => rand() < 0.6)
    .sort(() => rand() - 0.5)
    .map((id) => {
      const subject = pick(subjects);
      return chat(id, subject, subject, {
        status: rand() < 0.2 ? "archived" : "needs_reply",
        source: rand() < 0.1 ? "gmail" : undefined,
      });
    });
}

test("property: never deletes, never archives assistant-home, plan is idempotent", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const items = randomItems(rng(seed));
    const ids = planSidebarCleanup(items, opts);
    assert.ok(!ids.includes("assistant-home"), `seed ${seed}`);
    const next = applyArchive(items, ids);
    assert.deepEqual(next.map((i) => i.id), items.map((i) => i.id), `seed ${seed}`);
    assert.deepEqual(planSidebarCleanup(next, opts), [], `seed ${seed}`);
  }
});

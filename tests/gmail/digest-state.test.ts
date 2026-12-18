import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BATCH_SIZE,
  SEEN_CAP,
  buildQueue,
  commitBatch,
  digestStorageKey,
  emptyDigestState,
  filterUnseen,
  orderMessages,
  parseDigestState,
  takeBatch,
  type DigestState,
} from "../../src/lib/gmail/digest-state.ts";
// Validates: Requirements 14.12, 14.13, 14.14

function state(over: Partial<DigestState> = {}): DigestState {
  return { ...emptyDigestState(), ...over };
}

test("digestStorageKey lowercases and trims the account", () => {
  assert.equal(digestStorageKey("  Me@Gmail.com "), "smart-inbox:gmail-digest:v1:me@gmail.com");
});

test("buildQueue dedupes across newIds and pending, newIds first, excludes seen", () => {
  const s = state({ seenIds: ["s1"], pendingIds: ["p1", "n2", "s1"] });
  assert.deepEqual(buildQueue(s, ["n1", "n2", "n1", "s1"]), ["n1", "n2", "p1"]);
});

test("orderMessages sorts out-of-order input by internalDate desc and breaks ties by id desc", () => {
  const input = [
    { id: "a", internalDate: 100 },
    { id: "c", internalDate: 300 },
    { id: "b", internalDate: 200 },
    { id: "x", internalDate: 200 },
    { id: "a", internalDate: 999 },
  ];
  const ids = orderMessages(input).map((m) => m.id);
  assert.deepEqual(ids, ["c", "x", "b", "a"]);
  // Deterministic regardless of input order.
  const reversed = orderMessages([...input].reverse().filter((m) => m.internalDate !== 999));
  assert.deepEqual(reversed.map((m) => m.id), ["c", "x", "b", "a"]);
});

test("filterUnseen drops seen messages", () => {
  const s = state({ seenIds: ["a"] });
  assert.deepEqual(filterUnseen([{ id: "a" }, { id: "b" }], s), [{ id: "b" }]);
});

test("pending carry-over: 12 new → 5, then 5, then 2, never repeating", () => {
  const newIds = Array.from({ length: 12 }, (_, i) => `m${String(i).padStart(2, "0")}`);
  let s = state({ historyId: "10" });
  const summarized: string[] = [];

  let queue = buildQueue(s, newIds);
  let { batch, remaining } = takeBatch(queue);
  assert.equal(batch.length, BATCH_SIZE);
  assert.equal(remaining.length, 7);
  s = commitBatch(s, { batchIds: batch, remainingIds: remaining, historyId: "20", now: 1 });
  summarized.push(...batch);
  assert.equal(s.pendingIds.length, 7);
  assert.equal(s.historyId, "20");

  for (const expected of [5, 2]) {
    queue = buildQueue(s, []);
    ({ batch, remaining } = takeBatch(queue));
    assert.equal(batch.length, expected);
    s = commitBatch(s, { batchIds: batch, remainingIds: remaining, now: 2 });
    summarized.push(...batch);
  }
  assert.deepEqual(s.pendingIds, []);
  assert.equal(new Set(summarized).size, 12);
  assert.deepEqual(buildQueue(s, newIds), []);
});

test("commitBatch caps seen FIFO at SEEN_CAP, dropping the oldest", () => {
  const old = Array.from({ length: SEEN_CAP }, (_, i) => `o${i}`);
  const s = commitBatch(state({ seenIds: old }), { batchIds: ["n1", "n2"], remainingIds: [], now: 5 });
  assert.equal(s.seenIds.length, SEEN_CAP);
  assert.equal(s.seenIds[0], "o2");
  assert.deepEqual(s.seenIds.slice(-2), ["n1", "n2"]);
  assert.equal(s.updatedAt, 5);
});

test("commitBatch never re-adds seen IDs to pending and is pure", () => {
  const s = state({ seenIds: ["a"], pendingIds: ["b"], historyId: "7" });
  const snapshot = structuredClone(s);
  const next = commitBatch(s, { batchIds: ["b"], remainingIds: ["a", "b", "c", "c"], historyId: "bad", now: 9 });
  assert.deepEqual(next.pendingIds, ["c"]);
  assert.deepEqual(next.seenIds, ["a", "b"]);
  assert.equal(next.historyId, "7");
  assert.deepEqual(s, snapshot);
});

test("declining (no commit) leaves state deep-equal", () => {
  const s = state({ seenIds: ["a"], pendingIds: ["b"], historyId: "3", updatedAt: 4 });
  const snapshot = structuredClone(s);
  const queue = buildQueue(s, ["c"]);
  takeBatch(queue);
  filterUnseen([{ id: "a" }], s);
  assert.deepEqual(s, snapshot);
});

test("parseDigestState is defensive", () => {
  assert.deepEqual(parseDigestState("{not json"), emptyDigestState());
  assert.deepEqual(parseDigestState(null), emptyDigestState());
  assert.deepEqual(parseDigestState([1, 2]), emptyDigestState());
  assert.deepEqual(parseDigestState({ v: 2, seenIds: ["a"] }), emptyDigestState());

  const parsed = parseDigestState(
    JSON.stringify({
      v: 1,
      historyId: "12x",
      seenIds: ["a", "a", 5, "bad id", "<x>", "b"],
      pendingIds: ["b", "c", "c", null],
      updatedAt: "now",
    }),
  );
  assert.deepEqual(parsed, { v: 1, historyId: null, seenIds: ["a", "b"], pendingIds: ["c"], updatedAt: 0 });

  const ok = parseDigestState({ v: 1, historyId: "123", seenIds: [], pendingIds: [], updatedAt: 42 });
  assert.equal(ok.historyId, "123");
  assert.equal(ok.updatedAt, 42);
});

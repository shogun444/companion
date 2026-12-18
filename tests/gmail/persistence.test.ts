import { test } from "node:test";
import assert from "node:assert/strict";
import {
  itemSource,
  persistableItems,
} from "../../src/lib/gmail/persistence.ts";

type Item = { id: string; source?: "gmail" | "demo"; gmail?: { threadId: string } };

test("itemSource treats a missing source as demo", () => {
  assert.equal(itemSource({}), "demo");
  assert.equal(itemSource({ source: "demo" }), "demo");
  assert.equal(itemSource({ source: "gmail" }), "gmail");
});

test("persistableItems drops gmail items and keeps demo items unchanged and in order", () => {
  const a: Item = { id: "a" };
  const b: Item = { id: "b", source: "gmail", gmail: { threadId: "t1" } };
  const c: Item = { id: "c", source: "demo" };
  const d: Item = { id: "d", source: "gmail", gmail: { threadId: "t2" } };
  const e: Item = { id: "e" };
  const input = [a, b, c, d, e];
  const out = persistableItems(input);
  assert.deepEqual(out.map((i) => i.id), ["a", "c", "e"]);
  assert.equal(out[0], a);
  assert.equal(out[1], c);
  assert.equal(out[2], e);
  // Input is not mutated.
  assert.equal(input.length, 5);
});

test("persistableItems handles empty and all-gmail lists", () => {
  assert.deepEqual(persistableItems([]), []);
  assert.deepEqual(
    persistableItems<Item>([{ id: "x", source: "gmail" }]),
    [],
  );
});

test("serialized persistable output contains no gmail thread data", () => {
  const json = JSON.stringify(
    persistableItems<Item>([
      { id: "demo-1" },
      { id: "g-1", source: "gmail", gmail: { threadId: "secretThread123" } },
    ]),
  );
  assert.ok(!json.includes("secretThread123"));
  assert.ok(json.includes("demo-1"));
});

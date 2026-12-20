import { test } from "node:test";
import assert from "node:assert/strict";
import { fretInput } from "../../src/lib/guitar/fret-input.ts";

const note = { string: 2, bar: 1, tick: 0, fret: 2 };
const prefix = { time: 0, digit: "2", note, changed: true };

test("keyboard and numpad digits combine into a single undo step", () => {
  assert.equal(fretInput("2", "Digit2", note, 0)?.prefix, "2");
  assert.deepEqual(fretInput("ArrowLeft", "Numpad4", note, 200, prefix), {
    fret: 24,
    merge: true,
    prefix: undefined,
  });
  assert.equal(
    fretInput("4", "Digit4", note, 200, { ...prefix, changed: false })?.merge,
    false,
  );
  assert.equal(fretInput("0", "Digit0", note, 200)?.fret, 0);
  assert.equal(fretInput("x", "KeyX", note, 200), undefined);
});

test("a different note, a timeout or a fret above 24 starts fresh", () => {
  assert.equal(fretInput("3", "Digit3", { ...note }, 200, prefix)?.fret, 3);
  assert.equal(fretInput("2", "Digit2", note, 900, prefix)?.fret, 2);
  assert.equal(fretInput("5", "Digit5", note, 100, prefix)?.merge, false);
});

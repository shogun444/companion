import { test } from "node:test";
import assert from "node:assert/strict";
import { createSubmitGuard } from "../../src/lib/submit-guard.ts";
// Validates: Requirements 18.2

function clock(start = 0) {
  let t = start;
  return { now: () => t, advance: (ms: number) => void (t += ms) };
}

test("the same submission id twice: the second is ignored", () => {
  const guard = createSubmitGuard({ now: clock().now });
  assert.equal(guard.accept({ id: "a", text: "find the top 5 emails that need priority" }), true);
  assert.equal(guard.accept({ id: "a", text: "find the top 5 emails that need priority" }), false);
  guard.settle("a");
  assert.equal(guard.accept({ id: "a", text: "anything" }), false, "an id is never reused");
});

test("identical text while the first is in flight is ignored (Enter + click)", () => {
  const c = clock();
  const guard = createSubmitGuard({ now: c.now });
  assert.equal(guard.accept({ id: "a", text: "hello" }), true);
  c.advance(5_000);
  assert.equal(guard.accept({ id: "b", text: "  Hello " }), false);
  assert.equal(guard.busy(), true);
});

test("identical text in the same tick after a sync settle is ignored", () => {
  const c = clock();
  const guard = createSubmitGuard({ now: c.now });
  assert.equal(guard.accept({ id: "a", text: "hello" }), true);
  guard.settle("a");
  assert.equal(guard.accept({ id: "b", text: "hello" }), false);
});

test("a new id later with the same text is allowed (intentional repeat)", () => {
  const c = clock();
  const guard = createSubmitGuard({ now: c.now, windowMs: 800 });
  assert.equal(guard.accept({ id: "a", text: "hello" }), true);
  guard.settle("a");
  c.advance(801);
  assert.equal(guard.accept({ id: "b", text: "hello" }), true);
  assert.equal(guard.busy(), true);
  guard.settle("b");
  assert.equal(guard.busy(), false);
});

test("different text is allowed right away", () => {
  const guard = createSubmitGuard({ now: clock().now });
  assert.equal(guard.accept({ id: "a", text: "hello" }), true);
  assert.equal(guard.accept({ id: "b", text: "something else" }), true);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createParser } from "@openuidev/lang-core";
import { smartInboxExamples } from "../../src/lib/prompt-options.ts";
import { COMPONENT_POLICY } from "../../src/lib/component-policy.ts";

// Requirement 17: every prompt example and policy component must match the
// registered library, so the model is never taught a program that fails to render.

const spec = JSON.parse(
  fs.readFileSync(new URL("../../src/generated/spec.json", import.meta.url), "utf8"),
);
const parser = createParser(spec.schema, "root");
const known = new Set(Object.keys(spec.components));

/** Collects every component typeName reachable from a parsed node. */
function componentNames(node: unknown, out: Set<string> = new Set()): Set<string> {
  if (Array.isArray(node)) {
    for (const child of node) componentNames(child, out);
  } else if (node && typeof node === "object") {
    const n = node as { type?: unknown; typeName?: unknown };
    if (n.type === "element" && typeof n.typeName === "string") out.add(n.typeName);
    for (const value of Object.values(node)) componentNames(value, out);
  }
  return out;
}

test("there are prompt examples to validate", () => {
  assert.ok(smartInboxExamples.length > 0);
});

smartInboxExamples.forEach((program, i) => {
  const label = program.split("\n")[0].slice(0, 70);
  test(`prompt example ${i + 1} parses cleanly: ${label}`, () => {
    const result = parser.parse(program);
    assert.ok(result.root, "no root produced");
    assert.deepEqual(result.meta.errors, []);
    assert.equal(result.meta.incomplete, false);
    assert.deepEqual(result.meta.unresolved, []);
    for (const name of componentNames(result.root)) {
      assert.ok(known.has(name), `unknown component ${name}`);
    }
  });
});

test("every policy component exists in the generated spec", () => {
  for (const entry of COMPONENT_POLICY) {
    for (const name of entry.components) {
      assert.ok(known.has(name), `${entry.category}: unknown component ${name}`);
    }
  }
});

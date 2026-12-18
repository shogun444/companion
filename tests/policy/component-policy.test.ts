import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  COMPONENT_POLICY,
  classifyRequest,
  policyRules,
  type RequestCategory,
} from "../../src/lib/component-policy.ts";

const spec = JSON.parse(
  fs.readFileSync(new URL("../../src/generated/spec.json", import.meta.url), "utf8"),
);

test("every policy component exists in the generated library spec", () => {
  const known = new Set(Object.keys(spec.components));
  for (const entry of COMPONENT_POLICY) {
    for (const name of entry.components) {
      assert.ok(known.has(name), `${entry.category}: unknown component ${name}`);
    }
  }
});

test("knowledge and smalltalk are level 1 with no components", () => {
  for (const category of ["knowledge", "smalltalk"] as const) {
    const entry = COMPONENT_POLICY.find((e) => e.category === category);
    assert.ok(entry);
    assert.equal(entry.level, 1);
    assert.deepEqual(entry.components, []);
  }
});

const TABLE: Array<[string, RequestCategory]> = [
  ["Sam Altman", "person"],
  ["Who is Jensen Huang?", "person"],
  ["Interstellar", "media"],
  ["Tell me about Oppenheimer", "media"],
  ["What is GenUI?", "knowledge"],
  ["Explain React Server Components", "knowledge"],
  ["hey", "smalltalk"],
  ["thanks", "smalltalk"],
  ["Create a button", "interactive"],
  ["build a small calculator", "interactive"],
  ["Find restaurants in Siliguri", "places"],
  ["What are my latest emails?", "gmail"],
  ["Find my Stripe invoice", "gmail"],
  ["Show my GitHub contributions", "github"],
  ["Analyze this CSV", "documents"],
  ["Add my weekly routine", "schedule"],
  ["Send this email", "action"],
];

for (const [text, expected] of TABLE) {
  test(`classifyRequest(${JSON.stringify(text)}) -> ${expected}`, () => {
    assert.equal(classifyRequest(text), expected);
  });
}

test("policyRules includes the level-1 prose rule and the selection rules", () => {
  const rules = policyRules();
  const joined = rules.join("\n");
  assert.ok(rules.some((r) => /^Level 1 answers .*plain prose with no cards/.test(r)));
  assert.match(joined, /Level 1 \(plain prose, no cards\): smalltalk, knowledge\./);
  assert.match(joined, /never invent new layouts/);
  assert.match(joined, /one layout per answer/);
  assert.match(joined, /omit fields you could not verify/);
});

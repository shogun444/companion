import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createParser } from "@openuidev/lang-core";
import { buildGmailSearchProgram } from "../../src/lib/gmail/gmail-search-program.ts";
import { gmailSearchQuery } from "../../src/lib/gmail/gmail-search.ts";

const spec = JSON.parse(
  fs.readFileSync(new URL("../../src/generated/spec.json", import.meta.url), "utf8"),
);
const parser = createParser(spec.schema, "root");

type Node = { type: string; typeName: string; props: Record<string, unknown> };

function parseSearch(program: string): Node {
  const result = parser.parse(program);
  assert.deepEqual(result.meta.errors, []);
  assert.equal(result.meta.incomplete, false);
  const root = result.root as unknown as Node;
  assert.equal(root.type, "element");
  assert.equal(root.typeName, "GmailSearch");
  return root;
}

test("spec registers GmailSearch", () => {
  assert.ok(JSON.stringify(spec).includes("GmailSearch"));
});

test("GmailSearch program round-trips tricky queries and labels", () => {
  const cases: Array<[string, string]> = [
    ['from:stripe "rent due"', 'Emails from Stripe about "rent due"'],
    ['"a \\ b" \\"', 'Back\\slash "quoted" label'],
    ["from:zoë@exämple.com नमस्ते 😀", "Emails from zoë@exämple.com"],
    ["line\nbreak \u2028\u2029 tab\t", 'Label"); root = Text("pwned'],
    ["(invoice OR receipt OR bill) newer_than:90d", "Invoices and receipts in the last 90 days"],
  ];
  for (const [query, label] of cases) {
    const program = buildGmailSearchProgram(query, label);
    assert.ok(!program.includes("\u2028") && !program.includes("\u2029"));
    const root = parseSearch(program);
    assert.equal(root.props.query, query);
    assert.equal(root.props.title, label);
  }
});

test("gmailSearchQuery output builds a parseable program", () => {
  const search = gmailSearchQuery('show emails from Stripe about "late fee"', new Date(2025, 0, 2));
  assert.ok(search);
  const root = parseSearch(buildGmailSearchProgram(search.query, search.label));
  assert.equal(root.props.query, search.query);
  assert.equal(root.props.title, search.label);
});

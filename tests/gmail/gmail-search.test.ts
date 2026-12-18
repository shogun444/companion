import { test } from "node:test";
import assert from "node:assert/strict";
import { extractInvoiceFacts, gmailSearchQuery } from "../../src/lib/gmail/gmail-search.ts";
// Validates: Requirements 15.3, 15.4

// Local time, so the expected after: date is the same local calendar day.
const NOW = new Date(2025, 2, 7, 9, 30); // 2025-03-07 local

test("gmailSearchQuery maps specific requests to Gmail queries", () => {
  const cases: Array<[string, string, string]> = [
    ["emails from Stripe", "from:stripe", "Emails from Stripe"],
    ["mail from stripe.com", "from:stripe", "Emails from Stripe"],
    ["show emails from ann@example.com", "from:ann@example.com", "Emails from ann@example.com"],
    ["my invoices", "(invoice OR receipt OR bill) newer_than:90d", "Invoices and receipts in the last 90 days"],
    ["find my receipts", "(invoice OR receipt OR bill) newer_than:90d", "Invoices and receipts in the last 90 days"],
    ["my Stripe invoice", "from:stripe (invoice OR receipt)", "Invoices and receipts from Stripe"],
    ["invoices from Stripe", "from:stripe (invoice OR receipt)", "Invoices and receipts from Stripe"],
    ["my phone bill", "(invoice OR receipt OR bill) newer_than:90d", "Invoices and receipts in the last 90 days"],
    ["what arrived today?", "in:inbox after:2025/03/07", "Inbox messages from today"],
    ["emails today", "in:inbox after:2025/03/07", "Inbox messages from today"],
    ["emails about the rent increase", '"rent increase"', 'Emails about "rent increase"'],
    ["emails from stripe about refunds", 'from:stripe "refunds"', 'Emails from Stripe about "refunds"'],
    ["unread from Stripe", "is:unread from:stripe", "Unread emails from Stripe"],
    ["unread emails from GitHub", "is:unread from:github", "Unread emails from Github"],
    ["emails from bill", "from:bill", "Emails from Bill"],
  ];
  for (const [input, query, label] of cases) {
    assert.deepEqual(gmailSearchQuery(input, NOW), { query, label }, input);
  }
});

test("gmailSearchQuery pads today's local date", () => {
  const r = gmailSearchQuery("what came in today", new Date(2026, 0, 5, 23, 59));
  assert.equal(r?.query, "in:inbox after:2026/01/05");
});

test("gmailSearchQuery returns null for drafting, Gmail questions, generic checks, and non-mail text", () => {
  for (const input of [
    "",
    "   ",
    "draft an email to Stripe about my invoice",
    "reply to the email from Ann",
    "send my invoice to Bob",
    "create an invoice email UI",
    "how do I find emails from Stripe",
    "connect my gmail",
    "check my gmail",
    "summarize my inbox",
    "unread emails",
    "what needs my attention?",
    "what is an invoice?",
    "quotes from Einstein",
    "what's the weather today",
    "x".repeat(201),
  ]) {
    assert.equal(gmailSearchQuery(input, NOW), null, input);
  }
});

test("gmailSearchQuery sanitizes tokens and never emits operators from user text", () => {
  const r = gmailSearchQuery('emails from "stripe;rm" about <b>tax</b> forms', NOW);
  assert.ok(r);
  assert.match(r.query, /^from:[\p{L}\p{N}.@_-]+ "[\p{L}\p{N}.@_ -]+"$/u);
  assert.ok(r.query.length <= 200);
});

// ---------- invoice facts ----------

const value = (facts: ReturnType<typeof extractInvoiceFacts>, label: string) =>
  facts.fields.find((f) => f.label === label)?.value ?? null;

test("extractInvoiceFacts reads verbatim fields with evidence", () => {
  const facts = extractInvoiceFacts({
    subject: "Your Stripe invoice #INV-2041",
    from: "Stripe <billing@stripe.com>",
    body: [
      "Hi there,",
      "Amount due: $1,234.56",
      "Due date: March 15, 2025",
      "Billing period: Feb 1 – Feb 28, 2025.",
      "Your payment was received. Thanks!",
    ].join("\n"),
  });
  assert.equal(facts.isInvoice, true);
  assert.deepEqual(facts.fields.map((f) => f.label), ["Amount", "Due date", "Invoice number", "Status", "Period"]);
  assert.equal(value(facts, "Amount"), "$1,234.56");
  assert.equal(value(facts, "Due date"), "March 15, 2025");
  assert.equal(value(facts, "Invoice number"), "INV-2041");
  assert.equal(value(facts, "Status"), "payment was received");
  assert.equal(value(facts, "Period"), "Feb 1 – Feb 28, 2025");
  const amount = facts.fields[0];
  assert.equal(amount.evidence, "Amount due: $1,234.56");
  for (const f of facts.fields) assert.ok((f.evidence ?? "").length <= 160);
});

test("extractInvoiceFacts handles other currencies and code-adjacent amounts", () => {
  assert.equal(value(extractInvoiceFacts({ subject: "Receipt", from: "", body: "Total: €12.00" }), "Amount"), "€12.00");
  assert.equal(
    value(extractInvoiceFacts({ subject: "Payment receipt", from: "", body: "Amount paid ₹1,694.07 via UPI" }), "Amount"),
    "₹1,694.07",
  );
  assert.equal(value(extractInvoiceFacts({ subject: "Bill", from: "", body: "Total 45.10 USD" }), "Amount"), "45.10 USD");
  const failed = extractInvoiceFacts({ subject: "Billing", from: "", body: "Your payment failed. Update your card." });
  assert.equal(value(failed, "Status"), "failed");
});

test("extractInvoiceFacts leaves missing fields null and does not guess from unrelated numbers", () => {
  const facts = extractInvoiceFacts({
    subject: "Your order receipt",
    from: "shop@example.com",
    body: [
      "Protein powder, 100 g protein per serving.",
      "Call us at +1 555 123 4567 or 1800-123-456.",
      "Order 3 items, ships in 2 days.",
      "Login failed on your other device.",
      "Your invoice number is attached.",
    ].join("\n"),
  });
  assert.equal(facts.isInvoice, true);
  for (const f of facts.fields) {
    assert.equal(f.value, null, f.label);
    assert.equal(f.evidence, undefined);
  }
});

test("extractInvoiceFacts: non-invoice mail is not an invoice", () => {
  const facts = extractInvoiceFacts({ subject: "Lunch?", from: "ann@example.com", body: "Total: $20 for pizza" });
  assert.equal(facts.isInvoice, false);
  assert.ok(facts.fields.every((f) => f.value === null));
});

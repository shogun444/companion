import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  buildResultsEmail,
  ExportEmailError,
  extractExportItems,
} from "../../src/lib/gmail/export-email.ts";

const spec = JSON.parse(
  fs.readFileSync(new URL("../../src/generated/spec.json", import.meta.url), "utf8"),
);

const PROGRAM = `root = Col([card])
card = DecisionCard("Cafes in Siliguri", "Siliguri", "Cafe", [
  {rank: 1, name: "Lama <script>alert(1)</script>", overallScore: 4.7, priceRange: "₹₹", address: "Sevoke Rd", lat: 26.74, lng: 88.43, qualityScore: 9, cleanlinessScore: 8, valueScore: 8, verdict: "Great momos & tea.", imageUrl: "https://example.com/lama.jpg", cuisineOrCategory: "Tibetan", reviewCount: "1,200 reviews", bookingLinks: [{label: "Zomato", url: "https://www.zomato.com/lama"}, {label: "Evil", url: "javascript:alert(1)"}], reviews: [{author: "A", rating: "5", snippet: "Yum", sourceName: "Google", sourceUrl: "https://maps.google.com/review/1"}]},
  {rank: 2, name: "Dakini Cafe", overallScore: 4.5, qualityScore: 8, cleanlinessScore: 8, valueScore: 9, verdict: "Cozy.", imageUrl: "http://example.com/dakini.jpg", reviews: [{author: "B", rating: "4", snippet: "Nice", sourceName: "Blog", sourceUrl: "javascript:alert(2)"}]}
], null, "place")`;

test("extractExportItems collects DecisionCard items and drops unsafe URLs", () => {
  const items = extractExportItems(PROGRAM, spec.schema);
  assert.equal(items.length, 2);
  const [a, b] = items;

  assert.equal(a.name, "Lama <script>alert(1)</script>");
  assert.equal(a.subtitle, "Tibetan · Sevoke Rd");
  assert.equal(a.rating, "4.7 · 1,200 reviews");
  assert.equal(a.priceRange, "₹₹");
  assert.equal(a.imageUrl, "https://example.com/lama.jpg");
  assert.equal(a.mapsUrl, "https://www.google.com/maps/search/?api=1&query=26.74,88.43");
  assert.deepEqual(a.sourceUrls, [
    { label: "Google", url: "https://maps.google.com/review/1" },
    { label: "Zomato", url: "https://www.zomato.com/lama" },
  ]);

  assert.equal(b.name, "Dakini Cafe");
  assert.equal(b.imageUrl, undefined, "http image dropped");
  assert.deepEqual(b.sourceUrls, [], "javascript: url dropped");
  assert.equal(b.priceRange, undefined);
  assert.equal(
    b.mapsUrl,
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent("Dakini Cafe, Siliguri")}`,
  );
});

test("buildResultsEmail escapes values, has no scripts, and includes a text alternative", () => {
  const items = extractExportItems(PROGRAM, spec.schema);
  const email = buildResultsEmail(items, { title: "Cafes\r\nBcc: x@evil.com", intro: "<b>hi</b>" });

  assert.ok(!/<script/i.test(email.html));
  assert.ok(email.html.includes("Lama &lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(email.html.includes("&lt;b&gt;hi&lt;/b&gt;"));
  assert.ok(!email.html.includes("javascript:"));
  assert.ok(email.html.includes("Open in Maps"));
  assert.ok(email.html.includes("Sent from OpenUI Companion"));

  assert.ok(email.text.includes("https://www.zomato.com/lama"));
  assert.ok(email.text.includes("https://www.google.com/maps/search/?api=1&query=26.74,88.43"));

  assert.ok(!/[\r\n]/.test(email.subject));
  assert.ok(email.subject.length <= 150);
  assert.ok(email.subject.endsWith("— from OpenUI Companion"));
});

test("buildResultsEmail truncates long subjects", () => {
  const items = extractExportItems(PROGRAM, spec.schema);
  const email = buildResultsEmail(items, { title: "x".repeat(400) });
  assert.ok(email.subject.length <= 150);
});

test("buildResultsEmail throws a clear error for empty items", () => {
  assert.throws(() => buildResultsEmail([], { title: "Nothing" }), ExportEmailError);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  buildResultsEmail,
  ExportEmailError,
  extractEmailItems,
  extractExportItems,
  githubReportItem,
  resolveEmailPhotos,
  safeEmailImage,
} from "../../src/lib/gmail/export-email.ts";
import { buildMessage } from "../../src/lib/gmail/rfc2822.ts";
import { createRichDraft, editRichDraft, richDraftInScope, richDraftPreview } from "../../src/lib/gmail/rich-draft.ts";
import { parseCsvText } from "../../src/lib/documents/csv.ts";
import { inferColumns } from "../../src/lib/documents/analysis.ts";
import type { StoredDoc } from "../../src/lib/documents/doc-store.ts";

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

test("rich exports include optional recommendations without altering place-only extraction", () => {
  const program = PROGRAM.replace('], null, "place")', '], [{name: "Dessert stop", tag: "Optional", note: "Pastries"}], "place")');
  assert.equal(extractExportItems(program, spec.schema).length, 2);
  const items = extractEmailItems(program, spec.schema);
  assert.equal(items.length, 3);
  assert.equal(items[2].name, "Dessert stop");
  assert.equal(items[2].optional, true);
  assert.equal(items[2].imageUrl, undefined);
});

test("entity, table, chart and calendar data survive rich export, editing and outgoing MIME", () => {
  const program = `root = Col([profile, table, chart, plan])
profile = EntityDeepDiveCard("Profile", "Filmmaker", null, "https://example.com/profile.jpg", "A profile summary")
table = Table(["Release", "Year"], [["First Movie", 2024]])
chart = Chart("bar", [{year: "2024", releases: 1}], "year", ["releases"])
plan = CalendarPlan([{title: "Screening", date: "2026-12-25", start: "14:00", end: "15:00"}], "Asia/Kolkata")`;
  const items = extractEmailItems(program, spec.schema);
  const email = buildResultsEmail(items, { title: "Report", subject: "Updated subject", intro: "First line\nSecond <line>" });
  assert.equal(email.subject, "Updated subject");
  assert.match(email.html, /First line<br>Second &lt;line&gt;/);
  assert.match(email.html, /<img src="https:\/\/example\.com\/profile\.jpg"/);
  for (const value of ["First Movie", "releases: 1", "Screening", "Asia/Kolkata"]) {
    assert.ok(email.html.includes(value) && email.text.includes(value), value);
  }
  const mime = buildMessage({ from: "sender@example.com", to: ["reader@example.com"], subject: email.subject, body: email.text, html: email.html });
  assert.match(mime, /multipart\/alternative/);
  assert.match(mime, /Content-Type: text\/plain/);
  const html = mime.match(/Content-Type: text\/html[^\r]*\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]+?)\r\n--/)?.[1];
  assert.ok(html);
  assert.equal(Buffer.from(html, "base64").toString("utf8").replace(/\r\n/g, "\n"), email.html);
});

test("five structured cards survive edits and MIME when one source image fails", async () => {
  const names = ["Cafe Yugen", "The CHILI Restaurant", "Gupi Gayen Bagha Bayen", "Meraki - The Mezze", "Barbe-Q"];
  const entries = names.map((name, i) => `{rank: ${i + 1}, name: "${name}", imageUrl: "https://images.example.com/${i}.jpg", overallScore: 4.5, qualityScore: 4, cleanlinessScore: 4, valueScore: 4, verdict: "Restaurant summary", peopleLove: ["Local snacks"], reviews: [{author: "A", rating: "4", snippet: "Good food", sourceName: "Menu", sourceUrl: "https://example.com/menu/${i}"}]}`);
  const program = `root = DecisionCard("Dhupguri dining", "Dhupguri", "Restaurants", [${entries.join(", ")}], null, "place")`;
  const resolved = await resolveEmailPhotos(extractEmailItems(program, spec.schema, { target: "places" }), async (url) => !url.endsWith("/2.jpg"));
  const draft = createRichDraft({ id: "draft", chatId: "chat-a", account: "sender@example.com", sourceTurnIds: ["turn-a"], title: "Five restaurants", items: resolved });
  const recipientEdit = editRichDraft(draft, { recipient: "guest@example.com" });
  assert.equal(recipientEdit.content.html, draft.content.html);
  const edited = editRichDraft(recipientEdit, { intro: "A shorter introduction.", subject: "Dinner picks" });
  const approved = richDraftPreview(edited);
  assert.equal(edited.revision, 2);
  assert.equal(edited.id, draft.id);
  assert.deepEqual(edited.sourceTurnIds, ["turn-a"]);
  assert.equal(approved.to[0], "guest@example.com");
  assert.equal(approved.subject, "Dinner picks");
  assert.match(approved.html, /A shorter introduction/);
  const mime = buildMessage(approved);
  assert.match(mime, /To: guest@example.com/);
  assert.equal((approved.html.match(/<img src="https:/g) ?? []).length, 4);
  assert.doesNotMatch(approved.html, /images\.example\.com\/2\.jpg/);
  const encoded = mime.match(/Content-Type: text\/html[^\r]*\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]+?)\r\n--/)?.[1];
  assert.ok(encoded);
  const outgoingHtml = Buffer.from(encoded, "base64").toString();
  for (const name of names) {
    const displayName = name === "The CHILI Restaurant" ? "The Chili Restaurant" : name;
    assert.ok(approved.html.includes(displayName) && approved.body.includes(name) && outgoingHtml.includes(displayName));
  }
  assert.match(approved.html, /Local snacks/);
  assert.match(approved.html, /href="https:\/\/example\.com\/menu\/4"/);
  assert.equal(editRichDraft(edited, { count: 3 }).items.length, 5);
  assert.equal(editRichDraft(edited, { count: 3 }).content.html.includes(names[3]), false);
  assert.equal(richDraftInScope(edited, "chat-a", "sender@example.com"), true);
  assert.equal(richDraftInScope(edited, "chat-b", "sender@example.com"), false);
  assert.equal(richDraftInScope(edited, "chat-a", "other@example.com"), false);
  for (const unsafe of ["https://127.0.0.1/photo.jpg", "https://host.internal/photo.jpg", "https://example.com/image.svg", "https://u:p@example.com/a.jpg"]) {
    assert.equal(safeEmailImage(unsafe), undefined);
  }
});

test("movie, GitHub and scoped CSV charts map to the same rich email renderer", () => {
  const { columns, rows, rowCount, truncated } = parseCsvText("Region,Sales\nEast,25\nWest,10\nEast,5");
  const doc: StoredDoc = { id: "f_abcdefghij", chatId: "chat-a", name: "sales.csv", kind: "csv", addedAt: 1, csv: { columns, rows, rowCount, truncated, info: inferColumns(rows, columns) } };
  const chart = 'root = DataChart("f_abcdefghij", "bar", "Region", "Sales", "sum")';
  const docItems = extractEmailItems(chart, spec.schema, { target: "data", getDocument: (id) => id === doc.id && doc.chatId === "chat-a" ? doc : undefined });
  assert.deepEqual(extractEmailItems(chart, spec.schema, { getDocument: () => undefined }), []);
  const movie = PROGRAM.replace('], null, "place")', '], null, "movie")');
  assert.deepEqual(extractEmailItems(movie, spec.schema, { target: "places" }), []);
  const movieItems = extractEmailItems(movie, spec.schema, { target: "movies" });
  assert.equal(movieItems.length, 2);
  assert.equal(movieItems[0].mapsUrl, undefined);
  const pr = githubReportItem({ title: "Improve the report", owner: "example", repo: "app", number: 45, state: "OPEN", author: "reviewer", reviewDecision: "APPROVED", mergedAt: null });
  const draft = buildResultsEmail([...docItems, ...movieItems, pr], { title: "Selected results" });
  assert.match(draft.html, /<th scope="col"[^>]*>Region<\/th>/);
  assert.match(draft.text, /East \| 30/);
  assert.match(draft.html, /Lama &lt;script&gt;/);
  assert.match(draft.html, /https:\/\/github\.com\/example\/app\/pull\/45/);
});

test("a generic card falls back to escaped text with the original source link", () => {
  const items = extractEmailItems('root = Card([Text("Research"), Text("Grounded notes <only>"), Link("Source", "https://example.com/article")])', spec.schema);
  assert.equal(items.length, 1);
  const draft = buildResultsEmail(items, { title: "Report" });
  assert.match(draft.html, /Grounded notes &lt;only&gt;/);
  assert.match(draft.html, /href="https:\/\/example\.com\/article"/);
  assert.match(draft.text, /Source: https:\/\/example\.com\/article/);
});

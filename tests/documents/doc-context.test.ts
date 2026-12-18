import { test } from "node:test";
import assert from "node:assert/strict";
import { formatNumber, inferColumns, stats, type Row } from "../../src/lib/documents/analysis.ts";
import { csvContext, pdfContext, PDF_EXCERPT_CAP, requestedPages } from "../../src/lib/documents/doc-context.ts";
import {
  addDoc,
  configureDocStore,
  getDoc,
  listDocs,
  MAX_DOCS_PER_CHAT,
  removeChat,
  type StoredDoc,
} from "../../src/lib/documents/doc-store.ts";

const columns = ["month", "region", "revenue"];
const rows: Row[] = [
  { month: "2026-01", region: "East", revenue: "$1,200.50" },
  { month: "2026-02", region: "West", revenue: "800" },
  { month: "2026-03", region: "East", revenue: "2,000" },
  { month: "2026-04", region: "West", revenue: "(100)" },
  { month: "2026-05", region: "East", revenue: "450" },
  { month: "2026-06", region: "North", revenue: "999999" },
];

function csvDoc(): StoredDoc {
  return {
    id: "f_abc123xyz0",
    chatId: "chat-1",
    name: "sales.csv",
    kind: "csv",
    addedAt: 1,
    csv: { columns, rows, info: inferColumns(rows, columns), rowCount: rows.length, truncated: false },
  };
}

test("csvContext includes fileId, schema, computed stats, sample, and instructions", () => {
  const doc = csvDoc();
  const ctx = csvContext(doc);
  const s = stats(rows, doc.csv!.info).numeric.find((n) => n.column === "revenue")!;
  assert.match(ctx, /fileId: f_abc123xyz0/);
  assert.match(ctx, /"revenue" \(number\)/);
  assert.match(ctx, /"month" \(date/);
  assert.ok(ctx.includes(`sum ${formatNumber(s.sum)}`), "sum");
  assert.ok(ctx.includes(`sum 1,004,349.5`));
  assert.ok(ctx.includes(`mean ${formatNumber(s.mean)}`), "mean");
  assert.ok(ctx.includes(`max 999,999 (row 6)`));
  assert.ok(ctx.includes(`min -100 (row 4)`));
  assert.ok(ctx.includes(`"East" 3`));
  assert.match(ctx, /row 5: month=2026-05/);
  assert.doesNotMatch(ctx, /row 6: /);
  assert.ok(ctx.includes("Numbers in your prose must come from these stats"));
  assert.ok(ctx.includes("DataChart/DataTable/DataKpi"));
});

function pdfDoc(pages: { page: number; text: string }[], scannedLikely = false): StoredDoc {
  return {
    id: "f_pdf0000001",
    chatId: "chat-1",
    name: "report.pdf",
    kind: "pdf",
    addedAt: 2,
    pdf: { pages, pageCount: pages.length, scannedLikely, truncated: false },
  };
}

const filler = (word: string, n: number) => Array.from({ length: n }, () => word).join(" ");

test("pdfContext puts requested pages first, tags pages, and respects the cap", () => {
  const pages = Array.from({ length: 30 }, (_, i) => ({ page: i + 1, text: `${filler("lorem", 300)} section ${i + 1}` }));
  pages[19].text = `Termination clause: either party may cancel with 30 days notice. ${filler("lorem", 200)}`;
  const ctx = pdfContext(pdfDoc(pages), "What does page 7 say, and what is the termination notice period?");
  assert.ok(ctx.includes("[page 7]"), "explicit page included");
  assert.ok(ctx.includes("[page 20]"), "keyword page included");
  assert.ok(ctx.includes("[p. N]"));
  const bodies = ctx.split(/\[page \d+\][^\n]*\n/).slice(1).join("");
  assert.ok(bodies.length <= PDF_EXCERPT_CAP + 1000, `excerpt size ${bodies.length}`);
  assert.ok(ctx.length < PDF_EXCERPT_CAP + 2000);
});

test("requestedPages parses ranges, lists, and abbreviations within bounds", () => {
  assert.deepEqual(requestedPages("see pages 2-4 and p. 9, also page 99", 10), [2, 3, 4, 9]);
  assert.deepEqual(requestedPages("pages 3 and 5", 10), [3, 5]);
});

test("pdfContext explains scanned PDFs without excerpts", () => {
  const ctx = pdfContext(pdfDoc([{ page: 1, text: "" }], true), "summarize");
  assert.match(ctx, /can't be extracted/);
  assert.doesNotMatch(ctx, /\[page 1\]/);
});

test("doc-store scopes docs per chat and evicts the oldest past the cap", () => {
  configureDocStore({ now: () => 5000 });
  const ids: string[] = [];
  for (let i = 0; i < MAX_DOCS_PER_CHAT + 2; i++) {
    const d = addDoc({ chatId: "chat-store", name: `f${i}.csv`, kind: "csv", addedAt: 1000 + i });
    assert.match(d.id, /^f_[0-9a-z]{10}$/);
    ids.push(d.id);
  }
  const listed = listDocs("chat-store");
  assert.equal(listed.length, MAX_DOCS_PER_CHAT);
  assert.equal(listed[0].name, "f2.csv");
  assert.equal(getDoc(ids[0]), undefined);
  assert.equal(getDoc(ids[11])?.name, "f11.csv");
  removeChat("chat-store");
  assert.equal(listDocs("chat-store").length, 0);
});

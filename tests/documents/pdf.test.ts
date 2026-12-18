// PDF parsing via unpdf + pure upload validation.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PDF_MAX_BYTES,
  PDF_UPLOAD_MESSAGES,
  PdfParseError,
  normalizePageText,
  parsePdf,
  validatePdfUpload,
} from "../../src/lib/documents/pdf.ts";

/** Build a minimal valid PDF (correct xref offsets) with one text stream per page. */
function buildPdf(pageTexts: string[][]): Uint8Array {
  const objects: string[] = [];
  const pageIds: number[] = [];
  // 1: catalog, 2: pages, 3: font, then (page, content) pairs
  const fontId = 3;
  let next = 4;
  const pageObjs: string[] = [];
  for (const lines of pageTexts) {
    const pageId = next++;
    const contentId = next++;
    pageIds.push(pageId);
    const ops = lines
      .map((l, i) => `BT /F1 12 Tf 72 ${720 - i * 20} Td (${l}) Tj ET`)
      .join("\n");
    pageObjs[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ` +
      `/Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`;
    pageObjs[contentId] = `<< /Length ${ops.length} >>\nstream\n${ops}\nendstream`;
  }
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  for (let id = 4; id < next; id++) objects[id] = pageObjs[id];

  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let id = 1; id < next; id++) {
    offsets[id] = out.length;
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xrefAt = out.length;
  out += `xref\n0 ${next}\n0000000000 65535 f \n`;
  for (let id = 1; id < next; id++) out += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${next} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

test("parsePdf returns per-page text with 1-based page numbers", async () => {
  const pdf = buildPdf([
    ["Quarterly report", "Revenue grew 12 percent"],
    ["Appendix B", "Headcount   was   42"],
  ]);
  const parsed = await parsePdf(pdf);
  assert.equal(parsed.pageCount, 2);
  assert.deepEqual(parsed.pages.map((p) => p.page), [1, 2]);
  assert.match(parsed.pages[0].text, /Quarterly report/);
  assert.match(parsed.pages[0].text, /Revenue grew 12 percent/);
  assert.doesNotMatch(parsed.pages[0].text, /Appendix/);
  assert.match(parsed.pages[1].text, /Headcount was 42/);
  assert.equal(parsed.truncated, false);
  assert.equal(parsed.scannedLikely, false);
  assert.equal(parsed.textChars, parsed.pages.reduce((n, p) => n + p.text.length, 0));
});

test("parsePdf flags pages with no extractable text as scannedLikely", async () => {
  const parsed = await parsePdf(buildPdf([[], []]));
  assert.equal(parsed.pageCount, 2);
  assert.equal(parsed.textChars, 0);
  assert.equal(parsed.scannedLikely, true);
});

test("parsePdf wraps library failures in PdfParseError", async () => {
  const garbage = new TextEncoder().encode("%PDF-1.4\nthis is not really a pdf");
  await assert.rejects(parsePdf(garbage), (e: unknown) => e instanceof PdfParseError);
});

test("normalizePageText collapses spaces but keeps line breaks", () => {
  assert.equal(normalizePageText("  a \t b \r\n\n\n\n c  "), "a b\n\nc");
});

test("validatePdfUpload accepts .pdf with %PDF- magic bytes", () => {
  const head = new TextEncoder().encode("%PDF-1.7");
  assert.deepEqual(validatePdfUpload({ name: "Report.PDF", size: 100 }, head), { ok: true });
});

test("validatePdfUpload rejects non-PDF bytes, wrong extension, and oversize", () => {
  const pdfHead = new TextEncoder().encode("%PDF-1.7");
  const pngHead = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
  assert.deepEqual(validatePdfUpload({ name: "x.pdf", size: 10 }, pngHead), {
    ok: false,
    status: 400,
    message: PDF_UPLOAD_MESSAGES.notPdf,
  });
  assert.deepEqual(validatePdfUpload({ name: "x.txt", size: 10 }, pdfHead), {
    ok: false,
    status: 400,
    message: PDF_UPLOAD_MESSAGES.notPdf,
  });
  assert.deepEqual(validatePdfUpload({ name: "x.pdf", size: PDF_MAX_BYTES + 1 }, pdfHead), {
    ok: false,
    status: 413,
    message: PDF_UPLOAD_MESSAGES.tooLarge,
  });
  assert.equal(validatePdfUpload({ name: "x.pdf", size: 0 }, new Uint8Array()).ok, false);
});

// CSV parsing (papaparse), decoding, and upload validation.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CSV_MAX_BYTES,
  decodeCsvBytes,
  normalizeHeaders,
  parseCsvText,
  validateCsvFile,
} from "../../src/lib/documents/csv.ts";

test("quoted commas and newlines stay inside one field", () => {
  const r = parseCsvText('name,note\n"Smith, J","line1\nline2"\nLee,ok\n');
  assert.deepEqual(r.columns, ["name", "note"]);
  assert.equal(r.rowCount, 2);
  assert.deepEqual(r.rows[0], { name: "Smith, J", note: "line1\nline2" });
  assert.equal(r.delimiter, ",");
  assert.deepEqual(r.errors, []);
});

test("semicolon and tab delimiters are detected", () => {
  const semi = parseCsvText("a;b\n1;2\n3;4\n");
  assert.equal(semi.delimiter, ";");
  assert.deepEqual(semi.rows[1], { a: "3", b: "4" });
  const tab = parseCsvText("a\tb\n1\t2\n");
  assert.equal(tab.delimiter, "\t");
  assert.deepEqual(tab.rows[0], { a: "1", b: "2" });
});

test("BOM is stripped and headers are trimmed", () => {
  const r = parseCsvText("\uFEFF id , amount \n1,10\n");
  assert.deepEqual(r.columns, ["id", "amount"]);
  assert.deepEqual(r.rows[0], { id: "1", amount: "10" });
});

test("missing and empty values become null; values stay strings", () => {
  const r = parseCsvText("a,b,c\n1,,  \n2\n\n\n");
  assert.equal(r.rowCount, 2);
  assert.deepEqual(r.rows[0], { a: "1", b: null, c: null });
  assert.deepEqual(r.rows[1], { a: "2", b: null, c: null });
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0].row, 2);
});

test("blank and duplicate headers get unique names", () => {
  assert.deepEqual(normalizeHeaders(["name", "name", "", "name", "name_2"]), [
    "name",
    "name_2",
    "column_3",
    "name_3",
    "name_2_2",
  ]);
  const r = parseCsvText("name,name,\nA,B,C\n");
  assert.deepEqual(r.rows[0], { name: "A", name_2: "B", column_3: "C" });
});

test("UTF-8 decodes strictly; invalid UTF-8 falls back to windows-1252", () => {
  const utf8 = new TextEncoder().encode("\uFEFFcafé,€\n");
  assert.equal(decodeCsvBytes(utf8.buffer as ArrayBuffer), "café,€\n");
  // 0xE9 = é, 0x80 = € in windows-1252; both are invalid as standalone UTF-8.
  const cp1252 = new Uint8Array([0x63, 0x61, 0x66, 0xe9, 0x2c, 0x80]);
  assert.equal(decodeCsvBytes(cp1252.buffer), "café,€");
});

test("row and column caps set truncated", () => {
  const lines = ["a,b,c", ...Array.from({ length: 10 }, (_, i) => `${i},${i},${i}`)];
  const r = parseCsvText(lines.join("\n"), { maxRows: 4, maxColumns: 2 });
  assert.equal(r.rowCount, 4);
  assert.deepEqual(r.columns, ["a", "b"]);
  assert.deepEqual(r.rows[3], { a: "3", b: "3" });
  assert.equal(r.truncated, true);
  const under = parseCsvText(lines.join("\n"));
  assert.equal(under.truncated, false);
  assert.equal(under.rowCount, 10);
});

test("validateCsvFile checks extension, type, and 10 MB size", () => {
  assert.deepEqual(validateCsvFile({ name: "d.csv", size: 10, type: "text/csv" }), { ok: true });
  assert.deepEqual(validateCsvFile({ name: "d.TSV", size: 10, type: "" }), { ok: true });
  assert.equal(validateCsvFile({ name: "d.csv", size: CSV_MAX_BYTES + 1, type: "text/csv" }).ok, false);
  assert.equal(validateCsvFile({ name: "d.xlsx", size: 10, type: "text/csv" }).ok, false);
  assert.equal(validateCsvFile({ name: "d.csv", size: 10, type: "image/png" }).ok, false);
  assert.equal(validateCsvFile({ name: "d.csv", size: 0, type: "text/csv" }).ok, false);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseCsvText } from "../../src/lib/documents/csv.ts";
import { inferColumns } from "../../src/lib/documents/analysis.ts";
import { salesReport } from "../../src/lib/documents/sales-report.ts";
import { reportCsv } from "../../src/lib/documents/report-csv.ts";
import { extractEmailItems } from "../../src/lib/gmail/export-email.ts";

const { schema } = JSON.parse(readFileSync("src/generated/spec.json", "utf8"));
const csv = parseCsvText(
  "ORDERDATE,QTR_ID,PRODUCTLINE,SALES\n1/1/2004 0:00,1,A,10\n1/2/2004 0:00,1,B,30\n4/1/2004 0:00,2,C,500",
);
const doc = {
  id: "f_abcdefghij",
  chatId: "qa",
  addedAt: 1,
  name: "example.csv",
  kind: "csv" as const,
  csv: { ...csv, info: inferColumns(csv.rows, csv.columns) },
};
const report = salesReport(
  doc,
  "hey show me the sales made on the first quater",
)!;
const extract = (program: string) =>
  extractEmailItems(program, schema, { getDocument: () => doc });
test("quarter totals, monthly chart, table and CSV share one scope", () => {
  const items = extract(report.program);
  assert.equal(items.length, 4);
  assert.deepEqual(
    items[0].table?.rows.map((row) => row[1]),
    ["40", "20", "2"],
  );
  assert.equal(items[2].table?.rows.length, 1);
  assert.equal(items[3].table?.rows.length, 2);
  assert.deepEqual(
    parseCsvText(reportCsv(doc, report.filter).data).rows,
    csv.rows.slice(0, 2),
  );
  assert.equal(salesReport(doc, "Q1 sales for France"), undefined);
});
test("incomplete KPI does not crash draft extraction or hide other panels", () => {
  const items = extract(report.program.replace('"column":"SALES",', ""));
  assert.equal(items.length, 4);
  assert.equal(items[0].table?.rows.length, 2);
});

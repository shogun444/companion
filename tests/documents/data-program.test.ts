import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createParser } from "@openuidev/lang-core";
import { AnalysisError, inferColumns } from "../../src/lib/documents/analysis.ts";
import { parseCsvText } from "../../src/lib/documents/csv.ts";
import { computeChart, computeKpis, computeTable, formatRowRefs } from "../../src/lib/documents/chart-spec.ts";
import { pickDoc } from "../../src/lib/documents/chat-context.ts";
import type { StoredDoc } from "../../src/lib/documents/doc-store.ts";

const spec = JSON.parse(fs.readFileSync(new URL("../../src/generated/spec.json", import.meta.url), "utf8"));
const parser = createParser(spec.schema, "root");

type Node = { type: string; typeName: string; props: Record<string, unknown> };

function parseRoot(program: string): Node {
  const result = parser.parse(program);
  assert.deepEqual(result.meta.errors, []);
  assert.equal(result.meta.incomplete, false);
  return result.root as unknown as Node;
}

const CSV = `date,region,product,revenue,units
2026-01-05,East,A,100,1
2026-01-20,West,B,50,2
2026-02-03,East,A,"1,200",3
2026-02-14,North,C,300,4
2026-03-01,South,D,n/a,5
2026-03-09,East,E,400,6
2026-03-15,West,F,20,7
2026-03-20,Central,G,10,8
2026-03-25,Islands,H,5,9
2026-03-28,Coast,I,1,10
2026-03-29,Hills,J,2,11
`;

function fixture(name = "sales.csv", id = "f_abcdefghij"): StoredDoc {
  const parsed = parseCsvText(CSV);
  return {
    id,
    chatId: "chat-1",
    name,
    kind: "csv",
    addedAt: 1,
    csv: {
      columns: parsed.columns,
      rows: parsed.rows,
      info: inferColumns(parsed.rows, parsed.columns),
      rowCount: parsed.rowCount,
      truncated: parsed.truncated,
    },
  };
}

test("DataChart, DataTable, DataKpi programs parse against the generated spec", () => {
  const chart = parseRoot(
    'root = DataChart("f_abcdefghij", "line", "date", "revenue", "sum", "month", [{column: "region", op: "neq", value: "West"}])',
  );
  assert.equal(chart.typeName, "DataChart");
  assert.equal(chart.props.fileId, "f_abcdefghij");
  assert.equal(chart.props.bucket, "month");

  const table = parseRoot('root = DataTable("f_abcdefghij", ["region", "revenue"], null, {column: "revenue", dir: "desc"}, 5)');
  assert.equal(table.typeName, "DataTable");
  assert.deepEqual(table.props.sort, { column: "revenue", dir: "desc" });

  const kpi = parseRoot('root = DataKpi("f_abcdefghij", [{column: "revenue", agg: "sum", label: "Revenue"}])');
  assert.equal(kpi.typeName, "DataKpi");
});

test("computeChart buckets date x by month and sums the measure", () => {
  const c = computeChart(fixture(), { chart: "line", x: "date", y: "revenue" });
  assert.equal(c.kind, "points");
  if (c.kind !== "points") return;
  assert.equal(c.bucket, "month");
  assert.deepEqual(
    c.points.map((p) => [p.label, p.value]),
    [["2026-01", 150], ["2026-02", 1500], ["2026-03", 438]],
  );
  assert.equal(c.usedRows, 10);
  assert.equal(c.skipped, 1);
  assert.equal(c.totalRows, 11);
  assert.deepEqual(c.points[1].rows, [3, 4]);
});

test("filters keep source row numbers", () => {
  const c = computeChart(fixture(), { chart: "bar", x: "region", y: "revenue", filter: [{ column: "region", op: "eq", value: "east" }] });
  assert.equal(c.kind, "points");
  if (c.kind !== "points") return;
  assert.deepEqual(c.points, [{ label: "East", value: 1700, rows: [1, 3, 6] }]);
  assert.equal(formatRowRefs(c.points[0].rows), "rows 1, 3, 6");
});

test("pie with more than 8 slices becomes top 7 plus Other", () => {
  const c = computeChart(fixture(), { chart: "pie", x: "product", y: "units" });
  assert.equal(c.kind, "points");
  if (c.kind !== "points") return;
  assert.equal(c.points.length, 8);
  assert.equal(c.points[7].label, "Other");
  const top = [11, 10, 9, 8, 7, 6, 5];
  assert.deepEqual(c.points.slice(0, 7).map((p) => p.value), top);
  assert.equal(c.points[7].value, 66 - top.reduce((a, b) => a + b, 0));
});

test("sort and limit apply to bar charts", () => {
  const c = computeChart(fixture(), { chart: "bar", x: "region", agg: "count", sort: "value_asc", limit: 2 });
  assert.equal(c.kind, "points");
  if (c.kind !== "points") return;
  assert.deepEqual(c.points.map((p) => [p.label, p.value]), [["Central", 1], ["Coast", 1]]);
});

test("scatter returns numeric pairs with row numbers", () => {
  const c = computeChart(fixture(), { chart: "scatter", x: "units", y: "revenue" });
  assert.equal(c.kind, "scatter");
  if (c.kind !== "scatter") return;
  assert.equal(c.points.length, 10);
  assert.equal(c.skipped, 1);
  assert.deepEqual(c.points[2], { x: 3, y: 1200, row: 3 });
  assert.ok(!c.points.some((p) => p.row === 5));
});

test("unknown columns raise AnalysisError listing available columns", () => {
  assert.throws(
    () => computeChart(fixture(), { chart: "bar", x: "regoin", y: "revenue" }),
    (e: unknown) => e instanceof AnalysisError && e.code === "unknown_column" && e.available.includes("region"),
  );
  assert.throws(() => computeTable(fixture(), { columns: ["nope"] }), AnalysisError);
  assert.throws(() => computeChart(fixture(), { chart: "scatter", x: "units" }), AnalysisError);
});

test("computeTable sorts with row references and lists outliers", () => {
  const t = computeTable(fixture(), { columns: ["region", "revenue"], sort: { column: "revenue", dir: "desc" }, limit: 2 });
  assert.deepEqual(t.rows.map((r) => r.row), [3, 6]);
  assert.equal(t.matched, 11);

  const o = computeTable(fixture(), { mode: "outliers", column: "revenue" });
  assert.deepEqual(o.rows.map((r) => r.row), [3]);
  assert.equal(o.columns[0], "revenue");
});

test("computeKpis returns deterministic values", () => {
  const k = computeKpis(fixture(), [
    { column: "revenue", agg: "sum", label: "Revenue" },
    { column: "units", agg: "avg" },
  ]);
  assert.deepEqual(k.values.map((v) => [v.label, v.value, v.usedRows]), [["Revenue", 2088, 10], ["Average units", 6, 11]]);
});

test("pickDoc prefers a mentioned file, else the most recent", () => {
  const a = fixture("sales.csv", "f_aaaaaaaaaa");
  const b = { ...fixture("costs.csv", "f_bbbbbbbbbb"), addedAt: 2 };
  assert.equal(pickDoc([a, b], "chart revenue in sales by month")?.id, a.id);
  assert.equal(pickDoc([a, b], "what is the total?")?.id, b.id);
  assert.equal(pickDoc([], "x"), undefined);
});

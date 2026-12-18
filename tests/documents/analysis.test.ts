import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AnalysisError,
  fastestGrowing,
  formatNumber,
  growth,
  inferColumns,
  outliers,
  query,
  scatterPoints,
  stats,
  toDate,
  toNumber,
  topN,
  type Row,
} from "../../src/lib/documents/analysis.ts";

const iso = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

test("toNumber handles currency, separators, percent, and accounting negatives", () => {
  assert.equal(toNumber("1,234.5"), 1234.5);
  assert.equal(toNumber("$1,234"), 1234);
  assert.equal(toNumber("€12"), 12);
  assert.equal(toNumber("12%"), 12);
  assert.equal(toNumber("(123)"), -123);
  assert.equal(toNumber("($1,000.25)"), -1000.25);
  assert.equal(toNumber(" 1 234 "), 1234);
  assert.equal(toNumber("-$12"), -12);
  assert.equal(toNumber("1,234,567"), 1234567);
  assert.equal(toNumber("12,5"), 12.5); // comma not followed by 3 digits → decimal
  assert.equal(toNumber("1.234,5"), 1234.5);
  assert.equal(toNumber("abc"), null);
  assert.equal(toNumber("2026-01-05"), null);
  assert.equal(toNumber(""), null);
  assert.equal(toNumber(null), null);
});

test("toDate parses supported formats in UTC and rejects invalid dates", () => {
  assert.equal(iso(toDate("2026-01-15")), "2026-01-15");
  assert.equal(iso(toDate("2026-01-15T10:00:00Z")), "2026-01-15");
  assert.equal(iso(toDate("2026-03")), "2026-03-01");
  assert.equal(iso(toDate("03/04/2026")), "2026-03-04");
  assert.equal(iso(toDate("03/04/2026", "dmy")), "2026-04-03");
  assert.equal(iso(toDate("Jan 2026")), "2026-01-01");
  assert.equal(iso(toDate("September 2025")), "2025-09-01");
  assert.equal(toDate("02/30/2026"), null);
  assert.equal(toDate("2026-13-01"), null);
  assert.equal(toDate("hello"), null);
});

test("inferColumns detects types, dd/mm order, and caps samples", () => {
  const rows: Row[] = [
    { date: "13/01/2026", amount: "$1,000", region: "East", note: "a" },
    { date: "02/01/2026", amount: "(50)", region: "West", note: "b" },
    { date: "25/02/2026", amount: "12%", region: "East", note: null },
  ];
  for (let i = 0; i < 30; i++) rows.push({ date: "01/03/2026", amount: String(i), region: "North", note: `n${i}` });
  const info = inferColumns(rows, ["date", "amount", "region", "note"]);
  const by = Object.fromEntries(info.map((c) => [c.name, c]));
  assert.equal(by.date.type, "date");
  assert.equal(by.date.dateOrder, "dmy");
  assert.equal(by.amount.type, "number");
  assert.equal(by.region.type, "category");
  assert.equal(by.region.distinct, 3);
  assert.equal(by.note.type, "text"); // 32 distinct > max(20, 5% of 33)
  assert.equal(by.note.nonNull, 32);
  assert.ok(by.note.sampleValues.length <= 5);
});

test("number type requires 90% of non-null values to parse", () => {
  const rows: Row[] = Array.from({ length: 10 }, (_, i) => ({ v: String(i) }));
  assert.equal(inferColumns(rows, ["v"])[0].type, "number");
  rows[0].v = "x";
  rows[1].v = "y";
  assert.notEqual(inferColumns(rows, ["v"])[0].type, "number");
});

const sales: Row[] = [
  { date: "2026-01-05", region: "East", amount: "0.1" },
  { date: "2026-01-20", region: "West", amount: "0.2" },
  { date: "2026-02-03", region: "East", amount: "10" },
  { date: "2026-02-14", region: "West", amount: "" },
  { date: "2026-03-01", region: "East", amount: "30" },
  { date: "2026-03-09", region: "West", amount: "4" },
  { date: "2026-03-30", region: "West", amount: "6" },
];
const salesInfo = inferColumns(sales, ["date", "region", "amount"]);

test("group by month sums exactly with 1-based row refs and skipped count", () => {
  const res = query(sales, { groupBy: "date", bucket: "month", measure: "amount", agg: "sum" }, salesInfo);
  assert.deepEqual(res.points, [
    { label: "2026-01", value: 0.3, rows: [1, 2] },
    { label: "2026-02", value: 10, rows: [3] },
    { label: "2026-03", value: 40, rows: [5, 6, 7] },
  ]);
  assert.equal(res.totalRows, 7);
  assert.equal(res.usedRows, 6);
  assert.equal(res.skipped, 1);
});

test("avg, median, count, and deterministic tie ordering", () => {
  const avg = query(sales, { groupBy: "region", measure: "amount", agg: "avg" }, salesInfo);
  assert.deepEqual(
    avg.points.map((p) => [p.label, p.value]),
    [["East", 13.3666666666667], ["West", 3.4]],
  );
  const med = query(sales, { groupBy: "region", measure: "amount", agg: "median" }, salesInfo);
  assert.deepEqual(med.points.map((p) => p.value), [10, 4]);
  const count = query(sales, { groupBy: "region", agg: "count", sort: "value_asc" }, salesInfo);
  assert.deepEqual(count.points.map((p) => [p.label, p.value]), [["East", 3], ["West", 4]]);
  const tie: Row[] = [{ k: "b" }, { k: "a" }];
  const tieRes = query(tie, { groupBy: "k", agg: "count" }, inferColumns(tie, ["k"]));
  assert.deepEqual(tieRes.points.map((p) => p.label), ["a", "b"]);
});

test("filters compare numbers, dates, and text", () => {
  const gt = query(sales, { filter: [{ column: "amount", op: "gt", value: "5" }], measure: "amount", agg: "sum" }, salesInfo);
  assert.deepEqual(gt.points, [{ label: "All", value: 46, rows: [3, 5, 7] }]);
  const east = query(
    sales,
    { filter: [{ column: "region", op: "eq", value: "east" }, { column: "date", op: "gte", value: "2026-02-01" }], agg: "count" },
    salesInfo,
  );
  assert.deepEqual(east.points[0].rows, [3, 5]);
  const contains = query(sales, { filter: [{ column: "region", op: "contains", value: "es" }], agg: "count" }, salesInfo);
  assert.equal(contains.points[0].value, 4);
  const neq = query(sales, { filter: [{ column: "region", op: "neq", value: "West" }], agg: "count" }, salesInfo);
  assert.equal(neq.points[0].value, 3);
});

test("unknown columns throw AnalysisError listing available columns", () => {
  assert.throws(
    () => query(sales, { groupBy: "country", agg: "count" }, salesInfo),
    (err: unknown) =>
      err instanceof AnalysisError &&
      err.code === "unknown_column" &&
      /date, region, amount/.test(err.message) &&
      err.available.length === 3,
  );
  assert.throws(() => query(sales, { agg: "sum" }, salesInfo), AnalysisError);
});

test("row refs cap at 50", () => {
  const rows: Row[] = Array.from({ length: 80 }, () => ({ k: "x" }));
  const res = query(rows, { groupBy: "k", agg: "count" }, inferColumns(rows, ["k"]));
  assert.equal(res.points[0].value, 80);
  assert.equal(res.points[0].rows.length, 50);
  assert.equal(res.points[0].rows[0], 1);
});

test("stats report sums, min/max rows, and top categories", () => {
  const s = stats(sales, salesInfo);
  const amount = s.numeric.find((n) => n.column === "amount")!;
  assert.equal(amount.count, 6);
  assert.equal(amount.sum, 50.3);
  assert.deepEqual(amount.min, { value: 0.1, row: 1 });
  assert.deepEqual(amount.max, { value: 30, row: 5 });
  assert.equal(amount.median, 5);
  assert.deepEqual(s.categories.find((c) => c.column === "region")!.top, [
    { value: "West", count: 4 },
    { value: "East", count: 3 },
  ]);
  assert.equal(formatNumber(1234567.891), "1,234,567.89");
  assert.equal(formatNumber(-0.5), "-0.5");
});

test("growth and fastestGrowing rank by first→last change", () => {
  const g = growth([
    { label: "2026-01", value: 100, rows: [] },
    { label: "2026-02", value: 150, rows: [] },
    { label: "2026-03", value: 120, rows: [] },
  ]);
  assert.equal(g.change, 20);
  assert.equal(g.percent, 20);
  assert.equal(g.steps[1].percent, 50);
  assert.equal(g.steps[0].change, null);

  const rank = fastestGrowing(sales, { groupBy: "region", time: "date", measure: "amount", bucket: "month" }, salesInfo);
  assert.deepEqual(
    rank.map((r) => [r.group, r.firstPeriod, r.firstValue, r.lastPeriod, r.lastValue]),
    [
      ["East", "2026-01", 0.1, "2026-03", 30],
      ["West", "2026-01", 0.2, "2026-03", 10],
    ],
  );
  assert.equal(rank[0].percent, 29900);
  assert.equal(rank[1].percent, 4900);
});

test("outliers use 1.5×IQR fences", () => {
  const rows: Row[] = ["10", "12", "11", "13", "12", "100", "-50"].map((v) => ({ v }));
  const o = outliers(rows, "v");
  assert.equal(o.q1, 10.5);
  assert.equal(o.q3, 12.5);
  assert.deepEqual(o.rows, [
    { row: 6, value: 100 },
    { row: 7, value: -50 },
  ]);
});

test("topN folds the rest into Other", () => {
  const pts = [
    { label: "a", value: 5, rows: [1] },
    { label: "b", value: 3, rows: [4] },
    { label: "c", value: 2, rows: [2] },
    { label: "d", value: 1, rows: [3] },
  ];
  assert.deepEqual(topN(pts, 2, { other: true }), [pts[0], pts[1], { label: "Other", value: 3, rows: [2, 3] }]);
  assert.equal(topN(pts, 2).length, 2);
  assert.equal(topN(pts, 10, { other: true }).length, 4);
});

test("scatterPoints skips unparseable values and truncates at the limit", () => {
  const rows: Row[] = [
    { x: "1", y: "2" },
    { x: "bad", y: "3" },
    { x: "3", y: "4" },
    { x: "5", y: "6" },
  ];
  const s = scatterPoints(rows, "x", "y", 2);
  assert.deepEqual(s.points, [
    { x: 1, y: 2, row: 1 },
    { x: 3, y: 4, row: 3 },
  ]);
  assert.equal(s.skipped, 1);
  assert.equal(s.truncated, true);
});

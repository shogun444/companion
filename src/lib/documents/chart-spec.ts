// Pure computations behind DataChart, DataTable, and DataKpi. Browser-safe, no "@/" imports.
// The model only picks columns, aggregation, and chart type; every number comes from analysis.ts.

import {
  AnalysisError,
  filterRowIndices,
  outliers,
  query,
  scatterPoints,
  sortKey,
  topN,
  type Agg,
  type Bucket,
  type ColumnInfo,
  type Filter,
  type Point,
  type Row,
} from "./analysis.ts";
import type { StoredCsv, StoredDoc } from "./doc-store.ts";

export const CHART_TYPES = ["flow", "heatmap", "bar", "line", "pie", "donut", "scatter"] as const;
export const AGGS = ["count", "sum", "avg", "min", "max", "median"] as const;
export const BUCKETS = ["day", "month", "year"] as const;
export const SORTS = ["value_desc", "value_asc", "label_asc"] as const;
export const FILTER_OPS = ["eq", "neq", "gt", "gte", "lt", "lte", "contains"] as const;

export type DataChartType = (typeof CHART_TYPES)[number];

export const PIE_MAX_SLICES = 8;
export const SCATTER_LIMIT = 2000;
export const TABLE_DEFAULT_LIMIT = 100;
export const TABLE_MAX_LIMIT = 500;

export interface DataChartSpec {
  chart: DataChartType;
  seriesBy?: string;
  x: string;
  y?: string;
  agg?: Agg;
  bucket?: Bucket;
  filter?: Filter[];
  sort?: "value_desc" | "value_asc" | "label_asc";
  limit?: number;
}

export interface PointsChart {
  kind: "points";
  chart: Exclude<DataChartType, "scatter">;
  agg: Agg;
  bucket?: Bucket;
  points: Point[];
  groups?: { name: string; points: Point[] }[];
  totalRows: number;
  usedRows: number;
  skipped: number;
}

export interface ScatterChart {
  kind: "scatter";
  points: { x: number; y: number; row: number; group?: string }[];
  totalRows: number;
  usedRows: number;
  skipped: number;
  truncated: boolean;
}

export type ChartComputation = PointsChart | ScatterChart;

function requireCsv(doc: StoredDoc): StoredCsv {
  if (doc.kind !== "csv" || !doc.csv) {
    throw new AnalysisError("invalid_spec", `"${doc.name}" is not a CSV file, so it can't be charted.`);
  }
  return doc.csv;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], role: string): T | undefined {
  if (value === undefined || value === null) return undefined;
  if (!allowed.includes(value as T)) {
    throw new AnalysisError("invalid_spec", `Unknown ${role} "${String(value)}". Use one of: ${allowed.join(", ")}`);
  }
  return value as T;
}

function checkFilters(filters: Filter[] | undefined): Filter[] | undefined {
  if (!filters) return undefined;
  if (!Array.isArray(filters)) throw new AnalysisError("invalid_spec", "filter must be a list.");
  for (const f of filters) {
    if (!f?.column || !f.op || f.value == null) throw new AnalysisError("invalid_spec", "Incomplete filter.");
    oneOf(f.op, FILTER_OPS, "filter op");
  }
  return filters;
}

function cleanLimit(limit: unknown): number | undefined {
  return typeof limit === "number" && Number.isFinite(limit) && limit >= 0 ? Math.floor(limit) : undefined;
}

/** Rows (and their 0-based source indices) passing the filters. */
function subset(csv: StoredCsv, filters: Filter[] | undefined): { rows: Row[]; indices: number[] } {
  const indices = filterRowIndices(csv.rows, filters, csv.info);
  return { rows: indices.map((i) => csv.rows[i]), indices };
}

function remapRows(rows: number[], indices: number[]): number[] {
  return rows.map((r) => indices[r - 1] + 1);
}

function columnInfo(info: ColumnInfo[], name: string): ColumnInfo | undefined {
  return info.find((c) => c.name === name);
}

/** Throws AnalysisError for unknown columns or invalid specs. */
export function computeChart(doc: StoredDoc, spec: DataChartSpec): ChartComputation {
  const csv = requireCsv(doc);
  const chart = oneOf(spec.chart, CHART_TYPES, "chart type") ?? "bar";
  const filters = checkFilters(spec.filter);
  const { rows, indices } = subset(csv, filters);

  const series = spec.seriesBy;
  if (series && !columnInfo(csv.info, series)) {
    throw new AnalysisError("unknown_column", 'Unknown series column "' + series + '"', csv.columns);
  }
  const groupName = (index: number) => rows[index][series!]?.trim() || "(blank)";

  if (chart === "scatter") {
    if (!spec.y) throw new AnalysisError("invalid_spec", "A scatter chart needs both x and y numeric columns.", csv.columns);
    const sc = scatterPoints(rows, spec.x, spec.y, SCATTER_LIMIT, csv.info);
    return {
      kind: "scatter",
      points: sc.points.map((p) => ({ ...p, row: indices[p.row - 1] + 1, ...(series && { group: groupName(p.row - 1) }) })),
      totalRows: csv.rows.length,
      usedRows: sc.points.length,
      skipped: sc.skipped,
      truncated: sc.truncated,
    };
  }

  const agg = oneOf(spec.agg, AGGS, "aggregation") ?? (spec.y ? "sum" : "count");
  const xInfo = columnInfo(csv.info, spec.x);
  const bucket = oneOf(spec.bucket, BUCKETS, "bucket") ?? (xInfo?.type === "date" ? "month" : undefined);
  const pie = chart === "pie" || chart === "donut";
  const sort = chart === "line" ? "label_asc" : (oneOf(spec.sort, SORTS, "sort") ?? (pie ? "value_desc" : undefined));
  const limit = cleanLimit(spec.limit);

  const res = query(
    rows,
    { groupBy: spec.x, bucket, measure: spec.y, agg, sort, limit: pie ? undefined : limit },
    csv.info,
  );
  let points = res.points.map((p) => ({ ...p, rows: remapRows(p.rows, indices) }));

  if (pie) {
    const additive = agg === "count" || agg === "sum";
    const max = Math.max(1, Math.min(limit ?? PIE_MAX_SLICES, PIE_MAX_SLICES));
    // "Other" sums the tail, so it is only shown for additive aggregations.
    if (points.length > max) points = additive && max > 1 ? topN(points, max - 1, { other: true }) : topN(points, max);
  }

  // Reuse the filtered source positions so each series has the same x domain and
  // limit. Recompute aggregates from raw cells (especially for medians and means).
  let groups: PointsChart["groups"];
  if (series && !pie) {
    const partitions = new Map<string, number[]>();
    // Point.rows is capped for display. Partition the full filtered input instead.
    const shown = new Set(points.map(p => p.label));
    rows.forEach((_, index) => {
      const name = groupName(index);
      if (!partitions.has(name)) partitions.set(name, []);
      partitions.get(name)!.push(index);
    });
    if (partitions.size > 24) {
      throw new AnalysisError("invalid_spec", "Choose a series column with at most 24 groups or filter the results first.");
    }
    groups = Array.from(partitions, ([name, positions]) => {
      const part = query(positions.map(i => rows[i]), { groupBy: spec.x, bucket, measure: spec.y, agg }, csv.info);
      return { name, points: part.points.filter(p => shown.has(p.label)).map(p => ({ ...p, rows: p.rows.map(r => indices[positions[r - 1]] + 1) })) };
    }).filter(group => group.points.length);
  }

  return {
    kind: "points",
    ...(groups && { groups }),
    chart,
    agg,
    bucket: xInfo?.type === "date" ? bucket : undefined,
    points,
    totalRows: csv.rows.length,
    usedRows: res.usedRows,
    skipped: res.skipped,
  };
}

/** "rows 3, 8, 12…" style reference; rows are 1-based. */
export function formatRowRefs(rows: number[], max = 5): string {
  if (rows.length === 0) return "";
  const shown = rows.slice(0, max).join(", ");
  return `${rows.length === 1 ? "row" : "rows"} ${shown}${rows.length > max ? "…" : ""}`;
}

// ---------- table ----------

export interface DataTableSpec {
  columns?: string[];
  filter?: Filter[];
  sort?: { column: string; dir?: "asc" | "desc" };
  limit?: number;
  mode?: "rows" | "outliers";
  column?: string;
}

export interface TableComputation {
  columns: string[];
  /** Each row carries `row`, its 1-based source row number. */
  rows: { row: number; cells: Record<string, string | null> }[];
  matched: number;
  totalRows: number;
  outlier?: { column: string; lower: number; upper: number };
}

export function computeTable(doc: StoredDoc, spec: DataTableSpec): TableComputation {
  const csv = requireCsv(doc);
  const filters = checkFilters(spec.filter);
  const available = csv.columns;
  const requested = Array.isArray(spec.columns) && spec.columns.length > 0 ? spec.columns : null;
  if (requested) {
    for (const c of requested) {
      if (!available.includes(c)) {
        throw new AnalysisError("unknown_column", `Unknown column "${c}". Available columns: ${available.join(", ")}`, available);
      }
    }
  }
  const mode = oneOf(spec.mode, ["rows", "outliers"] as const, "mode") ?? "rows";
  let indices = filterRowIndices(csv.rows, filters, csv.info);
  let outlier: TableComputation["outlier"];

  if (mode === "outliers") {
    if (!spec.column) throw new AnalysisError("invalid_spec", "Outliers mode needs a numeric column.", available);
    const sub = indices.map((i) => csv.rows[i]);
    const o = outliers(sub, spec.column, csv.info);
    indices = o.rows.map((r) => indices[r.row - 1]);
    outlier = { column: spec.column, lower: o.lower, upper: o.upper };
  }

  if (spec.sort?.column) {
    const info = columnInfo(csv.info, spec.sort.column);
    if (!info) {
      throw new AnalysisError(
        "unknown_column",
        `Unknown sort column "${spec.sort.column}". Available columns: ${available.join(", ")}`,
        available,
      );
    }
    const dir = spec.sort.dir === "desc" ? -1 : 1;
    const keyed = indices.map((i) => ({ i, k: sortKey(info, csv.rows[i][info.name]) }));
    keyed.sort((a, b) => {
      // Blank cells sort last in either direction.
      if (a.k === null || b.k === null) return a.k === b.k ? a.i - b.i : a.k === null ? 1 : -1;
      const c = a.k < b.k ? -1 : a.k > b.k ? 1 : 0;
      return c * dir || a.i - b.i;
    });
    indices = keyed.map((x) => x.i);
  } else if (mode === "outliers" && spec.column) {
    const col = spec.column;
    const info = columnInfo(csv.info, col)!;
    indices = [...indices].sort((a, b) => {
      const ka = sortKey(info, csv.rows[a][col]);
      const kb = sortKey(info, csv.rows[b][col]);
      return typeof ka === "number" && typeof kb === "number" ? kb - ka : a - b;
    });
  }

  const limit = Math.min(cleanLimit(spec.limit) ?? TABLE_DEFAULT_LIMIT, TABLE_MAX_LIMIT);
  const columns = requested ?? (mode === "outliers" && spec.column ? [spec.column, ...available.filter((c) => c !== spec.column)] : available);
  return {
    columns,
    rows: indices.slice(0, limit).map((i) => ({
      row: i + 1,
      cells: Object.fromEntries(columns.map((c) => [c, csv.rows[i][c] ?? null])),
    })),
    matched: indices.length,
    totalRows: csv.rows.length,
    outlier,
  };
}

// ---------- KPIs ----------

export interface KpiMetricSpec {
  column: string;
  agg: Agg;
  label?: string;
}

export interface KpiValue {
  label: string;
  value: number;
  usedRows: number;
  skipped: number;
}

const AGG_LABEL: Record<Agg, string> = {
  count: "Count",
  sum: "Total",
  avg: "Average",
  min: "Min",
  max: "Max",
  median: "Median",
};

export function computeKpis(doc: StoredDoc, metrics: KpiMetricSpec[], filter?: Filter[]): { values: KpiValue[]; totalRows: number } {
  const csv = requireCsv(doc);
  const rows = filter?.length ? subset(csv, checkFilters(filter)).rows : csv.rows;
  const list = Array.isArray(metrics) ? metrics : [];
  const values = list.map((m) => {
    const agg = oneOf(m.agg, AGGS, "aggregation") ?? "sum";
    const res = query(rows, { measure: m.column, agg }, csv.info);
    const point = res.points[0];
    return {
      label: m.label?.trim() || `${AGG_LABEL[agg]} ${m.column}`,
      value: point ? point.value : NaN,
      usedRows: res.usedRows,
      skipped: res.skipped,
    };
  });
  return { values, totalRows: rows.length };
}

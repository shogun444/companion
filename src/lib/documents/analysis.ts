// Deterministic CSV analysis. Pure, browser-safe, no dependencies.
// Every number shown in document charts, tables, and KPIs comes from here;
// the model only picks columns, aggregation, and chart type.

export type Cell = string | null;
export type Row = Record<string, Cell>;
export type ColumnType = "number" | "date" | "category" | "text";
export type DateOrder = "mdy" | "dmy";

export interface ColumnInfo {
  name: string;
  type: ColumnType;
  nonNull: number;
  distinct: number;
  sampleValues: string[];
  /** Day/month order for slash dates, detected across the column. */
  dateOrder?: DateOrder;
}

export type FilterOp = "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "contains";
export type Agg = "count" | "sum" | "avg" | "min" | "max" | "median";
export type Bucket = "month" | "year" | "day";

export interface Filter {
  column: string;
  op: FilterOp;
  value: string | number;
}

export interface QuerySpec {
  filter?: Filter[];
  groupBy?: string;
  bucket?: Bucket;
  measure?: string;
  agg: Agg;
  sort?: "value_desc" | "value_asc" | "label_asc";
  limit?: number;
}

export interface Point {
  label: string;
  value: number;
  /** 1-based source row indices, capped at ROW_REF_CAP. */
  rows: number[];
}

export interface QueryResult {
  points: Point[];
  totalRows: number;
  usedRows: number;
  /** Rows dropped because a measure or date bucket value could not be parsed. */
  skipped: number;
}

export const ROW_REF_CAP = 50;
const ALL_LABEL = "All";
const BLANK_LABEL = "(blank)";

export class AnalysisError extends Error {
  readonly code: "unknown_column" | "invalid_spec";
  readonly available: string[];
  constructor(code: "unknown_column" | "invalid_spec", message: string, available: string[] = []) {
    super(message);
    this.name = "AnalysisError";
    this.code = code;
    this.available = available;
  }
}

// ---------- value parsing ----------

function clean(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === "" ? null : s;
}

/** Removes float noise such as 0.30000000000000004 without changing real precision. */
export function tidy(n: number): number {
  return Number.isFinite(n) ? Number(n.toPrecision(15)) : n;
}

const CURRENCY = /[$€£¥₹₩₽¢]|\b(?:usd|eur|gbp|inr|jpy|cad|aud)\b/gi;

export function toNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let s = clean(v);
  if (s === null) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(CURRENCY, "").replace(/[\s\u00a0\u202f]/g, "");
  if (s.endsWith("%")) s = s.slice(0, -1);
  if (s.startsWith("-")) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith("+")) {
    s = s.slice(1);
  }
  // Currency after the sign, e.g. "-$12".
  s = s.replace(CURRENCY, "");
  if (s === "") return null;

  let normalized: string;
  if (/^\d+(\.\d+)?$/.test(s) || /^\.\d+$/.test(s)) {
    normalized = s;
  } else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) {
    // "," followed by 3 digits is a thousands separator.
    normalized = s.replace(/,/g, "");
  } else if (/^\d{1,3}(\.\d{3})+,\d+$/.test(s)) {
    // European "1.234,5".
    normalized = s.replace(/\./g, "").replace(",", ".");
  } else if (/^\d+,\d{1,2}$/.test(s) || /^\d+,\d{4,}$/.test(s)) {
    // Decimal comma not followed by exactly 3 digits, e.g. "12,5".
    normalized = s.replace(",", ".");
  } else {
    return null;
  }
  const n = Number(normalized);
  if (!Number.isFinite(n)) return null;
  return negative ? -n : n;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

const FULL_MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

function monthIndex(word: string): number | null {
  const w = word.toLowerCase().replace(/\.$/, "");
  if (MONTHS[w]) return MONTHS[w];
  const i = FULL_MONTHS.indexOf(w);
  return i >= 0 ? i + 1 : null;
}

function utc(y: number, m: number, d: number, h = 0, mi = 0, s = 0): Date | null {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1000 || y > 9999) return null;
  const date = new Date(Date.UTC(y, m - 1, d, h, mi, s));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date;
}

const SLASH = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?: ([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?)?$/;

/** Parses a date in UTC. `hint` picks the order for ambiguous slash dates (default mdy). */
export function toDate(v: unknown, hint: DateOrder = "mdy"): Date | null {
  const s = clean(v);
  if (s === null) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(s);
  if (m) {
    const base = utc(+m[1], +m[2], +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0, m[6] ? +m[6] : 0);
    if (!base) return null;
    if (m[7] && m[7] !== "Z") {
      const sign = m[7][0] === "-" ? -1 : 1;
      const digits = m[7].slice(1).replace(":", "");
      const offset = sign * (+digits.slice(0, 2) * 60 + +digits.slice(2));
      return new Date(base.getTime() - offset * 60_000);
    }
    return base;
  }
  m = /^(\d{4})-(\d{2})$/.exec(s) ?? /^(\d{4})\/(\d{1,2})$/.exec(s);
  if (m) return utc(+m[1], +m[2], 1);
  m = SLASH.exec(s);
  if (m) {
    const a = +m[1];
    const b = +m[2];
    const [month, day] = hint === "dmy" ? [b, a] : [a, b];
    return utc(+m[3], month, day, Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0));
  }
  // "Jan 2026", "January 2026", "Jan 5, 2026", "5 Jan 2026"
  m = /^([A-Za-z]{3,9}\.?)\s+(\d{4})$/.exec(s);
  if (m) {
    const mo = monthIndex(m[1]);
    return mo ? utc(+m[2], mo, 1) : null;
  }
  m = /^([A-Za-z]{3,9}\.?)\s+(\d{1,2}),?\s+(\d{4})$/.exec(s);
  if (m) {
    const mo = monthIndex(m[1]);
    return mo ? utc(+m[3], mo, +m[2]) : null;
  }
  m = /^(\d{1,2})\s+([A-Za-z]{3,9}\.?),?\s+(\d{4})$/.exec(s);
  if (m) {
    const mo = monthIndex(m[2]);
    return mo ? utc(+m[3], mo, +m[1]) : null;
  }
  return null;
}

/** Picks dmy when any slash date has a first part above 12 and none has a second part above 12. */
export function detectDateOrder(values: string[]): DateOrder {
  let firstOver = false;
  let secondOver = false;
  for (const v of values) {
    const m = SLASH.exec(v.trim());
    if (!m) continue;
    if (+m[1] > 12) firstOver = true;
    if (+m[2] > 12) secondOver = true;
  }
  return firstOver && !secondOver ? "dmy" : "mdy";
}

// ---------- column inference ----------

export function inferColumns(rows: Row[], columns: string[]): ColumnInfo[] {
  return columns.map((name) => {
    const values: string[] = [];
    for (const row of rows) {
      const v = clean(row[name]);
      if (v !== null) values.push(v);
    }
    const distinctSet = new Set(values);
    const sampleValues: string[] = [];
    for (const v of distinctSet) {
      if (sampleValues.length >= 5) break;
      sampleValues.push(v);
    }
    const base = { name, nonNull: values.length, distinct: distinctSet.size, sampleValues };
    if (values.length === 0) return { ...base, type: "text" as const };

    const threshold = values.length * 0.9;
    let numeric = 0;
    for (const v of values) if (toNumber(v) !== null) numeric++;
    if (numeric >= threshold) return { ...base, type: "number" as const };

    const dateOrder = detectDateOrder(values);
    let dates = 0;
    for (const v of values) if (toDate(v, dateOrder) !== null) dates++;
    if (dates >= threshold) return { ...base, type: "date" as const, dateOrder };

    const categoryLimit = Math.max(20, Math.floor(rows.length * 0.05));
    return { ...base, type: distinctSet.size <= categoryLimit ? ("category" as const) : ("text" as const) };
  });
}

// ---------- helpers ----------

function columnMap(columns: ColumnInfo[]): Map<string, ColumnInfo> {
  return new Map(columns.map((c) => [c.name, c]));
}

function requireColumn(map: Map<string, ColumnInfo>, name: string | undefined, role: string): ColumnInfo {
  const available = [...map.keys()];
  if (!name) throw new AnalysisError("invalid_spec", `Missing ${role} column. Available columns: ${available.join(", ")}`, available);
  const info = map.get(name);
  if (!info) {
    throw new AnalysisError(
      "unknown_column",
      `Unknown ${role} column "${name}". Available columns: ${available.join(", ")}`,
      available,
    );
  }
  return info;
}

function compareLabels(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function bucketLabel(date: Date, bucket: Bucket): string {
  const y = date.getUTCFullYear();
  if (bucket === "year") return String(y);
  const m = `${y}-${pad(date.getUTCMonth() + 1)}`;
  return bucket === "month" ? m : `${m}-${pad(date.getUTCDate())}`;
}

export function median(values: number[]): number {
  if (values.length === 0) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : tidy((s[mid - 1] + s[mid]) / 2);
}

function aggregate(values: number[], agg: Agg, count: number): number {
  switch (agg) {
    case "count":
      return count;
    case "sum":
      return tidy(values.reduce((a, b) => a + b, 0));
    case "avg":
      return values.length ? tidy(values.reduce((a, b) => a + b, 0) / values.length) : NaN;
    case "min":
      return values.length ? Math.min(...values) : NaN;
    case "max":
      return values.length ? Math.max(...values) : NaN;
    case "median":
      return median(values);
  }
}

function comparable(info: ColumnInfo, raw: Cell): number | string | null {
  const v = clean(raw);
  if (v === null) return null;
  if (info.type === "number") return toNumber(v);
  if (info.type === "date") return toDate(v, info.dateOrder)?.getTime() ?? null;
  return v.toLowerCase();
}

function filterValue(info: ColumnInfo, value: string | number): number | string | null {
  if (info.type === "number") return toNumber(value);
  if (info.type === "date") return toDate(value, info.dateOrder)?.getTime() ?? null;
  return String(value).trim().toLowerCase();
}

function passes(row: Row, f: Filter, info: ColumnInfo): boolean {
  if (f.op === "contains") {
    const v = clean(row[f.column]);
    return v !== null && v.toLowerCase().includes(String(f.value).trim().toLowerCase());
  }
  let left = comparable(info, row[f.column]);
  let right = filterValue(info, f.value);
  if (info.type !== "number" && info.type !== "date" && f.op !== "eq" && f.op !== "neq") {
    // Ordered comparison on a mostly-numeric text column: compare as numbers when both sides parse.
    const ln = toNumber(row[f.column]);
    const rn = toNumber(f.value);
    if (ln !== null && rn !== null) {
      left = ln;
      right = rn;
    }
  }
  if (f.op === "neq") return left === null || right === null ? left !== right : left !== right;
  if (left === null || right === null) return false;
  switch (f.op) {
    case "eq":
      return left === right;
    case "gt":
      return left > right;
    case "gte":
      return left >= right;
    case "lt":
      return left < right;
    case "lte":
      return left <= right;
  }
}

/** 0-based indices of rows passing every filter. Throws AnalysisError for unknown filter columns. */
export function filterRowIndices(rows: Row[], filters: Filter[] | undefined, columns: ColumnInfo[]): number[] {
  const list = filters ?? [];
  const map = columnMap(columns);
  const infos = list.map((f) => requireColumn(map, f.column, "filter"));
  const out: number[] = [];
  rows.forEach((row, i) => {
    for (let k = 0; k < list.length; k++) if (!passes(row, list[k], infos[k])) return;
    out.push(i);
  });
  return out;
}

/** Sort key for a cell: numbers and dates compare numerically, other values case-insensitively. */
export function sortKey(info: ColumnInfo, raw: Cell): number | string | null {
  return comparable(info, raw);
}

// ---------- query ----------

export function query(rows: Row[], spec: QuerySpec, columns: ColumnInfo[]): QueryResult {
  const map = columnMap(columns);
  const aggs: Agg[] = ["count", "sum", "avg", "min", "max", "median"];
  if (!aggs.includes(spec.agg)) {
    throw new AnalysisError("invalid_spec", `Unknown aggregation "${String(spec.agg)}". Use one of: ${aggs.join(", ")}`);
  }
  const filters = spec.filter ?? [];
  const filterInfos = filters.map((f) => requireColumn(map, f.column, "filter"));
  const groupInfo = spec.groupBy !== undefined ? requireColumn(map, spec.groupBy, "groupBy") : null;
  const measureInfo =
    spec.agg === "count"
      ? spec.measure !== undefined
        ? requireColumn(map, spec.measure, "measure")
        : null
      : requireColumn(map, spec.measure, "measure");
  const bucket: Bucket | null = groupInfo?.type === "date" ? (spec.bucket ?? "day") : null;

  const groups = new Map<string, { values: number[]; count: number; rows: number[] }>();
  let usedRows = 0;
  let skipped = 0;

  rows.forEach((row, i) => {
    for (let k = 0; k < filters.length; k++) if (!passes(row, filters[k], filterInfos[k])) return;

    let label = ALL_LABEL;
    if (groupInfo) {
      const raw = clean(row[groupInfo.name]);
      if (bucket) {
        const d = raw === null ? null : toDate(raw, groupInfo.dateOrder);
        if (!d) {
          skipped++;
          return;
        }
        label = bucketLabel(d, bucket);
      } else {
        label = raw ?? BLANK_LABEL;
      }
    }

    let value: number | null = null;
    if (spec.agg !== "count" && measureInfo) {
      value = toNumber(row[measureInfo.name]);
      if (value === null) {
        skipped++;
        return;
      }
    }

    let g = groups.get(label);
    if (!g) {
      g = { values: [], count: 0, rows: [] };
      groups.set(label, g);
    }
    g.count++;
    if (value !== null) g.values.push(value);
    if (g.rows.length < ROW_REF_CAP) g.rows.push(i + 1);
    usedRows++;
  });

  let points: Point[] = [...groups].map(([label, g]) => ({
    label,
    value: aggregate(g.values, spec.agg, g.count),
    rows: g.rows,
  }));

  const sort = spec.sort ?? (bucket ? "label_asc" : "value_desc");
  points.sort((a, b) => {
    if (sort === "label_asc") return compareLabels(a.label, b.label);
    const diff = sort === "value_desc" ? b.value - a.value : a.value - b.value;
    return diff !== 0 && !Number.isNaN(diff) ? diff : compareLabels(a.label, b.label);
  });
  if (spec.limit !== undefined && spec.limit >= 0) points = points.slice(0, Math.floor(spec.limit));

  return { points, totalRows: rows.length, usedRows, skipped };
}

// ---------- stats ----------

export interface NumericStats {
  column: string;
  count: number;
  sum: number;
  mean: number;
  min: { value: number; row: number };
  max: { value: number; row: number };
  median: number;
}

export interface CategoryStats {
  column: string;
  top: { value: string; count: number }[];
}

export interface Stats {
  numeric: NumericStats[];
  categories: CategoryStats[];
}

export function stats(rows: Row[], columns: ColumnInfo[]): Stats {
  const numeric: NumericStats[] = [];
  const categories: CategoryStats[] = [];
  for (const col of columns) {
    if (col.type === "number") {
      const values: number[] = [];
      let min = { value: Infinity, row: 0 };
      let max = { value: -Infinity, row: 0 };
      rows.forEach((row, i) => {
        const n = toNumber(row[col.name]);
        if (n === null) return;
        values.push(n);
        if (n < min.value) min = { value: n, row: i + 1 };
        if (n > max.value) max = { value: n, row: i + 1 };
      });
      if (values.length === 0) continue;
      const sum = tidy(values.reduce((a, b) => a + b, 0));
      numeric.push({ column: col.name, count: values.length, sum, mean: tidy(sum / values.length), min, max, median: median(values) });
    } else if (col.type === "category") {
      const counts = new Map<string, number>();
      for (const row of rows) {
        const v = clean(row[col.name]);
        if (v !== null) counts.set(v, (counts.get(v) ?? 0) + 1);
      }
      const top = [...counts]
        .map(([value, count]) => ({ value, count }))
        .sort((a, b) => b.count - a.count || compareLabels(a.value, b.value))
        .slice(0, 5);
      categories.push({ column: col.name, top });
    }
  }
  return { numeric, categories };
}

/** Display-only rounding with thousands separators. Never feed the result back into math. */
export function formatNumber(n: number, maxDecimals = 2): string {
  if (!Number.isFinite(n)) return String(n);
  const factor = 10 ** maxDecimals;
  const rounded = Math.round(Math.abs(n) * factor) / factor;
  const [int, frac] = rounded.toFixed(maxDecimals).split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const trimmed = frac ? frac.replace(/0+$/, "") : "";
  const sign = n < 0 && rounded !== 0 ? "-" : "";
  return sign + grouped + (trimmed ? `.${trimmed}` : "");
}

export function formatPercent(p: number | null, maxDecimals = 1): string {
  return p === null ? "n/a" : `${formatNumber(p, maxDecimals)}%`;
}

// ---------- growth ----------

export interface GrowthStep {
  label: string;
  value: number;
  change: number | null;
  percent: number | null;
}

export interface Growth {
  first: { label: string; value: number } | null;
  last: { label: string; value: number } | null;
  change: number | null;
  /** null when the first value is 0. */
  percent: number | null;
  steps: GrowthStep[];
}

function pct(from: number, to: number): number | null {
  return from === 0 ? null : tidy(((to - from) / Math.abs(from)) * 100);
}

/** Expects points in time order (e.g. a date-bucketed query with label_asc). */
export function growth(points: Point[]): Growth {
  const steps: GrowthStep[] = points.map((p, i) => {
    const prev = i > 0 ? points[i - 1].value : null;
    return {
      label: p.label,
      value: p.value,
      change: prev === null ? null : tidy(p.value - prev),
      percent: prev === null ? null : pct(prev, p.value),
    };
  });
  if (points.length === 0) return { first: null, last: null, change: null, percent: null, steps };
  const first = points[0];
  const last = points[points.length - 1];
  return {
    first: { label: first.label, value: first.value },
    last: { label: last.label, value: last.value },
    change: tidy(last.value - first.value),
    percent: pct(first.value, last.value),
    steps,
  };
}

export interface GrowthSpec {
  groupBy: string;
  time: string;
  measure?: string;
  bucket: Bucket;
  agg?: Agg;
}

export interface GrowthRank {
  group: string;
  firstPeriod: string;
  firstValue: number;
  lastPeriod: string;
  lastValue: number;
  change: number;
  percent: number | null;
  periods: number;
}

/** Ranks groups by growth between their first and last period. Groups with one period are left out. */
export function fastestGrowing(rows: Row[], spec: GrowthSpec, columns: ColumnInfo[]): GrowthRank[] {
  const map = columnMap(columns);
  const groupInfo = requireColumn(map, spec.groupBy, "groupBy");
  const timeInfo = requireColumn(map, spec.time, "time");
  const agg = spec.agg ?? (spec.measure ? "sum" : "count");
  if (agg !== "count") requireColumn(map, spec.measure, "measure");
  if (timeInfo.type !== "date") {
    throw new AnalysisError("invalid_spec", `Column "${spec.time}" is not a date column.`, [...map.keys()]);
  }

  const byGroup = new Map<string, number[]>();
  rows.forEach((row, i) => {
    const g = clean(row[groupInfo.name]) ?? BLANK_LABEL;
    let list = byGroup.get(g);
    if (!list) byGroup.set(g, (list = []));
    list.push(i);
  });

  const ranks: GrowthRank[] = [];
  for (const [group, indices] of byGroup) {
    const subset = indices.map((i) => rows[i]);
    const res = query(subset, { groupBy: spec.time, bucket: spec.bucket, measure: spec.measure, agg, sort: "label_asc" }, columns);
    if (res.points.length < 2) continue;
    const g = growth(res.points);
    ranks.push({
      group,
      firstPeriod: g.first!.label,
      firstValue: g.first!.value,
      lastPeriod: g.last!.label,
      lastValue: g.last!.value,
      change: g.change!,
      percent: g.percent,
      periods: res.points.length,
    });
  }
  return ranks.sort((a, b) => {
    if (a.percent !== null && b.percent !== null && a.percent !== b.percent) return b.percent - a.percent;
    if ((a.percent === null) !== (b.percent === null)) return a.percent === null ? 1 : -1;
    return b.change - a.change || compareLabels(a.group, b.group);
  });
}

// ---------- outliers ----------

export interface Outliers {
  column: string;
  q1: number;
  q3: number;
  iqr: number;
  lower: number;
  upper: number;
  rows: { row: number; value: number }[];
}

function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return tidy(sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo));
}

/** IQR method with 1.5× fences (linear-interpolated quartiles). Row numbers are 1-based. */
export function outliers(rows: Row[], column: string, columns?: ColumnInfo[]): Outliers {
  if (columns) requireColumn(columnMap(columns), column, "outlier");
  const values: { row: number; value: number }[] = [];
  rows.forEach((r, i) => {
    const n = toNumber(r[column]);
    if (n !== null) values.push({ row: i + 1, value: n });
  });
  if (values.length === 0) return { column, q1: NaN, q3: NaN, iqr: NaN, lower: NaN, upper: NaN, rows: [] };
  const sorted = values.map((v) => v.value).sort((a, b) => a - b);
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);
  const iqr = tidy(q3 - q1);
  const lower = tidy(q1 - 1.5 * iqr);
  const upper = tidy(q3 + 1.5 * iqr);
  return { column, q1, q3, iqr, lower, upper, rows: values.filter((v) => v.value < lower || v.value > upper) };
}

// ---------- topN / scatter ----------

/**
 * Keeps the first n points (call after sorting). With `other`, the rest are summed into an
 * "Other" point; only meaningful for additive aggregations (count, sum).
 */
export function topN(points: Point[], n: number, options: { other?: boolean; otherLabel?: string } = {}): Point[] {
  const k = Math.max(0, Math.floor(n));
  if (points.length <= k) return points.slice();
  const head = points.slice(0, k);
  if (!options.other) return head;
  const rest = points.slice(k);
  const rowRefs: number[] = [];
  for (const p of rest) for (const r of p.rows) if (rowRefs.length < ROW_REF_CAP) rowRefs.push(r);
  rowRefs.sort((a, b) => a - b);
  return [...head, { label: options.otherLabel ?? "Other", value: tidy(rest.reduce((a, p) => a + p.value, 0)), rows: rowRefs }];
}

export interface Scatter {
  points: { x: number; y: number; row: number }[];
  skipped: number;
  truncated: boolean;
}

export function scatterPoints(rows: Row[], x: string, y: string, limit = 2000, columns?: ColumnInfo[]): Scatter {
  if (columns) {
    const map = columnMap(columns);
    requireColumn(map, x, "x");
    requireColumn(map, y, "y");
  }
  const points: Scatter["points"] = [];
  let skipped = 0;
  let truncated = false;
  for (let i = 0; i < rows.length; i++) {
    const xv = toNumber(rows[i][x]);
    const yv = toNumber(rows[i][y]);
    if (xv === null || yv === null) {
      skipped++;
      continue;
    }
    if (points.length >= limit) {
      truncated = true;
      continue;
    }
    points.push({ x: xv, y: yv, row: i + 1 });
  }
  return { points, skipped, truncated };
}

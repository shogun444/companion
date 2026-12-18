// Browser-safe CSV parsing with papaparse. Pure: no DOM, no "@/" imports.
import Papa from "papaparse";

export const CSV_MAX_BYTES = 10 * 1024 * 1024;
export const CSV_MAX_ROWS = 200_000;
export const CSV_MAX_COLUMNS = 50;
const MAX_ERRORS = 100;

export type CsvRow = Record<string, string | null>;

export type ParsedCsv = {
  columns: string[];
  rows: CsvRow[];
  rowCount: number;
  delimiter: string;
  truncated: boolean;
  errors: { row: number; message: string }[];
};

export type CsvParseOptions = { maxRows?: number; maxColumns?: number };

export const CSV_UPLOAD_MESSAGES = {
  tooLarge: "CSV must be 10 MB or smaller.",
  notCsv: "Only .csv or .tsv files are supported.",
  empty: "The CSV file is empty.",
} as const;

const CSV_TYPES = new Set([
  "",
  "text/csv",
  "text/plain",
  "text/tab-separated-values",
  "application/csv",
  "application/vnd.ms-excel",
]);

export function validateCsvFile(file: {
  name: string;
  size: number;
  type: string;
}): { ok: true } | { ok: false; message: string } {
  if (file.size > CSV_MAX_BYTES) return { ok: false, message: CSV_UPLOAD_MESSAGES.tooLarge };
  if (file.size === 0) return { ok: false, message: CSV_UPLOAD_MESSAGES.empty };
  if (!/\.(csv|tsv)$/i.test(file.name.trim()) || !CSV_TYPES.has(file.type.toLowerCase())) {
    return { ok: false, message: CSV_UPLOAD_MESSAGES.notCsv };
  }
  return { ok: true };
}

/** UTF-8 (strict) first, then windows-1252. A leading BOM is dropped. */
export function decodeCsvBytes(buf: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("windows-1252").decode(buf);
  }
}

/** Trim names; blank → `column_N` (1-based); duplicates → `name_2`, `name_3`… */
export function normalizeHeaders(raw: string[]): string[] {
  const base = raw.map((h, i) => (h ?? "").trim() || `column_${i + 1}`);
  const used = new Set<string>();
  const seen = new Map<string, number>();
  return base.map((name) => {
    if (!used.has(name)) {
      used.add(name);
      seen.set(name, 1);
      return name;
    }
    let n = seen.get(name) ?? 1;
    let candidate: string;
    do {
      n += 1;
      candidate = `${name}_${n}`;
    } while (used.has(candidate));
    seen.set(name, n);
    used.add(candidate);
    return candidate;
  });
}

export function parseCsvText(text: string, opts: CsvParseOptions = {}): ParsedCsv {
  const maxRows = opts.maxRows ?? CSV_MAX_ROWS;
  const maxColumns = opts.maxColumns ?? CSV_MAX_COLUMNS;
  const input = text.replace(/^\uFEFF/, "");

  const result = Papa.parse<string[]>(input, {
    header: false,
    dynamicTyping: false,
    skipEmptyLines: "greedy",
    delimitersToGuess: [",", ";", "\t", "|"],
    // header row + maxRows data rows + one extra to detect truncation
    preview: maxRows + 2,
  });

  const data = result.data;
  const errors: ParsedCsv["errors"] = [];
  const pushError = (row: number, message: string) => {
    if (errors.length < MAX_ERRORS) errors.push({ row, message });
  };
  for (const e of result.errors) {
    // Papa's row index counts the header row at 0, so it equals the 1-based data row.
    if (e.code === "UndetectableDelimiter") continue; // single-column files are fine
    pushError(typeof e.row === "number" ? e.row : 0, e.message);
  }

  if (data.length === 0) {
    return { columns: [], rows: [], rowCount: 0, delimiter: result.meta.delimiter || ",", truncated: false, errors };
  }

  let truncated = false;
  const headerRaw = data[0];
  if (headerRaw.length > maxColumns) truncated = true;
  const columns = normalizeHeaders(headerRaw.slice(0, maxColumns));

  let body = data.slice(1);
  if (body.length > maxRows) {
    body = body.slice(0, maxRows);
    truncated = true;
  }

  const rows: CsvRow[] = body.map((fields, i) => {
    if (fields.length !== headerRaw.length) {
      pushError(i + 1, `Expected ${headerRaw.length} fields but found ${fields.length}.`);
    }
    const row: CsvRow = {};
    columns.forEach((col, c) => {
      const v = fields[c];
      const trimmed = typeof v === "string" ? v.trim() : "";
      row[col] = trimmed === "" ? null : trimmed;
    });
    return row;
  });

  return {
    columns,
    rows,
    rowCount: rows.length,
    delimiter: result.meta.delimiter || ",",
    truncated,
    errors,
  };
}

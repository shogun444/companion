import Papa from "papaparse";
import { filterRowIndices, type Filter } from "./analysis.ts";
import type { StoredDoc } from "./doc-store.ts";

export type CsvAttachment = { filename: string; data: string };

export function reportCsv(doc: StoredDoc, filter?: Filter[]): CsvAttachment {
  const csv = doc.csv;
  if (!csv || csv.truncated)
    throw Error("The complete CSV is unavailable. Reattach the original file.");
  const indices = filterRowIndices(csv.rows, filter, csv.info);
  if (!indices.length) throw Error("No rows match this report.");
  const data = Papa.unparse(
    {
      fields: csv.columns,
      data: indices.map((i) => csv.columns.map((c) => csv.rows[i][c])),
    },
    { escapeFormulae: /^(?:\s*[=+@]|\s*-(?!\d+(\.\d+)?$)|[\t\r])/ },
  );
  if (new TextEncoder().encode(data).length > 2 * 1024 * 1024)
    throw Error("The CSV exceeds 2 MB. Narrow the report before attaching it.");
  const stem = doc.name
    .replace(/\.csv$/i, "")
    .replace(/[^a-zA-Z0-9._ -]/g, "_")
    .slice(0, 85);
  return {
    filename: (stem || "Report") + (filter?.length ? "-filtered" : "") + ".csv",
    data,
  };
}

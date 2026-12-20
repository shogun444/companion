"use client";

// Rows (or IQR outliers) from an uploaded CSV with 1-based source row numbers.

import { useMemo } from "react";
import { DataTable } from "@/components/kit";
import { formatNumber, toNumber, type Filter } from "@/lib/documents/analysis";
import { computeTable, type DataTableSpec, type TableComputation } from "@/lib/documents/chart-spec";
import type { StoredDoc } from "@/lib/documents/doc-store";
import { AnalysisFailure, Caption, DocGate, RemoveFileLink, plural, useDoc } from "./shared";

export interface DocDataTableProps extends DataTableSpec {
  fileId: string;
  title?: string;
}

export function DocDataTable(props: DocDataTableProps) {
  const state = useDoc(props.fileId);
  return (
    <DocGate fileId={props.fileId} state={state}>
      {state.doc && <DocDataTableView {...props} doc={state.doc} />}
    </DocGate>
  );
}

function DocDataTableView({ doc, columns, filter, sort, limit, mode, column, title }: DocDataTableProps & { doc: StoredDoc }) {
  const key = JSON.stringify({ columns: columns ?? null, filter: filter ?? null, sort: sort ?? null });

  const result = useMemo((): { ok: true; value: TableComputation } | { ok: false; error: unknown } => {
    try {
      const parsed = JSON.parse(key) as { columns: string[] | null; filter: Filter[] | null; sort: DataTableSpec["sort"] | null };
      return {
        ok: true,
        value: computeTable(doc, {
          columns: parsed.columns ?? undefined,
          filter: parsed.filter ?? undefined,
          sort: parsed.sort ?? undefined,
          limit,
          mode,
          column,
        }),
      };
    } catch (error) {
      return { ok: false, error };
    }
  }, [doc, key, limit, mode, column]);

  if (!result.ok) return <AnalysisFailure error={result.error} fileName={doc.name} />;
  const t = result.value;

  const numeric = new Set(doc.csv?.info.filter(c => c.type === "number").map(c => c.name));
  const measure = sort?.column ?? t.outlier?.column;
  const values = measure && numeric.has(measure) ? t.rows.map(r => toNumber(r.cells[measure]) ?? 0) : [];
  const maximum = values.length && Math.min(...values) >= 0 ? Math.max(...values) : 0;

  const heading =
    title?.trim() || (t.outlier ? `Outliers in ${t.outlier.column}` : undefined);
  const summary = t.outlier
    ? `${plural(t.matched, "outlier")} outside ${formatNumber(t.outlier.lower)} – ${formatNumber(t.outlier.upper)} (1.5 × IQR) · ${doc.name}`
    : `Showing ${t.rows.length.toLocaleString()} of ${plural(t.matched, "matching row")} (${plural(t.totalRows, "row")} in ${doc.name})`;

  return (
    <div className="oui-analytics-card">
      {heading && <div style={{ fontSize: 16, fontWeight: 650 }}>{heading}</div>}
      <DataTable
        columns={t.columns.map((c) => ({
          key: c,
          label: c.replace(/_/g, " ").toLowerCase().replace(/^./, first => first.toUpperCase()),
          align: numeric.has(c) ? "right" : "left",
          fraction: c === measure && maximum > 0 ? (value) => (toNumber(value) ?? 0) / maximum : undefined,
        }))}
        rows={t.rows.map((r) => ({ ...r.cells, __row: r.row }))}
        rowRef={(r) => `Row ${r.__row as number}`}
      />
      <Caption>{summary}</Caption>
      <RemoveFileLink fileId={doc.id} name={doc.name} />
    </div>
  );
}

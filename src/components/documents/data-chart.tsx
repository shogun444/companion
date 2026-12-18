"use client";

// Chart of an uploaded CSV. Every number is computed from the stored file by
// computeChart; the model only supplies column names, aggregation, and chart type.

import { useMemo, useState } from "react";
import { ChartRenderer, DataTable, EmptyState } from "@/components/kit";
import { formatNumber, type Agg, type Bucket, type Filter } from "@/lib/documents/analysis";
import { computeChart, formatRowRefs, type ChartComputation, type DataChartType } from "@/lib/documents/chart-spec";
import type { StoredDoc } from "@/lib/documents/doc-store";
import { AnalysisFailure, Caption, DocGate, RemoveFileLink, ToggleLink, plural, useDoc } from "./shared";

export interface DataChartProps {
  fileId: string;
  chart: DataChartType;
  x: string;
  y?: string;
  agg?: Agg;
  bucket?: Bucket;
  filter?: Filter[];
  sort?: "value_desc" | "value_asc" | "label_asc";
  limit?: number;
  title?: string;
}

const AGG_WORD: Record<Agg, string> = { count: "Count", sum: "Total", avg: "Average", min: "Min", max: "Max", median: "Median" };

export function DataChart(props: DataChartProps) {
  const state = useDoc(props.fileId);
  return (
    <DocGate fileId={props.fileId} state={state}>
      {state.doc && <DataChartView {...props} doc={state.doc} />}
    </DocGate>
  );
}

function DataChartView({ doc, chart, x, y, agg, bucket, filter, sort, limit, title }: DataChartProps & { doc: StoredDoc }) {
  const [showData, setShowData] = useState(false);
  const filterKey = JSON.stringify(filter ?? null);

  const result = useMemo((): { ok: true; value: ChartComputation } | { ok: false; error: unknown } => {
    try {
      const parsedFilter = JSON.parse(filterKey) as Filter[] | null;
      return { ok: true, value: computeChart(doc, { chart, x, y, agg, bucket, filter: parsedFilter ?? undefined, sort, limit }) };
    } catch (error) {
      return { ok: false, error };
    }
  }, [doc, chart, x, y, agg, bucket, filterKey, sort, limit]);

  if (!result.ok) return <AnalysisFailure error={result.error} fileName={doc.name} />;
  const c = result.value;

  const heading =
    title?.trim() ||
    (c.kind === "scatter" ? `${y} vs ${x}` : `${AGG_WORD[c.agg]}${y && c.agg !== "count" ? ` of ${y}` : ""} by ${x}${c.bucket ? ` (${c.bucket})` : ""}`);

  // Nothing in the file matches: say so instead of drawing an empty or invented chart.
  if (c.points.length === 0) {
    return (
      <EmptyState
        title={`${heading}: unavailable`}
        description={`No rows in ${doc.name} match this view (${plural(c.totalRows, "row")} checked).`}
      />
    );
  }

  const caption = `Computed from ${c.usedRows.toLocaleString()} of ${plural(c.totalRows, "row")} · ${plural(c.skipped, "value")} skipped · ${doc.name}`;

  return (
    <div style={{ display: "grid", gap: 8, minWidth: 0 }}>
      {c.kind === "scatter" ? (
        <ChartRenderer
          type="scatter"
          title={heading}
          data={c.points.map((p) => ({ x: p.x, y: p.y, label: `row ${p.row}` }))}
          valueFormat={(v) => formatNumber(v)}
        />
      ) : (
        <ChartRenderer
          type={c.chart}
          title={heading}
          data={c.points.map((p) => ({ label: p.label, value: p.value }))}
          valueFormat={(v) => formatNumber(v)}
        />
      )}
      <Caption>
        {caption}
        {c.kind === "scatter" && c.truncated ? ` · first ${c.points.length.toLocaleString()} points shown` : ""}
      </Caption>
      <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
        <ToggleLink open={showData} onClick={() => setShowData((v) => !v)}>
          {showData ? "Hide data" : "Show data"}
        </ToggleLink>
        <RemoveFileLink fileId={doc.id} name={doc.name} />
      </div>
      {showData &&
        (c.kind === "scatter" ? (
          <DataTable
            columns={[
              { key: "x", label: x, format: (v) => formatNumber(v as number) },
              { key: "y", label: y ?? "y", format: (v) => formatNumber(v as number) },
            ]}
            rows={c.points}
            rowRef={(r) => `row ${r.row as number}`}
          />
        ) : (
          <DataTable
            columns={[
              { key: "label", label: x },
              { key: "value", label: heading, align: "right", format: (v) => formatNumber(v as number) },
              { key: "rows", label: "Source rows", format: (v) => formatRowRefs(v as number[]) },
            ]}
            rows={c.points as unknown as Record<string, unknown>[]}
          />
        ))}
    </div>
  );
}

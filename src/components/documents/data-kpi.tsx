"use client";

// KPI tiles for an uploaded CSV. Values come from analysis.query, never from the model.

import { useMemo } from "react";
import { MetricRow } from "@/components/kit";
import { formatNumber } from "@/lib/documents/analysis";
import { computeKpis, type KpiMetricSpec } from "@/lib/documents/chart-spec";
import type { StoredDoc } from "@/lib/documents/doc-store";
import { AnalysisFailure, Caption, DocGate, RemoveFileLink, plural, useDoc } from "./shared";

export interface DataKpiProps {
  fileId: string;
  metrics: KpiMetricSpec[];
}

export function DataKpi(props: DataKpiProps) {
  const state = useDoc(props.fileId);
  return (
    <DocGate fileId={props.fileId} state={state}>
      {state.doc && <DataKpiView metrics={props.metrics} doc={state.doc} />}
    </DocGate>
  );
}

function DataKpiView({ doc, metrics }: { doc: StoredDoc; metrics: KpiMetricSpec[] }) {
  const key = JSON.stringify(metrics ?? []);

  const result = useMemo(() => {
    try {
      return { ok: true as const, value: computeKpis(doc, JSON.parse(key) as KpiMetricSpec[]) };
    } catch (error) {
      return { ok: false as const, error };
    }
  }, [doc, key]);

  if (!result.ok) return <AnalysisFailure error={result.error} fileName={doc.name} />;
  const { values, totalRows } = result.value;

  return (
    <div style={{ display: "grid", gap: 8, minWidth: 0 }}>
      <MetricRow
        items={values.map((v) => ({
          label: v.label,
          value: Number.isFinite(v.value) ? formatNumber(v.value) : "unavailable",
          sublabel: `${plural(v.usedRows, "row")}${v.skipped ? ` · ${v.skipped.toLocaleString()} skipped` : ""}`,
        }))}
      />
      <Caption>
        Computed from {plural(totalRows, "row")} in {doc.name}
      </Caption>
      <RemoveFileLink fileId={doc.id} name={doc.name} />
    </div>
  );
}

"use client";

// Chart of an uploaded CSV. Every number is computed from the stored file by
// computeChart; the model only supplies column names, aggregation, and chart type.

import * as Select from "@radix-ui/react-select";
import { columnLabel } from "../kit/column-label";
import { useMemo, useState } from "react";
import { ChartRenderer, DataTable, EmptyState } from "@/components/kit";
import { formatNumber, type Agg, type Bucket, type Filter } from "@/lib/documents/analysis";
import { computeChart, formatRowRefs, type ChartComputation, type DataChartType } from "@/lib/documents/chart-spec";
import type { StoredDoc } from "@/lib/documents/doc-store";
import { AnalysisFailure, Caption, DocGate, RemoveFileLink, ToggleLink, plural, useDoc } from "./shared";

export interface DataChartProps {
  fileId: string;
  chart: DataChartType;
  seriesBy?: string;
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

type ViewProps = DataChartProps & { doc: StoredDoc };
type Explore = "scatter" | "trends";

function DataChartView(props: ViewProps) {
  const { doc, chart, x, y, seriesBy } = props;
  const [explore, setExplore] = useState<Explore | null>(chart === "scatter" ? "scatter" : null);
  const [horizontal, setHorizontal] = useState("");
  const [measure, setMeasure] = useState("");
  const [group, setGroup] = useState<string | null>(null);
  const info = doc.csv?.info ?? [];
  const numbers = info.filter(c => c.type === "number").map(c => c.name);
  const dates = info.filter(c => c.type === "date").map(c => c.name);
  const groups = info.filter(c => c.distinct >= 2 && c.distinct <= 8 && c.type !== "date").map(c => c.name);
  const measures = numbers.filter(n => !/(number|id|year|zip|code)$/i.test(n));
  const scatter = explore === "scatter";
  const axisOptions = scatter ? numbers : dates;
  const vertical = measure || (y && (numbers.includes(y) || chart === "scatter") ? y : measures[0] ?? numbers[0]);
  const axis = horizontal || (chart === "scatter" && scatter ? x :
    axisOptions.includes(x) && x !== vertical ? x : [...(scatter ? measures : dates), ...axisOptions].find(n => n !== vertical));
  const splits = groups.filter(n => n !== axis && n !== vertical);
  const split = group ?? seriesBy ?? (splits.includes(x) ? x : splits[0]);
  const canScatter = numbers.length >= 2 || chart === "scatter";
  const canTrend = dates.length > 0 && (numbers.length > 0 || props.agg === "count");
  function change(mode: Explore | null) {
    setExplore(mode);
    setHorizontal("");
    setMeasure("");
    setGroup(null);
  }
  const controls = <>
    {chart !== "scatter" && explore && <button type="button" onClick={() => change(null)}>Overview</button>}
    {canScatter && <button type="button" aria-pressed={scatter} onClick={() => change("scatter")}>Scatter</button>}
    {canTrend && <button type="button" aria-pressed={explore === "trends"} onClick={() => change("trends")}>Trends</button>}
  </>;
  if (!explore || !axis) return <ChartView {...props} controls={controls} />;

  const count = !scatter && (props.agg === "count" || (!props.y && !props.agg));
  const metric = count ? undefined : vertical;
  const selector = (label: string, value: string, options: string[], update: (next: string) => void) => (
    <div className="oui-axis-field">
      <span>{label}</span>
      <Select.Root value={JSON.stringify(value)} onValueChange={key => update(JSON.parse(key))}>
        <Select.Trigger aria-label={label}>
          <Select.Value />
          <Select.Icon asChild>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Content position="popper" sideOffset={5} collisionPadding={10} className="oui-axis-menu">
            <Select.Viewport>
              {Array.from(new Set([value, ...options])).map(option =>
                <Select.Item key={option} value={JSON.stringify(option)}>
                  <Select.ItemText>{columnLabel(option) || "None"}</Select.ItemText>
                  <Select.ItemIndicator>✓</Select.ItemIndicator>
                </Select.Item>)}
            </Select.Viewport>
          </Select.Content>
        </Select.Portal>
      </Select.Root>
    </div>
  );
  const settings = <div className="oui-chart-settings">
    {selector(scatter ? "X axis" : "Date", axis, axisOptions, next => {
      if (next === metric) setMeasure(axis);
      setHorizontal(next);
      if (next === split) setGroup("");
    })}
    {metric && selector(scatter ? "Y axis" : "Measure", metric, numbers, next => {
      setHorizontal(next === axis ? metric : axis);
      setMeasure(next);
      if (next === split) setGroup("");
    })}
    {selector("Group by", split || "", ["", ...splits], setGroup)}
  </div>;
  return <ChartView key={explore} {...props} title={chart === "scatter" && scatter && axis === x && metric === y ? props.title : undefined}
    x={axis} y={metric} chart={scatter ? "scatter" : "line"} agg={count ? "count" : props.agg}
    seriesBy={split || undefined} limit={undefined} sort={undefined} controls={controls} settings={settings} />;
}

function ChartView({ doc, chart, seriesBy, x, y, agg, bucket, filter, sort, limit, title, controls, settings }:
  ViewProps & { controls: React.ReactNode; settings?: React.ReactNode }) {
  const [showData, setShowData] = useState(false);
  const filterKey = JSON.stringify(filter ?? null);

  const result = useMemo((): { ok: true; value: ChartComputation } | { ok: false; error: unknown } => {
    try {
      const parsedFilter = JSON.parse(filterKey) as Filter[] | null;
      return { ok: true, value: computeChart(doc, { chart, seriesBy, x, y, agg, bucket, filter: parsedFilter ?? undefined, sort, limit }) };
    } catch (error) {
      return { ok: false, error };
    }
  }, [doc, chart, seriesBy, x, y, agg, bucket, filterKey, sort, limit]);

  const fallbackControls = <><div className="oui-chart-switch">{controls}</div>{settings}</>;
  if (!result.ok) return <div className="oui-analytics-card">{fallbackControls}<AnalysisFailure error={result.error} fileName={doc.name} /></div>;
  const c = result.value;

  const axes = { x: columnLabel(x), y: columnLabel(y ?? "Count"), group: seriesBy && columnLabel(seriesBy) };
  const heading =
    title?.trim() ||
    (c.kind === "scatter" ? `${axes.y} vs ${axes.x}` : `${AGG_WORD[c.agg]}${y && c.agg !== "count" ? ` of ${axes.y}` : ""} by ${axes.x}${c.bucket ? ` (${c.bucket})` : ""}`);

  // Nothing in the file matches: say so instead of drawing an empty or invented chart.
  if (c.points.length === 0) {
    return (
      <div className="oui-analytics-card">{fallbackControls}<EmptyState
        title={`${heading}: unavailable`}
        description={`No rows in ${doc.name} match this view (${plural(c.totalRows, "row")} checked).`}
      /></div>
    );
  }

  const caption = [
    (c.usedRows === c.totalRows ? "" : c.usedRows.toLocaleString() + " of ") + plural(c.totalRows, "row"),
    c.skipped ? plural(c.skipped, "value") + " skipped" : "",
    doc.name,
  ].filter(Boolean).join(" · ");

  return (
    <div className="oui-analytics-card oui-chart-panel">
      {c.kind === "scatter" ? (
        <ChartRenderer
          type="scatter"
          title={heading}
          controls={controls}
          settings={settings}
          axes={axes}
          data={c.points.map((p) => ({ x: p.x, y: p.y, group: p.group, label: `row ${p.row}` }))}
          valueFormat={(v) => formatNumber(v)}
        />
      ) : (
        <ChartRenderer
          type={c.chart}
          straight={!!settings}
          heatData={() => {
            // Keep existing series. Otherwise compare the visible categories over time,
            // or split an existing timeline by a low-cardinality dimension.
            if (c.groups || !doc.csv) return;
            const columns = doc.csv.info;
            const timed = !!c.bucket || /^(year|month|quarter|qtr)([ _-]?id)?$/i.test(x);
            const date = columns.find(col => col.type === "date");
            const dimension = columns.find(col => col.type === "category" && col.name !== x && col.name !== y && col.distinct >= 2 && col.distinct <= 8);
            const timeline = timed ? x : date?.name;
            const split = timed ? dimension?.name : x;
            if (!timeline || !split || timeline === split || (!timed && c.points.length > 24)) return;
            try {
              const trend = computeChart(doc, { chart: "line", x: timeline, y, agg: c.agg, filter, seriesBy: split, bucket: timed ? bucket : "month" });
              if (trend.kind !== "points" || !trend.groups) return;
              const visible = new Set(c.points.map(point => point.label));
              const groups = trend.groups.filter(group => timed || visible.has(group.name));
              if (!timed && groups.length !== visible.size) return;
              const labels = trend.points.map(point => point.label).filter(label => !timed || visible.has(label));
              if (labels.length < 2 || groups.length < 2) return;
              return {
                labels, axes: { x: columnLabel(timeline), y: axes.y, group: columnLabel(split) },
                series: groups.map(group => {
                  const values = new Map(group.points.map(point => [point.label, point.value]));
                  return { name: group.name, values: labels.map(label => values.get(label) ?? null) };
                }),
              };
            } catch {
              // The extra dimension can exceed the series limit. Keep the source plot.
              return;
            }
          }}
          series={c.groups?.map(group => {
            const values = new Map(group.points.map(p => [p.label, p.value]));
            return { name: group.name, values: c.points.map(p => values.get(p.label) ?? null) };
          })}
          title={heading}
          controls={controls}
          settings={settings}
          axes={axes}
          data={c.points.map((p) => ({ label: p.label, value: p.value }))}
          allowShare={c.agg === "sum" || c.agg === "count"}
          total={c.agg === "sum" || c.agg === "count" ? c.points.reduce((sum, point) => sum + point.value, 0) : undefined}
          valueFormat={(v) => formatNumber(v)}
        />
      )}
      <div className="oui-chart-source">
        <Caption>
          {caption}
          {c.kind === "scatter" && c.truncated ? ` · first ${c.points.length.toLocaleString()} points shown` : ""}
        </Caption>
        <ToggleLink open={showData} onClick={() => setShowData((v) => !v)}>
          {showData ? "Hide data" : "Show data"}
        </ToggleLink>
        <RemoveFileLink fileId={doc.id} name={doc.name} />
      </div>
      {showData &&
        (c.kind === "scatter" ? (
          <DataTable
            columns={[
              ...(seriesBy ? [{ key: "group", label: seriesBy }] : []),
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
              ...(c.groups ? [{ key: "group", label: seriesBy! }] : []),
              { key: "value", label: c.agg === "count" ? "Count" : [AGG_WORD[c.agg], y].filter(Boolean).join(" "), align: "right", format: (v) => formatNumber(v as number) },
              { key: "rows", label: "Source rows", format: (v) => formatRowRefs(v as number[]) },
            ]}
            rows={c.groups ? c.groups.flatMap(g => g.points.map(p => ({ ...p, group: g.name }))) : c.points.map(p => ({ ...p }))}
          />
        ))}
    </div>
  );
}

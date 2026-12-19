"use client";

import { useState, type ReactNode } from "react";
import { ScatterPlot } from "./scatter-plot";
import { ComparisonPlot, type PlotSeries } from "./comparison-plot";
import { CHART_PALETTE, color } from "./tokens";

export type ChartType = "heatmap" | "flow" | "dots" | "bar" | "line" | "pie" | "donut" | "scatter";
export interface ChartDatum {
  label: string;
  value: number;
  x?: number;
}
export interface ScatterDatum {
  x: number;
  y: number;
  group?: string;
  label?: string;
}

export interface ChartRendererProps {
  type: ChartType;
  axes?: { x: string; y: string; group?: string };
  controls?: ReactNode;
  settings?: ReactNode;
  straight?: boolean;
  series?: PlotSeries[];
  heatData?: () => { labels: string[]; series: PlotSeries[]; axes: ChartRendererProps["axes"] } | undefined;
  data: ChartDatum[] | ScatterDatum[];
  title?: string;
  valueFormat?: (value: number) => string;
  height?: number;
  allowShare?: boolean;
  total?: number;
}

const W = 640;
function finite(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

function Empty({ title, height }: { title?: string; height: number }) {
  return (
    <div
      role="img"
      aria-label={`${title ?? "Chart"}: no data`}
      style={{
        height: Math.min(height, 120),
        display: "grid",
        placeItems: "center",
        fontSize: 12.5,
        color: color.muted,
        border: `1px dashed ${color.divider}`,
        borderRadius: 12,
      }}
    >
      No data to chart
    </div>
  );
}

function arcPath(cx: number, cy: number, r: number, inner: number, a0: number, a1: number): string {
  const p = (radius: number, a: number) => [cx + radius * Math.sin(a), cy - radius * Math.cos(a)];
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = p(r, a0);
  const [x1, y1] = p(r, a1);
  if (inner <= 0) return `M${cx},${cy}L${x0},${y0}A${r},${r} 0 ${large} 1 ${x1},${y1}Z`;
  const [ix1, iy1] = p(inner, a1);
  const [ix0, iy0] = p(inner, a0);
  return `M${x0},${y0}A${r},${r} 0 ${large} 1 ${x1},${y1}L${ix1},${iy1}A${inner},${inner} 0 ${large} 0 ${ix0},${iy0}Z`;
}

export function ChartRenderer({ type: initialType, series, heatData, data, controls, settings, straight, axes, title, valueFormat, height = 300, allowShare = true, total }: ChartRendererProps) {
  const [view, setView] = useState<Exclude<ChartType, "bar" | "scatter"> | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const [detail, setDetail] = useState("");
  const safeView = view === "donut" && (series || !allowShare) ? null : view;
  const type = initialType === "scatter" ? initialType : safeView ?? (initialType === "bar" ? "flow" : initialType);
  const interaction = (index: number, label: string) => ({
    tabIndex: 0,
    "aria-label": label,
    onPointerEnter: () => { setActive(index); setDetail(label); },
    onPointerLeave: () => { setActive(null); setDetail(""); },
    onFocus: () => { setActive(index); setDetail(label); },
    onBlur: () => { setActive(null); setDetail(""); },
  });
  const fmt = valueFormat ?? ((v: number) => v.toLocaleString());
  const H = Math.max(140, Math.floor(height));
  const list = (Array.isArray(data) ? data : []) as Array<Partial<ChartDatum & ScatterDatum>>;
  const name = title?.trim() || "Chart";
  let body: ReactNode = null;
  let summary = "";
  let legend: ReactNode = null;
  let plot: ReactNode = null;
  let shareAvailable = false;
  let insight: ReactNode = null;

  if (type === "scatter") {
    const pts = list
      .filter((d) => finite(d?.x) && finite(d?.y))
      .map((d) => ({ group: d.group, x: d.x as number, y: d.y as number, label: typeof d.label === "string" ? d.label : "" }));
    if (pts.length === 0) return <Empty title={title} height={H} />;
    insight = <><strong>{pts.length.toLocaleString()}</strong> observations</>;
    plot = <ScatterPlot points={pts} axes={axes} fmt={fmt} />;
  } else {
    const rows = list.filter(d => finite(d?.value)).map(d => ({ label: String(d.label ?? ""), value: d.value! }));
    const labels = series ? list.map(d => String(d.label ?? "")) : rows.map(r => r.label);
    const lines = series ?? [{ name: title || "Value", values: rows.map(r => r.value) }];
    if (!labels.length) return <Empty title={title} height={H} />;
    shareAvailable = !series && allowShare && rows.every(d => d.value >= 0) && rows.some(d => d.value > 0);
    const peak = rows.length ? rows.reduce((a,b) => b.value > a.value ? b : a) : null;
    insight = series ? lines.length + " series · " + labels.length + " groups"
      : peak && <><strong>{peak.label}</strong> leads at <strong className="oui-chart-figure">{fmt(peak.value)}</strong></>;
    if (type === "pie" || type === "donut") {
      const slices = rows.filter((r) => r.value > 0);
      const total = slices.reduce((s, r) => s + r.value, 0);
      if (slices.length === 0 || total <= 0) return <Empty title={title} height={H} />;
      const skipped = rows.length - slices.length;
      const r = Math.min(H - 28, 260) / 2;
      const cx = 150;
      const cy = H / 2;
      const inner = type === "donut" ? r * 0.74 : 0;
      const selected = slices[active ?? -1] ?? peak!;
      const shareText = (value: number) => (value / total * 100).toLocaleString(undefined, { maximumFractionDigits: 1 }) + "%";
      insight = <><strong>{selected.label}</strong> accounts for <strong className="oui-chart-figure">{fmt(selected.value)}</strong> of {fmt(total)}</>;
      const starts = slices.reduce<number[]>(
        (acc, s, i) => [...acc, (i === 0 ? 0 : acc[i - 1]) + (i === 0 ? 0 : (slices[i - 1].value / total) * Math.PI * 2)],
        [],
      );
      summary = `${name}: ${slices.length} slices totalling ${fmt(total)}. ${slices
        .slice(0, 5)
        .map((s) => `${s.label} ${Math.round((s.value / total) * 100)}%`)
        .join(", ")}${skipped > 0 ? `. ${skipped} zero or negative values not shown` : ""}`;
      legend = <div className="oui-chart-legend">{slices.map((slice, index) => (
        <button key={index} type="button" {...interaction(index, slice.label + " · " + fmt(slice.value))} onClick={() => {setActive(index);setDetail(slice.label + " · " + fmt(slice.value));}}>
          <span style={{ background: CHART_PALETTE[index % CHART_PALETTE.length] }} className="oui-chart-swatch" />
          <span>{slice.label}</span>
          <strong>{shareText(slice.value)}</strong>
        </button>
      ))}</div>;
      body = (
        <>
          {slices.map((s, i) => {
            const share = s.value / total;
            const a0 = starts[i];
            const a1 = a0 + share * Math.PI * 2;
            const fill = CHART_PALETTE[i % CHART_PALETTE.length];
            const tip = `${s.label}: ${fmt(s.value)} (${(share * 100).toFixed(1)}%)`;
            if (slices.length === 1) {
              return (
                <g key={i} {...interaction(i, tip)}>
                  <circle cx={cx} cy={cy} r={r} fill={fill}>
                    <title>{tip}</title>
                  </circle>
                  {inner > 0 && <circle cx={cx} cy={cy} r={inner} fill="#ffffff" />}
                </g>
              );
            }
            return (
              <path className="oui-chart-mark" {...interaction(i, tip)} opacity={active === null || active === i ? 1 : .45} key={i} d={arcPath(cx, cy, r, inner, a0, a1)} fill={fill} stroke="#ffffff" strokeWidth={1.5}>
                <title>{tip}</title>
              </path>
            );
          })}
          {inner > 0 && (
            <text x={cx} y={cy} textAnchor="middle" dy="0.32em" style={{ fontSize: 36, fontWeight: 650 }} fill="#111111">
              {shareText(selected.value)}
            </text>
          )}
        </>
      );
    } else {
      const comparison = type === "heatmap" ? heatData?.() : undefined;
      plot = <ComparisonPlot key={type} mode={type} straight={straight && type === "line"} axes={comparison?.axes ?? axes} labels={comparison?.labels ?? labels} series={comparison?.series ?? lines} fmt={fmt} height={H} />;
    }
  }

  const modes: [Exclude<ChartType, "bar" | "scatter">, string][] = [
    ["flow", "Flow"], ["line", "Lines"], ["dots", "Dots"], ["heatmap", "Heat"],
  ];
  if (shareAvailable) modes.push(["donut", "Share"]);
  return (
    <figure className="oui-chart" aria-label={name} style={{ margin: 0, minWidth: 0 }}>
      <div className="oui-chart-header">
        <figcaption>{title ?? name}</figcaption>
        {(initialType !== "scatter" || controls) && <div className="oui-chart-switch" role="group" aria-label="Chart style">
          {initialType !== "scatter" && !settings && modes.map(([mode, label]) => (
            <button type="button" key={mode} aria-pressed={type === mode || (type === "pie" && mode === "donut")}
              onClick={() => { setView(mode); setActive(null); setDetail(""); }}>{label}</button>
          ))}
          {controls}
        </div>}
      </div>
      {settings}
      <div className="oui-chart-readout" aria-live="polite">
        {detail && !legend && type !== "scatter" ? <strong>{detail}</strong> : insight ?? summary}
      </div>
      <div className={legend ? "oui-pie-layout" : type === "flow" ? "oui-flow-layout" : "oui-plot-layout"}>
      {plot ?? (
      <svg
        role="img"
        aria-label={summary}
        viewBox={`0 0 ${legend ? 300 : W} ${H}`}
        preserveAspectRatio="xMidYMid meet"
        style={{ width: "100%", height: "auto", display: "block", overflow: "visible" }}
      >
        {body}
      </svg>)}
      {legend}
      </div>
      {total !== undefined && !legend && <div className="oui-chart-total"><span>Total shown</span><strong>{fmt(total)}</strong></div>}
    </figure>
  );
}

export default ChartRenderer;

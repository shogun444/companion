"use client";

// Pure inline-SVG charts. Responsive through viewBox; tooltips use <title>.
// The caller prepares data (for example grouping a long tail into "Other");
// this component only renders, capping bars at MAX_BARS.

import type { ReactNode } from "react";
import { formatTick, linearScale, niceTicks, truncateLabel } from "./chart-math";
import { CHART_PALETTE, color } from "./tokens";

export type ChartType = "bar" | "line" | "pie" | "donut" | "scatter";
export interface ChartDatum {
  label: string;
  value: number;
  x?: number;
}
export interface ScatterDatum {
  x: number;
  y: number;
  label?: string;
}

export interface ChartRendererProps {
  type: ChartType;
  data: ChartDatum[] | ScatterDatum[];
  title?: string;
  valueFormat?: (value: number) => string;
  height?: number;
}

export const MAX_BARS = 30;
const W = 640;
const M = { top: 14, right: 16, bottom: 44, left: 52 };

const axisText = { fontSize: 11, fill: "#6b6b70" } as const;

function finite(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

function YAxis({ ticks, y, x0, x1, fmt }: { ticks: number[]; y: (v: number) => number; x0: number; x1: number; fmt: (v: number) => string }) {
  return (
    <g>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={x0} x2={x1} y1={y(t)} y2={y(t)} stroke={t === 0 ? "#d4d4d8" : "#eeeeec"} strokeWidth={1} />
          <text x={x0 - 8} y={y(t)} dy="0.32em" textAnchor="end" {...axisText}>
            {fmt(t)}
          </text>
        </g>
      ))}
    </g>
  );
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

export function ChartRenderer({ type, data, title, valueFormat, height = 260 }: ChartRendererProps) {
  const fmt = valueFormat ?? ((v: number) => v.toLocaleString());
  const H = Math.max(140, Math.floor(height));
  const list = (Array.isArray(data) ? data : []) as Array<Partial<ChartDatum & ScatterDatum>>;
  const name = title ?? `${type} chart`;
  let body: ReactNode = null;
  let summary = "";

  if (type === "scatter") {
    const pts = list
      .filter((d) => finite(d?.x) && finite(d?.y))
      .map((d) => ({ x: d.x as number, y: d.y as number, label: typeof d.label === "string" ? d.label : "" }));
    if (pts.length === 0) return <Empty title={title} height={H} />;
    const xs = niceTicks(Math.min(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.x)));
    const ys = niceTicks(Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.y)));
    const x = linearScale(xs.min, xs.max, M.left, W - M.right);
    const y = linearScale(ys.min, ys.max, H - M.bottom, M.top);
    summary = `${name}: ${pts.length} points, x from ${formatTick(xs.min)} to ${formatTick(xs.max)}, y from ${fmt(Math.min(...pts.map((p) => p.y)))} to ${fmt(Math.max(...pts.map((p) => p.y)))}`;
    body = (
      <>
        <YAxis ticks={ys.ticks} y={y} x0={M.left} x1={W - M.right} fmt={(v) => (valueFormat ? fmt(v) : formatTick(v))} />
        {xs.ticks.map((t) => (
          <text key={t} x={x(t)} y={H - M.bottom + 18} textAnchor="middle" {...axisText}>
            {formatTick(t)}
          </text>
        ))}
        {pts.map((p, i) => (
          <circle key={i} cx={x(p.x)} cy={y(p.y)} r={4.5} fill={CHART_PALETTE[0]} fillOpacity={0.75} stroke="#ffffff" strokeWidth={1}>
            <title>{`${p.label ? `${p.label}: ` : ""}x ${p.x.toLocaleString()}, y ${fmt(p.y)}`}</title>
          </circle>
        ))}
      </>
    );
  } else {
    const rows = list
      .filter((d) => finite(d?.value))
      .map((d) => ({ label: typeof d.label === "string" ? d.label : String(d.label ?? ""), value: d.value as number, x: d.x }));
    if (rows.length === 0) return <Empty title={title} height={H} />;

    if (type === "pie" || type === "donut") {
      const slices = rows.filter((r) => r.value > 0);
      const total = slices.reduce((s, r) => s + r.value, 0);
      if (slices.length === 0 || total <= 0) return <Empty title={title} height={H} />;
      const skipped = rows.length - slices.length;
      const r = Math.min(H - 24, 300) / 2;
      const cx = M.left + r - 20;
      const cy = H / 2;
      const inner = type === "donut" ? r * 0.58 : 0;
      const starts = slices.reduce<number[]>(
        (acc, s, i) => [...acc, (i === 0 ? 0 : acc[i - 1]) + (i === 0 ? 0 : (slices[i - 1].value / total) * Math.PI * 2)],
        [],
      );
      summary = `${name}: ${slices.length} slices totalling ${fmt(total)}. ${slices
        .slice(0, 5)
        .map((s) => `${s.label} ${Math.round((s.value / total) * 100)}%`)
        .join(", ")}${skipped > 0 ? `. ${skipped} zero or negative values not shown` : ""}`;
      const legendX = cx + r + 28;
      const legendRows = Math.max(1, Math.floor((H - 16) / 20));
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
                <g key={i}>
                  <circle cx={cx} cy={cy} r={r} fill={fill}>
                    <title>{tip}</title>
                  </circle>
                  {inner > 0 && <circle cx={cx} cy={cy} r={inner} fill="#ffffff" />}
                </g>
              );
            }
            return (
              <path key={i} d={arcPath(cx, cy, r, inner, a0, a1)} fill={fill} stroke="#ffffff" strokeWidth={1.5}>
                <title>{tip}</title>
              </path>
            );
          })}
          {inner > 0 && (
            <text x={cx} y={cy} textAnchor="middle" dy="0.32em" style={{ fontSize: 15, fontWeight: 650 }} fill="#111111">
              {fmt(total)}
            </text>
          )}
          {slices.slice(0, legendRows).map((s, i) => (
            <g key={`l-${i}`} transform={`translate(${legendX}, ${16 + i * 20})`}>
              <rect width={10} height={10} rx={2} y={-5} fill={CHART_PALETTE[i % CHART_PALETTE.length]} />
              <text x={16} dy="0.32em" style={{ fontSize: 12 }} fill="#27272a">
                <title>{s.label}</title>
                {`${truncateLabel(s.label, 24)} · ${Math.round((s.value / total) * 100)}%`}
              </text>
            </g>
          ))}
        </>
      );
    } else if (type === "line") {
      const useX = rows.every((r) => finite(r.x));
      const pts = rows.map((r, i) => ({ ...r, px: useX ? (r.x as number) : i }));
      const lo = Math.min(...pts.map((p) => p.value));
      const hi = Math.max(...pts.map((p) => p.value));
      const ys = niceTicks(Math.min(lo, hi >= 0 && lo >= 0 ? 0 : lo), hi);
      const xMin = Math.min(...pts.map((p) => p.px));
      const xMax = Math.max(...pts.map((p) => p.px));
      const x = linearScale(xMin, xMax, M.left + 8, W - M.right - 8);
      const y = linearScale(ys.min, ys.max, H - M.bottom, M.top);
      const d = pts.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.px)},${y(p.value)}`).join("");
      const every = Math.max(1, Math.ceil(pts.length / 8));
      summary = `${name}: ${pts.length} points from ${pts[0].label} to ${pts[pts.length - 1].label}, low ${fmt(lo)}, high ${fmt(hi)}`;
      body = (
        <>
          <YAxis ticks={ys.ticks} y={y} x0={M.left} x1={W - M.right} fmt={(v) => (valueFormat ? fmt(v) : formatTick(v))} />
          {pts.length > 1 && <path d={d} fill="none" stroke={CHART_PALETTE[0]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
          {pts.map((p, i) => (
            <g key={i}>
              <circle cx={x(p.px)} cy={y(p.value)} r={pts.length > 40 ? 2 : 3.5} fill={CHART_PALETTE[0]} stroke="#ffffff" strokeWidth={1}>
                <title>{`${p.label}: ${fmt(p.value)}`}</title>
              </circle>
              {(i % every === 0 || i === pts.length - 1) && (
                <text x={x(p.px)} y={H - M.bottom + 18} textAnchor="middle" {...axisText}>
                  <title>{p.label}</title>
                  {truncateLabel(p.label, 10)}
                </text>
              )}
            </g>
          ))}
        </>
      );
    } else {
      const bars = rows.slice(0, MAX_BARS);
      const lo = Math.min(0, ...bars.map((b) => b.value));
      const hi = Math.max(0, ...bars.map((b) => b.value));
      const ys = niceTicks(lo, hi);
      const y = linearScale(ys.min, ys.max, H - M.bottom, M.top);
      const plotW = W - M.left - M.right;
      const band = plotW / bars.length;
      const barW = Math.max(2, Math.min(48, band * 0.68));
      const rotate = bars.length > 8;
      const maxChars = rotate ? 12 : Math.max(3, Math.floor(band / 7));
      summary = `${name}: ${bars.length} bars${rows.length > bars.length ? ` (first ${MAX_BARS} of ${rows.length})` : ""}. Highest ${bars.reduce((a, b) => (b.value > a.value ? b : a)).label} at ${fmt(hi)}`;
      body = (
        <>
          <YAxis ticks={ys.ticks} y={y} x0={M.left} x1={W - M.right} fmt={(v) => (valueFormat ? fmt(v) : formatTick(v))} />
          {bars.map((b, i) => {
            const cx = M.left + band * i + band / 2;
            const top = y(Math.max(0, b.value));
            const h = Math.max(b.value === 0 ? 0 : 1, Math.abs(y(b.value) - y(0)));
            const ly = H - M.bottom + 14;
            return (
              <g key={i}>
                <rect x={cx - barW / 2} y={top} width={barW} height={h} rx={Math.min(4, barW / 4)} fill={b.value < 0 ? "#94a3b8" : CHART_PALETTE[0]}>
                  <title>{`${b.label}: ${fmt(b.value)}`}</title>
                </rect>
                <text
                  x={cx}
                  y={ly}
                  textAnchor={rotate ? "end" : "middle"}
                  transform={rotate ? `rotate(-40 ${cx} ${ly})` : undefined}
                  {...axisText}
                >
                  <title>{b.label}</title>
                  {truncateLabel(b.label, maxChars)}
                </text>
              </g>
            );
          })}
        </>
      );
    }
  }

  return (
    <figure style={{ margin: 0, display: "grid", gap: 6, minWidth: 0 }}>
      {title && <figcaption style={{ fontSize: 13, fontWeight: 650, color: color.text }}>{title}</figcaption>}
      <svg
        role="img"
        aria-label={summary}
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid meet"
        style={{ width: "100%", height: "auto", display: "block", overflow: "visible" }}
      >
        {body}
      </svg>
    </figure>
  );
}

export default ChartRenderer;

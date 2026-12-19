"use client";

import { useState } from "react";
import { formatTick, linearScale, niceTicks } from "./chart-math";
import type { ChartRendererProps, ScatterDatum } from "./chart-renderer";
import { inks } from "./comparison-plot";

export function ScatterPlot({ points, axes, fmt }: {
  points: ScatterDatum[];
  axes?: ChartRendererProps["axes"];
  fmt: (value: number) => string;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const [group, setGroup] = useState<string | null>(null);
  const groups = Array.from(new Set(points.map(p => p.group ?? "")));
  const colors = new Map(groups.map((name, i) => [name, inks[i % inks.length]]));
  const xs = niceTicks(Math.min(...points.map(p => p.x)), Math.max(...points.map(p => p.x)), 6);
  const ys = niceTicks(Math.min(...points.map(p => p.y)), Math.max(...points.map(p => p.y)));
  const x = linearScale(xs.min, xs.max, 0, 100);
  const y = linearScale(ys.min, ys.max, 100, 0);
  const current = selected == null ? undefined : points[selected];
  const xLabel = axes?.x || "X";
  const yLabel = axes?.y || "Y";
  const activeGroup = groups.includes(group ?? "") ? group : null;
  return <div className="oui-series-layout">
    <div className="oui-scatter">
      <strong>{yLabel}</strong>
      <div className="oui-scatter-plane" role="slider" tabIndex={0} aria-label="Inspect data points"
        aria-valuemin={1} aria-valuemax={points.length} aria-valuenow={(selected ?? 0)+1}
        aria-valuetext={current && [current.group, current.label, xLabel, fmt(current.x), yLabel, fmt(current.y)].join(" ")}
        onFocus={() => setSelected(0)} onBlur={() => setSelected(null)}
        onKeyDown={event => {
          if (event.key === "Escape") setSelected(null);
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          setSelected(Math.min(points.length-1, Math.max(0, (selected ?? 0) + (event.key === "ArrowRight" ? 1 : -1))));
        }} onPointerLeave={event => { if (event.pointerType !== "touch") setSelected(null); }}>
        {ys.ticks.map(t => <div key={t} className="oui-trend-tick" style={{ top: y(t)+"%" }}><span>{formatTick(t)}</span></div>)}
        {xs.ticks.map(t => <div key={t} className="oui-scatter-grid" style={{ left: x(t)+"%" }}><span>{formatTick(t)}</span></div>)}
        <svg width="100%" height="100%" aria-hidden="true">
          {points.map((point, i) => {
            const muted = activeGroup !== null && point.group !== activeGroup;
            return <circle key={i} className="oui-scatter-dot" cx={x(point.x)+"%"} cy={y(point.y)+"%"}
              r={selected === i ? 6 : points.length > 400 ? 3.6 : 4.8}
              fill={colors.get(point.group ?? "")} opacity={muted ? .07 : .82}
              style={{ animationDelay: (i % 32)*10+"ms", pointerEvents: muted ? "none" : "auto" }}
              onPointerEnter={() => setSelected(i)} onClick={() => setSelected(i)} />;
          })}
        </svg>
        {current && <div className="oui-trend-tip" style={{
          ...(x(current.x) > 50 ? { right: 102-x(current.x)+"%" } : { left: x(current.x)+2+"%" }),
          top: y(current.y) > 50 ? "8%" : "52%",
        }}>
          <strong>{[current.group, current.label].filter(Boolean).join(" · ")}</strong>
          <div>{xLabel}<b>{fmt(current.x)}</b></div>
          <div>{yLabel}<b>{fmt(current.y)}</b></div>
        </div>}
      </div>
      <strong>{xLabel}</strong>
    </div>
    {groups.some(Boolean) && <div className="oui-trend-key">
      <strong>{axes?.group || "Group"}</strong>
      {groups.map(name => <button key={name} type="button" aria-pressed={activeGroup === name}
        onClick={() => { setSelected(null); setGroup(activeGroup === name ? null : name); }}>
        <i style={{ background: colors.get(name) }}/>{name || "Unspecified"}
      </button>)}
    </div>}
  </div>;
}

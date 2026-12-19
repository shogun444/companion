"use client";

import { useState, type PointerEvent } from "react";
import { formatTick, linearScale, niceTicks } from "./chart-math";

export interface PlotSeries {
  name: string;
  values: (number | null)[];
}

export const inks = ["#6255e8", "#009a82", "#e89413", "#e34670", "#2287ca", "#9656cb", "#b65735", "#41835a"];
const neon = ["#a99aff", "#42dcb5", "#ffc352", "#ff758d", "#56caff", "#e792ff", "#ff9260", "#b2d96b"];

type PlotProps = {
  mode: "flow" | "line" | "heatmap" | "dots";
  labels: string[];
  series: PlotSeries[];
  fmt: (v: number) => string;
  height: number;
  straight?: boolean;
  axes?: { x: string; y: string; group?: string };
};

// Horizontal tangents keep each segment inside the two measured endpoints.
// A missing observation starts a fresh segment instead of falling to zero.
function pathFor(values: PlotSeries["values"], x: (i: number) => number, y: (v: number) => number, straight = false) {
  return values.map((v, i) => {
    if (v === null) return "";
    const prev = values[i - 1];
    if (prev == null) return "M" + x(i) + "," + y(v);
    if (straight) return "L" + x(i) + "," + y(v);
    const mid = (x(i - 1) + x(i)) / 2;
    return "C" + [mid, y(prev), mid, y(v), x(i), y(v)].join(",");
  }).join("");
}

export function ComparisonPlot({ mode, labels, series, fmt, height, straight, axes }: PlotProps) {
  const [hover, setHover] = useState<number | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const [page, setPage] = useState(0);
  const flow = mode === "flow";
  const single = series.length === 1;
  const values = series.flatMap(s => s.values).filter((v): v is number => v !== null && Number.isFinite(v));
  if (!values.length) return <div>No observations</div>;
  const low = values.reduce((a,b) => Math.min(a,b));
  const high = values.reduce((a,b) => Math.max(a,b));
  const scale = niceTicks(low, high);
  const y = linearScale(scale.min, scale.max, 94, 6);
  const x = linearScale(0, labels.length - 1, 0, 100);
  const valueText = (v: number | null) => v == null ? "—" : fmt(v);
  // A shared zero line keeps the dot fields comparable, including signed values.
  if (mode === "dots" && single) {
    const min = Math.min(0, low);
    const max = Math.max(0, high);
    const span = max - min || 1;
    const zero = max / span * 100;
    const selected = hover ?? focus ?? series[0].values.indexOf(high);
    return (
      <div className="oui-dot-scroll">
        <div className="oui-dot-grid" style={{ gridTemplateColumns: "repeat(" + labels.length + ", minmax(118px, 1fr))" }}>
          {labels.map((label, i) => {
            const value = series[0].values[i];
            const magnitude = Math.abs(value ?? 0) / span * 100;
            return (
              <button type="button" key={i} aria-pressed={selected === i}
                onPointerEnter={event => { if (event.pointerType === "mouse") setHover(i); }}
                onPointerLeave={() => setHover(null)}
                onClick={() => setFocus(i)} onFocus={() => setFocus(i)}>
                <span>{label}</span>
                <strong>{valueText(value)}</strong>
                <span className="oui-dot-field" aria-hidden="true">
                  {value != null && value !== 0 && <span style={{
                    top: (value > 0 ? zero - magnitude : zero) + "%",
                    height: magnitude + "%",
                    transformOrigin: value > 0 ? "bottom" : "top",
                    animationDelay: Math.min(i, 10) * 55 + "ms",
                  }} />}
                  {min < 0 && max > 0 && <i style={{ top: zero + "%" }} />}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }
  if (flow) {
    // One column of values fans out to ranked labels. A series uses its last
    // observed value, explicitly dated when the final period is missing.
    const endpoints = single
      ? labels.map((name, i) => ({ name, value: series[0].values[i], index: i, history: null, ink: neon[i % neon.length] }))
      : series.map((s, i) => {
          const index = s.values.findLastIndex(v => v != null);
          return { name: s.name, value: s.values[index], index, history: s.values, ink: neon[i % neon.length] };
        });
    const ordered = endpoints.filter(p => p.value != null).sort((a,b) => b.value! - a.value!);
    const offset = Math.min(page, Math.floor((ordered.length - 1) / 8)) * 8;
    const shown = ordered.slice(offset, offset + 8);
    const h = Math.max(168, shown.length * 54);
    const time = linearScale(0, labels.length - 1, 0, 285);
    return <div className="oui-flow" onMouseLeave={() => setFocus(null)}>
      <div className="oui-flow-body" style={{ height: h }}>
        <div className="oui-flow-plot">
          {scale.ticks.map(t => <span key={t} style={{ top: y(t) + "%" }}>{formatTick(t)}</span>)}
          <svg viewBox="0 0 400 100" preserveAspectRatio="none" aria-hidden="true">
            {[0,100,200,300].map(n => <path key={n} d={"M" + n + " 0v100"} stroke="#ffffff19" strokeDasharray="2 4" vectorEffect="non-scaling-stroke"/>)}
            {shown.map((p,i) => {
              const from = y(p.value!);
              const to = 100 * (i + .5) / shown.length;
              const start = p.history ? time(p.index) : 0;
              const history = p.history ? pathFor(p.history, time, y) : "M0," + from;
              return <path className="oui-trace" key={offset + i} fill="none"
                stroke={p.ink} strokeWidth={focus === i ? 3.5 : 2} vectorEffect="non-scaling-stroke"
                style={{ animationDelay: i * 75 + "ms", opacity: focus == null || focus === i ? 1 : .18 }}
                d={history + " C" + (start + (400-start)*.44) + "," + from + " " + (start + (400-start)*.56) + "," + to + " 400," + to}/>;
            })}
          </svg>
          {shown.map((p,i) => <i key={i} style={{ top: y(p.value!) + "%", left: "calc(" + (p.history ? time(p.index)/4 : 0) + "% - 4px)", background: p.ink }}/>)}
        </div>
        <div className="oui-flow-list">
          {shown.map((p,i) => <button type="button" key={offset+i} style={{ animationDelay: i*65 + "ms" }}
            title={[p.name, !single && labels[p.index], valueText(p.value)].filter(Boolean).join(" · ")} aria-pressed={focus === i}
            onMouseEnter={() => setFocus(i)} onFocus={() => setFocus(i)} onBlur={() => setFocus(null)} onClick={() => setFocus(i)}>
            <i style={{ background: p.ink }}/>
            <span>{p.name}{!single && " · " + labels[p.index]}</span><strong>{valueText(p.value)}</strong>
          </button>)}
        </div>
      </div>
      {!single && <div className="oui-flow-range">{labels[0]} – {labels[labels.length - 1]} · Ranked by last observation</div>}
      {ordered.length > 8 && <div className="oui-pager">
        <button type="button" disabled={!offset} onClick={() => setPage(offset/8-1)}>Previous</button>
        {offset+1}–{offset+shown.length} of {ordered.length}
        <button type="button" disabled={offset+8 >= ordered.length} onClick={() => setPage(offset/8+1)}>Next</button>
      </div>}
    </div>;
  }

  const selected = hover != null && hover < labels.length ? hover : null;
  const last = labels.length - 1;
  const tickCount = Math.min(labels.length, labels.length <= 6 ? 6 : 5);
  const ticks = new Set(Array.from({ length: tickCount }, (_, i) => Math.round(i * last / Math.max(1, tickCount - 1))));
  function inspect(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    setHover(Math.min(last, Math.max(0, Math.round((event.clientX - rect.left) / rect.width * last))));
  }
  const heat = mode === "heatmap";
  const angular = straight || heat;
  const palette = heat ? ["#c44364", "#ff8174", "#78bdcc", "#78bdf8", "#6d84a6", "#cc902a", "#239885", "#9060bd"] : inks;
  return <div className="oui-trends" data-angular={angular} data-heat={heat}>
    <div className="oui-series-layout">
    {(!single || heat) && <div className="oui-trend-key">{axes?.group && <strong>{axes.group}</strong>}{series.map((s,i) =>
      <button key={i} type="button" aria-pressed={focus === i} onClick={() => setFocus(focus === i ? null : i)}>
        <i style={{ background: palette[i % palette.length] }}/>{s.name}
      </button>)}</div>}
    <div className="oui-series-graph">
    {angular && axes && <strong>{axes.y}</strong>}
    <div className="oui-trend-plot" style={{ height: Math.min(360, Math.max(175, height * .74)) }}
      tabIndex={0} role="slider" aria-label="Inspect observations" aria-valuemin={0} aria-valuemax={last}
      aria-valuenow={selected ?? last} aria-valuetext={[labels[selected ?? last], ...series.map(s => s.name + " " + valueText(s.values[selected ?? last]))].join(", ")}
      onFocus={() => setHover(last)} onBlur={() => setHover(null)}
      onKeyDown={event => {
        if (event.key === "Escape") setHover(null);
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          setHover(Math.min(last, Math.max(0, (selected ?? last) + (event.key === "ArrowLeft" ? -1 : 1))));
        }
      }}
      onPointerDown={inspect} onPointerMove={inspect}
      onPointerLeave={event => { if (event.pointerType !== "touch") setHover(null); }}>
      {angular && labels.map((_,i) => ticks.has(i) && <div key={i} className="oui-scatter-grid" style={{ left: x(i) + "%" }}/>)}
      {scale.ticks.map(t => <div className="oui-trend-tick" key={t} style={{ top: y(t) + "%" }}><span>{formatTick(t)}</span></div>)}
      {labels.map((label,i) => ticks.has(i) &&
        <span className="oui-trend-label" title={label} key={i} style={{ maxWidth: (95 / tickCount) + "%", left: x(i) + "%", transform: i === last ? "translateX(-90%)" : i ? "translateX(-50%)" : "none" }}>{label}</span>)}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {series.map((s,i) => <g key={i} opacity={focus == null || focus === i ? 1 : .13}>
          {mode !== "dots" && <path className="oui-trace" d={pathFor(s.values,x,y,angular)} stroke={palette[i%palette.length]} vectorEffect="non-scaling-stroke"
            strokeDasharray={/^(target|goal|benchmark)$/i.test(s.name) ? "5 4" : undefined} strokeWidth={heat ? 1.65 : 2.4} fill="none" style={{ animationDelay: i*85 + "ms" }}/>}
          {s.values.map((v,j) => v != null && (mode === "dots" || j === selected || (!heat && j === last) || (s.values[j-1] == null && s.values[j+1] == null)) &&
            <path key={j} d={"M" + x(j) + "," + y(v) + "h.001"} stroke={palette[i%palette.length]} strokeLinecap="round"
              vectorEffect="non-scaling-stroke" strokeWidth={selected === j ? (heat ? 7 : 10) : 7}/>)}
        </g>)}
      </svg>
      {selected != null && <>
        <div className="oui-crosshair" style={{ left: x(selected) + "%" }}/>
        <div className="oui-trend-tip" style={x(selected) > 50 ? { right: (102-x(selected))+"%" } : { left: (2+x(selected))+"%" }}>
          <strong>{labels[selected]}</strong>
          {series.map((s,i) => <div key={i}><i style={{ background: palette[i%palette.length] }}/>{s.name}<b>{valueText(s.values[selected])}</b></div>)}
        </div>
      </>}
    </div>
    {angular && axes && <strong>{axes.x}</strong>}
    </div>
    </div>
  </div>;
}

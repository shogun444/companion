"use client";

// GitHub-style contribution grid: one column per week, one row per weekday
// (Sunday at the top), month labels above, Mon/Wed/Fri labels at the left.

import { heatmapLevel } from "./chart-math";
import { color } from "./tokens";

export interface HeatmapDay {
  date: string;
  count: number;
}

export interface ActivityHeatmapProps {
  weeks: HeatmapDay[][];
  colorLevels?: string[];
  title?: string;
  totalLabel?: string;
}

export const DEFAULT_HEATMAP_LEVELS = ["#ebedf0", "#bfdbfe", "#60a5fa", "#2563eb", "#1e3a8a"];

const CELL = 11;
const GAP = 3;
const LEFT = 30;
const TOP = 18;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAY_LABELS: Record<number, string> = { 1: "Mon", 3: "Wed", 5: "Fri" };

function parseDay(date: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(typeof date === "string" ? date : "");
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(d.getTime()) ? null : d;
}

function longDate(d: Date): string {
  return d.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function ActivityHeatmap({ weeks, colorLevels, title, totalLabel }: ActivityHeatmapProps) {
  const levels = Array.isArray(colorLevels) && colorLevels.length >= 2 ? colorLevels : DEFAULT_HEATMAP_LEVELS;
  const cols = (Array.isArray(weeks) ? weeks : []).slice(-53).map((w) => (Array.isArray(w) ? w : []));
  const days = cols.flat().filter((d) => d && typeof d.count === "number" && Number.isFinite(d.count));
  const max = days.reduce((m, d) => Math.max(m, d.count), 0);
  const total = days.reduce((s, d) => s + Math.max(0, d.count), 0);
  const active = days.filter((d) => d.count > 0).length;

  const width = LEFT + Math.max(1, cols.length) * (CELL + GAP);
  const height = TOP + 7 * (CELL + GAP);

  // Month label at the first week of each month; a label too close to the
  // next one (a partial leading month) is dropped.
  const changes: { x: number; label: string }[] = [];
  let lastMonth = -1;
  cols.forEach((week, wi) => {
    const first = week.map((d) => parseDay(d?.date)).find((d): d is Date => d !== null);
    if (!first) return;
    const month = first.getUTCMonth();
    if (month !== lastMonth) changes.push({ x: LEFT + wi * (CELL + GAP), label: MONTHS[month] });
    lastMonth = month;
  });
  const monthLabels = changes.filter((m, i) => {
    const next = changes[i + 1];
    return !next || next.x - m.x >= 3 * (CELL + GAP);
  });

  const heading = totalLabel ?? `${total.toLocaleString()} contributions`;
  const summary = `${title ? `${title}: ` : ""}${heading}${days.length > 0 ? ` over ${days.length} days, ${active} active days, busiest day ${max.toLocaleString()}` : ", no data"}`;

  return (
    <div style={{ display: "grid", gap: 8, minWidth: 0 }}>
      {(title || heading) && (
        <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
          {title && <span style={{ fontSize: 13, fontWeight: 650, color: color.text }}>{title}</span>}
          <span style={{ fontSize: 12.5, color: color.muted }}>{heading}</span>
        </div>
      )}
      <div
        tabIndex={0}
        role="img"
        aria-label={summary}
        style={{ overflowX: "auto", borderRadius: 8, outlineOffset: 2 }}
      >
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ display: "block" }} aria-hidden="true">
          {monthLabels.map((m) => (
            <text key={`${m.x}-${m.label}`} x={m.x} y={11} style={{ fontSize: 10 }} fill="#6b6b70">
              {m.label}
            </text>
          ))}
          {Object.entries(WEEKDAY_LABELS).map(([row, label]) => (
            <text key={row} x={0} y={TOP + Number(row) * (CELL + GAP) + CELL - 2} style={{ fontSize: 10 }} fill="#6b6b70">
              {label}
            </text>
          ))}
          {cols.map((week, wi) =>
            week.map((day, di) => {
              const d = parseDay(day?.date);
              const row = d ? d.getUTCDay() : di;
              const count = typeof day?.count === "number" && Number.isFinite(day.count) ? day.count : 0;
              const level = heatmapLevel(count, max, levels.length);
              const label = d ? longDate(d) : String(day?.date ?? "");
              return (
                <rect
                  key={`${wi}-${di}`}
                  x={LEFT + wi * (CELL + GAP)}
                  y={TOP + row * (CELL + GAP)}
                  width={CELL}
                  height={CELL}
                  rx={2}
                  fill={levels[level]}
                  stroke="rgba(27, 31, 35, 0.06)"
                >
                  <title>{`${count === 0 ? "No" : count.toLocaleString()} contribution${count === 1 ? "" : "s"} on ${label}`}</title>
                </rect>
              );
            }),
          )}
        </svg>
      </div>
      <div
        aria-hidden="true"
        style={{ display: "flex", alignItems: "center", gap: 4, justifyContent: "flex-end", fontSize: 11, color: color.muted }}
      >
        <span style={{ marginRight: 2 }}>Less</span>
        {levels.map((c, i) => (
          <span key={i} style={{ width: CELL, height: CELL, borderRadius: 2, background: c, display: "inline-block" }} />
        ))}
        <span style={{ marginLeft: 2 }}>More</span>
      </div>
    </div>
  );
}

export default ActivityHeatmap;

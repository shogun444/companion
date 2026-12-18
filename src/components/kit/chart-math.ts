// Pure chart helpers shared by ChartRenderer and ActivityHeatmap.
// No React, no DOM: safe to import from node tests.

export interface NiceTicks {
  min: number;
  max: number;
  step: number;
  ticks: number[];
}

/** Rounds a raw step to 1, 2, 2.5, 5, or 10 times a power of ten. */
export function niceStep(rawStep: number): number {
  if (!Number.isFinite(rawStep) || rawStep <= 0) return 1;
  const exp = Math.floor(Math.log10(rawStep));
  const base = Math.pow(10, exp);
  const f = rawStep / base;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * base;
}

/** Strips floating-point noise such as 0.30000000000000004. */
function clean(n: number): number {
  const r = Number(n.toPrecision(12));
  return Object.is(r, -0) ? 0 : r;
}

/**
 * About `count` evenly spaced round ticks covering [lo, hi]. The returned
 * domain always contains both inputs. Equal or non-finite inputs give a
 * usable non-empty domain.
 */
export function niceTicks(lo: number, hi: number, count = 5): NiceTicks {
  let a = Number.isFinite(lo) ? lo : 0;
  let b = Number.isFinite(hi) ? hi : 0;
  if (a > b) [a, b] = [b, a];
  if (a === b) {
    const pad = a === 0 ? 1 : Math.abs(a) * 0.5;
    a -= pad;
    b += pad;
  }
  const n = Math.max(1, Math.floor(count) - 1);
  const step = niceStep((b - a) / n);
  const min = clean(Math.floor(a / step) * step);
  const max = clean(Math.ceil(b / step) * step);
  const ticks: number[] = [];
  for (let v = min, i = 0; v <= max + step / 2 && i < 100; v += step, i++) ticks.push(clean(v));
  return { min, max: max === min ? clean(min + step) : max, step, ticks };
}

/** Linear map from [d0, d1] to [r0, r1]. A zero-width domain maps to the range midpoint. */
export function linearScale(d0: number, d1: number, r0: number, r1: number): (v: number) => number {
  const span = d1 - d0;
  if (!Number.isFinite(span) || span === 0) {
    const mid = (r0 + r1) / 2;
    return () => mid;
  }
  return (v: number) => r0 + ((v - d0) / span) * (r1 - r0);
}

/**
 * GitHub-style level 0..levels-1 for a count. 0 means no activity; the
 * remaining levels split (0, max] into equal buckets.
 */
export function heatmapLevel(count: number, max: number, levels = 5): number {
  const top = Math.max(2, Math.floor(levels)) - 1;
  if (!Number.isFinite(count) || count <= 0 || !Number.isFinite(max) || max <= 0) return 0;
  if (count >= max) return top;
  return Math.min(top, Math.max(1, Math.ceil((count / max) * top)));
}

/** Shortens a label to `max` characters with a trailing ellipsis. */
export function truncateLabel(label: string, max = 14): string {
  const s = typeof label === "string" ? label : String(label ?? "");
  const chars = Array.from(s);
  const limit = Math.max(2, Math.floor(max));
  if (chars.length <= limit) return s;
  return chars.slice(0, limit - 1).join("").trimEnd() + "…";
}

/** Compact number formatting for axis ticks: 1200 → "1.2k", 3_400_000 → "3.4M". */
export function formatTick(v: number): string {
  if (!Number.isFinite(v)) return "";
  const abs = Math.abs(v);
  const fmt = (n: number, suffix: string) => `${clean(Number(n.toFixed(1)))}${suffix}`;
  if (abs >= 1e9) return fmt(v / 1e9, "B");
  if (abs >= 1e6) return fmt(v / 1e6, "M");
  if (abs >= 1e3) return fmt(v / 1e3, "k");
  return String(clean(Number(v.toFixed(2))));
}

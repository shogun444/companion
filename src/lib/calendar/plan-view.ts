// Compact CalendarPlan view helpers (Requirement 16.8). Pure and browser-safe
// like plan.ts: relative `.ts` imports only, so `node --test` can load it.
//
// Rows are grouped by schedule pattern ("Monday, Thursday, Sunday",
// "Every day", "Every 3 days starting Mon 5 Jan", one-time dates). Labels are
// built without locale APIs so server, browser, and tests agree.

import type { Recurrence, Weekday } from "./plan.ts";

/** The fields that decide which group a row belongs to. */
export interface PatternFields {
  recurrence: Recurrence;
  days: readonly Weekday[];
  date?: string;
  startDate?: string;
  intervalDays?: number;
  until?: string;
  /** HH:MM; used only to order rows inside a group. */
  start?: string;
}

export interface PlanRowGroup<T> {
  id: string;
  label: string;
  items: T[];
}

const ORDER: Weekday[] = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
const DAY_NAME: Record<Weekday, string> = {
  MO: "Monday",
  TU: "Tuesday",
  WE: "Wednesday",
  TH: "Thursday",
  FR: "Friday",
  SA: "Saturday",
  SU: "Sunday",
};
const SHORT_DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SHORT_MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** "2025-01-05" → "Sun 5 Jan". Returns the input when it is not a date. */
export function formatPlanDate(date: string): string {
  const m = DATE_RE.exec(date);
  if (!m) return date;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(d.getTime())) return date;
  return `${SHORT_DAY[d.getUTCDay()]} ${d.getUTCDate()} ${SHORT_MONTH[d.getUTCMonth()]}`;
}

/** "08:00" → "8:00 AM", "13:30" → "1:30 PM". Returns the input when it is not HH:MM. */
export function formatPlanTime(hhmm: string): string {
  const m = TIME_RE.exec(hhmm);
  if (!m) return hhmm;
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}

/** Minutes between start and end (end ≤ start wraps to the next day). */
export function durationMinutes(start: string, end: string): number | null {
  const s = TIME_RE.exec(start);
  const e = TIME_RE.exec(end);
  if (!s || !e) return null;
  const a = Number(s[1]) * 60 + Number(s[2]);
  const b = Number(e[1]) * 60 + Number(e[2]);
  return b > a ? b - a : b + 1440 - a;
}

/** 60 → "1 h", 90 → "1 h 30 min", 15 → "15 min". */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** Group id and human label for one row's schedule pattern. */
export function patternOf(e: PatternFields): { id: string; label: string } {
  const until = e.until && DATE_RE.test(e.until) ? e.until : "";
  const untilLabel = until ? `, until ${formatPlanDate(until)}` : "";
  const fromLabel = (d?: string) => (d && DATE_RE.test(d) ? ` from ${formatPlanDate(d)}` : "");
  switch (e.recurrence) {
    case "weekly": {
      const days = ORDER.filter((d) => e.days.includes(d));
      if (days.length === 0) return { id: "needs-day", label: "Day needed" };
      if (days.length === 7) {
        return { id: `daily|${e.date ?? ""}|${until}`, label: `Every day${fromLabel(e.date)}${untilLabel}` };
      }
      return {
        id: `weekly|${days.join(",")}|${e.date ?? ""}|${until}`,
        label: `${days.map((d) => DAY_NAME[d]).join(", ")}${fromLabel(e.date)}${untilLabel}`,
      };
    }
    case "daily":
      return { id: `daily|${e.date ?? ""}|${until}`, label: `Every day${fromLabel(e.date)}${untilLabel}` };
    case "interval": {
      const anchor = e.startDate ?? e.date ?? "";
      const n = e.intervalDays ?? 0;
      const starting = anchor && DATE_RE.test(anchor) ? ` starting ${formatPlanDate(anchor)}` : "";
      return { id: `interval|${n}|${anchor}|${until}`, label: `Every ${n} days${starting}${untilLabel}` };
    }
    default: {
      if (e.date && DATE_RE.test(e.date)) return { id: `once|${e.date}`, label: formatPlanDate(e.date) };
      const days = ORDER.filter((d) => e.days.includes(d));
      if (days.length > 0) {
        return { id: `once-next|${days.join(",")}`, label: `Next ${days.map((d) => DAY_NAME[d]).join(" or ")}` };
      }
      return { id: "needs-day", label: "Day needed" };
    }
  }
}

/**
 * Groups rows by schedule pattern. Groups keep the order in which their first
 * row appears; "Day needed" always comes last. Inside a group rows are ordered
 * by start time (rows without a time last), otherwise keeping input order.
 */
export function groupPlanRows<T extends PatternFields>(events: readonly T[]): PlanRowGroup<T>[] {
  const groups = new Map<string, PlanRowGroup<T>>();
  for (const event of events) {
    const { id, label } = patternOf(event);
    const group = groups.get(id);
    if (group) group.items.push(event);
    else groups.set(id, { id, label, items: [event] });
  }
  const list = [...groups.values()];
  const needsDay = list.filter((g) => g.id === "needs-day");
  const out = [...list.filter((g) => g.id !== "needs-day"), ...needsDay];
  for (const g of out) {
    g.items = g.items
      .map((item, i) => ({ item, i }))
      .sort((a, b) => {
        const sa = a.item.start ?? "";
        const sb = b.item.start ?? "";
        if (sa !== sb) {
          if (!sa) return 1;
          if (!sb) return -1;
          return sa < sb ? -1 : 1;
        }
        return a.i - b.i;
      })
      .map((x) => x.item);
  }
  return out;
}

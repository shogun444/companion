"use client";

import { useMemo, useRef, useState } from "react";
import { formatPlanTime } from "@/lib/calendar/plan-view";

export interface TimelineExistingEvent {
  id: string;
  summary: string;
  start: string; // "YYYY-MM-DDTHH:MM"
  end: string;
  allDay?: boolean;
  transparent?: boolean;
  htmlLink?: string;
}

export interface TimelineProposedEvent {
  id: string;
  title: string;
  start: string; // "HH:MM"
  end: string; // "HH:MM"
  hasConflict: boolean;
}

export interface DayTimelineProps {
  date: string; // "YYYY-MM-DD"
  today: string;
  timezone: string;
  existingEvents: readonly TimelineExistingEvent[];
  proposedEvents: readonly TimelineProposedEvent[];
  selectedProposedId: string | null;
  editable: boolean;
  onSelectProposed: (id: string) => void;
  onMoveProposed: (id: string, nextStart: string, nextEnd: string) => void;
}

const HOUR_PX = 44;
const SNAP_MINUTES = 15;
const FULL_DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const FULL_MONTH = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function toMins(hhmm: string): number {
  return Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
}

function fromMins(total: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(total)));
  return `${String(Math.floor(clamped / 60)).padStart(2, "0")}:${String(clamped % 60).padStart(2, "0")}`;
}

function hourLabel(hour: number): string {
  if (hour === 0) return "12 AM";
  if (hour < 12) return `${hour} AM`;
  if (hour === 12) return "12 PM";
  return `${hour - 12} PM`;
}

function formatHeader(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return `${FULL_DAY[d.getUTCDay()]}, ${FULL_MONTH[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

function currentMinutesIn(timezone: string): number | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
    }).formatToParts(new Date());
    const h = Number(parts.find((p) => p.type === "hour")?.value);
    const m = Number(parts.find((p) => p.type === "minute")?.value);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
    return (h % 24) * 60 + m;
  } catch {
    return null;
  }
}

export function DayTimeline({
  date,
  today,
  timezone,
  existingEvents,
  proposedEvents,
  selectedProposedId,
  editable,
  onSelectProposed,
  onMoveProposed,
}: DayTimelineProps) {
  const [dragState, setDragState] = useState<{
    id: string;
    pointerId: number;
    startY: number;
    originStartMins: number;
    durationMins: number;
    currentStartMins: number;
  } | null>(null);
  const dragRef = useRef(dragState);
  const [selectedExistingId, setSelectedExistingId] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const dayAllDay = useMemo(
    () =>
      existingEvents.filter((e) => {
        if (!e.allDay) return false;
        const sDate = e.start.slice(0, 10);
        const eDate = e.end.slice(0, 10);
        return sDate <= date && date < eDate;
      }),
    [existingEvents, date],
  );

  const dayTimed = useMemo(
    () =>
      existingEvents
        .filter((e) => !e.allDay && e.start.slice(0, 10) <= date && e.end > `${date}T00:00`)
        .map((e) => {
          const sDate = e.start.slice(0, 10);
          const eDate = e.end.slice(0, 10);
          const startM = sDate < date ? 0 : toMins(e.start.slice(11, 16));
          const endM = eDate > date ? 24 * 60 : Math.max(startM + 15, toMins(e.end.slice(11, 16)));
          return { ...e, startM, endM };
        }),
    [existingEvents, date],
  );

  const proposedTimed = useMemo(
    () =>
      proposedEvents
        .filter((p) => /^\d{2}:\d{2}$/.test(p.start) && /^\d{2}:\d{2}$/.test(p.end))
        .map((p) => {
          const startM = toMins(p.start);
          let endM = toMins(p.end);
          if (endM <= startM) endM += 24 * 60;
          return { ...p, startM, endM: Math.min(24 * 60, Math.max(startM + 15, endM)) };
        }),
    [proposedEvents],
  );

  const { startHour, endHour } = useMemo(() => {
    let minM = 9 * 60;
    let maxM = 17 * 60;
    for (const e of [...dayTimed, ...proposedTimed]) {
      minM = Math.min(minM, e.startM);
      maxM = Math.max(maxM, e.endM);
    }
    const sh = Math.max(0, Math.floor(minM / 60));
    const eh = Math.min(24, Math.max(sh + 6, Math.ceil(maxM / 60) + 1));
    return { startHour: sh, endHour: eh };
  }, [dayTimed, proposedTimed]);

  const hours = useMemo(() => {
    const out: number[] = [];
    for (let h = startHour; h <= endHour; h++) out.push(h);
    return out;
  }, [startHour, endHour]);

  const nowMins = date === today ? currentMinutesIn(timezone) : null;
  const showNowLine = nowMins !== null && nowMins >= startHour * 60 && nowMins <= endHour * 60;
  const totalHeight = (endHour - startHour) * HOUR_PX;
  const totalCount = dayTimed.length + proposedTimed.length;

  const yOf = (mins: number) => ((mins - startHour * 60) / 60) * HOUR_PX;

  const beginDrag = (e: React.PointerEvent<HTMLButtonElement>, p: { id: string; startM: number; endM: number }) => {
    if (!editable || e.button !== 0) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore unsupported pointer capture
    }
    onSelectProposed(p.id);
    setSelectedExistingId(null);
    const next = {
      id: p.id,
      pointerId: e.pointerId,
      startY: e.clientY,
      originStartMins: p.startM,
      durationMins: Math.max(15, p.endM - p.startM),
      currentStartMins: p.startM,
    };
    dragRef.current = next;
    setDragState(next);
  };

  const moveDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const active = dragRef.current;
    if (!active || !editable || e.pointerId !== active.pointerId) return;
    const deltaMins = ((e.clientY - active.startY) / HOUR_PX) * 60;
    const snapped = Math.round((active.originStartMins + deltaMins) / SNAP_MINUTES) * SNAP_MINUTES;
    const maxStart = Math.max(0, 24 * 60 - active.durationMins);
    const clamped = Math.max(0, Math.min(maxStart, snapped));
    const next = { ...active, currentStartMins: clamped };
    dragRef.current = next;
    setDragState(next);
  };

  const endDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const active = dragRef.current;
    if (!active || e.pointerId !== active.pointerId) return;
    dragRef.current = null;
    setDragState(null);
    if (editable && active.currentStartMins !== active.originStartMins) {
      const start = active.currentStartMins;
      const endTotal = start + active.durationMins;
      const endStr = endTotal >= 24 * 60 ? "00:00" : fromMins(endTotal);
      onMoveProposed(active.id, fromMins(start), endStr);
    }
  };

  const cancelDrag = () => {
    dragRef.current = null;
    setDragState(null);
  };

  const activePillMins =
    dragState?.currentStartMins ??
    proposedTimed.find((p) => p.id === selectedProposedId)?.startM ??
    null;

  return (
    <div className="oui-timeline-card">
      <div className="oui-timeline-header">
        <span className="oui-timeline-date">{formatHeader(date)}</span>
        <span className="oui-timeline-count">
          {totalCount} {totalCount === 1 ? "event" : "events"}
        </span>
      </div>

      {dayAllDay.length > 0 && (
        <div className="oui-timeline-allday">
          {dayAllDay.map((ev) => (
            <span key={ev.id} className="oui-timeline-allday-pill" title={ev.summary}>
              All day · {ev.summary}
            </span>
          ))}
        </div>
      )}

      <div ref={gridRef} className="oui-timeline-body" style={{ height: totalHeight }}>
        {hours.map((h) => (
          <div
            key={h}
            className="oui-timeline-hour-row"
            style={{ top: (h - startHour) * HOUR_PX }}
          >
            <span className="oui-timeline-hour-label">{hourLabel(h)}</span>
            <span className="oui-timeline-guide" />
          </div>
        ))}

        {activePillMins !== null && activePillMins >= startHour * 60 && activePillMins <= endHour * 60 && (
          <span
            className="oui-timeline-time-chip"
            data-dragging={dragState ? "true" : undefined}
            style={{ top: yOf(activePillMins) }}
            aria-hidden="true"
          >
            {fromMins(activePillMins)}
          </span>
        )}

        {showNowLine && nowMins !== null && (
          <div className="oui-timeline-now" style={{ top: yOf(nowMins) }} aria-hidden="true">
            <span className="oui-timeline-now-dot" />
            <span className="oui-timeline-now-line" />
          </div>
        )}

        <div className="oui-timeline-events">
          {dayTimed.map((ev) => {
            const top = Math.max(0, yOf(ev.startM));
            const height = Math.max(24, yOf(ev.endM) - top);
            const selected = selectedExistingId === ev.id;
            const overlapsProposed =
              !ev.transparent &&
              proposedTimed.some((p) => p.startM < ev.endM && ev.startM < p.endM);
            const widthPct = overlapsProposed ? 49 : 100;
            const timeText = `${formatPlanTime(fromMins(ev.startM))} – ${formatPlanTime(fromMins(Math.min(1439, ev.endM)))}`;
            return (
              <button
                key={ev.id}
                type="button"
                className="oui-timeline-event oui-timeline-event--existing"
                data-free={ev.transparent ? "true" : undefined}
                data-selected={selected ? "true" : undefined}
                aria-pressed={selected}
                onClick={() => {
                  setSelectedExistingId(selected ? null : ev.id);
                }}
                style={{
                  top,
                  height,
                  left: 0,
                  width: `${widthPct}%`,
                }}
                title={`${ev.summary} · ${timeText}${ev.transparent ? " (Free)" : ""}`}
              >
                <span className="oui-timeline-event-title">{ev.summary}</span>
                {height >= 34 && <span className="oui-timeline-event-time">{timeText}</span>}
              </button>
            );
          })}

          {proposedTimed.map((p) => {
            const isDragging = dragState?.id === p.id;
            const shownStart = isDragging ? dragState.currentStartMins : p.startM;
            const duration = p.endM - p.startM;
            const shownEnd = Math.min(24 * 60, shownStart + duration);
            const top = Math.max(0, yOf(shownStart));
            const height = Math.max(30, yOf(shownEnd) - top);
            const selected = selectedProposedId === p.id || proposedTimed.length === 1;
            const overlapsExisting = dayTimed.some(
              (ev) => !ev.transparent && shownStart < ev.endM && ev.startM < shownEnd,
            );
            const timeText = `${formatPlanTime(fromMins(shownStart))} – ${formatPlanTime(fromMins(Math.min(1439, shownEnd)))}`;
            return (
              <button
                key={p.id}
                type="button"
                className="oui-timeline-event oui-timeline-event--proposed"
                data-selected={selected ? "true" : undefined}
                data-conflict={overlapsExisting || p.hasConflict ? "true" : undefined}
                data-dragging={isDragging ? "true" : undefined}
                aria-pressed={selected}
                onPointerDown={(e) => beginDrag(e, p)}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={cancelDrag}
                onLostPointerCapture={cancelDrag}
                onClick={() => {
                  onSelectProposed(p.id);
                  setSelectedExistingId(null);
                }}
                style={{
                  top,
                  height,
                  left: overlapsExisting ? "51%" : 0,
                  width: overlapsExisting ? "49%" : "100%",
                  cursor: editable ? (isDragging ? "grabbing" : "grab") : "pointer",
                  touchAction: editable ? "none" : undefined,
                }}
                title={`${p.title} · ${timeText}${editable ? " (Drag to move)" : ""}`}
              >
                <span className="oui-timeline-event-title">{p.title}</span>
                {height >= 34 && <span className="oui-timeline-event-time">{timeText}</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { addDays, isValidDate, parseTime } from "@/lib/calendar/plan";
import { formatPlanTime } from "@/lib/calendar/plan-view";

const WEEKDAY_HEADINGS = ["M", "T", "W", "T", "F", "S", "S"];
const FULL_MONTH = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const FULL_DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const SHORT_DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SHORT_MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatPillDate(iso: string): string {
  if (!isValidDate(iso)) return "Pick date";
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${SHORT_DAY[dt.getUTCDay()]}, ${d} ${SHORT_MONTH[m - 1]}`;
}

function formatDayHeader(iso: string): { weekday: string; rest: string } {
  if (!isValidDate(iso)) return { weekday: "Select", rest: "time" };
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return { weekday: FULL_DAY[dt.getUTCDay()], rest: `${d} ${FULL_MONTH[m - 1]}` };
}

function monthCells(year: number, monthIndex: number): Array<{ iso: string; day: number; inMonth: boolean }> {
  const first = new Date(Date.UTC(year, monthIndex, 1));
  const offset = (first.getUTCDay() + 6) % 7; // Monday start
  const cells: Array<{ iso: string; day: number; inMonth: boolean }> = [];
  for (let i = 0; i < 42; i++) {
    const dt = new Date(Date.UTC(year, monthIndex, 1 - offset + i));
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth();
    const d = dt.getUTCDate();
    cells.push({
      iso: `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
      day: d,
      inMonth: m === monthIndex,
    });
  }
  return cells;
}

function parseUserTime(raw: string): string | null {
  const direct = parseTime(raw);
  if (direct) return direct;
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, " ");
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/.exec(cleaned);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 1 || h > 12 || min > 59) return null;
  if (m[3] === "AM") h = h === 12 ? 0 : h;
  else h = h === 12 ? 12 : h + 12;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

function TinyCalendarIcon() {
  return (
    <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ color: "#f59e0b", flexShrink: 0 }}>
      <path d="M7.5 2.5a1.25 1.25 0 0 1 1.25 1.25V5h6.5V3.75a1.25 1.25 0 0 1 2.5 0V5h1A3 3 0 0 1 21.75 8v1.25H2.25V8a3 3 0 0 1 3-3h1V3.75A1.25 1.25 0 0 1 7.5 2.5Z" />
      <path d="M2.25 11.25h19.5V18a3.25 3.25 0 0 1-3.25 3.25h-13A3.25 3.25 0 0 1 2.25 18v-6.75Z" />
    </svg>
  );
}

function TinyClockIcon() {
  return (
    <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ color: "#38bdf8", flexShrink: 0 }}>
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2.25a9.75 9.75 0 1 0 0 19.5 9.75 9.75 0 0 0 0-19.5Zm.9 5.25a1 1 0 0 0-2 0v4.8c0 .3.14.6.38.78l3.2 2.4a1 1 0 1 0 1.2-1.6l-2.78-2.08V7.5Z"
      />
    </svg>
  );
}

function ChevronGlyph({ dir }: { dir: "left" | "right" }) {
  return (
    <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={dir === "left" ? "m12.5 15-5-5 5-5" : "m7.5 15 5-5-5-5"} />
    </svg>
  );
}

// ---------- DarkDatePicker ----------

export interface DarkDatePickerProps {
  value: string;
  today: string;
  onChange: (isoDate: string) => void;
  disabled?: boolean;
  minDate?: string;
  label?: string;
}

export function DarkDatePicker({
  value,
  today,
  onChange,
  disabled = false,
  minDate,
  label = "Date",
}: DarkDatePickerProps) {
  const popoverId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  const initialAnchor = isValidDate(value) ? value : isValidDate(today) ? today : "2026-12-01";
  const [viewYear, setViewYear] = useState(() => Number(initialAnchor.slice(0, 4)));
  const [viewMonth, setViewMonth] = useState(() => Number(initialAnchor.slice(5, 7)) - 1);

  const toggleOpen = () => {
    if (disabled) return;
    if (!open) {
      const anchor = isValidDate(value) ? value : isValidDate(today) ? today : "2026-12-01";
      setViewYear(Number(anchor.slice(0, 4)));
      setViewMonth(Number(anchor.slice(5, 7)) - 1);
    }
    setOpen((v) => !v);
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onFocusIn = (e: FocusEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("focusin", onFocusIn);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const cells = useMemo(() => monthCells(viewYear, viewMonth), [viewYear, viewMonth]);

  const shiftMonth = (delta: number) => {
    const dt = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(dt.getUTCFullYear());
    setViewMonth(dt.getUTCMonth());
  };

  return (
    <div ref={wrapRef} className="oui-dark-picker-wrap">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={`${label}: ${formatPillDate(value)}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        className="oui-dark-picker-pill"
        onClick={toggleOpen}
      >
        <TinyCalendarIcon />
        <span>{formatPillDate(value)}</span>
      </button>

      {open && (
        <div id={popoverId} role="dialog" aria-label="Choose date" className="oui-dark-popover oui-date-popover">
          <div className="oui-dark-popover-header">
            <span>
              <strong style={{ color: "#ffffff", fontWeight: 600 }}>{FULL_MONTH[viewMonth]}</strong>{" "}
              <span style={{ color: "#a1a1aa" }}>{viewYear}</span>
            </span>
            <div style={{ display: "flex", gap: 4 }}>
              <button type="button" className="oui-dark-nav-btn" aria-label="Previous month" onClick={() => shiftMonth(-1)}>
                <ChevronGlyph dir="left" />
              </button>
              <button type="button" className="oui-dark-nav-btn" aria-label="Next month" onClick={() => shiftMonth(1)}>
                <ChevronGlyph dir="right" />
              </button>
            </div>
          </div>

          <div className="oui-date-weekdays" aria-hidden="true">
            {WEEKDAY_HEADINGS.map((w, i) => (
              <span key={`${w}-${i}`}>{w}</span>
            ))}
          </div>

          <div className="oui-date-grid" role="group" aria-label={`${FULL_MONTH[viewMonth]} ${viewYear}`}>
            {cells.map((cell) => {
              const isSelected = cell.iso === value;
              const isToday = cell.iso === today;
              const isDisabled = Boolean(minDate && cell.iso < minDate);
              return (
                <button
                  key={cell.iso}
                  type="button"
                  disabled={isDisabled}
                  data-selected={isSelected ? "true" : undefined}
                  data-outside={!cell.inMonth ? "true" : undefined}
                  data-today={isToday ? "true" : undefined}
                  aria-label={formatPillDate(cell.iso)}
                  aria-pressed={isSelected}
                  className="oui-date-cell"
                  onClick={() => {
                    onChange(cell.iso);
                    setOpen(false);
                    triggerRef.current?.focus();
                  }}
                >
                  <span>{cell.day}</span>
                  {isToday && <span className="oui-date-today-dot" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- DarkTimePicker ----------

export interface DarkTimePickerProps {
  value: string;
  date?: string;
  onChange: (hhmm: string) => void;
  onStepDate?: (nextIsoDate: string) => void;
  busySlots?: ReadonlyArray<{ start: string; end: string }>;
  disabled?: boolean;
  label?: string;
  placeholder?: string;
}

const PRESET_SLOTS: string[] = [];
for (let mins = 6 * 60; mins <= 22 * 60 + 30; mins += 30) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  PRESET_SLOTS.push(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
}

export function DarkTimePicker({
  value,
  date,
  onChange,
  onStepDate,
  busySlots = [],
  disabled = false,
  label = "Time",
  placeholder = "Pick time",
}: DarkTimePickerProps) {
  const popoverId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [customText, setCustomText] = useState("");
  const [customErr, setCustomErr] = useState(false);

  const toggleOpen = () => {
    if (disabled) return;
    if (!open) {
      setCustomText(value ? formatPlanTime(value) : "");
      setCustomErr(false);
    }
    setOpen((v) => !v);
  };

  const errId = useId();
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onFocusIn = (e: FocusEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("focusin", onFocusIn);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const busySet = useMemo(() => {
    const busy = new Set<string>();
    for (const slot of PRESET_SLOTS) {
      const s = Number(slot.slice(0, 2)) * 60 + Number(slot.slice(3, 5));
      for (const b of busySlots) {
        if (!/^\d{2}:\d{2}$/.test(b.start) || !/^\d{2}:\d{2}$/.test(b.end)) continue;
        const bs = Number(b.start.slice(0, 2)) * 60 + Number(b.start.slice(3, 5));
        let be = Number(b.end.slice(0, 2)) * 60 + Number(b.end.slice(3, 5));
        if (b.end === "24:00" || (be === 0 && bs > 0)) be = 24 * 60;
        if (s < be && bs < s + 30) {
          busy.add(slot);
          break;
        }
      }
    }
    return busy;
  }, [busySlots]);

  // Show a crisp 18-slot window (6 rows × 3 cols) centered around the active time (default 9:00 AM–5:30 PM).
  const visibleSlots = useMemo(() => {
    const anchor = value || "09:00";
    const anchorMins = Number(anchor.slice(0, 2)) * 60 + Number(anchor.slice(3, 5));
    let startIdx = PRESET_SLOTS.indexOf("09:00");
    if (anchorMins >= 17 * 60 + 30) startIdx = Math.max(0, PRESET_SLOTS.length - 18);
    else if (anchorMins < 9 * 60) startIdx = 0;
    return PRESET_SLOTS.slice(startIdx, startIdx + 18);
  }, [value]);

  const header = date ? formatDayHeader(date) : null;

  const commitCustom = () => {
    const parsed = parseUserTime(customText);
    if (!parsed) {
      setCustomErr(true);
      return;
    }
    setCustomErr(false);
    onChange(parsed);
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <div ref={wrapRef} className="oui-dark-picker-wrap">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={`${label}: ${value ? formatPlanTime(value) : placeholder}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        className="oui-dark-picker-pill"
        onClick={toggleOpen}
      >
        <TinyClockIcon />
        <span>{value ? formatPlanTime(value) : placeholder}</span>
      </button>

      {open && (
        <div id={popoverId} role="dialog" aria-label="Choose time" className="oui-dark-popover oui-time-popover">
          {header && (
            <div className="oui-dark-popover-header">
              <span>
                <strong style={{ color: "#ffffff", fontWeight: 600 }}>{header.weekday}</strong>{" "}
                <span style={{ color: "#8e8e96" }}>{header.rest}</span>
              </span>
              {onStepDate && date && isValidDate(date) && (
                <div style={{ display: "flex", gap: 4 }}>
                  <button type="button" className="oui-dark-nav-btn" aria-label="Previous day" onClick={() => onStepDate(addDays(date, -1))}>
                    <ChevronGlyph dir="left" />
                  </button>
                  <button type="button" className="oui-dark-nav-btn" aria-label="Next day" onClick={() => onStepDate(addDays(date, 1))}>
                    <ChevronGlyph dir="right" />
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="oui-time-grid">
            {visibleSlots.map((slot) => {
              const selected = slot === value;
              const isBusy = busySet.has(slot) && !selected;
              return (
                <button
                  key={slot}
                  type="button"
                  data-selected={selected ? "true" : undefined}
                  data-busy={isBusy ? "true" : undefined}
                  className="oui-time-cell"
                  title={isBusy ? "Overlaps an existing Calendar event" : undefined}
                  aria-pressed={selected}
                  onClick={() => {
                    onChange(slot);
                    setOpen(false);
                    triggerRef.current?.focus();
                  }}
                >
                  {formatPlanTime(slot)}
                </button>
              );
            })}
          </div>

          <div className="oui-time-custom-row">
            <input
              type="text"
              value={customText}
              placeholder="e.g. 10:45 AM or 14:15"
              aria-label="Enter exact time"
              aria-invalid={customErr || undefined}
              aria-describedby={customErr ? errId : undefined}
              onChange={(e) => {
                setCustomText(e.target.value);
                if (customErr) setCustomErr(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitCustom();
                }
              }}
              className="oui-time-custom-input"
            />
            <button type="button" className="oui-time-apply-btn" onClick={commitCustom}>
              Set
            </button>
          </div>
          {customErr && (
            <div id={errId} role="alert" style={{ fontSize: 11, color: "#fca5a5", padding: "2px 4px 0" }}>
              Use HH:MM or 12-hour format (e.g. 3:15 PM).
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ---------- DarkSelectPicker ----------

export interface DarkSelectOption {
  value: string;
  label: string;
}

export interface DarkSelectPickerProps {
  value: string;
  options: readonly DarkSelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  label: string;
}

export function DarkSelectPicker({
  value,
  options,
  onChange,
  disabled = false,
  label,
}: DarkSelectPickerProps) {
  const listId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  const selected = options.find((opt) => opt.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onFocusIn = (e: FocusEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("focusin", onFocusIn);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="oui-dark-picker-wrap" style={{ width: "100%" }}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={`${label}: ${selected?.label ?? ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        className="oui-dark-picker-pill oui-dark-select-trigger"
        onClick={() => !disabled && setOpen((v) => !v)}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {selected?.label ?? ""}
        </span>
        <svg
          width="13"
          height="13"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          style={{
            flexShrink: 0,
            color: "#a1a1aa",
            transform: open ? "rotate(180deg)" : "rotate(0deg)",
            transition: "transform 140ms ease",
          }}
        >
          <path d="m5.5 7.5 4.5 4.5 4.5-4.5" />
        </svg>
      </button>

      {open && (
        <div
          id={listId}
          role="listbox"
          aria-label={label}
          className="oui-dark-popover oui-select-popover"
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                data-selected={isSelected ? "true" : undefined}
                className="oui-dark-select-option"
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
              >
                <span style={{ flex: 1, textAlign: "left" }}>{opt.label}</span>
                {isSelected && (
                  <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m4.5 10.5 3.5 3.5 7.5-8" />
                  </svg>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

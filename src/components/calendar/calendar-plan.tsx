"use client";

/**
 * Compact Google Calendar plan (Requirements 15.16, 15.17, 16.8, 16.9).
 *
 * The model proposes events from the user's own words. This component
 * validates them with `normalizePlan`, shows them grouped by schedule pattern
 * (one short line per event), lets the user edit any value in an inline
 * disclosure, checks conflicts against the real calendar, and creates events
 * only from the "Create N events" button of the final confirmation. Nothing
 * is created on render, on edit, or when the model regenerates the props. No
 * AI calls are made here.
 *
 * Retries reuse one `planKey` per plan (kept in sessionStorage, keyed by a
 * hash of the initial props), so the server derives the same event IDs and a
 * retry reports "Already existed" instead of creating duplicates.
 */

import { CheckMark } from "@/components/check-mark";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { CalendarFilledGlyph } from "@/components/brand-mark";
import { DarkDatePicker, DarkSelectPicker, DarkTimePicker } from "@/components/calendar/dark-pickers";
import { DayTimeline, type TimelineExistingEvent } from "@/components/calendar/day-timeline";
import { ConfirmationPreview, ErrorState, LoadingSkeleton } from "@/components/kit";
import { color, mutedText, pillButton, safeHttpUrl } from "@/components/kit/tokens";
import {
  DEFAULT_TIMEZONE,
  MAX_EVENTS,
  MAX_INTERVAL_DAYS,
  MAX_NOTES_LENGTH,
  MAX_TITLE_LENGTH,
  MIN_INTERVAL_DAYS,
  daysBetween,
  fnv1a64,
  isComplete,
  isInfo,
  isValidTimeZone,
  normalizePlan,
  parseTime,
  todayIn,
  weekdayOf,
  type Conflict,
  type PlanError,
  type PlanEvent,
  type PlanKind,
  type Recurrence,
  type Weekday,
} from "@/lib/calendar/plan";
import {
  durationMinutes,
  formatDuration,
  formatPlanDate,
  formatPlanTime,
  groupPlanRows,
  patternOf,
} from "@/lib/calendar/plan-view";

export interface CalendarPlanInputEvent {
  title: string;
  days?: string[];
  date?: string;
  start?: string;
  end?: string;
  notes?: string;
  reminderMinutes?: number;
  recurrence?: Recurrence;
  intervalDays?: number;
  startDate?: string;
  kind?: PlanKind;
  assumption?: string;
  suggested?: { start?: boolean };
  until?: string;
}

export interface CalendarPlanProps {
  events: CalendarPlanInputEvent[];
  timezone?: string;
}

type Draft = {
  id: string;
  title: string;
  days: Weekday[];
  /** One-time date, start-from date (weekly/daily), or cycle anchor (interval). */
  date: string;
  /** "" lets `normalizePlan` apply a suggested default or flag "Time needed". */
  start: string;
  /** "" means "use the default duration". */
  end: string;
  notes: string;
  reminderMinutes: number | null;
  recurrence: Recurrence;
  intervalDays: number;
  /** "" means "infer from the title". */
  kind: PlanKind | "";
  assumption: string;
  /** The model marked its start as a suggested default. Cleared on edit. */
  suggestedStart: boolean;
  until: string;
};

type Row = { draft: Draft; event: PlanEvent | null; errors: PlanError[] };

type StatusState =
  | { kind: "connect" }
  | { kind: "grant" }
  | { kind: "error" }
  | { kind: "ok"; calendarTz?: string };

type EventResult = {
  key: string;
  status: "created" | "exists" | "failed";
  id: string;
  htmlLink?: string;
  error?: string;
  upstreamStatus?: number;
  upstreamReason?: string;
};

const WEEKDAYS: Weekday[] = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
const DAY_LABEL: Record<Weekday, string> = {
  MO: "Mon",
  TU: "Tue",
  WE: "Wed",
  TH: "Thu",
  FR: "Fri",
  SA: "Sat",
  SU: "Sun",
};

const COMMON_ZONES = [
  "UTC",
  "America/Los_Angeles",
  "America/Denver",
  "America/Chicago",
  "America/New_York",
  "America/Sao_Paulo",
  "Europe/London",
  "Europe/Berlin",
  "Africa/Lagos",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
];

const REMINDERS = [0, 10, 15, 30, 60];
const DEBOUNCE_MS = 500;
const MAX_WARNINGS_PER_ROW = 2;

const ROW_ERROR_TEXT: Record<string, string> = {
  invalid_plan: "This event is not valid.",
  invalid_title: "Add a title.",
  invalid_day: "Pick valid days.",
  invalid_date: "Invalid date.",
  date_in_past: "The date is in the past.",
  invalid_time: "Invalid time.",
  end_before_start: "End must be after start.",
  invalid_notes: "Invalid note.",
  invalid_reminder: "Invalid reminder.",
  invalid_recurrence: "Invalid repeat setting.",
  invalid_interval: `Repeat every ${MIN_INTERVAL_DAYS}–${MAX_INTERVAL_DAYS} days.`,
  invalid_kind: "Invalid event type.",
};

const RESULT_ERROR_TEXT: Record<string, string> = {
  unauthorized: "Google session expired. Reconnect in Connectors, then retry.",
  forbidden: "Google Calendar refused this event.",
  deleted_previously:
    "This event was created before and then deleted in Google Calendar, so it can't be created again with the same ID.",
  calendar_unavailable: "Google Calendar is unavailable. Try again.",
  no_occurrence: "No date for this event falls before its end date.",
  not_attempted: "Not attempted because the Google session expired.",
};

function googleRecovery(reason?: string, status?: number) {
  if (reason === "accessNotConfigured") return "Enable the Google Calendar API in the Google Cloud project used by this connector.";
  if (reason === "insufficientPermissions") return "Grant Calendar access again, then retry.";
  if (status === 401) return "Reconnect your Google account, then retry.";
  if (status === 400) return "Google rejected the event data. Check its date, times and repeat settings.";
  if (status === 404) return "Google could not find the primary calendar for this account.";
  if (status === 429 || reason === "quotaExceeded" || reason === "rateLimitExceeded") return "Google Calendar hit a usage limit. Wait before retrying.";
  if (status === 403) return "Google denied access. Check your Calendar grant or your organization’s access policy.";
  return undefined;
}

// ---------- pure helpers ----------

function toDrafts(events: unknown): Draft[] {
  const list = Array.isArray(events) ? events.slice(0, MAX_EVENTS) : [];
  return list.map((raw, i) => {
    const e = (typeof raw === "object" && raw !== null ? raw : {}) as Partial<CalendarPlanInputEvent>;
    const days = Array.isArray(e.days)
      ? WEEKDAYS.filter((d) => e.days!.some((x) => typeof x === "string" && x.trim().toUpperCase() === d))
      : [];
    const date =
      typeof e.date === "string" && e.date ? e.date : typeof e.startDate === "string" ? e.startDate : "";
    const recurrence: Recurrence =
      e.recurrence === "weekly" || e.recurrence === "daily" || e.recurrence === "interval" || e.recurrence === "once"
        ? e.recurrence
        : days.length === 0 && date
          ? "once"
          : "weekly";
    const start = parseTime(e.start) ?? "";
    return {
      id: `p${i}`,
      title: typeof e.title === "string" ? e.title.slice(0, MAX_TITLE_LENGTH) : "",
      days,
      date,
      start,
      end: parseTime(e.end) ?? "",
      notes: typeof e.notes === "string" ? e.notes.slice(0, MAX_NOTES_LENGTH) : "",
      reminderMinutes:
        typeof e.reminderMinutes === "number" && Number.isInteger(e.reminderMinutes) ? e.reminderMinutes : null,
      recurrence,
      intervalDays:
        typeof e.intervalDays === "number" && Number.isInteger(e.intervalDays) ? e.intervalDays : 3,
      kind: e.kind === "block" || e.kind === "reminder" || e.kind === "info" ? e.kind : "",
      assumption: typeof e.assumption === "string" ? e.assumption : "",
      suggestedStart: !!start && e.suggested?.start === true,
      until: typeof e.until === "string" ? e.until : "",
    };
  });
}

function toRaw(d: Draft) {
  const interval = d.recurrence === "interval";
  return {
    title: d.title,
    days: d.recurrence === "weekly" || d.recurrence === "once" ? d.days : [],
    date: interval ? null : d.date || null,
    startDate: interval ? d.date || null : null,
    start: d.start || null,
    end: d.end || null,
    notes: d.notes || null,
    reminderMinutes: d.reminderMinutes,
    recurrence: d.recurrence,
    intervalDays: interval ? d.intervalDays : null,
    kind: d.kind || null,
    assumption: d.assumption || null,
    until: d.recurrence === "once" ? null : d.until || null,
    suggested: d.suggestedStart ? { start: true } : undefined,
  };
}

function normalizeRow(d: Draft, timezone: string, today: string): Row {
  const r = normalizePlan([toRaw(d)], { timezone, today });
  return r.ok ? { draft: d, event: r.events[0] ?? null, errors: [] } : { draft: d, event: null, errors: r.errors };
}

function rowErrorText(e: PlanError): string {
  if (e.field === "until") return "The end date must be on or after the start.";
  if (e.field === "end" && e.code === "invalid_time") return "Invalid end time.";
  return ROW_ERROR_TEXT[e.code] ?? "This event is not valid.";
}

/** Pattern fields for grouping; rows that failed validation fall back to the draft. */
function patternFields(row: Row) {
  if (row.event) return row.event;
  const d = row.draft;
  return {
    recurrence: d.recurrence,
    days: d.days,
    date: d.recurrence === "interval" ? undefined : d.date || undefined,
    startDate: d.recurrence === "interval" ? d.date || undefined : undefined,
    intervalDays: d.recurrence === "interval" ? d.intervalDays : undefined,
    until: d.until || undefined,
    start: d.start || undefined,
  };
}

function uniqueEvents(rows: Row[]): PlanEvent[] {
  const seen = new Set<string>();
  const out: PlanEvent[] = [];
  for (const r of rows) {
    if (r.event && !seen.has(r.event.key)) {
      seen.add(r.event.key);
      out.push(r.event);
    }
  }
  return out;
}

function reminderText(minutes: number | undefined): string {
  if (minutes === undefined) return "No reminder";
  if (minutes === 0) return "Reminder at start";
  return `Reminder ${minutes} min before`;
}

function randomKey(): string {
  try {
    if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch {
    // fall through
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** One planKey per plan; sessionStorage holds only this key. */
function loadPlanKey(propsKey: string): string {
  const storageKey = `oc-calendar-plan:${fnv1a64(propsKey).toString(16)}`;
  try {
    const saved = window.sessionStorage.getItem(storageKey);
    if (saved && /^[a-z0-9_-]{1,64}$/.test(saved)) return saved;
    const fresh = randomKey();
    window.sessionStorage.setItem(storageKey, fresh);
    return fresh;
  } catch {
    return randomKey();
  }
}

async function loadStatus(signal: AbortSignal): Promise<StatusState> {
  const res = await fetch("/api/calendar/status", { cache: "no-store", signal });
  if (!res.ok) return { kind: "error" };
  const body = (await res.json().catch(() => null)) as
    | { connected?: boolean; calendar?: boolean; timezone?: unknown }
    | null;
  if (!body || body.connected !== true) return body ? { kind: "connect" } : { kind: "error" };
  if (body.calendar !== true) return { kind: "grant" };
  return { kind: "ok", calendarTz: isValidTimeZone(body.timezone) ? body.timezone : undefined };
}

function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

function errorMessage(body: unknown, status: number): string {
  if (status === 401) return "Your Google session expired. Reconnect in Connectors, then try again.";
  const msg = (body as { error?: { message?: unknown } } | null)?.error?.message;
  // Server messages are fixed strings; never raw Google responses.
  return typeof msg === "string" && msg.length <= 200 ? msg : "The request failed. Try again.";
}

// ---------- reduced motion ----------

const MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeMotion(cb: () => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mq = window.matchMedia(MOTION_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeMotion,
    () => (typeof window !== "undefined" && !!window.matchMedia ? window.matchMedia(MOTION_QUERY).matches : false),
    () => true,
  );
}

// ---------- styles ----------

const inputStyle: CSSProperties = {
  border: "1px solid #e4e4e7",
  borderRadius: 9,
  padding: "7px 9px",
  font: "inherit",
  fontSize: 13.5,
  fontWeight: 400,
  background: "#fff",
  color: color.text,
  minWidth: 0,
};

const labelStyle: CSSProperties = { display: "grid", gap: 4, fontSize: 12.5, color: color.muted, fontWeight: 550, minWidth: 0 };

function CalendarGlyph({ size = 16 }: { size?: number }) {
  return <CalendarFilledGlyph size={size} />;
}

const textButton: CSSProperties = {
  border: "none",
  background: "none",
  padding: 0,
  font: "inherit",
  fontSize: 12.5,
  fontWeight: 600,
  color: color.link,
  cursor: "pointer",
};

function chip(on: boolean): CSSProperties {
  return {
    border: `1px solid ${on ? "#111" : color.divider}`,
    background: on ? "#111" : "#fff",
    color: on ? "#fff" : color.text,
    borderRadius: 9999,
    padding: "2px 9px",
    fontSize: 12,
    fontWeight: 600,
    cursor: "pointer",
  };
}

function tag(tone: "warning" | "danger" | "muted" | "success"): CSSProperties {
  const fg =
    tone === "warning" ? color.warning : tone === "danger" ? color.danger : tone === "success" ? color.success : color.muted;
  return {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    padding: "1px 7px",
    borderRadius: 9999,
    fontSize: 11,
    fontWeight: 600,
    color: fg,
    background: tone === "warning" ? "rgba(180, 83, 9, 0.08)" : "rgba(17,17,17,0.05)",
    whiteSpace: "nowrap",
  };
}

// ---------- component ----------

const EMPTY_EXISTING: readonly TimelineExistingEvent[] = [];

function eventOccursOnDate(event: PlanEvent, date: string): boolean {
  if (!date || event.until && date > event.until) return false;
  if (event.recurrence === "once") return event.date === date;
  if (event.recurrence === "daily") return !(event.date && date < event.date);
  if (event.recurrence === "weekly") {
    return !(event.date && date < event.date) && event.days.includes(weekdayOf(date));
  }
  if (event.recurrence === "interval") {
    if (!event.startDate || !event.intervalDays || date < event.startDate) return false;
    return daysBetween(date, event.startDate) % event.intervalDays === 0;
  }
  return false;
}

function findFreeSlots(
  date: string,
  durationMins: number,
  existing: readonly TimelineExistingEvent[],
): string[] {
  if (!Number.isFinite(durationMins) || durationMins <= 0) return [];
  const busy = existing
    .filter((e) => !e.allDay && !e.transparent && e.start.slice(0, 10) <= date && e.end > `${date}T00:00`)
    .map((e) => {
      const s = e.start.slice(0, 10) < date ? 0 : Number(e.start.slice(11, 13)) * 60 + Number(e.start.slice(14, 16));
      const end = e.end.slice(0, 10) > date ? 24 * 60 : Number(e.end.slice(11, 13)) * 60 + Number(e.end.slice(14, 16));
      return { s, end };
    });
  const candidates: string[] = [];
  for (let mins = 9 * 60; mins + durationMins <= 21 * 60; mins += 30) {
    const end = mins + durationMins;
    if (busy.some((b) => mins < b.end && b.s < end)) continue;
    candidates.push(`${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`);
    if (candidates.length >= 3) break;
  }
  return candidates;
}

function busySlotsOn(date: string, existing: readonly TimelineExistingEvent[]): Array<{ start: string; end: string }> {
  return existing
    .filter((e) => !e.allDay && !e.transparent && e.start.slice(0, 10) <= date && e.end > `${date}T00:00`)
    .map((e) => ({
      start: e.start.slice(0, 10) < date ? "00:00" : e.start.slice(11, 16),
      end: e.end.slice(0, 10) > date ? "24:00" : e.end.slice(11, 16),
    }));
}

function addMinutesHhmm(hhmm: string, mins: number): string {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return "";
  const total = Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) + mins;
  if (total === 1440) return "00:00";
  const wrapped = ((total % 1440) + 1440) % 1440;
  return `${String(Math.floor(wrapped / 60)).padStart(2, "0")}:${String(wrapped % 60).padStart(2, "0")}`;
}

export function CalendarPlan({ events, timezone }: CalendarPlanProps) {
  const propsKey = useMemo(() => JSON.stringify({ events: events ?? [], timezone: timezone ?? null }), [events, timezone]);

  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<{ attempt: number; value: StatusState } | null>(null);
  const [tzOverride, setTzOverride] = useState<string | null>(null);
  const [tzOpen, setTzOpen] = useState(false);
  const [plan, setPlan] = useState(() => ({ sourceKey: propsKey, drafts: toDrafts(events), edited: false }));
  const [openId, setOpenId] = useState<string | null>(null);
  const [selectedProposedId, setSelectedProposedId] = useState<string | null>(null);
  const [timelineToggle, setTimelineToggle] = useState<boolean | null>(null);
  const [keptConflicts, setKeptConflicts] = useState<Record<string, boolean>>({});
  const [confirming, setConfirming] = useState(false);
  const [conflicts, setConflicts] = useState<{
    key: string;
    value: Conflict[] | null;
    existingEvents: TimelineExistingEvent[];
    recovery?: string;
    grant?: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [sent, setSent] = useState<PlanEvent[] | null>(null);
  const [results, setResults] = useState<Record<string, EventResult>>({});
  const nextId = useRef(0);
  const planKeyRef = useRef<string | null>(null);
  const reducedMotion = useReducedMotion();

  // Props stream in while the model writes; follow them until the user edits
  // or a create attempt starts. Following props never creates anything.
  if (plan.sourceKey !== propsKey && !plan.edited && sent === null) {
    setPlan({ sourceKey: propsKey, drafts: toDrafts(events), edited: false });
  }

  useEffect(() => {
    const controller = new AbortController();
    loadStatus(controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setStatus({ attempt, value });
      })
      .catch((err) => {
        if (!isAbort(err) && !controller.signal.aborted) setStatus({ attempt, value: { kind: "error" } });
      });
    return () => controller.abort();
  }, [attempt]);

  const st = status && status.attempt === attempt ? status.value : null;
  const ok = st?.kind === "ok" ? st : null;
  const tz = tzOverride ?? (isValidTimeZone(timezone) ? timezone : null) ?? ok?.calendarTz ?? DEFAULT_TIMEZONE;
  // Computed only after the status effect ran, so server and client renders agree.
  const today = useMemo(() => (st ? todayIn(tz) : ""), [st, tz]);

  const rows = useMemo(
    () => (today ? plan.drafts.map((d) => normalizeRow(d, tz, today)) : []),
    [plan.drafts, tz, today],
  );
  const validEvents = useMemo(() => uniqueEvents(rows), [rows]);
  const creatable = useMemo(() => validEvents.filter((e) => !isInfo(e)), [validEvents]);
  const conflictKey = useMemo(
    () => (ok && creatable.length > 0 ? JSON.stringify({ e: creatable, tz, today }) : ""),
    [ok, creatable, tz, today],
  );

  const getPlanKey = () => {
    if (!planKeyRef.current) planKeyRef.current = loadPlanKey(plan.sourceKey);
    return planKeyRef.current;
  };
  const getPlanKeyRef = useRef(getPlanKey);
  useEffect(() => {
    getPlanKeyRef.current = getPlanKey;
  });

  // Debounced conflict check against the real calendar. Warnings only.
  useEffect(() => {
    if (!conflictKey) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch("/api/calendar/conflicts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        signal: controller.signal,
        body: JSON.stringify({ events: creatable, timezone: tz, startDate: today, planKey: getPlanKeyRef.current() }),
      })
        .then(async (res) => {
          const body = (await res.json().catch(() => null)) as
            | {
                conflicts?: unknown;
                existingEvents?: unknown;
                conflictsChecked?: unknown;
                upstreamStatus?: number;
                upstreamReason?: string;
                error?: { code?: string; message?: string };
              }
            | null;
          if (controller.signal.aborted) return;
          const checked = res.ok && body?.conflictsChecked !== false && Array.isArray(body?.conflicts);
          const existingEvents =
            checked && Array.isArray(body?.existingEvents) ? (body!.existingEvents as TimelineExistingEvent[]) : [];
          setConflicts({
            key: conflictKey,
            value: checked ? (body!.conflicts as Conflict[]) : null,
            existingEvents,
            recovery: checked ? undefined : googleRecovery(body?.upstreamReason, body?.upstreamStatus ?? (res.ok ? undefined : res.status)),
            grant: body?.upstreamReason === "insufficientPermissions" || body?.error?.code === "calendar_not_granted",
          });
        })
        .catch((err) => {
          if (!isAbort(err) && !controller.signal.aborted) {
            setConflicts({ key: conflictKey, value: null, existingEvents: [] });
          }
        });
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [conflictKey, creatable, tz, today]);

  if (!st) return <LoadingSkeleton lines={4} label="Loading calendar plan" />;

  const readOnly = !ok;
  const locked = sent !== null;
  const editable = !readOnly && !locked && !busy && !confirming;
  const conflictsFresh = conflicts && conflicts.key === conflictKey ? conflicts.value : undefined;
  const existingEvents = conflicts && conflicts.key === conflictKey ? conflicts.existingEvents : EMPTY_EXISTING;
  const eventResults = Object.values(results);
  const needsCalendarGrant = st.kind === "ok" && ((conflictsFresh === null && conflicts?.grant) ||
    eventResults.some((result) => result.upstreamReason === "insufficientPermissions"));
  const needsReconnect = eventResults.some((result) => result.error === "unauthorized");
  const warnings = new Map<string, Conflict[]>();
  for (const c of conflictsFresh ?? []) {
    warnings.set(c.eventKey, [...(warnings.get(c.eventKey) ?? []), c]);
    if (c.conflictsWith.source === "plan" && c.conflictsWith.eventKey) {
      const other = c.conflictsWith.eventKey;
      const mirror: Conflict = {
        eventKey: other,
        occurrenceStart: c.conflictsWith.start,
        conflictsWith: {
          summary: rows.find((r) => r.event?.key === c.eventKey)?.event?.title ?? "",
          start: c.occurrenceStart,
          end: c.occurrenceStart,
          source: "plan",
          eventKey: c.eventKey,
        },
      };
      warnings.set(other, [...(warnings.get(other) ?? []), mirror]);
    }
  }

  const timelineDate =
    plan.drafts.find((d) => d.date && d.start)?.date ??
    plan.drafts.find((d) => d.date)?.date ??
    today;
  const timelineProposed = rows
    .filter((r) => {
      if (!r.event || isInfo(r.event) || !r.event.start || !r.event.end) return false;
      return eventOccursOnDate(r.event, timelineDate);
    })
    .map((r) => ({
      id: r.draft.id,
      title: r.draft.title.trim() || "Untitled event",
      start: r.event!.start!,
      end: r.event!.end!,
      hasConflict: (warnings.get(r.event!.key)?.length ?? 0) > 0,
    }));
  const timelineHasContext =
    timelineProposed.length > 0 &&
    (existingEvents.some((e) => !e.allDay && e.start.slice(0, 10) <= timelineDate && e.end.slice(0, 10) >= timelineDate) ||
      (conflictsFresh?.length ?? 0) > 0);
  const showTimeline = timelineToggle ?? timelineHasContext;

  const hasErrors = rows.some((r) => r.errors.length > 0);
  const needTime = rows.filter((r) => r.event && !isInfo(r.event) && r.event.missing.includes("start")).length;
  const needDay = rows.filter((r) => r.event && !isInfo(r.event) && r.event.missing.includes("date")).length;
  const incomplete = rows.some((r) => r.event && !isInfo(r.event) && !isComplete(r.event));
  const count = creatable.length;

  const resultList = sent ? sent.map((e) => results[e.key]).filter(Boolean) : [];
  const failedEvents = sent ? sent.filter((e) => !results[e.key] || results[e.key].status === "failed") : [];
  const created = resultList.filter((r) => r.status === "created").length;
  const existed = resultList.filter((r) => r.status === "exists").length;
  const failed = resultList.filter((r) => r.status === "failed").length;

  const update = (id: string, patch: Partial<Draft>) =>
    setPlan((p) => ({ ...p, edited: true, drafts: p.drafts.map((d) => (d.id === id ? { ...d, ...patch } : d)) }));
  const remove = (id: string) => {
    setPlan((p) => ({ ...p, edited: true, drafts: p.drafts.filter((d) => d.id !== id) }));
    setOpenId(null);
  };
  const addRow = () => {
    const id = `n${nextId.current++}`;
    setPlan((p) => ({
      ...p,
      edited: true,
      drafts: [
        ...p.drafts,
        {
          id,
          title: "",
          days: [],
          date: "",
          start: "",
          end: "",
          notes: "",
          reminderMinutes: null,
          recurrence: "once",
          intervalDays: 3,
          kind: "",
          assumption: "",
          suggestedStart: false,
          until: "",
        },
      ],
    }));
    setOpenId(id);
  };

  const submit = async (list: PlanEvent[]) => {
    if (list.length === 0 || busy) return;
    setBusy(true);
    setRequestError(null);
    setOpenId(null);
    if (sent === null) setSent(list);
    try {
      const res = await fetch("/api/calendar/events", {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ planKey: getPlanKey(), events: list, timezone: tz, startDate: today }),
      });
      const body = (await res.json().catch(() => null)) as { results?: unknown } | null;
      if (!res.ok || !Array.isArray(body?.results)) {
        setRequestError(errorMessage(body, res.status));
        return;
      }
      const next: Record<string, EventResult> = {};
      for (const r of body.results as EventResult[]) {
        if (r && typeof r.key === "string") next[r.key] = r;
      }
      setResults((prev) => ({ ...prev, ...next }));
    } catch {
      setRequestError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      // Results, errors, and retries show in the plan card from here on.
      setConfirming(false);
      setBusy(false);
    }
  };

  const blockedReason =
    rows.length === 0 || count === 0
      ? "Add an event first."
      : hasErrors
        ? "Fix the highlighted events first."
        : needTime > 0
          ? `${needTime} ${needTime === 1 ? "event needs" : "events need"} a time.`
          : needDay > 0 || incomplete
            ? "Pick the days for every event first."
            : null;

  const zoneOptions = Array.from(new Set([tz, ...COMMON_ZONES]));
  const groups = groupPlanRows(rows.map((row) => ({ ...patternFields(row), row })));
  const infoCount = validEvents.length - count;

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <section className="oui-calendar-plan" aria-label="Calendar plan">
        <header className="oui-calendar-header">
          <span className="oui-calendar-header-icon"><CalendarGlyph /></span>
          <div>
          <div className="oui-calendar-title-row">
          <h3>Calendar plan</h3>
          <span>{tz}</span>
          {editable && !tzOpen && (
            <button type="button" style={textButton} onClick={() => setTzOpen(true)} aria-label="Change timezone">
              Change
            </button>
          )}
          {editable && tzOpen && (
            <select
              aria-label="Timezone"
              value={tz}
              autoFocus
              onChange={(e) => {
                if (isValidTimeZone(e.target.value)) setTzOverride(e.target.value);
                setTzOpen(false);
              }}
              onBlur={() => setTzOpen(false)}
              style={inputStyle}
            >
              {zoneOptions.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
          )}
          </div>
          {editable && <p>All suggested times are editable.</p>}
          </div>
          {timelineProposed.length > 0 && (
            <button
              type="button"
              className="oui-calendar-timeline-toggle"
              onClick={() => setTimelineToggle(!showTimeline)}
              aria-expanded={showTimeline}
            >
              {showTimeline ? "Hide timeline" : "Timeline"}
            </button>
          )}
        </header>

        {showTimeline && timelineDate && (
          <DayTimeline
            date={timelineDate}
            today={today}
            timezone={tz}
            existingEvents={existingEvents}
            proposedEvents={timelineProposed}
            selectedProposedId={selectedProposedId ?? timelineProposed[0]?.id ?? null}
            editable={editable}
            onSelectProposed={(id) => setSelectedProposedId(id)}
            onMoveProposed={(id, nextStart, nextEnd) => {
              update(id, { start: nextStart, end: nextEnd, suggestedStart: false });
            }}
          />
        )}

        {st.kind === "connect" && (
          <InlineCta
            text="Connect Gmail first, then add Calendar access to check conflicts and create these events."
            label="Open Connectors"
            href="/connectors"
          />
        )}
        {st.kind === "grant" && (
          <InlineCta
            text="Calendar access is needed to check conflicts and create these events."
            label="Grant Calendar access"
            href="/api/gmail/auth/start?mode=calendar"
          />
        )}
        {st.kind === "error" && (
          <ErrorState
            title="Couldn't check Google Calendar"
            message="The calendar status request failed."
            onRetry={() => setAttempt((a) => a + 1)}
          />
        )}
        {conflictsFresh === null && (
          <div role="status" className="oui-calendar-warning">
            Conflicts were not checked. {conflicts?.recovery ?? "Check your calendar before adding these events."}
          </div>
        )}
        {needsCalendarGrant && (
          <InlineCta text="Google needs you to reauthorize Calendar access." label="Grant Calendar access" href="/api/gmail/auth/start?mode=calendar" />
        )}
        {needsReconnect && (
          <InlineCta text="Your Google session expired." label="Reconnect Google" href="/connectors" />
        )}

        {rows.length === 0 && <div style={mutedText}>No events yet.</div>}

        {groups.map((g) => (
          <section key={g.id} className="oui-calendar-day" aria-label={g.label}>
            <h4><CalendarGlyph />{g.label}</h4>
            {g.items.map(({ row }) => (
              <PlanLine
                key={row.draft.id}
                row={row}
                today={today}
                editable={editable}
                open={openId === row.draft.id}
                reducedMotion={reducedMotion}
                existingEvents={existingEvents}
                warnings={row.event ? (warnings.get(row.event.key) ?? []) : []}
                kept={Boolean(row.event && keptConflicts[row.event.key])}
                onKeepBoth={() => {
                  if (row.event) {
                    setKeptConflicts((prev) => ({ ...prev, [row.event!.key]: true }));
                  }
                }}
                result={row.event ? results[row.event.key] : undefined}
                onToggle={() => {
                  setSelectedProposedId(row.draft.id);
                  setOpenId((cur) => (cur === row.draft.id ? null : row.draft.id));
                }}
                onChange={(patch) => update(row.draft.id, patch)}
                onRemove={() => remove(row.draft.id)}
              />
            ))}
          </section>
        ))}

        {(editable || (ok && !locked && !confirming)) && (
          <div className="oui-calendar-actions">
            {editable && (
            <button
              type="button"
              onClick={addRow}
              disabled={plan.drafts.length >= MAX_EVENTS}
              style={{ ...textButton, opacity: plan.drafts.length >= MAX_EVENTS ? 0.55 : 1 }}
            >
              + Add event
            </button>
            )}
            {ok && !locked && !confirming && (
            <button
              type="button"
              disabled={!!blockedReason}
              onClick={() => {
                setOpenId(null);
                setConfirming(true);
              }}
              className="oui-calendar-submit"
            >
              <CalendarGlyph />
              Add to Google Calendar
            </button>
            )}
            {blockedReason && <span className="oui-calendar-action-note" style={mutedText}>{blockedReason}</span>}
          </div>
        )}

        {sent && resultList.length > 0 && (
          <div style={{ display: "grid", gap: 6 }}>
            {created > 0 && (
              <div role="status" style={{ fontWeight: 600, fontSize: 13.5 }}>
                <CheckMark size={16} /> Added {created} {created === 1 ? "event" : "events"} to Google Calendar.
              </div>
            )}
            <div style={mutedText}>
              {created} created, {existed} already existed, {failed} failed.
            </div>
            {failedEvents.length > 0 && (
              <div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void submit(failedEvents)}
                  style={{ ...pillButton(false), opacity: busy ? 0.55 : 1 }}
                >
                  {busy ? "Retrying…" : `Retry failed (${failedEvents.length})`}
                </button>
                {created === 0 && existed === 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    style={{ ...textButton, marginInlineStart: 10 }}
                    onClick={() => {
                      setSent(null);
                      setResults({});
                      setRequestError(null);
                    }}
                  >
                    Edit plan
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {requestError && (
          <div role="alert" style={{ color: color.danger, fontSize: 12.5 }}>
            {requestError}
            {sent && failedEvents.length > 0 && resultList.length === 0 && (
              <>
                {" "}
                <button type="button" style={textButton} disabled={busy} onClick={() => void submit(failedEvents)}>
                  Retry
                </button>
              </>
            )}
          </div>
        )}
      </section>

      {confirming && ok && (
        <ConfirmationPreview
          title="Add to Google Calendar?"
          confirmLabel={`Create ${count} ${count === 1 ? "event" : "events"}`}
          onConfirm={() => void submit(creatable)}
          onCancel={
            locked
              ? undefined
              : () => {
                  setConfirming(false);
                  setRequestError(null);
                }
          }
          busy={busy}
          disabled={locked || !!blockedReason}
          note={`Times are in ${tz}.`}
        >
          <div style={{ display: "grid", gap: 6 }}>
            <div>
              These {count} {count === 1 ? "event" : "events"} will be created in your Google Calendar ({tz})
              {infoCount > 0 && `; ${infoCount} info ${infoCount === 1 ? "row is" : "rows are"} not added`}:
            </div>
            <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 3 }}>
              {creatable.map((e) => (
                <li key={e.key}>
                  <span style={{ fontWeight: 600 }}>{e.title}</span>
                  <span style={{ color: color.muted }}>
                    {" "}
                    · {patternOf(e).label} · {e.start ? formatPlanTime(e.start) : ""}
                    {e.start && e.end ? `–${formatPlanTime(e.end)}` : ""} · {reminderText(e.reminderMinutes)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </ConfirmationPreview>
      )}
    </div>
  );
}

function InlineCta({ text, label, href }: { text: string; label: string; href: string }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        flexWrap: "wrap",
        padding: "8px 10px",
        borderRadius: 10,
        background: "rgba(17,17,17,0.04)",
        fontSize: 12.5,
      }}
    >
      <span style={{ color: color.text, flex: "1 1 200px" }}>{text}</span>
      <a href={href} style={{ ...pillButton(true), textDecoration: "none" }}>
        {label}
      </a>
    </div>
  );
}

// ---------- line ----------

function PlanLine({
  row,
  today,
  editable,
  open,
  reducedMotion,
  existingEvents,
  warnings,
  kept,
  onKeepBoth,
  result,
  onToggle,
  onChange,
  onRemove,
}: {
  row: Row;
  today: string;
  editable: boolean;
  open: boolean;
  reducedMotion: boolean;
  existingEvents: readonly TimelineExistingEvent[];
  warnings: Conflict[];
  kept: boolean;
  onKeepBoth: () => void;
  result?: EventResult;
  onToggle: () => void;
  onChange: (patch: Partial<Draft>) => void;
  onRemove: () => void;
}) {
  const panelId = useId();
  const { draft: d, event, errors } = row;
  const info = event ? isInfo(event) : d.kind === "info";
  const needsTime = !info && !!event?.missing.includes("start");
  const needsDay = !info && !!event?.missing.includes("date");
  const link = safeHttpUrl(result?.htmlLink);
  const minutes = event?.start && event.end ? durationMinutes(event.start, event.end) : null;
  const title = d.title.trim() || "Untitled event";

  const tags: ReactNode[] = [];
  if (info) tags.push(<span key="info" style={tag("muted")}>Not added to calendar</span>);
  if (event?.suggested?.start) tags.push(<span key="sug" style={tag("muted")}>Suggested</span>);
  if (!info && event?.kind === "reminder") tags.push(<span key="rem" style={tag("muted")}>Reminder</span>);
  else if (!info && minutes !== null) tags.push(<span key="dur" style={tag("muted")}>{formatDuration(minutes)}</span>);
  if (needsDay) tags.push(<span key="day" style={tag("warning")}>Day needed</span>);
  errors.forEach((e, i) =>
    tags.push(
      <span key={`e${i}`} style={tag("danger")}>
        {rowErrorText(e)}
      </span>,
    ),
  );
  if (result?.status === "created" || result?.status === "exists") {
    tags.push(
      <span key="res" style={tag(result.status === "created" ? "success" : "muted")}>
        {result.status === "created" ? "Created" : "Already existed"}
        {link && (
          <a href={link} target="_blank" rel="noopener noreferrer" style={{ color: color.link }}>
            Open in Calendar
          </a>
        )}
      </span>,
    );
  }
  if (result?.status === "failed") {
    tags.push(
      <span key="res" style={{ ...tag("danger"), whiteSpace: "normal" }}>
        Failed{result.upstreamStatus ? ` (Google HTTP ${result.upstreamStatus})` : ""}: {googleRecovery(result.upstreamReason, result.upstreamStatus) ?? RESULT_ERROR_TEXT[result.error ?? ""] ?? "Couldn't create this event."}
      </span>,
    );
  }

  return (
    <div className="oui-calendar-event">
      <div className="oui-calendar-event-line">
        <span
          style={{
            fontSize: 15,
            fontVariantNumeric: "tabular-nums",
            color: info ? color.muted : color.text,
            fontWeight: 600,
          }}
        >
          {info ? "—" : event?.start ? formatPlanTime(event.start) : ""}
        </span>
        {needsTime && (() => {
          const hintsAllDay = /\ball[- ]day\b/i.test(`${event?.assumption ?? ""} ${event?.notes ?? ""}`);
          return (
            <span className="oui-calendar-time-needed">
              <span style={tag(hintsAllDay ? "muted" : "warning")}>
                {hintsAllDay ? "Pick start time" : "Time needed"}
              </span>
              {editable && (
                <DarkTimePicker
                  value={d.start}
                  date={d.date || today}
                  busySlots={d.date ? busySlotsOn(d.date, existingEvents) : []}
                  label={`Time for ${title}`}
                  onChange={(hhmm) => onChange({ start: hhmm, suggestedStart: false })}
                  onStepDate={(nextDate) => onChange({ date: nextDate })}
                />
              )}
            </span>
          );
        })()}
        <span
          style={{
            fontSize: 15,
            color: info ? color.muted : color.text,
            fontWeight: info ? 500 : 600,
            overflowWrap: "anywhere",
            minWidth: 0,
          }}
        >
          {title}
          {tags.length > 0 && (
            <span style={{ display: "inline-flex", gap: 4, flexWrap: "wrap", marginLeft: 8, verticalAlign: "middle" }}>
              {tags}
            </span>
          )}
        </span>
        {editable && (
          <button type="button" style={textButton} aria-expanded={open} aria-controls={panelId} onClick={onToggle}>
            {open ? "Done" : "Edit"}
          </button>
        )}
      </div>

      {(event?.notes || event?.assumption) && (
        <div className="oui-calendar-event-note">
          {event.notes}
          {event.notes && event.assumption ? " · " : ""}
          {event.assumption && <em>{event.assumption}</em>}
        </div>
      )}

      {warnings.length > 0 && (() => {
        const conflictDate = warnings[0].occurrenceStart.slice(0, 10);
        const dur = minutes ?? 60;
        const freeSlots = editable && !kept ? findFreeSlots(conflictDate, dur, existingEvents) : [];
        return (
          <div className="oui-calendar-conflict-box" data-kept={kept ? "true" : undefined}>
            <div className="oui-calendar-conflict-title">
              <span>{kept ? "Overlap acknowledged" : "Conflict detected"}</span>
              {!kept && editable && (
                <button type="button" className="oui-calendar-keep-btn" onClick={onKeepBoth}>
                  Keep both
                </button>
              )}
            </div>
            {warnings.slice(0, MAX_WARNINGS_PER_ROW).map((w, i) => {
              const href = safeHttpUrl(w.conflictsWith.htmlLink);
              const name = w.conflictsWith.summary || "a busy time";
              return (
                <div key={i} className="oui-calendar-conflict-row">
                  <span>
                    Overlaps with{" "}
                    {href ? (
                      <a href={href} target="_blank" rel="noopener noreferrer" style={{ color: color.link, fontWeight: 550 }}>
                        {name}
                      </a>
                    ) : (
                      <strong>{name}</strong>
                    )}
                    {w.conflictsWith.source === "plan" ? " (in this plan)" : ""} · {formatPlanDate(w.occurrenceStart.slice(0, 10))}
                  </span>
                </div>
              );
            })}
            {warnings.length > MAX_WARNINGS_PER_ROW && (
              <div style={{ fontSize: 11.5, color: color.muted }}>
                and {warnings.length - MAX_WARNINGS_PER_ROW} more overlaps
              </div>
            )}
            {freeSlots.length > 0 && (
              <div className="oui-calendar-free-slots">
                <span style={{ fontSize: 11.5, color: color.muted }}>Free slots:</span>
                {freeSlots.map((slot) => (
                  <button
                    key={slot}
                    type="button"
                    className="oui-calendar-slot-btn"
                    onClick={() =>
                      onChange({
                        start: slot,
                        end: addMinutesHhmm(slot, dur),
                        suggestedStart: false,
                      })
                    }
                  >
                    Move to {formatPlanTime(slot)}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {editable && (
        <div
          id={panelId}
          aria-hidden={!open}
          inert={!open}
          style={{
            display: "grid",
            gridTemplateRows: open ? "1fr" : "0fr",
            opacity: open ? 1 : 0,
            transition: reducedMotion ? "none" : "grid-template-rows 200ms ease, opacity 200ms ease",
          }}
        >
          <div style={{ overflow: open ? "visible" : "hidden", minHeight: 0 }}>
            {open && <EditPanel draft={d} event={event} today={today} existingEvents={existingEvents} onChange={onChange} onRemove={onRemove} />}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- edit panel ----------

function EditPanel({
  draft: d,
  event,
  today,
  existingEvents,
  onChange,
  onRemove,
}: {
  draft: Draft;
  event: PlanEvent | null;
  today: string;
  existingEvents: readonly TimelineExistingEvent[];
  onChange: (patch: Partial<Draft>) => void;
  onRemove: () => void;
}) {
  const kind = d.kind || event?.kind || "block";
  const startShown = d.start || event?.start || "";
  const endShown = d.end || event?.end || "";
  const busyForDate = useMemo(
    () => (d.date ? busySlotsOn(d.date, existingEvents) : []),
    [d.date, existingEvents],
  );
  const reminderOptions = Array.from(
    new Set([...REMINDERS, ...(d.reminderMinutes !== null ? [d.reminderMinutes] : [])]),
  ).sort((a, b) => a - b);

  return (
    <div className="oui-calendar-editor">
      <label style={labelStyle}>
        Title
        <input
          value={d.title}
          autoFocus
          maxLength={MAX_TITLE_LENGTH}
          placeholder="Event title"
          onChange={(e) => onChange({ title: e.target.value })}
          style={{ ...inputStyle, fontWeight: 600 }}
        />
      </label>

      <div className="oui-calendar-fields">
        <div style={labelStyle}>
          <span>Start</span>
          <DarkTimePicker
            value={startShown}
            date={d.date || today}
            busySlots={busyForDate}
            disabled={kind === "info"}
            label="Start time"
            onChange={(hhmm) => onChange({ start: hhmm, suggestedStart: false })}
            onStepDate={(nextDate) => onChange({ date: nextDate })}
          />
        </div>
        <div style={labelStyle}>
          <span>End</span>
          <DarkTimePicker
            value={endShown}
            date={d.date || today}
            busySlots={busyForDate}
            disabled={kind === "info" || !startShown}
            label="End time"
            placeholder="Default"
            onChange={(hhmm) => onChange({ end: hhmm, start: d.start || startShown })}
          />
        </div>
        <div style={labelStyle}>
          <span>Type</span>
          <DarkSelectPicker
            value={kind}
            label="Event type"
            options={[
              { value: "block", label: "Time block" },
              { value: "reminder", label: "Reminder (15 min)" },
              { value: "info", label: "Note only (not created)" },
            ]}
            onChange={(val) => onChange({ kind: val as PlanKind, end: "" })}
          />
        </div>
        <div style={labelStyle}>
          <span>Reminder</span>
          <DarkSelectPicker
            value={d.reminderMinutes === null ? "" : String(d.reminderMinutes)}
            disabled={kind === "info"}
            label="Reminder"
            options={[
              { value: "", label: kind === "reminder" ? "Default (10 min)" : "None" },
              ...reminderOptions.map((m) => ({
                value: String(m),
                label: m === 0 ? "At start" : `${m} min before`,
              })),
            ]}
            onChange={(val) => onChange({ reminderMinutes: val === "" ? null : Number(val) })}
          />
        </div>
      </div>

      <div className="oui-calendar-fields">
        <div style={labelStyle}>
          <span>Repeat</span>
          <DarkSelectPicker
            value={d.recurrence}
            label="Repeat"
            options={[
              { value: "weekly", label: "Weekly" },
              { value: "daily", label: "Every day" },
              { value: "interval", label: "Every N days" },
              { value: "once", label: "Once" },
            ]}
            onChange={(val) => onChange({ recurrence: val as Recurrence })}
          />
        </div>
        {d.recurrence === "interval" && (
          <label style={labelStyle}>
            Every
            <input
              type="number"
              min={MIN_INTERVAL_DAYS}
              max={MAX_INTERVAL_DAYS}
              value={d.intervalDays}
              onChange={(e) => onChange({ intervalDays: Math.trunc(Number(e.target.value)) || 0 })}
              style={{ ...inputStyle, width: 64 }}
            />
          </label>
        )}
        <div style={labelStyle}>
          <span>{d.recurrence === "once" ? "Date" : d.recurrence === "interval" ? "Starting" : "Starts (optional)"}</span>
          <DarkDatePicker
            value={d.date}
            today={today}
            minDate={d.recurrence === "once" ? today : undefined}
            label={d.recurrence === "once" ? "Date" : "Start date"}
            onChange={(iso) => onChange({ date: iso })}
          />
        </div>
        {d.recurrence !== "once" && (
          <div style={labelStyle}>
            <span>Until (optional)</span>
            <DarkDatePicker
              value={d.until}
              today={today}
              minDate={d.date || today}
              label="End date"
              onChange={(iso) => onChange({ until: iso })}
            />
          </div>
        )}
      </div>

      {d.recurrence === "weekly" && (
        <div role="group" aria-label="Days" style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          {WEEKDAYS.map((day) => {
            const on = d.days.includes(day);
            return (
              <button
                key={day}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  onChange({
                    days: on ? d.days.filter((x) => x !== day) : WEEKDAYS.filter((x) => x === day || d.days.includes(x)),
                  })
                }
                style={chip(on)}
              >
                {DAY_LABEL[day]}
              </button>
            );
          })}
        </div>
      )}

      <label style={labelStyle}>
        Note
        <textarea
          value={d.notes}
          maxLength={MAX_NOTES_LENGTH}
          rows={d.notes ? 2 : 1}
          placeholder="Your note (optional)"
          onChange={(e) => onChange({ notes: e.target.value })}
          style={{ ...inputStyle, resize: "vertical", fontWeight: 400, fontFamily: "inherit" }}
        />
      </label>

      <div>
        <button type="button" onClick={onRemove} style={{ ...textButton, color: color.danger }}>
          Remove event
        </button>
      </div>
    </div>
  );
}

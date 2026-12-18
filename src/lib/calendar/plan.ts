// Calendar plan core (Requirements 15.16, 15.17). Pure and browser-safe: no
// `server-only`, no Node APIs, relative `.ts` imports only, so the
// CalendarPlan component, the server routes, and plain `node --test` share it.
//
// A plan is what the model proposes from the user's words. It is untrusted:
// `normalizePlan` validates every field and flags assumed or missing values.
// Notes stay user-entered text and are never treated as verified facts.
//
// Times are local wall-clock strings in one IANA timezone. Google accepts a
// `dateTime` without an offset plus a `timeZone`, so no timezone math is done.

export type Weekday = "MO" | "TU" | "WE" | "TH" | "FR" | "SA" | "SU";

export type Recurrence = "weekly" | "daily" | "interval" | "once";

/**
 * "block" holds time (default 60 min), "reminder" is a short nudge (default
 * 15 min), "info" is a display-only row (e.g. a rest day) that is never sent
 * to Google Calendar and never takes part in conflict checks.
 */
export type PlanKind = "block" | "reminder" | "info";

export interface PlanEvent {
  key: string;
  title: string;
  /** Weekly only; empty for daily and interval events. */
  days: Weekday[];
  /** YYYY-MM-DD. One-time date, or the first allowed date of a weekly/daily event. */
  date?: string;
  /** HH:MM, 24 h. */
  start?: string;
  /** HH:MM, 24 h. "00:00" after a later start means midnight at the end of the day. */
  end?: string;
  durationAssumed?: boolean;
  notes?: string;
  reminderMinutes?: number;
  recurrence: Recurrence;
  /** Interval only: repeat every N days (2–30). */
  intervalDays?: number;
  /** Interval only: YYYY-MM-DD anchor; the cycle's first day. */
  startDate?: string;
  kind: PlanKind;
  /** Values filled in by a default rather than by the user. */
  suggested?: { start?: boolean };
  /** How the plan interpreted the user's words, shown by the UI. Never a verified fact. */
  assumption?: string;
  /** YYYY-MM-DD, inclusive. Repeating events only. */
  until?: string;
  missing: ("start" | "date")[];
}

/** A model- or UI-supplied event before `normalizePlan` validates it. */
export interface RawPlanEvent {
  title: string;
  days?: string[] | null;
  date?: string | null;
  start?: string | null;
  end?: string | null;
  notes?: string | null;
  reminderMinutes?: number | null;
  recurrence?: Recurrence | null;
  intervalDays?: number | null;
  startDate?: string | null;
  kind?: PlanKind | null;
  assumption?: string | null;
  until?: string | null;
}

export type PlanErrorCode =
  | "invalid_plan"
  | "too_many_events"
  | "invalid_timezone"
  | "invalid_title"
  | "invalid_day"
  | "invalid_date"
  | "date_in_past"
  | "invalid_time"
  | "end_before_start"
  | "invalid_notes"
  | "invalid_reminder"
  | "invalid_recurrence"
  | "invalid_interval"
  | "invalid_kind";

export interface PlanError {
  index: number;
  field: string;
  code: PlanErrorCode;
}

export type NormalizeResult =
  | { ok: true; events: PlanEvent[] }
  | { ok: false; errors: PlanError[] };

export const MAX_EVENTS = 30;
export const MAX_TITLE_LENGTH = 100;
export const MAX_NOTES_LENGTH = 500;
export const MAX_REMINDER_MINUTES = 40_320; // Google's limit: 4 weeks
export const DEFAULT_DURATION_MINUTES = 60;
export const REMINDER_DURATION_MINUTES = 15;
export const DEFAULT_REMINDER_POPUP_MINUTES = 10;
export const MIN_INTERVAL_DAYS = 2;
export const MAX_INTERVAL_DAYS = 30;
export const MAX_ASSUMPTION_LENGTH = 200;
export const CONFLICT_WINDOW_DAYS = 14;
export const DEFAULT_TIMEZONE = "Asia/Kolkata";
export const CREATED_BY = "Created by OpenUI Companion";

export interface DefaultTime {
  id: string;
  /** Tested against the event title. */
  pattern: RegExp;
  /** HH:MM, 24 h. */
  start: string;
  kind: "block" | "reminder";
}

/**
 * Suggested start times when the user gave none. First match wins. Callers can
 * pass their own list to `normalizePlan` through `opts.defaults`.
 */
export const DEFAULT_TIMES: readonly DefaultTime[] = [
  {
    id: "workout",
    pattern: /\b(workouts?|gym|exercises?|run|running|dips|pull[- ]?ups?|push(?:[- ]?ups?)?|legs|training)\b/i,
    start: "08:00",
    kind: "block",
  },
  { id: "cooking", pattern: /\b(cook|cooking|meals?|lunch|protein)\b/i, start: "13:00", kind: "reminder" },
  { id: "coding", pattern: /\b(code|coding|study|studying)\b/i, start: "14:00", kind: "reminder" },
];

/** "Rest", "Rest day", "Gym rest day": an all-day-free informational row. */
const REST_RE = /^\s*rest\s*$|\brest\s+day\b/i;
/** The user asked for held time explicitly. */
const EXPLICIT_BLOCK_RE = /\b(time[- ]?block|block)\b/i;

const WEEKDAYS: Weekday[] = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

const DAY_ALIASES: Record<string, Weekday> = {
  mo: "MO", mon: "MO", monday: "MO",
  tu: "TU", tue: "TU", tues: "TU", tuesday: "TU",
  we: "WE", wed: "WE", wednesday: "WE",
  th: "TH", thu: "TH", thur: "TH", thurs: "TH", thursday: "TH",
  fr: "FR", fri: "FR", friday: "FR",
  sa: "SA", sat: "SA", saturday: "SA",
  su: "SU", sun: "SU", sunday: "SU",
};

// ---------- hashing (FNV-1a 64-bit via BigInt; target is ES2017, so no literals) ----------

const FNV64_OFFSET = BigInt("0xcbf29ce484222325");
const FNV64_PRIME = BigInt("0x100000001b3");
const MASK64 = (BigInt(1) << BigInt(64)) - BigInt(1);

export function fnv1a64(input: string): bigint {
  let h = FNV64_OFFSET;
  for (const byte of new TextEncoder().encode(input)) {
    h ^= BigInt(byte);
    h = (h * FNV64_PRIME) & MASK64;
  }
  return h;
}

function hex64(value: bigint): string {
  return value.toString(16).padStart(16, "0");
}

const BASE32HEX = "0123456789abcdefghijklmnopqrstuv";

/**
 * Deterministic Google Calendar event ID: 26 lowercase base32hex characters
 * (128 bits from two FNV-1a 64 hashes). Retrying an insert with the same ID
 * returns 409, which callers report as "already created".
 */
export function eventId(planKey: string, eventKey: string, accountSub: string): string {
  const input = `${accountSub}\u0000${planKey}\u0000${eventKey}`;
  const h1 = fnv1a64(`oc-event-1\u0000${input}`);
  const h2 = fnv1a64(`oc-event-2\u0000${input}\u0000${hex64(h1)}`);
  let n = (h1 << BigInt(64)) | h2;
  let out = "";
  for (let i = 0; i < 26; i++) {
    out = BASE32HEX[Number(n & BigInt(31))] + out;
    n >>= BigInt(5);
  }
  return out;
}

/** Stable plan key from its event keys (order-independent). */
export function planKeyOf(events: readonly Pick<PlanEvent, "key">[]): string {
  return hex64(fnv1a64(events.map((e) => e.key).sort().join(",")));
}

// ---------- dates and times ----------

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === value;
}

export function addDays(date: string, days: number): string {
  const m = DATE_RE.exec(date)!;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  return d.toISOString().slice(0, 10);
}

export function weekdayOf(date: string): Weekday {
  const m = DATE_RE.exec(date)!;
  const day = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
  return WEEKDAYS[(day + 6) % 7];
}

/** Whole days from `b` to `a` (a − b). */
export function daysBetween(a: string, b: string): number {
  const ma = DATE_RE.exec(a)!;
  const mb = DATE_RE.exec(b)!;
  const ta = Date.UTC(Number(ma[1]), Number(ma[2]) - 1, Number(ma[3]));
  const tb = Date.UTC(Number(mb[1]), Number(mb[2]) - 1, Number(mb[3]));
  return Math.round((ta - tb) / 86_400_000);
}

export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 64) return false;
  if (!/^[A-Za-z][A-Za-z0-9_+\-]*(\/[A-Za-z0-9_+\-]+){0,2}$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Today's local date (YYYY-MM-DD) in the given IANA timezone. */
export function todayIn(timezone: string, now: number = Date.now()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function toMinutes(hhmm: string): number {
  return Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
}

function fromMinutes(total: number): string {
  const m = ((total % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
}

/**
 * Parses "8 AM", "8:30pm", "4pm", "16:00", "noon", "midnight" into "HH:MM".
 * Returns null when the text is not a clear time (bare "8" is ambiguous).
 */
export function parseTime(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim().toLowerCase().replace(/\./g, "").replace(/\s+/g, " ");
  if (s === "noon" || s === "midday" || s === "12 noon") return "12:00";
  if (s === "midnight" || s === "12 midnight") return "00:00";
  let m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(s);
  if (m) return `${pad2(Number(m[1]))}:${m[2]}`;
  m = /^(\d{1,2})(?::([0-5]\d))? ?(am|pm|a|p)$/.exec(s);
  if (m) {
    const h = Number(m[1]);
    if (h < 1 || h > 12) return null;
    const pm = m[3].startsWith("p");
    return `${pad2((h % 12) + (pm ? 12 : 0))}:${m[2] ?? "00"}`;
  }
  return null;
}

/** End in minutes from the start day's midnight; past 1440 means the next day. */
function endMinutes(start: string, end: string): number {
  const s = toMinutes(start);
  const e = toMinutes(end);
  return e <= s ? e + 1440 : e;
}

// ---------- normalization ----------

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanText(value: string, keepNewlines: boolean): string {
  const noControls = keepNewlines
    ? value.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, "")
    : value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ");
  return keepNewlines
    ? noControls.replace(/[ \t]+/g, " ").trim()
    : noControls.replace(/\s+/g, " ").trim();
}

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === "string" && value.trim() === "");
}

type KeyFields = Pick<
  PlanEvent,
  "title" | "days" | "date" | "start" | "end" | "notes" | "reminderMinutes" | "recurrence" | "intervalDays" | "startDate" | "kind" | "until"
>;

/**
 * Event key over every field that changes what is created. The original nine
 * fields come first; the newer fields (kind, intervalDays, startDate) are
 * appended only when they differ from the old behaviour, so weekly/once blocks
 * keep the keys (and Google event IDs) they had before.
 */
function computeKey(e: KeyFields): string {
  const fields: unknown[] = [
    e.title,
    e.days,
    e.date ?? "",
    e.start ?? "",
    e.end ?? "",
    e.notes ?? "",
    e.reminderMinutes ?? "",
    e.recurrence,
    e.until ?? "",
  ];
  if (e.kind !== "block" || e.intervalDays !== undefined || e.startDate !== undefined) {
    fields.push(e.kind, e.intervalDays ?? "", e.startDate ?? "");
  }
  return hex64(fnv1a64(JSON.stringify(fields)));
}

function matchDefault(title: string, defaults: readonly DefaultTime[]): DefaultTime | undefined {
  return defaults.find((d) => d.pattern.test(title));
}

function normalizeEvent(
  raw: unknown,
  index: number,
  today: string,
  errors: PlanError[],
  defaults: readonly DefaultTime[],
): PlanEvent | null {
  const fail = (field: string, code: PlanErrorCode) => {
    errors.push({ index, field, code });
    return null;
  };
  if (!isObject(raw)) return fail("event", "invalid_plan");

  // Title
  if (typeof raw.title !== "string") return fail("title", "invalid_title");
  const title = cleanText(raw.title, false).slice(0, MAX_TITLE_LENGTH).trim();
  if (!title) return fail("title", "invalid_title");

  // Days
  const days: Weekday[] = [];
  if (raw.days !== undefined && raw.days !== null) {
    if (!Array.isArray(raw.days) || raw.days.length > 7) return fail("days", "invalid_day");
    for (const d of raw.days) {
      const code = typeof d === "string" ? DAY_ALIASES[d.trim().toLowerCase()] : undefined;
      if (!code) return fail("days", "invalid_day");
      if (!days.includes(code)) days.push(code);
    }
    days.sort((a, b) => WEEKDAYS.indexOf(a) - WEEKDAYS.indexOf(b));
  }

  // Date; `startDate` is accepted as an alias when `date` is blank.
  let date: string | undefined;
  const rawDate = isBlank(raw.date) ? raw.startDate : raw.date;
  if (!isBlank(rawDate)) {
    if (!isValidDate(rawDate)) return fail(isBlank(raw.date) ? "startDate" : "date", "invalid_date");
    date = rawDate;
  }

  // Recurrence
  let recurrence: Recurrence;
  if (isBlank(raw.recurrence)) {
    recurrence = days.length === 0 && date ? "once" : "weekly";
  } else if (
    raw.recurrence === "weekly" ||
    raw.recurrence === "daily" ||
    raw.recurrence === "interval" ||
    raw.recurrence === "once"
  ) {
    recurrence = raw.recurrence;
  } else {
    return fail("recurrence", "invalid_recurrence");
  }

  // Interval: every N days from an anchor date (default today).
  let intervalDays: number | undefined;
  let startDate: string | undefined;
  if (recurrence === "interval") {
    const n = raw.intervalDays;
    if (typeof n !== "number" || !Number.isInteger(n) || n < MIN_INTERVAL_DAYS || n > MAX_INTERVAL_DAYS) {
      return fail("intervalDays", "invalid_interval");
    }
    intervalDays = n;
    startDate = date ?? today;
    date = undefined;
    days.length = 0;
  }
  if (recurrence === "daily") days.length = 0;

  const missing: PlanEvent["missing"] = [];
  if (recurrence === "weekly" && days.length === 0) {
    if (date) days.push(weekdayOf(date));
    else missing.push("date");
  }
  if (recurrence === "once" && !date && days.length === 0) missing.push("date");
  if (recurrence === "once" && date && date < today) return fail("date", "date_in_past");

  // Until (repeating events only)
  let until: string | undefined;
  if (recurrence !== "once" && !isBlank(raw.until)) {
    if (!isValidDate(raw.until)) return fail("until", "invalid_date");
    if (raw.until < (date ?? startDate ?? today)) return fail("until", "invalid_date");
    until = raw.until;
  }

  // Kind: explicit, else inferred from the title.
  const hasStart = !isBlank(raw.start);
  const hasEnd = !isBlank(raw.end);
  const match = matchDefault(title, defaults);
  let kind: PlanKind;
  if (isBlank(raw.kind)) {
    if (REST_RE.test(title)) kind = "info";
    else if (!match) kind = "block";
    else if (match.kind === "reminder") {
      const explicitBlock =
        EXPLICIT_BLOCK_RE.test(title) || (typeof raw.notes === "string" && EXPLICIT_BLOCK_RE.test(raw.notes));
      kind = explicitBlock || (hasStart && hasEnd) ? "block" : "reminder";
    } else kind = match.kind;
  } else if (raw.kind === "block" || raw.kind === "reminder" || raw.kind === "info") {
    kind = raw.kind;
  } else {
    return fail("kind", "invalid_kind");
  }

  // Notes: user-entered text, kept as-is (cleaned), never a verified fact.
  let notes: string | undefined;
  if (!isBlank(raw.notes)) {
    if (typeof raw.notes !== "string") return fail("notes", "invalid_notes");
    notes = cleanText(raw.notes, true).slice(0, MAX_NOTES_LENGTH).trim() || undefined;
  }

  // Assumption: the plan's interpretation note, shown as such.
  let assumption: string | undefined;
  if (typeof raw.assumption === "string") {
    assumption = cleanText(raw.assumption, false).slice(0, MAX_ASSUMPTION_LENGTH).trim() || undefined;
  }

  // Info rows hold no time and are never created.
  if (kind === "info") {
    const info: PlanEvent = {
      key: computeKey({ title, days, date, notes, recurrence, intervalDays, startDate, kind, until }),
      title,
      days,
      recurrence,
      kind,
      missing: [],
    };
    if (date) info.date = date;
    if (intervalDays !== undefined) info.intervalDays = intervalDays;
    if (startDate) info.startDate = startDate;
    if (notes) info.notes = notes;
    if (assumption) info.assumption = assumption;
    if (until) info.until = until;
    return info;
  }

  // Times
  const duration = kind === "reminder" ? REMINDER_DURATION_MINUTES : DEFAULT_DURATION_MINUTES;
  let start: string | undefined;
  let end: string | undefined;
  let durationAssumed = false;
  let suggestedStart = false;
  if (!hasStart) {
    if (match) {
      start = match.start;
      suggestedStart = true;
    } else {
      missing.push("start");
    }
  } else {
    const parsed = parseTime(raw.start);
    if (!parsed) return fail("start", "invalid_time");
    start = parsed;
    suggestedStart = isObject(raw.suggested) && raw.suggested.start === true;
  }
  if (hasEnd) {
    const parsed = parseTime(raw.end);
    if (!parsed) return fail("end", "invalid_time");
    end = parsed;
    if (start) {
      const s = toMinutes(start);
      const e = toMinutes(end);
      // "00:00" after a later start is midnight at the end of the day.
      const midnightEnd = e === 0 && s > 0;
      if (!midnightEnd && e <= s) return fail("end", "end_before_start");
      durationAssumed = raw.durationAssumed === true && e === (s + duration) % 1440;
    }
  } else if (start) {
    end = fromMinutes(toMinutes(start) + duration);
    durationAssumed = true;
  }

  // Reminder popup: the user's value, else 10 minutes for reminder events.
  let reminderMinutes: number | undefined;
  if (raw.reminderMinutes !== undefined && raw.reminderMinutes !== null) {
    const r = raw.reminderMinutes;
    if (typeof r !== "number" || !Number.isInteger(r) || r < 0 || r > MAX_REMINDER_MINUTES) {
      return fail("reminderMinutes", "invalid_reminder");
    }
    reminderMinutes = r;
  } else if (kind === "reminder") {
    reminderMinutes = DEFAULT_REMINDER_POPUP_MINUTES;
  }

  const base: KeyFields = {
    title, days, date, start, end, notes, reminderMinutes, recurrence, intervalDays, startDate, kind, until,
  };
  const event: PlanEvent = { key: computeKey(base), title, days, recurrence, kind, missing };
  if (date) event.date = date;
  if (intervalDays !== undefined) event.intervalDays = intervalDays;
  if (startDate) event.startDate = startDate;
  if (start) event.start = start;
  if (end) event.end = end;
  if (durationAssumed) event.durationAssumed = true;
  if (suggestedStart) event.suggested = { start: true };
  if (notes) event.notes = notes;
  if (assumption) event.assumption = assumption;
  if (reminderMinutes !== undefined) event.reminderMinutes = reminderMinutes;
  if (until) event.until = until;
  return event;
}

/**
 * Validates and cleans a model-proposed plan: an array of events or
 * `{ events: [...] }`. Identical events are merged. At most 30 events.
 */
export function normalizePlan(
  input: unknown,
  opts: { timezone: string; today: string; defaults?: readonly DefaultTime[] },
): NormalizeResult {
  const defaults = opts.defaults ?? DEFAULT_TIMES;
  const list = Array.isArray(input) ? input : isObject(input) ? input.events : undefined;
  if (!Array.isArray(list)) return { ok: false, errors: [{ index: -1, field: "events", code: "invalid_plan" }] };
  if (list.length > MAX_EVENTS) {
    return { ok: false, errors: [{ index: -1, field: "events", code: "too_many_events" }] };
  }
  if (!isValidTimeZone(opts.timezone)) {
    return { ok: false, errors: [{ index: -1, field: "timezone", code: "invalid_timezone" }] };
  }
  if (!isValidDate(opts.today)) {
    return { ok: false, errors: [{ index: -1, field: "today", code: "invalid_date" }] };
  }

  const errors: PlanError[] = [];
  const events: PlanEvent[] = [];
  const seen = new Set<string>();
  list.forEach((raw, index) => {
    const event = normalizeEvent(raw, index, opts.today, errors, defaults);
    if (event && !seen.has(event.key)) {
      seen.add(event.key);
      events.push(event);
    }
  });
  return errors.length > 0 ? { ok: false, errors } : { ok: true, events };
}

/** True for display-only rows that are never sent to Google Calendar. */
export function isInfo(event: Pick<PlanEvent, "kind">): boolean {
  return event.kind === "info";
}

/** True when the event has every value needed to create it. Info rows are never complete. */
export function isComplete(event: PlanEvent): boolean {
  return !isInfo(event) && event.missing.length === 0 && !!event.start && !!event.end;
}

/**
 * Turns a repeating N-day cycle ("dips + pull-ups, then push + legs, then
 * rest, repeat") into N interval events, each every N days, anchored on
 * consecutive days from `startDate`. Names like "Rest" become info rows.
 * The result is raw input for `normalizePlan`.
 */
export function cycleToEvents(names: readonly string[], startDate: string, time?: string): RawPlanEvent[] {
  const n = names.length;
  if (n < MIN_INTERVAL_DAYS || n > MAX_INTERVAL_DAYS) throw new Error("invalid_cycle_length");
  if (!isValidDate(startDate)) throw new Error("invalid_start_date");
  return names.map((title, i) => {
    const event: RawPlanEvent = {
      title,
      recurrence: "interval",
      intervalDays: n,
      startDate: addDays(startDate, i),
      assumption: `${n}-day cycle, day ${i + 1} of ${n}, repeating every ${n} days.`,
    };
    if (time) event.start = time;
    return event;
  });
}

// ---------- occurrences ----------

function nextMatching(from: string, days: readonly Weekday[]): string | null {
  if (days.length === 0) return null;
  for (let i = 0; i < 7; i++) {
    const d = addDays(from, i);
    if (days.includes(weekdayOf(d))) return d;
  }
  return null;
}

/**
 * First local date the event happens on, on or after `today`
 * (`today` defaults to the current date in `timezone`).
 */
export function firstOccurrence(
  event: PlanEvent,
  today: string | undefined,
  timezone: string,
): string | null {
  if (event.missing.includes("date")) return null;
  const base = today ?? todayIn(timezone);
  if (event.recurrence === "once") return event.date ?? nextMatching(base, event.days);
  let first: string | null;
  if (event.recurrence === "interval") {
    first = nextIntervalDate(event, base);
  } else {
    const from = event.date && event.date > base ? event.date : base;
    first = event.recurrence === "daily" ? from : nextMatching(from, event.days);
  }
  if (!first || (event.until && first > event.until)) return null;
  return first;
}

/** The anchor itself when it is on or after `from`, else the next date on the cycle. */
function nextIntervalDate(event: PlanEvent, from: string): string | null {
  const anchor = event.startDate;
  const n = event.intervalDays;
  if (!anchor || !n) return null;
  if (anchor >= from) return anchor;
  const steps = Math.ceil(daysBetween(from, anchor) / n);
  return addDays(anchor, steps * n);
}

/** True when the repeating event happens on local date `d` (ignores the window). */
function occursOn(event: PlanEvent, d: string): boolean {
  if (event.until && d > event.until) return false;
  switch (event.recurrence) {
    case "weekly":
      return !(event.date && d < event.date) && event.days.includes(weekdayOf(d));
    case "daily":
      return !(event.date && d < event.date);
    case "interval": {
      if (!event.startDate || !event.intervalDays || d < event.startDate) return false;
      return daysBetween(d, event.startDate) % event.intervalDays === 0;
    }
    default:
      return false;
  }
}

export interface Occurrence {
  eventKey: string;
  title: string;
  /** Local wall clock, "YYYY-MM-DDTHH:MM". */
  start: string;
  end: string;
}

function occurrenceAt(event: PlanEvent, date: string): Occurrence {
  const e = endMinutes(event.start!, event.end!);
  const endDate = e >= 1440 ? addDays(date, 1) : date;
  return {
    eventKey: event.key,
    title: event.title,
    start: `${date}T${event.start}`,
    end: `${endDate}T${fromMinutes(e)}`,
  };
}

/** Occurrences of complete events in the window [today, today + days). Sorted by start. */
export function expandOccurrences(
  events: readonly PlanEvent[],
  opts: { today: string; days?: number },
): Occurrence[] {
  const windowDays = opts.days ?? CONFLICT_WINDOW_DAYS;
  const last = addDays(opts.today, windowDays - 1);
  const out: Occurrence[] = [];
  for (const event of events) {
    if (!isComplete(event)) continue;
    if (event.recurrence === "once") {
      const d = firstOccurrence(event, opts.today, "UTC");
      if (d && d >= opts.today && d <= last) out.push(occurrenceAt(event, d));
      continue;
    }
    for (let i = 0; i < windowDays; i++) {
      const d = addDays(opts.today, i);
      if (event.until && d > event.until) break;
      if (occursOn(event, d)) out.push(occurrenceAt(event, d));
    }
  }
  return out.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
}

// ---------- conflicts ----------

/** An existing calendar event with local wall-clock times in the plan's timezone. */
export interface ExistingEvent {
  id?: string;
  summary: string;
  start: string;
  end: string;
  htmlLink?: string;
}

export interface Conflict {
  eventKey: string;
  occurrenceStart: string;
  conflictsWith: {
    summary: string;
    start: string;
    end: string;
    htmlLink?: string;
    source: "calendar" | "plan";
    /** Set when source is "plan". */
    eventKey?: string;
  };
}

function overlaps(a: { start: string; end: string }, b: { start: string; end: string }): boolean {
  return a.start < b.end && b.start < a.end;
}

/**
 * Overlaps between plan occurrences and existing events, plus overlaps
 * between different events of the plan (each pair reported once).
 * Existing events whose ID is in `ignoreIds` (this plan's own events) are skipped.
 */
export function findConflicts(
  occurrences: readonly Occurrence[],
  existing: readonly ExistingEvent[],
  opts: { ignoreIds?: ReadonlySet<string> } = {},
): Conflict[] {
  const conflicts: Conflict[] = [];
  const others = existing.filter((e) => !(e.id && opts.ignoreIds?.has(e.id)));
  for (const occ of occurrences) {
    for (const ex of others) {
      if (!overlaps(occ, ex)) continue;
      const conflictsWith: Conflict["conflictsWith"] = {
        summary: ex.summary,
        start: ex.start,
        end: ex.end,
        source: "calendar",
      };
      if (ex.htmlLink) conflictsWith.htmlLink = ex.htmlLink;
      conflicts.push({ eventKey: occ.eventKey, occurrenceStart: occ.start, conflictsWith });
    }
  }
  for (let i = 0; i < occurrences.length; i++) {
    for (let j = i + 1; j < occurrences.length; j++) {
      const a = occurrences[i];
      const b = occurrences[j];
      if (a.eventKey === b.eventKey || !overlaps(a, b)) continue;
      conflicts.push({
        eventKey: a.eventKey,
        occurrenceStart: a.start,
        conflictsWith: { summary: b.title, start: b.start, end: b.end, source: "plan", eventKey: b.eventKey },
      });
    }
  }
  return conflicts;
}

// ---------- Google event body ----------

export interface GoogleEventBody {
  summary: string;
  description: string;
  start: { dateTime: string; timeZone: string };
  end: { dateTime: string; timeZone: string };
  recurrence?: string[];
  reminders?: { useDefault: false; overrides: { method: "popup"; minutes: number }[] };
}

/**
 * RRULE for a repeating event. Interval rules are anchored by the event's
 * DTSTART, so callers pass the first cycle date as `startDate` to `toGoogleEvent`.
 */
export function rrule(event: PlanEvent): string | null {
  let rule: string;
  if (event.recurrence === "weekly" && event.days.length > 0) {
    rule = `RRULE:FREQ=WEEKLY;BYDAY=${event.days.join(",")}`;
  } else if (event.recurrence === "daily") {
    rule = "RRULE:FREQ=DAILY";
  } else if (event.recurrence === "interval" && event.intervalDays) {
    rule = `RRULE:FREQ=DAILY;INTERVAL=${event.intervalDays}`;
  } else {
    return null;
  }
  if (event.until) rule += `;UNTIL=${event.until.replace(/-/g, "")}T235959Z`;
  return rule;
}

/** Builds the Google Calendar insert body. Throws when the event is incomplete. */
export function toGoogleEvent(
  event: PlanEvent,
  opts: { timezone: string; startDate: string },
): GoogleEventBody {
  if (!isComplete(event)) throw new Error("event_incomplete");
  if (!isValidDate(opts.startDate)) throw new Error("invalid_start_date");
  const e = endMinutes(event.start!, event.end!);
  const endDate = e >= 1440 ? addDays(opts.startDate, 1) : opts.startDate;
  const body: GoogleEventBody = {
    summary: event.title,
    description: [event.notes, CREATED_BY].filter(Boolean).join("\n\n"),
    start: { dateTime: `${opts.startDate}T${event.start}:00`, timeZone: opts.timezone },
    end: { dateTime: `${endDate}T${fromMinutes(e)}:00`, timeZone: opts.timezone },
  };
  const rule = rrule(event);
  if (rule) body.recurrence = [rule];
  if (event.reminderMinutes !== undefined) {
    body.reminders = {
      useDefault: false,
      overrides: [{ method: "popup", minutes: event.reminderMinutes }],
    };
  }
  return body;
}

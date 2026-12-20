// Pure RFC 5545 .ics serializer and Google Calendar link builder.
// Browser-safe, zero Node APIs, relative `.ts` imports only so the composer UI,
// server routes, email exporter, RSVP page, and `node --test` all share one source
// of truth for event dates, times, timezones, and stable UIDs.

import { addDays, DEFAULT_TIMEZONE, fnv1a64, isValidDate, parseTime } from "../calendar/plan.ts";
import { formatPlanDate, formatPlanTime } from "../calendar/plan-view.ts";

export interface InviteEventDetails {
  /** Stable RFC 5545 UID (without CR/LF). Auto-derived deterministically when omitted. */
  uid?: string;
  title: string;
  /** YYYY-MM-DD start date. */
  date: string;
  /** When true, emits VALUE=DATE all-day semantics (exclusive DTEND). */
  allDay: boolean;
  /** HH:MM 24h local wall-clock time (required when `allDay` is false). */
  start?: string;
  /** HH:MM 24h local wall-clock time. Defaults to start + 60 min when omitted on timed events. */
  end?: string;
  /** Optional explicit YYYY-MM-DD end date (exclusive for all-day, inclusive for timed). */
  endDate?: string;
  /** IANA timezone identifier (e.g., "Asia/Kolkata"). */
  timezone: string;
  location?: string;
  description?: string;
  organizerName?: string;
  organizerEmail?: string;
  url?: string;
  /** Revision number incremented when event timing changes before resend. */
  sequence?: number;
}

const CRLF = "\r\n";
const SAFE_TZ_RE = /^[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+){0,3}$/;
const SAFE_EMAIL_RE = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

export function normalizeTimezone(raw?: string): string {
  const cleaned = typeof raw === "string" ? raw.trim() : "";
  if (cleaned && SAFE_TZ_RE.test(cleaned)) {
    try {
      Intl.DateTimeFormat("en-US", { timeZone: cleaned });
      return cleaned;
    } catch {
      return DEFAULT_TIMEZONE;
    }
  }
  return DEFAULT_TIMEZONE;
}

export function cleanIcsHeaderValue(value: string, max = 300): string {
  return value.replace(/[\r\n\0]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/** Deterministic RFC 5545 UID derived from invitation identity. */
export function stableEventUid(seed: string): string {
  const hash = fnv1a64(`openui-invite\u0000${seed}`).toString(16).padStart(16, "0");
  return `invite-${hash}@openui.companion`;
}

/** Adds minutes to an HH:MM 24h string, returning `{ hhmm, dayOffset }`. */
export function addMinutesToTime(hhmm: string, minutes: number): { hhmm: string; dayOffset: number } {
  const parsed = parseTime(hhmm);
  if (!parsed) return { hhmm: "10:00", dayOffset: 0 };
  const [h, m] = parsed.split(":").map(Number);
  const total = h * 60 + m + minutes;
  const dayOffset = Math.floor(total / 1440);
  const wrapped = ((total % 1440) + 1440) % 1440;
  return {
    hhmm: `${String(Math.floor(wrapped / 60)).padStart(2, "0")}:${String(wrapped % 60).padStart(2, "0")}`,
    dayOffset,
  };
}

/** Escapes RFC 5545 TEXT property values (`\`, `;`, `,`, and line breaks). */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\u0000/g, "")
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

/** Escapes quoted RFC 5545 parameter values (like CN="..."). */
function escapeIcsParam(value: string): string {
  return cleanIcsHeaderValue(value, 160).replace(/["\\]/g, "");
}

/**
 * Folds an RFC 5545 content line at 75 UTF-8 octets on code-point boundaries,
 * using CRLF + single leading space.
 */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const out: string[] = [];
  let current = "";
  let octets = 0;
  for (const ch of line) {
    const chBytes = encoder.encode(ch).length;
    const limit = out.length === 0 ? 75 : 74;
    if (octets + chBytes > limit && current) {
      out.push(current);
      current = ch;
      octets = chBytes;
    } else {
      current += ch;
      octets += chBytes;
    }
  }
  if (current) out.push(current);
  return out.join(`${CRLF} `);
}

function compactDate(isoDate: string): string {
  return isoDate.replace(/-/g, "");
}

function compactDateTime(isoDate: string, hhmm: string): string {
  return `${compactDate(isoDate)}T${hhmm.replace(":", "")}00`;
}

export function formatUtcStamp(nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

export interface NormalizedEventWindow {
  uid: string;
  title: string;
  date: string;
  allDay: boolean;
  start?: string;
  end?: string;
  endDate: string;
  timezone: string;
  location?: string;
  description?: string;
  organizerName?: string;
  organizerEmail?: string;
  url?: string;
  sequence: number;
  valid: boolean;
  missingTime: boolean;
}

/**
 * Resolves start/end dates & times consistently for email preview, Google
 * Calendar link, `.ics` attachment, and RSVP page.
 */
export function resolveEventWindow(event: InviteEventDetails): NormalizedEventWindow {
  const title = cleanIcsHeaderValue(event.title || "Invitation", 200) || "Invitation";
  const date = isValidDate(event.date) ? event.date : "";
  const timezone = normalizeTimezone(event.timezone);
  const sequence =
    typeof event.sequence === "number" && Number.isFinite(event.sequence) && event.sequence >= 0
      ? Math.floor(event.sequence)
      : 0;
  const location = event.location ? cleanIcsHeaderValue(event.location, 300) : undefined;
  const description = event.description?.trim().slice(0, 4000) || undefined;
  const organizerName = event.organizerName ? cleanIcsHeaderValue(event.organizerName, 120) : undefined;
  const organizerEmail =
    event.organizerEmail && SAFE_EMAIL_RE.test(event.organizerEmail.trim())
      ? event.organizerEmail.trim().toLowerCase()
      : undefined;
  let url: string | undefined;
  if (event.url) {
    try {
      const parsed = new URL(event.url);
      if (parsed.protocol === "https:") url = parsed.href;
    } catch {
      url = undefined;
    }
  }
  const uid =
    event.uid && /^[A-Za-z0-9._@-]{4,180}$/.test(event.uid)
      ? event.uid
      : stableEventUid(`${title}|${date}|${event.allDay ? "allday" : event.start ?? ""}|${location ?? ""}`);

  if (!date) {
    return {
      uid,
      title,
      date: "",
      allDay: event.allDay,
      endDate: "",
      timezone,
      location,
      description,
      organizerName,
      organizerEmail,
      url,
      sequence,
      valid: false,
      missingTime: !event.allDay && !parseTime(event.start ?? ""),
    };
  }

  if (event.allDay) {
    const endDate =
      event.endDate && isValidDate(event.endDate) && event.endDate > date
        ? event.endDate
        : addDays(date, 1);
    return {
      uid,
      title,
      date,
      allDay: true,
      endDate,
      timezone,
      location,
      description,
      organizerName,
      organizerEmail,
      url,
      sequence,
      valid: true,
      missingTime: false,
    };
  }

  const start = parseTime(event.start ?? "");
  if (!start) {
    return {
      uid,
      title,
      date,
      allDay: false,
      endDate: date,
      timezone,
      location,
      description,
      organizerName,
      organizerEmail,
      url,
      sequence,
      valid: false,
      missingTime: true,
    };
  }

  let end = event.end ? parseTime(event.end) : null;
  let endDate = event.endDate && isValidDate(event.endDate) && event.endDate >= date ? event.endDate : date;
  if (!end || (endDate === date && end === start)) {
    const added = addMinutesToTime(start, 60);
    end = added.hhmm;
    if (added.dayOffset > 0 && endDate === date) {
      endDate = addDays(date, added.dayOffset);
    }
  } else if (endDate === date && end < start) {
    // Overnight event (e.g. 22:00 → 00:30).
    endDate = addDays(date, 1);
  }

  return {
    uid,
    title,
    date,
    allDay: false,
    start,
    end,
    endDate,
    timezone,
    location,
    description,
    organizerName,
    organizerEmail,
    url,
    sequence,
    valid: true,
    missingTime: false,
  };
}

/** Builds a standards-compliant RFC 5545 `.ics` string with CRLF endings and folded lines. */
export function buildIcsContent(
  event: InviteEventDetails,
  opts: { method?: "PUBLISH" | "REQUEST"; nowMs?: number } = {},
): string {
  const w = resolveEventWindow(event);
  if (!w.valid) {
    throw new Error(
      w.missingTime
        ? "Timed invitations require a valid start time before generating an .ics file."
        : "Invitations require a valid event date before generating an .ics file.",
    );
  }

  const method = opts.method ?? "PUBLISH";
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//OpenUI Companion//Invitation Export//EN",
    "CALSCALE:GREGORIAN",
    `METHOD:${method}`,
    "BEGIN:VEVENT",
    `UID:${w.uid}`,
    `DTSTAMP:${formatUtcStamp(opts.nowMs)}`,
    `SEQUENCE:${w.sequence}`,
    `SUMMARY:${escapeIcsText(w.title)}`,
  ];

  if (w.allDay) {
    lines.push(`DTSTART;VALUE=DATE:${compactDate(w.date)}`);
    lines.push(`DTEND;VALUE=DATE:${compactDate(w.endDate)}`);
  } else {
    lines.push(`DTSTART;TZID=${w.timezone}:${compactDateTime(w.date, w.start!)}`);
    lines.push(`DTEND;TZID=${w.timezone}:${compactDateTime(w.endDate, w.end!)}`);
  }

  if (w.location) lines.push(`LOCATION:${escapeIcsText(w.location)}`);
  if (w.description) lines.push(`DESCRIPTION:${escapeIcsText(w.description)}`);
  if (w.url) lines.push(`URL:${w.url}`);
  if (w.organizerEmail) {
    const cn = w.organizerName ? `;CN="${escapeIcsParam(w.organizerName)}"` : "";
    lines.push(`ORGANIZER${cn}:mailto:${w.organizerEmail}`);
  }

  lines.push("STATUS:CONFIRMED", "END:VEVENT", "END:VCALENDAR");
  return `${lines.map(foldIcsLine).join(CRLF)}${CRLF}`;
}

/** Builds a Google Calendar "Add to Calendar" deep link synchronized with the event window. */
export function buildGoogleCalendarUrl(event: InviteEventDetails): string | undefined {
  const w = resolveEventWindow(event);
  if (!w.valid) return undefined;
  const dates = w.allDay
    ? `${compactDate(w.date)}/${compactDate(w.endDate)}`
    : `${compactDateTime(w.date, w.start!)}/${compactDateTime(w.endDate, w.end!)}`;
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: w.title,
    dates,
    ctz: w.timezone,
  });
  if (w.location) params.set("location", w.location);
  if (w.description) params.set("details", w.description.slice(0, 1500));
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/** Safe `.ics` filename slug derived from an event title. */
export function icsFilename(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return `${slug || "invitation"}.ics`;
}

/** Human-readable date/time/timezone lines shared across draft, email, and RSVP page. */
export function formatEventSummary(event: InviteEventDetails): {
  dateLabel: string;
  timeLabel: string;
  timezoneLabel: string;
} {
  const w = resolveEventWindow(event);
  const dateLabel = w.date ? formatPlanDate(w.date) : "Date needed";
  const timeLabel = w.allDay
    ? "All day"
    : w.start && w.end
      ? `${formatPlanTime(w.start)} – ${formatPlanTime(w.end)}${w.endDate !== w.date ? ` (${formatPlanDate(w.endDate)})` : ""}`
      : "Time needed";
  return { dateLabel, timeLabel, timezoneLabel: w.timezone };
}

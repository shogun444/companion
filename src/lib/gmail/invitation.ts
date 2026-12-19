// Pure invitation detection, data model, and draft extraction helpers.
// Browser-safe: zero Node APIs and relative `.ts` imports only so client
// components, email export, server routes, and `node --test` share one schema.

import { DEFAULT_TIMEZONE, isValidDate, parseTime } from "../calendar/plan.ts";
import { addMinutesToTime, normalizeTimezone, stableEventUid, type InviteEventDetails } from "./ics.ts";
import type { ExportItem } from "./export-email.ts";

export interface InvitationAgendaItem {
  time?: string;
  title: string;
  detail?: string;
}

export interface InvitationDetails extends InviteEventDetails {
  /** Whether Yes / No RSVP links should be included in the sent email. */
  rsvpEnabled: boolean;
  /** Optional short line shown near the RSVP buttons (e.g. "Reply by Dec 28"). */
  rsvpNote?: string;
  /** Optional verified HTTPS hero image URL (never fabricated). */
  heroImageUrl?: string;
  /** Optional host display name. */
  hostName?: string;
  /** Optional compact agenda / itinerary entries. */
  agenda?: InvitationAgendaItem[];
  /** Optional greeting line shown above the event card. */
  greeting?: string;
}

export type InvitationSendDetails = InvitationDetails & { highlightItems?: readonly ExportItem[] };

/** Soften shouted venue names for display while keeping acronyms and identifiers intact. */
export function displayPlaceName(name: string): string {
  return name.replace(/https?:\/\/[^\s]+|\b[A-Z]{4,}\b/g, (word) =>
    word.includes("://") || /^(?:IMAX|INOX|NASA|UNESCO|IKEA|RSVP|AMEX|HTML|HTTP|HTTPS|JSON|ISBN|WIFI)$/.test(word)
      ? word
      : word[0] + word.slice(1).toLowerCase(),
  );
}

const INVITE_STRONG_RE =
  /\b(?:you'?re invited|you are invited|rsvp|yes\s*\/\s*no\s+rsvp|collect\s+responses?|send\s+(?:an?\s+)?invitation|formal\s+invitation|save\s+the\s+date|respond\s+yes\s+or\s+no)\b/i;

const NON_INVITE_REPORT_RE =
  /\b(?:pull request report|weekly digest|priority inbox|top \d+ emails|analytics report|quarterly report|csv|spreadsheet|data table|summary of your inbox|newsletter|outing plan|itinerary|here are the top)\b/i;

const DATE_ISO_RE = /\b(\d{4}-\d{2}-\d{2})\b/;
const MONTHS: Record<string, string> = {
  jan: "01", january: "01",
  feb: "02", february: "02",
  mar: "03", march: "03",
  apr: "04", april: "04",
  may: "05",
  jun: "06", june: "06",
  jul: "07", july: "07",
  aug: "08", august: "08",
  sep: "09", sept: "09", september: "09",
  oct: "10", october: "10",
  nov: "11", november: "11",
  dec: "12", december: "12",
};

const DATE_MDY_RE =
  /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/i;
const DATE_DMY_RE =
  /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?),?\s+(\d{4})\b/i;

const TIME_RANGE_RE =
  /\b(\d{1,2}(?::\d{2})?\s*(?:am|pm))\s*(?:-|–|—|to)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i;
const TIME_SINGLE_RE = /\b(?:at|from|@)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i;
const LOCATION_LINE_RE = /^\s*(?:location|venue|where|place|address)\s*[:—-]\s*(.+)$/im;

function to24Hour(raw: string): string | undefined {
  const direct = parseTime(raw);
  if (direct) return direct;
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*$/i.exec(raw);
  if (!m) return undefined;
  let h = Number(m[1]);
  const min = Number(m[2] ?? "0");
  if (h < 1 || h > 12 || min > 59) return undefined;
  const period = m[3].toLowerCase();
  if (period === "am") h = h === 12 ? 0 : h;
  else h = h === 12 ? 12 : h + 12;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

export function extractDateFromText(text: string): string | undefined {
  const iso = DATE_ISO_RE.exec(text);
  if (iso && isValidDate(iso[1])) return iso[1];
  const mdy = DATE_MDY_RE.exec(text);
  if (mdy) {
    const mm = MONTHS[mdy[1].toLowerCase()];
    const dd = mdy[2].padStart(2, "0");
    const candidate = `${mdy[3]}-${mm}-${dd}`;
    if (mm && isValidDate(candidate)) return candidate;
  }
  const dmy = DATE_DMY_RE.exec(text);
  if (dmy) {
    const mm = MONTHS[dmy[2].toLowerCase()];
    const dd = dmy[1].padStart(2, "0");
    const candidate = `${dmy[3]}-${mm}-${dd}`;
    if (mm && isValidDate(candidate)) return candidate;
  }
  return undefined;
}

export function extractTimeWindowFromText(text: string): { start?: string; end?: string } {
  const range = TIME_RANGE_RE.exec(text);
  if (range) {
    const start = to24Hour(range[1]);
    const end = to24Hour(range[2]);
    if (start) return { start, end };
  }
  const single = TIME_SINGLE_RE.exec(text);
  if (single) {
    const start = to24Hour(single[1]);
    if (start) return { start, end: addMinutesToTime(start, 60).hhmm };
  }
  return {};
}

const NEGATED_RSVP_RE =
  /\b(?:no|not|without|skip|don'?t\s+(?:include|add|need|want))\s+(?:an?\s+)?(?:rsvp|yes\s*\/?\s*no)\b|\brsvp\s+(?:not\s+needed|not\s+required|optional|unnecessary)\b/i;

/**
 * Strictly opt-in invitation intent detector.
 * Returns `true` ONLY when the message explicitly asks for an invitation or
 * Yes/No RSVP responses — NEVER for ordinary drafts, outing itineraries,
 * recommendations, reports, newsletters, or digests.
 */
export function detectInvitationIntent(input: {
  subject?: string;
  body?: string;
  hasExplicitEvent?: boolean;
}): boolean {
  const combined = `${input.subject ?? ""}\n${input.body ?? ""}`.trim();
  if (input.hasExplicitEvent) return true;
  if (declinesRsvp(combined)) return false;
  if (!combined) return false;
  if (NON_INVITE_REPORT_RE.test(combined) && !/\brsvp\b/i.test(combined)) return false;
  return INVITE_STRONG_RE.test(combined);
}

export function declinesRsvp(text: string): boolean {
  return NEGATED_RSVP_RE.test(text);
}

/** A timed itinerary line, with optional Markdown numbering, bullets or bold time. */
export function parseItineraryLine(line: string): { time: string; title: string; detail?: string } | null {
  // Three-column Markdown itineraries also occur in pasted plans.
  if (line.trimStart().startsWith("|")) {
    const cells = line.trim().slice(1).replace(/\|$/, "").split("|")
      .map(cell => cell.trim().replace(/^\*\*(.+)\*\*$/, "$1"));
    if (cells.length === 3 && cells[1] && to24Hour(cells[0])) {
      return { time: cells[0].toUpperCase(), title: cells[1], detail: cells[2] };
    }
    return null;
  }
  const match = /^\s*(?:(?:[-*•]|\d{1,2}[.)])\s+)?(?:\*\*)?(\d{1,2}(?::\d{2})?\s*(?:am|pm)|\d{1,2}:\d{2})(?:\*\*)?\s*[–—:-]\s*(?:\*\*)?\s*(\S.*?)\s*$/i.exec(line);
  if (!match || !to24Hour(match[1])) return null;
  return {
    time: match[1].trim().toUpperCase().replace(/\s+/g, " "),
    title: match[2].replace(/\*\*$/, ""),
  };
}

/** Extracts lightweight agenda items from structured draft headings or bullet lines. */
export function extractAgendaFromDraft(body: string): InvitationAgendaItem[] {
  const items: InvitationAgendaItem[] = [];
  for (const rawLine of body.replace(/\r\n?/g, "\n").split("\n")) {
    const line = rawLine.trim();
    if (!line || items.length >= 8) continue;
    const stop = parseItineraryLine(line);
    if (stop) {
      items.push({
        time: stop.time,
        title: stop.title.slice(0, 120),
      });
      continue;
    }
    const section = /^(?:movie|healthy\s*&\s*tasty\s*food|food|dinner|lunch|drinks|chill\s*&\s*catch\s*up|activity|activities|venue|schedule)\s*:\s*(.+)$/i.exec(line);
    if (section) {
      items.push({ title: line.split(":")[0].trim(), detail: section[1].trim().slice(0, 160) });
    }
  }
  return items;
}

function firstVerifiedImage(items?: readonly ExportItem[]): string | undefined {
  for (const item of items ?? []) {
    if (typeof item.imageUrl !== "string") continue;
    try {
      const u = new URL(item.imageUrl.trim());
      if (
        u.protocol === "https:" &&
        !u.username &&
        !u.password &&
        !u.port &&
        !/^(?:localhost|127\.0\.0\.1)$/i.test(u.hostname) &&
        !/\.svgz?$/i.test(u.pathname)
      ) {
        return u.href;
      }
    } catch {
      // Skip malformed image URLs.
    }
  }
  return undefined;
}

/**
 * Builds an editable `InvitationDetails` object from a draft's subject/body and
 * any attached OpenUI items. Safe default for the composer UI when Invitation
 * mode is detected or manually enabled.
 */
export function buildInvitationSeed(input: {
  subject: string;
  body: string;
  items?: readonly ExportItem[];
  organizerEmail?: string;
  timezone?: string;
  fallbackDate?: string;
  fallbackTime?: { start?: string; end?: string };
  summaryLocation?: string;
}): InvitationDetails {
  const combined = `${input.subject}\n${input.body}`;
  const date = extractDateFromText(combined) ?? input.fallbackDate ?? "";
  const time = extractTimeWindowFromText(combined);
  const { start, end } = time.start ? time : (input.fallbackTime ?? {});
  const locMatch = LOCATION_LINE_RE.exec(input.body);
  const itemAddress = input.items?.length === 1 ? input.items[0].address : undefined;
  const location = (locMatch?.[1]?.trim() || input.summaryLocation?.trim() || itemAddress || "").slice(0, 200) || undefined;
  const cleanTitle = input.subject
    .replace(/\s*\([^)]*\d{4}[^)]*\)\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120) || "You're invited";
  const allDay = !start;
  const timezone = normalizeTimezone(input.timezone ?? DEFAULT_TIMEZONE);
  const uid = stableEventUid(`${cleanTitle}|${date}|${location ?? ""}`);
  const agenda = extractAgendaFromDraft(input.body);
  return {
    uid,
    title: cleanTitle,
    date,
    allDay,
    ...(start ? { start } : {}),
    ...(end ? { end } : {}),
    timezone,
    location,
    organizerEmail: input.organizerEmail || undefined,
    heroImageUrl: firstVerifiedImage(input.items),
    agenda: agenda.length ? agenda : undefined,
    rsvpEnabled: true,
    sequence: 0,
  };
}

// Google Calendar API client (Requirements 15.16, 15.17). No `server-only` and
// relative imports only, so plain `node --test` can load it. `fetch` is
// injectable. Inputs from Google are untrusted; mappers never throw.
//
// Security: logs carry only an HTTP status or a fixed code. Tokens, request
// bodies, and Google response bodies are never logged or returned. Event
// summaries are the user's private data and are only returned to that user.

import { isValidTimeZone, type ExistingEvent, type GoogleEventBody } from "./plan.ts";

export const CALENDAR_API_BASE = "https://www.googleapis.com/calendar/v3";
const TIMEOUT_MS = 10_000;
const MAX_PAGES = 4;

export type FetchLike = typeof fetch;
type GoogleReason = "accessNotConfigured" | "insufficientPermissions" | "forbidden" | "rateLimitExceeded" | "quotaExceeded" | "invalid" | "notFound" | "unknown";

function googleReason(body: unknown): GoogleReason {
  if (!isObject(body) || !isObject(body.error)) return "unknown";
  const errors = Array.isArray(body.error.errors) ? body.error.errors : [];
  const details = Array.isArray(body.error.details) ? body.error.details : [];
  for (const entry of [...errors, ...details]) {
    if (!isObject(entry)) continue;
    switch (entry.reason) {
      case "SERVICE_DISABLED":
      case "accessNotConfigured": return "accessNotConfigured";
      case "ACCESS_TOKEN_SCOPE_INSUFFICIENT":
      case "insufficientPermissions": return "insufficientPermissions";
      case "userRateLimitExceeded":
      case "rateLimitExceeded": return "rateLimitExceeded";
      case "dailyLimitExceeded":
      case "quotaExceeded": return "quotaExceeded";
      case "badRequest":
      case "invalid": return "invalid";
      case "notFound": return "notFound";
    }
  }
  return errors.some((entry) => isObject(entry) && entry.reason === "forbidden") ? "forbidden" : "unknown";
}

type GoogleDiagnostic = { upstreamStatus: number; upstreamReason: GoogleReason };

export type CalendarFailure = {
  ok: false;
  status: 401 | 403 | 404 | 502;
  code: "unauthorized" | "forbidden" | "not_found" | "calendar_unavailable";
} & Partial<GoogleDiagnostic>;

export interface CalendarEventSummary extends ExistingEvent {
  id: string;
  allDay: boolean;
  transparent?: boolean;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function failureFor(status: number, diagnostic?: GoogleDiagnostic): CalendarFailure {
  if (status === 401) return { ok: false, status: 401, code: "unauthorized", ...diagnostic };
  if (status === 403) return { ok: false, status: 403, code: "forbidden", ...diagnostic };
  if (status === 404) return { ok: false, status: 404, code: "not_found", ...diagnostic };
  return { ok: false, status: 502, code: "calendar_unavailable", ...diagnostic };
}

type Raw =
  | { ok: true; status: number; body: Record<string, unknown> }
  | { ok: false; status: number; diagnostic?: GoogleDiagnostic };

async function call(
  url: string,
  token: string,
  fetchImpl: FetchLike,
  init: { method: "GET" | "POST"; body?: string } = { method: "GET" },
): Promise<Raw> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: init.method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body,
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    console.warn("[calendar] api error:", "network_error");
    return { ok: false, status: 502 };
  }
  if (!res.ok) {
    const reason = googleReason(await res.json().catch(() => null));
    const operation = init.method === "POST" ? "insert" : url.includes("/settings/") ? "settings" : "read_events";
    console.warn("[calendar] Google API rejected request", { operation, status: res.status, reason });
    return { ok: false, status: res.status, diagnostic: { upstreamStatus: res.status, upstreamReason: reason } };
  }
  try {
    const body: unknown = await res.json();
    if (isObject(body)) return { ok: true, status: res.status, body };
  } catch {
    // fall through
  }
  console.warn("[calendar] api error:", "bad_json");
  return { ok: false, status: 502 };
}

/** "YYYY-MM-DDTHH:MM" from a Google dateTime returned in the requested timeZone. */
function localWallClock(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})/.exec(value);
  return m ? m[1] : null;
}

function safeLink(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.endsWith(".google.com") ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

export function toEventSummary(item: unknown): CalendarEventSummary | null {
  if (!isObject(item) || typeof item.id !== "string") return null;
  if (item.status === "cancelled") return null;
  const start = isObject(item.start) ? item.start : {};
  const end = isObject(item.end) ? item.end : {};
  const summary = typeof item.summary === "string" ? item.summary.slice(0, 200) : "(No title)";
  const htmlLink = safeLink(item.htmlLink);
  const transparent = item.transparency === "transparent";
  const s = localWallClock(start.dateTime);
  const e = localWallClock(end.dateTime);
  if (s && e) {
    return {
      id: item.id,
      summary,
      start: s,
      end: e,
      allDay: false,
      ...(transparent ? { transparent: true } : {}),
      ...(htmlLink ? { htmlLink } : {}),
    };
  }
  if (typeof start.date === "string" && typeof end.date === "string") {
    return {
      id: item.id,
      summary,
      start: `${start.date}T00:00`,
      end: `${end.date}T00:00`,
      allDay: true,
      ...(transparent ? { transparent: true } : {}),
      ...(htmlLink ? { htmlLink } : {}),
    };
  }
  return null;
}

/**
 * Lists single events of the primary calendar between timeMin and timeMax
 * (RFC 3339). With `timeZone`, Google returns dateTimes in that zone, so the
 * local wall clock can be compared with plan occurrences directly.
 */
export async function listEvents(
  token: string,
  opts: { timeMin: string; timeMax: string; timeZone?: string; fetchImpl?: FetchLike },
): Promise<{ ok: true; events: CalendarEventSummary[] } | CalendarFailure> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const events: CalendarEventSummary[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = new URL(`${CALENDAR_API_BASE}/calendars/primary/events`);
    url.searchParams.set("timeMin", opts.timeMin);
    url.searchParams.set("timeMax", opts.timeMax);
    url.searchParams.set("singleEvents", "true");
    url.searchParams.set("orderBy", "startTime");
    url.searchParams.set("maxResults", "250");
    url.searchParams.set("fields", "items(id,summary,start,end,htmlLink,status,transparency),nextPageToken");
    if (opts.timeZone) url.searchParams.set("timeZone", opts.timeZone);
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const res = await call(url.toString(), token, fetchImpl);
    if (!res.ok) return failureFor(res.status, res.diagnostic);
    const items = Array.isArray(res.body.items) ? res.body.items : [];
    for (const item of items) {
      const mapped = toEventSummary(item);
      if (mapped) events.push(mapped);
    }
    const next = res.body.nextPageToken;
    if (typeof next !== "string" || next.length === 0 || next.length > 512) break;
    pageToken = next;
  }
  return { ok: true, events };
}

export type InsertStatus = "created" | "exists" | "failed";

export interface InsertResult extends Partial<GoogleDiagnostic> {
  ok: boolean;
  status: InsertStatus;
  id: string;
  htmlLink?: string;
  error?: "unauthorized" | "forbidden" | "deleted_previously" | "calendar_unavailable";
}

/**
 * Inserts an event with a caller-chosen ID. A 409 means the ID already exists
 * (an earlier attempt succeeded), so the event is fetched for its link and
 * reported as "exists". An ID left by a deleted event cannot be reused.
 */
export async function insertEvent(
  token: string,
  body: GoogleEventBody,
  id: string,
  opts: { fetchImpl?: FetchLike } = {},
): Promise<InsertResult> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const base = `${CALENDAR_API_BASE}/calendars/primary/events`;
  const url = new URL(base);
  url.searchParams.set("fields", "id,htmlLink,status");
  const res = await call(url.toString(), token, fetchImpl, {
    method: "POST",
    body: JSON.stringify({ ...body, id }),
  });
  if (res.ok) {
    const htmlLink = safeLink(res.body.htmlLink);
    return { ok: true, status: "created", id, ...(htmlLink ? { htmlLink } : {}) };
  }
  if (res.status === 409) {
    const getUrl = new URL(`${base}/${encodeURIComponent(id)}`);
    getUrl.searchParams.set("fields", "id,htmlLink,status");
    const existing = await call(getUrl.toString(), token, fetchImpl);
    if (!existing.ok) return { ok: false, status: "failed", id, error: "calendar_unavailable", ...existing.diagnostic };
    if (existing.body.status === "cancelled") {
      return { ok: false, status: "failed", id, error: "deleted_previously" };
    }
    const htmlLink = safeLink(existing.body.htmlLink);
    return { ok: true, status: "exists", id, ...(htmlLink ? { htmlLink } : {}) };
  }
  const error =
    res.status === 401 ? "unauthorized" : res.status === 403 ? "forbidden" : "calendar_unavailable";
  return { ok: false, status: "failed", id, error, ...res.diagnostic };
}

/** The user's Calendar timezone setting, or a failure. */
export async function getTimezone(
  token: string,
  opts: { fetchImpl?: FetchLike } = {},
): Promise<{ ok: true; timezone: string } | CalendarFailure> {
  const res = await call(`${CALENDAR_API_BASE}/users/me/settings/timezone`, token, opts.fetchImpl ?? fetch);
  if (!res.ok) return failureFor(res.status, res.diagnostic);
  const value = res.body.value;
  if (!isValidTimeZone(value)) return { ok: false, status: 502, code: "calendar_unavailable" };
  return { ok: true, timezone: value };
}

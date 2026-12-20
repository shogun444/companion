// Core logic for /api/calendar/{status,conflicts,events} (Requirements 15.16,
// 15.17). No `server-only` and relative `.ts` imports only, so plain
// `node --test` can load it. Config, token refresh, and fetch are injected.
//
// Order of checks: config → cross-site / same-origin → body validation
// (before any refresh or Google call) → access token → Calendar scope → Google.
//
// Cookies: handlers write through the CookieJar they are given. Route files
// pass a recording jar from oauth-flow.ts and call `applyCookies`.
//
// Security: error bodies and logs carry only fixed codes. Tokens and Google
// response bodies never appear in them. Event summaries go only to the user.

import { z } from "zod";
import { isConfigError } from "../gmail/config.ts";
import { CALENDAR_SCOPE } from "../gmail/oauth-checks.ts";
import {
  ACCESS_COOKIE,
  ROOT_PATH,
  sameOrigin,
  writeSession,
  type CookieJar,
} from "../gmail/session-core.ts";
import { authorize, errorResponse, json, type Authorized, type ThreadsDeps } from "../gmail/threads-core.ts";
import { getTimezone, insertEvent, listEvents, type InsertResult } from "./api.ts";
import {
  DEFAULT_TIMEZONE,
  MAX_EVENTS,
  addDays,
  eventId,
  expandOccurrences,
  findConflicts,
  firstOccurrence,
  isComplete,
  isInfo,
  isValidDate,
  isValidTimeZone,
  normalizePlan,
  todayIn,
  toGoogleEvent,
  type PlanError,
  type PlanEvent,
} from "./plan.ts";

export type CalendarDeps = ThreadsDeps;

export type CalendarErrorCode =
  | "invalid_body"
  | "invalid_plan"
  | "too_many_events"
  | "invalid_timezone"
  | "invalid_plan_key"
  | "invalid_start_date"
  | "event_incomplete"
  | "calendar_not_granted"
  | "calendar_unavailable";

const MESSAGES: Record<CalendarErrorCode, string> = {
  invalid_body: "Invalid request body.",
  invalid_plan: "The plan has invalid values.",
  too_many_events: `A plan can have at most ${MAX_EVENTS} events.`,
  invalid_timezone: "Invalid timezone.",
  invalid_plan_key: "Invalid plan key.",
  invalid_start_date: "Invalid start date.",
  event_incomplete: "Some events are missing a start time or date. Edit them first.",
  calendar_not_granted: "Google Calendar access is not granted. Connect Calendar first.",
  calendar_unavailable: "Google Calendar is unavailable. Try again later.",
};

function calendarError(code: CalendarErrorCode, status: number, extra: Record<string, unknown> = {}): Response {
  return json({ error: { code, message: MESSAGES[code] }, ...extra }, status);
}

const MAX_BODY_BYTES = 64 * 1024;

// ---------- body schemas ----------

const optText = (max: number) => z.string().max(max).nullable().optional();

const RawEvent = z.object({
  key: optText(64),
  title: z.string().max(500),
  days: z.array(z.string().max(16)).max(7).nullable().optional(),
  date: optText(10),
  start: optText(32),
  end: optText(32),
  durationAssumed: z.boolean().optional(),
  notes: optText(2000),
  reminderMinutes: z.number().int().nullable().optional(),
  recurrence: z.enum(["weekly", "daily", "interval", "once"]).nullable().optional(),
  intervalDays: z.number().int().nullable().optional(),
  startDate: optText(10),
  kind: z.enum(["block", "reminder", "info"]).nullable().optional(),
  suggested: z.object({ start: z.boolean().optional() }).nullable().optional(),
  assumption: optText(500),
  until: optText(10),
  missing: z.array(z.enum(["start", "date"])).max(2).optional(),
});

const Events = z.array(RawEvent).min(1).max(MAX_EVENTS);

// `timezone` is optional: when absent, the Calendar setting is used after
// authorization, then DEFAULT_TIMEZONE (Asia/Kolkata).
const ConflictsBody = z.object({
  events: Events,
  timezone: z.string().max(64).optional(),
  planKey: z.string().max(64).optional(),
  startDate: z.string().max(10).optional(),
});

const EventsBody = z.object({
  planKey: z.string().max(64),
  events: Events,
  timezone: z.string().max(64).optional(),
  startDate: z.string().max(10).optional(),
});

const PLAN_KEY_RE = /^[a-z0-9_-]{1,64}$/;

type Parsed = {
  events: PlanEvent[];
  timezone: string;
  today: string;
  planKey?: string;
  /** Present when the body had no timezone; the plan is re-normalized once it is resolved. */
  pending?: { rawEvents: unknown[]; startDate?: string };
};

function normalizeIn(
  rawEvents: unknown[],
  timezone: string,
  startDate: string | undefined,
  now: number,
): Response | { events: PlanEvent[]; today: string } {
  const today = startDate ?? todayIn(timezone, now);
  const plan = normalizePlan(rawEvents, { timezone, today });
  if (!plan.ok) {
    const errors: PlanError[] = plan.errors.slice(0, MAX_EVENTS);
    return calendarError("invalid_plan", 400, { errors });
  }
  return { events: plan.events, today };
}

/** Fills in a missing timezone from the Calendar setting, else DEFAULT_TIMEZONE. */
async function resolveTimezone(
  parsed: Parsed,
  auth: Authorized,
  deps: CalendarDeps,
  now: number,
): Promise<Response | Parsed> {
  if (!parsed.pending) return parsed;
  const tz = await getTimezone(auth.token, { fetchImpl: deps.fetchImpl });
  const timezone = tz.ok ? tz.timezone : DEFAULT_TIMEZONE;
  const plan = normalizeIn(parsed.pending.rawEvents, timezone, parsed.pending.startDate, now);
  if (plan instanceof Response) return plan;
  return { events: plan.events, today: plan.today, timezone, planKey: parsed.planKey };
}

/** Reads and validates a JSON plan body. Returns a 400 Response or the normalized plan. */
async function parsePlanBody(
  req: Request,
  schema: typeof ConflictsBody | typeof EventsBody,
  now: number,
): Promise<Response | Parsed> {
  let raw: unknown;
  try {
    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) return calendarError("invalid_body", 400);
    raw = JSON.parse(text);
  } catch {
    return calendarError("invalid_body", 400);
  }
  if (
    typeof raw === "object" &&
    raw !== null &&
    Array.isArray((raw as { events?: unknown }).events) &&
    (raw as { events: unknown[] }).events.length > MAX_EVENTS
  ) {
    return calendarError("too_many_events", 400);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return calendarError("invalid_body", 400);
  const body = parsed.data;

  if (body.timezone !== undefined && !isValidTimeZone(body.timezone)) {
    return calendarError("invalid_timezone", 400);
  }
  if (body.planKey !== undefined && !PLAN_KEY_RE.test(body.planKey)) {
    return calendarError("invalid_plan_key", 400);
  }
  if (body.startDate !== undefined && !isValidDate(body.startDate)) {
    return calendarError("invalid_start_date", 400);
  }
  // Validate now, before any Google call; without a timezone use the default
  // provisionally and re-normalize once the Calendar setting is known.
  const timezone = body.timezone ?? DEFAULT_TIMEZONE;
  const plan = normalizeIn(body.events, timezone, body.startDate, now);
  if (plan instanceof Response) return plan;
  const result: Parsed = { events: plan.events, timezone, today: plan.today, planKey: body.planKey };
  if (body.timezone === undefined) result.pending = { rawEvents: body.events, startDate: body.startDate };
  return result;
}

/** Config and same-origin checks for POST routes, before the body is read. */
function postPreflight(req: Request, deps: CalendarDeps): Response | null {
  const { cfg } = deps;
  if (isConfigError(cfg)) return errorResponse("server_misconfigured", 503);
  if (!sameOrigin(req, cfg.appOrigin)) return errorResponse("forbidden_origin", 403);
  return null;
}

function hasCalendar(auth: Authorized): boolean {
  return auth.session.scopes.includes(CALENDAR_SCOPE);
}

function markExpired(jar: CookieJar, auth: Authorized): void {
  writeSession(jar, auth.key, auth.uid, { ...auth.session, expired: true }, auth.secure);
  jar.delete({ name: ACCESS_COOKIE, path: ROOT_PATH });
}

// ---------- GET /api/calendar/status ----------

export async function handleCalendarStatus(
  req: Request,
  jar: CookieJar,
  deps: CalendarDeps,
): Promise<Response> {
  const auth = await authorize(req, jar, deps, () => null);
  if (auth instanceof Response) {
    if (auth.status === 401) return json({ connected: false, calendar: false }, 200);
    return auth;
  }
  const calendar = hasCalendar(auth);
  const body: { connected: true; calendar: boolean; timezone?: string } = { connected: true, calendar };
  if (calendar) {
    const tz = await getTimezone(auth.token, { fetchImpl: deps.fetchImpl });
    if (tz.ok) body.timezone = tz.timezone;
  }
  return json(body, 200);
}

// ---------- POST /api/calendar/conflicts ----------

export async function handleConflicts(
  req: Request,
  jar: CookieJar,
  deps: CalendarDeps,
): Promise<Response> {
  const pre = postPreflight(req, deps);
  if (pre) return pre;
  const parsed = await parsePlanBody(req, ConflictsBody, deps.now ?? Date.now());
  if (parsed instanceof Response) return parsed;

  const auth = await authorize(req, jar, deps, () => null);
  if (auth instanceof Response) return auth;
  if (!hasCalendar(auth)) return calendarError("calendar_not_granted", 403);

  const resolved = await resolveTimezone(parsed, auth, deps, deps.now ?? Date.now());
  if (resolved instanceof Response) return resolved;
  const { events, timezone, today, planKey } = resolved;
  // Info rows hold no time, so they never produce occurrences or conflicts.
  // Expand the bounded fetch window to cover any one-time event up to 60 days out,
  // with +1 day margin on timeMax so negative UTC offsets never clip evening events.
  let maxDays = 15;
  for (const ev of events) {
    if (ev.recurrence === "once" && ev.date && isValidDate(ev.date)) {
      const diff = Math.round(
        (Date.parse(`${ev.date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000,
      );
      if (diff >= 0) maxDays = Math.max(maxDays, Math.min(60, diff + 1));
    }
  }
  const occurrences = expandOccurrences(events, { today, days: Math.max(14, maxDays) });
  const listed = await listEvents(auth.token, {
    // A day of margin on each side; occurrences are compared in local time.
    timeMin: `${addDays(today, -1)}T00:00:00Z`,
    timeMax: `${addDays(today, maxDays + 1)}T00:00:00Z`,
    timeZone: timezone,
    fetchImpl: deps.fetchImpl,
  });
  if (!listed.ok) {
    if (listed.status === 401) {
      markExpired(jar, auth);
      return errorResponse("not_connected", 401, "expired");
    }
    // The plan is still usable; the client shows that conflicts were not checked.
    return json(
      { timezone, today, occurrences, existingEvents: [], conflicts: [], conflictsChecked: false, reason: listed.code, upstreamStatus: listed.upstreamStatus, upstreamReason: listed.upstreamReason },
      200,
    );
  }

  const ignoreIds = new Set(
    planKey ? events.map((e) => eventId(planKey, e.key, auth.session.sub)) : [],
  );
  // All-day and transparent ("free") entries do not block time.
  const blocking = listed.events.filter((e) => !e.allDay && !e.transparent);
  const existingEvents = listed.events.filter((e) => !ignoreIds.has(e.id));
  const conflicts = findConflicts(occurrences, blocking, { ignoreIds });
  return json({ timezone, today, occurrences, existingEvents, conflicts, conflictsChecked: true }, 200);
}

// ---------- POST /api/calendar/events ----------

export type EventResult = {
  key: string;
  status: InsertResult["status"];
  id: string;
  htmlLink?: string;
  upstreamStatus?: InsertResult["upstreamStatus"];
  upstreamReason?: InsertResult["upstreamReason"];
  error?: InsertResult["error"] | "no_occurrence" | "not_attempted";
};

export async function handleCreateEvents(
  req: Request,
  jar: CookieJar,
  deps: CalendarDeps,
): Promise<Response> {
  const pre = postPreflight(req, deps);
  if (pre) return pre;
  const parsed = await parsePlanBody(req, EventsBody, deps.now ?? Date.now());
  if (parsed instanceof Response) return parsed;
  const planKey = parsed.planKey!;

  // Info rows (e.g. rest days) are display-only and never sent to Google.
  const incomplete = parsed.events.filter((e) => !isInfo(e) && !isComplete(e)).map((e) => e.key);
  if (incomplete.length > 0) return calendarError("event_incomplete", 400, { keys: incomplete });

  const auth = await authorize(req, jar, deps, () => null);
  if (auth instanceof Response) return auth;
  if (!hasCalendar(auth)) return calendarError("calendar_not_granted", 403);

  const resolved = await resolveTimezone(parsed, auth, deps, deps.now ?? Date.now());
  if (resolved instanceof Response) return resolved;
  const { timezone, today } = resolved;
  const events = resolved.events.filter((e) => !isInfo(e));

  const results: EventResult[] = [];
  let stopped = false;
  // Sequential and bounded by MAX_EVENTS: keeps request volume predictable.
  for (const event of events) {
    const id = eventId(planKey, event.key, auth.session.sub);
    if (stopped) {
      results.push({ key: event.key, status: "failed", id, error: "not_attempted" });
      continue;
    }
    const startDate = firstOccurrence(event, today, timezone);
    if (!startDate) {
      results.push({ key: event.key, status: "failed", id, error: "no_occurrence" });
      continue;
    }
    const r = await insertEvent(auth.token, toGoogleEvent(event, { timezone, startDate }), id, {
      fetchImpl: deps.fetchImpl,
    });
    const result: EventResult = { key: event.key, status: r.status, id: r.id };
    if (r.htmlLink) result.htmlLink = r.htmlLink;
    if (r.error) result.error = r.error;
    if (r.upstreamStatus !== undefined) result.upstreamStatus = r.upstreamStatus;
    if (r.upstreamReason) result.upstreamReason = r.upstreamReason;
    results.push(result);
    if (r.error === "unauthorized") {
      markExpired(jar, auth);
      stopped = true;
    }
  }

  const count = (s: EventResult["status"]) => results.filter((r) => r.status === s).length;
  return json(
    {
      results,
      created: count("created"),
      existing: count("exists"),
      failed: count("failed"),
    },
    200,
  );
}

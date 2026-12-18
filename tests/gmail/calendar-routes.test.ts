// Calendar routes core with stubbed Google fetch. Fake config and tokens only.
// Validates: Requirements 15.16, 15.17
import { test } from "node:test";
import assert from "node:assert/strict";
import { deriveKey } from "../../src/lib/gmail/cookie-crypto.ts";
import { loadGmailConfig, type GmailConfig } from "../../src/lib/gmail/config.ts";
import { CALENDAR_SCOPE } from "../../src/lib/gmail/oauth-checks.ts";
import { applyCookies, requestCookieJar } from "../../src/lib/gmail/oauth-flow.ts";
import { writeAccess, writeSession, type CookieJar, type RefreshFn } from "../../src/lib/gmail/session-core.ts";
import type { GmailSession } from "../../src/lib/gmail/types.ts";
import { APP_COOKIE, ensureAppSession } from "../../src/lib/session/app-session.ts";
import {
  handleCalendarStatus,
  handleConflicts,
  handleCreateEvents,
} from "../../src/lib/calendar/routes-core.ts";
import { eventId, normalizePlan } from "../../src/lib/calendar/plan.ts";

const SECRET = "test-session-secret-0123456789-abcdefghij"; // fake
const ACCESS_TOKEN = "ya29.fake-calendar-access-token";
const REFRESH_TOKEN = "1//fake-calendar-refresh-token";
const NOW = Date.UTC(2025, 0, 6, 18, 0); // Monday 2025-01-06, 10:00 in Los Angeles
const ORIGIN = "http://localhost:3000";
const TZ = "America/Los_Angeles";
const SUB = "sub-cal-1";

const cfg = loadGmailConfig({
  GOOGLE_CLIENT_ID: "fake-client-id.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "fake-client-secret",
  GOOGLE_REDIRECT_URI: `${ORIGIN}/api/gmail/callback`,
  GMAIL_SESSION_SECRET: SECRET,
  GMAIL_ALLOWED_ACCOUNTS: "tester@example.com",
}) as GmailConfig;
const KEY = deriveKey(SECRET);

const GMAIL_ONLY = ["openid", "https://www.googleapis.com/auth/gmail.readonly"];

function cookies(scopes: string[] = [...GMAIL_ONLY, CALENDAR_SCOPE]): string {
  const values = new Map<string, string>();
  const seed: CookieJar = {
    get: (n) => (values.has(n) ? { value: values.get(n)! } : undefined),
    set: (n: string, v: string) => void values.set(n, v),
    delete: ({ name }) => void values.delete(name),
  };
  const session: GmailSession = {
    v: 1,
    sub: SUB,
    email: "tester@example.com",
    refreshToken: REFRESH_TOKEN,
    scopes,
    connectedAt: NOW - 1000,
  };
  // Connector cookies are bound to the app session uid (Requirement 16.5).
  const uid = ensureAppSession(seed, KEY, false, NOW);
  writeSession(seed, KEY, uid, session, false);
  writeAccess(seed, KEY, uid, { v: 1, sub: SUB, accessToken: ACCESS_TOKEN, expiresAt: NOW + 3600_000 }, false, NOW);
  return [...values].map(([n, v]) => `${n}=${v}`).join("; ");
}

const refresh: RefreshFn = async () => {
  throw new Error("refresh must not run in these tests");
};

type Call = { url: URL; method: string; body?: Record<string, unknown> };

/** Fake Calendar: stores inserted IDs, returns 409 for repeats, fails titles listed in `failTitles`. */
function calendarStub(opts: { failTitles?: string[]; existing?: unknown[] } = {}) {
  const calls: Call[] = [];
  const created = new Map<string, string>();
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    calls.push({ url, method, body });
    const path = url.pathname;
    if (path.endsWith("/users/me/settings/timezone")) return Response.json({ value: TZ });
    if (path.endsWith("/calendars/primary/events") && method === "GET") {
      return Response.json({ items: opts.existing ?? [] });
    }
    if (path.endsWith("/calendars/primary/events") && method === "POST") {
      const id = String(body!.id);
      if (opts.failTitles?.includes(String(body!.summary))) return new Response("{}", { status: 500 });
      if (created.has(id)) return new Response("{}", { status: 409 });
      const link = `https://www.google.com/calendar/event?eid=${id}`;
      created.set(id, link);
      return Response.json({ id, htmlLink: link, status: "confirmed" });
    }
    const m = /\/calendars\/primary\/events\/([a-v0-9]+)$/.exec(path);
    if (m && created.has(m[1])) return Response.json({ id: m[1], htmlLink: created.get(m[1]), status: "confirmed" });
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

function post(path: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json", cookie: cookies(), ...headers },
    body: JSON.stringify(body),
  });
}

async function run(
  handler: typeof handleCreateEvents,
  req: Request,
  fetchImpl: typeof fetch,
): Promise<{ res: Response; body: Record<string, unknown>; text: string }> {
  const jar = requestCookieJar(req);
  const res = applyCookies(await handler(req, jar, { cfg, refresh, fetchImpl, now: NOW }), jar);
  const text = await res.text();
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.ok(!text.includes(ACCESS_TOKEN) && !text.includes(REFRESH_TOKEN), "no token in responses");
  return { res, body: JSON.parse(text), text };
}

const EVENTS = [
  { title: "Code", days: ["Monday"], start: "8 AM", end: "noon" },
  { title: "Gym", days: ["Monday"], start: "4 PM" },
  { title: "Code", days: ["Tuesday"], start: "4 PM", end: "8 PM" },
];
const PLAN_KEY = "msg-123";

const OUTING = {
  title: "Christmas Outing Day with Sister",
  date: "2026-12-25",
  start: "14:00",
  end: "15:00",
  recurrence: "once",
};

test("the reported one-time outing reaches Google as a one-hour event on the primary calendar", async () => {
  const stub = calendarStub();
  const req = post("/api/calendar/events", { planKey: PLAN_KEY, events: [OUTING], timezone: "Asia/Kolkata" });
  const { body } = await run(handleCreateEvents, req, stub.fetchImpl);
  assert.equal(body.created, 1);
  const call = stub.calls[0];
  assert.match(call.url.pathname, /\/calendars\/primary\/events$/);
  assert.equal(call.method, "POST");
  assert.equal(call.body?.summary, OUTING.title);
  assert.deepEqual(call.body?.start, { dateTime: "2026-12-25T14:00:00", timeZone: "Asia/Kolkata" });
  assert.deepEqual(call.body?.end, { dateTime: "2026-12-25T15:00:00", timeZone: "Asia/Kolkata" });
  assert.match(String(call.body?.id), /^[a-v0-9]{5,1024}$/);
});

test("Calendar routes retain only safe Google error details and keep conflict uncertainty", async () => {
  const google: typeof fetch = async (_url, init) => Response.json({
    error: {
      message: "private upstream diagnostic",
      errors: [{ reason: init?.method === "POST" ? "forbidden" : "accessNotConfigured" }],
      details: init?.method === "POST" ? [{ reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" }] : [],
    },
  }, { status: 403 });
  const plan = { planKey: PLAN_KEY, events: [OUTING], timezone: "Asia/Kolkata" };
  const create = await run(handleCreateEvents, post("/api/calendar/events", plan), google);
  const [item] = create.body.results as Record<string, unknown>[];
  assert.equal(item.status, "failed");
  assert.equal(item.upstreamStatus, 403);
  assert.equal(item.upstreamReason, "insufficientPermissions");
  assert.doesNotMatch(create.text, /private upstream diagnostic/);
  const conflicts = await run(handleConflicts, post("/api/calendar/conflicts", plan), google);
  assert.equal(conflicts.body.conflictsChecked, false);
  assert.equal(conflicts.body.upstreamStatus, 403);
  assert.equal(conflicts.body.upstreamReason, "accessNotConfigured");
  assert.doesNotMatch(conflicts.text, /private upstream diagnostic/);
});

test("another app session cannot replay the Calendar connector cookies", async () => {
  const original = cookies().split("; ");
  const secondApp = cookies().split("; ").find((cookie) => cookie.startsWith(`${APP_COOKIE}=`));
  assert.ok(secondApp);
  assert.notEqual(secondApp, original.find((cookie) => cookie.startsWith(`${APP_COOKIE}=`)));
  const cookie = [secondApp, ...original.filter((entry) => !entry.startsWith(`${APP_COOKIE}=`))].join("; ");
  const plan = { planKey: PLAN_KEY, events: [OUTING], timezone: "Asia/Kolkata" };
  const noFetch: typeof fetch = async () => assert.fail("a different app session must never reach Google");
  const status = new Request(`${ORIGIN}/api/calendar/status`, { headers: { cookie } });
  assert.deepEqual((await run(handleCalendarStatus, status, noFetch)).body, { connected: false, calendar: false });
  assert.equal((await run(handleConflicts, post("/api/calendar/conflicts", plan, { cookie }), noFetch)).res.status, 401);
  assert.equal((await run(handleCreateEvents, post("/api/calendar/events", plan, { cookie }), noFetch)).res.status, 401);
});

test("create → created with links; repeat → 409 → exists with link", async () => {
  const stub = calendarStub();
  const first = await run(handleCreateEvents, post("/api/calendar/events", { planKey: PLAN_KEY, events: EVENTS, timezone: TZ }), stub.fetchImpl);
  assert.equal(first.res.status, 200);
  assert.deepEqual([first.body.created, first.body.existing, first.body.failed], [3, 0, 0]);
  const results = first.body.results as { key: string; status: string; id: string; htmlLink?: string }[];
  assert.ok(results.every((r) => r.status === "created" && r.htmlLink?.startsWith("https://www.google.com/")));

  const inserts = stub.calls.filter((c) => c.method === "POST");
  const keys = (normalizePlan(EVENTS, { timezone: TZ, today: "2025-01-06" }) as { ok: true; events: { key: string }[] }).events;
  assert.deepEqual(inserts.map((c) => c.body!.id), keys.map((k) => eventId(PLAN_KEY, k.key, SUB)));
  assert.deepEqual(inserts[0].body!.start, { dateTime: "2025-01-06T08:00:00", timeZone: TZ });
  assert.deepEqual(inserts[2].body!.start, { dateTime: "2025-01-07T16:00:00", timeZone: TZ });
  assert.deepEqual(inserts[2].body!.recurrence, ["RRULE:FREQ=WEEKLY;BYDAY=TU"]);
  for (const c of stub.calls) assert.equal(c.url.host, "www.googleapis.com");

  const again = await run(handleCreateEvents, post("/api/calendar/events", { planKey: PLAN_KEY, events: EVENTS, timezone: TZ }), stub.fetchImpl);
  assert.deepEqual([again.body.created, again.body.existing, again.body.failed], [0, 3, 0]);
  const againResults = again.body.results as { status: string; htmlLink?: string; id: string }[];
  assert.deepEqual(againResults.map((r) => r.htmlLink), results.map((r) => r.htmlLink));
});

test("one failure gives partial counts and no success claim for it", async () => {
  const stub = calendarStub({ failTitles: ["Gym"] });
  const { body } = await run(handleCreateEvents, post("/api/calendar/events", { planKey: PLAN_KEY, events: EVENTS, timezone: TZ }), stub.fetchImpl);
  assert.deepEqual([body.created, body.existing, body.failed], [2, 0, 1]);
  const gym = (body.results as { status: string; error?: string; htmlLink?: string }[])[1];
  assert.equal(gym.status, "failed");
  assert.equal(gym.error, "calendar_unavailable");
  assert.equal(gym.htmlLink, undefined);
});

test("no calendar scope → 403 calendar_not_granted and no Calendar call", async () => {
  const stub = calendarStub();
  const req = post("/api/calendar/events", { planKey: PLAN_KEY, events: EVENTS, timezone: TZ }, { cookie: cookies(GMAIL_ONLY) });
  const { res, body } = await run(handleCreateEvents, req, stub.fetchImpl);
  assert.equal(res.status, 403);
  assert.equal((body.error as { code: string }).code, "calendar_not_granted");
  assert.equal(stub.calls.length, 0);
});

test("missing start → 400 event_incomplete before any fetch", async () => {
  const stub = calendarStub();
  // "Cook chicken" now gets a suggested 13:00 start (16.5), so use a title with no default.
  const events = [...EVENTS, { title: "Call the bank", days: ["Monday"] }];
  const { res, body } = await run(handleCreateEvents, post("/api/calendar/events", { planKey: PLAN_KEY, events, timezone: TZ }), stub.fetchImpl);
  assert.equal(res.status, 400);
  assert.equal((body.error as { code: string }).code, "event_incomplete");
  assert.equal(stub.calls.length, 0);
});

test("cross-origin POST → 403 before any fetch", async () => {
  const stub = calendarStub();
  for (const handler of [handleCreateEvents, handleConflicts]) {
    const req = post("/api/calendar/events", { planKey: PLAN_KEY, events: EVENTS, timezone: TZ }, { origin: "https://evil.example" });
    const { res, body } = await run(handler, req, stub.fetchImpl);
    assert.equal(res.status, 403);
    assert.equal((body.error as { code: string }).code, "forbidden_origin");
  }
  assert.equal(stub.calls.length, 0);
});

test("invalid body and timezone are rejected with 400", async () => {
  const stub = calendarStub();
  const bad = await run(handleCreateEvents, post("/api/calendar/events", { events: EVENTS, timezone: TZ }), stub.fetchImpl);
  assert.equal(bad.res.status, 400);
  const tz = await run(handleCreateEvents, post("/api/calendar/events", { planKey: PLAN_KEY, events: EVENTS, timezone: "Mars/Base" }), stub.fetchImpl);
  assert.equal((tz.body.error as { code: string }).code, "invalid_timezone");
  assert.equal(stub.calls.length, 0);
});

test("conflicts route reports calendar and plan overlaps for the next 14 days", async () => {
  const stub = calendarStub({
    existing: [
      { id: "e1", summary: "Dentist", start: { dateTime: "2025-01-06T09:00:00-08:00" }, end: { dateTime: "2025-01-06T10:00:00-08:00" }, htmlLink: "https://www.google.com/calendar/event?eid=e1", status: "confirmed" },
      { id: "e2", summary: "Holiday", start: { date: "2025-01-07" }, end: { date: "2025-01-08" } },
    ],
  });
  const events = [...EVENTS, { title: "Standup", days: ["MO"], start: "11:30", end: "12:30" }];
  const { res, body } = await run(handleConflicts, post("/api/calendar/conflicts", { events, timezone: TZ }), stub.fetchImpl);
  assert.equal(res.status, 200);
  const list = stub.calls[0].url.searchParams;
  assert.equal(list.get("singleEvents"), "true");
  assert.equal(list.get("timeZone"), TZ);
  const conflicts = body.conflicts as { conflictsWith: { summary: string; source: string } }[];
  assert.deepEqual(
    conflicts.map((c) => `${c.conflictsWith.source}:${c.conflictsWith.summary}`),
    ["calendar:Dentist", "plan:Standup", "plan:Standup"],
  );
  assert.equal((body.occurrences as unknown[]).length, 8);
});

test("status reports connection, calendar scope, and timezone", async () => {
  const stub = calendarStub();
  const get = (cookie?: string) =>
    new Request(`${ORIGIN}/api/calendar/status`, { headers: cookie ? { cookie } : {} });
  const full = await run(handleCalendarStatus, get(cookies()), stub.fetchImpl);
  assert.deepEqual(full.body, { connected: true, calendar: true, timezone: TZ });
  const gmailOnly = await run(handleCalendarStatus, get(cookies(GMAIL_ONLY)), stub.fetchImpl);
  assert.deepEqual(gmailOnly.body, { connected: true, calendar: false });
  const none = await run(handleCalendarStatus, get(), stub.fetchImpl);
  assert.deepEqual(none.body, { connected: false, calendar: false });
});

// ---------- Requirement 16.9 ----------

test("conflicts that can't be fetched → 200 with conflictsChecked: false", async () => {
  const ok = calendarStub();
  const good = await run(handleConflicts, post("/api/calendar/conflicts", { events: EVENTS, timezone: TZ }), ok.fetchImpl);
  assert.equal(good.body.conflictsChecked, true);

  const failing = (async () => new Response("{}", { status: 503 })) as typeof fetch;
  const { res, body } = await run(handleConflicts, post("/api/calendar/conflicts", { events: EVENTS, timezone: TZ }), failing);
  assert.equal(res.status, 200);
  assert.equal(body.conflictsChecked, false);
  assert.equal(body.reason, "calendar_unavailable");
  assert.deepEqual(body.conflicts, []);
  assert.equal((body.occurrences as unknown[]).length, 6);
});

test("cycle plan: info rows are never sent; interval RRULE anchored at each startDate", async () => {
  const stub = calendarStub();
  const events = [
    { title: "Dips + pull-ups", recurrence: "interval", intervalDays: 3, startDate: "2025-01-06", start: "7 AM" },
    { title: "Push + legs", recurrence: "interval", intervalDays: 3, startDate: "2025-01-07", start: "7 AM" },
    { title: "Rest", recurrence: "interval", intervalDays: 3, startDate: "2025-01-08" },
  ];
  const { body } = await run(handleCreateEvents, post("/api/calendar/events", { planKey: PLAN_KEY, events, timezone: TZ }), stub.fetchImpl);
  assert.deepEqual([body.created, body.failed], [2, 0]);
  const inserts = stub.calls.filter((c) => c.method === "POST");
  assert.deepEqual(inserts.map((c) => c.body!.summary), ["Dips + pull-ups", "Push + legs"]);
  assert.deepEqual(inserts.map((c) => (c.body!.start as { dateTime: string }).dateTime), ["2025-01-06T07:00:00", "2025-01-07T07:00:00"]);
  assert.deepEqual(inserts[0].body!.recurrence, ["RRULE:FREQ=DAILY;INTERVAL=3"]);

  const conflicts = await run(handleConflicts, post("/api/calendar/conflicts", { events, timezone: TZ }), calendarStub().fetchImpl);
  const occ = conflicts.body.occurrences as { title: string }[];
  assert.ok(occ.length > 0 && occ.every((o) => o.title !== "Rest"));
});

test("missing timezone uses the Calendar setting, then Asia/Kolkata", async () => {
  const stub = calendarStub();
  const withSetting = await run(handleConflicts, post("/api/calendar/conflicts", { events: EVENTS }), stub.fetchImpl);
  assert.equal(withSetting.body.timezone, TZ);

  const noSetting = (async (input: string | URL | Request) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/users/me/settings/timezone")) return new Response("{}", { status: 500 });
    return Response.json({ items: [] });
  }) as typeof fetch;
  const fallback = await run(handleConflicts, post("/api/calendar/conflicts", { events: EVENTS }), noSetting);
  assert.equal(fallback.res.status, 200);
  assert.equal(fallback.body.timezone, "Asia/Kolkata");
  assert.equal(fallback.body.today, "2025-01-06");
});

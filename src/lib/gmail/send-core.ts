// Core logic for POST /api/gmail/send (Requirement 16.13). No `server-only`
// and relative `.ts` imports only, so plain `node --test` can load it.
// Config, token refresh, fetch, env, and the idempotency store are injected.
//
// Order of checks: config → same-origin → body validation (before any refresh
// or Gmail call) → access token → gmail.send scope → recipient allowlist →
// idempotency → reply-target lookup → send.
//
// Security: error bodies and logs carry only fixed codes and HTTP statuses.
// Message bodies, recipients, tokens, and Google response bodies are never
// logged. The only addresses ever echoed back are ones the user typed.

import { createHash } from "node:crypto";
import { embedRestaurantPhotos } from "./inline-photos.ts";
import { buildDraftEmail } from "./export-email.ts";
import { buildGoogleCalendarUrl, buildIcsContent, icsFilename, resolveEventWindow } from "./ics.ts";
import { createRsvpToken, hashRecipientScope } from "./rsvp-token.ts";
import { saveInvitation } from "./rsvp-store.ts";
import { z } from "zod";
import { isConfigError } from "./config.ts";
import {
  GMAIL_API_BASE,
  getMessagesMeta,
  isValidMessageId,
  isValidThreadId,
  type FetchLike,
} from "./gmail-api.ts";
import { parseList, SEND_SCOPE } from "./oauth-checks.ts";
import { ACCESS_COOKIE, ROOT_PATH, sameOrigin, writeSession, type CookieJar } from "./session-core.ts";
import { authorize, errorResponse, gmailFailure, json, type Authorized, type ThreadsDeps } from "./threads-core.ts";
import {
  AddressError,
  buildRawMessage,
  HeaderInjectionError,
  isValidEmailAddress,
  MAX_RECIPIENTS,
} from "./rfc2822.ts";

type Env = Record<string, string | undefined>;

export const IDEMPOTENCY_TTL_MS = 10 * 60 * 1000;
const MAX_BODY_BYTES = 3 * 1024 * 1024;
const SEND_TIMEOUT_MS = 20_000;
const MAX_REFERENCES = 20;

export type SendErrorCode =
  | "invalid_body"
  | "invalid_recipient"
  | "too_many_recipients"
  | "invalid_header"
  | "send_not_granted"
  | "recipient_not_allowed"
  | "reply_target_not_found"
  | "photo_unavailable"
  | "send_failed";

const MESSAGES: Record<SendErrorCode, string> = {
  invalid_body: "Invalid request body.",
  invalid_recipient: "One or more email addresses are invalid.",
  too_many_recipients: `An email can have at most ${MAX_RECIPIENTS} recipients.`,
  invalid_header: "The subject or reply headers contain invalid characters.",
  send_not_granted: "Sending is not allowed yet. Allow sending on the Connectors page.",
  recipient_not_allowed: "Some recipients are not on this demo's send allowlist.",
  reply_target_not_found: "The email being replied to was not found.",
  photo_unavailable: "A restaurant photo could not be embedded. Check the photo links in the draft and try again. No email was sent.",
  send_failed: "Gmail didn't send the email. Nothing was sent.",
};

function sendError(code: SendErrorCode, status: number, extra: Record<string, unknown> = {}): Response {
  return json({ error: { code, message: MESSAGES[code] }, ...extra }, status);
}

// ---------- body ----------

const Address = z.string().trim().max(320);

const InvitationAgendaSchema = z.object({
  time: z.string().max(24).optional(),
  title: z.string().min(1).max(120),
  detail: z.string().max(180).optional(),
});

const InvitationHighlightSchema = z.object({
  kind: z.string().max(40).optional(),
  rank: z.number().optional(),
  name: z.string().min(1).max(160),
  optional: z.boolean().optional(),
  subtitle: z.string().max(220).optional(),
  address: z.string().max(240).optional(),
  rating: z.string().max(60).optional(),
  priceRange: z.string().max(60).optional(),
  summary: z.string().max(400).optional(),
  imageUrl: z.string().max(2000).optional(),
  mapsUrl: z.string().max(2000).optional(),
  details: z.array(z.string().max(240)).max(4).optional(),
  sourceUrls: z.array(z.object({ label: z.string().max(80), url: z.string().max(2000) })).max(5),
});

const InvitationSchema = z.object({
  uid: z.string().max(180).optional(),
  title: z.string().min(1).max(180),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  allDay: z.boolean(),
  start: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  end: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  timezone: z.string().min(1).max(64),
  location: z.string().max(260).optional(),
  description: z.string().max(2000).optional(),
  hostName: z.string().max(100).optional(),
  rsvpEnabled: z.boolean(),
  rsvpNote: z.string().max(160).optional(),
  heroImageUrl: z.string().max(2000).optional(),
  greeting: z.string().max(300).optional(),
  agenda: z.array(InvitationAgendaSchema).max(10).optional(),
  highlightItems: z.array(InvitationHighlightSchema).max(12).optional(),
  sequence: z.number().int().min(0).max(1000).optional(),
});

const SendBody = z.object({
  to: z.array(Address).min(1).max(MAX_RECIPIENTS),
  cc: z.array(Address).max(MAX_RECIPIENTS).optional(),
  subject: z.string().max(300),
  body: z.string().max(50_000),
  html: z.string().max(2_000_000).optional(),
  reportCsv: z.object({
    filename: z.string().max(110).regex(/^[A-Za-z0-9._ -]+\.csv$/i),
    data: z.string().min(1).refine(value => !value.includes("\0") && Buffer.byteLength(value) <= 2 * 1024 * 1024),
  }).optional(),
  scorePdf: z.object({
    filename: z.string().min(5).max(120).regex(/^[^\r\n\0/\\]+\.pdf$/i),
    data: z.string().max(16 * 1024 * 1024).base64().refine(value => {
      const bytes=Buffer.from(value,"base64");
      return bytes.subarray(0,5).toString("ascii")==="%PDF-" && bytes.subarray(-1024).includes("%%EOF");
    }),
  }).optional(),
  invitation: InvitationSchema.optional(),
  threadId: z.string().max(64).optional(),
  inReplyToMessageId: z.string().max(64).optional(),
  idempotencyKey: z.uuid(),
});

export type SendRequest = z.infer<typeof SendBody>;

async function parseBody(req: Request): Promise<Response | SendRequest> {
  let raw: unknown;
  let size: number;
  try {
    const text = await req.text();
    size = Buffer.byteLength(text, "utf8");
    if (size > MAX_BODY_BYTES + 16 * 1024 * 1024) return sendError("invalid_body", 400);
    raw = JSON.parse(text);
  } catch {
    return sendError("invalid_body", 400);
  }
  const parsed = SendBody.safeParse(raw);
  if (!parsed.success) return sendError("invalid_body", 400);
  const body = parsed.data;
  if ((body.scorePdf && body.reportCsv) || ((body.scorePdf || body.reportCsv) && (body.invitation || body.threadId || !body.html)) ||
      size - (body.scorePdf?.data.length ?? 0)>MAX_BODY_BYTES)
    return sendError("invalid_body",400);
  const recipients = [...body.to, ...(body.cc ?? [])];
  if (recipients.length > MAX_RECIPIENTS) return sendError("too_many_recipients", 400);
  if (!recipients.every((a) => isValidEmailAddress(a))) return sendError("invalid_recipient", 400);
  if (body.threadId !== undefined && !isValidThreadId(body.threadId)) {
    return errorResponse("invalid_thread_id", 400);
  }
  if (body.inReplyToMessageId !== undefined && !isValidMessageId(body.inReplyToMessageId)) {
    return errorResponse("invalid_message_id", 400);
  }
  return body;
}

// ---------- idempotency ----------

type Outcome = { status: number; body: unknown; attempted: boolean };
type Entry = { expiresAt: number; promise: Promise<Outcome> };

export interface IdempotencyStore {
  readonly entries: Map<string, Entry>;
}

export function createIdempotencyStore(): IdempotencyStore {
  return { entries: new Map() };
}

/** Process-local store shared by the route (one per server process). */
const defaultStore = createIdempotencyStore();

export function idempotencyId(uid: string, key: string): string {
  return createHash("sha256").update(`${uid}\u0000${key}`).digest("hex");
}

function prune(store: IdempotencyStore, now: number): void {
  for (const [id, entry] of store.entries) if (entry.expiresAt <= now) store.entries.delete(id);
}

// ---------- handler ----------

export interface SendDeps extends ThreadsDeps {
  env?: Env;
  store?: IdempotencyStore;
}

export async function handleSend(req: Request, jar: CookieJar, deps: SendDeps): Promise<Response> {
  const { cfg } = deps;
  if (isConfigError(cfg)) return errorResponse("server_misconfigured", 503);
  if (!sameOrigin(req, cfg.appOrigin)) return errorResponse("forbidden_origin", 403);

  const body = await parseBody(req);
  if (body instanceof Response) return body;

  const auth = await authorize(req, jar, deps, () => null);
  if (auth instanceof Response) return auth;
  if (!auth.session.scopes.includes(SEND_SCOPE)) return sendError("send_not_granted", 403);

  const recipients = (deps.env ?? process.env).GMAIL_SEND_ALLOWLIST?.trim();
  const allowlist = recipients === "*" ? [] : parseList(recipients);
  if (allowlist.length > 0) {
    const allowed = new Set(allowlist);
    // Only addresses the user typed are echoed back.
    const blocked = [...body.to, ...(body.cc ?? [])].filter((a) => !allowed.has(a.toLowerCase()));
    if (blocked.length > 0) return sendError("recipient_not_allowed", 403, { recipients: blocked });
  }

  const store = deps.store ?? defaultStore;
  const now = deps.now ?? Date.now();
  prune(store, now);
  const id = idempotencyId(auth.uid, body.idempotencyKey);
  let entry = store.entries.get(id);
  if (!entry) {
    entry = { expiresAt: now + IDEMPOTENCY_TTL_MS, promise: performSend(body, jar, auth, deps) };
    store.entries.set(id, entry);
    const created = entry;
    // Failures before anything reached Gmail's send endpoint can be retried with the same key.
    void created.promise.then((o) => {
      if (!o.attempted && store.entries.get(id) === created) store.entries.delete(id);
    });
  }
  const outcome = await entry.promise;
  return json(outcome.body, outcome.status);
}

async function responseOutcome(res: Response, attempted: boolean): Promise<Outcome> {
  return { status: res.status, body: await res.json(), attempted };
}

async function performSend(
  body: SendRequest,
  jar: CookieJar,
  auth: Authorized,
  deps: SendDeps,
): Promise<Outcome> {
  try {
    return await sendOnce(body, jar, auth, deps);
  } catch {
    console.warn("[gmail] send error:", "internal");
    return responseOutcome(sendError("send_failed", 502), true);
  }
}

async function sendOnce(
  body: SendRequest,
  jar: CookieJar,
  auth: Authorized,
  deps: SendDeps,
): Promise<Outcome> {
  const fetchImpl: FetchLike = deps.fetchImpl ?? fetch;
  let threadId = body.threadId;
  let inReplyTo: string | undefined;
  let references: string | undefined;

  if (body.inReplyToMessageId !== undefined) {
    // Threading headers come from Gmail, never from the client.
    const meta = await getMessagesMeta(auth.token, [body.inReplyToMessageId], { fetchImpl });
    if (!meta.ok) return responseOutcome(gmailFailure(meta, jar, auth), false);
    const target = meta.data.messages[0];
    if (!target) return responseOutcome(sendError("reply_target_not_found", 404), false);
    threadId = target.threadId;
    if (target.rfcMessageId) {
      inReplyTo = target.rfcMessageId;
      const ids = [...(target.references?.split(" ") ?? []), target.rfcMessageId];
      references = [...new Set(ids)].slice(-MAX_REFERENCES).join(" ");
    }
  }

  let outgoingHtml = body.html;
  let outgoingText = body.body;
  let rsvpLink: ReturnType<typeof createRsvpToken>["payload"] | undefined;
  let icsAttachment: { filename: string; content: string; method: "PUBLISH" | "REQUEST" } | undefined;

  if (body.invitation && !isConfigError(deps.cfg)) {
    const window = resolveEventWindow({
      ...body.invitation,
      organizerEmail: auth.session.email,
      description: body.invitation.description ?? body.body.slice(0, 1200),
    });
    if (!window.valid) {
      return responseOutcome(sendError("invalid_body", 400), false);
    }
    const calendarUrl = buildGoogleCalendarUrl(window);
    const icsContent = buildIcsContent(window, { method: "PUBLISH" });
    icsAttachment = { filename: icsFilename(window.title), content: icsContent, method: "PUBLISH" };

    let rsvpYesUrl: string | undefined;
    let rsvpNoUrl: string | undefined;
    if (body.invitation.rsvpEnabled) {
      const recipients = [...body.to, ...(body.cc ?? [])];
      const { token, payload } = createRsvpToken(
        {
          uid: window.uid,
          scope: recipients.length === 1 ? "single" : "batch",
          recipientHash: hashRecipientScope(recipients),
          title: window.title,
          date: window.date,
          allDay: window.allDay,
          start: window.start,
          end: window.end,
          endDate: window.endDate,
          timezone: window.timezone,
          location: window.location,
          hostName: body.invitation.hostName ?? auth.session.email.split("@")[0],
          rsvpNote: body.invitation.rsvpNote,
          heroImageUrl: body.invitation.heroImageUrl,
          agenda: body.invitation.agenda,
        },
        deps.cfg.sessionSecret,
      );
      rsvpLink = payload;
      const base = `${deps.cfg.appOrigin}/rsvp/${encodeURIComponent(token)}`;
      rsvpYesUrl = `${base}?choice=yes`;
      rsvpNoUrl = `${base}?choice=no`;
    }

    const built = buildDraftEmail(body.body, body.invitation.highlightItems ?? [], {
      subject: body.subject,
      invitation: { ...body.invitation, ...window, organizerEmail: auth.session.email },
      rsvpYesUrl,
      rsvpNoUrl,
      calendarUrl,
      icsAttached: true,
      showFooter: true,
    });
    outgoingHtml = built.html;
    outgoingText = built.text;
  }

  let photoMessage: Awaited<ReturnType<typeof embedRestaurantPhotos>>;
  try {
    photoMessage = await embedRestaurantPhotos(outgoingHtml, fetchImpl, { allowRemoteFallback: Boolean(body.invitation) });
  } catch {
    return responseOutcome(sendError("photo_unavailable", 422), false);
  }
  let raw: string;
  try {
    raw = buildRawMessage({
      from: auth.session.email,
      to: body.to,
      cc: body.cc,
      subject: body.subject,
      body: outgoingText,
      ...photoMessage,
      ...(body.reportCsv ? {reportCsv:body.reportCsv} : {}),
      ...(body.scorePdf ? {scorePdf:body.scorePdf} : {}),
      ...(icsAttachment ? { icsAttachment } : {}),
      inReplyTo,
      references,
    });
  } catch (err) {
    if (err instanceof HeaderInjectionError) return responseOutcome(sendError("invalid_header", 400), false);
    if (err instanceof AddressError) {
      const code = err.code === "too_many_recipients" ? "too_many_recipients" : "invalid_recipient";
      return responseOutcome(sendError(code, 400), false);
    }
    throw err;
  }

  if (rsvpLink && body.invitation && !isConfigError(deps.cfg)) {
    try {
      await saveInvitation(rsvpLink, {
        body: body.body,
        items: body.invitation.highlightItems ?? [],
        heroImageUrl: body.invitation.heroImageUrl,
        agenda: body.invitation.agenda,
      }, deps.cfg.sessionSecret, deps.env?.RSVP_STORE_PATH);
    } catch {
      return responseOutcome(sendError("send_failed", 502), false);
    }
  }
  let res: Response;
  try {
    res = await fetchImpl(`${GMAIL_API_BASE}/messages/send`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${auth.token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(threadId ? { raw, threadId } : { raw }),
      cache: "no-store",
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
  } catch {
    console.warn("[gmail] send error:", "network_error");
    return responseOutcome(sendError("send_failed", 502), true);
  }

  if (!res.ok) {
    console.warn("[gmail] send error:", res.status);
    res.body?.cancel().catch(() => {});
    if (res.status === 401) {
      writeSession(jar, auth.key, auth.uid, { ...auth.session, expired: true }, auth.secure);
      jar.delete({ name: ACCESS_COOKIE, path: ROOT_PATH });
      // Gmail rejected the credentials, so nothing was sent; the key may be retried.
      return responseOutcome(errorResponse("not_connected", 401, "expired"), false);
    }
    if (res.status === 403) return responseOutcome(sendError("send_not_granted", 403), false);
    return responseOutcome(sendError("send_failed", 502, { gmailStatus: res.status }), true);
  }

  let data: unknown;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  const sent = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  // Success is reported only when Gmail returns the new message's ID.
  if (!isValidMessageId(sent.id)) {
    console.warn("[gmail] send error:", "no_id");
    return responseOutcome(sendError("send_failed", 502), true);
  }
  const sentThread = isValidThreadId(sent.threadId) ? sent.threadId : threadId;
  return { status: 200, body: { ok: true, id: sent.id, threadId: sentThread ?? null }, attempted: true };
}

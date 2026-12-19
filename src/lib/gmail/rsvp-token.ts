// Server-only opaque, authenticated, time-bounded RSVP tokens.
// Reuses AES-256-GCM sealing from `cookie-crypto.ts` with a dedicated HKDF
// purpose key derived from `GMAIL_SESSION_SECRET`. Zero OAuth tokens or
// private Calendar credentials are ever placed inside an RSVP token or URL.

import { createHash, randomUUID } from "node:crypto";
import { deriveKey, seal, unseal } from "./cookie-crypto.ts";
import { isValidDate, parseTime } from "../calendar/plan.ts";
import { normalizeTimezone } from "./ics.ts";

const RSVP_KEY_PURPOSE = "smart-inbox-rsvp-v1";
const RSVP_AAD = "openui-rsvp-token-v1";
const DEFAULT_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 days
const MAX_TOKEN_LENGTH = 4096;

export interface RsvpAgendaEntry {
  time?: string;
  title: string;
  detail?: string;
}

export interface RsvpTokenPayload {
  v: 1;
  /** Unique identifier used as the key in the RSVP response store. */
  rsvpId: string;
  /** Stable RFC 5545 event UID so `.ics` downloads match the emailed invite. */
  uid: string;
  /** "single" when mailed to one recipient; "batch" when shared in a multi-recipient send. */
  scope: "single" | "batch";
  /** Truncated SHA-256 digest of the recipient email(s); never exposes raw addresses in URLs. */
  recipientHash: string;
  title: string;
  date: string;
  allDay: boolean;
  start?: string;
  end?: string;
  endDate?: string;
  timezone: string;
  location?: string;
  description?: string;
  hostName?: string;
  rsvpNote?: string;
  heroImageUrl?: string;
  agenda?: RsvpAgendaEntry[];
  /** Expiry epoch milliseconds. */
  exp: number;
  issuedAt: number;
}

export function hashRecipientScope(emails: readonly string[]): string {
  const normalized = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))].sort().join(",");
  return createHash("sha256").update(`rsvp-rcpt\u0000${normalized}`).digest("hex").slice(0, 24);
}

export function rsvpKey(secret: string): Buffer {
  return deriveKey(secret, RSVP_KEY_PURPOSE);
}

function safeHttps(raw: unknown): string | undefined {
  if (typeof raw !== "string" || !raw.trim()) return undefined;
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" && !u.username && !u.password ? u.href.slice(0, 1000) : undefined;
  } catch {
    return undefined;
  }
}

export function createRsvpToken(
  input: Omit<RsvpTokenPayload, "v" | "rsvpId" | "exp" | "issuedAt"> & {
    rsvpId?: string;
    ttlMs?: number;
    nowMs?: number;
  },
  secret: string,
): { token: string; payload: RsvpTokenPayload } {
  const nowMs = input.nowMs ?? Date.now();
  const ttlMs = Math.max(60_000, Math.min(input.ttlMs ?? DEFAULT_TTL_MS, 180 * 24 * 60 * 60 * 1000));
  const payload: RsvpTokenPayload = {
    v: 1,
    rsvpId: input.rsvpId && /^[A-Za-z0-9_-]{8,80}$/.test(input.rsvpId) ? input.rsvpId : randomUUID(),
    uid: input.uid.slice(0, 180),
    scope: input.scope,
    recipientHash: input.recipientHash.slice(0, 32),
    title: input.title.trim().slice(0, 160) || "Invitation",
    date: input.date,
    allDay: Boolean(input.allDay),
    ...(input.start ? { start: input.start } : {}),
    ...(input.end ? { end: input.end } : {}),
    ...(input.endDate ? { endDate: input.endDate } : {}),
    timezone: normalizeTimezone(input.timezone),
    ...(input.location ? { location: input.location.trim().slice(0, 220) } : {}),
    ...(input.description ? { description: input.description.trim().slice(0, 800) } : {}),
    ...(input.hostName ? { hostName: input.hostName.trim().slice(0, 100) } : {}),
    ...(input.rsvpNote ? { rsvpNote: input.rsvpNote.trim().slice(0, 160) } : {}),
    ...(safeHttps(input.heroImageUrl) ? { heroImageUrl: safeHttps(input.heroImageUrl) } : {}),
    ...(Array.isArray(input.agenda) && input.agenda.length
      ? {
          agenda: input.agenda.slice(0, 8).map((entry) => ({
            ...(entry.time ? { time: entry.time.slice(0, 24) } : {}),
            title: entry.title.trim().slice(0, 100),
            ...(entry.detail ? { detail: entry.detail.trim().slice(0, 140) } : {}),
          })),
        }
      : {}),
    issuedAt: nowMs,
    exp: nowMs + ttlMs,
  };
  const token = seal(payload, rsvpKey(secret), RSVP_AAD);
  if (token.length > MAX_TOKEN_LENGTH) {
    // Strip optional verbose fields if oversized so URLs stay within email client limits.
    const compact: RsvpTokenPayload = {
      ...payload,
      description: payload.description?.slice(0, 200),
      agenda: payload.agenda?.slice(0, 4),
      heroImageUrl: undefined,
    };
    const compactToken = seal(compact, rsvpKey(secret), RSVP_AAD);
    if (compactToken.length <= MAX_TOKEN_LENGTH) {
      return { token: compactToken, payload: compact };
    }
    const minimal: RsvpTokenPayload = {
      ...compact,
      description: undefined,
      agenda: undefined,
    };
    const minimalToken = seal(minimal, rsvpKey(secret), RSVP_AAD);
    if (minimalToken.length > MAX_TOKEN_LENGTH) {
      throw new Error("RSVP token exceeds maximum safe URL length.");
    }
    return { token: minimalToken, payload: minimal };
  }
  return { token, payload };
}

export function verifyRsvpToken(
  token: string,
  secret: string,
  nowMs: number = Date.now(),
): RsvpTokenPayload | null {
  if (typeof token !== "string" || !token || token.length > MAX_TOKEN_LENGTH) return null;
  let key: Buffer;
  try {
    key = rsvpKey(secret);
  } catch {
    return null;
  }
  const raw = unseal<unknown>(token, key, RSVP_AAD);
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Partial<RsvpTokenPayload>;
  if (p.v !== 1) return null;
  if (typeof p.rsvpId !== "string" || !/^[A-Za-z0-9_-]{8,80}$/.test(p.rsvpId)) return null;
  if (typeof p.uid !== "string" || !p.uid) return null;
  if (p.scope !== "single" && p.scope !== "batch") return null;
  if (typeof p.recipientHash !== "string" || !/^[a-f0-9]{16,32}$/.test(p.recipientHash)) return null;
  if (typeof p.title !== "string" || !p.title.trim()) return null;
  if (!isValidDate(p.date)) return null;
  if (typeof p.allDay !== "boolean") return null;
  if (!p.allDay && (!p.start || !parseTime(p.start))) return null;
  if (typeof p.exp !== "number" || !Number.isFinite(p.exp) || p.exp <= nowMs) return null;
  if (typeof p.issuedAt !== "number" || !Number.isFinite(p.issuedAt) || p.issuedAt > nowMs + 60_000) return null;
  return {
    v: 1,
    rsvpId: p.rsvpId,
    uid: p.uid,
    scope: p.scope,
    recipientHash: p.recipientHash,
    title: p.title,
    date: p.date,
    allDay: p.allDay,
    ...(p.start && parseTime(p.start) ? { start: p.start } : {}),
    ...(p.end && parseTime(p.end) ? { end: p.end } : {}),
    ...(p.endDate && isValidDate(p.endDate) ? { endDate: p.endDate } : {}),
    timezone: normalizeTimezone(p.timezone),
    ...(typeof p.location === "string" && p.location ? { location: p.location } : {}),
    ...(typeof p.description === "string" && p.description ? { description: p.description } : {}),
    ...(typeof p.hostName === "string" && p.hostName ? { hostName: p.hostName } : {}),
    ...(typeof p.rsvpNote === "string" && p.rsvpNote ? { rsvpNote: p.rsvpNote } : {}),
    ...(safeHttps(p.heroImageUrl) ? { heroImageUrl: safeHttps(p.heroImageUrl) } : {}),
    ...(Array.isArray(p.agenda) ? { agenda: p.agenda.slice(0, 8) } : {}),
    issuedAt: p.issuedAt,
    exp: p.exp,
  };
}

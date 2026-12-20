// Server-only durable local JSON store for RSVP responses & revocations.
//
// HONEST DEPLOYMENT NOTE:
// This repository currently configures no external database, Redis, or KV store.
// Responses are persisted atomically to `.data/rsvp-store.json` (configurable via
// `RSVP_STORE_PATH`) so they survive server restarts on a single Node host.
// For multi-instance / serverless deployments, swap this adapter for Postgres,
// Redis, or Vercel KV behind the same three functions.

import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { deriveKey, seal, unseal } from "./cookie-crypto.ts";
import type { ExportItem } from "./export-email.ts";
import type { InvitationAgendaItem } from "./invitation.ts";

export type RsvpChoice = "yes" | "no";

export interface RsvpRecord {
  rsvpId: string;
  uid: string;
  response?: RsvpChoice;
  updatedAt: number;
  revoked?: boolean;
  updateCount: number;
  invitation?: { content: string; expiresAt: number };
}

export interface RsvpInvitation {
  body: string;
  items: ExportItem[];
  heroImageUrl?: string;
  agenda?: InvitationAgendaItem[];
}

interface RsvpStoreFile {
  v: 1;
  records: Record<string, RsvpRecord>;
}

const MAX_RECORDS = 5000;

function storePath(): string {
  const custom = process.env.RSVP_STORE_PATH?.trim();
  return custom ? path.resolve(custom) : path.join(process.cwd(), ".data", "rsvp-store.json");
}

async function readStore(filePath: string): Promise<RsvpStoreFile> {
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<RsvpStoreFile>;
    if (parsed && parsed.v === 1 && parsed.records && typeof parsed.records === "object") {
      return { v: 1, records: parsed.records };
    }
    throw new Error("RSVP store file has an unrecognized schema.");
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
      return { v: 1, records: {} };
    }
    throw err;
  }
}

async function writeStore(filePath: string, data: RsvpStoreFile): Promise<void> {
  // Evict old responses first. A revoked link must never become valid
  // again just because another invitation was created.
  const keys = Object.keys(data.records);
  if (keys.length > MAX_RECORDS) {
    const removable = keys.filter(key => !data.records[key].revoked);
    removable.sort((a, b) => (data.records[a].updatedAt ?? 0) - (data.records[b].updatedAt ?? 0));
    for (const staleKey of removable.slice(0, keys.length - MAX_RECORDS)) {
      delete data.records[staleKey];
    }
  }

  await mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    await writeFile(tmpPath, JSON.stringify(data, null, 2), "utf8");
    await rename(tmpPath, filePath);
  } catch (err) {
    await unlink(tmpPath).catch(() => {});
    throw err;
  }
}

/** Simple in-process write serialization so concurrent POSTs never clobber each other. */
let writeQueue: Promise<unknown> = Promise.resolve();
function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(fn, fn);
  writeQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export async function readRsvpRecord(
  rsvpId: string,
  customPath?: string,
): Promise<RsvpRecord | null> {
  const data = await readStore(customPath ?? storePath());
  return Object.hasOwn(data.records, rsvpId) ? data.records[rsvpId] : null;
}

// Keep full copy and venue metadata out of shareable URLs. Bind each encrypted
// snapshot to the invitation ID verified by the confirmation route.
export function readInvitation(record: RsvpRecord | null, secret: string): RsvpInvitation | null {
  if (!record?.invitation || record.revoked || record.invitation.expiresAt <= Date.now()) return null;
  const key = deriveKey(secret, "smart-inbox-invitation-v1");
  return unseal<RsvpInvitation>(record.invitation.content, key, record.rsvpId);
}

export async function saveInvitation(
  link: { rsvpId: string; uid: string; exp: number },
  invitation: RsvpInvitation,
  secret: string,
  target = storePath(),
): Promise<void> {
  const key = deriveKey(secret, "smart-inbox-invitation-v1");
  const content = seal(invitation, key, link.rsvpId);
  await serialize(async () => {
    const data = await readStore(target);
    const now = Date.now();
    for (const record of Object.values(data.records)) {
      if (record.invitation && record.invitation.expiresAt <= now) delete record.invitation;
    }
    data.records[link.rsvpId] = {
      rsvpId: link.rsvpId,
      uid: link.uid,
      updatedAt: now,
      updateCount: 0,
      invitation: { content, expiresAt: link.exp },
    };
    await writeStore(target, data);
  });
}

export async function recordRsvpResponse(
  input: { rsvpId: string; uid: string; response: RsvpChoice; nowMs?: number },
  customPath?: string,
): Promise<{ ok: true; record: RsvpRecord; changed: boolean } | { ok: false; code: "revoked" }> {
  const target = customPath ?? storePath();
  return serialize(async () => {
    const data = await readStore(target);
    const existing = data.records[input.rsvpId];
    if (existing?.revoked) return { ok: false, code: "revoked" };

    // Idempotent: submitting the same choice again returns the existing record without bumping count.
    if (existing && existing.response === input.response) {
      return { ok: true, record: existing, changed: false };
    }

    const nowMs = input.nowMs ?? Date.now();
    const record: RsvpRecord = {
      ...existing,
      rsvpId: input.rsvpId,
      uid: input.uid,
      response: input.response,
      updatedAt: nowMs,
      updateCount: (existing?.updateCount ?? 0) + 1,
    };
    data.records[input.rsvpId] = record;

    await writeStore(target, data);
    return { ok: true, record, changed: true };
  });
}

export async function revokeRsvp(
  rsvpId: string,
  uid: string,
  customPath?: string,
): Promise<RsvpRecord> {
  const target = customPath ?? storePath();
  return serialize(async () => {
    const data = await readStore(target);
    const existing = data.records[rsvpId];
    const record: RsvpRecord = {
      rsvpId,
      uid: existing?.uid ?? uid,
      response: existing?.response,
      revoked: true,
      updatedAt: Date.now(),
      updateCount: existing?.updateCount ?? 0,
    };
    data.records[rsvpId] = record;
    await writeStore(target, data);
    return record;
  });
}

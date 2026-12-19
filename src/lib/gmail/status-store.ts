"use client";

// Tiny client store for the Gmail send state read by rendered components
// (EmailComposerCard). `useGmail` publishes every status it loads; the host
// publishes the draft ID it assigned to each composer turn and each draft's
// send status. Memory only, no email bodies.

import { createContext, useContext, useSyncExternalStore } from "react";
import type { DraftStatus } from "./draft-session";
import type { ExportItem } from "./export-email";
import type { InviteEventDetails } from "./ics";

/** Host-assigned draft for one chat turn. `rev` changes when the host rewrites the recipients. */
export interface TurnDraft {
  draftId: string;
  to: string[];
  rev: number;
}

export interface GmailSendSnapshot {
  /** Connection state from /api/gmail/status; null until it has loaded. */
  state: string | null;
  /** Connected and `gmail.send` granted. */
  canSend: boolean;
  email: string;
  /** Draft IDs that Gmail confirmed as sent. */
  sent: ReadonlySet<string>;
  /** draftId → send status (editing / sending / sent / error). */
  statuses: Readonly<Record<string, DraftStatus>>;
  /** turnId → host-assigned draft. */
  turnDrafts: Readonly<Record<string, TurnDraft>>;
}

const SERVER_SNAPSHOT: GmailSendSnapshot = Object.freeze({
  state: null,
  canSend: false,
  email: "",
  sent: new Set<string>(),
  statuses: {},
  turnDrafts: {},
});

let snapshot: GmailSendSnapshot = SERVER_SNAPSHOT;
const listeners = new Set<() => void>();

function emit(next: GmailSendSnapshot): void {
  snapshot = next;
  for (const l of listeners) l();
}

export function setGmailSendStatus(
  status: { state?: string; canSend?: boolean; email?: string } | null,
): void {
  const state = typeof status?.state === "string" ? status.state : null;
  const canSend = state === "connected" && status?.canSend === true;
  const email = state === "connected" && typeof status?.email === "string" ? status.email : "";
  if (state === snapshot.state && canSend === snapshot.canSend && email === snapshot.email) return;
  emit({ ...snapshot, state, canSend, email });
}

export function setDraftStatusInStore(draftId: string, status: DraftStatus): void {
  if (!draftId || snapshot.statuses[draftId] === status || snapshot.statuses[draftId] === "sent") return;
  emit({
    ...snapshot,
    statuses: { ...snapshot.statuses, [draftId]: status },
    sent: status === "sent" ? new Set([...snapshot.sent, draftId]) : snapshot.sent,
  });
}

export function markDraftSentInStore(draftId: string): void {
  if (!draftId || snapshot.sent.has(draftId)) return;
  setDraftStatusInStore(draftId, "sent");
}

/** Publishes the host draft for a turn. Pass `bump` when the host changed the recipients. */
export function publishTurnDraft(turnId: string, draftId: string, to: string[], bump = false): void {
  if (!turnId || !draftId) return;
  const prev = snapshot.turnDrafts[turnId];
  if (prev && prev.draftId === draftId && !bump) return;
  const rev = prev && prev.draftId === draftId ? prev.rev + 1 : 0;
  emit({ ...snapshot, turnDrafts: { ...snapshot.turnDrafts, [turnId]: { draftId, to: [...to], rev } } });
}

export function getGmailSendSnapshot(): GmailSendSnapshot {
  return snapshot;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useGmailSendStatus(): GmailSendSnapshot {
  return useSyncExternalStore(subscribe, getGmailSendSnapshot, () => SERVER_SNAPSHOT);
}

/**
 * Which chat turn a rendered card belongs to. Provided by the host around each
 * saved turn; `hostDraftId` is set only for drafts the host built itself.
 * Cards never take a draft ID from model output.
 */
export interface DraftTurnInfo {
  chatId: string;
  turnId: string;
  hostDraftId?: string;
  request?: string;
  sourceTurnId?: string;
  emailItems?: readonly ExportItem[];
  calendarEvent?: InviteEventDetails;
}

export const DraftTurnContext = createContext<DraftTurnInfo | null>(null);

export function useDraftTurn(): DraftTurnInfo | null {
  return useContext(DraftTurnContext);
}

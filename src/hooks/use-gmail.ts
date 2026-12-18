"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { InboxItem } from "@/lib/inbox-store";
import { mergeGmailItems, summaryToInboxItem } from "@/lib/gmail/inbox-items";
import {
  planDigest,
  type DigestRequest,
  type DigestResult,
  type DigestStorage,
  type FetchJson,
} from "@/lib/gmail/digest-plan";
import type { MessageDetail, PublicStatus, ThreadDetail, ThreadSummary } from "@/lib/gmail/types";
import { setGmailSendStatus } from "@/lib/gmail/status-store";
// Type-only: keeps the server-side HTML parser out of the client bundle.
import type { MessageView } from "@/lib/gmail/message-view";
import type { EmailBlock, Run } from "@/lib/gmail/email-blocks";

export type { DigestRequest, DigestResult };
export type { EmailBlock, Run };

/** Safe, inert view of one message, built on the server. */
export type EmailViewPayload = MessageView;

/** Response of GET /api/gmail/messages/[messageId]. */
export interface MessageResponse {
  message: MessageDetail;
  view: EmailViewPayload;
}

// Digest state holds Gmail IDs only (never content).
const digestStorage: DigestStorage = {
  get(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // ignore quota / privacy-mode errors
    }
  },
};

interface ThreadsPage {
  threads: ThreadSummary[];
  nextPageToken?: string;
}

type ApiError = { error?: { code?: string; message?: string }; state?: PublicStatus["state"] };

export interface UseGmail {
  status: PublicStatus | null;
  /** Live Gmail items. In memory only; never written to browser storage. */
  items: InboxItem[];
  loading: boolean;
  /** Set when a list request fails for a reason other than "not connected". */
  error: string | null;
  hasMore: boolean;
  loadMore: () => Promise<void>;
  loadThread: (threadId: string) => Promise<ThreadDetail | null>;
  /** Loads one message with its safe view. Memory only; null on any failure. */
  loadMessage: (messageId: string, signal?: AbortSignal) => Promise<MessageResponse | null>;
  /** Re-reads status and, when connected, loads the first thread page into `items`. */
  refresh: () => Promise<void>;
  /**
   * Fetches the `n` latest inbox threads with full details, newest first.
   * Results are returned to the caller only (memory); nothing is stored.
   */
  fetchLatest: (n: number, signal?: AbortSignal) => Promise<FetchLatestResult>;
  /**
   * Loads one digest batch (message-level, batches of 5). Bodies stay in
   * memory. Digest state is persisted only when the caller runs `commit()`
   * after the user consents (see digest-plan.ts for the one exception).
   */
  checkDigest: (req: DigestRequest, signal?: AbortSignal) => Promise<DigestResult>;
}

export type FetchLatestResult =
  | { ok: true; details: ThreadDetail[]; accountEmail: string }
  | { ok: false; reason: "not_connected" | "expired" | "failed" };

const LIST_ERROR = "Couldn't load Gmail threads";

function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

function combineSignals(a: AbortSignal | undefined, b: AbortSignal | undefined): AbortSignal | undefined {
  if (!a) return b;
  if (!b) return a;
  if (typeof AbortSignal.any === "function") return AbortSignal.any([a, b]);
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (a.aborted || b.aborted) controller.abort();
  a.addEventListener("abort", abort, { once: true });
  b.addEventListener("abort", abort, { once: true });
  return controller.signal;
}

async function stateFrom401(res: Response): Promise<"expired" | "not_connected"> {
  const body = (await res.json().catch(() => ({}))) as ApiError;
  return body.state === "expired" ? "expired" : "not_connected";
}

export function useGmail(): UseGmail {
  const [status, setStatus] = useState<PublicStatus | null>(null);
  const [items, setItems] = useState<InboxItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);

  // One controller per mounted hook; every request uses its signal so all
  // in-flight fetches are aborted on unmount.
  const controllerRef = useRef<AbortController | null>(null);
  const loadingRef = useRef(false);

  const signal = () => controllerRef.current?.signal;
  const alive = () => Boolean(controllerRef.current && !controllerRef.current.signal.aborted);

  const fetchPage = useCallback(async (pageToken: string | null, replace: boolean) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    try {
      const url = pageToken
        ? `/api/gmail/threads?pageToken=${encodeURIComponent(pageToken)}`
        : "/api/gmail/threads";
      const res = await fetch(url, { cache: "no-store", signal: signal() });
      if (!alive()) return;
      if (res.status === 401) {
        const body = (await res.json().catch(() => ({}))) as ApiError;
        if (!alive()) return;
        setItems([]);
        setNextPageToken(null);
        setStatus({ state: body.state === "expired" ? "expired" : "disconnected" });
        return;
      }
      if (!res.ok) {
        setError(LIST_ERROR);
        return;
      }
      const page = (await res.json()) as ThreadsPage;
      if (!alive()) return;
      const now = new Date();
      const mapped = (Array.isArray(page.threads) ? page.threads : []).map((t) =>
        summaryToInboxItem(t, now),
      );
      setItems((prev) => (replace ? mapped : mergeGmailItems(prev, mapped)));
      setNextPageToken(typeof page.nextPageToken === "string" ? page.nextPageToken : null);
      setError(null);
    } catch (err) {
      if (!isAbort(err) && alive()) setError(LIST_ERROR);
    } finally {
      loadingRef.current = false;
      if (alive()) setLoading(false);
    }
  }, []);

  /** Reads status only. Returns the status, or null when aborted/unmounted. */
  const loadStatus = useCallback(async (): Promise<PublicStatus | null> => {
    try {
      const res = await fetch("/api/gmail/status", { cache: "no-store", signal: signal() });
      if (!alive()) return null;
      const next = (await res.json().catch(() => null)) as PublicStatus | null;
      if (!alive()) return null;
      if (!res.ok || !next || typeof next.state !== "string") {
        const fallback: PublicStatus = { state: "disconnected" };
        setStatus(fallback);
        setItems([]);
        setNextPageToken(null);
        return fallback;
      }
      setStatus(next);
      if (next.state !== "connected") {
        setItems([]);
        setNextPageToken(null);
      }
      return next;
    } catch (err) {
      if (!isAbort(err) && alive()) {
        const fallback: PublicStatus = { state: "disconnected" };
        setStatus(fallback);
        setItems([]);
        setNextPageToken(null);
        return fallback;
      }
      return null;
    }
  }, []);

  const refresh = useCallback(async () => {
    const next = await loadStatus();
    if (next?.state === "connected" && alive()) await fetchPage(null, true);
  }, [fetchPage, loadStatus]);

  const fetchLatest = useCallback(
    async (n: number, external?: AbortSignal): Promise<FetchLatestResult> => {
      const limit = Math.min(20, Math.max(1, Math.trunc(Number.isFinite(n) ? n : 5)));
      const sig = combineSignals(signal(), external);
      const markState = (state: "expired" | "not_connected") => {
        if (!alive()) return;
        setItems([]);
        setNextPageToken(null);
        setStatus({ state: state === "expired" ? "expired" : "disconnected" });
      };
      try {
        const statusRes = await fetch("/api/gmail/status", { cache: "no-store", signal: sig });
        const st = (await statusRes.json().catch(() => null)) as PublicStatus | null;
        if (!statusRes.ok || !st || typeof st.state !== "string") return { ok: false, reason: "failed" };
        if (alive()) setStatus(st);
        if (st.state === "expired") return { ok: false, reason: "expired" };
        if (st.state !== "connected") return { ok: false, reason: "not_connected" };

        const listRes = await fetch(`/api/gmail/threads?limit=${limit}`, { cache: "no-store", signal: sig });
        if (listRes.status === 401) {
          const reason = await stateFrom401(listRes);
          markState(reason);
          return { ok: false, reason };
        }
        if (!listRes.ok) return { ok: false, reason: "failed" };
        const page = (await listRes.json().catch(() => null)) as ThreadsPage | null;
        const threads = page && Array.isArray(page.threads) ? page.threads : [];
        if (threads.length === 0) {
          return { ok: true, details: [], accountEmail: st.email ?? "" };
        }

        // Holder object so TS doesn't narrow away writes made inside the callbacks.
        const authFail: { state: "expired" | "not_connected" | null } = { state: null };
        const results = await Promise.all(
          threads.map(async (t): Promise<ThreadDetail | null> => {
            try {
              const res = await fetch(`/api/gmail/threads/${encodeURIComponent(t.id)}`, {
                cache: "no-store",
                signal: sig,
              });
              if (res.status === 401) {
                authFail.state ??= await stateFrom401(res);
                return null;
              }
              if (!res.ok) return null;
              const detail = (await res.json().catch(() => null)) as ThreadDetail | null;
              return detail && Array.isArray(detail.messages) ? detail : null;
            } catch (err) {
              if (isAbort(err)) throw err;
              return null;
            }
          }),
        );
        if (authFail.state) {
          markState(authFail.state);
          return { ok: false, reason: authFail.state };
        }
        const details = results.filter((d): d is ThreadDetail => d !== null);
        if (details.length === 0) return { ok: false, reason: "failed" };
        return { ok: true, details, accountEmail: st.email ?? "" };
      } catch {
        return { ok: false, reason: "failed" };
      }
    },
    [],
  );

  const checkDigest = useCallback(
    async (req: DigestRequest, external?: AbortSignal): Promise<DigestResult> => {
      const sig = combineSignals(signal(), external);
      const fetchJson: FetchJson = async (url, s) => {
        const res = await fetch(url, { cache: "no-store", signal: s });
        const body = (await res.json().catch(() => null)) as unknown;
        return { status: res.status, body };
      };
      const result = await planDigest(req, {
        fetchJson,
        storage: digestStorage,
        now: () => Date.now(),
        signal: sig,
      });
      if (!result.ok && (result.reason === "expired" || result.reason === "not_connected") && alive()) {
        setItems([]);
        setNextPageToken(null);
        setStatus({ state: result.reason === "expired" ? "expired" : "disconnected" });
      }
      return result;
    },
    [],
  );

  const loadMore = useCallback(async () => {
    if (!nextPageToken) return;
    await fetchPage(nextPageToken, false);
  }, [fetchPage, nextPageToken]);

  const loadThread = useCallback(async (threadId: string): Promise<ThreadDetail | null> => {
    try {
      const res = await fetch(`/api/gmail/threads/${encodeURIComponent(threadId)}`, {
        cache: "no-store",
        signal: signal(),
      });
      if (!alive()) return null;
      if (res.status === 401) {
        const body = (await res.json().catch(() => ({}))) as ApiError;
        if (alive()) {
          setItems([]);
          setNextPageToken(null);
          setStatus({ state: body.state === "expired" ? "expired" : "disconnected" });
        }
        return null;
      }
      if (!res.ok) return null;
      const detail = (await res.json()) as ThreadDetail;
      return alive() && detail && Array.isArray(detail.messages) ? detail : null;
    } catch {
      return null;
    }
  }, []);

  const loadMessage = useCallback(
    async (messageId: string, external?: AbortSignal): Promise<MessageResponse | null> => {
      try {
        const res = await fetch(`/api/gmail/messages/${encodeURIComponent(messageId)}`, {
          cache: "no-store",
          signal: combineSignals(signal(), external),
        });
        if (!alive()) return null;
        if (res.status === 401) {
          const state = await stateFrom401(res);
          if (alive()) {
            setItems([]);
            setNextPageToken(null);
            setStatus({ state: state === "expired" ? "expired" : "disconnected" });
          }
          return null;
        }
        if (!res.ok) return null;
        const body = (await res.json().catch(() => null)) as Partial<MessageResponse> | null;
        if (!alive() || !body || !body.message || !body.view || !Array.isArray(body.view.blocks)) {
          return null;
        }
        return { message: body.message, view: body.view };
      } catch {
        return null;
      }
    },
    [],
  );

  // Rendered composer cards read canSend from the shared client store.
  useEffect(() => {
    if (status) setGmailSendStatus(status);
  }, [status]);

  useEffect(() => {
    const controller = new AbortController();
    controllerRef.current = controller;
    // Mount reads status only; the thread list is loaded lazily via refresh().
    // Defer so the initial setState calls happen outside the effect body.
    const id = window.setTimeout(() => void loadStatus(), 0);
    return () => {
      window.clearTimeout(id);
      controller.abort();
      controllerRef.current = null;
      loadingRef.current = false;
    };
  }, [loadStatus]);

  return {
    status,
    items,
    loading,
    error,
    hasMore: Boolean(nextPageToken),
    loadMore,
    loadThread,
    loadMessage,
    refresh,
    fetchLatest,
    checkDigest,
  };
}

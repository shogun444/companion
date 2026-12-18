/**
 * Client-side orchestration of one Gmail digest batch (Requirements 14.11–14.16).
 *
 * Pure apart from the injected `fetchJson` and `storage`, so it runs under
 * plain `node --test`. All decisions use the pure helpers in digest-state.ts.
 *
 * Persistence rules:
 * - Nothing is written before the caller runs `commit()`, which the UI does
 *   only after the user confirms sharing. Decline = no `commit()` = no change.
 * - One documented exception: a `new` check that finds no new messages (and
 *   the history ID did not expire) stores the fresh Gmail history ID right
 *   away. No message was skipped, so advancing the cursor loses nothing.
 * - `commit()` re-reads storage and applies `commitBatch` to the fresh state,
 *   so a commit from a stale check never undoes another tab's progress.
 * - `unread` mode neither excludes seen messages nor marks them seen.
 *
 * Message bodies stay in the returned `messages` array (memory only).
 */

import {
  BATCH_SIZE,
  buildQueue,
  commitBatch,
  digestStorageKey,
  filterUnseen,
  orderMessages,
  parseDigestState,
  takeBatch,
  type DigestState,
} from "./digest-state.ts";
import type { DigestKind, DigestMeta } from "./summary-context.ts";
import type { MessageDetail, MessageSummary, PublicStatus } from "./types.ts";

/**
 * `latest` reads the newest inbox messages whether or not they were seen
 * (used for "top 5 emails that need priority"); like `unread`, it never
 * changes digest state.
 */
export type DigestMode = "new" | "continue" | "older" | "unread" | "latest";

export interface DigestRequest {
  mode: DigestMode;
  pageToken?: string;
  /** Batch size for `latest`, `older`, and `unread` (default 5, capped at 10). */
  size?: number;
  /** Rank the batch by priority (Requirement 18.4). */
  priority?: boolean;
}

/** Largest batch one request may ask for. */
export const MAX_DIGEST_SIZE = 10;

/** The request's batch size: an integer in 1–10, default 5. */
export function digestSize(req: Pick<DigestRequest, "size">): number {
  const n = Math.floor(Number(req.size));
  if (!Number.isFinite(n) || n < 1) return BATCH_SIZE;
  return Math.min(MAX_DIGEST_SIZE, n);
}

export type FetchJson = (
  url: string,
  signal?: AbortSignal,
) => Promise<{ status: number; body: unknown }>;

export interface DigestStorage {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export interface DigestDeps {
  fetchJson: FetchJson;
  storage: DigestStorage;
  now: () => number;
  signal?: AbortSignal;
}

export type DigestFailure = {
  ok: false;
  reason: "not_connected" | "expired" | "failed" | "empty";
  account?: string;
  lastCheckedAt?: number;
};

export type DigestResult =
  | {
      ok: true;
      messages: MessageDetail[];
      meta: DigestMeta;
      nextPageToken?: string;
      commit: () => void;
    }
  | DigestFailure;

/** Max new/pending IDs ordered per check; the rest stay pending. */
export const QUEUE_CAP = 200;
const META_CHUNK = 20;
const FALLBACK_LIMIT = 20;
const MAX_OLDER_PAGES = 4;

class AuthError extends Error {
  readonly state: "expired" | "not_connected";
  constructor(state: "expired" | "not_connected") {
    super(state);
    this.state = state;
  }
}
class RequestFailed extends Error {}

interface SyncBody {
  account?: string;
  historyId?: string;
  newIds?: string[];
  expired?: boolean;
}
interface ListBody {
  messages?: MessageSummary[];
  nextPageToken?: string;
}

async function getJson<T>(deps: DigestDeps, url: string): Promise<T> {
  const { status, body } = await deps.fetchJson(url, deps.signal);
  if (status === 401) {
    const state = (body as { state?: string } | null)?.state;
    throw new AuthError(state === "expired" ? "expired" : "not_connected");
  }
  if (status < 200 || status >= 300 || !body || typeof body !== "object") {
    throw new RequestFailed(`HTTP ${status}`);
  }
  return body as T;
}

function readState(deps: DigestDeps, key: string): DigestState {
  try {
    return parseDigestState(deps.storage.get(key));
  } catch {
    return parseDigestState(null);
  }
}

function writeState(deps: DigestDeps, key: string, state: DigestState): void {
  try {
    deps.storage.set(key, JSON.stringify(state));
  } catch {
    // Storage full or blocked: the digest still works, it just won't remember.
  }
}

function listOf(body: ListBody): MessageSummary[] {
  return Array.isArray(body.messages) ? body.messages : [];
}

function listUrl(limit: number, filter: "inbox" | "unread", pageToken?: string): string {
  const q = new URLSearchParams({ limit: String(limit), filter });
  if (pageToken) q.set("pageToken", pageToken);
  return `/api/gmail/messages?${q.toString()}`;
}

/** Metadata for `ids` in chunks of 20, ordered newest first. Missing IDs (deleted mail) are dropped. */
async function orderedMeta(deps: DigestDeps, ids: string[]): Promise<MessageSummary[]> {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += META_CHUNK) chunks.push(ids.slice(i, i + META_CHUNK));
  const pages = await Promise.all(
    chunks.map((chunk) =>
      getJson<ListBody>(deps, `/api/gmail/messages?ids=${chunk.map(encodeURIComponent).join(",")}`),
    ),
  );
  return orderMessages(pages.flatMap(listOf));
}

/** Full details for the batch, in batch order; individual failures are dropped. */
async function fullDetails(deps: DigestDeps, batch: MessageSummary[]): Promise<MessageDetail[]> {
  const results = await Promise.all(
    batch.map(async (m): Promise<MessageDetail | null> => {
      try {
        const body = await getJson<{ message?: MessageDetail }>(
          deps,
          `/api/gmail/messages/${encodeURIComponent(m.id)}`,
        );
        const msg = body.message;
        return msg && typeof msg.id === "string" ? msg : null;
      } catch (err) {
        if (err instanceof AuthError) throw err;
        if (deps.signal?.aborted) throw err;
        return null;
      }
    }),
  );
  return results.filter((m): m is MessageDetail => m !== null);
}

interface Plan {
  kind: DigestKind;
  batch: MessageSummary[];
  /** IDs still waiting after this batch (persisted as pending on commit). */
  remainingIds: string[];
  /** History ID to store on commit; undefined keeps the stored one. */
  historyId?: string;
  fallback: boolean;
  nextPageToken?: string;
  /** False for unread mode: commit does not touch state. */
  marksSeen: boolean;
  /** Count shown as "N more waiting". */
  showRemaining: boolean;
}

export async function planDigest(req: DigestRequest, deps: DigestDeps): Promise<DigestResult> {
  try {
    const status = await getJson<PublicStatus>(deps, "/api/gmail/status");
    if (status.state === "expired") return { ok: false, reason: "expired" };
    if (status.state !== "connected") return { ok: false, reason: "not_connected" };
    const account = (status.email ?? "").trim().toLowerCase();
    if (!account) return { ok: false, reason: "failed" };

    const key = digestStorageKey(account);
    const state = readState(deps, key);
    const empty = (): DigestFailure => ({
      ok: false,
      reason: "empty",
      account,
      lastCheckedAt: state.updatedAt || undefined,
    });

    let plan: Plan;

    if (req.mode === "new") {
      const since = state.historyId;
      const sync = await getJson<SyncBody>(
        deps,
        since ? `/api/gmail/sync?since=${encodeURIComponent(since)}` : "/api/gmail/sync",
      );
      const historyId = typeof sync.historyId === "string" ? sync.historyId : undefined;

      if (!since) {
        // First check: the latest 5 inbox messages.
        const page = await getJson<ListBody>(deps, listUrl(BATCH_SIZE, "inbox"));
        const batch = filterUnseen(orderMessages(listOf(page)), state);
        if (batch.length === 0) {
          writeState(deps, key, commitBatch(state, { batchIds: [], remainingIds: state.pendingIds, historyId, now: deps.now() }));
          return empty();
        }
        plan = {
          kind: "latest",
          batch,
          remainingIds: state.pendingIds,
          historyId,
          fallback: false,
          nextPageToken: page.nextPageToken || undefined,
          marksSeen: true,
          showRemaining: false,
        };
      } else if (sync.expired) {
        // History ID expired: latest 20 minus seen, with a visible note.
        const page = await getJson<ListBody>(deps, listUrl(FALLBACK_LIMIT, "inbox"));
        const unseen = filterUnseen(orderMessages(listOf(page)), state);
        const { batch, remaining } = takeBatch(unseen, BATCH_SIZE);
        const remainingIds = buildQueue(state, remaining.map((m) => m.id)).filter(
          (id) => !batch.some((b) => b.id === id),
        );
        if (batch.length === 0 && remainingIds.length === 0) {
          writeState(deps, key, commitBatch(state, { batchIds: [], remainingIds: [], historyId, now: deps.now() }));
          return empty();
        }
        if (batch.length === 0) {
          // Nothing new in the latest 20, but older pending messages exist.
          return planContinue(state, deps, key, account, historyId, true);
        }
        plan = { kind: "new", batch, remainingIds, historyId, fallback: true, marksSeen: true, showRemaining: true };
      } else {
        const newIds = Array.isArray(sync.newIds) ? sync.newIds : [];
        const queue = buildQueue(state, newIds);
        if (queue.length === 0) {
          // Documented exception: advance the history cursor immediately.
          writeState(deps, key, commitBatch(state, { batchIds: [], remainingIds: [], historyId, now: deps.now() }));
          return empty();
        }
        return planContinue(state, deps, key, account, historyId, false, newIds);
      }
    } else if (req.mode === "continue") {
      return planContinue(state, deps, key, account, undefined, false);
    } else if (req.mode === "latest") {
      // The newest inbox messages, seen or not. Commit is a no-op.
      const page = await getJson<ListBody>(deps, listUrl(digestSize(req), "inbox"));
      const batch = orderMessages(listOf(page)).slice(0, digestSize(req));
      if (batch.length === 0) return empty();
      plan = {
        kind: "latest",
        batch,
        remainingIds: state.pendingIds,
        fallback: false,
        nextPageToken: page.nextPageToken || undefined,
        marksSeen: false,
        showRemaining: false,
      };
    } else {
      // older / unread: paged with the token stored on the turn.
      const filter = req.mode === "unread" ? "unread" : "inbox";
      const marksSeen = req.mode === "older";
      let pageToken = req.pageToken || undefined;
      let batch: MessageSummary[] = [];
      let nextPageToken: string | undefined;
      for (let i = 0; i < (marksSeen ? MAX_OLDER_PAGES : 1); i++) {
        const page = await getJson<ListBody>(deps, listUrl(digestSize(req), filter, pageToken));
        const ordered = orderMessages(listOf(page));
        batch = marksSeen ? filterUnseen(ordered, state) : ordered;
        nextPageToken = page.nextPageToken || undefined;
        if (batch.length > 0 || !nextPageToken) break;
        pageToken = nextPageToken;
      }
      if (batch.length === 0) return empty();
      plan = {
        kind: req.mode,
        batch,
        remainingIds: state.pendingIds,
        fallback: false,
        nextPageToken,
        marksSeen,
        showRemaining: false,
      };
    }

    return finish(plan, deps, key, account, req.priority === true);
  } catch (err) {
    if (err instanceof AuthError) return { ok: false, reason: err.state };
    return { ok: false, reason: "failed" };
  }
}

/** New/continue batch from (newIds ∪ pending) − seen, ordered by date. */
async function planContinue(
  state: DigestState,
  deps: DigestDeps,
  key: string,
  account: string,
  historyId: string | undefined,
  fallback: boolean,
  newIds: string[] = [],
): Promise<DigestResult> {
  const queue = buildQueue(state, newIds);
  if (queue.length === 0) {
    return { ok: false, reason: "empty", account, lastCheckedAt: state.updatedAt || undefined };
  }
  const head = queue.slice(0, QUEUE_CAP);
  const overflow = queue.slice(QUEUE_CAP);
  const ordered = await orderedMeta(deps, head);
  const { batch, remaining } = takeBatch(ordered, BATCH_SIZE);
  if (batch.length === 0) {
    // Every queued ID is gone (deleted mail): nothing to summarize.
    return { ok: false, reason: "empty", account, lastCheckedAt: state.updatedAt || undefined };
  }
  return finish(
    {
      kind: "new",
      batch,
      remainingIds: [...remaining.map((m) => m.id), ...overflow],
      historyId,
      fallback,
      marksSeen: true,
      showRemaining: true,
    },
    deps,
    key,
    account,
  );
}

async function finish(
  plan: Plan,
  deps: DigestDeps,
  key: string,
  account: string,
  priority = false,
): Promise<DigestResult> {
  const messages = await fullDetails(deps, plan.batch);
  if (messages.length === 0) return { ok: false, reason: "failed", account };

  // Batch messages whose details failed are not summarized: keep them pending.
  const loaded = new Set(messages.map((m) => m.id));
  const failedIds = plan.batch.filter((m) => !loaded.has(m.id)).map((m) => m.id);
  const remainingIds = plan.marksSeen && plan.kind === "new"
    ? [...failedIds, ...plan.remainingIds]
    : plan.remainingIds;
  const batchIds = messages.map((m) => m.id);

  const meta: DigestMeta = {
    account,
    kind: plan.kind,
    count: messages.length,
    remaining: plan.showRemaining ? remainingIds.length : 0,
    fallback: plan.fallback,
    hasOlder: Boolean(plan.nextPageToken),
    ...(priority ? { priority: true } : {}),
  };

  let committed = false;
  const commit = () => {
    if (committed || !plan.marksSeen) return;
    committed = true;
    const fresh = readState(deps, key);
    // Keep anything another tab queued meanwhile; commitBatch drops seen IDs.
    writeState(
      deps,
      key,
      commitBatch(fresh, {
        batchIds,
        remainingIds: [...remainingIds, ...fresh.pendingIds],
        historyId: plan.historyId,
        now: deps.now(),
      }),
    );
  };

  const result: DigestResult = { ok: true, messages, meta, commit };
  if (plan.nextPageToken) result.nextPageToken = plan.nextPageToken;
  return result;
}

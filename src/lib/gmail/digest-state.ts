/**
 * Gmail digest state: pure, client-safe helpers (Requirements 14.12–14.14).
 *
 * Persisted per account and per browser under `digestStorageKey(account)`.
 * Only Gmail IDs are stored, never message content.
 *
 * Algorithm (design.md "P0 Design" → "Digest state"):
 *
 * - First check (`new` with `historyId === null`): take the latest 5 inbox
 *   messages, then set `historyId` from the Gmail profile. The next page
 *   token is kept on the chat turn, not here.
 * - New (`new` with a `historyId`): call the History API from `historyId`,
 *   then `buildQueue(state, newIds)` = (newIds ∪ pendingIds) − seenIds.
 *   Fetch metadata for the queue, `orderMessages` (internalDate desc, id
 *   desc), and `takeBatch(…, 5)`.
 * - Fallback (history ID expired, Gmail 404): take the latest 20 messages,
 *   `filterUnseen`, order, batch, and flag `fallback: true` so the UI shows
 *   a note.
 * - Continue: the next batch comes from `pendingIds` (`buildQueue(state, [])`).
 * - Older / unread: paged with the page token stored on the turn; the
 *   digest state only records the summarized IDs as seen.
 *
 * Nothing is persisted until the user confirms sharing. On confirm the caller
 * runs `commitBatch` with the batch IDs, the IDs still waiting, and the new
 * history ID. On decline the caller does nothing, so state is unchanged.
 * `commitBatch` never puts a seen ID back into `pendingIds`, so a message is
 * summarized at most once and unsummarized new messages stay pending.
 */

export interface DigestState {
  v: 1;
  historyId: string | null;
  seenIds: string[];
  pendingIds: string[];
  updatedAt: number;
}

export const SEEN_CAP = 1000;
export const BATCH_SIZE = 5;

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const HISTORY_ID_PATTERN = /^[0-9]{1,20}$/;

export function emptyDigestState(): DigestState {
  return { v: 1, historyId: null, seenIds: [], pendingIds: [], updatedAt: 0 };
}

export function digestStorageKey(account: string): string {
  return `smart-inbox:gmail-digest:v1:${account.trim().toLowerCase()}`;
}

function isValidId(value: unknown): value is string {
  return typeof value === "string" && ID_PATTERN.test(value);
}

function isValidHistoryId(value: unknown): value is string {
  return typeof value === "string" && HISTORY_ID_PATTERN.test(value);
}

/** Valid IDs only, first occurrence wins. */
function cleanIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of raw) {
    if (isValidId(value) && !seen.has(value)) {
      seen.add(value);
      out.push(value);
    }
  }
  return out;
}

/** Keeps the newest `SEEN_CAP` entries (drops the oldest first). */
function capSeen(ids: string[]): string[] {
  return ids.length > SEEN_CAP ? ids.slice(ids.length - SEEN_CAP) : ids;
}

/**
 * Accepts a stored value (JSON string or parsed object). Any bad JSON or
 * shape yields an empty state; invalid IDs are dropped and lists deduped.
 */
export function parseDigestState(raw: unknown): DigestState {
  let value: unknown = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return emptyDigestState();
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return emptyDigestState();
  }
  const obj = value as Record<string, unknown>;
  if (obj.v !== 1) return emptyDigestState();

  const seenIds = capSeen(cleanIds(obj.seenIds));
  const seenSet = new Set(seenIds);
  const pendingIds = cleanIds(obj.pendingIds).filter((id) => !seenSet.has(id));
  const updatedAt =
    typeof obj.updatedAt === "number" && Number.isFinite(obj.updatedAt) ? obj.updatedAt : 0;

  return {
    v: 1,
    historyId: isValidHistoryId(obj.historyId) ? obj.historyId : null,
    seenIds,
    pendingIds,
    updatedAt,
  };
}

/** internalDate descending, ties broken by id descending; dedupe by id (first wins). */
export function orderMessages<T extends { id: string; internalDate: number }>(msgs: T[]): T[] {
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const msg of msgs) {
    if (!seen.has(msg.id)) {
      seen.add(msg.id);
      unique.push(msg);
    }
  }
  return unique.sort((a, b) => {
    if (a.internalDate !== b.internalDate) return b.internalDate - a.internalDate;
    if (a.id === b.id) return 0;
    return a.id < b.id ? 1 : -1;
  });
}

/** (newIds ∪ pendingIds) − seenIds, deduped; newIds first, then pending. */
export function buildQueue(state: DigestState, newIds: string[]): string[] {
  const seenSet = new Set(state.seenIds);
  return cleanIds([...newIds, ...state.pendingIds]).filter((id) => !seenSet.has(id));
}

export function takeBatch<T>(ordered: T[], size: number = BATCH_SIZE): { batch: T[]; remaining: T[] } {
  const n = Math.max(0, Math.floor(size));
  return { batch: ordered.slice(0, n), remaining: ordered.slice(n) };
}

export interface CommitInput {
  batchIds: string[];
  /** Every ID still waiting after this batch (new and previously pending). */
  remainingIds: string[];
  historyId?: string | null;
  now: number;
}

/** Records a confirmed batch. Pure: returns a new object. */
export function commitBatch(state: DigestState, input: CommitInput): DigestState {
  const seenIds = capSeen(cleanIds([...state.seenIds, ...input.batchIds]));
  // Exclude everything ever marked seen in this commit, including IDs the cap
  // just trimmed, so a summarized message never returns to pending.
  const excluded = new Set([...state.seenIds, ...input.batchIds]);
  const pendingIds = cleanIds(input.remainingIds).filter((id) => !excluded.has(id));
  const historyId = isValidHistoryId(input.historyId) ? input.historyId : state.historyId;
  return { v: 1, historyId, seenIds, pendingIds, updatedAt: input.now };
}

export function filterUnseen<T extends { id: string }>(msgs: T[], state: DigestState): T[] {
  const seenSet = new Set(state.seenIds);
  return msgs.filter((msg) => !seenSet.has(msg.id));
}

/**
 * Reversible sidebar cleanup (Requirement 18.5).
 *
 * Nothing here deletes a chat. Cleanup only sets `status: "archived"`, which the
 * sidebar hides by default and search can still find. Pure logic with no
 * runtime imports so it runs under `node --test`.
 */
import type { InboxItem } from "./inbox-store";

/** Reserved My Assistant conversation. Cleanup never touches it. */
export const CLEANUP_PROTECTED_ID = "assistant-home";

/** localStorage flag that makes the one-time migration idempotent. */
export const SIDEBAR_CLEANUP_FLAG_KEY = "smart-inbox:sidebar-cleanup:v1";

/**
 * Visibility of every seeded sample. Hidden samples stay in the code and in
 * storage; the migration only archives them, so "Unarchive" brings them back.
 */
export const SAMPLE_VISIBILITY: Record<string, { hidden: boolean }> = {
  "gmail-partnership": { hidden: false },
  "practice-example": { hidden: false },
  "winter-example": { hidden: false },
  "person-example": { hidden: false },
  "markets-example": { hidden: false },
  "outing-example": { hidden: false },
  "reviews-siliguri": { hidden: true },
  // Second places sample; overlaps with the Siliguri reviews sample.
  "mumbai-landmarks": { hidden: true },
  // Stale one-off demos.
  "imessage-tickets": { hidden: true },
  "whatsapp-deploy": { hidden: true },
  "slack-budget": { hidden: true },
};

/** Intentional samples shown in the sidebar by default (at most six). */
export const CURATED_SAMPLE_IDS: readonly string[] = Object.keys(SAMPLE_VISIBILITY).filter(
  (id) => !SAMPLE_VISIBILITY[id].hidden,
);

/** Test-clutter chat titles the user asked to hide. */
export const SIDEBAR_CLEANUP_TITLES: readonly string[] = [
  "show me my latest PRs and how many contributions have I made so",
  "find the latest mails and list them in priority order",
  "find the latest emails on my gmail and organize them in prority",
  "Check Gmail — summarize my 5 latest emails",
  "hey",
  "find telegram's ceo pavel durov",
  "what are the things to do in siliguri for a 5 day trip",
  "create a button",
  "what is genUI?",
  "what is this?",
  "history",
];

export interface CleanupOptions {
  titles: readonly string[];
  curatedIds: readonly string[];
  /** Ids of seeded samples; non-curated ones are archived. Defaults to SAMPLE_VISIBILITY keys. */
  sampleIds?: readonly string[];
}

function norm(text: string | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

function firstUserText(item: InboxItem): string {
  return norm(item.messages.find((m) => m.role === "user")?.content);
}

/**
 * Returns ids to archive. Items are assumed newest-first (new chats are
 * prepended), so the first of a duplicate group is the one kept visible.
 * Skips My Assistant, live Gmail items, and already-archived items.
 */
export function planSidebarCleanup(items: readonly InboxItem[], options: CleanupOptions): string[] {
  const titles = new Set(options.titles.map(norm).filter(Boolean));
  const curated = new Set(options.curatedIds);
  const samples = new Set(options.sampleIds ?? Object.keys(SAMPLE_VISIBILITY));
  const archive = new Set<string>();
  const seen = new Set<string>();

  for (const item of items) {
    if (item.id === CLEANUP_PROTECTED_ID || item.source === "gmail") continue;
    if (item.status === "archived") continue;

    if (samples.has(item.id)) {
      if (!curated.has(item.id)) archive.add(item.id);
      continue;
    }

    const subject = norm(item.subject);
    const first = firstUserText(item);
    if ((subject && titles.has(subject)) || (first && titles.has(first))) {
      archive.add(item.id);
      continue;
    }

    const key = `${subject}\u0000${first}`;
    if (seen.has(key)) archive.add(item.id);
    else seen.add(key);
  }

  return [...archive];
}

/** Sets `archived` on the given ids. Never removes an item. */
export function applyArchive(items: InboxItem[], ids: readonly string[]): InboxItem[] {
  if (ids.length === 0) return items;
  const set = new Set(ids);
  return items.map((item) =>
    set.has(item.id) && item.id !== CLEANUP_PROTECTED_ID ? { ...item, status: "archived" as const } : item,
  );
}

export interface FlagStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * Runs the cleanup once per browser. Returns `changed: false` (and the same
 * array) when the flag is already set or nothing needed archiving.
 */
export function runSidebarCleanupOnce(
  items: InboxItem[],
  storage: FlagStorage,
  options: CleanupOptions,
): { items: InboxItem[]; changed: boolean } {
  if (storage.getItem(SIDEBAR_CLEANUP_FLAG_KEY)) return { items, changed: false };
  const ids = planSidebarCleanup(items, options);
  storage.setItem(SIDEBAR_CLEANUP_FLAG_KEY, "1");
  if (ids.length === 0) return { items, changed: false };
  return { items: applyArchive(items, ids), changed: true };
}

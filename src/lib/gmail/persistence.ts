/**
 * Pure helpers that keep live Gmail data out of browser storage.
 * Client-safe, no secrets, relative imports only so node:test can load it.
 */

export type ItemSource = "gmail" | "demo";

/** Structural shape: anything with an optional `source` field. */
export interface SourcedItem {
  source?: ItemSource;
}

/** Items without a `source` are seeded or user-created demo threads. */
export function itemSource(item: SourcedItem): ItemSource {
  return item.source ?? "demo";
}

/** Items that may be written to browser storage, in their original order. */
export function persistableItems<T extends SourcedItem>(items: readonly T[]): T[] {
  return items.filter((item) => itemSource(item) !== "gmail");
}

// Picks the chat document a question is about and builds its outbound model context.
// The result goes into the outbound prompt only; it is never saved in turns or storage.

import { csvContext, pdfContext } from "./doc-context.ts";
import { listDocs, type StoredDoc } from "./doc-store.ts";

/** A document parsed in the composer before the target chat id is known. */
export type PendingDoc = Omit<StoredDoc, "chatId" | "addedAt">;

function mentioned(doc: StoredDoc, question: string): boolean {
  const q = question.toLowerCase();
  const name = doc.name.toLowerCase().trim();
  const stem = name.replace(/\.[a-z0-9]+$/, "");
  return (name !== "" && q.includes(name)) || (stem.length >= 3 && q.includes(stem));
}

/** The most recent doc whose name is mentioned, else the most recently added doc. */
export function pickDoc(docs: StoredDoc[], question: string): StoredDoc | undefined {
  for (let i = docs.length - 1; i >= 0; i--) if (mentioned(docs[i], question)) return docs[i];
  return docs[docs.length - 1];
}

export function documentContextFor(chatId: string, question: string): string | null {
  const doc = pickDoc(listDocs(chatId), question);
  if (!doc) return null;
  try {
    return doc.kind === "csv" ? csvContext(doc) : pdfContext(doc, question);
  } catch {
    return null;
  }
}

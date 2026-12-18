// Document store for uploaded CSV/PDF files. Browser module, no React.
//
// Lifetime: one browser session (tab). Documents are cached in memory and
// mirrored to IndexedDB (`smart-inbox-docs`) under a random session key kept
// in sessionStorage, so a reload or remount keeps them and closing the tab
// ends them. Records expire after 24 hours and the session holds at most
// 25 MB (oldest evicted first). Nothing is written to localStorage. Without
// IndexedDB the store works in memory only.
//
// Lookups are by fileId alone (any chat in this session). A near-miss id is
// accepted only inside the chat that owns the document, and only when that
// chat holds exactly one document.

import type { ColumnInfo, Row } from "./analysis.ts";

export interface PdfPage {
  /** 1-based page number. */
  page: number;
  text: string;
}

export interface StoredCsv {
  columns: string[];
  rows: Row[];
  info: ColumnInfo[];
  rowCount: number;
  truncated: boolean;
}

export interface StoredPdf {
  pages: PdfPage[];
  pageCount: number;
  scannedLikely: boolean;
  truncated: boolean;
}

export interface StoredDoc {
  id: string;
  chatId: string;
  name: string;
  kind: "csv" | "pdf";
  addedAt: number;
  csv?: StoredCsv;
  pdf?: StoredPdf;
}

export type NewDoc = Omit<StoredDoc, "id" | "addedAt"> & { id?: string; addedAt?: number };

/** What IndexedDB holds: the document plus its session scope and estimated size. */
export interface PersistedDoc extends StoredDoc {
  scope: string;
  bytes: number;
}

/** Storage behind the memory cache. Injected in tests; IndexedDB in the browser. */
export interface DocPersistence {
  getAll(): Promise<PersistedDoc[]>;
  put(doc: PersistedDoc): Promise<void>;
  delete(ids: string[]): Promise<void>;
}

export type DocResolution =
  | { status: "ready"; doc: StoredDoc }
  | { status: "loading"; doc?: undefined }
  | { status: "missing"; doc?: undefined; name?: string };

export const MAX_DOCS_PER_CHAT = 10;
export const FILE_ID_PATTERN = /^f_[0-9a-z]{10}$/;
export const DOC_DB_NAME = "smart-inbox-docs";
export const DOC_STORE_NAME = "docs";
export const DOC_SESSION_KEY = "smart-inbox-doc-session";
export const DOC_TTL_MS = 24 * 60 * 60 * 1000;
export const DOC_TOTAL_CAP_BYTES = 25 * 1024 * 1024;

interface Config {
  persistence: DocPersistence | null;
  sessionId: string;
  now: () => number;
}

type Entry = StoredDoc & { bytes: number };

let config: Config | null = null;
const docs = new Map<string, Entry>();
/** Names of documents removed or evicted in this page, for the recovery notice. */
const knownNames = new Map<string, string>();
/** Ids removed before hydration finished, so hydration doesn't bring them back. */
const removed = new Set<string>();
let hydration: Promise<void> | null = null;
let hydrated = false;
const listeners = new Set<() => void>();
let version = 0;

function emit(): void {
  version++;
  for (const l of [...listeners]) l();
}

function randomId(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === "function") return c.randomUUID();
  const bytes = new Uint8Array(16);
  c.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function browserSessionId(): string {
  try {
    const ss = globalThis.sessionStorage;
    if (!ss) return randomId();
    let id = ss.getItem(DOC_SESSION_KEY);
    if (!id) {
      id = randomId();
      ss.setItem(DOC_SESSION_KEY, id);
    }
    return id;
  } catch {
    return randomId();
  }
}

function defaultConfig(): Config {
  let persistence: DocPersistence | null = null;
  try {
    const factory = typeof window !== "undefined" ? globalThis.indexedDB : undefined;
    if (factory) persistence = createIndexedDbPersistence(factory);
  } catch {
    persistence = null;
  }
  return { persistence, sessionId: browserSessionId(), now: () => Date.now() };
}

function cfg(): Config {
  config ??= defaultConfig();
  return config;
}

/** Replaces storage, session key, and clock, and clears the memory cache. For tests. */
export function configureDocStore(options: Partial<Config> = {}): void {
  config = {
    persistence: options.persistence ?? null,
    sessionId: options.sessionId ?? randomId(),
    now: options.now ?? (() => Date.now()),
  };
  docs.clear();
  knownNames.clear();
  removed.clear();
  hydration = null;
  hydrated = false;
  emit();
}

/** Drops the memory cache only, like a page reload. Storage is untouched. For tests. */
export function resetDocMemory(): void {
  docs.clear();
  knownNames.clear();
  removed.clear();
  hydration = null;
  hydrated = false;
  emit();
}

function disablePersistence(): void {
  if (config) config.persistence = null;
}

function persist(entry: Entry): void {
  const c = cfg();
  if (!c.persistence) return;
  const record: PersistedDoc = { ...entry, scope: c.sessionId };
  c.persistence.put(record).catch(disablePersistence);
}

function unpersist(ids: string[]): void {
  const p = cfg().persistence;
  if (!p || ids.length === 0) return;
  p.delete(ids).catch(disablePersistence);
}

/** Rough in-memory size (UTF-16) of a document's parsed content. */
export function estimateDocBytes(doc: Pick<StoredDoc, "name" | "csv" | "pdf">): number {
  try {
    return (JSON.stringify(doc.csv ?? doc.pdf ?? null).length + doc.name.length) * 2;
  } catch {
    return 0;
  }
}

function isExpired(doc: StoredDoc, now: number): boolean {
  return now - doc.addedAt > DOC_TTL_MS;
}

function forget(ids: string[]): void {
  for (const id of ids) {
    const d = docs.get(id);
    if (d) knownNames.set(id, d.name);
    docs.delete(id);
  }
}

/** Evicts the oldest documents until each chat and the session fit their caps. Never evicts `keep`. */
function enforceCaps(keep?: string): string[] {
  const evicted: string[] = [];
  const byAge = () => [...docs.values()].sort((a, b) => a.addedAt - b.addedAt);
  const perChat = new Map<string, Entry[]>();
  for (const d of byAge()) {
    const list = perChat.get(d.chatId) ?? [];
    list.push(d);
    perChat.set(d.chatId, list);
  }
  for (const list of perChat.values()) {
    const extra = list.filter((d) => d.id !== keep);
    while (list.length > MAX_DOCS_PER_CHAT && extra.length) {
      const victim = extra.shift()!;
      list.splice(list.indexOf(victim), 1);
      evicted.push(victim.id);
    }
  }
  forget(evicted);
  let total = 0;
  for (const d of docs.values()) total += d.bytes;
  for (const d of byAge()) {
    if (total <= DOC_TOTAL_CAP_BYTES) break;
    if (d.id === keep) continue;
    total -= d.bytes;
    evicted.push(d.id);
    forget([d.id]);
  }
  return evicted;
}

export function newFileId(): string {
  const bytes = new Uint8Array(10);
  globalThis.crypto.getRandomValues(bytes);
  let id = "f_";
  for (const b of bytes) id += (b % 36).toString(36);
  return id;
}

/** Loads this session's documents from storage once and drops expired records. */
export function hydrateDocs(): Promise<void> {
  if (hydration) return hydration;
  const c = cfg();
  if (!c.persistence) {
    hydrated = true;
    hydration = Promise.resolve();
    return hydration;
  }
  const persistence = c.persistence;
  hydration = persistence
    .getAll()
    .then((records) => {
      const now = c.now();
      const stale: string[] = [];
      for (const r of records) {
        if (!r || typeof r.id !== "string") continue;
        if (isExpired(r, now)) {
          stale.push(r.id);
          continue;
        }
        if (r.scope !== c.sessionId || docs.has(r.id) || removed.has(r.id)) continue;
        const { scope: _scope, ...doc } = r;
        void _scope;
        docs.set(r.id, { ...doc, bytes: typeof r.bytes === "number" ? r.bytes : estimateDocBytes(r) });
      }
      stale.push(...enforceCaps());
      unpersist(stale);
    })
    .catch(() => {
      disablePersistence();
    })
    .finally(() => {
      hydrated = true;
      emit();
    });
  return hydration;
}

/** Resolves once stored documents are loaded, or after `timeoutMs`, whichever comes first. */
export function docsReady(timeoutMs = 1500): Promise<void> {
  const ready = hydrateDocs();
  if (hydrated) return ready;
  return Promise.race([ready, new Promise<void>((resolve) => setTimeout(resolve, timeoutMs))]);
}

export function isHydrated(): boolean {
  return hydrated;
}

/** Adds a document to its chat, keeping its upload-time id when valid and unused. */
export function addDoc(input: NewDoc): StoredDoc {
  const c = cfg();
  let id = input.id && FILE_ID_PATTERN.test(input.id) ? input.id : newFileId();
  while (docs.has(id) && id !== input.id) id = newFileId();
  const { csv, pdf } = input;
  const entry: Entry = {
    id,
    chatId: input.chatId,
    name: input.name,
    kind: input.kind,
    addedAt: input.addedAt ?? c.now(),
    ...(csv ? { csv } : {}),
    ...(pdf ? { pdf } : {}),
    bytes: estimateDocBytes(input),
  };
  removed.delete(id);
  docs.delete(id);
  docs.set(id, entry);
  const evicted = enforceCaps(id);
  persist(entry);
  unpersist(evicted);
  emit();
  void hydrateDocs();
  return publicDoc(entry);
}

// One stable object per entry, so React memo dependencies on `doc` hold between renders.
const publicDocs = new WeakMap<Entry, StoredDoc>();

function publicDoc(entry: Entry): StoredDoc {
  let doc = publicDocs.get(entry);
  if (!doc) {
    const { bytes: _bytes, ...rest } = entry;
    void _bytes;
    doc = rest;
    publicDocs.set(entry, doc);
  }
  return doc;
}

function live(id: string): Entry | undefined {
  const d = docs.get(id);
  if (!d) return undefined;
  if (isExpired(d, cfg().now())) {
    // Read paths can run during render, so the eviction itself is deferred.
    queueMicrotask(() => {
      if (docs.get(id) === d) removeDoc(id);
    });
    return undefined;
  }
  return d;
}

/** Finds a document by exact id across this session's chats. */
export function getDoc(fileId: string): StoredDoc | undefined {
  const d = live(fileId);
  return d ? publicDoc(d) : undefined;
}

/** Documents in a chat, oldest first. */
export function listDocs(chatId: string): StoredDoc[] {
  return [...docs.values()]
    .filter((d) => d.chatId === chatId && live(d.id))
    .sort((a, b) => a.addedAt - b.addedAt)
    .map(publicDoc);
}

/** Total estimated bytes held in this session. */
export function totalDocBytes(): number {
  let total = 0;
  for (const d of docs.values()) total += d.bytes;
  return total;
}

export function removeDoc(fileId: string): boolean {
  const d = docs.get(fileId);
  removed.add(fileId);
  if (!d) {
    unpersist([fileId]);
    return false;
  }
  forget([fileId]);
  unpersist([fileId]);
  emit();
  return true;
}

export function removeChat(chatId: string): void {
  const ids = [...docs.values()].filter((d) => d.chatId === chatId).map((d) => d.id);
  if (ids.length === 0) return;
  for (const id of ids) removed.add(id);
  forget(ids);
  unpersist(ids);
  emit();
}

/** The file name of a document removed or evicted earlier in this page, if known. */
export function knownDocName(fileId: string): string | undefined {
  return knownNames.get(fileId);
}

// ---------- id resolution ----------

/** Strips quotes, a "fileId:" label, and whitespace; ids are lowercase. */
export function normalizeFileId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let s = raw.trim().replace(/^["'`<\[(]+|["'`>\])]+$/g, "").trim();
  s = s.replace(/^(?:file[_\s-]?id|id)\s*[:=]\s*/i, "").trim();
  s = s.replace(/^["'`]+|["'`]+$/g, "").trim();
  return s ? s.toLowerCase() : null;
}

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** True when `given` is a near-exact form of the document's id or its file name. */
export function nearMatch(given: string, doc: Pick<StoredDoc, "id" | "name">): boolean {
  const id = doc.id.toLowerCase();
  if (given === id) return true;
  if (given.length >= 6 && (id.startsWith(given) || given.startsWith(id))) return true;
  if (given.length >= 8 && editDistanceAtMostOne(given, id)) return true;
  const name = doc.name.trim().toLowerCase();
  const stem = name.replace(/\.[a-z0-9]+$/, "");
  return given === name || (stem.length >= 3 && given === stem);
}

/**
 * Resolves a model-supplied fileId: exact id first (any chat in this session);
 * otherwise, inside `chatId` only and only when that chat has exactly one
 * document, a near-exact id or the file name.
 */
export function resolveDoc(fileId: unknown, chatId?: string): DocResolution {
  const given = normalizeFileId(fileId);
  if (given) {
    const exact = live(given);
    if (exact) return { status: "ready", doc: publicDoc(exact) };
    if (chatId) {
      const own = listDocs(chatId);
      if (own.length === 1 && nearMatch(given, own[0])) return { status: "ready", doc: own[0] };
    }
  }
  if (!hydrated) return { status: "loading" };
  const name = given ? knownNames.get(given) : undefined;
  return name ? { status: "missing", name } : { status: "missing" };
}

// ---------- subscriptions ----------

/** For useSyncExternalStore: subscribe(listener) returns an unsubscribe function. */
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Snapshot value for useSyncExternalStore; changes on every mutation. */
export function getVersion(): number {
  return version;
}

// ---------- IndexedDB ----------

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

/** DocPersistence over an IDBFactory (window.indexedDB, or fake-indexeddb in tests). */
export function createIndexedDbPersistence(factory: IDBFactory, dbName = DOC_DB_NAME): DocPersistence {
  let db: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> => {
    db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = factory.open(dbName, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(DOC_STORE_NAME)) {
          req.result.createObjectStore(DOC_STORE_NAME, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error("IndexedDB open blocked"));
    }).catch((error) => {
      db = null;
      throw error;
    });
    return db;
  };
  return {
    async getAll() {
      const d = await open();
      const tx = d.transaction(DOC_STORE_NAME, "readonly");
      return (await requestToPromise(tx.objectStore(DOC_STORE_NAME).getAll())) as PersistedDoc[];
    },
    async put(doc) {
      const d = await open();
      const tx = d.transaction(DOC_STORE_NAME, "readwrite");
      tx.objectStore(DOC_STORE_NAME).put(doc);
      await txDone(tx);
    },
    async delete(ids) {
      const d = await open();
      const tx = d.transaction(DOC_STORE_NAME, "readwrite");
      const store = tx.objectStore(DOC_STORE_NAME);
      for (const id of ids) store.delete(id);
      await txDone(tx);
    },
  };
}

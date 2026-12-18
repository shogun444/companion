import { test } from "node:test";
import assert from "node:assert/strict";
import { IDBFactory } from "fake-indexeddb";
import { inferColumns } from "../../src/lib/documents/analysis.ts";
import { parseCsvText } from "../../src/lib/documents/csv.ts";
import { computeChart, computeKpis } from "../../src/lib/documents/chart-spec.ts";
import { documentContextFor } from "../../src/lib/documents/chat-context.ts";
import { csvContext } from "../../src/lib/documents/doc-context.ts";
import { createClaimRegistry, missingDocNotice } from "../../src/lib/documents/claim-registry.ts";
import {
  addDoc,
  configureDocStore,
  createIndexedDbPersistence,
  DOC_TOTAL_CAP_BYTES,
  DOC_TTL_MS,
  getDoc,
  hydrateDocs,
  isHydrated,
  newFileId,
  removeDoc,
  resetDocMemory,
  resolveDoc,
  totalDocBytes,
  type DocPersistence,
  type NewDoc,
} from "../../src/lib/documents/doc-store.ts";

// ---------- fixtures ----------

const STATES = ["merged", "merged", "merged", "closed", "open"];
const REPOS = ["openui", "smart-inbox", "lang-core", "docs"];

/** ~460-row contributions export like the one in the bug report. */
function contributionsCsv(rows = 460, states = STATES): string {
  const lines = ["number,repo,state,additions,created_at"];
  for (let i = 0; i < rows; i++) {
    const month = String((i % 12) + 1).padStart(2, "0");
    const day = String((i % 27) + 1).padStart(2, "0");
    lines.push(`${1000 + i},${REPOS[i % REPOS.length]},${states[i % states.length]},${(i * 7) % 500},2025-${month}-${day}`);
  }
  return `${lines.join("\n")}\n`;
}

function csvDoc(chatId: string, name: string, text: string, id = newFileId()): NewDoc {
  const parsed = parseCsvText(text);
  return {
    id,
    chatId,
    name,
    kind: "csv",
    csv: {
      columns: parsed.columns,
      rows: parsed.rows,
      info: inferColumns(parsed.rows, parsed.columns),
      rowCount: parsed.rowCount,
      truncated: parsed.truncated,
    },
  };
}

function idbStore(factory = new IDBFactory(), sessionId = "session-1", now = () => 1_000_000) {
  const persistence = createIndexedDbPersistence(factory as unknown as globalThis.IDBFactory);
  configureDocStore({ persistence, sessionId, now });
  return { factory, persistence };
}

/** Lets fire-and-forget IndexedDB writes finish. */
async function flush(persistence: DocPersistence): Promise<void> {
  await persistence.getAll();
  await new Promise((r) => setTimeout(r, 10));
}

function fileIdFromContext(ctx: string): string {
  const m = /fileId: (\S+)/.exec(ctx);
  assert.ok(m, "context names the fileId");
  return m[1];
}

// ---------- the original bug ----------

test("bug repro: charts resolve after a remount/reload instead of showing 'no longer loaded'", async () => {
  const { persistence } = idbStore();
  const doc = addDoc(csvDoc("chat-a", "contributions.csv", contributionsCsv()));
  const ctx = documentContextFor("chat-a", "chart my contributions");
  assert.ok(ctx);
  const id = fileIdFromContext(ctx);
  assert.equal(id, doc.id, "the model receives the exact stored id");
  await flush(persistence);

  // Page reload / module re-evaluation: the old store lost everything and every
  // chart went straight to the terminal "missing" state.
  resetDocMemory();
  assert.equal(resolveDoc(id, "chat-a").status, "loading", "hydrating, not missing");
  await hydrateDocs();
  const after = resolveDoc(id, "chat-a");
  assert.equal(after.status, "ready");
  assert.equal(after.doc?.csv?.rows.length, 460);
});

test("bug repro: minor model variations of the id resolve inside the owning chat only", () => {
  configureDocStore({ now: () => 1_000_000 });
  const doc = addDoc(csvDoc("chat-a", "points.csv", contributionsCsv(20), "f_k3j9x0abcd"));
  for (const variant of [`"${doc.id}"`, `fileId: ${doc.id}`, doc.id.toUpperCase(), "f_k3j9x0", "f_k3j9x0abce", "points.csv", ` ${doc.id} `]) {
    assert.equal(resolveDoc(variant, "chat-a").status, "ready", variant);
  }
  // Exact ids resolve by fileId alone; near misses never fall back across chats.
  assert.equal(resolveDoc(doc.id, "chat-other").status, "ready");
  assert.equal(resolveDoc("f_k3j9x0", "chat-other").status, "missing");
  assert.equal(resolveDoc("points.csv", undefined).status, "missing");
  // With two files in the chat, a near miss is ambiguous and is not guessed.
  addDoc(csvDoc("chat-a", "other.csv", contributionsCsv(5)));
  assert.equal(resolveDoc("f_k3j9x0", "chat-a").status, "missing");
  assert.equal(resolveDoc(doc.id, "chat-a").status, "ready");
});

test("a 460-row CSV with three charts: every chart resolves and counts every row", async () => {
  const { persistence } = idbStore();
  const doc = addDoc(csvDoc("chat-a", "contributions.csv", contributionsCsv()));
  const specs = [
    { chart: "bar" as const, x: "repo" },
    { chart: "line" as const, x: "created_at" },
    { chart: "pie" as const, x: "state" },
  ];
  for (const spec of specs) {
    const r = resolveDoc(doc.id, "chat-a");
    assert.equal(r.status, "ready");
    const c = computeChart(r.doc!, spec);
    assert.equal(c.kind, "points");
    if (c.kind !== "points") continue;
    assert.equal(c.points.reduce((a, p) => a + p.value, 0), 460, spec.x);
  }
  await flush(persistence);
});

test("a follow-up in the same chat uses the same document id", () => {
  configureDocStore({ now: () => 1_000_000 });
  const doc = addDoc(csvDoc("chat-a", "contributions.csv", contributionsCsv(30)));
  const first = fileIdFromContext(documentContextFor("chat-a", "chart by repo")!);
  const followUp = fileIdFromContext(documentContextFor("chat-a", "now show additions by month")!);
  assert.equal(first, doc.id);
  assert.equal(followUp, doc.id);
});

test("switching chats and back still resolves; a new chat gets no context from another chat", () => {
  configureDocStore({ now: () => 1_000_000 });
  const a = addDoc(csvDoc("chat-a", "contributions.csv", contributionsCsv(30)));
  const b = addDoc(csvDoc("chat-b", "points.csv", contributionsCsv(10)));
  assert.equal(fileIdFromContext(documentContextFor("chat-b", "chart it")!), b.id);
  assert.equal(fileIdFromContext(documentContextFor("chat-a", "chart it")!), a.id);
  assert.equal(resolveDoc(a.id, "chat-a").status, "ready");

  assert.equal(documentContextFor("chat-new", "chart my contributions"), null);
  // Charts already rendered in chat A keep working.
  assert.equal(resolveDoc(a.id, "chat-a").doc?.id, a.id);
});

test("documents are scoped to the browser session key", async () => {
  const factory = new IDBFactory();
  const { persistence } = idbStore(factory, "session-1");
  const doc = addDoc(csvDoc("chat-a", "contributions.csv", contributionsCsv(10)));
  await flush(persistence);

  idbStore(factory, "session-2");
  await hydrateDocs();
  assert.equal(resolveDoc(doc.id, "chat-a").status, "missing", "another tab session can't see it");

  idbStore(factory, "session-1");
  await hydrateDocs();
  assert.equal(resolveDoc(doc.id, "chat-a").status, "ready");
});

test("documents expire after 24 hours, in memory and in storage", async () => {
  let now = 1_000_000;
  const factory = new IDBFactory();
  const { persistence } = idbStore(factory, "s", () => now);
  const doc = addDoc(csvDoc("chat-a", "contributions.csv", contributionsCsv(10)));
  await flush(persistence);
  now += DOC_TTL_MS - 1;
  assert.ok(getDoc(doc.id));
  now += 2;
  assert.equal(getDoc(doc.id), undefined);
  const r = resolveDoc(doc.id, "chat-a");
  assert.equal(r.status, "missing");

  // A fresh page in the same session drops the expired record from storage.
  idbStore(factory, "s", () => now);
  await hydrateDocs();
  await flush(persistence);
  assert.equal((await persistence.getAll()).length, 0);
});

test("the session total is capped at 25 MB, evicting the oldest", async () => {
  const { persistence } = idbStore();
  const big = "x".repeat(1_000_000); // ~2 MB estimated (UTF-16)
  const ids: string[] = [];
  for (let i = 0; i < 16; i++) {
    const d = addDoc({
      chatId: `chat-${i}`,
      name: `big-${i}.csv`,
      kind: "csv",
      addedAt: 1_000_000 + i,
      csv: { columns: ["v"], rows: [{ v: big }], info: [], rowCount: 1, truncated: false },
    });
    ids.push(d.id);
  }
  assert.ok(totalDocBytes() <= DOC_TOTAL_CAP_BYTES, `${totalDocBytes()} bytes`);
  assert.equal(getDoc(ids[0]), undefined, "oldest evicted");
  assert.ok(getDoc(ids[15]), "newest kept");
  await flush(persistence);
  const stored = (await persistence.getAll()).map((d) => d.id);
  assert.ok(!stored.includes(ids[0]));
  assert.ok(stored.includes(ids[15]));
});

test("removeDoc removes the file from memory and storage, and remembers its name", async () => {
  const factory = new IDBFactory();
  const { persistence } = idbStore(factory);
  const doc = addDoc(csvDoc("chat-a", "points.csv", contributionsCsv(10)));
  await flush(persistence);
  assert.equal(removeDoc(doc.id), true);
  const r = resolveDoc(doc.id, "chat-a");
  assert.equal(r.status, "missing");
  assert.equal(r.status === "missing" ? r.name : undefined, "points.csv");
  await flush(persistence);
  assert.equal((await persistence.getAll()).length, 0);

  idbStore(factory);
  await hydrateDocs();
  assert.equal(resolveDoc(doc.id, "chat-a").status, "missing");
});

test("without working IndexedDB the store falls back to memory", async () => {
  const broken: DocPersistence = {
    getAll: () => Promise.reject(new Error("no idb")),
    put: () => Promise.reject(new Error("no idb")),
    delete: () => Promise.reject(new Error("no idb")),
  };
  configureDocStore({ persistence: broken, now: () => 1_000_000 });
  const doc = addDoc(csvDoc("chat-a", "points.csv", contributionsCsv(10)));
  await hydrateDocs();
  assert.equal(isHydrated(), true);
  assert.equal(resolveDoc(doc.id, "chat-a").status, "ready");
});

test("missing documents produce one notice per turn", () => {
  const registry = createClaimRegistry();
  const key = "missing:f_k3j9x0abcd";
  for (const token of ["chart-1", "chart-2", "chart-3"]) registry.claim(key, token);
  const owners = ["chart-1", "chart-2", "chart-3"].filter((t) => registry.owner(key) === t);
  assert.deepEqual(owners, ["chart-1"]);
  registry.release(key, "chart-1");
  assert.equal(registry.owner(key), "chart-2", "the next chart takes over when the first unmounts");
  const other = createClaimRegistry();
  other.claim(key, "chart-9");
  assert.equal(other.owner(key), "chart-9", "each turn has its own notice");
  assert.equal(
    missingDocNotice("points.csv"),
    "points.csv isn't loaded in this browser session anymore — upload it again to refresh these charts.",
  );
});

// ---------- deterministic data ----------

test("a merged-only PR CSV never produces failed or open categories", () => {
  configureDocStore({ now: () => 1_000_000 });
  const doc = addDoc(csvDoc("chat-a", "merged.csv", contributionsCsv(40, ["merged"])));
  const byState = computeChart(doc, { chart: "pie", x: "state" });
  assert.equal(byState.kind, "points");
  if (byState.kind !== "points") return;
  assert.deepEqual(byState.points.map((p) => [p.label, p.value]), [["merged", 40]]);

  const failed = computeChart(doc, { chart: "bar", x: "repo", filter: [{ column: "state", op: "eq", value: "failed" }] });
  assert.equal(failed.kind === "points" ? failed.points.length : -1, 0, "no rows, no invented bars");

  const k = computeKpis(doc, [{ column: "additions", agg: "sum" }]);
  assert.equal(k.totalRows, 40);
  assert.throws(() => computeChart(doc, { chart: "bar", x: "status" }), /Unknown groupBy column "status"/);
});

test("the model context names the exact fileId and columns and forbids invented fields", () => {
  configureDocStore({ now: () => 1_000_000 });
  const doc = addDoc(csvDoc("chat-a", "merged.csv", contributionsCsv(10, ["merged"])));
  const ctx = csvContext(getDoc(doc.id)!);
  assert.ok(ctx.includes(`pass the fileId as the string literal "${doc.id}", copied verbatim`));
  assert.ok(ctx.includes('Use only these exact column names: "number", "repo", "state", "additions", "created_at"'));
  assert.match(ctx, /Do not invent columns, fields, categories, or statuses/);
});

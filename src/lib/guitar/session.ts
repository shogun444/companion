import { uploadError } from "../upload";
import type { ThreadAttachment } from "../inbox-store";
import type { PendingDoc } from "../documents/chat-context";
import type { Practice, Score } from "./music";
export type Session = { score: Score; practice: Practice };
const sources = new WeakMap<ThreadAttachment, File>();
export function withSource(attachment: ThreadAttachment, file?: File) {
  if (file) sources.set(attachment, file);
  return attachment;
}
const pending = new Map<string, { file: File; prompt: string }>();
export const controllers = new Map<
  string,
  (prompt: string) => string | undefined
>();
function requestScore(file: File, query = "") {
  if (process.env.NEXT_PUBLIC_HOSTED_READER === "1")
    return fetch("/api/score" + query, { method: "POST", body: file });
  const body = new FormData();
  body.append("file", file);
  return fetch("/api/guitar" + query, { method: "POST", body });
}

async function looksLikeTab(file: File) {
  try {
    const res = await requestScore(file, "?probe");
    return res.ok && (await res.json()).tab === true;
  } catch {
    return false;
  }
}
export async function openScores(
  prompt: string,
  attachments: ThreadAttachment[],
  docs: PendingDoc[],
  studio = false,
) {
  const automatic =
    /^Scan and (?:summarize|analyze) the attached files \(/.test(prompt);
  const request =
    studio ||
    (!automatic &&
      /\b(?:open (?:it |this )?(?:in|on) (?:the )?studio|guitar|tab(?:lature)?s?|song|music|score|frets?|transcribe|practice|learn this|play this)\b/i.test(
        prompt,
      ));
  const programs: string[] = [];
  for (const a of attachments) {
    const file = sources.get(a);
    if (!file || !["pdf", "image"].includes(a.kind)) continue;
    const header =
      docs.find((d) => d.name === a.name)?.pdf?.pages[0]?.text.slice(0, 1200) ??
      "";
    if (
      !request &&
      !/\b(?:standard tuning|capo\.? fret|steel guitar|tablature)\b/i.test(
        header,
      ) &&
      !(automatic && (await looksLikeTab(file)))
    )
      continue;
    const id = crypto.randomUUID();
    pending.set(id, { file, prompt: automatic ? "" : prompt });
    window.setTimeout(() => pending.delete(id), 15 * 60_000);
    programs.push('root = GuitarStudio("' + id + '")');
  }
  return programs;
}
export const passages = new Map<string, () => string>();
export function controlScore(
  turns: { content: string; localOnly?: boolean }[],
  prompt: string,
) {
  for (const turn of [...turns].reverse()) {
    const id =
      turn.localOnly &&
      /^root = GuitarStudio\("([a-f0-9-]+)"\)/.exec(turn.content)?.[1];
    if (id) {
      const reply = controllers.get(id)?.(prompt);
      const context =
        !reply &&
        /\b(?:guitar|practice|fingering|technique|chord|passage|strum|arpeggio|fingerstyle|this song)\b/i.test(
          prompt,
        )
          ? passages.get(id)?.()
          : undefined;
      return { reply, context };
    }
  }
}
function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("companion-guitar", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("scores");
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}
async function storage(key: string, data?: Session) {
  const db = await database();
  try {
    return await new Promise<Session | undefined>((resolve, reject) => {
      const tx = db.transaction("scores", data ? "readwrite" : "readonly");
      const store = tx.objectStore("scores");
      const request = data ? store.put(data, key) : store.get(key);
      tx.oncomplete = () => resolve(data ?? request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
export const save = (key: string, data: Session) => storage(key, data);
const jobs = new Map<string, Promise<Session>>();
export function load(chat: string, id: string) {
  const key = chat + "/" + id;
  async function start() {
    const saved = await storage(key).catch(() => undefined);
    if (saved) {
      const { markMutedPairs } = await import("./music");
      saved.score.notes = markMutedPairs(saved.score.notes);
      return saved;
    }
    if (id === "dea00001" && chat === "practice-example") {
      const { prepare, defaults, tunings } = await import("./music");
      // Generate a unison exercise from adjacent strings in standard tuning.
      const notes = Array.from({ length: 4 }, (_, beat) => {
        const string = 4 + beat % 2;
        return { bar: 1, tick: beat * 4, string,
          fret: tunings.Standard[3] - tunings.Standard[string - 1] };
      });
      const score = prepare({
        title: "", notes, tuning: "Standard", bpm: 120, beats: 4, capo: 0,
        bars: 1, review: [], skipped: [], pages: [{ page: 1, start: 1, end: 1 }],
      }, "Two ways to play D");
      return { score, practice: { ...defaults, loop: true, board: true, speed: 50, mode: "Both" as const } };
    }
    const source = pending.get(id);
    if (!source)
      throw Error(
        "This session is unavailable on this device. Attach the score again.",
      );
    const res = await requestScore(source.file);
    const raw = await res.json().catch(() => null);
    if (!res.ok || !raw)
      throw Error(uploadError(res.status, raw?.error, "Score import failed."));
    const { prepare, command, defaults } = await import("./music");
    const filename = source.file.name
      .replace(/\.[^.]+$/, "")
      .replace(/_/g, " ");
    const title =
      source.file.type.startsWith("image/") &&
      /^(?:image|pasted|screenshot|clipboard)\b/i.test(filename)
        ? "Untitled score"
        : filename;
    const score = prepare(raw, title);
    const options = command(source.prompt, score, defaults);
    const session = { score: options?.score ?? score, practice: options?.practice ?? defaults };
    await save(key, session).catch(() => undefined);
    pending.delete(id);
    return session;
  }
  if (!jobs.has(key))
    jobs.set(
      key,
      start().finally(() => jobs.delete(key)),
    );
  return jobs.get(key)!;
}

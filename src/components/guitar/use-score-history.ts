import { useRef, useState } from "react";
import { save, type Session } from "@/lib/guitar/session";
import type { Score } from "@/lib/guitar/music";

type History = { past: Score[]; future: Score[] };
type Choice = "save" | "discard" | "cancel";

export function useScoreHistory(key: string, initial: Session) {
  const [s, score] = useState(initial.score);
  const [history, change] = useState<History>({ past: [], future: [] });
  const [baseline, checkpoint] = useState<{ score: Score; history: History }>();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef<(choice: Choice) => void>(undefined);
  const dirty = !!baseline && baseline.score !== s;
  function record(next: Score, merge = false) {
    if (!merge) change({ past: [...history.past.slice(-49), s], future: [] });
    score(next);
  }
  function restore(redo = false) {
    const { past, future } = history;
    const next = redo ? future.at(-1) : past.at(-1);
    if (!next) return;
    score(next);
    change(
      redo
        ? { past: [...past, s], future: future.slice(0, -1) }
        : { past: past.slice(0, -1), future: [...future, s] },
    );
    return next;
  }
  async function saveNow(practice: Session["practice"]) {
    setFailed(false);
    setBusy(true);
    try {
      await save(key, { score: s, practice });
      checkpoint({ score: s, history });
      return true;
    } catch {
      setFailed(true);
      return false;
    } finally {
      setBusy(false);
    }
  }
  function enter() {
    checkpoint({ score: s, history });
  }
  async function beforeExit(): Promise<Choice> {
    if (!dirty) {
      checkpoint(undefined);
      return "save";
    }
    setFailed(false);
    setConfirm(true);
    return new Promise((resolve) => {
      pending.current = resolve;
    });
  }
  async function decide(choice: Choice, practice: Session["practice"]) {
    if (busy) return;
    if (choice === "save" && !(await saveNow(practice))) return;
    if (choice === "discard" && baseline) {
      score(baseline.score);
      change(baseline.history);
    }
    if (choice !== "cancel") checkpoint(undefined);
    setConfirm(false);
    pending.current?.(choice);
    pending.current = undefined;
  }
  return {
    s,
    history,
    record,
    restore,
    enter,
    saveNow,
    dirty,
    expanded: !!baseline,
    persisted: baseline?.score ?? s,
    confirm,
    busy,
    failed,
    beforeExit,
    decide,
  };
}

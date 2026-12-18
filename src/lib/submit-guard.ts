/**
 * One user action, one submission (Requirement 18.2). Pure and client-safe.
 *
 * Each composer submit gets an id (`crypto.randomUUID()`). `accept` rejects:
 * - an id that was already accepted (the same action delivered twice), and
 * - the same text while an earlier submission of it is still in flight, or
 *   within `windowMs` of it (Enter + click, key repeat, or a re-render that
 *   fires the handler twice before state catches up).
 * The same text sent again after the earlier one settled and the window
 * passed is an intentional repeat and is accepted.
 */

export interface Submission {
  id: string;
  text: string;
}

export interface SubmitGuard {
  /** True when this submission may proceed; false for a duplicate. */
  accept(submission: Submission): boolean;
  /** Marks a submission finished; later identical text is allowed after the window. */
  settle(id: string): void;
  /** True while any accepted submission has not settled. */
  busy(): boolean;
}

export interface SubmitGuardOptions {
  /** Identical text inside this window after the last accept is a duplicate. Default 800 ms. */
  windowMs?: number;
  now?: () => number;
}

/** Remembered ids; old ones fall off so memory stays bounded. */
const MAX_IDS = 200;

function key(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

export function createSubmitGuard(options: SubmitGuardOptions = {}): SubmitGuard {
  const windowMs = Math.max(0, options.windowMs ?? 800);
  const now = options.now ?? (() => Date.now());
  const seen: string[] = [];
  const inFlight = new Map<string, string>(); // id -> text key
  let last: { text: string; at: number } | null = null;

  return {
    accept({ id, text }) {
      if (!id || seen.includes(id)) return false;
      const k = key(text);
      for (const t of inFlight.values()) if (t === k) return false;
      const at = now();
      if (last && last.text === k && at - last.at < windowMs) return false;
      seen.push(id);
      if (seen.length > MAX_IDS) seen.shift();
      inFlight.set(id, k);
      last = { text: k, at };
      return true;
    },
    settle(id) {
      inFlight.delete(id);
    },
    busy() {
      return inFlight.size > 0;
    },
  };
}

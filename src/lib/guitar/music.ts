import { detect } from "@tonaljs/chord-detect";
import { fromMidiSharps, midi } from "@tonaljs/note";

export const tunings: Record<string, number[]> = {
  Standard: [64, 59, 55, 50, 45, 40],
  "Drop D": [64, 59, 55, 50, 45, 38],
  "Open G": [62, 59, 55, 50, 43, 38],
  "Open D": [62, 57, 54, 50, 45, 38],
  DADGAD: [62, 57, 55, 50, 45, 38],
};
export type Note = {
  bar: number;
  tick: number;
  string: number;
  fret: number | "x";
  palmMute?: boolean;
  tie?: boolean;
  duration?: number;
  harmonic?: boolean;
  unsure?: boolean;
  voice?: "Bass" | "Melody";
};
export type Score = {
  title: string;
  notes: Note[];
  bars: number;
  beats: number;
  tuning: number[];
  bpm: number;
  capo: number;
  review: number[];
  skipped: number[];
  pages: { page: number; start: number; end: number }[];
  assumed: string[];
};
export type Draft = Omit<Score, "tuning" | "assumed" | "bpm" | "capo"> & {
  tuning: string | null;
  tuningHint?: string;
  bpm: number | null;
  capo: number | null;
};
export type Practice = {
  bar: number;
  end: number;
  loop: boolean;
  speed: number;
  mode: "Frets" | "Notes" | "Both";
  part: "Bass" | "Melody" | "All";
  actual: boolean;
  board: boolean;
  highlight: string;
};
export const defaults: Practice = {
  bar: 1,
  end: 1,
  loop: false,
  speed: 100,
  mode: "Frets",
  part: "All",
  actual: false,
  board: false,
  highlight: "",
};
// In fingerstyle tabs a bass slap can be followed by a muted upstroke.
// Only infer the short, single-string pair. Preserve explicit edits.
export function markMutedPairs(notes: Note[]) {
  return notes.map((n, i) => {
    if (n.fret !== "x" || n.palmMute !== undefined) return n;
    const prev = notes[i - 1];
    const palmMute = prev?.bar === n.bar && prev.fret === "x" &&
      prev.string === 6 && !prev.palmMute && n.string < 6 &&
      n.tick - prev.tick === 2 &&
      !(notes[i - 2]?.bar === n.bar && notes[i - 2].tick === prev.tick) &&
      !(notes[i + 1]?.bar === n.bar && notes[i + 1].tick === n.tick);
    return { ...n, palmMute };
  });
}
export function prepare(raw: Draft, title: string): Score {
  const custom = raw.tuningHint?.match(/[A-G]#?/g);
  const tuning =
    tunings[raw.tuning || ""] ??
    (custom?.length === 6
      ? custom.map((p, i) => {
          const normal = tunings.Standard[i];
          const delta = ((midi(p + "4")! - normal + 126) % 12) - 6;
          return normal + delta;
        })
      : tunings.Standard);
  // Prefer a re-entrant tuning over an implausibly large string gap.
  if (custom?.length === 6 && !raw.tuning) {
    for (let i = 4; i >= 0; i--)
      if (tuning[i] - tuning[i + 1] > 10) tuning[i] -= 12;
  }
  return {
    ...raw,
    notes: markMutedPairs(raw.notes),
    title,
    tuning,
    bpm: raw.bpm ?? 100,
    capo: raw.capo ?? 0,
    assumed: [
      !raw.tuning && "tuning",
      raw.bpm === null && "tempo",
      raw.capo === null && "capo",
    ].filter((v): v is string => !!v),
  };
}
export function pitch(s: Score, n: Note, actual = true) {
  if (n.fret === "x") return null;
  const harmonic: Record<number, number> = {
    5: 24,
    7: 19,
    12: 12,
    19: 19,
    24: 24,
  };
  return (
    s.tuning[n.string - 1] +
    (n.harmonic ? (harmonic[n.fret] ?? n.fret) : n.fret) +
    (actual ? s.capo : 0)
  );
}
export const name = (value: number) =>
  fromMidiSharps(value).replace(/-?\d+$/, "");
export const label = (s: Score, n: Note, actual: boolean) => {
  const value = pitch(s, n, actual);
  return value === null ? (n.palmMute ? "PM" : "×") : name(value);
};
export const voice = (n: Note) =>
  n.voice ?? (n.string >= 4 ? "Bass" : "Melody");
export const position = (s: Score, n: Note) =>
  (n.bar - 1) * s.beats * 4 + n.tick;
export const interval = (a: number, b: number) => (b - a + 120) % 12;
export const triad = (root: number, minor = false) =>
  [root, root + (minor ? 3 : 4), root + 7].map(name);
export function explain(s: Score, bar: number, tick?: number) {
  const notes = s.notes.filter(
    (n) =>
      n.bar === bar &&
      n.fret !== "x" &&
      (tick === undefined || tick === n.tick),
  );
  const pitches = [...new Set(notes.map((n) => pitch(s, n)!))].sort(
    (a, b) => a - b,
  );
  if (!pitches.length) return "No pitched notes at this position.";
  const names = [...new Set(pitches.map(name))];
  const chord = detect(names)[0];
  const intervals = [
    "root",
    "minor second",
    "major second",
    "minor third",
    "major third",
    "fourth",
    "tritone",
    "fifth",
    "minor sixth",
    "major sixth",
    "minor seventh",
    "major seventh",
  ];
  return (
    (chord ? "Possible chord " + chord + ". " : "") +
    "From " +
    names[0] +
    " in the bass, " +
    pitches
      .map((p) => name(p) + " (" + intervals[interval(pitches[0], p)] + ")")
      .join(", ") +
    "."
  );
}
export function replaceNote(
  s: Score,
  old: Note | undefined,
  next?: Note,
): Score {
  const notes = s.notes.filter(
    (n) =>
      n !== old &&
      !(
        next &&
        n.bar === next.bar &&
        n.tick === next.tick &&
        n.string === next.string
      ),
  );
  if (next) notes.push(next);
  notes.sort((a, b) => position(s, a) - position(s, b) || a.string - b.string);
  const previous = new Map<number, Note>();
  return {
    ...s,
    notes: notes.map((n) => {
      const prev = previous.get(n.string);
      previous.set(n.string, n);
      return n.tie &&
        (!prev ||
          n.fret === "x" ||
          prev.fret !== n.fret ||
          n.bar - prev.bar > 1)
        ? { ...n, tie: false }
        : n;
    }),
  };
}
export type Event = {
  note: Note;
  start: number;
  end: number;
  value: number | null;
};
export function timeline(s: Score, p: Practice) {
  const size = s.beats * 4,
    start = (p.bar - 1) * size,
    end = p.end * size;
  const events: Event[] = [],
    last = new Map<number, Event>();
  for (const note of s.notes) {
    const at = position(s, note);
    if (at < start || at >= end || (p.part !== "All" && voice(note) !== p.part))
      continue;
    const prev = last.get(note.string),
      value = pitch(s, note);
    const until = Math.min(
      end,
      at + (note.duration ?? (value === null ? 1 : size - note.tick)),
    );
    if (prev && prev.note.fret !== "x" && note.tie && prev.value === value && value !== null) {
      prev.end = until;
      continue;
    }
    if (prev) prev.end = Math.min(prev.end, at);
    // An X has no written pitch. Use the preceding fretted sound on this
    // string as the attack sample, falling back to the tuned open string.
    const sound = note.palmMute && value === null
      ? (prev?.note.bar === note.bar ? prev.value : null) ?? s.tuning[note.string - 1] + s.capo
      : value;
    const event = { note, start: at, end: until, value: sound };
    last.set(note.string, event);
    events.push(event);
  }
  return events;
}
export function setScoreSettings(s: Score, bpm?: number, capo?: number): Score {
  if (bpm === undefined && capo === undefined) return s;
  return {
    ...s,
    bpm: bpm ?? s.bpm,
    capo: capo ?? s.capo,
    assumed: s.assumed.filter(
      (field) => !(field === "tempo" && bpm !== undefined) && !(field === "capo" && capo !== undefined),
    ),
  };
}

export function command(text: string, s: Score, p: Practice) {
  const patch: Partial<Practice> = {};
  const range =
    /\b(?:bars?|measures?)\s*(\d+)(?:\s*(?:[-–—]|through|to)\s*(\d+))?/i.exec(
      text,
    );
  const speed = /\b(?:speed|play|practice|slow|tempo|at|loop)\b/i.test(text)
    ? /(\d+)\s*%/.exec(text)
    : null;
  const tempo =
    /\b(\d+)\s*bpm\b/i.exec(text) ??
    /\b(?:tempo|bpm)\s*(?:(?:to|at|of|is|=|:)\s*)?(\d+)\b(?!\s*%)/i.exec(text);
  const bpm = tempo ? Number(tempo[1]) : undefined;
  const capo = /\bcapo\D{0,14}(\d+)/i.exec(text);
  const highlight = /highlight (?:every |all )?([a-g]#?)/i.exec(text);
  const play = /^(?:please |can you |could you )?play\b/i.test(text);
  const pause =
    /^(?:please )?(?:pause|stop)(?: playback| playing)?[.!]?$/i.test(text);
  const chord = /\b(?:explain|what)\b.*\bchord\b/i.test(text);
  if (range) {
    patch.bar = +range[1];
    patch.end = +(range[2] || range[1]);
  }
  if (speed) patch.speed = +speed[1];
  if (/\bloop\b/i.test(text)) patch.loop = !/stop|disable|off/i.test(text);
  if (
    /both.*(?:notes?|frets?)|(?:notes?|frets?).*and.*(?:notes?|frets?)/i.test(
      text,
    )
  )
    patch.mode = "Both";
  else if (/show.*\bnotes\b/i.test(text)) patch.mode = "Notes";
  else if (/show.*\bfrets?\b/i.test(text)) patch.mode = "Frets";
  if (/actual notes|actual pitch|sounding pitch/i.test(text))
    patch.actual = true;
  if (/shape pitch/i.test(text)) patch.actual = false;
  if (/\bbass\b/i.test(text) && /show|isolate|solo|only|play/i.test(text))
    patch.part = "Bass";
  else if (
    /\bmelody\b/i.test(text) &&
    /show|isolate|solo|only|play/i.test(text)
  )
    patch.part = "Melody";
  if (/both (voices|parts)|all strings/i.test(text)) patch.part = "All";
  if (highlight) patch.highlight = highlight[1].toUpperCase();
  if (/fretboard|how to play/i.test(text)) patch.board = true;
  if (!Object.keys(patch).length && !play && !pause && !capo && !chord && !tempo) return;
  if (bpm !== undefined && (bpm < 25 || bpm > 260))
    return { error: "Choose a tempo between 25 and 260 BPM." };
  const practice = { ...p, ...patch };
  if (
    practice.bar < 1 ||
    practice.end < practice.bar ||
    practice.end > s.bars ||
    practice.speed < 25 ||
    practice.speed > 200 ||
    (capo && +capo[1] > 12)
  )
    return {
      error: "Check the measure range, speed (25–200%) and capo (0–12).",
    };
  return {
    practice,
    play,
    pause,
    score: setScoreSettings(s, bpm, capo ? +capo[1] : undefined),
    chord,
    range: !!range,
  };
}

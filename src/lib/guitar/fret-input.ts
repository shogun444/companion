import type { Note } from "./music.ts";

export type FretPrefix = {
  time: number;
  digit: string;
  note: Note;
  changed: boolean;
};

export function fretInput(
  key: string,
  code: string,
  note: Note,
  time: number,
  prev?: FretPrefix,
) {
  // Keypad events can report navigation keys when Num Lock is off.
  const digit = /^Numpad[0-9]$/.test(code) ? code.slice(-1) : key;
  if (!/^[0-9]$/.test(digit)) return;
  const pair =
    prev?.note === note &&
    time - prev.time < 850 &&
    Number(prev.digit + digit) <= 24;
  return {
    fret: pair ? Number(prev.digit + digit) : Number(digit),
    merge: pair && prev.changed,
    prefix: !pair && (digit === "1" || digit === "2") ? digit : undefined,
  };
}

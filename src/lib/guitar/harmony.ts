import { detect } from "@tonaljs/chord-detect";
import { name, pitch, type Note, type Score } from "./music.ts";

// Correlate the pitch-class histogram against rotated major and minor profiles.
const profiles = [
  [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
  [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17],
];
export function keyEstimate(s: Score, actual = true) {
  const counts = Array<number>(12).fill(0);
  for (const n of s.notes) {
    const value = pitch(s, n, actual);
    if (value !== null && !n.tie) counts[value % 12] += n.tick === 0 ? 1.5 : 1;
  }
  if (counts.filter(Boolean).length < 4) return "Undetermined";
  const mean = counts.reduce((a, b) => a + b) / 12;
  let best = 0,
    key = "Undetermined";
  profiles.forEach((profile, minor) => {
    const avg = profile.reduce((a, b) => a + b) / 12;
    const norm = Math.sqrt(profile.reduce((a, b) => a + (b - avg) ** 2, 0));
    for (let root = 0; root < 12; root++) {
      const fit =
        profile.reduce(
          (sum, v, i) => sum + (v - avg) * (counts[(root + i) % 12] - mean),
          0,
        ) / norm;
      if (fit > best) {
        best = fit;
        key = name(60 + root) + (minor ? " minor" : " major");
      }
    }
  });
  return key;
}

export function harmony(s: Score, notes: Note[], actual = true) {
  const pitches = notes
    .map((n) => pitch(s, n, actual))
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);
  const tones = [...new Set(pitches.map(name))];
  const exact = tones.length >= 3 ? detect(tones)[0] : undefined;
  // Arpeggios can include passing tones. Prefer stable triads supported by
  // the bass and repeated notes. A dyad alone doesn't establish a triad.
  let chord = exact?.replace(/M(?=\/|$)/, ""),
    best = 0;
  const arpeggio = new Set(notes.map((n) => n.tick)).size > 1;
  if ((!chord || arpeggio) && tones.length >= 3) {
    for (const root of new Set(pitches.map((v) => v % 12))) {
      for (const third of [4, 3]) {
        const pcs = [root, (root + third) % 12, (root + 7) % 12];
        const matches = pitches.filter((v) => pcs.includes(v % 12));
        if (
          new Set(matches.map((v) => v % 12)).size !== 3 ||
          matches.length < pitches.length * 0.6
        )
          continue;
        const fit = matches.length + (pitches[0] % 12 === root ? 2 : 0);
        if (fit > best) {
          best = fit;
          chord = name(60 + root) + (third === 3 ? "m" : "");
        }
      }
    }
  }
  return { chord, tones };
}

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  command,
  defaults,
  explain,
  interval,
  markMutedPairs,
  pitch,
  prepare,
  replaceNote,
  timeline,
  triad,
  type Note,
} from "../../src/lib/guitar/music.ts";

const notes: Note[] = [
  { bar: 1, tick: 0, string: 6, fret: 0 },
  { bar: 1, tick: 0, string: 2, fret: 1, duration: 2 },
  { bar: 1, tick: 4, string: 2, fret: "x" },
  { bar: 2, tick: 0, string: 6, fret: 0, tie: true },
  { bar: 2, tick: 4, string: 6, fret: 3 },
];
const score = prepare(
  {
    notes,
    bars: 8,
    beats: 3,
    bpm: 90,
    capo: 3,
    title: "",
    pages: [],
    review: [],
    skipped: [],
    tuning: "Standard",
  },
  "Exercise",
);

test("sounding pitch includes capo while shape, harmonic and slap remain distinct", () => {
  assert.equal(pitch(score, notes[0]), 43);
  assert.equal(pitch(score, notes[0], false), 40);
  assert.equal(pitch(score, { ...notes[0], fret: 7, harmonic: true }), 62);
  assert.equal(pitch(score, notes[2]), null);
  assert.equal(interval(59, 62), 3);
  assert.deepEqual(triad(60), ["C", "E", "G"]);
  assert.deepEqual(triad(57, true), ["A", "C", "E"]);
  assert.match(explain(score, 1), /G/);
});
test("simultaneous notes, rests, tie continuation and reattack at loop start", () => {
  const p = { ...defaults, end: 2 };
  assert.deepEqual(
    timeline(score, p).map((e) => [e.start, e.end]),
    [
      [0, 16],
      [0, 2],
      [4, 5],
      [16, 24],
    ],
  );
  assert.equal(timeline(score, { ...p, part: "Melody" }).length, 2);
  assert.equal(timeline(score, { ...p, part: "Bass", bar: 2 })[0].start, 12);
});
test("note changes are immutable, replace collisions and clear orphan ties", () => {
  const edited = replaceNote(score, notes[0], { ...notes[0], string: 2 });
  assert.equal(edited.notes.length, 4);
  assert.equal(edited.notes.find((n) => n.bar === 2)?.tie, false);
  assert.equal(score.notes[3].tie, true);
  assert.equal(replaceNote(score, notes[0]).notes.length, 4);
});
test("bass slap followed by a palm-muted X uses a damped string sample", () => {
  const pair: Note[] = [
    { bar: 1, tick: 4, string: 4, fret: 4 },
    { bar: 1, tick: 8, string: 6, fret: "x" },
    { bar: 1, tick: 10, string: 4, fret: "x" },
  ];
  const marked = markMutedPairs(pair);
  assert.equal(marked[1].palmMute, false);
  assert.equal(marked[2].palmMute, true);
  const events = timeline({ ...score, notes: marked }, defaults);
  assert.equal(events[1].value, null);
  assert.equal(events[2].value, pitch(score, pair[0]));
  assert.equal(events[2].end, 11);
  assert.equal(markMutedPairs([...pair.slice(0, 2), { ...pair[2], palmMute: false }])[2].palmMute, false);
  assert.equal(markMutedPairs([pair[2]])[0].palmMute, false);
});
test("explicit BPM overrides detected or fallback tempo independently of speed", () => {
  const prompt = "open this in guitar studio set the tempo to 138 BPM";
  const fallback = { ...score, bpm: 100, assumed: ["tempo", "capo"] };
  const result = command(prompt, fallback, defaults);
  assert.equal(result?.score?.bpm, 138);
  assert.deepEqual(result?.score?.assumed, ["capo"]);
  assert.equal(result?.practice?.speed, 100);
  assert.equal(command(prompt, score, defaults)?.score?.bpm, 138);
  const slow = command("Play at 138bpm at 50% speed", score, defaults);
  assert.equal(slow?.practice?.speed, 50);
  assert.equal(slow?.score?.bpm, 138);
  assert.equal(command("tempo to 50%", score, defaults)?.score, score);
  assert.equal(command("Set tempo to 124", score, defaults)?.score?.bpm, 124);
  assert.ok(command("set 300 BPM", score, defaults)?.error);
});

test("chat transport handles ranges, labels, bass, loops and rejection", () => {
  const result = command("Play measures 4–8 at 50% speed.", score, defaults);
  assert.equal(result?.play, true);
  assert.deepEqual(result?.practice, {
    ...defaults,
    bar: 4,
    end: 8,
    speed: 50,
  });
  assert.equal(
    command("Show me the notes instead of fret numbers.", score, defaults)
      ?.practice?.mode,
    "Notes",
  );
  assert.equal(
    command("Show me the bass melody.", score, defaults)?.practice?.part,
    "Bass",
  );
  assert.equal(
    command("Loop this section.", score, defaults)?.practice?.loop,
    true,
  );
  assert.ok(command("Loop bars 2 through 9", score, defaults)?.error);
  assert.equal(command("What is the weather?", score, defaults), undefined);
});

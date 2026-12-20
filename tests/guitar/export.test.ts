import { test } from "node:test";
import assert from "node:assert/strict";
import { harmony, keyEstimate } from "../../src/lib/guitar/harmony.ts";
import { tunings, type Score } from "../../src/lib/guitar/music.ts";
import { buildResultsEmail } from "../../src/lib/gmail/export-email.ts";
import { embedRestaurantPhotos } from "../../src/lib/gmail/inline-photos.ts";
import { buildMessage } from "../../src/lib/gmail/rfc2822.ts";

const score: Score = {
  title: "Study",
  bars: 1,
  beats: 4,
  bpm: 100,
  capo: 2,
  tuning: tunings.Standard,
  review: [],
  pages: [],
  skipped: [],
  assumed: [],
  notes: [0, 4, 7, 0, 2, 4, 7, 0].map((fret, i) => ({
    string: 6,
    bar: 1,
    tick: i * 2,
    fret,
  })),
};

test("passing tones preserve the bar triad and capo shifts both key and chord", () => {
  assert.equal(harmony(score, score.notes, false).chord, "E");
  assert.equal(harmony(score, score.notes, true).chord, "F#");
  assert.equal(keyEstimate(score, false), "E major");
  assert.equal(keyEstimate(score, true), "F# major");
  assert.equal(harmony(score, score.notes.slice(0, 2)).chord, undefined);
  assert.equal(keyEstimate({ ...score, notes: [] }), "Undetermined");
});

test("score mail keeps the image inline and the PDF separate from plain and rich alternatives", async () => {
  const graphic =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const mail = buildResultsEmail(
    [{ name: "Study", kind: "score", graphic, sourceUrls: [] }],
    { title: "Study", intro: "<script>" },
  );
  assert.doesNotMatch(mail.html, /<script>/);
  assert.match(mail.text, /Full score attached/);
  const parts = await embedRestaurantPhotos(mail.html, async () => {
    throw Error("unexpected network request");
  });
  assert.match(parts.html!, /cid:plot-0/);
  const data = Buffer.from("%PDF-1.7\n%%EOF").toString("base64");
  const message = buildMessage({
    from: "me@example.org",
    to: ["you@example.org"],
    subject: mail.subject,
    body: mail.text,
    ...parts,
    scorePdf: { filename: "Study.pdf", data },
  });
  for (const marker of [
    "multipart/mixed",
    "multipart/alternative",
    "multipart/related",
    "Content-ID: <plot-0@openui.local>",
    'attachment; filename="Study.pdf"',
    data,
  ])
    assert.ok(message.includes(marker), marker);
});

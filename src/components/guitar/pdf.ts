import { PDFDocument } from "pdf-lib";
import { fromMidiSharps } from "@tonaljs/note";
import { label, type Score, type Note } from "@/lib/guitar/music";
import { harmony, keyEstimate } from "@/lib/guitar/harmony";
import { barWidth, cursor, engrave } from "./score";

const width = 1080;
function canvas(height: number) {
  const el = document.createElement("canvas");
  el.width = width * 2;
  el.height = height * 2;
  const ctx = el.getContext("2d")!;
  ctx.scale(2, 2);
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#182436";
  return ctx;
}

function system(s: Score, rows: Note[][], start: number, actual: boolean) {
  const ctx = canvas(304);
  let left = 0,
    end = start;
  let natural = 0;
  const widths: number[] = [];
  for (let i = start; i < rows.length; i++) {
    const w = barWidth(rows[i], i === start, "Both");
    if (widths.length && natural + w > width) break;
    widths.push(w);
    natural += w;
  }
  for (const base of widths) {
    const notes = rows[end],
      first = end === start;
    const w = natural > width ? base : (base * width) / natural;
    ctx.save();
    ctx.translate(left, 0);
    if (natural > width) ctx.scale(width / natural, 1);
    ctx.font = "600 16px Arial";
    ctx.fillText(String(end + 1), 6, 18);
    const { chord } = harmony(s, notes, actual);
    if (chord) {
      ctx.fillStyle = "#1266ba";
      ctx.fillText(chord, 48, 18);
    }
    ctx.fillStyle = "#141b28";
    ctx.translate(0, 23);
    ctx.save();
    const points = engrave(
      ctx,
      {
        s,
        bar: end + 1,
        first,
        notes,
        mode: "Both",
        actual,
      },
      w,
    );
    ctx.restore();
    ctx.strokeStyle = "#78818e";
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const y = 143 + i * 23;
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    for (const x of [0, w]) {
      ctx.moveTo(x, 143);
      ctx.lineTo(x, 258);
    }
    ctx.stroke();
    for (const n of notes) {
      const fret =
        (n.tie ? "(" : "") +
        (n.harmonic ? "‹" + n.fret + "›" : n.fret) +
        (n.tie ? ")" : "");
      const note = label(s, n, actual);
      const y = 143 + (n.string - 1) * 23;
      ctx.font = "16px Georgia";
      const a = ctx.measureText(fret).width;
      ctx.font = "600 11px Arial";
      const size = a + 3 + ctx.measureText(note).width;
      const x = Math.max(
        1,
        Math.min(w - size - 1, (cursor(points, n.tick) * w) / 100 - size / 2),
      );
      ctx.fillStyle = "white";
      ctx.fillRect(x - 1, y - 10, size + 2, 20);
      ctx.fillStyle = "#0467c6";
      ctx.fillText(note, x + a + 3, y + 1);
      ctx.font = "16px Georgia";
      ctx.fillStyle = "#111827";
      ctx.fillText(fret, x, y + 5);
    }
    ctx.restore();
    left += w;
    end++;
  }
  return { image: ctx.canvas.toDataURL("image/png"), end };
}

export async function renderScore(s: Score, actual: boolean) {
  const doc = await PDFDocument.create();
  doc.setTitle(s.title);
  const rows = Array.from({ length: s.bars }, () => [] as Note[]);
  for (const n of s.notes) rows[n.bar - 1].push(n);
  const key = keyEstimate(s, actual);
  const meta = [
    s.bpm + " BPM",
    s.beats + "/4",
    "Capo " + s.capo,
    "Estimated key " + key,
    actual ? "Sounding pitch" : "Shape pitch",
  ].join(" · ");
  const tuning = s.tuning.map((v) => fromMidiSharps(v)).join("  ");
  await document.fonts.ready;
  let firstImage = "",
    bar = 0;
  while (bar < s.bars) {
    const page = doc.addPage([595, 842]);
    const header = canvas(108);
    header.font = "600 34px Arial";
    header.fillText(s.title, 0, 34, 920);
    header.font = "20px Arial";
    header.fillStyle = "#43546a";
    header.fillText(meta, 0, 67);
    header.fillText("Tuning   " + tuning + "      /      Frets + notes", 0, 96);
    header.fillText(String(doc.getPageCount()), 1030, 34);
    page.drawImage(await doc.embedPng(header.canvas.toDataURL()), {
      x: 28,
      y: 766,
      width: 539,
      height: 54,
    });
    for (let i = 0; i < 5 && bar < s.bars; i++) {
      const { image, end } = system(s, rows, bar, actual);
      if (!firstImage) firstImage = image;
      page.drawImage(await doc.embedPng(image), {
        x: 28,
        y: 762 - 148 * (i + 1),
        width: 539,
        height: 148,
      });
      bar = end;
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  const bytes = await doc.save();
  const filename =
    (s.title.replace(/[\\/:*?"<>|]/g, "-").slice(0, 90) || "Guitar score") +
    ".pdf";
  return {
    file: new File([new Uint8Array(bytes)], filename, {
      type: "application/pdf",
    }),
    firstImage,
    meta,
  };
}

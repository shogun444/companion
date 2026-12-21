import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  CanvasContext,
  Accidental,
  Dot,
  Beam,
  Formatter,
  Fraction,
  Renderer,
  Stave,
  StaveNote,
  StaveTie,
  Voice,
} from "vexflow";
import { fromMidiSharps } from "@tonaljs/note";
import {
  label,
  pitch,
  voice,
  type Note,
  type Practice,
  type Score,
} from "@/lib/guitar/music";

type Props = {
  s: Score;
  p: Practice;
  current: number;
  editing?: Note;
  choose: (bar: number, n?: Note) => void;
};
type MeasureProps = Omit<Props, "current" | "p"> &
  Pick<Practice, "part" | "mode" | "actual" | "highlight"> & {
    bar: number;
    selected: boolean;
    first: boolean;
    notes: Note[];
  };
const durations = [
  [16, "w"],
  [12, "hd"],
  [8, "h"],
  [6, "qd"],
  [4, "q"],
  [3, "8d"],
  [2, "8"],
  [1, "16"],
] as const;

export function barWidth(
  notes: Note[],
  first: boolean,
  mode: Practice["mode"],
) {
  return Math.max(
    350,
    (mode === "Both" ? 46 : 32) * new Set(notes.map((n) => n.tick)).size +
      (first ? 88 : 35),
  );
}
// Return the same engraved x positions to the tab, hit targets and audio cursor.
export function engrave(
  host: HTMLDivElement | CanvasRenderingContext2D,
  {
    notes,
    s,
    bar,
    first,
    actual,
    mode,
  }: Pick<MeasureProps, "s" | "notes" | "bar" | "first" | "actual" | "mode">,
  printWidth?: number,
) {
  const groups = new Map<number, Note[]>();
  for (const n of notes) {
    if (!groups.has(n.tick)) groups.set(n.tick, []);
    groups.get(n.tick)!.push(n);
  }
  const total = s.beats * 4;
  const width = printWidth ?? barWidth(notes, first, mode);
  const context = (() => {
    if (host instanceof CanvasRenderingContext2D)
      return new CanvasContext(host);
    host.replaceChildren();
    const renderer = new Renderer(host, Renderer.Backends.SVG);
    renderer.resize(width, 125);
    return renderer.getContext();
  })();
  const stave = new Stave(0, 1, width);
  if (first) stave.addClef("treble");
  if (bar === 1) stave.addTimeSignature(s.beats + "/4");
  stave
    .setStyle({ strokeStyle: "#969696", lineWidth: 0.65 })
    .setContext(context)
    .draw();
  const points: number[][] = [];
  const targets: { head: StaveNote; chord: Note[] }[] = [];
  const heads: StaveNote[] = [];
  const ties: StaveTie[] = [];
  const last = new Map<number, { head: StaveNote; index: number }>();
  const ticks = [...new Set([0, ...groups.keys(), total])].sort(
    (a, b) => a - b,
  );
  for (const [i, tick] of ticks.slice(0, -1).entries()) {
    const chord = (groups.get(tick) ?? [])
      .slice()
      .sort((a, b) => (pitch(s, a) ?? 0) - (pitch(s, b) ?? 0));
    let length = Math.min(
      ticks[i + 1] - tick,
      Math.max(1, ...chord.map((n) => n.duration ?? total)),
    );
    if (!chord.length) length = ticks[i + 1] - tick;
    let remaining = ticks[i + 1] - tick;
    while (remaining > 0) {
      const rest = length <= 0 || !chord.length;
      const [count, duration] = durations.find(
        ([d]) => d <= (rest ? remaining : length),
      )!;
      const keys = rest
        ? ["b/4"]
        : chord.map((n) => {
            const value = pitch(s, n, actual);
            return value === null
              ? "b/4/x2"
              : fromMidiSharps(value + 12)
                  .toLowerCase()
                  .replace(/(\d+)$/, "/$1");
          });
      const head = new StaveNote({
        keys,
        duration: duration + (rest ? "r" : ""),
        autoStem: true,
      });
      if (duration.endsWith("d")) Dot.buildAndAttach([head], { all: true });
      if (!rest) targets.push({ head, chord });
      if (!rest)
        chord.forEach((n, index) => {
          const prev = last.get(n.string);
          if (n.tie || remaining !== ticks[i + 1] - tick)
            ties.push(
              new StaveTie({
                firstNote: prev?.head ?? null,
                lastNote: head,
                firstIndexes: [prev?.index ?? index],
                lastIndexes: [index],
              }),
            );
          last.set(n.string, { head, index });
        });
      points.push([ticks[i + 1] - remaining, 0]);
      heads.push(head);
      remaining -= count;
      length -= count;
    }
  }
  const v = new Voice({ numBeats: s.beats, beatValue: 4 })
    .setStrict(false)
    .addTickables(heads);
  Accidental.applyAccidentals([v], "C");
  const beams = Beam.generateBeams(heads, { groups: [new Fraction(1, 4)] });
  new Formatter().joinVoices([v]).formatToStave([v], stave);
  v.draw(context, stave);
  beams.forEach((b) => b.setContext(context).draw());
  ties.forEach((t) => t.setContext(context).draw());
  heads.forEach(
    (head, i) => (points[i][1] = (100 * (head.getAbsoluteX() + 5)) / width),
  );
  points.push([total, 100]);
  if (host instanceof CanvasRenderingContext2D) return points;
  const svg = host.querySelector("svg")!;
  svg.setAttribute("viewBox", "0 0 " + width + " 125");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.style.width = "100%";
  host.style.width = "100%";
  const hitTargets = targets.flatMap(({ head, chord }) =>
    head.getYs().map((y, i) => ({
      x: (head.getAbsoluteX() + 5) / width,
      y,
      n: chord[i],
    })),
  );
  svg.dataset.targets = JSON.stringify(
    hitTargets.map(({ x, y, n }) => [x, y, notes.indexOf(n)]),
  );
  return points;
}
export function cursor(points: number[][], tick: number) {
  const index = points.findIndex(([at]) => at > tick);
  if (index <= 0) return points[0]?.[1] ?? 0;
  const [a, x] = points[index - 1],
    [b, y] = points[index];
  return x + ((y - x) * (tick - a)) / (b - a);
}
const Measure = memo(function Measure(props: MeasureProps) {
  const {
    s,
    notes,
    bar,
    selected,
    choose,
    mode,
    part,
    actual,
    highlight,
    editing,
    first,
  } = props;
  const host = useRef<HTMLDivElement>(null);
  const [points, set] = useState<number[][]>([]);
  const [failed, fail] = useState(false);
  useEffect(() => {
    const el = host.current!;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        try {
          set(engrave(el, { s, notes, bar, first, actual, mode }));
          fail(false);
        } catch {
          el.replaceChildren();
          fail(true);
        }
      },
      { rootMargin: "450px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [s, notes, bar, first, actual, mode]);
  return (
    <div
      role="group"
      aria-label={"Measure " + bar}
      data-bar={bar}
      data-points={JSON.stringify(points)}
      className="g-bar"
      aria-current={selected}
      onClick={() => choose(bar)}
    >
      <button
        className="g-index"
        title={"Select measure " + bar}
        style={{ color: s.review.includes(bar) ? "#ad651d" : undefined }}
      >
        {bar}
      </button>
      <div
        ref={host}
        className="g-staff"
        onClick={(e) => {
          const svg = host.current?.querySelector("svg");
          if (!svg) return;
          const rect = svg.getBoundingClientRect();
          const targets: number[][] = JSON.parse(svg.dataset.targets ?? "[]");
          const nearest = targets
            .map(([x, y, i]) => ({
              i,
              d: Math.hypot(
                e.clientX - rect.left - x * rect.width,
                e.clientY - rect.top - (y * rect.height) / 125,
              ),
            }))
            .sort((a, b) => a.d - b.d)[0];
          if (nearest && nearest.d < 10 && notes[nearest.i]) {
            e.stopPropagation();
            choose(bar, notes[nearest.i]);
          }
        }}
      />
      {failed && <small>Check notation in this measure</small>}
      <div className="g-lines">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} style={{ top: i * 20 + "%" }} />
        ))}
      </div>
      {notes.map((n) => {
        const note = label(s, n, actual);
        const x = points.length
          ? cursor(points, n.tick)
          : 6 + (90 * n.tick) / (s.beats * 4);
        const fret = n.harmonic ? "‹" + n.fret + "›" : n.fret;
        return (
          <button
            key={n.tick + "-" + n.string}
            title={"String " + n.string + ", fret " + n.fret + " · " + note}
            className="g-fret"
            aria-pressed={editing === n}
            onClick={(e) => {
              e.stopPropagation();
              choose(bar, n);
            }}
            style={{
              left: "clamp(20px, " + x + "%, calc(100% - 20px))",
              top: 143 + (n.string - 1) * 23,
              opacity: part === "All" || part === voice(n) ? 1 : 0.3,
              color:
                highlight === note
                  ? "#126fe7"
                  : n.unsure
                    ? "#a35b00"
                    : undefined,
            }}
          >
            {n.tie ? "(" : ""}
            {mode === "Notes" ? note : fret}
            {n.tie ? ")" : ""}
            {(mode === "Both" || (mode === "Frets" && n.palmMute)) && <sup>{note}</sup>}
          </button>
        );
      })}
      <i className="g-cursor" />
    </div>
  );
});
export function ScoreView({ s, p, current, choose, editing }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const [available, set] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      set(entry.contentRect.width),
    );
    observer.observe(root.current!);
    return () => observer.disconnect();
  }, []);
  const measures = useMemo(() => {
    const rows = Array.from({ length: s.bars }, () => [] as Note[]);
    s.notes.forEach((n) => rows[n.bar - 1].push(n));
    return rows;
  }, [s]);
  // Keep the densest bar readable when the score is zoomed or the card narrows.
  const minWidth = useMemo(
    () =>
      measures.reduce(
        (width, notes) => Math.max(width, barWidth(notes, true, p.mode) * 0.8),
        p.mode === "Both" ? 350 : 285,
      ),
    [measures, p.mode],
  );
  const columns = Math.min(4, Math.max(1, Math.floor(available / minWidth)));
  return (
    <div
      ref={root}
      className="g-score"
      style={{
        gridTemplateColumns:
          "repeat(" + columns + ", minmax(" + minWidth + "px,1fr))",
      }}
    >
      {measures.map((notes, i) => (
        <Measure
          key={i}
          notes={notes}
          editing={editing?.bar === i + 1 ? editing : undefined}
          s={s}
          mode={p.mode}
          actual={p.actual}
          highlight={p.highlight}
          part={p.part}
          bar={i + 1}
          first={i % columns === 0}
          selected={current === i + 1}
          choose={choose}
        />
      ))}
    </div>
  );
}

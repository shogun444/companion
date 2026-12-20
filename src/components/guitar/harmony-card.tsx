import { useMemo } from "react";
import { AudioLines } from "lucide-react";
import { harmony, keyEstimate } from "@/lib/guitar/harmony";
import type { Note, Score } from "@/lib/guitar/music";

export function HarmonyCard({
  s,
  current,
  active,
  actual,
  choose,
}: {
  s: Score;
  current: number;
  active: Note[];
  actual: boolean;
  choose: (bar: number) => void;
}) {
  const { key, bars } = useMemo(() => {
    const groups = Array.from({ length: s.bars }, () => [] as Note[]);
    for (const n of s.notes) groups[n.bar - 1].push(n);
    return {
      key: keyEstimate(s, actual),
      bars: groups.map((group) => harmony(s, group, actual)),
    };
  }, [s, actual]);
  const measure = bars[current - 1];
  const live = harmony(s, active, actual);
  const start = Math.max(0, Math.min(current - 2, bars.length - 4));
  return (
    <aside className="g-harmony" aria-label="Harmony">
      <div className="g-harmony-title">
        <AudioLines size={16} /> <b>{s.title}</b>{" "}
        {actual ? "Sounding pitch" : "Shape pitch"} · Estimates
      </div>
      <div className="g-pair">
        <div>
          <small>Bar {current}</small>
          <strong>
            {measure.chord ?? (measure.tones.join(" · ") || "Rest")}
          </strong>
        </div>
        <div>
          <small>Likely key</small>
          <strong>{key}</strong>
        </div>
      </div>
      <div className="g-tones">
        <small>{active.length ? "Now" : "Bar notes"}</small>
        {live.chord && <b>{live.chord}</b>}
        {(active.length ? live : measure).tones.map((t) => (
          <span key={t}>{t}</span>
        ))}
      </div>
      <div className="g-progression">
        {bars.slice(start, start + 4).map((b, i) => (
          <button
            key={start + i}
            type="button"
            aria-pressed={current === start + i + 1}
            title={"Jump to measure " + (start + i + 1)}
            onClick={() => choose(start + i + 1)}
          >
            <small>{start + i + 1}</small>
            {b.chord ?? "—"}
          </button>
        ))}
      </div>
    </aside>
  );
}

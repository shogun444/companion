import { Trash2, X } from "lucide-react";
import { DarkSelectPicker } from "@/components/calendar/dark-pickers";

import {
  label,
  voice,
  type Note,
  type Score,
  type Practice,
  name,
} from "@/lib/guitar/music";

export function Editor({
  s,
  n,
  commit,
  cancel,
}: {
  s: Score;
  n: Note;
  commit: (n?: Note) => void;
  cancel: () => void;
}) {
  const draft = n;
  function set(next: Note) {
    commit({ ...next, unsure: false });
  }
  const existing = s.notes.includes(n);
  const prev = s.notes.findLast(
    (v) =>
      v.string === draft.string &&
      v !== n &&
      (v.bar < draft.bar || (v.bar === draft.bar && v.tick < draft.tick)),
  );
  const tie =
    prev &&
    prev.fret === draft.fret &&
    prev.bar >= draft.bar - 1 &&
    draft.fret !== "x";
  return (
    <div className="g-row g-edit">
      <strong>{existing ? label(s, n, true) : "Add note"}</strong>
      {(["string", "fret", "tick", "duration"] as const).map((field) => {
        const value =
          field === "tick"
            ? n.tick + 1
            : n[field] === "x"
              ? ""
              : (n[field] ?? "");
        return (
          <label key={field}>
            {
              {
                string: "String",
                fret: "Fret",
                tick: "16th",
                duration: "Length",
              }[field]
            }{" "}
            <input
              key={value}
              type="number"
              required={field !== "duration"}
              disabled={field === "fret" && n.fret === "x"}
              min={field === "fret" ? 0 : 1}
              max={field === "string" ? 6 : field === "fret" ? 24 : s.beats * 4}
              defaultValue={value}
              placeholder={field === "duration" ? "Auto" : undefined}
              onFocus={(e) => e.currentTarget.select()}
              onKeyDown={(e) => {
                if (e.key === "Escape") e.currentTarget.value = String(value);
                if (e.key === "Enter" || e.key === "Escape")
                  e.currentTarget.blur();
              }}
              onBlur={(e) => {
                const el = e.currentTarget;
                if (!el.validity.valid) {
                  el.value = String(value);
                  return;
                }
                if (el.value !== String(value))
                  set({
                    ...n,
                    [field]:
                      el.value === ""
                        ? undefined
                        : +el.value - (field === "tick" ? 1 : 0),
                  });
              }}
            />
          </label>
        );
      })}
      <DarkSelectPicker
        label="Voice"
        options={["Bass", "Melody"].map((value) => ({ value, label: value }))}
        value={voice(draft)}
        onChange={(v) => set({ ...draft, voice: v as Note["voice"] })}
      />
      <label>
        <input
          type="checkbox"
          checked={draft.fret === "x" && !draft.palmMute}
          onChange={(e) => set({ ...draft, fret: e.target.checked ? "x" : 0, palmMute: false, harmonic: false, tie: false })}
        />{" "}
        Slap
      </label>
      <label>
        <input
          type="checkbox"
          checked={draft.fret === "x" && !!draft.palmMute}
          onChange={(e) => set({ ...draft, fret: "x", palmMute: e.target.checked, harmonic: false, tie: false })}
        />{" "}
        Palm mute
      </label>
      <label>
        <input
          type="checkbox"
          disabled={!tie}
          checked={!!tie && !!draft.tie}
          onChange={(e) => set({ ...draft, tie: e.target.checked })}
        />{" "}
        Tie
      </label>
      <label>
        <input
          type="checkbox"
          disabled={draft.fret === "x"}
          checked={!!draft.harmonic}
          onChange={(e) => set({ ...draft, harmonic: e.target.checked })}
        />{" "}
        Harmonic
      </label>
      {existing && (
        <button
          className="g-action icon-only"
          aria-label="Delete note"
          onClick={() => commit()}
        >
          <Trash2 size={15} />
        </button>
      )}
      <button
        className="g-action icon-only"
        aria-label="Close note tools"
        onClick={cancel}
      >
        <X size={16} />
      </button>
    </div>
  );
}
export function Fretboard({
  s,
  p,
  active,
  select,
}: {
  s: Score;
  p: Practice;
  active: Note[];
  select: (n: Note) => void;
}) {
  return (
    <div className="g-board">
      {s.tuning.map((open, i) => (
        <div key={i}>
          {Array.from({ length: 25 }, (_, fret) => {
            const note = name(open + fret + (p.actual ? s.capo : 0));
            const n = active.find((n) => n.string === i + 1 && n.fret === fret);
            return (
              <button
                title={"String " + (i + 1) + " · " + fret + " · " + note}
                key={fret}
                aria-pressed={!!n}
                data-mark={note === p.highlight}
                onClick={() =>
                  select(n ?? { bar: p.bar, string: i + 1, fret, tick: 0 })
                }
              >
                {n
                  ? label(s, n, p.actual)
                  : !fret || note === p.highlight
                    ? note
                    : i === 5
                      ? fret
                      : ""}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

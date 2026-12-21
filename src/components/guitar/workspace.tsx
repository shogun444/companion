"use client";
import { ConfirmActionModal } from "@/components/kit/confirm-modal";
import { fretInput, type FretPrefix } from "@/lib/guitar/fret-input";
import { useScoreHistory } from "./use-score-history";
import {
  type KeyboardEvent,
  useState,
  useRef,
  useCallback,
  useEffect,
} from "react";
import { FullscreenHtmlView } from "@/lib/components/fullscreen-html-view";
import { DarkSelectPicker } from "@/components/calendar/dark-pickers";
import {
  Pause,
  Play,
  Square,
  Repeat2,
  Undo2,
  Redo2,
  Plus,
  Minus,
  SlidersHorizontal,
  Guitar,
  Check,
} from "lucide-react";
import { ScoreShare } from "./share";
import { HarmonyCard } from "./harmony-card";
import { mutedText } from "@/components/kit/tokens";
import { Player } from "@/lib/guitar/audio";
import {
  controllers,
  passages,
  save,
  type Session,
} from "@/lib/guitar/session";
import {
  command,
  explain,
  label,
  replaceNote,
  setScoreSettings,
  tunings,
  type Note,
  type Practice,
  type Score,
} from "@/lib/guitar/music";
import { fromMidiSharps } from "@tonaljs/note";
import { ScoreView, cursor } from "./score";
import { Lessons } from "./lessons";
import { Editor, Fretboard } from "./editor";

export default function Workspace({
  initial,
  id,
  chat,
}: {
  initial: Session;
  id: string;
  chat: string;
}) {
  const [zoom, setZoom] = useState(100);
  const changes = useScoreHistory(chat + "/" + id, initial);
  const { s, history, persisted } = changes;
  const [tools, showTools] = useState(false);
  const prefix = useRef<FretPrefix | undefined>(undefined);
  const [p, practice] = useState(initial.practice);
  const [playing, setPlaying] = useState(false);
  const [tick, time] = useState<number>();
  const [active, light] = useState<Note[]>([]);
  const [editing, edit] = useState<Note>();
  const [error, fail] = useState("");
  const [saved, status] = useState("");
  const [player] = useState(() => new Player());
  const root = useRef<HTMLDivElement>(null);
  const offset = useRef(0);
  const current =
    tick === undefined ? p.bar : Math.floor(tick / (s.beats * 4)) + 1;
  const notes = s.notes.filter((n) => n.bar === current);
  const names = [
    ...new Set(
      notes.filter((n) => n.fret !== "x").map((n) => label(s, n, true)),
    ),
  ].join(" ");
  useEffect(() => () => player.dispose(), [player]);
  useEffect(() => {
    let live = true;
    save(chat + "/" + id, { score: persisted, practice: p }).then(
      () => {
        if (live) status("Saved on this device");
      },
      () => {
        if (live) status("Storage unavailable · changes are temporary");
      },
    );
    return () => {
      live = false;
    };
  }, [persisted, p, chat, id]);
  const stop = useCallback(() => {
    player.stop();
    setPlaying(false);
    time(undefined);
    light([]);
    offset.current = 0;
    root.current
      ?.querySelectorAll<HTMLElement>(".g-cursor")
      .forEach((el) => (el.style.display = "none"));
  }, [player]);
  const choose = useCallback(
    (bar: number, n?: Note) => {
      stop();
      practice((prev) => ({ ...prev, bar, end: bar }));
      edit(n);
      prefix.current = undefined;
      showTools(false);
      root.current?.focus({ preventScroll: true });
    },
    [stop],
  );
  function adjust(next: Partial<Practice>) {
    stop();
    practice({ ...p, ...next });
  }
  function update(next: Score) {
    stop();
    edit(undefined);
    prefix.current = undefined;
    changes.record(next);
  }
  function undo(redo = false) {
    stop();
    prefix.current = undefined;
    const restored = changes.restore(redo);
    if (restored && editing)
      edit(
        restored.notes.find(
          (n) =>
            n.bar === editing.bar &&
            n.string === editing.string &&
            n.tick === editing.tick,
        ),
      );
  }
  function changeNote(n?: Note, merge = false) {
    if (!editing) return;
    stop();
    prefix.current = undefined;
    const next = replaceNote(s, editing, n);
    changes.record(next, merge);
    const selected =
      n &&
      next.notes.find(
        (v) => v.bar === n.bar && v.string === n.string && v.tick === n.tick,
      );
    edit(selected);
    return selected;
  }
  function togglePlay() {
    if (playing) {
      player.stop();
      setPlaying(false);
    } else start();
  }
  function shortcut(e: KeyboardEvent<HTMLDivElement>) {
    if (
      changes.confirm ||
      e.nativeEvent.isComposing ||
      e.altKey ||
      e.defaultPrevented
    )
      return;
    const target = e.target as HTMLElement;
    if (
      target.closest(
        "input,textarea,select,[contenteditable=true],[role=listbox],[aria-expanded=true]",
      )
    )
      return;
    const key = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (key === "z" || key === "y") {
        e.preventDefault();
        undo(key === "y" || e.shiftKey);
      } else if (key === "s") {
        e.preventDefault();
        if (changes.dirty && !changes.busy) void changes.saveNow(p);
      }
      return;
    }
    if (
      key === " " &&
      (!target.closest("button") || target.closest(".g-fret,.g-index,.g-board"))
    ) {
      e.preventDefault();
      togglePlay();
      return;
    }
    if (!editing) return;
    const time = performance.now();
    const input = fretInput(key, e.code, editing, time, prefix.current);
    if (input) {
      e.preventDefault();
      const { fret, merge } = input;
      const changed =
        editing.fret !== fret || !s.notes.includes(editing) || !!editing.unsure;
      const note = changed
        ? changeNote({ ...editing, fret, unsure: false, palmMute: undefined }, merge)
        : editing;
      prefix.current =
        input.prefix && note
          ? { digit: input.prefix, time, note, changed }
          : undefined;
      return;
    }
    prefix.current = undefined;
    if (key === "delete" || key === "backspace") changeNote();
    else if (key === "x" || key === "m")
      changeNote({ ...editing, fret: "x", palmMute: key === "m", tie: false, harmonic: false });
    else if (key === "enter") showTools(!tools);
    else if (key === "escape") edit(undefined);
    else if (key.startsWith("arrow")) {
      const index = s.notes.indexOf(editing);
      const direction = key === "arrowleft" || key === "arrowup" ? -1 : 1;
      const next = s.notes[index + direction];
      if (next) {
        choose(next.bar, next);
        root.current
          ?.querySelector('[data-bar="' + next.bar + '"]')
          ?.scrollIntoView({ block: "nearest" });
      }
    } else return;
    e.preventDefault();
  }
  function start(settings = p, source = s, exact = false) {
    fail("");
    edit(undefined);
    setPlaying(true);
    const range = {
      ...settings,
      end:
        exact || settings.loop || settings.end !== settings.bar
          ? settings.end
          : source.bars,
    };
    const size = source.beats * 4;
    let last = -1,
      previous: HTMLElement | null = null,
      lit: Note[] = [];
    player
      .play(
        source,
        range,
        (at, held) => {
          offset.current = at - (settings.bar - 1) * size;
          if (last !== Math.floor(at)) {
            last = Math.floor(at);
            time(last);
            if (
              held.length !== lit.length ||
              held.some((v, i) => lit[i] !== v)
            ) {
              lit = held;
              light(held);
            }
          }
          const bar = root.current?.querySelector<HTMLElement>(
            '[data-bar="' + (Math.floor(at / size) + 1) + '"]',
          );
          const line = bar?.querySelector<HTMLElement>(".g-cursor");
          if (bar && line) {
            if (previous !== line) {
              if (previous) previous.style.display = "none";
              previous = line;
              line.style.display = "block";
              bar.scrollIntoView({ block: "nearest", inline: "nearest" });
            }
            const points = JSON.parse(bar.dataset.points || "[]");
            line.style.left =
              (points.length
                ? cursor(points, at % size)
                : ((at % size) / size) * 100) + "%";
          }
        },
        stop,
        offset.current,
      )
      .catch((e) => {
        stop();
        fail(e.message);
      });
  }
  useEffect(() => {
    passages.set(
      id,
      () =>
        "Current guitar practice measure. Give playing guidance using this data. " +
        JSON.stringify({
          measure: current,
          bpm: s.bpm,
          beats: s.beats,
          capo: s.capo,
          openStrings: s.tuning.map((value) => fromMidiSharps(value)),
          notes: notes.map((n) => ({
            string: n.string,
            fret: n.fret,
            sixteenth: n.tick + 1,
            sounding: label(s, n, true),
          })),
        }),
    );
    controllers.set(id, (text) => {
      const result = command(text, s, p);
      if (!result) return;
      if (!result.practice) return result.error;
      const next = result.practice;
      if (result.chord && !result.range)
        return explain(s, current, editing?.tick);
      const revised = result.score;
      if (revised !== s) update(revised);
      adjust(next);
      root.current
        ?.querySelector('[data-bar="' + next.bar + '"]')
        ?.scrollIntoView({ block: "nearest" });
      if (result.play) start(next, revised, result.range);
      if (result.chord) return explain(revised, next.bar);
      return (
        "Guitar Studio · " +
        (next.loop ? "Loop " : "Measure ") +
        next.bar +
        (next.end !== next.bar ? "–" + next.end : "") +
        " · " +
        next.speed +
        "% · " +
        revised.bpm +
        " BPM · " +
        next.mode +
        " · " +
        next.part +
        " · Capo " +
        revised.capo
      );
    });
    return () => {
      controllers.delete(id);
      passages.delete(id);
    };
  });
  function jump(bar: number) {
    choose(bar);
    root.current
      ?.querySelector('[data-bar="' + bar + '"]')
      ?.scrollIntoView({ block: "nearest" });
  }
  const selection = s.pages.find(
    (page) => page.start <= current && current <= page.end,
  );
  return (
    <FullscreenHtmlView
      title={s.title}
      height={680}
      onExpand={changes.enter}
      beforeExit={() => {
        if (changes.dirty) stop();
        return changes.beforeExit();
      }}
      onKeyDown={shortcut}
      actions={<ScoreShare s={s} id={id} actual={p.actual} fail={fail} />}
    >
      <ConfirmActionModal
        open={changes.confirm}
        title="Do you want to save changes?"
        description={
          changes.failed
            ? "Could not save on this device. Try again or press Escape to continue editing."
            : "Yes saves your score on this device. No discards your changes since the last save."
        }
        confirmLabel="Yes"
        cancelLabel="No"
        tone="primary"
        busy={changes.busy}
        onConfirm={() => {
          edit(undefined);
          void changes.decide("save", p);
        }}
        onCancel={() => {
          edit(undefined);
          void changes.decide("discard", p);
        }}
        onDismiss={() => void changes.decide("cancel", p)}
      />
      <div className="g-studio" ref={root} tabIndex={-1}>
        <div className="g-row g-transport">
          {changes.expanded && (
            <span aria-hidden className="g-playing" data-playing={playing} />
          )}
          <button
            className="g-action primary"
            title="Play or pause (Space)"
            onClick={togglePlay}
          >
            {playing ? (
              <Pause size={14} fill="currentColor" />
            ) : (
              <Play size={14} fill="currentColor" />
            )}
            {playing ? "Pause" : "Play"}
          </button>
          <button
            className="g-action icon-only"
            aria-label="Stop"
            title="Stop"
            onClick={stop}
          >
            <Square size={13} fill="currentColor" />
          </button>
          <DarkSelectPicker
            label="Playback speed"
            value={String(p.speed)}
            options={Array.from(
              new Set([25, 50, 75, 90, 100, 125, 150, 200, p.speed]),
            )
              .sort((a, b) => a - b)
              .map((v) => ({ value: String(v), label: v + "%" }))}
            onChange={(v) => adjust({ speed: +v })}
          />
          <DarkSelectPicker
            label="Tab labels"
            value={p.mode}
            options={["Frets", "Notes", "Both"].map((value) => ({
              value,
              label: value,
            }))}
            onChange={(v) => adjust({ mode: v as Practice["mode"] })}
          />
          <button
            className={"g-action" + (p.loop ? " primary" : "")}
            aria-pressed={p.loop}
            onClick={() => adjust({ loop: !p.loop })}
          >
            <Repeat2 size={16} />
            Loop
          </button>
          <button
            className={"g-action" + (p.board ? " primary" : "")}
            aria-pressed={p.board}
            onClick={() => practice({ ...p, board: !p.board })}
          >
            <Guitar size={16} />
            Fretboard
          </button>
          <div className="g-tools">
            <button
              className="g-action icon-only"
              disabled={!history.past.length}
              aria-label="Undo"
              title="Undo (Ctrl+Z)"
              onClick={() => undo()}
            >
              <Undo2 size={16} />
            </button>
            <button
              className="g-action icon-only"
              disabled={!history.future.length}
              aria-label="Redo"
              title="Redo (Ctrl+Shift+Z or Ctrl+Y)"
              onClick={() => undo(true)}
            >
              <Redo2 size={16} />
            </button>
          </div>
        </div>
        <div className="g-row g-range">
          <strong>
            Bar {current} / {s.bars}
          </strong>
          <label>
            From{" "}
            <input
              type="number"
              min={1}
              max={s.bars}
              key={p.bar}
              defaultValue={p.bar}
              onBlur={(e) => {
                const bar = +e.target.value;
                if (
                  bar !== p.bar &&
                  e.target.validity.valid &&
                  bar > 0 &&
                  bar <= s.bars
                ) {
                  choose(bar);
                  root.current
                    ?.querySelector('[data-bar="' + bar + '"]')
                    ?.scrollIntoView({ block: "nearest" });
                } else e.target.value = String(p.bar);
              }}
            />
          </label>
          <label>
            To{" "}
            <input
              key={p.end}
              type="number"
              min={p.bar}
              max={s.bars}
              defaultValue={p.end}
              onBlur={(e) => {
                if (e.target.validity.valid && e.target.value)
                  adjust({ end: +e.target.value });
                else e.target.value = String(p.end);
              }}
            />
          </label>
          <DarkSelectPicker
            label="Parts"
            value={p.part}
            options={["All", "Bass", "Melody"].map((value) => ({
              value,
              label: value,
            }))}
            onChange={(v) => adjust({ part: v as Practice["part"] })}
          />
          <button
            className="g-action"
            onClick={() => {
              for (let tick = 0; tick < s.beats * 4; tick++) {
                for (let string = 1; string <= 6; string++) {
                  if (notes.some((n) => n.tick === tick && n.string === string))
                    continue;
                  const n = { bar: current, string, tick, fret: 0 };
                  update(replaceNote(s, undefined, n));
                  choose(current, n);
                  showTools(true);
                  return;
                }
              }
              fail("This measure has no free positions.");
            }}
          >
            <Plus size={15} />
            Note
          </button>
          <span style={mutedText}>
            ♩ {s.bpm} BPM · Capo {s.capo} · {s.beats}/4
          </span>
          <div className="g-tools">
            <button
              className="g-action icon-only"
              title="Zoom out"
              aria-label="Zoom out"
              disabled={zoom <= 75}
              onClick={() => setZoom(zoom - 25)}
            >
              <Minus size={16} />
            </button>
            <button
              className="g-zoom"
              title="Reset zoom"
              onClick={() => setZoom(100)}
            >
              {zoom}%
            </button>
            <button
              className="g-action icon-only"
              title="Zoom in"
              aria-label="Zoom in"
              disabled={zoom >= 175}
              onClick={() => setZoom(zoom + 25)}
            >
              <Plus size={16} />
            </button>
          </div>
        </div>
        <details>
          <summary>
            <SlidersHorizontal size={14} /> Practice settings &amp; lessons
          </summary>
          <form
            className="g-row g-title"
            onSubmit={(e) => {
              e.preventDefault();
              const title = String(
                new FormData(e.currentTarget).get("title") || "",
              ).trim();
              if (title && title !== s.title) update({ ...s, title });
            }}
          >
            <label>
              Song title{" "}
              <input
                name="title"
                key={s.title}
                maxLength={120}
                required
                defaultValue={s.title}
              />
            </label>
            <button className="g-action" type="submit">
              <Check size={15} />
              Save title
            </button>
          </form>
          <div className="g-row">
            {(["bpm", "capo"] as const).map((key) => (
              <label key={key}>
                {key.toUpperCase()}{" "}
                <input
                  key={s[key]}
                  type="number"
                  min={key === "bpm" ? 25 : 0}
                  max={key === "bpm" ? 260 : 12}
                  defaultValue={s[key]}
                  onBlur={(e) => {
                    if (
                      e.target.value &&
                      e.target.validity.valid &&
                      +e.target.value !== s[key]
                    )
                      update(setScoreSettings(s, key === "bpm" ? +e.target.value : undefined, key === "capo" ? +e.target.value : undefined));
                    else e.target.value = String(s[key]);
                  }}
                />
              </label>
            ))}
            <DarkSelectPicker
              label="Tuning"
              value={
                Object.keys(tunings).find(
                  (k) => tunings[k].join() === s.tuning.join(),
                ) ?? "Custom"
              }
              options={["Custom", ...Object.keys(tunings)].map((value) => ({
                value,
                label: value,
              }))}
              onChange={(v) => {
                if (tunings[v]) update({ ...s, tuning: tunings[v] });
              }}
            />
            {s.tuning.map((value, i) => (
              <label key={i}>
                {fromMidiSharps(value)}{" "}
                <input
                  title={"Open MIDI pitch, string " + (i + 1)}
                  type="number"
                  min={24}
                  max={80}
                  key={value}
                  defaultValue={value}
                  onBlur={(e) => {
                    if (!e.target.validity.valid || !e.target.value) {
                      e.target.value = String(value);
                      return;
                    }
                    if (+e.target.value !== value)
                      update({
                        ...s,
                        tuning: s.tuning.map((v, j) =>
                          i === j ? +e.target.value : v,
                        ),
                      });
                  }}
                />
              </label>
            ))}
            <label>
              <input
                type="checkbox"
                checked={p.actual}
                onChange={() => practice({ ...p, actual: !p.actual })}
              />{" "}
              Sounding pitch
            </label>
          </div>
          <p>{explain(s, current, editing?.tick)}</p>
          <Lessons key={names} notes={names} />
        </details>
        {editing && tools && (
          <Editor
            key={editing.bar + "-" + editing.tick + "-" + editing.string}
            s={s}
            n={editing}
            cancel={() => {
              showTools(false);
              root.current?.focus({ preventScroll: true });
            }}
            commit={changeNote}
          />
        )}
        {error && <span role="alert">{error}</span>}
        <div className="g-insights">
          {p.board && (
            <Fretboard
              s={s}
              p={p}
              active={tick === undefined ? notes : active}
              select={(n) => choose(n.bar, n)}
            />
          )}
          <HarmonyCard
            s={s}
            current={current}
            actual={p.actual}
            active={tick === undefined ? [] : active}
            choose={jump}
          />
        </div>
        <div className="g-scroll">
          <div className="g-zoom-layer" style={{ zoom: zoom / 100 }}>
            <ScoreView
              editing={editing}
              s={s}
              p={p}
              current={current}
              choose={choose}
            />
          </div>
        </div>
        <div style={mutedText} className="g-row">
          {editing && !tools ? (
            <>
              <strong>
                String {editing.string} · Fret {editing.fret}
              </strong>
              <small>Type 0–24 · Arrows move · X mutes · Delete removes</small>
              <button
                className="g-action"
                title="Enter"
                onClick={() => showTools(true)}
              >
                Note tools
              </button>
            </>
          ) : (
            <>
              Page {selection?.page} · Estimated rhythm
              {s.assumed.length ? " · Check " + s.assumed.join(", ") : ""}
              {s.review.length > 0 && (
                <button
                  className="g-action"
                  onClick={() => {
                    const bar =
                      s.review.find((v) => v > current) ?? s.review[0];
                    choose(bar);
                    root.current
                      ?.querySelector('[data-bar="' + bar + '"]')
                      ?.scrollIntoView({ block: "nearest" });
                  }}
                >
                  Review {s.review.length} bars ↗
                </button>
              )}
              {s.skipped.length > 0 && (
                <strong>Skipped pages {s.skipped.join(", ")}</strong>
              )}
            </>
          )}
          <span>
            {changes.failed
              ? "Unable to save changes"
              : changes.dirty
                ? "Unsaved changes"
                : saved}
          </span>
        </div>
      </div>
    </FullscreenHtmlView>
  );
}

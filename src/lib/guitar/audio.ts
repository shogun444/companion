import { timeline, type Practice, type Score, type Note } from "./music.ts";
const samples = [
  36, 39, 42, 45, 48, 51, 54, 57, 60, 63, 66, 69, 72, 75, 78, 81, 84, 87, 90,
  93, 100,
];
const nearest = (pitch: number) =>
  samples.reduce((a, b) =>
    Math.abs(a - pitch) <= Math.abs(b - pitch) ? a : b,
  );
export class Player {
  private context?: AudioContext;
  private cache = new Map<number, AudioBuffer>();
  private generation = 0;
  private bus?: GainNode;
  private frame = 0;
  private timer = 0;
  stop() {
    ++this.generation;
    cancelAnimationFrame(this.frame);
    clearTimeout(this.timer);
    this.bus?.disconnect();
  }
  dispose() {
    this.stop();
    void this.context?.close();
    this.context = undefined;
  }
  async play(
    s: Score,
    p: Practice,
    update: (tick: number, active: Note[]) => void,
    done: () => void,
    offset = 0,
  ) {
    this.stop();
    const generation = this.generation;
    const ctx = (this.context ??= new AudioContext());
    await ctx.resume();
    const events = timeline(s, p);
    const keys = new Set(
      events.map((e) => (e.value === null ? -1 : nearest(e.value))),
    );
    await Promise.all(
      Array.from(keys, async (key) => {
        if (this.cache.has(key)) return;
        if (key < 0) {
          const noise = ctx.createBuffer(
            1,
            Math.floor(ctx.sampleRate * 0.09),
            ctx.sampleRate,
          );
          const data = noise.getChannelData(0);
          for (let i = 0; i < data.length; i++)
            data[i] =
              (Math.random() * 2 - 1) * Math.exp((-7 * i) / data.length);
          this.cache.set(key, noise);
        } else {
          const response = await fetch("/guitar/" + key + ".mp3");
          if (!response.ok) throw Error("Guitar sample unavailable.");
          this.cache.set(
            key,
            await ctx.decodeAudioData(await response.arrayBuffer()),
          );
        }
      }),
    );
    if (this.generation !== generation) return;
    const bus = (this.bus = ctx.createGain());
    bus.gain.value = 0.6;
    bus.connect(ctx.destination);
    const step = ((15 / s.bpm) * 100) / p.speed;
    const first = (p.bar - 1) * s.beats * 4;
    const length = (p.end - p.bar + 1) * s.beats * 4;
    const origin = ctx.currentTime + 0.05 - offset * step;
    let cycle = 0,
      index = 0;
    function schedule(cache: Map<number, AudioBuffer>) {
      while (events.length) {
        const event = events[index];
        const tick = event.start - first + cycle * length;
        const when = origin + Math.max(offset, tick) * step;
        if (when > ctx.currentTime + 0.18) return;
        const palm = event.note.palmMute && event.note.fret === "x";
        const end = Math.min(
          origin + (event.end - first + cycle * length) * step,
          palm ? when + 0.1 : Infinity,
        );
        if (end > Math.max(when, ctx.currentTime)) {
          const source = ctx.createBufferSource(),
            gain = ctx.createGain();
          const key = event.value === null ? -1 : nearest(event.value);
          source.buffer = cache.get(key)!;
          if (event.value !== null)
            source.playbackRate.value = 2 ** ((event.value - key) / 12);
          if (palm) {
            const filter = ctx.createBiquadFilter();
            filter.type = "lowpass";
            filter.frequency.value = 1400;
            source.connect(filter).connect(gain);
            gain.gain.setValueAtTime(0.9, when);
            gain.gain.exponentialRampToValueAtTime(0.01, when + (end - when) * 0.9);
          } else {
            source.connect(gain);
            gain.gain.setValueAtTime(
              event.value === null ? 0.45 : 1,
              Math.max(when, end - 0.035),
            );
          }
          gain.connect(bus);
          gain.gain.linearRampToValueAtTime(0, end);
          source.start(when);
          source.stop(end);
        }
        if (++index === events.length) {
          if (!p.loop) return;
          cycle++;
          index = 0;
        }
      }
    }
    const pump = () => {
      if (index === events.length) return;
      schedule(this.cache);
      if (index < events.length) this.timer = window.setTimeout(pump, 45);
    };
    const draw = () => {
      const elapsed = Math.max(0, (ctx.currentTime - origin) / step);
      if (elapsed >= length && !p.loop) {
        this.stop();
        done();
        return;
      }
      const tick = first + (elapsed % length);
      update(
        tick,
        events
          .filter((e) => e.start <= tick && tick < e.end)
          .map((e) => e.note),
      );
      this.frame = requestAnimationFrame(draw);
    };
    pump();
    draw();
  }
}

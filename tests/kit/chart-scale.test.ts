// Pure chart helpers: nice ticks, linear scale, heatmap bucketing, label truncation.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  formatTick,
  heatmapLevel,
  linearScale,
  niceStep,
  niceTicks,
  truncateLabel,
} from "../../src/components/kit/chart-math.ts";

test("niceStep rounds to 1, 2, 2.5, 5, 10 multiples", () => {
  assert.equal(niceStep(0.7), 1);
  assert.equal(niceStep(1.6), 2);
  assert.equal(niceStep(2.3), 2.5);
  assert.equal(niceStep(37), 50);
  assert.equal(niceStep(0.031), 0.05);
  assert.equal(niceStep(0), 1);
  assert.equal(niceStep(Number.NaN), 1);
});

test("niceTicks covers the data with about five round ticks", () => {
  const t = niceTicks(0, 87);
  assert.deepEqual(t.ticks, [0, 25, 50, 75, 100]);
  assert.equal(t.min, 0);
  assert.equal(t.max, 100);
});

test("niceTicks handles negatives, decimals, and reversed input", () => {
  const t = niceTicks(12, -30);
  assert.ok(t.min <= -30 && t.max >= 12);
  assert.ok(t.ticks.includes(0));
  const d = niceTicks(0.1, 0.7);
  assert.deepEqual(d.ticks, [0, 0.2, 0.4, 0.6, 0.8]);
});

test("niceTicks gives a non-empty domain for a single value or bad input", () => {
  for (const [lo, hi] of [
    [5, 5],
    [0, 0],
    [-3, -3],
    [Number.NaN, Number.POSITIVE_INFINITY],
  ]) {
    const t = niceTicks(lo, hi);
    assert.ok(t.max > t.min, `${lo},${hi}`);
    assert.ok(t.ticks.length >= 2);
    if (Number.isFinite(lo)) assert.ok(t.min <= lo && t.max >= lo);
  }
});

test("niceTicks property: domain contains inputs, ticks ascend evenly", () => {
  let seed = 7;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let i = 0; i < 500; i++) {
    const scale = Math.pow(10, Math.floor(rand() * 8) - 3);
    const a = (rand() - 0.5) * 2 * scale;
    const b = (rand() - 0.5) * 2 * scale;
    const t = niceTicks(a, b);
    assert.ok(t.min <= Math.min(a, b) + 1e-9 && t.max >= Math.max(a, b) - 1e-9, `${a},${b}`);
    assert.ok(t.ticks.length >= 2 && t.ticks.length <= 12, `count ${t.ticks.length}`);
    for (let j = 1; j < t.ticks.length; j++) {
      assert.ok(Math.abs(t.ticks[j] - t.ticks[j - 1] - t.step) < t.step * 1e-6);
    }
  }
});

test("linearScale maps domain to range and handles zero width", () => {
  const y = linearScale(0, 100, 200, 0);
  assert.equal(y(0), 200);
  assert.equal(y(100), 0);
  assert.equal(y(25), 150);
  assert.equal(linearScale(3, 3, 10, 30)(3), 20);
});

test("heatmapLevel buckets counts into levels with 0 reserved for none", () => {
  assert.equal(heatmapLevel(0, 10), 0);
  assert.equal(heatmapLevel(-2, 10), 0);
  assert.equal(heatmapLevel(5, 0), 0);
  assert.equal(heatmapLevel(1, 10), 1);
  assert.equal(heatmapLevel(10, 10), 4);
  assert.equal(heatmapLevel(20, 10), 4);
  assert.equal(heatmapLevel(5, 10), 2);
  for (let c = 1; c <= 40; c++) {
    const l = heatmapLevel(c, 40);
    assert.ok(l >= 1 && l <= 4);
    assert.ok(l >= heatmapLevel(c - 1, 40), "monotonic");
  }
  assert.equal(heatmapLevel(3, 3, 3), 2);
});

test("truncateLabel shortens with an ellipsis and keeps short labels", () => {
  assert.equal(truncateLabel("Short", 10), "Short");
  assert.equal(truncateLabel("A very long repository name", 10), "A very lo…");
  assert.equal(Array.from(truncateLabel("A very long repository name", 10)).length, 10);
  assert.equal(truncateLabel("🙂🙂🙂🙂🙂", 3), "🙂🙂…");
  assert.equal(truncateLabel("", 5), "");
});

test("formatTick compacts large numbers", () => {
  assert.equal(formatTick(0), "0");
  assert.equal(formatTick(1200), "1.2k");
  assert.equal(formatTick(3_400_000), "3.4M");
  assert.equal(formatTick(-2500), "-2.5k");
  assert.equal(formatTick(0.25), "0.25");
});

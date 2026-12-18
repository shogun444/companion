// Commit graph lane layout: real parents only, newest first, merges get two edges.
import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutCommitGraph } from "../../src/components/github/commit-graph-layout.ts";

const oid = (n: number) => n.toString(16).padStart(40, "0");

test("linear history stays in one lane, newest first, with an external stub for the base parent", () => {
  const base = oid(99);
  const commits = [
    { oid: oid(1), parents: [base] },
    { oid: oid(2), parents: [oid(1)] },
    { oid: oid(3), parents: [oid(2)] },
  ];
  const g = layoutCommitGraph(commits);
  assert.deepEqual(g.rows.map((r) => r.commit.oid), [oid(3), oid(2), oid(1)]);
  assert.ok(g.rows.every((r) => r.lane === 0));
  assert.equal(g.laneCount, 1);
  assert.deepEqual(g.edges, [
    { fromRow: 0, fromLane: 0, toRow: 1, toLane: 0 },
    { fromRow: 1, fromLane: 0, toRow: 2, toLane: 0 },
    { fromRow: 2, fromLane: 0, toRow: null, toLane: 0 },
  ]);
});

test("a merge commit has two edges and the second parent gets its own lane", () => {
  // 1 <- 2 (main line), 1 <- 3 (side), merge 4 = [2, 3]
  const commits = [
    { oid: oid(1), parents: [] },
    { oid: oid(2), parents: [oid(1)] },
    { oid: oid(3), parents: [oid(1)] },
    { oid: oid(4), parents: [oid(2), oid(3)] },
  ];
  const g = layoutCommitGraph(commits);
  const merge = g.rows.find((r) => r.commit.oid === oid(4));
  assert.ok(merge?.isMerge);
  const mergeEdges = g.edges.filter((e) => e.fromRow === merge.row);
  assert.equal(mergeEdges.length, 2);
  assert.notEqual(mergeEdges[0].toLane, mergeEdges[1].toLane);
  assert.equal(g.laneCount, 2);
  // The shared root collapses back to a single node.
  assert.equal(g.rows.filter((r) => r.commit.oid === oid(1)).length, 1);
});

test("every edge points to a real parent and down the graph (random histories)", () => {
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  for (let run = 0; run < 200; run += 1) {
    const n = 1 + Math.floor(rand() * 30);
    const commits: { oid: string; parents: string[] }[] = [];
    for (let i = 0; i < n; i += 1) {
      const parents: string[] = [];
      if (i > 0) parents.push(commits[Math.floor(rand() * i)].oid);
      else parents.push(oid(5000 + run));
      if (i > 1 && rand() < 0.25) parents.push(commits[Math.floor(rand() * i)].oid);
      commits.push({ oid: oid(run * 100 + i + 1), parents: [...new Set(parents)] });
    }
    const g = layoutCommitGraph(commits);
    assert.equal(g.rows.length, n);
    const byRow = new Map(g.rows.map((r) => [r.row, r]));
    const parentEdges = g.rows.reduce((sum, r) => sum + r.commit.parents.length, 0);
    assert.equal(g.edges.length, parentEdges);
    for (const e of g.edges) {
      assert.ok(e.toLane < g.laneCount);
      if (e.toRow === null) continue;
      assert.ok(e.toRow > e.fromRow);
      const child = byRow.get(e.fromRow);
      const parent = byRow.get(e.toRow);
      assert.ok(child && parent && child.commit.parents.includes(parent.commit.oid));
      assert.equal(parent.lane, e.toLane);
    }
  }
});

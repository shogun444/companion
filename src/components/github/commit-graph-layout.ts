// Pure lane layout for a PR commit graph. No React, so `node --test` can load it.
//
// Rows are newest first (GitHub returns PR commits oldest first). Each commit
// keeps the lane reserved by its first child; its first parent continues in
// the same lane and extra parents (merge commits) reserve a free lane. Edges
// use only the real `parents` list. Parents outside the PR (the branch point
// on the base branch) become `external` stubs.

export interface GraphCommitInput {
  oid: string;
  parents: string[];
}

export interface GraphRow<T extends GraphCommitInput> {
  commit: T;
  row: number;
  lane: number;
  isMerge: boolean;
}

export interface GraphEdge {
  fromRow: number;
  fromLane: number;
  /** Null for a parent outside the PR commit list. */
  toRow: number | null;
  toLane: number;
}

export interface GraphLayout<T extends GraphCommitInput> {
  rows: GraphRow<T>[];
  edges: GraphEdge[];
  laneCount: number;
}

export function layoutCommitGraph<T extends GraphCommitInput>(commits: readonly T[]): GraphLayout<T> {
  const seen = new Set<string>();
  const ordered: T[] = [];
  for (let i = commits.length - 1; i >= 0; i -= 1) {
    const c = commits[i];
    if (!c || typeof c.oid !== "string" || seen.has(c.oid)) continue;
    seen.add(c.oid);
    ordered.push(c);
  }

  const lanes: (string | null)[] = [];
  const rows: GraphRow<T>[] = [];
  const pos = new Map<string, { row: number; lane: number }>();
  let laneCount = 0;

  const freeLane = () => {
    const i = lanes.indexOf(null);
    if (i !== -1) return i;
    lanes.push(null);
    return lanes.length - 1;
  };

  ordered.forEach((commit, row) => {
    let lane = lanes.indexOf(commit.oid);
    if (lane === -1) lane = freeLane();
    for (let i = 0; i < lanes.length; i += 1) if (lanes[i] === commit.oid) lanes[i] = null;
    pos.set(commit.oid, { row, lane });
    const parents = Array.isArray(commit.parents) ? commit.parents : [];
    const inside = parents.filter((p) => seen.has(p) && !pos.has(p));
    lanes[lane] = inside[0] ?? null;
    for (const p of inside.slice(1)) {
      if (!lanes.includes(p)) lanes[freeLane()] = p;
    }
    rows.push({ commit, row, lane, isMerge: parents.length >= 2 });
    laneCount = Math.max(laneCount, lane + 1, lanes.length);
  });

  const edges: GraphEdge[] = [];
  for (const r of rows) {
    const parents = Array.isArray(r.commit.parents) ? r.commit.parents : [];
    parents.forEach((p, i) => {
      const to = pos.get(p);
      if (to && to.row > r.row) edges.push({ fromRow: r.row, fromLane: r.lane, toRow: to.row, toLane: to.lane });
      else if (!to) edges.push({ fromRow: r.row, fromLane: r.lane, toRow: null, toLane: i === 0 ? r.lane : r.lane + 1 });
    });
  }
  for (const e of edges) laneCount = Math.max(laneCount, e.toLane + 1);
  // Trailing empty lanes do not need width.
  while (laneCount > 1 && !rows.some((r) => r.lane === laneCount - 1) && !edges.some((e) => e.toLane === laneCount - 1)) {
    laneCount -= 1;
  }
  return { rows, edges, laneCount: Math.max(1, laneCount) };
}

"use client";

// Inline-SVG commit graph for one PR. Nodes and edges come only from
// `commitGraph.nodes` and their real `parents`.

import { color } from "@/components/kit/tokens";
import type { CommitNode } from "@/lib/github/mappers";
import { layoutCommitGraph } from "./commit-graph-layout";
import { Note, Pill, ellipsis, formatDate } from "./shared";

export interface CommitGraphProps {
  nodes: CommitNode[];
  head: string | null;
  base: string | null;
  headRefName?: string;
  baseRefName?: string;
}

/** GitHub's PR commits query returns at most this many commits. */
export const COMMIT_LIMIT = 100;
const ROW = 28;
const LANE = 14;
const PAD = 10;
const LANE_COLORS = ["#2563eb", "#7c3aed", "#0d9488", "#d97706", "#db2777", "#64748b"];

const laneX = (lane: number) => PAD + lane * LANE;
const rowY = (row: number) => ROW / 2 + row * ROW;

export function CommitGraph({ nodes, head, base, headRefName, baseRefName }: CommitGraphProps) {
  const list = Array.isArray(nodes) ? nodes : [];
  if (list.length === 0) return <Note>No commits returned for this pull request.</Note>;
  const { rows, edges, laneCount } = layoutCommitGraph(list);
  const width = PAD * 2 + (laneCount - 1) * LANE;
  const height = rows.length * ROW + ROW / 2;

  return (
    <div style={{ display: "grid", gap: 6, minWidth: 0 }}>
      <div style={{ display: "flex", minWidth: 0 }}>
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Commit graph, ${rows.length} commits`} style={{ flexShrink: 0 }}>
          {edges.map((e, i) => {
            const x1 = laneX(e.fromLane);
            const y1 = rowY(e.fromRow);
            const x2 = laneX(e.toLane);
            const stroke = LANE_COLORS[e.toLane % LANE_COLORS.length];
            if (e.toRow === null) {
              // Parent outside the PR: short dashed stub.
              const y2 = y1 + ROW * 0.75;
              return <path key={i} d={`M${x1} ${y1} L${x2} ${y2}`} stroke={stroke} strokeWidth={1.5} strokeDasharray="3 3" fill="none" />;
            }
            const y2 = rowY(e.toRow);
            const d =
              x1 === x2
                ? `M${x1} ${y1} L${x2} ${y2}`
                : `M${x1} ${y1} C${x1} ${y1 + ROW / 2}, ${x2} ${y1 + ROW / 2}, ${x2} ${y1 + ROW} L${x2} ${y2}`;
            return <path key={i} d={d} stroke={stroke} strokeWidth={1.5} fill="none" />;
          })}
          {rows.map((r) => (
            <circle
              key={r.commit.oid}
              cx={laneX(r.lane)}
              cy={rowY(r.row)}
              r={r.isMerge ? 4.5 : 3.5}
              fill={r.isMerge ? "#ffffff" : LANE_COLORS[r.lane % LANE_COLORS.length]}
              stroke={LANE_COLORS[r.lane % LANE_COLORS.length]}
              strokeWidth={r.isMerge ? 2 : 1}
            />
          ))}
        </svg>
        <ol style={{ listStyle: "none", margin: 0, padding: 0, minWidth: 0, flex: 1 }}>
          {rows.map((r) => (
            <li key={r.commit.oid} style={{ height: ROW, display: "flex", alignItems: "center", gap: 8, minWidth: 0, fontSize: 12.5 }}>
              {r.commit.url ? (
                <a href={r.commit.url} target="_blank" rel="noopener noreferrer nofollow" title={r.commit.oid} style={{ fontFamily: "ui-monospace, monospace", color: color.link, flexShrink: 0 }}>
                  {r.commit.short}
                </a>
              ) : (
                <span style={{ fontFamily: "ui-monospace, monospace", flexShrink: 0 }}>{r.commit.short}</span>
              )}
              {r.commit.oid === head && <Pill label={headRefName ? `head · ${headRefName}` : "head"} tone="info" />}
              {r.commit.oid === base && <Pill label={baseRefName ? `base · ${baseRefName}` : "base"} tone="neutral" />}
              {r.isMerge && <Pill label="merge" tone="neutral" />}
              <span style={{ minWidth: 0, flex: 1, ...ellipsis }} title={r.commit.message}>
                {r.commit.message || "(no message)"}
              </span>
              <span style={{ color: color.subtle, fontSize: 11.5, whiteSpace: "nowrap" }}>{formatDate(r.commit.date)}</span>
            </li>
          ))}
        </ol>
      </div>
      {base && !rows.some((r) => r.commit.oid === base) && (
        <Note>
          Base{baseRefName ? ` ${baseRefName}` : ""} is at {base.slice(0, 7)}. Dashed lines lead to parents outside this PR.
        </Note>
      )}
      {list.length >= COMMIT_LIMIT && <Note>Showing the first {COMMIT_LIMIT} commits; GitHub returns no more for this view.</Note>}
    </div>
  );
}

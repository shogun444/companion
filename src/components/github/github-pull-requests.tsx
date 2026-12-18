"use client";

// The user's authored pull requests for one year (Requirement 15.8). Counts,
// states, and dates come from /api/github/pull-requests; nothing is sent to the AI.

import { useState } from "react";
import { EmptyState, EvidenceLink, MetricRow } from "@/components/kit";
import { color, pillButton } from "@/components/kit/tokens";
import type { PrCounts, PrSummary } from "@/lib/github/mappers";
import {
  Answer,
  GithubHeader,
  GithubStateView,
  Note,
  Pill,
  ScopeLabel,
  ellipsis,
  formatDate,
  listCard,
  openPrDrawer,
  prStatePill,
  rowButton,
} from "./shared";
import { githubPath, normalizeScope, normalizeYear, useGithub, useGithubContext, type GithubScopeProps } from "./use-github";

export type PrFilter = "all" | "merged" | "open" | "closed";

export interface GithubPullRequestsProps extends GithubScopeProps {
  year?: number;
  state?: PrFilter;
}

interface PullRequestsResponse {
  year: number;
  login: string;
  scope?: "connected" | "public";
  label?: string;
  detailed?: boolean;
  total: number;
  issueCount: number;
  counts: Omit<PrCounts, "total">;
  prs: PrSummary[];
  partial: boolean;
  sourceUrl: string;
}

const FILTERS: { id: PrFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "merged", label: "Merged" },
  { id: "open", label: "Open" },
  { id: "closed", label: "Closed unmerged" },
];

const MAX_ROWS = 25;

/** Same rules as the server filter in routes-core. */
export function matchesFilter(pr: PrSummary, filter: PrFilter): boolean {
  if (filter === "all") return true;
  if (filter === "merged") return pr.merged;
  if (filter === "open") return pr.state === "OPEN";
  return !pr.merged && pr.state === "CLOSED";
}

function isFilter(value: unknown): value is PrFilter {
  return value === "all" || value === "merged" || value === "open" || value === "closed";
}

function PrRow({ pr, first, detailed }: { pr: PrSummary; first: boolean; detailed: boolean }) {
  const pill = prStatePill(pr);
  const [owner, repo] = pr.repository.nameWithOwner.split("/");
  const when = pr.merged && pr.mergedAt ? `merged ${formatDate(pr.mergedAt)}` : `opened ${formatDate(pr.createdAt)}`;
  return (
    <button
      type="button"
      title="Open pull request details"
      onClick={() => openPrDrawer(owner, repo, pr.number)}
      className="oui-row"
      style={{
        ...rowButton,
        gridTemplateColumns: "minmax(0, 1fr) auto",
        columnGap: 12,
        rowGap: 2,
        borderTop: first ? "none" : `1px solid ${color.divider}`,
      }}
    >
      <span style={{ fontSize: 13, fontWeight: 600, ...ellipsis }}>{pr.title}</span>
      <Pill label={pill.label} tone={pill.tone} />
      <span style={{ fontSize: 12, color: color.muted, ...ellipsis }}>
        {pr.repository.nameWithOwner}#{pr.number} · {when}
      </span>
      <span style={{ fontSize: 12, color: color.subtle, whiteSpace: "nowrap", textAlign: "right" }}>
        {detailed ? `${pr.reviewCount} ${pr.reviewCount === 1 ? "review" : "reviews"}` : ""}
      </span>
      {(pr.mergeable === "CONFLICTING" || pr.reviewDecision === "CHANGES_REQUESTED") && (
        <span style={{ display: "flex", gap: 6, gridColumn: "1 / 3" }}>
          {pr.mergeable === "CONFLICTING" && <Pill label="Merge conflicts" tone="danger" />}
          {pr.reviewDecision === "CHANGES_REQUESTED" && <Pill label="Changes requested" tone="warning" />}
        </span>
      )}
    </button>
  );
}

export function GithubPullRequests({ year, state: initial, owner, repo, login }: GithubPullRequestsProps) {
  const y = normalizeYear(year);
  const scope = normalizeScope({ owner, repo, login });
  const [filter, setFilter] = useState<PrFilter>(isFilter(initial) ? initial : "all");
  const [showAll, setShowAll] = useState(false);
  // state=all so the chips can show every count; the server applies owner/repo/login.
  const { state, retry } = useGithub<PullRequestsResponse>(
    githubPath("pull-requests", { year: y, state: "all", owner: scope.owner, repo: scope.repo, login: scope.login }),
  );
  // "Open this PR" can target the only PR this view shows.
  const shownPrs = state.kind === "ok" && Array.isArray(state.data.prs) ? state.data.prs.filter((pr) => matchesFilter(pr, filter)) : [];
  const sole = shownPrs.length === 1 ? shownPrs[0] : null;
  const [soleOwner, soleRepo] = sole ? sole.repository.nameWithOwner.split("/") : [];
  useGithubContext(
    { ...scope, year: y, state: filter },
    sole && soleOwner && soleRepo ? { owner: soleOwner, repo: soleRepo, number: sole.number } : null,
  );
  const fallback = GithubStateView({ state, retry, label: "Loading pull requests" });
  if (state.kind !== "ok") return fallback;

  const d = state.data;
  const prs = Array.isArray(d.prs) ? d.prs : [];
  const c = d.counts;
  const filtered = prs.filter((pr) => matchesFilter(pr, filter));
  const shown = showAll ? filtered : filtered.slice(0, MAX_ROWS);
  const countFor = (f: PrFilter) => prs.filter((pr) => matchesFilter(pr, f)).length;
  const where = d.label ? ` ${d.label}` : "";
  // Compact for owner/repo scopes and for public REST data, which has no conflict/review fields.
  const compact = Boolean(d.label) || d.detailed === false;

  return (
    <div style={{ display: "grid", gap: compact ? 10 : 12, minWidth: 0 }}>
      <GithubHeader title={`GitHub · ${d.login}${where} · ${d.year} pull requests`} href={d.sourceUrl} linkLabel="Search on GitHub" />
      <ScopeLabel scope={d.scope} login={d.login} />
      <Answer>
        {c.merged.toLocaleString()} merged of {d.total.toLocaleString()} PRs{where} in {d.year}
      </Answer>
      <MetricRow
        minWidth={compact ? 100 : 110}
        items={
          compact
            ? [
                { label: "Merged", value: c.merged },
                { label: "Open", value: c.open },
                { label: "Closed unmerged", value: c.closedUnmerged },
              ]
            : [
                { label: "Merged", value: c.merged },
                { label: "Open", value: c.open },
                { label: "Closed unmerged", value: c.closedUnmerged },
                { label: "Merge conflicts", value: c.conflicts, sublabel: "mergeable = CONFLICTING" },
                { label: "Changes requested", value: c.changesRequested, sublabel: "latest review decision" },
              ]
        }
      />
      {d.partial && (
        <Note>
          Partial: GitHub found {d.issueCount.toLocaleString()} PRs; {d.total.toLocaleString()} were loaded and counted.
        </Note>
      )}

      <div role="group" aria-label="Filter by state" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            className="oui-press"
            onClick={() => {
              setFilter(f.id);
              setShowAll(false);
            }}
            style={{ ...pillButton(filter === f.id), padding: "4px 10px", fontSize: 12 }}
          >
            {f.label} {countFor(f.id)}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No pull requests"
          description={`No ${filter === "all" ? "" : `${filter} `}PRs by ${d.login}${where} in ${d.year}.`}
        />
      ) : (
        <div style={listCard}>
          {shown.map((pr, i) => (
            <PrRow key={pr.id} pr={pr} first={i === 0} detailed={d.detailed !== false} />
          ))}
        </div>
      )}
      {filtered.length > MAX_ROWS && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="oui-press"
          style={{ justifySelf: "start", border: "none", background: "transparent", padding: 0, fontSize: 12.5, fontWeight: 600, cursor: "pointer", textDecoration: "underline" }}
        >
          {showAll ? `Show first ${MAX_ROWS}` : `Show all ${filtered.length}`}
        </button>
      )}
      <div>
        <EvidenceLink href={d.sourceUrl} label={`Authored PRs${where} ${d.year} on GitHub`} />
      </div>
    </div>
  );
}

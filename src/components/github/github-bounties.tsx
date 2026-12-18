"use client";

// Bounty evidence per PR (Requirement 15.10). Labels and bot comments are only
// signals; no award, payout, amount, or total is ever shown. Data comes from
// /api/github/bounties; nothing is sent to the AI.

import { EmptyState, EvidenceLink } from "@/components/kit";
import { color } from "@/components/kit/tokens";
import type { BountyEvidence, BountyEvidenceStatus } from "@/lib/github/bounties";
import { Answer, GithubHeader, GithubStateView, Note, Pill, ScopeLabel, listCard, type PillTone } from "./shared";
import { githubPath, normalizeScope, normalizeYear, useGithub, useGithubContext, type GithubScopeProps } from "./use-github";

export interface GithubBountiesProps extends GithubScopeProps {
  year?: number;
}

interface BountiesResponse {
  year: number;
  login: string;
  scope?: "connected" | "public";
  label?: string;
  evidence: BountyEvidence[];
  note: string;
  analyzedPrs: number;
  totalPrs: number;
  partial: boolean;
  rateLimited: boolean;
  sourceUrl: string;
}

const STATUS: Record<BountyEvidenceStatus, { label: string; tone: PillTone; order: number }> = {
  bounty_label_only: { label: "Bounty label only", tone: "warning", order: 0 },
  contribution_verified: { label: "Contribution verified", tone: "info", order: 1 },
  award_unverified: { label: "Not merged", tone: "neutral", order: 2 },
};

function prLabel(url: string): string {
  const m = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/.exec(url);
  return m ? `${m[1]}/${m[2]}#${m[3]}` : url;
}

function signalLabel(signal: string): string {
  if (signal.startsWith("label:")) return `label “${signal.slice(6)}”`;
  if (signal.startsWith("bot:")) return `comment by ${signal.slice(4)}`;
  return signal;
}

export function GithubBounties({ year, owner, repo, login }: GithubBountiesProps) {
  const y = normalizeYear(year);
  const scope = normalizeScope({ owner, repo, login });
  const { state, retry } = useGithub<BountiesResponse>(
    githubPath("bounties", { year: y, owner: scope.owner, repo: scope.repo, login: scope.login }),
  );
  useGithubContext({ ...scope, year: y });
  const fallback = GithubStateView({ state, retry, label: "Loading bounty evidence" });
  if (state.kind !== "ok") return fallback;

  const d = state.data;
  const evidence = (Array.isArray(d.evidence) ? d.evidence : [])
    .filter((e) => STATUS[e.status])
    .sort((a, b) => STATUS[a.status].order - STATUS[b.status].order);
  const labelled = evidence.filter((e) => e.status === "bounty_label_only").length;

  return (
    <div style={{ display: "grid", gap: 12, minWidth: 0 }}>
      <GithubHeader
        title={`GitHub · ${d.login}${d.label ? ` ${d.label}` : ""} · ${d.year} bounty evidence`}
        href={d.sourceUrl}
        linkLabel="PRs on GitHub"
      />
      <ScopeLabel scope={d.scope} login={d.login} />
      <Answer>
        {labelled} of {d.analyzedPrs} recent PRs have a bounty label or bounty-bot comment
      </Answer>
      <div
        role="note"
        style={{
          border: `1px solid ${color.divider}`,
          background: "rgba(17, 17, 17, 0.035)",
          borderRadius: 12,
          padding: "10px 14px",
          fontSize: 13,
          color: color.text,
          lineHeight: 1.5,
        }}
      >
        {d.note}
      </div>
      {d.partial && (
        <Note>
          Partial: checked the {d.analyzedPrs} most recent of {d.totalPrs} PRs
          {d.rateLimited ? "; stopped early because of the GitHub rate limit" : ""}.
        </Note>
      )}

      {evidence.length === 0 ? (
        <EmptyState title="No pull requests checked" description={`No authored PRs found in ${d.year}.`} />
      ) : (
        <div style={listCard}>
          {evidence.map((e, i) => {
            const s = STATUS[e.status];
            return (
              <div
                key={e.prUrl}
                className="oui-row"
                style={{
                  display: "flex",
                  alignItems: "baseline",
                  gap: 10,
                  flexWrap: "wrap",
                  padding: "9px 14px",
                  borderTop: i === 0 ? "none" : `1px solid ${color.divider}`,
                }}
              >
                <EvidenceLink href={e.prUrl} label={prLabel(e.prUrl)} host="" />
                <Pill label={s.label} tone={s.tone} />
                {e.signals.length > 0 && (
                  <span style={{ fontSize: 12, color: color.muted }}>{e.signals.map(signalLabel).join(", ")}</span>
                )}
              </div>
            );
          })}
        </div>
      )}
      <Note>“Contribution verified” means the PR was merged. It says nothing about an award or payment.</Note>
    </div>
  );
}

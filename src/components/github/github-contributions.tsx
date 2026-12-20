"use client";

// Real GitHub contribution data for one year (Requirement 15.8). Every value
// comes from /api/github/contributions; nothing is sent to the AI.

import { ActivityHeatmap, ChartRenderer, DataTable, EvidenceLink, MetricRow } from "@/components/kit";
import { color } from "@/components/kit/tokens";
import type { Contributions } from "@/lib/github/mappers";
import { Answer, Disclosure, GithubHeader, GithubStateView, Note, ScopeLabel, ellipsis, listCard } from "./shared";
import { githubPath, normalizeScope, normalizeYear, useGithub, useGithubContext, type GithubScopeProps } from "./use-github";

export interface GithubContributionsProps extends GithubScopeProps {
  year?: number;
}

type FullResponse = Contributions & { kind?: undefined; scope?: "connected" | "public"; login?: string };

interface ScopedResponse {
  kind: "scoped";
  scope: "connected" | "public";
  login: string;
  year: number;
  owner?: string;
  repo?: string;
  label: string;
  commits: number | null;
  pullRequests: number;
  counts: { merged: number; open: number; closedUnmerged: number };
  repositories: { nameWithOwner: string; url: string; commits: number | null; pullRequests: number }[];
  partial: boolean;
  notes: string[];
  profileUrl: string;
  sourceUrl: string;
}

const MAX_SCOPED_REPOS = 8;

/** Compact view for owner/repo scopes and public lookups without a token. */
function ScopedContributionsView({ d }: { d: ScopedResponse }) {
  const where = d.label ? ` ${d.label}` : "";
  const repos = Array.isArray(d.repositories) ? d.repositories.slice(0, MAX_SCOPED_REPOS) : [];
  const commitPart = d.commits === null ? "" : `${d.commits.toLocaleString()} commits and `;
  return (
    <div style={{ display: "grid", gap: 10, minWidth: 0 }}>
      <GithubHeader title={`GitHub · ${d.login}${where} · ${d.year}`} href={d.sourceUrl} linkLabel="Search on GitHub" />
      <ScopeLabel scope={d.scope} login={d.login} />
      <Answer>
        {commitPart}
        {d.pullRequests.toLocaleString()} pull requests{where} in {d.year}
      </Answer>
      <MetricRow
        minWidth={100}
        items={[
          ...(d.commits === null ? [] : [{ label: "Commits", value: d.commits }]),
          { label: "Merged", value: d.counts.merged },
          { label: "Open", value: d.counts.open },
          { label: "Closed unmerged", value: d.counts.closedUnmerged },
        ]}
      />
      {repos.length > 0 && (
        <div style={listCard}>
          {repos.map((r, i) => (
            <div
              key={r.nameWithOwner}
              style={{
                display: "flex",
                alignItems: "baseline",
                gap: 10,
                padding: "8px 14px",
                borderTop: i === 0 ? "none" : `1px solid ${color.divider}`,
                minWidth: 0,
              }}
            >
              <span style={{ minWidth: 0, ...ellipsis }}>
                <EvidenceLink href={r.url} label={r.nameWithOwner} host="" />
              </span>
              <span style={{ marginLeft: "auto", fontSize: 12.5, color: color.muted, whiteSpace: "nowrap" }}>
                {r.commits === null ? "" : `${r.commits.toLocaleString()} commits · `}
                {r.pullRequests.toLocaleString()} PRs
              </span>
            </div>
          ))}
        </div>
      )}
      {d.partial && <Note>Partial: GitHub returned only the first page of matching pull requests.</Note>}
      {(Array.isArray(d.notes) ? d.notes : []).map((n) => (
        <Note key={n}>{n}</Note>
      ))}
      <div>
        <EvidenceLink href={d.sourceUrl} label={`Pull requests${where} ${d.year} on GitHub`} />
      </div>
    </div>
  );
}

/** GitHub caps the per-repository breakdowns at this many repositories each. */
const REPO_CAP = 50;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function loginFromSource(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname.split("/")[1] ?? "");
  } catch {
    return "";
  }
}

export function GithubContributions({ year, owner, repo, login: requested }: GithubContributionsProps) {
  const y = normalizeYear(year);
  const scope = normalizeScope({ owner, repo, login: requested });
  const { state, retry } = useGithub<FullResponse | ScopedResponse>(
    githubPath("contributions", { year: y, owner: scope.owner, repo: scope.repo, login: scope.login }),
  );
  useGithubContext({ ...scope, year: y });
  const fallback = GithubStateView({ state, retry, label: "Loading GitHub contributions" });
  if (state.kind !== "ok") return fallback;
  if (state.data.kind === "scoped") return <ScopedContributionsView d={state.data} />;

  const d = state.data;
  const login = d.login || loginFromSource(d.sourceUrl);
  const profileUrl = login ? `https://github.com/${encodeURIComponent(login)}` : d.sourceUrl;
  const t = d.byType;
  const monthly = (Array.isArray(d.monthly) ? d.monthly : []).map((m) => ({
    label: MONTHS[Number(m.month.slice(5, 7)) - 1] ?? m.month,
    value: m.count,
  }));
  const repos = Array.isArray(d.repositories) ? d.repositories : [];
  const orgs = Array.isArray(d.organizations) ? d.organizations : [];

  return (
    <div style={{ display: "grid", gap: 12, minWidth: 0 }}>
      <GithubHeader title={`GitHub · ${login || "account"} · ${d.year}`} href={profileUrl} linkLabel="Profile" />
      {login && <ScopeLabel scope={d.scope} login={login} />}
      <Answer>
        {d.total.toLocaleString()} contributions in {d.year}
      </Answer>
      <MetricRow
        minWidth={110}
        items={[
          { label: "Commits", value: t.commits },
          { label: "Pull requests", value: t.pullRequests },
          { label: "Reviews", value: t.reviews },
          { label: "Issues", value: t.issues },
          { label: "Repositories created", value: t.repositories },
        ]}
      />
      {t.restricted > 0 && (
        <Note>
          {t.restricted.toLocaleString()} contributions are in private repositories this token cannot read; they are
          counted in the total but not broken down.
        </Note>
      )}
      <ActivityHeatmap weeks={d.calendarWeeks} totalLabel={`${d.total.toLocaleString()} contributions in ${d.year}`} />
      <ChartRenderer type="line" title="Contributions per month" data={monthly} height={200} />
      <div>
        <EvidenceLink href={d.sourceUrl} label={`Contribution activity ${d.year} on GitHub`} />
      </div>

      {orgs.length > 0 && (
        <Disclosure summary={`Organizations (${orgs.length})`}>
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
            {orgs.map((o) => (
              <li key={o.login} style={{ display: "flex", alignItems: "baseline", gap: 10, minWidth: 0 }}>
                <span style={{ minWidth: 0, ...ellipsis }}>
                  <EvidenceLink href={o.url} label={o.login} host="" />
                </span>
                <span style={{ marginLeft: "auto", fontSize: 12.5, color: color.muted, whiteSpace: "nowrap" }}>
                  {o.contributions.toLocaleString()} commits + PRs · {o.repositories}{" "}
                  {o.repositories === 1 ? "repository" : "repositories"}
                </span>
              </li>
            ))}
          </ul>
          <Note>Organizations are derived from the repository breakdown below.</Note>
        </Disclosure>
      )}

      {repos.length > 0 && (
        <Disclosure summary={`Repositories (${repos.length})`}>
          <DataTable
            columns={[
              {
                key: "nameWithOwner",
                label: "Repository",
                href: (row) => (typeof row.url === "string" ? row.url : null),
                format: (v, row) => `${String(v)}${row.isPrivate === true ? " (private)" : ""}`,
              },
              { key: "commits", label: "Commits" },
              { key: "pullRequests", label: "PRs" },
            ]}
            rows={repos as unknown as Record<string, unknown>[]}
            maxRows={10}
          />
          <Note>
            GitHub returns at most the top {REPO_CAP} repositories by commits and the top {REPO_CAP} by pull requests, so
            this list can be incomplete.
          </Note>
        </Disclosure>
      )}
    </div>
  );
}

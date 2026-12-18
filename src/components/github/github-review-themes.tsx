"use client";

// Review feedback grouped by fixed keyword rules (Requirement 15.9, 17.9).
// Themes, counts, excerpts, file paths, and lines come from
// /api/github/review-themes; nothing is sent to the AI.

import { EmptyState, EvidenceLink } from "@/components/kit";
import { color, mutedText } from "@/components/kit/tokens";
import type { FeedbackItem, ReviewTheme } from "@/lib/github/review-themes";
import { Answer, Disclosure, FeedbackList, GithubHeader, GithubStateView, Note, ScopeLabel, listCard } from "./shared";
import { githubPath, normalizeScope, normalizeYear, useGithub, useGithubContext, type GithubScopeProps } from "./use-github";
import type { PrFilter } from "./github-pull-requests";

export interface GithubReviewThemesProps extends GithubScopeProps {
  year?: number;
  /** Which PRs to analyze; default: closed or merged. */
  state?: PrFilter;
}

interface ReviewThemesResponse {
  year: number;
  login: string;
  scope?: "connected" | "public";
  label?: string;
  themes: ReviewTheme[];
  coderabbitThemes: ReviewTheme[];
  items?: FeedbackItem[];
  coderabbitItems?: FeedbackItem[];
  analyzedPrs: number;
  totalPrs: number;
  partial: boolean;
  rateLimited: boolean;
  sourceUrl: string;
}

const STATES = new Set<PrFilter>(["all", "merged", "open", "closed"]);
const SCOPED_ITEMS = 8;

function ThemeList({ themes }: { themes: ReviewTheme[] }) {
  return (
    <div style={listCard}>
      {themes.map((t, i) => (
        <div
          key={t.theme}
          style={{ padding: "10px 14px", borderTop: i === 0 ? "none" : `1px solid ${color.divider}`, display: "grid", gap: 6 }}
        >
          <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
            <span style={{ fontSize: 13.5, fontWeight: 650 }}>{t.theme}</span>
            <span style={{ fontSize: 12, color: color.muted }}>
              {t.count} {t.count === 1 ? "comment" : "comments"}
            </span>
          </div>
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
            {t.examples.map((ex, j) => (
              <li key={j} style={{ display: "grid", gap: 2, minWidth: 0 }}>
                <span style={{ ...mutedText, color: color.text, overflowWrap: "anywhere" }}>“{ex.excerpt}”</span>
                <span style={{ display: "flex", gap: 6, alignItems: "baseline", minWidth: 0, flexWrap: "wrap" }}>
                  {ex.path && (
                    <code style={{ fontSize: 11.5, color: color.muted }}>
                      {ex.path}
                      {ex.line ? `:${ex.line}` : ""}
                    </code>
                  )}
                  <span style={{ fontSize: 12, color: color.subtle }}>{ex.author}</span>
                  <EvidenceLink href={ex.url} label="Open comment" host="" />
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function GithubReviewThemes({ year, owner, repo, login, state: prState }: GithubReviewThemesProps) {
  const y = normalizeYear(year);
  const scope = normalizeScope({ owner, repo, login });
  const st = prState && STATES.has(prState) ? prState : undefined;
  const { state, retry } = useGithub<ReviewThemesResponse>(
    githubPath("review-themes", { year: y, owner: scope.owner, repo: scope.repo, login: scope.login, state: st }),
  );
  useGithubContext({ ...scope, year: y, ...(st ? { state: st } : {}) });
  const fallback = GithubStateView({ state, retry, label: "Loading review feedback" });
  if (state.kind !== "ok") return fallback;

  const d = state.data;
  const human = Array.isArray(d.themes) ? d.themes : [];
  const bot = Array.isArray(d.coderabbitThemes) ? d.coderabbitThemes : [];
  const humanItems = Array.isArray(d.items) ? d.items : [];
  const botItems = Array.isArray(d.coderabbitItems) ? d.coderabbitItems : [];
  const where = d.label ? ` ${d.label}` : "";
  const scoped = Boolean(d.label);
  const partialNote = d.partial && (
    <Note>
      Partial: analyzed {d.analyzedPrs} of {d.totalPrs} PRs (most recent first)
      {d.rateLimited ? "; stopped early because of the GitHub rate limit" : ""}.
    </Note>
  );

  if (scoped) {
    // Compact: source-backed feedback first, themes on demand.
    return (
      <div style={{ display: "grid", gap: 10, minWidth: 0 }}>
        <GithubHeader title={`GitHub · ${d.login}${where} · ${d.year} feedback`} href={d.sourceUrl} linkLabel="PRs on GitHub" />
        <ScopeLabel scope={d.scope} login={d.login} />
        <Answer>
          {humanItems.length} reviewer and {botItems.length} CodeRabbit comments across {d.analyzedPrs} PRs{where}
        </Answer>
        {partialNote}
        {humanItems.length === 0 ? (
          <Note>No actionable reviewer comments{where}.</Note>
        ) : (
          <FeedbackList items={humanItems.slice(0, SCOPED_ITEMS)} />
        )}
        <Disclosure summary={`CodeRabbit (${botItems.length})`}>
          {botItems.length === 0 ? <Note>No actionable CodeRabbit comments.</Note> : <FeedbackList items={botItems.slice(0, SCOPED_ITEMS)} />}
        </Disclosure>
        {(human.length > 0 || bot.length > 0) && (
          <Disclosure summary="Themes">
            {human.length > 0 && <ThemeList themes={human} />}
            {bot.length > 0 && <ThemeList themes={bot} />}
          </Disclosure>
        )}
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: 12, minWidth: 0 }}>
      <GithubHeader title={`GitHub · ${d.login} · ${d.year} review feedback`} href={d.sourceUrl} linkLabel="PRs on GitHub" />
      <ScopeLabel scope={d.scope} login={d.login} />
      <Answer>Most common review feedback across {d.analyzedPrs.toLocaleString()} PRs</Answer>
      <Note>
        Themes are grouped by keyword rules, not AI. Bot summaries and status comments are ignored. A comment can count
        toward more than one theme.
      </Note>
      {partialNote}

      {human.length === 0 ? (
        <EmptyState title="No reviewer feedback matched a theme" description={`Across ${d.analyzedPrs} PRs in ${d.year}.`} />
      ) : (
        <ThemeList themes={human} />
      )}

      <Disclosure summary={`CodeRabbit (${bot.length} ${bot.length === 1 ? "theme" : "themes"}, ${botItems.length} comments)`}>
        {bot.length === 0 && botItems.length === 0 ? (
          <Note>No actionable CodeRabbit feedback.</Note>
        ) : (
          <>
            {bot.length > 0 && <ThemeList themes={bot} />}
            {botItems.length > 0 && <FeedbackList items={botItems} />}
          </>
        )}
      </Disclosure>
    </div>
  );
}

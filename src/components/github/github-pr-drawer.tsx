"use client";

// Right-side drawer with one PR's details from /api/github/pull-request.
// Opened by a `smart-inbox:open-source` event with kind "github-pr".
// Display only: nothing here is sent to the AI.

import type { ReactNode } from "react";
import { EvidenceLink, SourceDrawerShell, Timeline, type TimelineItem, type Tone } from "@/components/kit";
import { color, mutedText } from "@/components/kit/tokens";
import type { PrComment, PrDetail, PrReview, TimelineEntry } from "@/lib/github/mappers";
import { CommitGraph } from "./commit-graph";
import { Disclosure, GithubStateView, Note, Pill, formatDate, prStatePill, type PillTone } from "./shared";
import { useGithub } from "./use-github";

export interface GithubPrTarget {
  owner: string;
  repo: string;
  number: number;
}

export interface GithubPrDrawerProps {
  target: GithubPrTarget | null;
  onClose: () => void;
}

const EXCERPT_CHARS = 280;

export function excerptOf(body: string): string {
  const text = (typeof body === "string" ? body : "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]{1,200}>/g, " ")
    .replace(/```[\s\S]*?```/g, " [code] ")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > EXCERPT_CHARS ? `${text.slice(0, EXCERPT_CHARS - 1)}…` : text;
}

const REVIEW_STATE: Record<string, { label: string; tone: PillTone }> = {
  APPROVED: { label: "Approved", tone: "info" },
  CHANGES_REQUESTED: { label: "Changes requested", tone: "warning" },
  COMMENTED: { label: "Commented", tone: "neutral" },
  DISMISSED: { label: "Dismissed", tone: "neutral" },
  PENDING: { label: "Pending", tone: "neutral" },
};

function timelineTitle(e: TimelineEntry): { title: string; tone: Tone } {
  switch (e.type) {
    case "MergedEvent":
      return { title: "Merged", tone: "success" };
    case "ClosedEvent":
      return { title: "Closed", tone: "danger" };
    case "ReopenedEvent":
      return { title: "Reopened", tone: "default" };
    case "ReviewRequestedEvent":
      return { title: "Review requested", tone: "default" };
    case "HeadRefForcePushedEvent":
      return { title: "Force-pushed", tone: "default" };
    case "LabeledEvent":
      return { title: e.label ? `Labeled “${e.label}”` : "Labeled", tone: "default" };
    case "PullRequestReview": {
      const s = e.state ? REVIEW_STATE[e.state]?.label ?? e.state : "Review";
      return {
        title: `${e.actor ?? "Someone"} · ${s}`,
        tone: e.state === "CHANGES_REQUESTED" ? "warning" : e.state === "APPROVED" ? "success" : "default",
      };
    }
    default:
      return { title: e.type, tone: "default" };
  }
}

function toTimelineItems(entries: TimelineEntry[]): TimelineItem[] {
  return entries
    .filter((e) => e.at !== null)
    .map((e) => {
      const { title, tone } = timelineTitle(e);
      return { at: e.at as string, title, tone, href: e.url };
    });
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={{ display: "grid", gap: 8, minWidth: 0 }}>
      <h3 style={{ margin: 0, fontSize: 13, fontWeight: 650, color: color.text }}>{title}</h3>
      {children}
    </section>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 13, minWidth: 0 }}>
      <span style={{ color: color.muted, flexShrink: 0 }}>{label}</span>
      <span style={{ textAlign: "right", minWidth: 0, overflowWrap: "anywhere" }}>{children}</span>
    </div>
  );
}

function mergeableFact(value: string | null): ReactNode {
  if (value === "CONFLICTING") return <Pill label="Merge conflicts" tone="danger" />;
  if (value === "MERGEABLE") return "No merge conflicts";
  return "Unknown (GitHub has not computed it)";
}

function decisionFact(value: string | null): ReactNode {
  if (value === "CHANGES_REQUESTED") return <Pill label="Changes requested" tone="warning" />;
  if (value === "APPROVED") return "Approved";
  if (value === "REVIEW_REQUIRED") return "Review required";
  return "No review decision";
}

function CommentList({ items }: { items: (PrReview | PrComment)[] }) {
  return (
    <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 10 }}>
      {items.map((c, i) => {
        const state = "state" in c && c.state ? REVIEW_STATE[c.state] : undefined;
        const when = "submittedAt" in c ? c.submittedAt : c.createdAt;
        const text = excerptOf(c.body);
        return (
          <li key={i} style={{ display: "grid", gap: 3, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12.5, fontWeight: 600 }}>{c.author}</span>
              {state && <Pill label={state.label} tone={state.tone} />}
              {"path" in c && c.path && <span style={{ fontSize: 11.5, color: color.subtle }}>{c.path}</span>}
              <span style={{ fontSize: 11.5, color: color.subtle }}>{formatDate(when)}</span>
              {c.url && <EvidenceLink href={c.url} label="Open" host="" />}
            </div>
            {text && <div style={{ ...mutedText, color: color.text, overflowWrap: "anywhere" }}>{text}</div>}
          </li>
        );
      })}
    </ul>
  );
}

function PrBody({ pr }: { pr: PrDetail }) {
  const timeline = toTimelineItems(pr.timeline);
  const reviews = pr.reviews.filter((r) => r.state !== "PENDING");
  const bot = [...pr.coderabbit.reviews, ...pr.coderabbit.comments].filter((c) => excerptOf(c.body) !== "");
  return (
    <>
      <div>
        <EvidenceLink href={pr.url} label="Open pull request on GitHub" />
      </div>
      <Section title="Status">
        <Fact label="Branches">
          <code style={{ fontSize: 12 }}>
            {pr.baseRefName || "base"} ← {pr.headRefName || "head"}
          </code>
        </Fact>
        <Fact label="Author">{pr.author}</Fact>
        <Fact label="Opened">{formatDate(pr.createdAt) || "Unknown"}</Fact>
        {pr.merged && <Fact label="Merged">{formatDate(pr.mergedAt) || "Unknown"}</Fact>}
        <Fact label="Mergeability">{mergeableFact(pr.mergeable)}</Fact>
        <Fact label="Review decision">{decisionFact(pr.reviewDecision)}</Fact>
        {pr.labels.length > 0 && <Fact label="Labels">{pr.labels.join(", ")}</Fact>}
        <Note>
          Merge conflicts come from GitHub&apos;s mergeable field. Changes requested comes from the review decision. They
          are independent.
        </Note>
      </Section>

      <Section title={`Commits (${pr.commitGraph.nodes.length})`}>
        <CommitGraph
          nodes={pr.commitGraph.nodes}
          head={pr.commitGraph.head}
          base={pr.commitGraph.base}
          headRefName={pr.headRefName}
          baseRefName={pr.baseRefName}
        />
      </Section>

      {timeline.length > 0 && (
        <Section title="Timeline">
          <Timeline items={timeline} />
        </Section>
      )}

      <Section title={`Reviews (${reviews.length})`}>
        {reviews.length === 0 ? <Note>No human reviews.</Note> : <CommentList items={reviews} />}
        {pr.reviewComments.length > 0 && (
          <Disclosure summary={`Review comments (${pr.reviewComments.length})`}>
            <CommentList items={pr.reviewComments} />
          </Disclosure>
        )}
      </Section>

      <Section title={`CodeRabbit (${bot.length})`}>
        {bot.length === 0 ? <Note>No CodeRabbit comments on this PR.</Note> : <CommentList items={bot} />}
      </Section>
    </>
  );
}

export function GithubPrDrawer({ target, onClose }: GithubPrDrawerProps) {
  const path = target
    ? `/api/github/pull-request?owner=${encodeURIComponent(target.owner)}&repo=${encodeURIComponent(target.repo)}&number=${target.number}`
    : null;
  const { state, retry } = useGithub<PrDetail>(path);
  const label = target ? `${target.owner}/${target.repo}#${target.number}` : "";
  const pr = state.kind === "ok" ? state.data : null;
  const pill = pr ? prStatePill(pr) : null;

  return (
    <SourceDrawerShell
      open={target !== null}
      title={pr?.title ?? label}
      subtitle={
        <>
          <span>{label}</span>
          {pill && <Pill label={pill.label} tone={pill.tone} />}
        </>
      }
      ariaLabel={`Pull request ${label}`}
      onClose={onClose}
      contentKey={label}
    >
      {pr ? <PrBody pr={pr} /> : GithubStateView({ state, retry, label: "Loading pull request" })}
    </SourceDrawerShell>
  );
}

"use client";

import type { CSSProperties, ReactNode } from "react";
import { EmptyState, ErrorState, EvidenceLink, LoadingSkeleton } from "@/components/kit";
import { color, mutedText } from "@/components/kit/tokens";
import type { GithubLoad } from "./use-github";

export const CONNECT_EXPLANATION = "Connect your GitHub account to see your contributions and pull requests.";
export const RECONNECT_EXPLANATION = "GitHub authorization expired. Reconnect to keep reading GitHub data.";
export const UNCONFIGURED_EXPLANATION = "GitHub App credentials aren't configured on this server.";

export function GithubGlyph({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" style={{ flexShrink: 0 }} fill="#111111">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

function formatReset(resetAt: string | null): string {
  if (!resetAt) return "";
  const d = new Date(resetAt);
  if (Number.isNaN(d.getTime())) return "";
  return ` Resets at ${d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}.`;
}

/** Renders the non-data states. Returns null when data is available. */
export function GithubStateView<T>({
  state,
  retry,
  label,
}: {
  state: GithubLoad<T>;
  retry: () => void;
  label: string;
}): ReactNode {
  switch (state.kind) {
    case "loading":
      return <LoadingSkeleton lines={4} label={label} />;
    case "unconfigured":
      return (
        <EmptyState
          title="GitHub isn't set up"
          description={UNCONFIGURED_EXPLANATION}
          action={{ label: "Open connectors", href: "/connectors" }}
        />
      );
    case "not_connected":
      return (
        <EmptyState
          title={state.expired ? "Reconnect GitHub" : "Connect GitHub"}
          description={state.expired ? RECONNECT_EXPLANATION : CONNECT_EXPLANATION}
          action={{ label: state.expired ? "Reconnect GitHub" : "Connect GitHub", href: "/connectors" }}
        />
      );
    case "rate_limited":
      return (
        <ErrorState title="GitHub rate limit" message={`${state.message}${formatReset(state.resetAt)}`} onRetry={retry} />
      );
    case "error":
      return <ErrorState title="Couldn't load GitHub data" message={state.message} onRetry={retry} />;
    case "owner_not_found":
      return (
        <EmptyState
          title={`No access to ${state.owner || "this owner"} or it doesn't exist`}
          description="Check the spelling. Private organizations need the GitHub App installed and your membership."
        />
      );
    case "login_not_found":
      return <EmptyState title={`GitHub user ${state.login || ""} wasn't found`} description="Check the username spelling." />;
    default:
      return null;
  }
}

/** "Your account · login" or "Public profile · login". */
export function ScopeLabel({ scope, login }: { scope?: string; login: string }) {
  const text = scope === "public" ? `Public profile · ${login}` : `Your account · ${login}`;
  return (
    <span
      style={{
        justifySelf: "start",
        fontSize: 11.5,
        fontWeight: 600,
        color: color.muted,
        border: `1px solid ${color.divider}`,
        borderRadius: 9999,
        padding: "1px 8px",
      }}
    >
      {text}
    </span>
  );
}

/** One review feedback item with its source. */
export interface FeedbackRow {
  excerpt: string;
  url: string;
  author: string;
  isBot: boolean;
  path?: string;
  line?: number;
  prUrl: string;
  prTitle: string;
  severityLabel?: string;
}

/** Source-backed feedback: excerpt, file:line, author, and a link to the comment. */
export function FeedbackList({ items }: { items: FeedbackRow[] }) {
  return (
    <div style={listCard}>
      {items.map((it, i) => (
        <div
          key={`${it.url}|${i}`}
          style={{ padding: "9px 14px", borderTop: i === 0 ? "none" : `1px solid ${color.divider}`, display: "grid", gap: 3, minWidth: 0 }}
        >
          <span style={{ fontSize: 13, color: color.text, overflowWrap: "anywhere" }}>“{it.excerpt}”</span>
          <span style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap", minWidth: 0 }}>
            {it.severityLabel && <Pill label={it.severityLabel} tone="warning" />}
            {it.path && (
              <code style={{ fontSize: 11.5, color: color.muted, ...ellipsis, maxWidth: "100%" }}>
                {it.path}
                {it.line ? `:${it.line}` : ""}
              </code>
            )}
            <span style={{ fontSize: 12, color: color.subtle }}>{it.author}</span>
            <EvidenceLink href={it.url} label="Open comment" host="" />
          </span>
          {it.prTitle && <span style={{ fontSize: 11.5, color: color.subtle, ...ellipsis }}>{it.prTitle}</span>}
        </div>
      ))}
    </div>
  );
}

export function GithubHeader({ title, href, linkLabel }: { title: string; href?: string; linkLabel?: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flexWrap: "wrap" }}>
      <GithubGlyph />
      <span style={{ fontSize: 14, fontWeight: 650, color: color.text }}>{title}</span>
      {href && (
        <span style={{ marginLeft: "auto", minWidth: 0 }}>
          <EvidenceLink href={href} label={linkLabel ?? "View on GitHub"} />
        </span>
      )}
    </div>
  );
}

export function Answer({ children }: { children: ReactNode }) {
  return <div style={{ fontSize: 15, fontWeight: 600, color: color.text, lineHeight: 1.4 }}>{children}</div>;
}

export function Note({ children }: { children: ReactNode }) {
  return <div style={{ ...mutedText, fontSize: 12 }}>{children}</div>;
}

export function Disclosure({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <details style={{ minWidth: 0 }}>
      <summary style={{ cursor: "pointer", fontSize: 13, fontWeight: 600, color: color.text, padding: "2px 0" }}>
        {summary}
      </summary>
      <div style={{ display: "grid", gap: 8, paddingTop: 8, minWidth: 0 }}>{children}</div>
    </details>
  );
}

export type PillTone = "success" | "neutral" | "warning" | "danger" | "info";

const PILL_TONE: Record<PillTone, { fg: string; bg: string }> = {
  success: { fg: "#6d28d9", bg: "rgba(109, 40, 217, 0.09)" },
  info: { fg: color.success, bg: "rgba(21, 128, 61, 0.09)" },
  neutral: { fg: "#52525b", bg: "rgba(17, 17, 17, 0.06)" },
  warning: { fg: color.warning, bg: "rgba(180, 83, 9, 0.1)" },
  danger: { fg: color.danger, bg: "rgba(185, 28, 28, 0.08)" },
};

export function Pill({ label, tone }: { label: string; tone: PillTone }) {
  const t = PILL_TONE[tone];
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        padding: "1px 8px",
        borderRadius: 9999,
        fontSize: 11.5,
        fontWeight: 600,
        color: t.fg,
        background: t.bg,
        whiteSpace: "nowrap",
      }}
    >
      {label}
    </span>
  );
}

/** State pill derived only from GitHub's state/merged/isDraft fields. GitHub colors: merged purple, open green. */
export function prStatePill(pr: { state: string; merged: boolean; isDraft?: boolean }): { label: string; tone: PillTone } {
  if (pr.merged) return { label: "Merged", tone: "success" };
  if (pr.state === "OPEN") return pr.isDraft ? { label: "Draft", tone: "neutral" } : { label: "Open", tone: "info" };
  return { label: "Closed", tone: "danger" };
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

/** Asks the chat shell to open the PR drawer. */
export function openPrDrawer(owner: string, repo: string, number: number) {
  window.dispatchEvent(
    new CustomEvent("smart-inbox:open-source", { detail: { kind: "github-pr", owner, repo, number } }),
  );
}

export const listCard: CSSProperties = {
  background: color.card,
  border: `1px solid ${color.divider}`,
  borderRadius: 14,
  overflow: "hidden",
};

export const rowButton: CSSProperties = {
  display: "grid",
  width: "100%",
  textAlign: "left",
  padding: "9px 14px",
  border: "none",
  background: "transparent",
  cursor: "pointer",
  color: color.text,
  font: "inherit",
};

export const ellipsis: CSSProperties = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };

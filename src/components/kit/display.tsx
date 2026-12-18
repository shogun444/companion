"use client";

import type { ReactNode } from "react";
import { actionStatusView, type ActionState } from "./action-status";
import { cardStyle, color, hostOf, mutedText, pillButton, safeHttpUrl } from "./tokens";

/* ------------------------------ EvidenceLink ------------------------------ */

export interface EvidenceLinkProps {
  href: string;
  label: string;
  host?: string;
}

/** Compact source link. Only absolute http(s) URLs become links; anything else is plain text. */
export function EvidenceLink({ href, label, host }: EvidenceLinkProps) {
  const safe = safeHttpUrl(href);
  const text = label || (safe ? hostOf(safe) : "") || "Source";
  if (!safe) return <span style={{ fontSize: 12.5, color: color.muted }}>{text}</span>;
  const shownHost = host ?? hostOf(safe);
  const showHost = shownHost !== "" && !text.toLowerCase().includes(shownHost.toLowerCase());
  return (
    <a
      href={safe}
      target="_blank"
      rel="noopener noreferrer nofollow"
      title={safe}
      style={{
        display: "inline-flex",
        alignItems: "baseline",
        gap: 4,
        maxWidth: "100%",
        fontSize: 12.5,
        color: color.link,
        textDecoration: "underline",
        textUnderlineOffset: 2,
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
      }}
    >
      <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{text}</span>
      {showHost && <span style={{ color: color.muted, textDecoration: "none", fontSize: 11.5 }}>{shownHost}</span>}
    </a>
  );
}

/* -------------------------------- Timeline -------------------------------- */

export type Tone = "default" | "success" | "warning" | "danger";

const TONE_COLOR: Record<Tone, string> = {
  default: "#94a3b8",
  success: color.success,
  warning: color.warning,
  danger: color.danger,
};

export interface TimelineItem {
  at: string;
  title: string;
  detail?: string;
  href?: string;
  tone?: Tone;
}

export interface TimelineProps {
  items: TimelineItem[];
}

function formatAt(at: string): string {
  const d = new Date(at);
  if (!at || Number.isNaN(d.getTime())) return at ?? "";
  return d.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

export function Timeline({ items }: TimelineProps) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return null;
  return (
    <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid" }}>
      {list.map((item, i) => {
        const tone = TONE_COLOR[item.tone ?? "default"] ?? TONE_COLOR.default;
        const last = i === list.length - 1;
        const href = item.href ? safeHttpUrl(item.href) : null;
        return (
          <li key={i} style={{ display: "grid", gridTemplateColumns: "16px 1fr", gap: 10 }}>
            <div style={{ position: "relative", display: "flex", justifyContent: "center" }}>
              <span
                aria-hidden="true"
                style={{ width: 9, height: 9, borderRadius: 9999, background: tone, marginTop: 5, zIndex: 1 }}
              />
              {!last && (
                <span
                  aria-hidden="true"
                  style={{ position: "absolute", top: 16, bottom: -2, width: 1, background: color.divider }}
                />
              )}
            </div>
            <div style={{ paddingBottom: last ? 0 : 14, minWidth: 0, display: "grid", gap: 2 }}>
              <div style={{ fontSize: 13.5, fontWeight: 600, color: color.text, overflowWrap: "anywhere" }}>
                {href ? (
                  <a href={href} target="_blank" rel="noopener noreferrer nofollow" title={href} style={{ color: "inherit" }}>
                    {item.title}
                  </a>
                ) : (
                  item.title
                )}
              </div>
              <time dateTime={item.at} style={{ fontSize: 12, color: color.subtle }}>
                {formatAt(item.at)}
              </time>
              {item.detail && <div style={{ ...mutedText, overflowWrap: "anywhere" }}>{item.detail}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/* ---------------------------- PriorityIndicator --------------------------- */

export type PriorityLevel = "high" | "medium" | "low";

const PRIORITY: Record<PriorityLevel, { label: string; dot: string }> = {
  high: { label: "High", dot: color.danger },
  medium: { label: "Medium", dot: "#d97706" },
  low: { label: "Low", dot: "#94a3b8" },
};

export interface PriorityIndicatorProps {
  level: PriorityLevel;
  reason: string;
}

/** Renders only when a reason is given: priorities must always be explained. */
export function PriorityIndicator({ level, reason }: PriorityIndicatorProps) {
  const p = PRIORITY[level];
  if (!p || typeof reason !== "string" || reason.trim() === "") return null;
  return (
    <span style={{ display: "inline-flex", alignItems: "baseline", gap: 6, fontSize: 12.5, minWidth: 0 }}>
      <span
        aria-hidden="true"
        style={{ width: 8, height: 8, borderRadius: 9999, background: p.dot, flexShrink: 0, alignSelf: "center" }}
      />
      <span style={{ fontWeight: 600, color: color.text }}>{p.label}</span>
      <span style={{ color: color.muted, overflowWrap: "anywhere" }}>{reason}</span>
    </span>
  );
}

/* --------------------------- ConfirmationPreview -------------------------- */

export interface ConfirmationPreviewProps {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel?: () => void;
  busy?: boolean;
  disabled?: boolean;
  note?: string;
}

export function ConfirmationPreview({
  title,
  children,
  confirmLabel,
  onConfirm,
  onCancel,
  busy = false,
  disabled = false,
  note,
}: ConfirmationPreviewProps) {
  const off = busy || disabled;
  return (
    <section style={{ ...cardStyle, display: "grid", gap: 12 }} aria-label={title}>
      <div style={{ fontSize: 14, fontWeight: 650 }}>{title}</div>
      <div style={{ fontSize: 13.5, color: "#27272a", minWidth: 0 }}>{children}</div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", justifyContent: "flex-end" }}>
        {note && <span style={{ ...mutedText, marginRight: "auto" }}>{note}</span>}
        {onCancel && (
          <button type="button" onClick={onCancel} disabled={busy} className="oui-press" style={pillButton(false)}>
            Cancel
          </button>
        )}
        <button
          type="button"
          onClick={onConfirm}
          disabled={off}
          aria-busy={busy}
          className="oui-press"
          style={{ ...pillButton(true), opacity: off ? 0.55 : 1, cursor: off ? "default" : "pointer" }}
        >
          {busy ? "Working…" : confirmLabel}
        </button>
      </div>
    </section>
  );
}

/* ------------------------------ ActionStatus ------------------------------ */

export interface ActionStatusProps {
  state: ActionState;
  label: string;
}

/** Inline status pill for an action (send, create event). Renders nothing when idle. */
export function ActionStatus({ state, label }: ActionStatusProps) {
  const view = actionStatusView(state, label);
  if (!view) return null;
  return (
    <span
      role={view.role}
      aria-live={view.role === "alert" ? "assertive" : "polite"}
      className="oui-fade-up"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "3px 10px",
        borderRadius: 9999,
        fontSize: 12,
        fontWeight: 600,
        color: view.fg,
        background: view.bg,
        maxWidth: "100%",
        minWidth: 0,
      }}
    >
      {view.icon === "spinner" ? (
        <span aria-hidden="true" className="oui-spinner" />
      ) : (
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
          <path d={view.icon === "check" ? "M5 12.5 10 17.5 19 7" : "M18 6 6 18M6 6l12 12"} />
        </svg>
      )}
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{view.label}</span>
    </span>
  );
}

/* ----------------------------- ConnectorStatus ---------------------------- */

export type ConnectorState = "connected" | "disconnected" | "expired" | "error" | "unconfigured";

const STATE_STYLE: Record<ConnectorState, { label: string; fg: string; bg: string }> = {
  connected: { label: "Connected", fg: color.success, bg: "rgba(21, 128, 61, 0.09)" },
  disconnected: { label: "Not connected", fg: "#52525b", bg: "rgba(17, 17, 17, 0.06)" },
  expired: { label: "Expired", fg: color.warning, bg: "rgba(180, 83, 9, 0.1)" },
  error: { label: "Error", fg: color.danger, bg: "rgba(185, 28, 28, 0.08)" },
  unconfigured: { label: "Not configured", fg: "#52525b", bg: "rgba(17, 17, 17, 0.06)" },
};

export interface ConnectorStatusProps {
  name: string;
  state: ConnectorState;
  detail?: string;
  action?: ReactNode;
}

export function ConnectorStatus({ name, state, detail, action }: ConnectorStatusProps) {
  const s = STATE_STYLE[state] ?? STATE_STYLE.error;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", minWidth: 0 }}>
      <span style={{ fontSize: 13.5, fontWeight: 650, color: color.text }}>{name}</span>
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          padding: "3px 10px",
          borderRadius: 9999,
          fontSize: 12,
          fontWeight: 600,
          color: s.fg,
          background: s.bg,
        }}
      >
        <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: 9999, background: s.fg }} />
        {s.label}
      </span>
      {detail && <span style={{ ...mutedText, overflowWrap: "anywhere" }}>{detail}</span>}
      {action && <span style={{ marginLeft: "auto" }}>{action}</span>}
    </div>
  );
}

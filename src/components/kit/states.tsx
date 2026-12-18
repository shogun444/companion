"use client";

import type { CSSProperties } from "react";
import { cardStyle, color, mutedText, pillButton, safeHttpUrl } from "./tokens";

export interface EmptyStateProps {
  title: string;
  description?: string;
  action?: { label: string; onClick?: () => void; href?: string };
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  const href = action?.href ? safeHttpUrl(action.href) ?? (action.href.startsWith("/") ? action.href : null) : null;
  return (
    <div className="oui-fade-up" style={{ ...cardStyle, display: "grid", gap: 6, justifyItems: "start", padding: "18px 18px" }}>
      <div style={{ fontSize: 14, fontWeight: 650 }}>{title}</div>
      {description && <div style={mutedText}>{description}</div>}
      {action && href && (
        <a href={href} onClick={action.onClick} className="oui-press" style={{ ...pillButton(false), marginTop: 6 }}>
          {action.label}
        </a>
      )}
      {action && !href && action.onClick && (
        <button type="button" onClick={action.onClick} className="oui-press" style={{ ...pillButton(false), marginTop: 6 }}>
          {action.label}
        </button>
      )}
    </div>
  );
}

export interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
}

export function ErrorState({ title = "Something went wrong", message, onRetry }: ErrorStateProps) {
  return (
    <div
      role="alert"
      className="oui-fade-up"
      style={{ ...cardStyle, display: "grid", gap: 6, justifyItems: "start", borderColor: "rgba(185, 28, 28, 0.25)" }}
    >
      <div style={{ fontSize: 14, fontWeight: 650, color: color.danger }}>{title}</div>
      <div style={{ ...mutedText, overflowWrap: "anywhere" }}>{message}</div>
      {onRetry && (
        <button type="button" onClick={onRetry} className="oui-press" style={{ ...pillButton(false), marginTop: 6 }}>
          Retry
        </button>
      )}
    </div>
  );
}

export interface LoadingSkeletonProps {
  lines?: number;
  height?: number;
  label?: string;
  /** Reserved height in px so the card that replaces the skeleton doesn't jump. Defaults to 96. */
  minHeight?: number;
}

const WIDTHS = ["92%", "84%", "88%", "64%", "76%", "58%"];
const GAP = 10;

export function LoadingSkeleton({ lines = 4, height = 10, label = "Loading", minHeight = 96 }: LoadingSkeletonProps) {
  const count = Math.max(1, Math.min(40, Math.floor(lines)));
  const bar = (i: number): CSSProperties => ({
    width: WIDTHS[i % WIDTHS.length],
    height,
    borderRadius: 6,
    background: "rgba(17, 17, 17, 0.07)",
  });
  const barsHeight = count * height + (count - 1) * GAP;
  return (
    <div
      aria-busy="true"
      aria-label={label}
      role="status"
      style={{ display: "grid", gap: GAP, alignContent: "start", minHeight: Math.max(barsHeight, minHeight) }}
    >
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="oui-skeleton" style={bar(i)} />
      ))}
    </div>
  );
}

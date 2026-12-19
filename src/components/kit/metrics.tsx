"use client";

import type { CSSProperties, ReactNode } from "react";
import { cardStyle, color, safeHttpUrl } from "./tokens";

export interface MetricCardProps {
  label: string;
  value: string | number;
  sublabel?: string;
  href?: string;
}

function formatValue(value: string | number): string {
  return typeof value === "number" && Number.isFinite(value) ? value.toLocaleString() : String(value ?? "");
}

export function MetricCard({ label, value, sublabel, href }: MetricCardProps) {
  const safe = href ? safeHttpUrl(href) : null;
  const body: ReactNode = (
    <>
      <div style={{ fontSize: 12, color: color.muted, fontWeight: 550 }}>{label}</div>
      <div
        style={{
          fontSize: 24,
          fontWeight: 680,
          letterSpacing: "-0.02em",
          lineHeight: 1.2,
          fontVariantNumeric: "tabular-nums",
          overflowWrap: "anywhere",
        }}
      >
        {formatValue(value)}
      </div>
      {sublabel && <div style={{ fontSize: 12, color: color.subtle }}>{sublabel}</div>}
    </>
  );
  const style: CSSProperties = { ...cardStyle, border: "none", borderRadius: 14, background: "#fff", display: "grid", gap: 4, minWidth: 0, textDecoration: "none" };
  if (safe) {
    return (
      <a href={safe} target="_blank" rel="noopener noreferrer nofollow" title={safe} style={style}>
        {body}
      </a>
    );
  }
  return <div style={style}>{body}</div>;
}

export interface MetricRowProps {
  items: MetricCardProps[];
  minWidth?: number;
}

export function MetricRow({ items, minWidth = 175 }: MetricRowProps) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return null;
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: `repeat(auto-fit, minmax(min(${minWidth}px, 100%), 1fr))`,
        gap: 10,
      }}
    >
      {list.map((item, i) => (
        <MetricCard key={`${item.label}-${i}`} {...item} />
      ))}
    </div>
  );
}

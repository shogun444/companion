// Shared inline-style tokens for the kit. Colors come from the --oui-*
// custom properties in src/app/globals.css, with literal fallbacks.

import type { CSSProperties } from "react";

export const color = {
  text: "var(--oui-text, #111111)",
  muted: "var(--oui-muted, #6b6b70)",
  subtle: "var(--oui-subtle, #98989e)",
  divider: "var(--oui-divider, #eaeae7)",
  card: "var(--oui-card-bg, #ffffff)",
  canvas: "var(--oui-canvas-bg, #f4f4f3)",
  primary: "#2563eb",
  link: "#1d4ed8",
  success: "#15803d",
  warning: "#b45309",
  danger: "#b91c1c",
} as const;

/** Limited chart palette: blue primary, a few accents, then greys. */
export const CHART_PALETTE = [
  "#2563eb",
  "#0d9488",
  "#d97706",
  "#7c3aed",
  "#db2777",
  "#64748b",
  "#94a3b8",
  "#cbd5e1",
] as const;

export const cardStyle: CSSProperties = {
  background: color.card,
  border: `1px solid ${color.divider}`,
  borderRadius: 14,
  padding: "14px 16px",
  color: color.text,
};

export const mutedText: CSSProperties = { fontSize: 12.5, color: color.muted, lineHeight: 1.5 };

export function pillButton(primary: boolean): CSSProperties {
  return {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    background: primary ? "#111111" : "#ffffff",
    color: primary ? "#ffffff" : "#111111",
    border: primary ? "1px solid #111111" : `1px solid ${color.divider}`,
    padding: "6px 12px",
    borderRadius: 9999,
    fontSize: 12.5,
    fontWeight: 600,
    cursor: "pointer",
    textDecoration: "none",
    whiteSpace: "nowrap",
  };
}

/** Returns the URL when it is an absolute http(s) URL with a host, else null. */
export function safeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  try {
    const url = new URL(raw.trim());
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.hostname === "") return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

"use client";

import type { CSSProperties, ReactNode } from "react";

/** Reusable borderless Settings / Connector UI primitives with zero outer outlines. */

export type SettingsBadgeTone = "success" | "neutral" | "warning" | "danger" | "info";

const BADGE_TONES: Record<SettingsBadgeTone, { bg: string; fg: string; dot: string }> = {
  success: { bg: "#e8f8ed", fg: "#15803d", dot: "#22c55e" },
  neutral: { bg: "#f3f4f6", fg: "#52525b", dot: "#a1a1aa" },
  warning: { bg: "#fef3c7", fg: "#b45309", dot: "#f59e0b" },
  danger: { bg: "#fee2e2", fg: "#b91c1c", dot: "#ef4444" },
  info: { bg: "#eff6ff", fg: "#1d4ed8", dot: "#3b82f6" },
};

export interface SettingsBadgeProps {
  label: string;
  tone?: SettingsBadgeTone;
  dot?: boolean;
  square?: boolean;
  role?: "status";
}

export function SettingsBadge({
  label,
  tone = "neutral",
  dot = false,
  square = false,
  role,
}: SettingsBadgeProps) {
  const palette = BADGE_TONES[tone];
  return (
    <span
      role={role}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: square ? "3px 9px" : "5px 12px",
        borderRadius: square ? 7 : 9999,
        border: "none",
        background: palette.bg,
        color: palette.fg,
        fontSize: 12.5,
        fontWeight: 560,
        letterSpacing: "-0.01em",
        whiteSpace: "nowrap",
      }}
    >
      {dot && (
        <span
          aria-hidden="true"
          style={{
            width: 6,
            height: 6,
            borderRadius: 9999,
            background: palette.dot,
            flexShrink: 0,
          }}
        />
      )}
      {label}
    </span>
  );
}

export type SettingsButtonVariant = "primary" | "secondary" | "danger" | "ghost";

export function settingsButtonStyle(
  variant: SettingsButtonVariant,
  disabled = false,
): CSSProperties {
  const palette: Record<SettingsButtonVariant, { bg: string; fg: string }> = {
    primary: { bg: "#18181b", fg: "#ffffff" },
    secondary: { bg: "#f3f4f6", fg: "#18181b" },
    danger: { bg: "#e11d48", fg: "#ffffff" },
    ghost: { bg: "transparent", fg: "#6b7280" },
  };
  const p = palette[variant];
  return {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    minHeight: 38,
    padding: "8px 18px",
    borderRadius: 11,
    border: "none",
    background: p.bg,
    color: p.fg,
    fontSize: 13.5,
    fontWeight: 560,
    letterSpacing: "-0.012em",
    cursor: disabled ? "not-allowed" : "pointer",
    opacity: disabled ? 0.58 : 1,
    whiteSpace: "nowrap",
    textDecoration: "none",
  };
}

export function SettingsSection({
  id,
  title,
  hint,
  action,
  children,
}: {
  id?: string;
  title: string;
  hint?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          marginBottom: 8,
          padding: "0 4px",
        }}
      >
        <h3
          id={id}
          style={{
            margin: 0,
            fontSize: 13,
            fontWeight: 560,
            color: "#6b7280",
            letterSpacing: "-0.01em",
          }}
        >
          {title}
        </h3>
        {action ?? (hint ? <span style={{ fontSize: 12.5, color: "#9ca3af" }}>{hint}</span> : null)}
      </div>
      {children}
    </section>
  );
}

export const settingsCardSurfaceStyle: CSSProperties = {
  background: "#ffffff",
  border: "none",
  borderRadius: 18,
  boxShadow: "0 1px 2px rgba(15, 23, 42, 0.03), 0 6px 22px rgba(15, 23, 42, 0.035)",
  overflow: "hidden",
};

export function SettingsCard({
  children,
  style,
  ariaLabel,
}: {
  children: ReactNode;
  style?: CSSProperties;
  ariaLabel?: string;
}) {
  return (
    <div aria-label={ariaLabel} style={{ ...settingsCardSurfaceStyle, ...style }}>
      {children}
    </div>
  );
}

export function SettingsRow({
  children,
  divider = false,
  onClick,
  style,
}: {
  children: ReactNode;
  divider?: boolean;
  onClick?: () => void;
  style?: CSSProperties;
}) {
  const rowStyle: CSSProperties = {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    padding: "15px 20px",
    minHeight: 52,
    borderTop: divider ? "1px solid rgba(15, 23, 42, 0.05)" : "none",
    background: "#ffffff",
    ...style,
  };

  if (onClick) {
    return (
      <div
        role="button"
        tabIndex={0}
        className="oui-row"
        onClick={onClick}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onClick();
          }
        }}
        style={{ ...rowStyle, cursor: "pointer", outline: "none" }}
      >
        {children}
      </div>
    );
  }

  return <div style={rowStyle}>{children}</div>;
}

export function SettingsKeyValueRow({
  label,
  value,
  divider = false,
}: {
  label: string;
  value: ReactNode;
  divider?: boolean;
}) {
  return (
    <SettingsRow divider={divider}>
      <span style={{ fontSize: 13.5, fontWeight: 480, color: "#374151", flexShrink: 0 }}>
        {label}
      </span>
      <span
        style={{
          fontSize: 13.5,
          fontWeight: 480,
          color: "#374151",
          textAlign: "right",
          overflowWrap: "anywhere",
        }}
      >
        {value}
      </span>
    </SettingsRow>
  );
}

export function SettingsExternalLink({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      style={{
        color: "#374151",
        fontWeight: 480,
        textDecoration: "none",
        display: "inline-flex",
        alignItems: "center",
        gap: 5,
      }}
    >
      <span>{label}</span>
      <svg
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="#9ca3af"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        style={{ flexShrink: 0 }}
      >
        <path d="M7 17 17 7" />
        <path d="M7 7h10v10" />
      </svg>
    </a>
  );
}

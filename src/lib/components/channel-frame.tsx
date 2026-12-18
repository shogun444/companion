"use client";

import React, { useRef, useState } from "react";
import {
  downloadPngDataUrl,
  saveSnap,
  snapElementToPng,
  type SnapChannel,
} from "@/lib/saved-snaps";

export type ChannelType = SnapChannel;

export interface ChannelActionPayload {
  action: "send" | "copy" | "refine" | "save_snap";
  channel: ChannelType;
  sender: string;
  handleOrEmail: string;
  subject?: string;
  body?: string;
  dataUrl?: string;
}

export interface ChannelMetricTile {
  label: string;
  value: string;
  sublabel?: string;
  tone?: "default" | "green" | "blue";
}

export interface ChannelFrameProps {
  channel: ChannelType;
  sender: string;
  handleOrEmail: string;
  subject?: string;
  timestamp: string;
  status?: "needs_reply" | "sent" | "archived";
  incomingMessage?: string;
  draftReply?: string;
  variant?: "default" | "gradient";
  summaryHeadline?: string;
  metrics?: ChannelMetricTile[];
  onAction?: (payload: ChannelActionPayload) => void;
  children?: React.ReactNode;
}

interface ChannelTheme {
  label: string;
  border: string;
  topAccent: string;
  headerBg: string;
  bodyBg: string;
  bodyPattern?: string;
  pillBg: string;
  pillText: string;
  leftRail?: string;
}

const CHANNEL_THEMES: Record<ChannelType, ChannelTheme> = {
  gmail: {
    label: "Gmail",
    border: "#e8e8ea",
    topAccent: "#ea4335",
    headerBg: "#ffffff",
    bodyBg: "#ffffff",
    pillBg: "#fef1f0",
    pillText: "#c5221f",
  },
  imessage: {
    label: "Messages",
    border: "#e5e5ea",
    topAccent: "#34c759",
    headerBg: "#fcfcfd",
    bodyBg: "#ffffff",
    pillBg: "#eafaf0",
    pillText: "#18794e",
  },
  whatsapp: {
    label: "WhatsApp",
    border: "#dce8e0",
    topAccent: "#25d366",
    headerBg: "#f6fbf7",
    bodyBg: "#f4f1ea",
    bodyPattern:
      "radial-gradient(rgba(17, 27, 33, 0.04) 1px, transparent 1px)",
    pillBg: "#e6f8ec",
    pillText: "#0f6b3a",
  },
  telegram: {
    label: "Telegram",
    border: "#dcebf5",
    topAccent: "#229ed9",
    headerBg: "#f7fbfe",
    bodyBg: "#f4f9fd",
    pillBg: "#e5f4fc",
    pillText: "#0d6fa1",
  },
  discord: {
    label: "Discord",
    border: "#e2e4f8",
    topAccent: "#5865f2",
    headerBg: "#fafaff",
    bodyBg: "#ffffff",
    pillBg: "#eef0ff",
    pillText: "#4752c4",
    leftRail: "3px solid #5865f2",
  },
  slack: {
    label: "Slack",
    border: "#eadfeb",
    topAccent: "#611f69",
    headerBg: "#fcfafc",
    bodyBg: "#ffffff",
    pillBg: "#f6ecf7",
    pillText: "#611f69",
    leftRail: "3px solid #611f69",
  },
};

function ChannelLogo({ channel }: { channel: ChannelType }) {
  switch (channel) {
    case "gmail":
      return (
        <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
          <path fill="#4285F4" d="M2 18V8.5l4.5 3.4V19H3a1 1 0 0 1-1-1Z" />
          <path fill="#34A853" d="M17.5 19v-7.1L22 8.5V18a1 1 0 0 1-1 1h-3.5Z" />
          <path fill="#FBBC05" d="M17.5 11.9V6.8l2.58-1.94A1.2 1.2 0 0 1 22 5.82V8.5l-4.5 3.4Z" />
          <path fill="#EA4335" d="M6.5 11.9 12 16l5.5-4.1V6.8L12 10.9 6.5 6.8v5.1Z" />
          <path fill="#C5221F" d="M2 8.5V5.82a1.2 1.2 0 0 1 1.92-.96L6.5 6.8v5.1L2 8.5Z" />
        </svg>
      );
    case "imessage":
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
          <rect width="20" height="20" x="2" y="2" rx="6" fill="#34C759" />
          <path
            fill="#ffffff"
            d="M12 6.8c-3.4 0-6.1 2.25-6.1 5.05 0 1.56.85 2.95 2.18 3.88-.12.8-.57 1.6-.57 1.6s1.22-.14 2.22-.74c.7.2 1.46.31 2.27.31 3.38 0 6.1-2.25 6.1-5.05 0-2.8-2.72-5.05-6.1-5.05Z"
          />
        </svg>
      );
    case "whatsapp":
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="10" fill="#25D366" />
          <path
            fill="#ffffff"
            d="M16.5 14.3c-.25-.13-1.46-.72-1.69-.8-.22-.08-.39-.13-.55.12-.17.25-.64.8-.79.96-.14.17-.29.19-.54.06-.25-.13-1.05-.39-2-1.24-.74-.66-1.24-1.47-1.39-1.72-.14-.25-.02-.38.11-.51.11-.11.25-.29.37-.43.13-.14.17-.25.25-.41.08-.17.04-.31-.02-.44-.06-.12-.55-1.33-.75-1.82-.2-.48-.4-.41-.55-.42h-.47c-.17 0-.44.06-.67.31-.23.25-.88.86-.88 2.1 0 1.24.9 2.44 1.03 2.61.13.17 1.77 2.7 4.29 3.79.6.26 1.07.41 1.43.53.6.19 1.15.16 1.58.1.48-.07 1.46-.6 1.67-1.18.21-.58.21-1.07.15-1.18-.06-.1-.23-.17-.48-.3Z"
          />
        </svg>
      );
    case "telegram":
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="10" fill="#229ED9" />
          <path
            fill="#ffffff"
            d="M17.2 7.6 6.4 11.75c-.74.3-.73.71-.14.9l2.77.86 6.42-4.05c.3-.19.58-.08.35.12l-5.2 4.7-.2 2.94c.29 0 .41-.13.57-.28l1.37-1.33 2.85 2.1c.52.29.9.14 1.03-.49l1.86-8.77c.19-.76-.29-1.11-.88-.85Z"
          />
        </svg>
      );
    case "discord":
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
          <rect width="20" height="20" x="2" y="2" rx="6" fill="#5865F2" />
          <path
            fill="#ffffff"
            d="M16.9 8.1a11.3 11.3 0 0 0-2.8-.87l-.38.78a10.4 10.4 0 0 0-3.44 0l-.38-.78a11.3 11.3 0 0 0-2.8.87C5.34 10.75 4.86 13.34 5.1 15.9a11.5 11.5 0 0 0 3.43 1.73l.74-1.2a7.4 7.4 0 0 1-1.16-.56l.28-.22a8.2 8.2 0 0 0 7.22 0l.28.22c-.37.22-.76.41-1.16.56l.74 1.2a11.5 11.5 0 0 0 3.43-1.73c.29-2.96-.49-5.53-2-7.8ZM9.9 14.3c-.64 0-1.16-.59-1.16-1.3 0-.72.51-1.31 1.16-1.31.65 0 1.17.59 1.16 1.3 0 .72-.51 1.31-1.16 1.31Zm4.2 0c-.64 0-1.16-.59-1.16-1.3 0-.72.51-1.31 1.16-1.31.65 0 1.17.59 1.16 1.3 0 .72-.51 1.31-1.16 1.31Z"
          />
        </svg>
      );
    case "slack":
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#E01E5A"
            d="M7.5 13.5a1.5 1.5 0 1 1-1.5-1.5h1.5v1.5Zm.75 0a1.5 1.5 0 0 1 3 0v3.75a1.5 1.5 0 0 1-3 0V13.5Z"
          />
          <path
            fill="#36C5F0"
            d="M10.5 7.5A1.5 1.5 0 1 1 12 6v1.5h-1.5Zm0 .75a1.5 1.5 0 0 1 0 3H6.75a1.5 1.5 0 0 1 0-3h3.75Z"
          />
          <path
            fill="#2EB67D"
            d="M16.5 10.5a1.5 1.5 0 1 1 1.5 1.5h-1.5v-1.5Zm-.75 0a1.5 1.5 0 0 1-3 0V6.75a1.5 1.5 0 0 1 3 0v3.75Z"
          />
          <path
            fill="#ECB22E"
            d="M13.5 16.5A1.5 1.5 0 1 1 12 18v-1.5h1.5Zm0-.75a1.5 1.5 0 0 1 0-3h3.75a1.5 1.5 0 0 1 0 3H13.5Z"
          />
        </svg>
      );
  }
}

function statusPill(status?: "needs_reply" | "sent" | "archived") {
  if (status === "sent") {
    return { text: "sent", bg: "#eef8f1", color: "#15803d" };
  }
  if (status === "archived") {
    return { text: "archived", bg: "#f4f4f2", color: "#6b6b70" };
  }
  if (status === "needs_reply") {
    return { text: "needs reply", bg: "#faf6ea", color: "#8a6d1b" };
  }
  // No status supplied: show no pill rather than inventing one.
  return null;
}

export function ChannelFrame({
  channel,
  sender,
  handleOrEmail,
  subject,
  timestamp,
  status = "needs_reply",
  incomingMessage,
  draftReply,
  variant = "default",
  summaryHeadline,
  metrics,
  onAction,
  children,
}: ChannelFrameProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [snapBusy, setSnapBusy] = useState(false);
  const [snapDone, setSnapDone] = useState(false);
  const [snapError, setSnapError] = useState("");

  const safeChannel: ChannelType = channel in CHANNEL_THEMES ? channel : "gmail";
  const theme = CHANNEL_THEMES[safeChannel];
  // Gmail cards are drafts or real mail: no invented "needs reply" pill and no
  // PNG export (Requirement 17.6). Other channels keep both.
  const isGmail = safeChannel === "gmail";
  const statusInfo = isGmail ? null : statusPill(status);

  const handleSaveImage = async () => {
    if (!cardRef.current || snapBusy) return;
    setSnapBusy(true);
    setSnapError("");
    try {
      const dataUrl = await snapElementToPng(cardRef.current, {
        channel: safeChannel,
        sender,
        handleOrEmail,
        subject,
        snippet: incomingMessage || draftReply,
      });
      if (dataUrl) {
        saveSnap({ channel: safeChannel, sender, handleOrEmail, subject, dataUrl });
        const slug = sender
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "");
        downloadPngDataUrl(dataUrl, `${safeChannel}-${slug || "card"}.png`);
        onAction?.({
          action: "save_snap",
          channel: safeChannel,
          sender,
          handleOrEmail,
          subject,
          dataUrl,
        });
        setSnapDone(true);
        setTimeout(() => setSnapDone(false), 1800);
      }
    } catch (error) {
      setSnapError(error instanceof Error ? error.message : "The snapshot could not be saved.");
    } finally {
      setSnapBusy(false);
    }
  };

  return (
    <div
      ref={cardRef}
      style={{
        background: "#ffffff",
        border: "1px solid rgba(15, 23, 42, 0.06)",
        borderRadius: 22,
        boxShadow: "0 10px 30px rgba(15, 23, 42, 0.05)",
        overflow: "hidden",
        color: "#111111",
      }}
    >
      {/* Clean single-line channel chrome */}
      <header
        style={{
          background: "#ffffff",
          borderBottom: "1px solid #f2f2f0",
          padding: "11px 16px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            minWidth: 0,
            flexWrap: "wrap",
          }}
        >
          <ChannelLogo channel={safeChannel} />
          <span
            style={{
              fontSize: 13.5,
              fontWeight: 650,
              color: "#111111",
              letterSpacing: "-0.012em",
            }}
          >
            {theme.label}
          </span>
          <span style={{ fontSize: 12.5, color: "#71717a" }}>
            {sender} · {timestamp}
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {statusInfo && (
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                padding: "3px 9px",
                borderRadius: 9999,
                background: statusInfo.bg,
                color: statusInfo.color,
              }}
            >
              {statusInfo.text}
            </span>
          )}

          {!isGmail && (
            <button
              type="button"
              className="oui-pill-btn oui-press"
              data-snap-hide="true"
              data-snap-button="true"
              onClick={handleSaveImage}
              disabled={snapBusy}
              style={{
                border: "1px solid #e7e7e5",
                background: snapDone ? "#e8f7ee" : "#ffffff",
                color: snapDone ? "#166534" : "#3a3a3e",
                borderRadius: 9999,
                padding: "4px 10px",
                fontSize: 11.5,
                fontWeight: 600,
                cursor: snapBusy ? "wait" : "pointer",
                whiteSpace: "nowrap",
              }}
            >
              {snapBusy ? "Saving..." : snapDone ? "Saved PNG" : "Save PNG"}
            </button>
          )}
          {!isGmail && snapError && <span role="alert" className="oui-snapshot-error">{snapError}</span>}
        </div>
      </header>

      {subject && (
        <div
          style={{
            background: "#ffffff",
            borderBottom: "1px solid #f2f2f0",
            padding: "10px 18px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
          }}
        >
          <span
            style={{
              fontSize: 15,
              fontWeight: 650,
              color: "#111111",
              letterSpacing: "-0.01em",
            }}
          >
            {subject}
          </span>
          {safeChannel === "gmail" && (
            <span style={{ fontSize: 11.5, color: "#98989e" }}>to me</span>
          )}
        </div>
      )}

      <div
        style={{
          backgroundColor: theme.bodyBg,
          backgroundImage: theme.bodyPattern,
          backgroundSize: theme.bodyPattern ? "18px 18px" : undefined,
          borderLeft: theme.leftRail,
          padding: "14px 18px",
          display: "grid",
          gap: 12,
        }}
      >
        {(variant === "gradient" || (metrics && metrics.length > 0)) && (
          <div className="muse-gradient-card" style={{ display: "grid", gap: 14 }}>
            {summaryHeadline && (
              <div style={{ fontSize: 13.5, lineHeight: 1.5, color: "rgba(255, 255, 255, 0.92)", fontWeight: 500 }}>
                {summaryHeadline}
              </div>
            )}
            {metrics && metrics.length > 0 && (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))",
                  gap: 10,
                }}
              >
                {metrics.map((m, idx) => (
                  <div key={`${m.label}-${idx}`} className="muse-metric-tile">
                    <div
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        letterSpacing: "0.06em",
                        textTransform: "uppercase",
                        color: "rgba(255, 255, 255, 0.62)",
                      }}
                    >
                      {m.label}
                    </div>
                    <div
                      style={{
                        fontSize: 20,
                        fontWeight: 700,
                        letterSpacing: "-0.02em",
                        marginTop: 4,
                        color:
                          m.tone === "green"
                            ? "#4ade80"
                            : m.tone === "blue"
                              ? "#93c5fd"
                              : "#ffffff",
                      }}
                    >
                      {m.value}
                    </div>
                    {m.sublabel && (
                      <div style={{ fontSize: 11, color: "rgba(255, 255, 255, 0.58)", marginTop: 2 }}>
                        {m.sublabel}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {incomingMessage && (
          <div
            style={{
              background:
                safeChannel === "gmail" ? "#fafaf9" : "rgba(255,255,255,0.92)",
              border: "1px solid #ececee",
              borderRadius: 12,
              padding: "11px 14px",
              fontSize: 13.5,
              lineHeight: 1.5,
              color: "#111111",
            }}
          >
            {incomingMessage}
          </div>
        )}

        {draftReply && (
          <div
            style={{
              background: "#dff0ff",
              color: "#0b2545",
              borderRadius: 12,
              padding: "11px 14px",
              fontSize: 13.5,
              lineHeight: 1.5,
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 600, opacity: 0.68, marginBottom: 3 }}>
              Draft
            </div>
            {draftReply}
          </div>
        )}

        {children && (
          <div
            style={{
              display: "grid",
              gap: 12,
              background: "transparent",
              padding: 0,
            }}
          >
            {children}
          </div>
        )}
      </div>
    </div>
  );
}

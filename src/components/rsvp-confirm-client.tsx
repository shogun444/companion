"use client";

import { useMemo, useState } from "react";
import { buildGoogleCalendarUrl, buildIcsContent, formatEventSummary, icsFilename, type InviteEventDetails } from "@/lib/gmail/ics";
import type { InvitationAgendaItem } from "@/lib/gmail/invitation";

import { renderInvitationContent, safeEmailImage, type ExportItem } from "@/lib/gmail/export-email";

export interface RsvpEventView {
  highlightItems?: readonly ExportItem[];
  title: string;
  hostName?: string;
  date: string;
  allDay: boolean;
  start?: string;
  end?: string;
  endDate?: string;
  timezone: string;
  location?: string;
  description?: string;
  rsvpNote?: string;
  heroImageUrl?: string;
  agenda?: InvitationAgendaItem[];
  uid?: string;
}

export interface RsvpConfirmClientProps {
  event: RsvpEventView;
  /** Signed opaque token for real POST confirmation (absent in local preview mode). */
  token?: string;
  /** Pre-selected button highlight from `?choice=yes|no` query param — never auto-submitted on GET. */
  suggestedChoice?: "yes" | "no";
  /** Previously recorded response loaded on GET. */
  initialResponse?: "yes" | "no" | null;
  /** True when the host revoked this link. */
  revoked?: boolean;
  /** Local preview inside EmailComposerCard — does NOT write or call any API. */
  previewMode?: boolean;
  onClosePreview?: () => void;
}

const CONFETTI_PIECES = [
  { x: -96, y: -62, r: -42, c: "#111111", d: 0 },
  { x: -74, y: -88, r: 35, c: "#22c55e", d: 30 },
  { x: -52, y: -68, r: -68, c: "#3b82f6", d: 10 },
  { x: -28, y: -96, r: 22, c: "#f59e0b", d: 45 },
  { x: -8, y: -74, r: -28, c: "#ec4899", d: 15 },
  { x: 18, y: -94, r: 54, c: "#14b8a6", d: 40 },
  { x: 44, y: -70, r: -48, c: "#6366f1", d: 20 },
  { x: 68, y: -86, r: 38, c: "#f59e0b", d: 50 },
  { x: 92, y: -58, r: -25, c: "#22c55e", d: 25 },
  { x: -84, y: -28, r: 64, c: "#3b82f6", d: 55 },
  { x: 82, y: -26, r: -56, c: "#ec4899", d: 35 },
  { x: -42, y: -44, r: 18, c: "#10b981", d: 60 },
  { x: 42, y: -42, r: -22, c: "#111111", d: 5 },
  { x: -12, y: -52, r: 44, c: "#f59e0b", d: 25 },
  { x: 14, y: -48, r: -36, c: "#3b82f6", d: 45 },
  { x: -64, y: -50, r: 28, c: "#6366f1", d: 15 },
  { x: 62, y: -50, r: -32, c: "#14b8a6", d: 40 },
  { x: 0, y: -102, r: 12, c: "#22c55e", d: 20 },
];

function triggerIcsDownload(event: InviteEventDetails) {
  try {
    const ics = buildIcsContent(event, { method: "PUBLISH" });
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = icsFilename(event.title);
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    // Missing date/time disables the download button before reaching here.
  }
}

export function RsvpConfirmClient({
  event,
  token,
  suggestedChoice,
  initialResponse = null,
  revoked = false,
  previewMode = false,
  onClosePreview,
}: RsvpConfirmClientProps) {
  const [confirmed, setConfirmed] = useState<"yes" | "no" | null>(initialResponse);
  const [busy, setBusy] = useState<"yes" | "no" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [animNonce, setAnimNonce] = useState(0);

  const timing = formatEventSummary(event);
  const calendarUrl = buildGoogleCalendarUrl(event);
  const [failedHeroes, setFailedHeroes] = useState<string[]>([]);
  const safeHeroUrl = [event.heroImageUrl, ...(event.highlightItems ?? []).map((item) => item.imageUrl)]
    .map(safeEmailImage).find((url) => url && !failedHeroes.includes(url));
  const content = useMemo(() => renderInvitationContent(
    event.description ?? "",
    event.highlightItems ?? [],
    event.agenda,
  ).markup, [event.description, event.highlightItems, event.agenda]);
  const canDownloadIcs = Boolean(event.date && (event.allDay || event.start));
  const mapsUrl = event.location
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.location)}`
    : undefined;

  const submitChoice = async (choice: "yes" | "no") => {
    if (revoked || busy) return;
    setError(null);

    if (previewMode || !token) {
      setConfirmed(choice);
      setAnimNonce((n) => n + 1);
      return;
    }

    setBusy(choice);
    try {
      const res = await fetch("/api/rsvp/respond", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ token, response: choice }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        response?: "yes" | "no";
        error?: string;
      } | null;
      if (!res.ok || !data?.ok || (data.response !== "yes" && data.response !== "no")) {
        setError(data?.error || "Could not record your response. Please try again.");
        return;
      }
      setConfirmed(data.response);
      setAnimNonce((n) => n + 1);
    } catch {
      setError("Network error while recording your response. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      style={{
        width: "100%",
        maxWidth: 660,
        margin: "0 auto",
        background: "#ffffff",
        borderRadius: 24,
        overflow: "hidden",
        color: "#1d1d1f",
        containerType: "inline-size",
        minWidth: 0,
        alignSelf: "safe center",
        fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Inter", system-ui, sans-serif',
        position: "relative",
      }}
    >
      {previewMode && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "9px 18px",
            background: "#f7f7f5",
            fontSize: 12,
            fontWeight: 550,
            color: "#52525b",
          }}
        >
          <span>Local RSVP preview — no response is saved</span>
          {onClosePreview && (
            <button
              type="button"
              onClick={onClosePreview}
              style={{
                border: "none",
                background: "transparent",
                color: "#111111",
                fontWeight: 600,
                fontSize: 12,
                cursor: "pointer",
                padding: "2px 6px",
              }}
            >
              Done
            </button>
          )}
        </div>
      )}

      {safeHeroUrl && (
        <div style={{ width: "100%", height: "clamp(170px, 46cqw, 304px)", background: "#f2f2ef", overflow: "hidden" }}>
          <img
            src={safeHeroUrl}
            onError={() => setFailedHeroes((urls) => [...urls, safeHeroUrl])}
            alt={event.title}
            referrerPolicy="no-referrer"
            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
          />
        </div>
      )}

      <div style={{ padding: "clamp(17px, 5cqw, 32px)", display: "grid", gridTemplateColumns: "minmax(0,1fr)", gap: 20 }}>
        <div>
          <div
            style={{
              fontSize: 15,
              fontWeight: 500,
              letterSpacing: "-0.015em",
              color: "#71717a",
              marginBottom: 6,
            }}
          >
            {event.hostName ? `Invitation from ${event.hostName}` : "Invitation"}
          </div>
          <h1
            style={{
              margin: 0,
              fontSize: "clamp(26px, 5cqw, 32px)",
              lineHeight: 1.18,
              fontWeight: 700,
              letterSpacing: "-0.03em",
              color: "#111111",
            }}
          >
            {event.title}
          </h1>
        </div>

        <div
          style={{
            background: "#f7f7f5",
            borderRadius: 16,
            padding: "14px 16px",
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 194px), 1fr))",
            gap: 14,
          }}
        >
          <div style={{ display: "grid", gap: 2 }}>
            <span style={{ fontSize: 14, fontWeight: 500, color: "#71717a" }}>
              When
            </span>
            <span style={{ fontSize: 14.5, fontWeight: 650, color: "#111111" }}>{timing.dateLabel}</span>
            <span style={{ fontSize: 13, color: "#3f3f46" }}>{timing.timeLabel}</span>
            <span style={{ fontSize: 11.5, color: "#71717a" }}>{timing.timezoneLabel}</span>
          </div>

          {event.location && (
            <div style={{ display: "grid", gap: 2, minWidth: 0, overflowWrap: "anywhere" }}>
              <span style={{ fontSize: 14, fontWeight: 500, color: "#71717a" }}>
                Where
              </span>
              <span style={{ fontSize: 14, fontWeight: 600, color: "#111111" }}>{event.location}</span>
              {mapsUrl && (
                <a
                  href={mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ fontSize: 12.5, fontWeight: 550, color: "#1a56db", textDecoration: "none", marginTop: 4 }}
                >
                  Open in Maps →
                </a>
              )}
            </div>
          )}
        </div>

        {revoked ? (
          <div
            role="status"
            style={{
              background: "#f7f7f5",
              borderRadius: 16,
              padding: "16px 18px",
              fontSize: 14,
              color: "#52525b",
              textAlign: "center",
            }}
          >
            This invitation link has been revoked by the host.
          </div>
        ) : (
          <div
            style={{
              position: "relative",
              padding: "4px 0",
              display: "grid",
              gap: 14,
            }}
          >
            {confirmed === "yes" && (
              <div key={`confetti-${animNonce}`} className="oui-rsvp-confetti" aria-hidden="true">
                {CONFETTI_PIECES.map((p, idx) => (
                  <span
                    key={idx}
                    className="oui-rsvp-confetti-piece"
                    style={
                      {
                        "--tx": `${p.x}px`,
                        "--ty": `${p.y}px`,
                        "--rot": `${p.r}deg`,
                        "--delay": `${p.d}ms`,
                        background: p.c,
                      } as React.CSSProperties
                    }
                  />
                ))}
              </div>
            )}

            {confirmed === "yes" && (
              <div key={`yes-msg-${animNonce}`} role="status" className="oui-rsvp-status-enter" style={{ display: "grid", gap: 4 }}>
                <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: "-0.02em", color: "#111111" }}>
                  <span aria-hidden="true">&#x1F44D;</span> You&rsquo;re in!
                </div>
                <div style={{ fontSize: 13.5, color: "#52525b" }}>
                  {previewMode ? "Previewing confirmed attendance." : "Your response has been saved. We look forward to seeing you."}
                </div>
              </div>
            )}

            {confirmed === "no" && (
              <div key={`no-msg-${animNonce}`} role="status" className="oui-rsvp-status-enter" style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <span className="oui-rsvp-broken-heart" aria-hidden="true">
                  <svg width="34" height="34" viewBox="0 0 24 24" fill="#ff3b30" stroke="#d92031" strokeWidth="1.1" strokeLinejoin="round">
                    <path d="M10.9 4.7C7.1.8 1.5 3.6 1.5 8.6c0 3.6 3.7 7 9.1 12.2l1.3-6.6-3-2.1z" />
                    <path d="M13.1 4.7C16.9.8 22.5 3.6 22.5 8.6c0 3.6-3.7 7-9.8 12.2l1.7-7.4-3.1-2.1z" />
                  </svg>
                </span>
                <div style={{ display: "grid", gap: 2 }}>
                  <div style={{ fontSize: 16, fontWeight: 650, letterSpacing: "-0.02em", color: "#111111" }}>
                    Maybe next time.
                  </div>
                  <div style={{ fontSize: 13, color: "#52525b" }}>
                    {previewMode ? "Previewing declined response." : "Your response has been saved."}
                  </div>
                </div>
              </div>
            )}

            {!confirmed && (
              <div style={{ fontSize: 19, fontWeight: 650, letterSpacing: "-.03em", color: "#1d1d1f" }}>
                Confirm your response
              </div>
            )}

            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              <button
                type="button"
                disabled={busy !== null}
                aria-pressed={confirmed === "yes"}
                className="oui-press"
                onClick={() => void submitChoice("yes")}
                style={{
                  border: 0,
                  background: (confirmed ?? suggestedChoice ?? "yes") === "yes" ? "#1d1d1f" : "#efeff2",
                  color: (confirmed ?? suggestedChoice ?? "yes") === "yes" ? "#ffffff" : "#1d1d1f",
                  borderRadius: 9999,
                  padding: "10px 20px",
                  fontSize: 13.5,
                  fontWeight: 600,
                  letterSpacing: "-0.01em",
                  cursor: busy ? "not-allowed" : "pointer",
                  opacity: busy === "no" ? 0.6 : 1,
                }}
              >
                {busy === "yes" ? "Saving…" : confirmed === "yes" ? "Going" : "Yes, I'll be there"}
              </button>

              <button
                type="button"
                disabled={busy !== null}
                aria-pressed={confirmed === "no"}
                className="oui-press"
                onClick={() => void submitChoice("no")}
                style={{
                  border: 0,
                  background: (confirmed ?? suggestedChoice ?? "yes") === "no" ? "#1d1d1f" : "#efeff2",
                  color: (confirmed ?? suggestedChoice ?? "yes") === "no" ? "#ffffff" : "#1d1d1f",
                  borderRadius: 9999,
                  padding: "10px 20px",
                  fontSize: 13.5,
                  fontWeight: 600,
                  letterSpacing: "-0.01em",
                  cursor: busy ? "not-allowed" : "pointer",
                  opacity: busy === "yes" ? 0.6 : 1,
                }}
              >
                {busy === "no" ? "Saving…" : confirmed === "no" ? "Can't make it" : "Sorry, I can't make it"}
              </button>
            </div>

            {event.rsvpNote && (
              <div style={{ fontSize: 12, color: "#71717a" }}>{event.rsvpNote}</div>
            )}

            {error && (
              <div role="alert" style={{ fontSize: 12.5, fontWeight: 500, color: "#b91c1c" }}>
                {error}
              </div>
            )}
          </div>
        )}

        {(calendarUrl || canDownloadIcs) && (
          <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap", paddingTop: 2 }}>
            {calendarUrl && (
              <a
                href={calendarUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{ fontSize: 13, fontWeight: 600, color: "#1a56db", textDecoration: "none" }}
              >
                Add to Google Calendar →
              </a>
            )}
            {canDownloadIcs && (
              <button
                type="button"
                onClick={() => triggerIcsDownload(event)}
                style={{
                  border: "none",
                  background: "transparent",
                  padding: 0,
                  fontSize: 13,
                  fontWeight: 600,
                  color: "#52525b",
                  cursor: "pointer",
                }}
              >
                Download .ics
              </button>
            )}
          </div>
        )}

        {/* Render only the escaped, link-checked template shared with outgoing Gmail. */}
        {content.trim() && (
          <div className="oui-invitation-content" dangerouslySetInnerHTML={{ __html: content }} />
        )}
      </div>
    </div>
  );
}

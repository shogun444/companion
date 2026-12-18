"use client";

import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from "react";
import type { GmailSource } from "@/lib/gmail/summary-context";

export interface GmailShareDialogProps {
  open: boolean;
  sources: GmailSource[];
  accountEmail?: string;
  onConfirm: () => void;
  onCancel: () => void;
  /**
   * Caller-specific wording. "summary" (default): the digest, which goes
   * through /api/chat and is saved in OpenUI Cloud history. "draft-reply":
   * /api/assist/draft-reply, which stores no chat turns.
   */
  purpose?: "summary" | "draft-reply";
}

/** Multicolor Gmail "M" glyph (same paths as the InlineComposer GmailGlyph). */
function GmailGlyph({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M2 18V8.5l4.5 3.4V19H3a1 1 0 0 1-1-1Z" />
      <path fill="#34A853" d="M17.5 19v-7.1L22 8.5V18a1 1 0 0 1-1 1h-3.5Z" />
      <path fill="#FBBC05" d="M17.5 11.9V6.8l2.58-1.94A1.2 1.2 0 0 1 22 5.82V8.5l-4.5 3.4Z" />
      <path fill="#EA4335" d="M6.5 11.9 12 16l5.5-4.1V6.8L12 10.9 6.5 6.8v5.1Z" />
      <path fill="#C5221F" d="M2 8.5V5.82a1.2 1.2 0 0 1 1.92-.96L6.5 6.8v5.1L2 8.5Z" />
    </svg>
  );
}

/** Splits "Name <email>" into its parts; a bare address yields an empty name. */
function splitSender(from: string): { name: string; email: string } {
  const value = (from ?? "").trim();
  const match = /^(.*?)\s*<([^<>]+)>$/.exec(value);
  if (match) {
    const name = match[1].replace(/^"(.*)"$/, "$1").trim();
    return { name, email: match[2].trim() };
  }
  return { name: "", email: value };
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const backdropStyle: CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 1000,
  background: "rgba(17, 17, 17, 0.28)",
  display: "grid",
  placeItems: "center",
  padding: 16,
};

const cardStyle: CSSProperties = {
  width: "100%",
  maxWidth: 440,
  maxHeight: "calc(100vh - 32px)",
  overflowY: "auto",
  background: "var(--oui-card-bg, #ffffff)",
  color: "var(--oui-text, #111111)",
  border: "1px solid var(--oui-divider, #eaeae7)",
  borderRadius: 16,
  boxShadow: "0 18px 48px rgba(17, 17, 17, 0.18)",
  padding: "18px 20px",
  display: "grid",
  gap: 14,
};

const ellipsis: CSSProperties = {
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  minWidth: 0,
};

const ellipsisInline: CSSProperties = { ...ellipsis };

function buttonStyle(primary: boolean, disabled: boolean): CSSProperties {
  return {
    background: primary ? "#111111" : "#ffffff",
    color: primary ? "#ffffff" : "#111111",
    border: primary ? "1px solid #111111" : "1px solid var(--oui-divider, #eaeae7)",
    padding: "8px 16px",
    borderRadius: 9999,
    fontSize: 13,
    fontWeight: 600,
    cursor: disabled ? "not-allowed" : "pointer",
    opacity: disabled ? 0.6 : 1,
    whiteSpace: "nowrap",
  };
}

export function GmailShareDialog({
  open,
  sources,
  accountEmail,
  onConfirm,
  onCancel,
  purpose = "summary",
}: GmailShareDialogProps) {
  const titleId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmedRef = useRef(false);
  const [confirmed, setConfirmed] = useState(false);
  const [prevOpen, setPrevOpen] = useState(open);

  // Reset the double-confirm guard each time the dialog opens.
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) setConfirmed(false);
  }

  const cancelLatest = useRef(onCancel);
  useEffect(() => {
    cancelLatest.current = onCancel;
  }, [onCancel]);

  // Focus Cancel on open; restore the previously focused element on close.
  useEffect(() => {
    if (!open) return;
    confirmedRef.current = false;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelRef.current?.focus();
    return () => {
      if (previous && previous.isConnected) previous.focus();
    };
  }, [open]);

  // Escape cancels; Tab is trapped inside the dialog.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        cancelLatest.current();
        return;
      }
      if (event.key !== "Tab") return;
      const root = dialogRef.current;
      if (!root) return;
      const items = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!root.contains(active)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const handleConfirm = useCallback(() => {
    if (confirmedRef.current) return;
    confirmedRef.current = true;
    setConfirmed(true);
    onConfirm();
  }, [onConfirm]);

  if (!open) return null;

  const n = sources.length;
  const noun = n === 1 ? "email" : "emails";
  const isDraft = purpose === "draft-reply";
  const title = isDraft ? "Share this email with AI?" : "Share these emails with AI?";
  const disclosure = isDraft
    ? `The full text of this ${noun} will be sent to the selected AI model through OpenUI Gateway to draft a reply. It is not saved in OpenUI Cloud history. Nothing is sent until you choose Share.`
    : `The full text of these ${n} ${noun} will be sent to the selected AI model through OpenUI Gateway to write the summary, and saved in this chat's OpenUI Cloud history. Nothing is sent until you choose Share.`;
  const footnote = isDraft
    ? "No email will be sent. You review the draft before sending."
    : "No email will be sent or changed.";
  const confirmLabel = isDraft ? "Share and draft" : "Share and summarize";

  return (
    <div
      style={backdropStyle}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        style={cardStyle}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span
            style={{
              width: 32,
              height: 32,
              borderRadius: 10,
              border: "1px solid var(--oui-divider, #eaeae7)",
              background: "#ffffff",
              display: "grid",
              placeItems: "center",
              flexShrink: 0,
            }}
          >
            <GmailGlyph />
          </span>
          <div style={{ display: "grid", gap: 2, minWidth: 0 }}>
            <h2 id={titleId} style={{ margin: 0, fontSize: 16, fontWeight: 700, letterSpacing: "-0.01em" }}>
              {title}
            </h2>
            {accountEmail ? (
              <span style={{ ...ellipsis, fontSize: 12, color: "var(--oui-muted, #6b6b70)" }}>
                {accountEmail}
              </span>
            ) : null}
          </div>
        </div>

        <ul
          aria-label={`${n} ${noun} to share`}
          style={{
            listStyle: "none",
            margin: 0,
            padding: 0,
            border: "1px solid var(--oui-divider, #eaeae7)",
            borderRadius: 12,
            overflow: "hidden",
          }}
        >
          {sources.map((source, index) => {
            const sender = splitSender(source.from);
            return (
              <li
                key={`${source.messageId || source.threadId}-${index}`}
                style={{
                  display: "grid",
                  gap: 2,
                  padding: "9px 12px",
                  borderTop: index === 0 ? "none" : "1px solid var(--oui-divider, #eaeae7)",
                  fontSize: 13,
                }}
              >
                <span style={{ ...ellipsis, display: "flex", gap: 6, alignItems: "baseline" }}>
                  <span style={{ fontWeight: 600, flexShrink: 0, maxWidth: "60%", ...ellipsisInline }}>
                    {sender.name || sender.email || "Unknown sender"}
                  </span>
                  {sender.name && sender.email ? (
                    <span style={{ ...ellipsisInline, color: "var(--oui-muted, #6b6b70)", fontSize: 12 }}>
                      {sender.email}
                    </span>
                  ) : null}
                </span>
                <span style={{ ...ellipsis, color: "var(--oui-muted, #6b6b70)" }}>
                  {source.subject || "(no subject)"}
                </span>
              </li>
            );
          })}
        </ul>

        <div id={descId} style={{ display: "grid", gap: 6, fontSize: 13, lineHeight: 1.45 }}>
          <p style={{ margin: 0 }}>{disclosure}</p>
          <p style={{ margin: 0, color: "var(--oui-muted, #6b6b70)" }}>{footnote}</p>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
          <button ref={cancelRef} type="button" style={buttonStyle(false, false)} onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            style={buttonStyle(true, confirmed)}
            disabled={confirmed}
            aria-disabled={confirmed}
            onClick={handleConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export default GmailShareDialog;

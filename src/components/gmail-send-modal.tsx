"use client";

// Final preview before sending through Gmail (Requirements 16.13, 16.14).
// Shows the exact From, To, Cc, Subject, and Body that will be sent. Send is
// offered only when `gmail.send` is granted; otherwise "Allow sending" links
// to the incremental authorization. Nothing is sent until the user confirms.

import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { previewArtwork } from "@/lib/gmail/stationery";
import { ActionStatus } from "@/components/kit/display";
import type { SendBlock } from "@/lib/gmail/draft-session";
import { validRichRecipient, type RichDraft, type RichDraftEdit } from "@/lib/gmail/rich-draft";

export interface GmailSendPreview {
  mode: "reply" | "export";
  from: string;
  to: string[];
  cc?: string[];
  subject: string;
  /** Plain-text body (the text alternative for exports). */
  body: string;
  /** Export only: our own escaped HTML, previewed in a sandboxed iframe. */
  html?: string;
  reportCsv?: import("@/lib/documents/report-csv").CsvAttachment;
  scorePdf?: {filename:string;data:string};
}

export interface GmailSendModalProps {
  preview: GmailSendPreview | null;
  richDraft?: RichDraft;
  onEditRichDraft?: (edit: RichDraftEdit) => void;
  canSend: boolean;
  busy: boolean;
  error: string | null;
  /** Why sending is unavailable (same reason the composer card shows), with its next action. */
  block?: SendBlock | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ALLOW_SENDING_URL = "/api/gmail/auth/start?mode=send";

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), iframe, [tabindex]:not([tabindex="-1"])';

const backdropStyle: CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 1000,
  background: "rgba(17, 17, 17, 0.28)",
  backdropFilter: "blur(6px)",
  WebkitBackdropFilter: "blur(6px)",
  display: "grid",
  placeItems: "center",
  padding: 16,
};

const cardStyle: CSSProperties = {
  width: "100%",
  maxWidth: 680,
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

const labelStyle: CSSProperties = { fontSize: 12, fontWeight: 600, color: "#6b6b70", whiteSpace: "nowrap" };
const valueStyle: CSSProperties = { fontSize: 13, color: "#18181b", overflowWrap: "anywhere", minWidth: 0 };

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
    textDecoration: "none",
    display: "inline-flex",
    alignItems: "center",
  };
}

export function GmailSendModal({ preview, richDraft, onEditRichDraft, canSend, busy, error, block, onConfirm, onCancel }: GmailSendModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const open = preview !== null;
  const [showText, setShowText] = useState(false);
  const previewKey = richDraft?.id ?? preview;
  const [prevPreview, setPrevPreview] = useState(previewKey);
  if (previewKey !== prevPreview) {
    setPrevPreview(previewKey);
    setShowText(false);
  }

  const cancelLatest = useRef(onCancel);
  const busyLatest = useRef(busy);
  useEffect(() => {
    cancelLatest.current = onCancel;
    busyLatest.current = busy;
  }, [onCancel, busy]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelRef.current?.focus();
    return () => {
      if (previous && previous.isConnected) previous.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!busyLatest.current) cancelLatest.current();
        return;
      }
      if (event.key !== "Tab") return;
      const root = dialogRef.current;
      if (!root) return;
      const items = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) return;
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

  if (!preview) return null;

  const isExport = preview.mode === "export";
  const hasHtml = typeof preview.html === "string" && preview.html !== "";
  const rows: [string, string][] = [
    ["From", preview.from || "Your connected Gmail account"],
  ];
  if (!richDraft) rows.push(["To", preview.to.join(", ")]);
  if (preview.cc && preview.cc.length > 0) rows.push(["Cc", preview.cc.join(", ")]);
  if (!richDraft) rows.push(["Subject", preview.subject || "(no subject)"]);
  if(preview.reportCsv) rows.push(["CSV attachment",preview.reportCsv.filename + " (all columns)"]);
  if(preview.scorePdf) rows.push(["PDF attachment",preview.scorePdf.filename]);
  const sendDisabled = busy || Boolean(richDraft && (!preview.subject || !validRichRecipient(richDraft.recipient)));
  const inputsDisabled = busy || richDraft?.status === "uncertain";

  return (
    <div
      className="oui-fade-in"
      style={backdropStyle}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      }}
    >
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="oui-modal-pop" style={cardStyle}>
        <h2 id={titleId} style={{ margin: 0, fontSize: 16, fontWeight: 700, letterSpacing: "-0.01em" }}>
          {preview.scorePdf ? "Review your score email" : isExport ? "Review your results email" : "Send this email?"}
        </h2>

        <dl
          style={{
            margin: 0,
            display: "grid",
            gridTemplateColumns: "auto 1fr",
            columnGap: 12,
            rowGap: 6,
            alignItems: "baseline",
          }}
        >
          {rows.map(([label, value]) => (
            <div key={label} style={{ display: "contents" }}>
              <dt style={labelStyle}>{label}</dt>
              <dd style={{ ...valueStyle, margin: 0 }}>{value}</dd>
            </div>
          ))}
        </dl>

        {richDraft && (
          <div className="oui-rich-draft-fields">
            <label>
              To
              <input type="email" value={richDraft.recipient} maxLength={254} required disabled={inputsDisabled} onChange={(event) => onEditRichDraft?.({ recipient: event.target.value })} />
            </label>
            <label>
              Subject
              <input value={richDraft.subject} maxLength={150} required disabled={inputsDisabled} onChange={(event) => onEditRichDraft?.({ subject: event.target.value })} />
            </label>
            <label>
              Intro (optional)
              <textarea value={richDraft.intro} maxLength={2000} rows={2} disabled={inputsDisabled} onChange={(event) => onEditRichDraft?.({ intro: event.target.value })} />
            </label>
          </div>
        )}

        {hasHtml && (
          <div style={{ display: "flex", gap: 6 }} role="group" aria-label="Preview format">
            <button
              type="button"
              aria-pressed={!showText}
              onClick={() => setShowText(false)}
              style={{ ...buttonStyle(!showText, false), padding: "4px 12px", fontSize: 12 }}
            >
              Email preview
            </button>
            <button
              type="button"
              aria-pressed={showText}
              onClick={() => setShowText(true)}
              style={{ ...buttonStyle(showText, false), padding: "4px 12px", fontSize: 12 }}
            >
              Text version
            </button>
          </div>
        )}

        {hasHtml && !showText ? (
          // Our own escaped HTML. sandbox="" blocks scripts, forms, and same-origin access.
          <iframe
            title="Email preview"
            sandbox=""
            srcDoc={previewArtwork(preview.html ?? "")}
            referrerPolicy="no-referrer"
            style={{
              width: "100%",
              height: 440,
              border: "none",
              borderRadius: 14,
              background: "white",
            }}
          />
        ) : (
          <div
            aria-label="Email body"
            style={{
              whiteSpace: "pre-wrap",
              overflowWrap: "anywhere",
              fontSize: 13.5,
              lineHeight: 1.55,
              color: "#27272a",
              background: "#f7f7f5",
              borderRadius: 12,
              padding: "12px 14px",
              maxHeight: 320,
              overflowY: "auto",
            }}
          >
            {preview.body || "(empty body)"}
          </div>
        )}

        {error && <ActionStatus state="error" label={error} />}
        {richDraft?.status === "uncertain" && !error && (
          <ActionStatus state="error" label="Check Gmail Sent before retrying. A retry uses the same send request." />
        )}
        {!canSend && (
          <p role="status" style={{ margin: 0, fontSize: 12.5, color: "#6b6b70" }}>
            {block && block.code !== "error"
              ? block.label
              : "Sending isn\u2019t allowed for this Gmail account yet. Allow sending, then try again."}
          </p>
        )}
        {canSend && block?.code === "error" && !error && (
          <p role="status" style={{ margin: 0, fontSize: 12.5, color: "#6b6b70" }}>
            {block.label}
          </p>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {busy && <ActionStatus state="working" label="Sending…" />}
          <button ref={cancelRef} type="button" disabled={busy} className="oui-pill-btn oui-press" style={buttonStyle(false, busy)} onClick={onCancel}>
            Cancel
          </button>
          {canSend ? (
            <button
              type="button"
              disabled={sendDisabled}
              aria-busy={busy}
              className="oui-press"
              style={buttonStyle(true, sendDisabled)}
              onClick={() => {
                if (!sendDisabled) onConfirm();
              }}
            >
              {richDraft?.status === "uncertain" || block?.code === "error" ? "Try again" : "Send"}
            </button>
          ) : block?.action?.href ? (
            <a href={block.action.href} className="oui-press" style={buttonStyle(true, false)}>
              {block.action.label}
            </a>
          ) : (
            <a href={ALLOW_SENDING_URL} className="oui-press" style={buttonStyle(true, false)}>
              Allow sending
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

export default GmailSendModal;

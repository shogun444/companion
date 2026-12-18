"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { sendBlockReason, type SendBlockAction } from "@/lib/gmail/draft-session";
import { useDraftTurn, useGmailSendStatus } from "@/lib/gmail/status-store";
import { buildDraftEmail } from "@/lib/gmail/export-email";

export type EmailTone = "Concise" | "Warm" | "Formal" | "Casual";

export interface EmailComposerCardProps {
  /**
   * Draft ID written in the program. Ignored: the card takes its draft ID
   * only from the host (DraftTurnContext / the host's turn mapping).
   */
  draftId?: string;
  recipients: string[];
  subject: string;
  draft: string;
  summaryLeftLabel?: string;
  summaryLeftValue?: string;
  summaryRightLabel?: string;
  summaryRightValue?: string;
  helperText?: string;
  defaultTone?: EmailTone;
  toneVariants?: Partial<Record<EmailTone, string>>;
}

const TONES: EmailTone[] = ["Concise", "Warm", "Formal", "Casual"];

function dispatchHostAction(type: string, params: Record<string, unknown>) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("smart-inbox:host-action", {
      detail: { type, params },
    }),
  );
}

function adaptDraftTone(
  baseDraft: string,
  tone: EmailTone,
  variants?: Partial<Record<EmailTone, string>>,
): string {
  if (variants?.[tone]) return variants[tone]!;

  // Smoothly adapt opening & closing phrasing if no explicit variant was supplied.
  const lines = baseDraft.split("\n");
  if (lines.length === 0) return baseDraft;

  const trimmed = baseDraft.trim();
  if (tone === "Warm") {
    return trimmed
      .replace(/^Hi ([^\n,]+),/i, "Hey $1 — hope your week is going great!")
      .replace(/Best regards,|Best,|Thanks,/i, "Warmly,");
  }
  if (tone === "Formal") {
    return trimmed
      .replace(/^Hi ([^\n,]+),/i, "Dear $1,")
      .replace(/^Hey ([^\n—\n]+)[—-]?[^\n]*/i, "Dear $1,")
      .replace(/Warmly,|Cheers,|Best,/i, "Sincerely,");
  }
  if (tone === "Casual") {
    return trimmed
      .replace(/^Dear ([^\n,]+),/i, "Hey $1,")
      .replace(/^Hi ([^\n,]+),/i, "Hey $1,")
      .replace(/Best regards,|Sincerely,|Warmly,/i, "Cheers,");
  }
  return baseDraft;
}

export function EmailComposerCard({
  recipients: initialRecipients,
  subject: initialSubject,
  draft: initialDraft,
  summaryLeftLabel,
  summaryLeftValue,
  summaryRightLabel,
  summaryRightValue,
  helperText,
  defaultTone = "Concise",
  toneVariants,
}: EmailComposerCardProps) {
  // The draft ID comes only from the host: its own drafts via context, and
  // adopted model cards via the turn mapping in the send-status store.
  const turn = useDraftTurn();
  const sendStatus = useGmailSendStatus();
  const turnDraft = turn ? sendStatus.turnDrafts[turn.turnId] : undefined;
  const draftId = turn?.hostDraftId ?? turnDraft?.draftId;

  const [recipients, setRecipients] = useState<string[]>(
    () => turnDraft?.to ?? (initialRecipients ?? []).filter(Boolean),
  );
  // Recipients follow the host when it normalizes them ("me" → the account) or
  // rewrites them ("send it to me"). Adjusted during render, not in an effect.
  const [syncedRev, setSyncedRev] = useState<string | null>(
    () => (turnDraft ? `${turnDraft.draftId}:${turnDraft.rev}` : null),
  );
  const hostRev = turnDraft ? `${turnDraft.draftId}:${turnDraft.rev}` : null;
  if (hostRev !== null && hostRev !== syncedRev) {
    setSyncedRev(hostRev);
    setRecipients(turnDraft!.to);
  }
  const [recipientInput, setRecipientInput] = useState("");
  const [subject, setSubject] = useState(initialSubject ?? "");
  const [tone, setTone] = useState<EmailTone>(defaultTone);
  const [draft, setDraft] = useState(initialDraft ?? "");
  const [sourceDraft, setSourceDraft] = useState(initialDraft ?? "");
  const [sourceSubject, setSourceSubject] = useState(initialSubject ?? "");
  if (sourceDraft !== (initialDraft ?? "")) {
    if (draft === sourceDraft) setDraft(initialDraft ?? "");
    setSourceDraft(initialDraft ?? "");
  }
  if (sourceSubject !== (initialSubject ?? "")) {
    if (subject === sourceSubject) setSubject(initialSubject ?? "");
    setSourceSubject(initialSubject ?? "");
  }
  const email = useMemo(() => buildDraftEmail(draft, turn?.emailItems), [draft, turn?.emailItems]);
  const emailHtml = email.text.trim() ? email.html : "";
  const [editText, setEditText] = useState(false);
  const [copied, setCopied] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const draftRef = useRef<HTMLTextAreaElement>(null);
  const recipientInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (menuRef.current && target && !menuRef.current.contains(target)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    const el = draftRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(el.scrollHeight, 168)}px`;
  }, [draft, editText, emailHtml]);

  // A model card in a saved turn asks the host to adopt it (validate it and
  // assign a draft ID). The host reads the turn's own program, not these props.
  const turnChatId = turn?.chatId;
  const turnId = turn?.turnId;
  const needsAdoption = Boolean(turn && !turn.hostDraftId && !turnDraft);
  useEffect(() => {
    if (!needsAdoption || !turnId) return;
    dispatchHostAction("DraftGenerated", { chatId: turnChatId, turnId });
  }, [needsAdoption, turnChatId, turnId]);

  const draftStatus = draftId ? sendStatus.statuses[draftId] : undefined;
  const isSent = Boolean(draftId && (sendStatus.sent.has(draftId) || draftStatus === "sent"));
  const pendingRecipient = recipientInput.trim().replace(/,$/, "").trim();
  const block = sendBlockReason(
    draftId
      ? {
          to: pendingRecipient && !recipients.includes(pendingRecipient) ? [...recipients, pendingRecipient] : recipients,
          body: email.text,
          status: isSent ? "sent" : (draftStatus ?? "editing"),
          verified: true,
        }
      : null,
    { state: sendStatus.state, canSend: sendStatus.canSend },
  );
  // A failed send can be retried from the Send button itself.
  const canSendHere = Boolean(draftId) && (!block || block.code === "error");
  const sendTitle = block ? block.label : "Review and send via Gmail";

  const runBlockAction = (action: SendBlockAction) => {
    if (action.focus === "recipient") recipientInputRef.current?.focus();
    else if (action.focus === "body") draftRef.current?.focus();
    else if (action.retry) handleSend();
  };

  // The host uses these same fields when a typed follow-up opens approval.
  useEffect(() => {
    if (!draftId) return;
    dispatchHostAction("DraftEdited", { draftId, to: recipients, subject, body: draft, tone });
  }, [draftId, recipients, subject, draft, tone]);

  const hasSummaryStrip = Boolean(
    summaryLeftLabel ||
      summaryLeftValue ||
      summaryRightLabel ||
      summaryRightValue ||
      helperText,
  );

  const addRecipient = (raw: string) => {
    const cleaned = raw.trim().replace(/,$/, "").trim();
    if (!cleaned) return;
    if (!recipients.includes(cleaned)) {
      setRecipients((prev) => [...prev, cleaned]);
    }
    setRecipientInput("");
  };

  const removeRecipient = (email: string) => {
    setRecipients((prev) => prev.filter((r) => r !== email));
  };

  const handleToneChange = (nextTone: EmailTone) => {
    setTone(nextTone);
    setDraft((prev) => adaptDraftTone(prev, nextTone, toneVariants));
  };

  // Writes to the clipboard once here; the host is told whether that worked so
  // it only shows a toast (alreadyCopied) or retries / reports a failure.
  const copyAndNotify = async (text: string): Promise<boolean> => {
    let alreadyCopied = false;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        alreadyCopied = true;
      }
    } catch {
      alreadyCopied = false;
    }
    dispatchHostAction(
      "CopyDraft",
      alreadyCopied ? { text, alreadyCopied: true } : { text },
    );
    return alreadyCopied;
  };

  const currentRecipients = (): string[] => {
    const pending = recipientInput.trim().replace(/,$/, "").trim();
    return pending && !recipients.includes(pending)
      ? [...recipients, pending]
      : recipients;
  };

  const handleCopy = async () => {
    const ok = await copyAndNotify(draft);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  const handleCopyFull = async () => {
    const full = `To: ${currentRecipients().join(", ")}\nSubject: ${subject}\n\n${draft}`;
    setMenuOpen(false);
    await copyAndNotify(full);
  };

  const handleSend = () => {
    setMenuOpen(false);
    if (!canSendHere || !draftId) return;
    dispatchHostAction("SendEmail", { draftId, to: currentRecipients(), subject, body: draft });
  };

  return (
    <div style={{ display: "grid", gap: 14, color: "#18181b" }}>
      {/* Light Neutral Summary Banner (Image 3 style) */}
      {hasSummaryStrip && (
        <div
          style={{
            background: "#f7f7f5",
            border: "none",
            borderRadius: 18,
            padding: "14px 18px",
            display: "grid",
            gap: 8,
          }}
        >
          {(summaryLeftValue || summaryRightValue) && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 24,
                flexWrap: "wrap",
              }}
            >
              {(summaryLeftLabel || summaryLeftValue) && (
                <div style={{ display: "grid", gap: 2 }}>
                  {summaryLeftLabel && (
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 500,
                        color: "#6b6b70",
                        letterSpacing: "-0.005em",
                      }}
                    >
                      {summaryLeftLabel}
                    </span>
                  )}
                  {summaryLeftValue && (
                    <span
                      style={{
                        fontSize: 16.5,
                        fontWeight: 650,
                        color: "#111111",
                        letterSpacing: "-0.02em",
                        lineHeight: 1.25,
                      }}
                    >
                      {summaryLeftValue}
                    </span>
                  )}
                </div>
              )}

              {summaryLeftValue && summaryRightValue && (
                <div
                  style={{
                    width: 1,
                    height: 30,
                    background: "#e2e2df",
                  }}
                />
              )}

              {(summaryRightLabel || summaryRightValue) && (
                <div style={{ display: "grid", gap: 2 }}>
                  {summaryRightLabel && (
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 500,
                        color: "#6b6b70",
                        letterSpacing: "-0.005em",
                      }}
                    >
                      {summaryRightLabel}
                    </span>
                  )}
                  {summaryRightValue && (
                    <span
                      style={{
                        fontSize: 16.5,
                        fontWeight: 650,
                        color: "#111111",
                        letterSpacing: "-0.02em",
                        lineHeight: 1.25,
                      }}
                    >
                      {summaryRightValue}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {helperText && (
            <div
              style={{
                fontSize: 12.5,
                color: "#6b6b70",
                lineHeight: 1.45,
                letterSpacing: "-0.006em",
              }}
            >
              {helperText}
            </div>
          )}
        </div>
      )}

      {/* Recipients with Rounded Lighter Neutral Pills */}
      <div style={{ display: "grid", gap: 6 }}>
        <label
          style={{
            fontSize: 12.5,
            fontWeight: 600,
            color: "#3f3f46",
            letterSpacing: "-0.01em",
          }}
        >
          Recipients
        </label>
        <div
          className="oui-field-surface"
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 6,
            padding: "8px 12px",
            borderRadius: 16,
            border: "none",
            background: "#f7f7f5",
            minHeight: 44,
          }}
        >
          {recipients.map((email) => (
            <span
              key={email}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                background: "#ffffff",
                border: "none",
                boxShadow: "0 1px 2px rgba(0, 0, 0, 0.05)",
                borderRadius: 9999,
                padding: "4px 10px 4px 11px",
                fontSize: 13,
                fontWeight: 500,
                color: "#18181b",
                letterSpacing: "-0.008em",
              }}
            >
              <span>{email}</span>
              <button
                type="button"
                aria-label={`Remove ${email}`}
                onClick={() => removeRecipient(email)}
                style={{
                  border: "none",
                  background: "transparent",
                  color: "#8e8e93",
                  padding: 0,
                  cursor: "pointer",
                  fontSize: 13,
                  lineHeight: 1,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                ×
              </button>
            </span>
          ))}

          <input
            ref={recipientInputRef}
            type="text"
            value={recipientInput}
            onChange={(e) => setRecipientInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === ",") {
                e.preventDefault();
                addRecipient(recipientInput);
              } else if (
                e.key === "Backspace" &&
                !recipientInput &&
                recipients.length > 0
              ) {
                setRecipients((prev) => prev.slice(0, -1));
              }
            }}
            onBlur={() => {
              if (recipientInput.trim()) addRecipient(recipientInput);
            }}
            placeholder={
              recipients.length === 0 ? "Add recipient email..." : "Add..."
            }
            style={{
              flex: 1,
              minWidth: 110,
              border: "none",
              outline: "none",
              background: "transparent",
              fontSize: 13,
              color: "#18181b",
              padding: "3px 4px",
            }}
          />
        </div>
      </div>

      {/* Subject */}
      <div style={{ display: "grid", gap: 6 }}>
        <label
          style={{
            fontSize: 12.5,
            fontWeight: 600,
            color: "#3f3f46",
            letterSpacing: "-0.01em",
          }}
        >
          Subject
        </label>
        <input
          type="text"
          className="oui-field-surface"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          style={{
            width: "100%",
            borderRadius: 16,
            border: "none",
            background: "#f7f7f5",
            padding: "11px 15px",
            fontSize: 14,
            fontWeight: 550,
            color: "#111111",
            letterSpacing: "-0.012em",
            outline: "none",
          }}
        />
      </div>

      {/* Tone Selector Pill */}
      <div>
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 2,
            background: "#f7f7f5",
            border: "none",
            borderRadius: 9999,
            padding: 3,
          }}
        >
          {TONES.map((item) => {
            const active = tone === item;
            return (
              <button
                key={item}
                type="button"
                className="oui-press"
                onClick={() => handleToneChange(item)}
                style={{
                  border: "none",
                  borderRadius: 9999,
                  padding: "5px 14px",
                  fontSize: 12.5,
                  fontWeight: 600,
                  letterSpacing: "-0.01em",
                  cursor: "pointer",
                  background: active ? "#18181b" : "transparent",
                  color: active ? "#ffffff" : "#52525b",
                  transition: "background-color 140ms ease, color 140ms ease",
                }}
              >
                {item}
              </button>
            );
          })}
        </div>
      </div>

      {/* Email Draft Body */}
      <div style={{ display: "grid", gap: 6 }}>
        <label
          style={{
            fontSize: 12.5,
            fontWeight: 600,
            color: "#3f3f46",
            letterSpacing: "-0.01em",
          }}
        >
          Email Draft
        </label>
        {emailHtml && (
          <button type="button" onClick={() => setEditText((open) => !open)}
            style={{ justifySelf: "start", font: "inherit", fontSize: 12, cursor: "pointer", border: 0, borderRadius: 999, padding: "5px 10px", background: "#f2f2f0", color: "inherit" }}>
            {editText ? "Preview email" : "Edit email text"}
          </button>
        )}
        {emailHtml && !editText ? (
          <iframe title="Formatted email draft" sandbox="" referrerPolicy="no-referrer" srcDoc={emailHtml}
            style={{ width: "100%", height: 460, border: 0, borderRadius: 18, background: "#f7f7f5" }} />
        ) : <textarea
          ref={draftRef}
          className="oui-field-surface"
          rows={8}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          style={{
            width: "100%",
            minHeight: 168,
            borderRadius: 18,
            border: "none",
            background: "#f7f7f5",
            padding: "14px 18px",
            fontSize: 14.2,
            fontWeight: 480,
            lineHeight: 1.62,
            color: "#111111",
            letterSpacing: "-0.01em",
            outline: "none",
            resize: "none",
            overflow: "hidden",
          }}
        />}
      </div>

      {/* Footer Actions: Muse 2-Button Pill Row (#F2F2F7 left, #007AFF right) */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          paddingTop: 4,
          flexWrap: "wrap",
          position: "relative",
        }}
      >
        <button
          type="button"
          className="oui-press"
          onClick={() => void handleCopy()}
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 7,
            border: "none",
            background: "#f2f2f7",
            color: copied ? "#166534" : "#111111",
            borderRadius: 9999,
            padding: "9px 18px",
            fontSize: 13,
            fontWeight: 600,
            letterSpacing: "-0.01em",
            cursor: "pointer",
          }}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="9" y="9" width="13" height="13" rx="2.5" />
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
          </svg>
          {copied ? "Copied Draft" : "Copy Draft"}
        </button>

        <div
          ref={menuRef}
          style={{
            position: "relative",
            display: "inline-flex",
            alignItems: "stretch",
            borderRadius: 9999,
            background: "#007aff",
            color: "#ffffff",
            overflow: "visible",
          }}
        >
          <button
            type="button"
            disabled={!canSendHere}
            aria-disabled={!canSendHere}
            title={sendTitle}
            onClick={handleSend}
            className={canSendHere ? "oui-press" : undefined}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              border: "none",
              background: "transparent",
              color: "#ffffff",
              padding: "9px 18px",
              fontSize: 13,
              fontWeight: 600,
              letterSpacing: "-0.01em",
              cursor: canSendHere ? "pointer" : "not-allowed",
              opacity: canSendHere ? 1 : 0.55,
            }}
          >
            <span
              style={{
                width: 20,
                height: 20,
                borderRadius: 9999,
                background: "#ffffff",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M2 18V8.5l4.5 3.4V19H3a1 1 0 0 1-1-1Z" />
                <path fill="#34A853" d="M17.5 19v-7.1L22 8.5V18a1 1 0 0 1-1 1h-3.5Z" />
                <path fill="#FBBC05" d="M17.5 11.9V6.8l2.58-1.94A1.2 1.2 0 0 1 22 5.82V8.5l-4.5 3.4Z" />
                <path fill="#EA4335" d="M6.5 11.9 12 16l5.5-4.1V6.8L12 10.9 6.5 6.8v5.1Z" />
                <path fill="#C5221F" d="M2 8.5V5.82a1.2 1.2 0 0 1 1.92-.96L6.5 6.8v5.1L2 8.5Z" />
              </svg>
            </span>
            {isSent ? "Sent" : "Send via Gmail"}
          </button>

          <button
            type="button"
            aria-label="Send options"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((o) => !o)}
            style={{
              border: "none",
              borderLeft: "1px solid rgba(255, 255, 255, 0.16)",
              background: "transparent",
              color: "rgba(255, 255, 255, 0.85)",
              padding: "0 10px",
              cursor: "pointer",
              fontSize: 11,
            }}
          >
            ▾
          </button>

          {menuOpen && (
            <div
              className="oui-modal-pop"
              style={{
                position: "absolute",
                right: 0,
                bottom: 42,
                background: "#ffffff",
                border: "1px solid rgba(17, 17, 17, 0.08)",
                borderRadius: 12,
                padding: 4,
                minWidth: 185,
                boxShadow: "0 10px 28px rgba(0, 0, 0, 0.12)",
                zIndex: 40,
                display: "grid",
                gap: 2,
              }}
            >
              <button
                type="button"
                className="oui-menu-item"
                disabled={!canSendHere}
                aria-disabled={!canSendHere}
                title={sendTitle}
                onClick={handleSend}
                style={{
                  textAlign: "left",
                  border: "none",
                  background: "transparent",
                  color: "#18181b",
                  padding: "7px 10px",
                  borderRadius: 8,
                  fontSize: 12.5,
                  fontWeight: 500,
                  cursor: canSendHere ? "pointer" : "not-allowed",
                  opacity: canSendHere ? 1 : 0.55,
                }}
              >
                Send to {recipients.length || 1} recipient
                {recipients.length === 1 ? "" : "s"}
              </button>
              <button
                type="button"
                className="oui-menu-item"
                onClick={() => void handleCopyFull()}
                style={{
                  textAlign: "left",
                  border: "none",
                  background: "transparent",
                  color: "#52525b",
                  padding: "7px 10px",
                  borderRadius: 8,
                  fontSize: 12.5,
                  fontWeight: 500,
                  cursor: "pointer",
                }}
              >
                Copy To + Subject + Body
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Why Send is unavailable, with the next step (Requirement 17.5). */}
      {block && block.code !== "sent" && (
        <div
          role="status"
          style={{
            display: "flex",
            justifyContent: "flex-end",
            alignItems: "baseline",
            gap: 8,
            flexWrap: "wrap",
            marginTop: -6,
            fontSize: 12,
            color: "#6b6b70",
            letterSpacing: "-0.005em",
          }}
        >
          <span>{block.label}</span>
          {block.action?.href ? (
            <a href={block.action.href} style={{ color: "#007aff", fontWeight: 600, textDecoration: "none" }}>
              {block.action.label}
            </a>
          ) : block.action ? (
            <button
              type="button"
              onClick={() => runBlockAction(block.action!)}
              style={{
                border: "none",
                background: "transparent",
                padding: 0,
                color: "#007aff",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {block.action.label}
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}

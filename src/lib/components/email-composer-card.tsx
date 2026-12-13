"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";

export type EmailTone = "Concise" | "Warm" | "Formal" | "Casual";

export interface EmailComposerCardProps {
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
  const [recipients, setRecipients] = useState<string[]>(
    () => (initialRecipients ?? []).filter(Boolean),
  );
  const [recipientInput, setRecipientInput] = useState("");
  const [subject, setSubject] = useState(initialSubject ?? "");
  const [tone, setTone] = useState<EmailTone>(defaultTone);
  const [draft, setDraft] = useState(initialDraft ?? "");
  const [copied, setCopied] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const draftRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = draftRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(el.scrollHeight, 168)}px`;
  }, [draft]);

  const hasSummaryStrip = Boolean(
    summaryLeftLabel ||
      summaryLeftValue ||
      summaryRightLabel ||
      summaryRightValue ||
      helperText,
  );

  const toStringList = useMemo(() => recipients.join(", "), [recipients]);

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

  const dispatchHostAction = (type: string, params: Record<string, unknown>) => {
    if (typeof window === "undefined") return;
    window.dispatchEvent(
      new CustomEvent("smart-inbox:host-action", {
        detail: { type, params },
      }),
    );
  };

  const handleCopy = async () => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      await navigator.clipboard.writeText(draft);
    }
    dispatchHostAction("CopyDraft", { text: draft });
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleSend = () => {
    const finalRecipients = recipientInput.trim()
      ? [...recipients, recipientInput.trim()]
      : recipients;
    if (recipientInput.trim()) {
      addRecipient(recipientInput);
    }
    dispatchHostAction("SendEmail", {
      to: finalRecipients.join(", "),
      subject,
      body: draft,
    });
    setMenuOpen(false);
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
        <textarea
          ref={draftRef}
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
        />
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
            onClick={handleSend}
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
              cursor: "pointer",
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
            Send via Gmail
          </button>

          <button
            type="button"
            aria-label="Send options"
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
                  cursor: "pointer",
                }}
              >
                Send to {recipients.length || 1} recipient
                {recipients.length === 1 ? "" : "s"}
              </button>
              <button
                type="button"
                onClick={() => {
                  const full = `To: ${toStringList}\nSubject: ${subject}\n\n${draft}`;
                  if (navigator.clipboard) void navigator.clipboard.writeText(full);
                  dispatchHostAction("CopyDraft", { text: full });
                  setMenuOpen(false);
                }}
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
    </div>
  );
}

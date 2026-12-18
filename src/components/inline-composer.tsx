"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type { ThreadAttachment } from "@/lib/inbox-store";
import { MODEL_OPTIONS } from "@/lib/models";
import { inferColumns } from "@/lib/documents/analysis";
import type { PendingDoc } from "@/lib/documents/chat-context";
import { CSV_UPLOAD_MESSAGES, decodeCsvBytes, parseCsvText, validateCsvFile } from "@/lib/documents/csv";
import { newFileId, type PdfPage } from "@/lib/documents/doc-store";

const PDF_UPLOAD_MAX_BYTES = 15 * 1024 * 1024;
const DOC_CONSENT_NOTE = "Sent to the AI model when you ask about it.";

/**
 * CSV/TSV is parsed in the browser; PDF text is extracted by /api/documents/parse.
 * The fileId assigned here is kept when the doc is added to the session doc store.
 */
async function loadDocument(file: File): Promise<{ doc: PendingDoc; summary: string }> {
  if (/\.(csv|tsv)$/i.test(file.name.trim())) {
    const check = validateCsvFile(file);
    if (!check.ok) throw new Error(check.message);
    const parsed = parseCsvText(decodeCsvBytes(await file.arrayBuffer()));
    if (parsed.columns.length === 0) throw new Error(CSV_UPLOAD_MESSAGES.empty);
    const info = inferColumns(parsed.rows, parsed.columns);
    const doc: PendingDoc = {
      id: newFileId(),
      name: file.name,
      kind: "csv",
      csv: { columns: parsed.columns, rows: parsed.rows, info, rowCount: parsed.rowCount, truncated: parsed.truncated },
    };
    const summary = `${parsed.rowCount.toLocaleString()} rows · ${parsed.columns.length} columns${parsed.truncated ? " · truncated" : ""}`;
    return { doc, summary };
  }

  if (file.size > PDF_UPLOAD_MAX_BYTES) throw new Error("PDF must be 15 MB or smaller.");
  const body = new FormData();
  body.append("file", file);
  const res = await fetch("/api/documents/parse", { method: "POST", body });
  const data = (await res.json().catch(() => ({}))) as {
    pageCount?: number;
    pages?: PdfPage[];
    scannedLikely?: boolean;
    truncated?: boolean;
    error?: string;
  };
  if (!res.ok || !Array.isArray(data.pages)) throw new Error(data.error || "This PDF could not be read.");
  const pageCount = typeof data.pageCount === "number" ? data.pageCount : data.pages.length;
  const scannedLikely = data.scannedLikely === true;
  const doc: PendingDoc = {
    id: newFileId(),
    name: file.name,
    kind: "pdf",
    pdf: { pages: data.pages, pageCount, scannedLikely, truncated: data.truncated === true },
  };
  const summary = scannedLikely
    ? "No extractable text — scanned PDF, OCR not available"
    : `${pageCount} ${pageCount === 1 ? "page" : "pages"}${data.truncated ? " · truncated" : ""}`;
  return { doc, summary };
}

interface ConnectorOption {
  tag: string;
  label: string;
  kind: "gmail" | "maps" | "reviews" | "canvas";
}

const CONNECTORS: ConnectorOption[] = [
  { tag: "@gmail", label: "Gmail Draft", kind: "gmail" },
  { tag: "@maps", label: "Places & Map", kind: "maps" },
  { tag: "@reviews", label: "Verified Reviews", kind: "reviews" },
  { tag: "@canvas", label: "Interactive Canvas", kind: "canvas" },
];

export interface ScannedAttachment {
  id: string;
  name: string;
  kind: "pdf" | "excel" | "image" | "document";
  summary: string;
  extractedText: string;
  previewUrl?: string | null;
  scanning?: boolean;
  error?: string;
  /** Parsed CSV/PDF, added to the doc store for the target chat on submit. */
  doc?: PendingDoc;
}

export interface InlineComposerSubmitPayload {
  searchMode: boolean;
  canvasMode: boolean;
  attachmentContext?: string;
  attachmentNames?: string[];
  attachments?: ThreadAttachment[];
  documents?: PendingDoc[];
}

export interface InlineComposerProps {
  value: string;
  onChange: (next: string) => void;
  onSubmit: (options: InlineComposerSubmitPayload) => void;
  onCancel?: () => void;
  isRunning?: boolean;
  selectedModel: string;
  onModelChange: (modelId: string) => void;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
  placeholder?: string;
  compact?: boolean;
  popoverPlacement?: "up" | "down";
  onNotify?: (msg: string) => void;
}

const GROUP_ORDER = ["Included", "OpenAI", "Anthropic", "Google"] as const;

function ConnectorIcon({ kind }: { kind: ConnectorOption["kind"] }) {
  if (kind === "gmail") {
    return (
      <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="4" width="20" height="16" rx="3" />
        <path d="m22 7-10 6L2 7" />
      </svg>
    );
  }
  if (kind === "maps") {
    return (
      <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12Z" />
        <circle cx="12" cy="10" r="2.5" />
      </svg>
    );
  }
  if (kind === "reviews") {
    return (
      <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
      </svg>
    );
  }
  return (
    <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="14" rx="2.5" />
      <path d="M8 20h8M12 18v2" />
    </svg>
  );
}

export function InlineComposer({
  value,
  onChange,
  onSubmit,
  onCancel,
  isRunning = false,
  selectedModel,
  onModelChange,
  textareaRef: externalRef,
  placeholder = "Ask anything or type @ for connectors...",
  compact = false,
  popoverPlacement = "down",
  onNotify,
}: InlineComposerProps) {
  const internalRef = useRef<HTMLTextAreaElement>(null);
  const textareaRef = externalRef ?? internalRef;
  const pickerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [searchMode, setSearchMode] = useState(false);
  const [canvasMode, setCanvasMode] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [attachments, setAttachments] = useState<ScannedAttachment[]>([]);

  const activeModel = useMemo(
    () =>
      MODEL_OPTIONS.find((m) => m.id === selectedModel) ?? MODEL_OPTIONS[0],
    [selectedModel],
  );

  const groupedModels = useMemo(() => {
    const groups: { name: string; items: typeof MODEL_OPTIONS }[] = [];
    for (const groupName of GROUP_ORDER) {
      const items = MODEL_OPTIONS.filter((m) => m.group === groupName);
      if (items.length > 0) groups.push({ name: groupName, items });
    }
    const others = MODEL_OPTIONS.filter(
      (m) => !GROUP_ORDER.includes((m.group ?? "") as (typeof GROUP_ORDER)[number]),
    );
    if (others.length > 0) groups.push({ name: "Other", items: others });
    return groups;
  }, []);

  // Auto-expand textarea height cleanly
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const maxH = compact ? 116 : 164;
    const minH = compact ? 24 : 38;
    el.style.height = `${Math.max(minH, Math.min(el.scrollHeight, maxH))}px`;
  }, [value, compact, textareaRef]);

  // Show frosted + liquid-blue @ connector menu automatically when "@" is typed
  const showConnectors = /(?:^|\s)@$/.test(value);

  useEffect(() => {
    if (!modelOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (pickerRef.current && target && !pickerRef.current.contains(target)) {
        setModelOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setModelOpen(false);
      }
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [modelOpen]);

  const insertConnector = (tag: string) => {
    const cleaned = value.replace(/@$/, "").trimEnd();
    const next = cleaned ? `${cleaned} ${tag} ` : `${tag} `;
    onChange(next);
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const picked = Array.from(fileList);

    for (const file of picked) {
      const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const lower = file.name.toLowerCase();
      const guessedKind: ScannedAttachment["kind"] = lower.endsWith(".pdf")
        ? "pdf"
        : /\.(?:xlsx|xls|csv|tsv)$/i.test(lower)
          ? "excel"
          : file.type.startsWith("image/") || /\.(?:png|jpe?g|webp|gif)$/i.test(lower)
            ? "image"
            : "document";

      setAttachments((prev) => [
        ...prev,
        {
          id,
          name: file.name,
          kind: guessedKind,
          summary: "Scanning...",
          extractedText: "",
          scanning: true,
        },
      ]);

      try {
        if (/\.(?:csv|tsv|pdf)$/i.test(lower)) {
          const { doc, summary } = await loadDocument(file);
          setAttachments((prev) =>
            prev.map((item) =>
              item.id === id
                ? { ...item, kind: doc.kind === "pdf" ? "pdf" : "excel", summary, doc, scanning: false }
                : item,
            ),
          );
          onNotify?.(`Loaded ${file.name}`);
          continue;
        }

        const body = new FormData();
        body.append("file", file);
        const res = await fetch("/api/scan-file", { method: "POST", body });
        const data = (await res.json()) as {
          summary?: string;
          extractedText?: string;
          previewUrl?: string | null;
          kind?: ScannedAttachment["kind"];
          error?: string;
        };

        if (!res.ok) {
          throw new Error(data.error || "Scan failed");
        }

        setAttachments((prev) =>
          prev.map((item) =>
            item.id === id
              ? {
                  ...item,
                  kind: data.kind ?? item.kind,
                  summary: data.summary ?? "Scanned",
                  extractedText: data.extractedText ?? "",
                  previewUrl: data.previewUrl ?? null,
                  scanning: false,
                }
              : item,
          ),
        );
        onNotify?.(`Scanned ${file.name}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to scan file";
        setAttachments((prev) =>
          prev.map((item) =>
            item.id === id
              ? { ...item, scanning: false, summary: "Scan failed", error: msg }
              : item,
          ),
        );
        onNotify?.(msg);
      }
    }
  };

  const handleMic = () => {
    const SpeechRec =
      typeof window !== "undefined"
        ? (
            window as unknown as {
              SpeechRecognition?: new () => {
                lang: string;
                interimResults: boolean;
                onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
                onerror: (() => void) | null;
                onend: (() => void) | null;
                start: () => void;
              };
              webkitSpeechRecognition?: new () => {
                lang: string;
                interimResults: boolean;
                onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
                onerror: (() => void) | null;
                onend: (() => void) | null;
                start: () => void;
              };
            }
          ).SpeechRecognition ??
          (
            window as unknown as {
              webkitSpeechRecognition?: new () => {
                lang: string;
                interimResults: boolean;
                onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
                onerror: (() => void) | null;
                onend: (() => void) | null;
                start: () => void;
              };
            }
          ).webkitSpeechRecognition
        : undefined;

    if (!SpeechRec) {
      onNotify?.("Voice input unavailable in this browser");
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = "en-US";
      rec.interimResults = false;
      setListening(true);
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          onChange(value ? `${value.trimEnd()} ${transcript}` : transcript);
        }
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      rec.start();
    } catch {
      setListening(false);
      onNotify?.("Voice input unavailable");
    }
  };

  const readyAttachments = attachments.filter((a) => !a.scanning && !a.error);
  const canSend = (Boolean(value.trim()) || readyAttachments.length > 0) && !isRunning;

  const triggerSubmit = () => {
    if (!canSend) return;
    setModelOpen(false);
    // CSV/PDF data goes through the doc store context instead, so it is never sent twice.
    const scanned = readyAttachments.filter((a) => !a.doc);
    const documents = readyAttachments.flatMap((a) => (a.doc ? [a.doc] : []));
    const attachmentContext =
      scanned.length > 0
        ? scanned
            .map(
              (att) =>
                `### Scanned ${att.kind.toUpperCase()} (${att.name} · ${att.summary}):\n${att.extractedText}`,
            )
            .join("\n\n")
        : undefined;
    const attachmentNames =
      readyAttachments.length > 0
        ? readyAttachments.map((a) => a.name)
        : undefined;
    const threadAttachments: ThreadAttachment[] | undefined =
      readyAttachments.length > 0
        ? readyAttachments.map((a) => ({
            name: a.name,
            kind: a.kind,
            summary: a.summary,
            previewUrl: a.previewUrl ?? null,
          }))
        : undefined;

    onSubmit({
      searchMode,
      canvasMode,
      attachmentContext,
      attachmentNames,
      attachments: threadAttachments,
      documents: documents.length > 0 ? documents : undefined,
    });
    setAttachments([]);
  };

  return (
    <div className="oui-composer-wrap" style={{ position: "relative", width: "100%" }}>
      {/* Hidden native file input opened directly on clicking + */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".pdf,.xlsx,.xls,.csv,.tsv,.png,.jpg,.jpeg,.webp,.gif,.txt,.md,.json"
        style={{ display: "none" }}
        onChange={(e) => {
          void handleFilesSelected(e.target.files);
          e.target.value = "";
        }}
      />

      {/* Frosted Glass @ Connector Popover with Liquid Blue Hover */}
      {showConnectors && (
        <div
          className="oui-connector-popover"
          style={{
            position: "absolute",
            left: 8,
            bottom: "calc(100% + 10px)",
            zIndex: 55,
            padding: 8,
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(175px, 1fr))",
            gap: 6,
            minWidth: 376,
            maxWidth: "94vw",
          }}
        >
          {CONNECTORS.map((c) => (
            <button
              key={c.tag}
              type="button"
              className="oui-connector-item"
              onClick={() => insertConnector(c.tag)}
            >
              <span
                className="oui-connector-icon"
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 8,
                  background: "rgba(241, 245, 249, 0.9)",
                  border: "1px solid rgba(226, 232, 240, 0.9)",
                  color: "#3f3f46",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                  transition: "background-color 160ms ease, color 160ms ease, border-color 160ms ease",
                }}
              >
                <ConnectorIcon kind={c.kind} />
              </span>
              <span style={{ display: "grid", gap: 1, minWidth: 0 }}>
                <span
                  className="oui-connector-tag"
                  style={{
                    fontSize: 12.5,
                    fontWeight: 650,
                    color: "#2563eb",
                    letterSpacing: "-0.015em",
                  }}
                >
                  {c.tag}
                </span>
                <span
                  style={{
                    fontSize: 11.5,
                    fontWeight: 500,
                    color: "#64748b",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {c.label}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}

      <form
        className="oui-composer-card"
        onSubmit={(e) => {
          e.preventDefault();
          triggerSubmit();
        }}
        style={{
          padding: compact ? "10px 12px 9px" : "13px 14px 10px",
          display: "flex",
          flexDirection: "column",
          gap: compact ? 8 : 11,
          pointerEvents: "auto",
        }}
      >
        {/* Scanned Attachments Strip (Square Image Thumbnails w/ Hover Tooltip + PDF/Excel Chips) */}
        {attachments.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", gap: 8, padding: "2px 2px 0" }}>
            {attachments.map((att) => {
              if (att.kind === "image") {
                return (
                  <div
                    key={att.id}
                    className="oui-att-thumb"
                    style={{
                      width: 64,
                      height: 64,
                      borderRadius: 14,
                      border: att.error
                        ? "1px solid #fecaca"
                        : "1px solid rgba(228, 228, 231, 0.9)",
                      background: "#f4f4f6",
                      overflow: "visible",
                      flexShrink: 0,
                    }}
                  >
                    <span className="oui-att-tooltip">{att.name}</span>
                    <div
                      style={{
                        width: "100%",
                        height: "100%",
                        borderRadius: 13,
                        overflow: "hidden",
                        position: "relative",
                      }}
                    >
                      {att.previewUrl ? (
                        <img
                          src={att.previewUrl}
                          alt={att.name}
                          style={{
                            width: "100%",
                            height: "100%",
                            objectFit: "cover",
                            display: "block",
                          }}
                        />
                      ) : (
                        <div className="oui-image-shimmer" style={{ width: "100%", height: "100%" }} />
                      )}
                      {att.scanning && (
                        <div
                          style={{
                            position: "absolute",
                            inset: 0,
                            background: "rgba(15, 23, 42, 0.42)",
                            color: "#ffffff",
                            fontSize: 9.5,
                            fontWeight: 600,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          Scanning
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      aria-label={`Remove ${att.name}`}
                      onClick={() =>
                        setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                      }
                      style={{
                        position: "absolute",
                        top: 4,
                        right: 4,
                        width: 18,
                        height: 18,
                        borderRadius: 9999,
                        border: "none",
                        background: "rgba(255, 255, 255, 0.94)",
                        color: "#18181b",
                        cursor: "pointer",
                        fontSize: 12,
                        fontWeight: 700,
                        lineHeight: 1,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        boxShadow: "0 1px 4px rgba(0, 0, 0, 0.18)",
                      }}
                    >
                      ×
                    </button>
                  </div>
                );
              }

              return (
                <div
                  key={att.id}
                  title={att.doc ? `${att.name} · ${att.summary}\n${DOC_CONSENT_NOTE}` : undefined}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 7,
                    padding: "5px 9px 5px 7px",
                    borderRadius: 11,
                    background: att.error ? "#fef2f2" : "#f4f7fb",
                    border: att.error
                      ? "1px solid #fecaca"
                      : "1px solid rgba(191, 219, 254, 0.8)",
                    fontSize: 11.5,
                    color: "#1e293b",
                    maxWidth: 230,
                  }}
                >
                  <span
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 6,
                      background:
                        att.kind === "pdf"
                          ? "#fee2e2"
                          : att.kind === "excel"
                            ? "#dcfce7"
                            : "#e0f2fe",
                      color:
                        att.kind === "pdf"
                          ? "#b91c1c"
                          : att.kind === "excel"
                            ? "#15803d"
                            : "#0369a1",
                      fontSize: 9,
                      fontWeight: 700,
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    {att.kind === "pdf" ? "PDF" : att.doc?.kind === "csv" ? "CSV" : att.kind === "excel" ? "XLS" : "DOC"}
                  </span>
                  <div style={{ minWidth: 0, textAlign: "left" }}>
                    <div
                      style={{
                        fontWeight: 600,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {att.name}
                    </div>
                    <div style={{ fontSize: 10, color: att.error ? "#dc2626" : "#64748b" }}>
                      {att.summary}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${att.name}`}
                    onClick={() =>
                      setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                    }
                    style={{
                      border: "none",
                      background: "transparent",
                      color: "#94a3b8",
                      cursor: "pointer",
                      fontSize: 13,
                      padding: "0 2px",
                    }}
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Top Tier: Auto-expanding Borderless Textarea */}
        <textarea
          ref={textareaRef}
          rows={1}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              triggerSubmit();
            }
          }}
          placeholder={placeholder}
          style={{
            width: "100%",
            resize: "none",
            border: "none",
            outline: "none",
            background: "transparent",
            fontSize: 14,
            fontWeight: 450,
            lineHeight: 1.5,
            color: "#27272a",
            padding: "2px 4px",
            minHeight: compact ? 24 : 38,
            maxHeight: compact ? 116 : 164,
            overflowY: "auto",
          }}
        />

        {/* Bottom Tier: Actions (+ Upload PDF/Excel/Images, Search, Canvas) + Inline Model Picker + Mic + Send */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button
              type="button"
              title="Upload PDF, Excel, or Images to scan"
              onClick={() => fileInputRef.current?.click()}
              style={{
                width: 28,
                height: 28,
                borderRadius: 8,
                border: "1px solid transparent",
                background: attachments.length > 0 ? "#eff6ff" : "transparent",
                color: attachments.length > 0 ? "#2563eb" : "#71717a",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 5v14M5 12h14" />
              </svg>
            </button>

            <button
              type="button"
              className="oui-composer-pill"
              data-active={searchMode ? "true" : "false"}
              onClick={() => setSearchMode((v) => !v)}
              style={{
                border: "1px solid transparent",
                background: "rgba(244, 244, 245, 0.85)",
                color: "#52525b",
                fontSize: 12,
                fontWeight: 500,
                padding: "5px 10px",
                borderRadius: 8,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                letterSpacing: "-0.01em",
              }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="7.5" />
                <path d="m20.5 20.5-3.8-3.8" />
              </svg>
              <span>Search</span>
            </button>

            <button
              type="button"
              className="oui-composer-pill"
              data-active={canvasMode ? "true" : "false"}
              onClick={() => setCanvasMode((v) => !v)}
              style={{
                border: "1px solid transparent",
                background: "rgba(244, 244, 245, 0.85)",
                color: "#52525b",
                fontSize: 12,
                fontWeight: 500,
                padding: "5px 10px",
                borderRadius: 8,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                letterSpacing: "-0.01em",
              }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="14" rx="2.5" />
                <path d="M8 20h8M12 18v2" />
              </svg>
              <span>Canvas</span>
            </button>
          </div>

          <div className="oui-composer-model-actions" style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <div ref={pickerRef} style={{ position: "relative" }}>
              <button
                type="button"
                onClick={() => setModelOpen((prev) => !prev)}
                aria-expanded={modelOpen}
                style={{
                  border: "1px solid transparent",
                  background: modelOpen ? "#f4f4f5" : "transparent",
                  color: "#52525b",
                  fontSize: 12,
                  fontWeight: 500,
                  padding: "5px 9px",
                  borderRadius: 8,
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  letterSpacing: "-0.01em",
                }}
              >
                {activeModel?.logo?.light && (
                  <span className="oui-model-logo">{activeModel.logo.light}</span>
                )}
                <span>{activeModel?.name ?? "Gemini 4 Hydrogen"}</span>
                <span style={{ fontSize: 10, color: "#a1a1aa" }}>▾</span>
              </button>

              {modelOpen && (
                <div
                  role="listbox"
                  aria-label="Select model"
                  style={{
                    position: "absolute",
                    right: 0,
                    ...(popoverPlacement === "up"
                      ? { bottom: "calc(100% + 8px)" }
                      : { top: "calc(100% + 8px)" }),
                    width: 272,
                    maxHeight: 340,
                    overflowY: "auto",
                    background: "#ffffff",
                    borderRadius: 14,
                    border: "1px solid rgba(228, 228, 231, 0.9)",
                    boxShadow: "0 16px 40px -8px rgba(15, 23, 42, 0.16)",
                    padding: 6,
                    zIndex: 70,
                    textAlign: "left",
                  }}
                >
                  {groupedModels.map((grp) => (
                    <div key={grp.name} style={{ marginBottom: 4 }}>
                      <div
                        style={{
                          padding: "5px 9px 3px",
                          fontSize: 10.5,
                          fontWeight: 600,
                          color: "#9ca3af",
                          textTransform: "uppercase",
                          letterSpacing: "0.04em",
                        }}
                      >
                        {grp.name}
                      </div>
                      <div style={{ display: "grid", gap: 1 }}>
                        {grp.items.map((model) => {
                          const isSelected = model.id === activeModel?.id;
                          return (
                            <button
                              key={model.id}
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              onClick={() => {
                                onModelChange(model.id);
                                setModelOpen(false);
                              }}
                              style={{
                                width: "100%",
                                border: "none",
                                background: isSelected ? "#f4f4f5" : "transparent",
                                color: "#18181b",
                                borderRadius: 9,
                                padding: "6.5px 9px",
                                fontSize: 12.5,
                                fontWeight: isSelected ? 600 : 480,
                                cursor: "pointer",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: 8,
                                textAlign: "left",
                              }}
                            >
                              <span style={{ display: "inline-flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                                {model.logo?.light && (
                                  <span className="oui-model-logo">{model.logo.light}</span>
                                )}
                                <span
                                  style={{
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {model.name}
                                </span>
                                {model.badge && (
                                  <span
                                    style={{
                                      fontSize: 10,
                                      fontWeight: 600,
                                      padding: "1px 6px",
                                      borderRadius: 9999,
                                      background: "#ecfdf5",
                                      color: "#047857",
                                    }}
                                  >
                                    {model.badge}
                                  </span>
                                )}
                              </span>
                              {isSelected && (
                                <span style={{ fontSize: 11.5, color: "#18181b" }}>✓</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              title="Voice input"
              onClick={handleMic}
              style={{
                width: 28,
                height: 28,
                borderRadius: 9999,
                border: "none",
                background: listening ? "rgba(239, 68, 68, 0.1)" : "transparent",
                color: listening ? "#dc2626" : "#71717a",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <svg width="14.5" height="14.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <rect x="9" y="3" width="6" height="11" rx="3" />
                <path d="M5 10a7 7 0 0 0 14 0" />
                <path d="M12 17v4" />
              </svg>
            </button>

            {isRunning ? (
              <button
                type="button"
                title="Stop generating"
                onClick={onCancel}
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 9999,
                  border: "none",
                  background: "#18181b",
                  color: "#ffffff",
                  fontSize: 10,
                  fontWeight: 700,
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                ■
              </button>
            ) : (
              <button
                type="submit"
                title="Send"
                disabled={!canSend}
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 9999,
                  border: "none",
                  background: canSend ? "#18181b" : "#e4e4e7",
                  color: canSend ? "#ffffff" : "#a1a1aa",
                  cursor: canSend ? "pointer" : "default",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                  transition: "background-color 140ms ease",
                }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 19V5" />
                  <path d="m5 12 7-7 7 7" />
                </svg>
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}

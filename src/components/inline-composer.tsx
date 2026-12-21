"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { withSource } from "@/lib/guitar/session";
import type { ThreadAttachment } from "@/lib/inbox-store";
import { MODEL_OPTIONS } from "@/lib/models";
import { inferColumns } from "@/lib/documents/analysis";
import type { PendingDoc } from "@/lib/documents/chat-context";
import { CSV_UPLOAD_MESSAGES, decodeCsvBytes, parseCsvText, validateCsvFile } from "@/lib/documents/csv";
import { newFileId, type PdfPage } from "@/lib/documents/doc-store";

import { uploadError } from "@/lib/upload";

const PDF_UPLOAD_MAX_BYTES = 15 * 1024 * 1024;
const DOC_CONSENT_NOTE = "Sent to the AI model when you ask about it.";
const REMOVE_EXIT_MS = 240;

// Oversized images have no server preview. Store only a small thumbnail with the turn.
async function imageThumbnail(file: File): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(file);
    try {
      const scale = Math.min(1, 448 / bitmap.width, 312 / bitmap.height);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) return null;
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/webp", 0.88);
    } finally {
      bitmap.close();
    }
  } catch {
    return null;
  }
}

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
  if (!res.ok || !Array.isArray(data.pages)) throw new Error(uploadError(res.status, data.error, "This PDF could not be read."));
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
  source?: File;
  id: string;
  name: string;
  kind: "pdf" | "excel" | "image" | "document";
  summary: string;
  extractedText: string;
  previewUrl?: string | null;
  localPreviewUrl?: string | null;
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
  variant?: "home" | "thread";
  popoverPlacement?: "up" | "down";
  onNotify?: (msg: string) => void;
}

const GROUP_ORDER = ["Included", "OpenAI", "Anthropic", "Google"] as const;

const COMPOSER_SCOPED_CSS = `
.oui-cmp-card {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 20;
  width: 100%;
  max-height: min(460px, calc(100dvh - 150px));
  display: flex;
  flex-direction: column;
  padding: 8px 10px 10px;
  border-radius: 24px;
  background: rgba(255, 255, 255, 0.92);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  border: 1px solid rgba(17, 17, 17, 0.06);
  box-shadow:
    0 4px 20px -4px rgba(15, 23, 42, 0.07),
    0 1px 2px rgba(15, 23, 42, 0.04);
  pointer-events: auto;
  overflow: visible;
  transition: border-color 180ms ease, box-shadow 180ms ease;
}

.oui-cmp-card[data-dragging="true"] {
  border-color: rgba(17, 17, 17, 0.22);
  box-shadow:
    0 8px 28px -6px rgba(15, 23, 42, 0.12),
    0 0 0 3px rgba(17, 17, 17, 0.05);
}

.oui-cmp-att-shell {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  flex-shrink: 0;
  transition:
    grid-template-rows 240ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 180ms cubic-bezier(0.22, 1, 0.36, 1);
}

.oui-cmp-att-shell[data-open="true"] {
  grid-template-rows: 1fr;
  opacity: 1;
  transition:
    grid-template-rows 300ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

.oui-cmp-att-inner {
  min-height: 0;
  overflow: hidden;
}

.oui-cmp-att-row {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 11px;
  padding: 6px 4px 10px;
  overflow-x: auto;
  overflow-y: hidden;
  scroll-behavior: smooth;
  scrollbar-width: thin;
}

.oui-cmp-att-row::-webkit-scrollbar {
  height: 5px;
}

.oui-cmp-att-row::-webkit-scrollbar-thumb {
  background: rgba(17, 17, 17, 0.14);
  border-radius: 9999px;
}

@keyframes oui-cmp-thumb-in {
  from {
    opacity: 0;
    transform: translateY(5px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.oui-cmp-thumb {
  position: relative;
  flex: 0 0 112px;
  width: 112px;
  height: 88px;
  border-radius: 13px;
  overflow: hidden;
  border: 1px solid rgba(17, 17, 17, 0.08);
  background: #f4f4f5;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06);
  animation: oui-cmp-thumb-in 240ms cubic-bezier(0.22, 1, 0.36, 1) both;
  transition:
    opacity 180ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
}

.oui-cmp-thumb[data-removing="true"] {
  opacity: 0;
  transform: translateY(4px) scale(0.96);
  pointer-events: none;
}

.oui-cmp-thumb-img {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: cover;
  transition: opacity 180ms ease;
}

.oui-cmp-thumb-img[data-scanning="true"] {
  opacity: 0.72;
}

.oui-cmp-thumb-doc {
  width: 100%;
  height: 100%;
  padding: 10px 9px 9px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: space-between;
  background: #f7f7f8;
  color: #18181b;
  text-align: left;
}

.oui-cmp-thumb-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 6px;
  border-radius: 6px;
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.03em;
  color: #ffffff;
}

.oui-cmp-thumb-docname {
  width: 100%;
  font-size: 11px;
  font-weight: 550;
  line-height: 1.25;
  color: #27272a;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
}

.oui-cmp-thumb-error {
  position: absolute;
  inset: auto 0 0 0;
  padding: 4px 7px;
  background: rgba(185, 28, 28, 0.88);
  color: #ffffff;
  font-size: 10px;
  font-weight: 600;
  line-height: 1.2;
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.oui-cmp-thumb-progress {
  position: absolute;
  inset: auto 0 0 0;
  height: 2.5px;
  background: rgba(255, 255, 255, 0.45);
  overflow: hidden;
}

.oui-cmp-thumb-progress::after {
  content: "";
  display: block;
  width: 45%;
  height: 100%;
  background: #18181b;
  animation: oui-cmp-bar 1.1s ease-in-out infinite;
}

@keyframes oui-cmp-bar {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(240%); }
}

.oui-cmp-thumb-remove {
  position: absolute;
  top: 6px;
  right: 6px;
  z-index: 3;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: rgba(17, 17, 17, 0.68);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  opacity: 0;
  transform: scale(0.95);
  pointer-events: none;
  transition:
    opacity 150ms ease,
    transform 150ms ease,
    background-color 150ms ease;
}

.oui-cmp-thumb:hover .oui-cmp-thumb-remove,
.oui-cmp-thumb:focus-within .oui-cmp-thumb-remove,
.oui-cmp-thumb-remove:focus-visible {
  opacity: 1;
  transform: scale(1);
  pointer-events: auto;
}

.oui-cmp-thumb-remove:hover {
  background: rgba(17, 17, 17, 0.86);
}

.oui-cmp-thumb-remove:focus-visible {
  outline: 2px solid #ffffff;
  outline-offset: -2px;
}

@media (hover: none), (pointer: coarse) {
  .oui-cmp-thumb-remove {
    opacity: 0.92;
    transform: scale(1);
    pointer-events: auto;
  }
}

.oui-cmp-textarea {
  width: 100%;
  flex: 0 1 auto;
  resize: none;
  border: none;
  outline: none;
  background: transparent;
  font-family: inherit;
  font-size: 14.5px;
  font-weight: 450;
  line-height: 1.5;
  color: #18181b;
  padding: 8px 10px 6px;
  overflow-y: auto;
}

.oui-cmp-textarea::placeholder {
  color: #8e8e93;
}

.oui-cmp-toolbar {
  margin-top: 8px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.oui-cmp-toolbar-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
}

.oui-cmp-icon-btn {
  width: 40px;
  height: 40px;
  padding: 0;
  flex-shrink: 0;
  border-radius: 13px;
  border: 1px solid rgba(17, 17, 17, 0.045);
  background: rgba(244, 244, 245, 0.78);
  color: #18181b;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease;
}

.oui-cmp-icon-btn:hover {
  background: #ececef;
  border-color: rgba(17, 17, 17, 0.08);
}

.oui-cmp-icon-btn:focus-visible,
.oui-cmp-model-btn:focus-visible,
.oui-cmp-send-btn:focus-visible {
  outline: 2px solid rgba(17, 17, 17, 0.35);
  outline-offset: 2px;
}

.oui-cmp-model-btn {
  height: 40px;
  max-width: 100%;
  padding: 0 12px 0 14px;
  border-radius: 13px;
  border: 1px solid rgba(17, 17, 17, 0.045);
  background: rgba(244, 244, 245, 0.78);
  color: #18181b;
  font-family: inherit;
  font-size: 13.5px;
  font-weight: 500;
  letter-spacing: -0.01em;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  min-width: 0;
  transition: background-color 140ms ease, border-color 140ms ease;
}

.oui-cmp-model-btn:hover,
.oui-cmp-model-btn[aria-expanded="true"] {
  background: #ececef;
  border-color: rgba(17, 17, 17, 0.08);
}

.oui-cmp-model-name {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.oui-cmp-chevron {
  flex-shrink: 0;
  color: #3f3f46;
}

.oui-cmp-send-btn {
  width: 40px;
  height: 40px;
  padding: 0;
  flex-shrink: 0;
  border: none;
  border-radius: 50%;
  background: #111111;
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 140ms ease, transform 120ms ease;
}

.oui-cmp-send-btn:disabled {
  cursor: default;
}

.oui-cmp-send-btn:hover:not(:disabled) {
  background: #27272a;
}

.oui-cmp-send-btn:active:not(:disabled) {
  transform: scale(0.95);
}

@media (max-width: 480px) {
  .oui-cmp-thumb {
    flex: 0 0 96px;
    width: 96px;
    height: 76px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .oui-cmp-att-shell,
  .oui-cmp-att-shell[data-open="true"],
  .oui-cmp-thumb,
  .oui-cmp-thumb-remove,
  .oui-cmp-thumb-img,
  .oui-cmp-icon-btn,
  .oui-cmp-model-btn,
  .oui-cmp-send-btn,
  .oui-cmp-card,
  .oui-cmp-home-card,
  .oui-cmp-home-enter,
  .oui-home-heading-enter,
  .oui-cmp-home-textarea,
  .oui-cmp-home-icon-btn,
  .oui-cmp-home-model-btn {
    transition: none !important;
    animation: none !important;
  }
  .oui-cmp-thumb-progress::after {
    animation: none !important;
  }
}

/* Homepage single-row pill composer with downward expansion */
@keyframes oui-home-heading-enter {
  from {
    opacity: 0;
    transform: translate3d(0, 5px, 0);
    filter: blur(3px);
  }
  to {
    opacity: 1;
    transform: translate3d(0, 0, 0);
    filter: blur(0px);
  }
}

@keyframes oui-cmp-home-enter {
  from {
    opacity: 0;
    transform: translate3d(0, 6px, 0);
  }
  to {
    opacity: 1;
    transform: translate3d(0, 0, 0);
  }
}

.oui-home-heading-enter {
  animation: oui-home-heading-enter 480ms cubic-bezier(0.22, 1, 0.36, 1) 30ms backwards;
}

.oui-cmp-home-enter {
  width: 100%;
  animation: oui-cmp-home-enter 520ms cubic-bezier(0.22, 1, 0.36, 1) 100ms backwards;
}

.oui-cmp-home-card {
  position: relative;
  z-index: 20;
  width: 100%;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  grid-template-rows: auto auto auto;
  grid-template-areas:
    "att   att   att"
    "plus  input right";
  align-items: center;
  column-gap: 8px;
  row-gap: 0;
  min-height: 68px;
  padding: 13px 14px;
  border-radius: 34px;
  background: #ffffff;
  border: 1px solid rgba(17, 17, 17, 0.06);
  box-shadow:
    0 6px 24px -8px rgba(15, 23, 42, 0.09),
    0 1px 3px rgba(15, 23, 42, 0.04);
  pointer-events: auto;
  overflow: visible;
  transition:
    border-radius 240ms cubic-bezier(0.22, 1, 0.36, 1),
    padding 240ms cubic-bezier(0.22, 1, 0.36, 1),
    box-shadow 220ms ease,
    border-color 180ms ease;
}

.oui-cmp-home-card[data-expanded="true"] {
  grid-template-areas:
    "att   att   att"
    "input input input"
    "plus  .     right";
  row-gap: 8px;
  padding: 12px 14px;
  border-radius: 28px;
  transition:
    border-radius 300ms cubic-bezier(0.22, 1, 0.36, 1),
    padding 300ms cubic-bezier(0.22, 1, 0.36, 1),
    box-shadow 220ms ease,
    border-color 180ms ease;
}

.oui-cmp-home-card[data-dragging="true"] {
  border-color: rgba(17, 17, 17, 0.22);
  box-shadow:
    0 10px 30px -8px rgba(15, 23, 42, 0.14),
    0 0 0 3px rgba(17, 17, 17, 0.05);
}

.oui-cmp-home-card .oui-cmp-att-shell {
  grid-area: att;
}

.oui-cmp-home-card .oui-cmp-att-row {
  padding: 2px 2px 8px;
}

.oui-cmp-home-textarea {
  grid-area: input;
  width: 100%;
  min-width: 0;
  resize: none;
  border: none;
  outline: none;
  background: transparent;
  font-family: inherit;
  font-size: 15.5px;
  font-weight: 450;
  line-height: 1.5;
  color: #18181b;
  padding: 0 4px;
  margin: 0;
  overflow-y: auto;
  transition: padding 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

.oui-cmp-home-card[data-expanded="true"] .oui-cmp-home-textarea {
  padding: 4px 6px 2px;
  transition: padding 300ms cubic-bezier(0.22, 1, 0.36, 1);
}

.oui-cmp-home-textarea::placeholder {
  color: #8e8e93;
}

.oui-cmp-home-plus {
  grid-area: plus;
  display: inline-flex;
  align-items: center;
}

.oui-cmp-home-right {
  grid-area: right;
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  min-width: 0;
}

.oui-cmp-home-icon-btn {
  width: 40px;
  height: 40px;
  padding: 0;
  flex-shrink: 0;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: #18181b;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease;
}

.oui-cmp-home-icon-btn:hover {
  background: rgba(17, 17, 17, 0.05);
}

.oui-cmp-home-model-btn {
  height: 40px;
  max-width: min(240px, 44vw);
  padding: 0 10px 0 12px;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: #18181b;
  font-family: inherit;
  font-size: 14px;
  font-weight: 500;
  letter-spacing: -0.012em;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  min-width: 0;
  transition: background-color 140ms ease;
}

.oui-cmp-home-model-btn:hover,
.oui-cmp-home-model-btn[aria-expanded="true"] {
  background: rgba(17, 17, 17, 0.05);
}

.oui-cmp-home-icon-btn:focus-visible,
.oui-cmp-home-model-btn:focus-visible {
  outline: 2px solid rgba(17, 17, 17, 0.3);
  outline-offset: 2px;
}

.oui-cmp-home-mirror {
  position: absolute;
  top: 0;
  left: 0;
  visibility: hidden;
  pointer-events: none;
  font-family: inherit;
  font-size: 15.5px;
  font-weight: 450;
  line-height: 1.5;
  padding: 0 4px;
  white-space: pre-wrap;
  word-break: break-word;
  overflow-wrap: anywhere;
  box-sizing: border-box;
  height: auto;
  overflow: hidden;
}

@media (max-width: 520px) {
  .oui-cmp-home-model-btn {
    max-width: 148px;
    padding: 0 8px;
    font-size: 13px;
  }
}
`;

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
  placeholder = "Ask Anything",
  compact = false,
  variant = "thread",
  popoverPlacement = "down",
  onNotify,
}: InlineComposerProps) {
  const isHome = variant === "home";
  const internalRef = useRef<HTMLTextAreaElement>(null);
  const textareaRef = externalRef ?? internalRef;
  const homeCardRef = useRef<HTMLFormElement>(null);
  const homePlusRef = useRef<HTMLDivElement>(null);
  const homeRightRef = useRef<HTMLDivElement>(null);
  const homeMirrorRef = useRef<HTMLDivElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const objectUrlsRef = useRef<Set<string>>(new Set());
  const removeTimersRef = useRef<Map<string, number>>(new Map());
  const dragDepthRef = useRef(0);

  const [modelOpen, setModelOpen] = useState(false);
  const [attachments, setAttachments] = useState<ScannedAttachment[]>([]);
  const [removingIds, setRemovingIds] = useState<Set<string>>(() => new Set());
  const [isDragging, setIsDragging] = useState(false);
  const [isHomeMultiline, setIsHomeMultiline] = useState(false);
  const [compactInputWidth, setCompactInputWidth] = useState<number>(480);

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

  // Revoke any remaining local object URLs and clear removal timers on unmount
  useEffect(() => {
    const urls = objectUrlsRef.current;
    const timers = removeTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);

  const revokeUrlLater = useCallback((url?: string | null) => {
    if (!url || !objectUrlsRef.current.has(url)) return;
    window.setTimeout(() => {
      if (objectUrlsRef.current.has(url)) {
        URL.revokeObjectURL(url);
        objectUrlsRef.current.delete(url);
      }
    }, 320);
  }, []);

  const activeAttachments = attachments.filter((a) => !removingIds.has(a.id));
  const readyAttachments = activeAttachments.filter((a) => !a.scanning && !a.error);
  const hasVisibleAttachments = activeAttachments.length > 0;
  const isHomeExpanded = isHome && (hasVisibleAttachments || isHomeMultiline);
  const canSend = (Boolean(value.trim()) || readyAttachments.length > 0) && !isRunning;

  // Measure the compact pill's available input width so switching to expanded never oscillates
  useEffect(() => {
    if (!isHome) return;
    const card = homeCardRef.current;
    if (!card) return;

    const updateWidth = () => {
      const cardRect = card.getBoundingClientRect();
      const plusW = homePlusRef.current?.getBoundingClientRect().width ?? 40;
      const rightW = homeRightRef.current?.getBoundingClientRect().width ?? 220;
      // Subtract card horizontal padding (28px) and two column gaps (16px)
      const avail = Math.max(120, Math.floor(cardRect.width - plusW - rightW - 44));
      setCompactInputWidth(avail);
    };

    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(card);
    if (homeRightRef.current) ro.observe(homeRightRef.current);
    return () => ro.disconnect();
  }, [isHome]);

  // Detect multiline state against the stable compact input width (no layout-switch oscillation)
  useEffect(() => {
    if (!isHome) {
      setIsHomeMultiline(false);
      return;
    }
    if (!value) {
      setIsHomeMultiline(false);
      return;
    }
    if (value.includes("\n")) {
      setIsHomeMultiline(true);
      return;
    }
    const mirror = homeMirrorRef.current;
    if (!mirror) {
      setIsHomeMultiline(false);
      return;
    }
    // Single line at 15.5px * 1.5 = 23.25px; > 30px reliably means text wrapped onto 2+ lines
    setIsHomeMultiline(mirror.scrollHeight > 30);
  }, [isHome, value, compactInputWidth]);

  // Auto-expand textarea height cleanly
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    if (isHome && !isHomeExpanded) {
      el.style.height = "24px";
      return;
    }
    el.style.height = "auto";
    const maxH = compact ? 124 : 180;
    const minH = isHome ? 44 : compact ? 48 : 66;
    el.style.height = `${Math.max(minH, Math.min(el.scrollHeight, maxH))}px`;
  }, [value, compact, isHome, isHomeExpanded, textareaRef]);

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

  const handleFilesSelected = async (fileList: FileList | File[] | null) => {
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

      const localPreviewUrl =
        guessedKind === "image" ? URL.createObjectURL(file) : null;
      if (localPreviewUrl) {
        objectUrlsRef.current.add(localPreviewUrl);
      }

      setAttachments((prev) => [
        ...prev,
        {
          id,
          name: file.name,
          source: file,
          kind: guessedKind,
          summary: "Scanning...",
          extractedText: "",
          localPreviewUrl,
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

        if (guessedKind === "image") {
          // Keep the original File for the score reader. Only persist a thumbnail.
          const previewUrl = await imageThumbnail(file);
          if (!previewUrl) throw new Error("Cannot read this image. Try PNG or JPEG.");
          setAttachments(prev => prev.map(item => item.id === id
            ? { ...item, previewUrl, summary: "Image ready", scanning: false,
                extractedText: `[Attached Image: ${file.name}]` }
            : item));
          continue;
        }
        const body = new FormData();
        body.append("file", file);
        const res = await fetch("/api/scan-file", { method: "POST", body });
        const data = (await res.json().catch(() => ({}))) as {
          summary?: string;
          extractedText?: string;
          previewUrl?: string | null;
          kind?: ScannedAttachment["kind"];
          error?: string;
        };

        if (!res.ok) {
          throw new Error(uploadError(res.status, data.error, "Scan failed"));
        }

        const previewUrl = data.previewUrl ?? null;
        setAttachments((prev) =>
          prev.map((item) =>
            item.id === id
              ? {
                ...item,
                kind: data.kind ?? item.kind,
                summary: data.summary ?? "Scanned",
                extractedText: data.extractedText ?? "",
                previewUrl,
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

  const removeAttachment = (file: ScannedAttachment) => {
    if (removeTimersRef.current.has(file.id)) return;
    setRemovingIds((prev) => {
      const next = new Set(prev);
      next.add(file.id);
      return next;
    });
    const timer = window.setTimeout(() => {
      removeTimersRef.current.delete(file.id);
      setAttachments((prev) => prev.filter((item) => item.id !== file.id));
      setRemovingIds((prev) => {
        if (!prev.has(file.id)) return prev;
        const next = new Set(prev);
        next.delete(file.id);
        return next;
      });
      revokeUrlLater(file.localPreviewUrl);
    }, REMOVE_EXIT_MS);
    removeTimersRef.current.set(file.id, timer);
  };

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
        ? readyAttachments.map((a) => withSource({
          name: a.name,
          kind: a.kind,
          summary: a.summary,
          previewUrl: a.previewUrl ?? null,
        }, a.source))
        : undefined;

    for (const att of attachments) {
      revokeUrlLater(att.localPreviewUrl);
    }
    for (const timer of removeTimersRef.current.values()) {
      window.clearTimeout(timer);
    }
    removeTimersRef.current.clear();

    onSubmit({
      searchMode: false,
      canvasMode: false,
      attachmentContext,
      attachmentNames,
      attachments: threadAttachments,
      documents: documents.length > 0 ? documents : undefined,
    });
    setRemovingIds(new Set());
    setAttachments([]);
  };

  const restingHeight = compact ? 116 : 134;

  const connectorPopover = showConnectors ? (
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
  ) : null;

  const attachmentShell = (
    <div
      className="oui-cmp-att-shell"
      data-open={hasVisibleAttachments ? "true" : "false"}
      aria-hidden={!hasVisibleAttachments}
    >
      <div className="oui-cmp-att-inner">
        <div className="oui-cmp-att-row" role="list" aria-label="Attached files">
          {attachments.map((att) => {
            const isRemoving = removingIds.has(att.id);
            const imgSrc =
              att.kind === "image"
                ? att.localPreviewUrl || att.previewUrl || null
                : null;
            const badgeColor =
              att.kind === "excel"
                ? "#107844"
                : att.kind === "pdf"
                  ? "#ce3632"
                  : "#2767ce";
            const badgeLabel =
              att.kind === "excel"
                ? "SHEET"
                : att.kind === "pdf"
                  ? "PDF"
                  : "DOC";
            const tipText = [
              att.name,
              att.error || att.summary,
              att.doc ? DOC_CONSENT_NOTE : null,
            ]
              .filter(Boolean)
              .join(" — ");

            return (
              <div
                key={att.id}
                role="listitem"
                className="oui-cmp-thumb"
                data-removing={isRemoving ? "true" : undefined}
                title={tipText}
              >
                {imgSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={imgSrc}
                    alt={att.name}
                    className="oui-cmp-thumb-img"
                    data-scanning={att.scanning ? "true" : undefined}
                  />
                ) : (
                  <div className="oui-cmp-thumb-doc">
                    <span
                      className="oui-cmp-thumb-badge"
                      style={{ background: badgeColor }}
                    >
                      {badgeLabel}
                    </span>
                    <span className="oui-cmp-thumb-docname">{att.name}</span>
                  </div>
                )}

                {att.scanning && (
                  <div className="oui-cmp-thumb-progress" aria-hidden="true" />
                )}

                {att.error && (
                  <div className="oui-cmp-thumb-error" role="status">
                    {att.error}
                  </div>
                )}

                <button
                  type="button"
                  className="oui-cmp-thumb-remove"
                  aria-label={`Remove ${att.name}`}
                  tabIndex={isRemoving ? -1 : 0}
                  onClick={() => removeAttachment(att)}
                >
                  <svg
                    width="11"
                    height="11"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    aria-hidden="true"
                  >
                    <path d="M6 6l12 12M18 6 6 18" />
                  </svg>
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );

  const modelDropdown = modelOpen ? (
    <div
      role="listbox"
      aria-label="Select model"
      style={{
        position: "absolute",
        ...(isHome ? { right: 0 } : { left: 0 }),
        ...(popoverPlacement === "up"
          ? { bottom: "calc(100% + 8px)" }
          : { top: "calc(100% + 8px)" }),
        width: 272,
        maxWidth: "min(272px, calc(100vw - 88px))",
        maxHeight: "min(340px, 42dvh)",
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
              letterSpacing: "0.01em",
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
  ) : null;

  const sendButton = isRunning ? (
    <button
      type="button"
      className="oui-cmp-send-btn"
      title="Stop generating"
      aria-label="Stop generating"
      onClick={onCancel}
    >
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        <rect x="1.5" y="1.5" width="9" height="9" rx="2.2" fill="currentColor" />
      </svg>
    </button>
  ) : (
    <button
      type="submit"
      className="oui-cmp-send-btn"
      title="Send"
      aria-label="Send"
      disabled={!canSend}
    >
      <svg
        width="17"
        height="17"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 19V5m-6 6 6-6 6 6" />
      </svg>
    </button>
  );

  const fileInput = (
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
  );

  const dragHandlers = {
    onDragEnter: (e: React.DragEvent<HTMLFormElement>) => {
      if (!e.dataTransfer?.types?.includes("Files")) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setIsDragging(true);
    },
    onDragOver: (e: React.DragEvent<HTMLFormElement>) => {
      if (!e.dataTransfer?.types?.includes("Files")) return;
      e.preventDefault();
    },
    onDragLeave: (e: React.DragEvent<HTMLFormElement>) => {
      if (!e.dataTransfer?.types?.includes("Files")) return;
      e.preventDefault();
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setIsDragging(false);
    },
    onDrop: (e: React.DragEvent<HTMLFormElement>) => {
      if (!e.dataTransfer?.files?.length) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setIsDragging(false);
      void handleFilesSelected(e.dataTransfer.files);
    },
  };

  if (isHome) {
    return (
      <div
        className="oui-composer-wrap"
        style={{ position: "relative", width: "100%", marginTop: 0 }}
      >
        <style>{COMPOSER_SCOPED_CSS}</style>
        {fileInput}

        {/* Hidden single-column mirror anchored to the stable compact input width */}
        <div
          ref={homeMirrorRef}
          aria-hidden="true"
          className="oui-cmp-home-mirror"
          style={{ width: compactInputWidth }}
        >
          {value || placeholder}
        </div>

        <div className="oui-cmp-home-enter">
        <form
          ref={homeCardRef}
          className="oui-cmp-home-card"
          data-expanded={isHomeExpanded ? "true" : "false"}
          data-dragging={isDragging ? "true" : undefined}
          onSubmit={(e) => {
            e.preventDefault();
            triggerSubmit();
          }}
          {...dragHandlers}
        >
          {connectorPopover}
          {attachmentShell}

          <div ref={homePlusRef} className="oui-cmp-home-plus">
            <button
              type="button"
              className="oui-cmp-home-icon-btn"
              title="Attach images or documents"
              aria-label="Attach images or documents"
              onClick={() => fileInputRef.current?.click()}
            >
              <svg
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.65"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
            </button>
          </div>

          <textarea
            ref={textareaRef}
            className="oui-cmp-home-textarea"
            rows={1}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                triggerSubmit();
              }
            }}
            onPaste={(e) => {
              const files = e.clipboardData?.files;
              if (files && files.length > 0) {
                e.preventDefault();
                void handleFilesSelected(files);
              }
            }}
            placeholder={placeholder}
            style={{
              minHeight: isHomeExpanded ? 44 : 24,
              maxHeight: 180,
            }}
          />

          <div ref={homeRightRef} className="oui-cmp-home-right">
            <div ref={pickerRef} style={{ position: "relative", minWidth: 0 }}>
              <button
                type="button"
                onClick={() => setModelOpen((prev) => !prev)}
                aria-expanded={modelOpen}
                aria-label={`Select model, ${activeModel?.name ?? "Model"}`}
                className="oui-cmp-home-model-btn"
              >
                <span className="oui-cmp-model-name">
                  {activeModel?.name ?? "Model"}
                </span>
                <svg
                  className="oui-cmp-chevron"
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>
              {modelDropdown}
            </div>

            {sendButton}
          </div>
        </form>
        </div>
      </div>
    );
  }

  return (
    <div className="oui-composer-wrap" style={{ position: "relative", width: "100%" }}>
      <style>{COMPOSER_SCOPED_CSS}</style>

      {/* Reserves the exact resting composer height so upward expansion never shifts surrounding layout */}
      <div
        aria-hidden="true"
        style={{
          height: restingHeight,
          pointerEvents: "none",
          visibility: "hidden",
        }}
      />

      {fileInput}

      <form
        className="oui-cmp-card"
        data-dragging={isDragging ? "true" : undefined}
        onSubmit={(e) => {
          e.preventDefault();
          triggerSubmit();
        }}
        {...dragHandlers}
      >
        {connectorPopover}
        {attachmentShell}

        {/* Middle: Auto-expanding Borderless Textarea */}
        <textarea
          ref={textareaRef}
          className="oui-cmp-textarea"
          rows={1}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              triggerSubmit();
            }
          }}
          onPaste={(e) => {
            const files = e.clipboardData?.files;
            if (files && files.length > 0) {
              e.preventDefault();
              void handleFilesSelected(files);
            }
          }}
          placeholder={placeholder}
          style={{
            minHeight: compact ? 48 : 66,
            maxHeight: compact ? 124 : 180,
          }}
        />

        {/* Bottom: Minimal Toolbar */}
        <div className="oui-cmp-toolbar">
          <div className="oui-cmp-toolbar-left">
            <button
              type="button"
              className="oui-cmp-icon-btn"
              title="Attach images or documents"
              aria-label="Attach images or documents"
              onClick={() => fileInputRef.current?.click()}
            >
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
            </button>

            <div ref={pickerRef} style={{ position: "relative", minWidth: 0 }}>
              <button
                type="button"
                onClick={() => setModelOpen((prev) => !prev)}
                aria-expanded={modelOpen}
                aria-label={`Select model, ${activeModel?.name ?? "Model"}`}
                className="oui-cmp-model-btn"
              >
                <span className="oui-cmp-model-name">
                  {activeModel?.name ?? "Model"}
                </span>
                <svg
                  className="oui-cmp-chevron"
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>
              {modelDropdown}
            </div>
          </div>

          {sendButton}
        </div>
      </form>
    </div>
  );
}

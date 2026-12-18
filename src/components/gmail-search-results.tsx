"use client";

/**
 * Live Gmail search results (Requirements 15.2–15.4). Every value shown comes
 * from the Gmail API through our server routes: no AI calls, no invented
 * statuses, no raw HTML. Invoice facts are verbatim matches from the message
 * body via `extractInvoiceFacts`; anything not found shows as "Unknown".
 */

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { EmptyState, ErrorState, LoadingSkeleton } from "@/components/kit";
import { color, mutedText } from "@/components/kit/tokens";
import { formatShortReceived } from "@/components/gmail-sources-popover";
import { extractInvoiceFacts, type InvoiceFacts } from "@/lib/gmail/gmail-search";
import { messageSources, type GmailSource } from "@/lib/gmail/summary-context";
import type { MessageDetail, MessageSummary, PublicStatus } from "@/lib/gmail/types";
import { cleanSnippet } from "@/lib/gmail/text-clean";

/** Snippet row; cleaned again at render as defense in depth (Requirement 16.4). */
function SnippetLine({ sender, text }: { sender: string; text: string | undefined }) {
  const snippet = cleanSnippet(text ?? "");
  const parts = [sender, snippet].filter(Boolean);
  if (parts.length === 0) return null;
  return (
    <span
      style={{
        fontSize: 13,
        fontWeight: 450,
        lineHeight: 1.45,
        color: "#6b6b70",
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
      }}
    >
      {parts.join(" · ")}
    </span>
  );
}

export interface GmailSearchResultsProps {
  query: string;
  title?: string;
}

const LIMIT = 10;
const MAX_FACT_MESSAGES = 3;
const INVOICE_SUBJECT = /\b(invoices?|receipts?|bills?|billing|payments?)\b/i;

type LoadState =
  | { kind: "connect"; expired: boolean }
  | { kind: "error" }
  | { kind: "ok"; messages: MessageSummary[]; account: string };

type Keyed<T> = { key: string; value: T };

function GmailGlyph({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path fill="#4285F4" d="M2 18V8.5l4.5 3.4V19H3a1 1 0 0 1-1-1Z" />
      <path fill="#34A853" d="M17.5 19v-7.1L22 8.5V18a1 1 0 0 1-1 1h-3.5Z" />
      <path fill="#FBBC05" d="M17.5 11.9V6.8l2.58-1.94A1.2 1.2 0 0 1 22 5.82V8.5l-4.5 3.4Z" />
      <path fill="#EA4335" d="M6.5 11.9 12 16l5.5-4.1V6.8L12 10.9 6.5 6.8v5.1Z" />
      <path fill="#C5221F" d="M2 8.5V5.82a1.2 1.2 0 0 1 1.92-.96L6.5 6.8v5.1L2 8.5Z" />
    </svg>
  );
}

function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

function senderLabel(m: MessageSummary): string {
  const name = typeof m.from?.name === "string" ? m.from.name.trim() : "";
  if (name) return name;
  return typeof m.from?.email === "string" ? m.from.email : "";
}

function openSource(sources: GmailSource[], index: number) {
  if (index < 0 || index >= sources.length) return;
  window.dispatchEvent(
    new CustomEvent("smart-inbox:open-source", { detail: { kind: "gmail", sources, index } }),
  );
}

async function loadResults(query: string, signal: AbortSignal): Promise<LoadState> {
  const statusRes = await fetch("/api/gmail/status", { cache: "no-store", signal });
  const status = (await statusRes.json().catch(() => null)) as PublicStatus | null;
  if (!statusRes.ok || !status || typeof status.state !== "string") return { kind: "error" };
  if (status.state !== "connected") return { kind: "connect", expired: status.state === "expired" };

  const url = `/api/gmail/messages?q=${encodeURIComponent(query)}&limit=${LIMIT}`;
  const res = await fetch(url, { cache: "no-store", signal });
  if (res.status === 401) {
    const body = (await res.json().catch(() => null)) as { state?: string } | null;
    return { kind: "connect", expired: body?.state === "expired" };
  }
  if (!res.ok) return { kind: "error" };
  const body = (await res.json().catch(() => null)) as { messages?: unknown } | null;
  const messages = Array.isArray(body?.messages) ? (body.messages as MessageSummary[]) : [];
  return { kind: "ok", messages, account: status.email ?? "" };
}

const factRow: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) auto",
  alignItems: "baseline",
  gap: "4px 16px",
  padding: "8px 0",
};

function InvoiceFactsTable({
  facts,
  subject,
  onOpen,
}: {
  facts: InvoiceFacts;
  subject: string;
  onOpen: () => void;
}) {
  return (
    <div
      style={{
        background: "#f5f5f4",
        border: "none",
        borderRadius: 18,
        padding: "16px 20px",
        display: "grid",
        gap: 6,
      }}
    >
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, minWidth: 0 }}>
        <span style={{ fontSize: 13.5, fontWeight: 600, color: "#111111", flexShrink: 0 }}>
          Verified from email
        </span>
        <button
          type="button"
          onClick={onOpen}
          title="Open the source email"
          style={{
            ...mutedText,
            border: "none",
            background: "transparent",
            padding: 0,
            cursor: "pointer",
            color: "#6b6b70",
            textDecoration: "underline",
            textUnderlineOffset: 2,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            minWidth: 0,
          }}
        >
          {subject || "(no subject)"}
        </button>
      </div>
      <div style={{ display: "grid", gap: 2 }}>
        {facts.fields.map((f) => (
          <div key={f.label} style={factRow}>
            <span style={{ fontSize: 14, fontWeight: 560, color: "#111111" }}>{f.label}</span>
            <span
              style={{ fontSize: 13.5, color: f.value !== null ? "#52525b" : color.subtle, textAlign: "right" }}
              title={f.value !== null ? f.evidence : undefined}
            >
              {f.value !== null ? f.value : "Unknown"}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function GmailSearchResults({ query, title }: GmailSearchResultsProps) {
  const q = typeof query === "string" ? query.trim() : "";
  const [attempt, setAttempt] = useState(0);
  const requestKey = `${attempt}|${q}`;
  const [result, setResult] = useState<Keyed<LoadState> | null>(null);
  const [facts, setFacts] = useState<Keyed<Record<string, InvoiceFacts>> | null>(null);

  useEffect(() => {
    if (!q) return;
    const controller = new AbortController();
    loadResults(q, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setResult({ key: requestKey, value });
      })
      .catch((err) => {
        if (!isAbort(err) && !controller.signal.aborted) {
          setResult({ key: requestKey, value: { kind: "error" } });
        }
      });
    return () => controller.abort();
  }, [q, requestKey]);

  const state = result && result.key === requestKey ? result.value : null;
  const messages = useMemo(() => (state?.kind === "ok" ? state.messages : []), [state]);
  const sources = useMemo(
    () => messageSources(messages.map((m) => ({ ...m, body: "" }) as MessageDetail)),
    [messages],
  );

  // Invoice-looking messages among the first three results.
  const invoiceIds = useMemo(
    () =>
      messages
        .slice(0, MAX_FACT_MESSAGES)
        .filter((m) => INVOICE_SUBJECT.test(m.subject ?? ""))
        .map((m) => m.id),
    [messages],
  );
  const factsKey = `${requestKey}|${invoiceIds.join(",")}`;

  useEffect(() => {
    if (invoiceIds.length === 0) return;
    const controller = new AbortController();
    void Promise.all(
      invoiceIds.map(async (id): Promise<[string, InvoiceFacts] | null> => {
        try {
          const res = await fetch(`/api/gmail/messages/${encodeURIComponent(id)}`, {
            cache: "no-store",
            signal: controller.signal,
          });
          if (!res.ok) return null;
          const body = (await res.json().catch(() => null)) as { message?: MessageDetail } | null;
          const m = body?.message;
          if (!m) return null;
          const extracted = extractInvoiceFacts({
            subject: m.subject ?? "",
            from: m.from?.email ?? "",
            body: typeof m.body === "string" ? m.body : "",
          });
          return extracted.isInvoice ? [id, extracted] : null;
        } catch {
          return null;
        }
      }),
    ).then((entries) => {
      if (controller.signal.aborted) return;
      const map: Record<string, InvoiceFacts> = {};
      for (const e of entries) if (e) map[e[0]] = e[1];
      setFacts({ key: factsKey, value: map });
    });
    return () => controller.abort();
  }, [factsKey, invoiceIds]);

  const factsMap = facts && facts.key === factsKey ? facts.value : {};

  if (!q) return <EmptyState title="No matching emails" description="No Gmail search query was given." />;
  if (!state) return <LoadingSkeleton lines={4} label="Searching Gmail" />;
  if (state.kind === "connect") {
    return (
      <EmptyState
        title="Connect Gmail"
        description={
          state.expired
            ? "Your Gmail connection expired. Reconnect to search your emails."
            : "Connect your Gmail account to search your emails."
        }
        action={{ label: "Connect Gmail", href: "/connectors" }}
      />
    );
  }
  if (state.kind === "error") {
    return (
      <ErrorState
        title="Couldn't search Gmail"
        message="The Gmail search request failed."
        onRetry={() => setAttempt((a) => a + 1)}
      />
    );
  }
  if (messages.length === 0) {
    return <EmptyState title="No matching emails" description={title ? `${title} · ${q}` : q} />;
  }

  const n = messages.length;
  return (
    <div className="oui-fade-up" style={{ display: "grid", gap: 10, minWidth: 0 }}>
      <div
        style={{
          background: "#f5f5f4",
          border: "none",
          borderRadius: 18,
          padding: 10,
          display: "grid",
          gap: 2,
          overflow: "hidden",
        }}
      >
        {/* Gmail logo + title + count inside the container */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "8px 14px 10px",
            minWidth: 0,
            flexWrap: "wrap",
          }}
        >
          <GmailGlyph size={16} />
          <span style={{ fontSize: 14, fontWeight: 620, color: "#111111", letterSpacing: "-0.015em" }}>
            {title || "Gmail results"}
          </span>
          <span
            style={{
              fontSize: 12.5,
              color: "#6b6b70",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              minWidth: 0,
            }}
          >
            {n} matching {n === 1 ? "message" : "messages"}
            {state.account ? ` · ${state.account}` : ""}
          </span>
        </div>

        {messages.map((m, i) => (
          <button
            key={m.id}
            type="button"
            onClick={() => openSource(sources, i)}
            title="Open email"
            className="oui-row"
            style={{
              display: "grid",
              gridTemplateColumns: "minmax(0, 1fr) auto",
              columnGap: 20,
              rowGap: 3,
              alignItems: "baseline",
              width: "100%",
              textAlign: "left",
              padding: "12px 14px",
              border: "none",
              borderRadius: 13,
              background: "transparent",
              cursor: "pointer",
              color: "#111111",
              font: "inherit",
            }}
          >
            <div style={{ display: "grid", gap: 2, minWidth: 0 }}>
              <span
                style={{
                  fontSize: 14.5,
                  fontWeight: 580,
                  letterSpacing: "-0.014em",
                  color: "#111111",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {m.subject || "(no subject)"}
              </span>
              <SnippetLine sender={senderLabel(m)} text={m.snippet} />
            </div>
            <span
              style={{
                fontSize: 13,
                fontWeight: 480,
                color: "#6b6b70",
                whiteSpace: "nowrap",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {formatShortReceived(m.date)}
            </span>
          </button>
        ))}
      </div>

      {messages.slice(0, MAX_FACT_MESSAGES).map((m, i) =>
        factsMap[m.id] ? (
          <InvoiceFactsTable
            key={m.id}
            facts={factsMap[m.id]}
            subject={m.subject}
            onOpen={() => openSource(sources, i)}
          />
        ) : null,
      )}
    </div>
  );
}

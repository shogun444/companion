"use client";

// Phase 3 read-only view of a live Gmail thread. Email content is untrusted:
// it is rendered only as React text nodes (no HTML, Markdown, or iframes).
// Phase 4 replaces this view with the OpenUI EmailComposerCard.

import { useEffect, useState, type CSSProperties } from "react";
import type { Address, ThreadDetail } from "@/lib/gmail/types";

interface Props {
  threadId: string;
  loadThread: (threadId: string) => Promise<ThreadDetail | null>;
}

type ViewState =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "ready"; detail: ThreadDetail };

function formatAddress(a: Address): string {
  if (a.name && a.email) return `${a.name} <${a.email}>`;
  return a.email || a.name || "";
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

const cardStyle: CSSProperties = {
  background: "#ffffff",
  border: "1px solid rgba(228, 228, 231, 0.85)",
  borderRadius: 16,
  boxShadow: "0 1px 3px rgba(0, 0, 0, 0.05)",
  padding: "16px 18px",
};

const mutedStyle: CSSProperties = { fontSize: 12, color: "#71717a", lineHeight: 1.5 };

export function GmailThreadView({ threadId, loadThread }: Props) {
  const [state, setState] = useState<{ id: string; view: ViewState }>({
    id: threadId,
    view: { kind: "loading" },
  });
  const [attempt, setAttempt] = useState(0);

  // Reset to loading when the thread changes (derived during render).
  if (state.id !== threadId) {
    setState({ id: threadId, view: { kind: "loading" } });
  }

  useEffect(() => {
    let cancelled = false;
    void loadThread(threadId).then((detail) => {
      if (cancelled) return;
      setState({
        id: threadId,
        view: detail ? { kind: "ready", detail } : { kind: "error" },
      });
    });
    return () => {
      cancelled = true;
    };
  }, [threadId, loadThread, attempt]);

  const view = state.id === threadId ? state.view : { kind: "loading" as const };

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={{ ...mutedStyle, fontWeight: 600 }}>Live Gmail thread · read-only</div>

      {view.kind === "loading" && (
        <div style={{ ...cardStyle, ...mutedStyle }}>Loading thread from Gmail…</div>
      )}

      {view.kind === "error" && (
        <div style={{ ...cardStyle, display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ fontSize: 13, color: "#b91c1c" }}>
            Couldn&apos;t load this Gmail thread.
          </span>
          <button
            type="button"
            onClick={() => {
              setState({ id: threadId, view: { kind: "loading" } });
              setAttempt((n) => n + 1);
            }}
            style={{
              border: "1px solid rgba(228, 228, 231, 0.85)",
              borderRadius: 9999,
              padding: "4px 11px",
              fontSize: 12,
              fontWeight: 600,
              background: "#ffffff",
              color: "#18181b",
              cursor: "pointer",
            }}
          >
            Retry
          </button>
        </div>
      )}

      {view.kind === "ready" && (
        <>
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 650, color: "#18181b", letterSpacing: "-0.015em" }}>
            {view.detail.subject || "(no subject)"}
          </h3>
          {view.detail.messages.map((m) => {
            const to = m.to.map(formatAddress).filter(Boolean).join(", ");
            const cc = m.cc.map(formatAddress).filter(Boolean).join(", ");
            return (
              <article key={m.id} style={cardStyle}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
                  <div style={{ minWidth: 0 }}>
                    <span style={{ fontSize: 13.5, fontWeight: 600, color: "#18181b" }}>
                      {m.from.name || m.from.email}
                    </span>
                    {m.from.name && m.from.email && (
                      <span style={{ ...mutedStyle, marginLeft: 6 }}>{m.from.email}</span>
                    )}
                  </div>
                  <span style={{ ...mutedStyle, flexShrink: 0 }}>{formatDate(m.date)}</span>
                </div>
                {to && <div style={mutedStyle}>To: {to}</div>}
                {cc && <div style={mutedStyle}>Cc: {cc}</div>}
                <div
                  style={{
                    marginTop: 10,
                    fontSize: 13.5,
                    lineHeight: 1.6,
                    color: "#27272a",
                    whiteSpace: "pre-wrap",
                    overflowWrap: "anywhere",
                  }}
                >
                  {m.body || "(no text content)"}
                </div>
              </article>
            );
          })}
        </>
      )}
    </div>
  );
}

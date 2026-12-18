"use client";

// Right-side drawer that shows one real Gmail message opened from the
// "Received N emails" popover, with Previous/Next among that turn's sources.
// No AI calls. Email content is untrusted and is rendered only through React
// elements (GmailEmailView), never as HTML, Markdown, or in an iframe.

import { useEffect, useState, type CSSProperties } from "react";
import { GmailEmailView } from "@/components/gmail-email-view";
import { SourceDrawerShell } from "@/components/kit/source-drawer-shell";
import { ActionStatus } from "@/components/kit/display";
import type { MessageResponse } from "@/hooks/use-gmail";
import type { GmailSource } from "@/lib/gmail/summary-context";
import type { Address, ThreadDetail, ThreadMessage } from "@/lib/gmail/types";

export interface GmailEmailDrawerProps {
  sources: GmailSource[];
  index: number | null;
  account?: string;
  loadMessage: (messageId: string, signal?: AbortSignal) => Promise<MessageResponse | null>;
  loadThread: (threadId: string) => Promise<ThreadDetail | null>;
  onClose: () => void;
  onNavigate: (index: number) => void;
  /** Starts the AI draft-reply flow for the shown message. */
  onDraftReply: (target: { messageId: string; threadId: string }) => void;
  /** Inline confirm / progress / error for the draft flow, shown in the footer. */
  draftNotice?: DrawerDraftNotice | null;
}

export type DrawerDraftNotice =
  | { kind: "confirm"; text: string; confirmLabel: string; onConfirm: () => void; onCancel: () => void }
  | { kind: "working"; label: string }
  | { kind: "error"; text: string; actionLabel?: string; onAction?: () => void; onDismiss: () => void };

function DraftNoticeBar({ notice }: { notice: DrawerDraftNotice }) {
  if (notice.kind === "working") return <ActionStatus state="working" label={notice.label} />;
  if (notice.kind === "confirm") {
    return (
      <div role="group" aria-label="Confirm" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
        <span style={{ fontSize: 12.5, color: "#27272a", flex: "1 1 220px", minWidth: 0 }}>{notice.text}</span>
        <button type="button" onClick={notice.onCancel} className="oui-press" style={pillButton(false)}>
          Cancel
        </button>
        <button type="button" onClick={notice.onConfirm} className="oui-press" style={pillButton(true)}>
          {notice.confirmLabel}
        </button>
      </div>
    );
  }
  return (
    <div role="alert" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
      <span style={{ fontSize: 12.5, color: "#b91c1c", flex: "1 1 220px", minWidth: 0 }}>{notice.text}</span>
      <button type="button" onClick={notice.onDismiss} className="oui-press" style={pillButton(false)}>
        Dismiss
      </button>
      {notice.actionLabel && notice.onAction && (
        <button type="button" onClick={notice.onAction} className="oui-press" style={pillButton(true)}>
          {notice.actionLabel}
        </button>
      )}
    </div>
  );
}

type ViewState =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "message"; data: MessageResponse }
  | { kind: "thread"; detail: ThreadDetail; latest: ThreadMessage | null };

/** Header fields shared by MessageDetail and ThreadMessage. */
type MetaFields = Pick<ThreadMessage, "from" | "to" | "cc" | "subject" | "date" | "internalDate">;

const GMAIL_THREAD_ID = /^[0-9a-f]{16}$/;

/** Gmail web link for a thread, or null when the ID is not a Gmail hex thread ID. */
export function gmailThreadUrl(threadId: string): string | null {
  return GMAIL_THREAD_ID.test(threadId) ? `https://mail.google.com/mail/u/0/#all/${threadId}` : null;
}

/** Full local timestamp with weekday, year, and short time zone. Empty when unknown. */
export function formatExactTimestamp(m: Pick<MetaFields, "date" | "internalDate">): string {
  const ms = Number(m?.internalDate);
  const d = Number.isFinite(ms) && ms > 0 ? new Date(ms) : new Date(m?.date ?? "");
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

function formatAddress(a: Address): string {
  if (a?.name && a?.email) return `${a.name} <${a.email}>`;
  return a?.email || a?.name || "";
}

function httpsHost(url: string | null | undefined): string | null {
  if (typeof url !== "string") return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname ? u.hostname.replace(/^www\./, "") : null;
  } catch {
    return null;
  }
}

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

const mutedStyle: CSSProperties = { fontSize: 12, color: "#6b6b70", lineHeight: 1.5 };

const pillButton = (primary: boolean): CSSProperties => ({
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  background: primary ? "#111111" : "#ffffff",
  color: primary ? "#ffffff" : "#111111",
  border: primary ? "1px solid #111111" : "1px solid var(--oui-divider, #eaeae7)",
  padding: "6px 12px",
  borderRadius: 9999,
  fontSize: 12.5,
  fontWeight: 600,
  cursor: "pointer",
  textDecoration: "none",
  whiteSpace: "nowrap",
});

function Skeleton() {
  const bar = (width: string, height = 10): CSSProperties => ({
    width,
    height,
    borderRadius: 6,
    background: "rgba(17, 17, 17, 0.07)",
  });
  return (
    <div aria-busy="true" aria-label="Loading email from Gmail" style={{ display: "grid", gap: 10, paddingTop: 4 }}>
      <div style={bar("45%", 12)} />
      <div style={bar("30%")} />
      <div style={{ height: 6 }} />
      <div style={bar("92%")} />
      <div style={bar("86%")} />
      <div style={bar("90%")} />
      <div style={bar("60%")} />
    </div>
  );
}

function MetaBlock({ meta, unsubscribeUrl }: { meta: MetaFields; unsubscribeUrl?: string | null }) {
  const to = (meta.to ?? []).map(formatAddress).filter(Boolean).join(", ");
  const cc = (meta.cc ?? []).map(formatAddress).filter(Boolean).join(", ");
  const when = formatExactTimestamp(meta);
  const unsubHost = httpsHost(unsubscribeUrl);
  return (
    <div style={{ display: "grid", gap: 3, paddingBottom: 12, borderBottom: "1px solid var(--oui-divider, #eaeae7)" }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: 6, minWidth: 0 }}>
        <span style={{ fontSize: 13.5, fontWeight: 650, color: "#111111", overflowWrap: "anywhere" }}>
          {meta.from?.name || meta.from?.email || "Unknown sender"}
        </span>
        {meta.from?.name && meta.from?.email && (
          <span style={{ ...mutedStyle, overflowWrap: "anywhere" }}>{`<${meta.from.email}>`}</span>
        )}
      </div>
      {when && <div style={mutedStyle}>{when}</div>}
      {to && <div style={{ ...mutedStyle, overflowWrap: "anywhere" }}>To: {to}</div>}
      {cc && <div style={{ ...mutedStyle, overflowWrap: "anywhere" }}>Cc: {cc}</div>}
      {unsubscribeUrl && unsubHost && (
        <div style={{ paddingTop: 6 }}>
          <a
            href={unsubscribeUrl}
            target="_blank"
            rel="noopener noreferrer"
            title={unsubscribeUrl}
            style={pillButton(false)}
          >
            Unsubscribe
            <span style={{ color: "#6b6b70", fontWeight: 500, fontSize: 11.5 }}>{unsubHost}</span>
          </a>
        </div>
      )}
    </div>
  );
}

export function GmailEmailDrawer({
  sources,
  index,
  account,
  loadMessage,
  loadThread,
  onClose,
  onNavigate,
  onDraftReply,
  draftNotice,
}: GmailEmailDrawerProps) {
  const count = Array.isArray(sources) ? sources.length : 0;
  const current = index !== null && index >= 0 && index < count ? index : null;
  const source = current !== null ? sources[current] : null;
  const isOpen = source !== null;
  const threadId = source?.threadId ?? "";
  const messageId = source?.messageId ?? "";

  const [attempt, setAttempt] = useState(0);
  const loadKey = isOpen ? `${current}:${messageId}:${threadId}:${attempt}` : "";
  const [state, setState] = useState<{ key: string; view: ViewState }>({
    key: loadKey,
    view: { kind: "loading" },
  });
  // Reset when the opened email changes (derived during render).
  if (state.key !== loadKey) setState({ key: loadKey, view: { kind: "loading" } });

  // Load the message (or, for older turns without a message ID, the thread).
  useEffect(() => {
    if (!loadKey) return;
    const controller = new AbortController();
    let cancelled = false;
    const done = (view: ViewState) => {
      if (!cancelled) setState({ key: loadKey, view });
    };
    if (messageId) {
      void loadMessage(messageId, controller.signal).then((data) =>
        done(data ? { kind: "message", data } : { kind: "error" }),
      );
    } else if (threadId) {
      void loadThread(threadId).then((detail) => {
        if (!detail) return done({ kind: "error" });
        const msgs = Array.isArray(detail.messages) ? detail.messages : [];
        done({ kind: "thread", detail, latest: msgs.length > 0 ? msgs[msgs.length - 1] : null });
      });
    } else {
      done({ kind: "error" });
    }
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [loadKey, messageId, threadId, loadMessage, loadThread]);

  const view = state.key === loadKey ? state.view : ({ kind: "loading" } as const);

  const handleDraftReply = () => {
    if (view.kind === "message") {
      onDraftReply({ messageId: view.data.message.id, threadId: view.data.message.threadId || threadId });
    } else if (view.kind === "thread" && view.latest) {
      onDraftReply({ messageId: view.latest.id, threadId: view.detail.id || threadId });
    }
  };

  if (!source || current === null) return null;

  const meta: MetaFields | null =
    view.kind === "message" ? view.data.message : view.kind === "thread" ? view.latest : null;
  const subject =
    (view.kind === "message" && view.data.message.subject) ||
    (view.kind === "thread" && (view.latest?.subject || view.detail.subject)) ||
    source.subject ||
    "(no subject)";
  const gmailUrl = gmailThreadUrl(threadId);
  const canDraft = view.kind === "message" || (view.kind === "thread" && view.latest !== null);


  return (
    <SourceDrawerShell
      open
      title={subject}
      subtitle={
        <>
          <GmailGlyph />
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {account ? `Gmail · ${account}` : "Gmail"}
          </span>
        </>
      }
      onClose={onClose}
      closeLabel="Close email"
      contentKey={loadKey}
      nav={{
        index: current,
        total: count,
        onPrev: () => onNavigate(current - 1),
        onNext: () => onNavigate(current + 1),
        prevLabel: "Previous email",
        nextLabel: "Next email",
      }}
      headerActions={
        gmailUrl && (
          <a
            href={gmailUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="oui-press"
            style={{ ...pillButton(false), marginLeft: 4, marginRight: 2 }}
          >
            Open in Gmail ↗
          </a>
        )
      }
      footer={
        draftNotice ? (
          <DraftNoticeBar notice={draftNotice} />
        ) : (
          canDraft && (
            <button type="button" onClick={handleDraftReply} className="oui-press" style={pillButton(true)}>
              Draft reply
            </button>
          )
        )
      }
    >
      {view.kind === "loading" && <Skeleton />}

      {view.kind === "error" && (
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <span style={{ fontSize: 13, color: "#b91c1c" }}>Couldn&apos;t load this email from Gmail.</span>
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className="oui-press" style={pillButton(false)}>
            Retry
          </button>
        </div>
      )}

      {meta && (
        <MetaBlock
          meta={meta}
          unsubscribeUrl={view.kind === "message" ? view.data.view.unsubscribeUrl : null}
        />
      )}

      {view.kind === "message" && (
        <GmailEmailView key={loadKey} view={view.data.view} message={view.data.message} />
      )}

      {view.kind === "thread" && view.latest && (
        <div
          style={{
            fontSize: 14,
            lineHeight: 1.6,
            color: "#27272a",
            whiteSpace: "pre-wrap",
            overflowWrap: "anywhere",
            wordBreak: "break-word",
            maxWidth: "68ch",
          }}
        >
          {view.latest.body || "(no text content)"}
        </div>
      )}

      {view.kind === "thread" && !view.latest && <div style={mutedStyle}>This thread has no messages.</div>}
    </SourceDrawerShell>
  );
}

export default GmailEmailDrawer;

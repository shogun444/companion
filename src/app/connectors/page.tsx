"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { ERROR_MESSAGES, type PublicStatus } from "@/lib/gmail/types";

const GMAIL_READ_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";

type ViewState = PublicStatus["state"] | "connecting" | "loading";

const PILL: Record<ViewState, { label: string; bg: string; fg: string; dot: string }> = {
  loading: { label: "Checking…", bg: "#f1f1ef", fg: "#6b6b70", dot: "#b5b5ba" },
  disconnected: { label: "Not connected", bg: "#f1f1ef", fg: "#6b6b70", dot: "#b5b5ba" },
  connecting: { label: "Connecting…", bg: "#eef4ff", fg: "#1d4ed8", dot: "#3b82f6" },
  connected: { label: "Connected", bg: "#e7f7ec", fg: "#137333", dot: "#1e8e3e" },
  expired: { label: "Expired", bg: "#fff4e5", fg: "#b45309", dot: "#f59e0b" },
  error: { label: "Error", bg: "#fdecec", fg: "#b42318", dot: "#d93025" },
};

const cardStyle: CSSProperties = {
  background: "var(--oui-card-bg, #ffffff)",
  borderRadius: 16,
  border: "1px solid var(--oui-divider, #eaeae7)",
  padding: "16px 18px",
  display: "grid",
  gap: 12,
};

const cardTitleStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 600,
  color: "var(--oui-muted, #6b6b70)",
  margin: 0,
};

const rowStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: 12,
  fontSize: 14,
};

const labelStyle: CSSProperties = { color: "var(--oui-muted, #6b6b70)" };
const valueStyle: CSSProperties = {
  color: "var(--oui-text, #111111)",
  fontWeight: 500,
  textAlign: "right",
  overflowWrap: "anywhere",
};

const linkStyle: CSSProperties = {
  color: "var(--oui-text, #111111)",
  fontWeight: 500,
  textDecoration: "none",
};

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

function GmailMark() {
  return (
    <svg width="36" height="36" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#4caf50" d="M45 16.2l-5 2.75-5 4.75V40h7a3 3 0 0 0 3-3V16.2z" />
      <path fill="#1e88e5" d="M3 16.2l3.61 1.71L13 23.7V40H6a3 3 0 0 1-3-3V16.2z" />
      <polygon fill="#e53935" points="35,11.2 24,19.45 13,11.2 12,17 13,23.7 24,31.95 35,23.7 36,17" />
      <path fill="#c62828" d="M3 12.3v3.9l10 7.5V11.2L9.88 8.86A4.03 4.03 0 0 0 3 12.3z" />
      <path fill="#fbc02d" d="M45 12.3v3.9l-10 7.5V11.2l3.12-2.34A4.03 4.03 0 0 1 45 12.3z" />
    </svg>
  );
}

function formatTime(ms: number | undefined): string {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "—";
  return new Date(ms).toLocaleString();
}

function isPublicStatus(value: unknown): value is PublicStatus {
  if (!value || typeof value !== "object") return false;
  const state = (value as { state?: unknown }).state;
  return (
    state === "disconnected" ||
    state === "connected" ||
    state === "expired" ||
    state === "error"
  );
}

/** Returns the server status, or null when the request fails or the body is not a PublicStatus. */
async function fetchStatus(errorParam: string | null): Promise<PublicStatus | null> {
  const query = errorParam ? `?error=${encodeURIComponent(errorParam)}` : "";
  try {
    const res = await fetch(`/api/gmail/status${query}`, { cache: "no-store" });
    const body: unknown = await res.json();
    return isPublicStatus(body) ? body : null;
  } catch {
    return null;
  }
}

function clearQuery() {
  const url = new URL(window.location.href);
  url.searchParams.delete("error");
  url.searchParams.delete("connected");
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
}

export default function ConnectorsPage() {
  const [status, setStatus] = useState<PublicStatus | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showConnected, setShowConnected] = useState(false);

  const applyStatus = useCallback((s: PublicStatus | null) => {
    setStatus(s ?? { state: "disconnected" });
    setLoadFailed(s === null);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const errorParam = params.get("error");
    const justConnected = params.get("connected") === "1";
    let cancelled = false;
    void fetchStatus(errorParam).then((s) => {
      if (cancelled) return;
      applyStatus(s);
      if (justConnected && s?.state === "connected") setShowConnected(true);
    });
    return () => {
      cancelled = true;
    };
  }, [applyStatus]);

  const onConnect = () => {
    setConnecting(true);
    // Full navigation to a route handler (OAuth redirect), not a Next.js page.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/api/gmail/auth/start");
  };

  const onDisconnect = async () => {
    setBusy(true);
    try {
      await fetch("/api/gmail/disconnect", { method: "POST" });
    } catch {
      // Status refetch below shows the real state.
    }
    clearQuery();
    setShowConnected(false);
    applyStatus(await fetchStatus(null));
    setBusy(false);
  };

  const view: ViewState = connecting ? "connecting" : (status?.state ?? "loading");
  const pill = PILL[view];
  const isConnected = view === "connected";
  const scopes = status?.scopes ?? [];
  const readGranted = isConnected && scopes.includes(GMAIL_READ_SCOPE);
  const errorMessage =
    view === "error" && status?.error ? ERROR_MESSAGES[status.error] : null;

  let action: ReactNode = null;
  if (view === "connected") {
    action = (
      <button type="button" style={buttonStyle(false, busy)} disabled={busy} onClick={onDisconnect}>
        {busy ? "Disconnecting…" : "Disconnect"}
      </button>
    );
  } else if (view === "connecting") {
    action = (
      <button type="button" style={buttonStyle(true, true)} disabled>
        Connecting…
      </button>
    );
  } else if (view === "expired" || view === "error") {
    action = (
      <button type="button" style={buttonStyle(true, false)} onClick={onConnect}>
        Reconnect
      </button>
    );
  } else if (view === "disconnected") {
    action = (
      <button type="button" style={buttonStyle(true, false)} onClick={onConnect}>
        Connect
      </button>
    );
  }

  return (
    <main
      style={{
        minHeight: "100vh",
        background: "var(--oui-canvas-bg, #f4f4f3)",
        color: "var(--oui-text, #111111)",
        padding: "32px 20px 64px",
      }}
    >
      <div style={{ maxWidth: 600, margin: "0 auto", display: "grid", gap: 20 }}>
        <div style={{ display: "grid", gap: 6 }}>
          <Link
            href="/"
            style={{ fontSize: 13, color: "var(--oui-muted, #6b6b70)", textDecoration: "none", width: "fit-content" }}
          >
            ← Back
          </Link>
          <h1 style={{ fontSize: 26, fontWeight: 700, margin: 0, letterSpacing: "-0.02em" }}>
            Connectors
          </h1>
        </div>

        <header
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div
              style={{
                width: 52,
                height: 52,
                borderRadius: 14,
                background: "#ffffff",
                border: "1px solid var(--oui-divider, #eaeae7)",
                display: "grid",
                placeItems: "center",
              }}
            >
              <GmailMark />
            </div>
            <div style={{ display: "grid", gap: 4 }}>
              <h2 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>Gmail</h2>
              <span
                role="status"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  width: "fit-content",
                  background: pill.bg,
                  color: pill.fg,
                  fontSize: 12,
                  fontWeight: 600,
                  padding: "3px 10px",
                  borderRadius: 9999,
                }}
              >
                <span style={{ width: 7, height: 7, borderRadius: 9999, background: pill.dot }} />
                {pill.label}
              </span>
            </div>
          </div>
          {action}
        </header>

        {showConnected && isConnected && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              background: "#e7f7ec",
              color: "#137333",
              borderRadius: 12,
              padding: "10px 14px",
              fontSize: 13,
              fontWeight: 500,
            }}
          >
            <span>Gmail connected</span>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => {
                setShowConnected(false);
                clearQuery();
              }}
              style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", fontSize: 16, lineHeight: 1 }}
            >
              ×
            </button>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            style={{ background: "#fdecec", color: "#b42318", borderRadius: 12, padding: "10px 14px", fontSize: 13 }}
          >
            {errorMessage}
          </div>
        )}

        {view === "expired" && (
          <div style={{ background: "#fff4e5", color: "#b45309", borderRadius: 12, padding: "10px 14px", fontSize: 13 }}>
            Google access has expired. Reconnect to keep reading Gmail.
          </div>
        )}

        {loadFailed && (
          <div style={{ fontSize: 13, color: "var(--oui-muted, #6b6b70)" }}>Couldn&apos;t load Gmail status.</div>
        )}

        <section style={cardStyle} aria-labelledby="gmail-account">
          <h3 id="gmail-account" style={cardTitleStyle}>Account</h3>
          <div style={rowStyle}>
            <span style={labelStyle}>Email</span>
            <span style={valueStyle}>{isConnected ? status?.email ?? "—" : "Not connected"}</span>
          </div>
          <div style={rowStyle}>
            <span style={labelStyle}>Connected on</span>
            <span style={valueStyle}>{isConnected ? formatTime(status?.connectedAt) : "—"}</span>
          </div>
        </section>

        <section style={cardStyle} aria-labelledby="gmail-access">
          <h3 id="gmail-access" style={cardTitleStyle}>Access</h3>
          <div style={rowStyle}>
            <span style={labelStyle}>Gmail read</span>
            <span style={{ ...valueStyle, color: readGranted ? "#137333" : "var(--oui-muted, #6b6b70)" }}>
              {readGranted ? "Granted" : "Not granted"}
            </span>
          </div>
          {isConnected && scopes.length > 0 && (
            <div style={{ display: "grid", gap: 4 }}>
              <span style={{ ...labelStyle, fontSize: 13 }}>Granted scopes</span>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: "var(--oui-muted, #6b6b70)", display: "grid", gap: 2 }}>
                {scopes.map((scope) => (
                  <li key={scope} style={{ overflowWrap: "anywhere" }}>{scope}</li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section style={cardStyle} aria-labelledby="gmail-info">
          <h3 id="gmail-info" style={cardTitleStyle}>Information</h3>
          <div style={rowStyle}>
            <span style={labelStyle}>Status</span>
            <span style={valueStyle}>{pill.label}</span>
          </div>
          <div style={rowStyle}>
            <span style={labelStyle}>Account</span>
            <span style={valueStyle}>{isConnected ? status?.email ?? "—" : "—"}</span>
          </div>
          <div style={rowStyle}>
            <span style={labelStyle}>Connected on</span>
            <span style={valueStyle}>{isConnected ? formatTime(status?.connectedAt) : "—"}</span>
          </div>
          <div style={rowStyle}>
            <span style={labelStyle}>Website</span>
            <a href="https://mail.google.com" target="_blank" rel="noopener noreferrer" style={linkStyle}>
              mail.google.com ↗
            </a>
          </div>
          <div style={rowStyle}>
            <span style={labelStyle}>Privacy policy</span>
            <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer" style={linkStyle}>
              policies.google.com/privacy ↗
            </a>
          </div>
        </section>
      </div>
    </main>
  );
}

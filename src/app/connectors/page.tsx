"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { ConnectorStatus, type ConnectorState } from "@/components/kit";
import { ERROR_MESSAGES, isErrorCode, type ErrorCode, type PublicStatus } from "@/lib/gmail/types";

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

type GithubStatus =
  | { configured: false }
  | { configured: true; connected: true; login: string; url: string; expiresAt?: number }
  | { configured: true; connected: false; expired: boolean };

const GITHUB_UNCONFIGURED = "GitHub App credentials aren't configured on this server.";
const GITHUB_NOT_CONNECTED = "Connect your GitHub account to read your contributions and pull requests.";

/** Messages for `?github_error=<code>` from the GitHub callback. */
const GITHUB_ERRORS: Record<string, string> = {
  github_unconfigured: GITHUB_UNCONFIGURED,
  redirect_mismatch: "The GitHub callback URL doesn't match this server's GITHUB_REDIRECT_URI.",
  consent_denied: "GitHub authorization was cancelled.",
  state_mismatch: "The GitHub sign-in expired or came from another browser. Try again.",
  token_exchange_failed: "GitHub didn't issue an access token. Try again.",
  identity_invalid: "Couldn't read your GitHub account. Try again.",
  cookie_too_large: "GitHub returned a token that is too large to store. Try again.",
};

async function fetchGithubStatus(): Promise<GithubStatus | null> {
  try {
    const res = await fetch("/api/github/status", { cache: "no-store" });
    const body = (await res.json()) as Record<string, unknown> | null;
    if (!res.ok || !body || typeof body.configured !== "boolean") return null;
    if (!body.configured) return { configured: false };
    if (body.connected === true && typeof body.login === "string" && typeof body.url === "string") {
      return {
        configured: true,
        connected: true,
        login: body.login,
        url: body.url,
        ...(typeof body.expiresAt === "number" ? { expiresAt: body.expiresAt } : {}),
      };
    }
    return { configured: true, connected: false, expired: body.expired === true };
  } catch {
    return null;
  }
}

function GithubMark() {
  return (
    <svg width="32" height="32" viewBox="0 0 16 16" aria-hidden="true" fill="#111111">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

/** Removes the GitHub callback params (`github`, `github_error`) from the URL. */
function clearGithubQuery() {
  const url = new URL(window.location.href);
  url.searchParams.delete("github");
  url.searchParams.delete("github_error");
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
}

/** Each browser authorizes the GitHub App with its own account; tokens stay in an encrypted server cookie. */
function GithubConnector() {
  const [status, setStatus] = useState<GithubStatus | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const justConnected = params.get("github") === "connected";
    const errorCode = params.get("github_error");
    let cancelled = false;
    void fetchGithubStatus().then((s) => {
      if (cancelled) return;
      setStatus(s);
      if (errorCode) {
        setNotice({ kind: "error", text: GITHUB_ERRORS[errorCode] ?? "GitHub authorization failed. Try again." });
      } else if (justConnected && s?.configured && s.connected) {
        setNotice({ kind: "ok", text: "GitHub connected" });
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const onConnect = () => {
    setRedirecting(true);
    // Full navigation to a route handler (OAuth redirect), not a Next.js page.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/api/github/auth/start");
  };

  const onDisconnect = async () => {
    setBusy(true);
    try {
      await fetch("/api/github/disconnect", { method: "POST" });
    } catch {
      // Status refetch below shows the real state.
    }
    clearGithubQuery();
    setNotice(null);
    setStatus(await fetchGithubStatus());
    setBusy(false);
  };

  const connected = status?.configured === true && status.connected;
  const expired = status?.configured === true && !status.connected && status.expired;
  const state: ConnectorState =
    status === undefined
      ? "disconnected"
      : status === null
        ? "error"
        : !status.configured
          ? "unconfigured"
          : connected
            ? "connected"
            : expired
              ? "expired"
              : "disconnected";
  const detail =
    status === undefined
      ? "Checking…"
      : status === null
        ? "Couldn't load GitHub status."
        : !status.configured
          ? GITHUB_UNCONFIGURED
          : expired
            ? "GitHub authorization expired. Reconnect to keep reading GitHub data."
            : undefined;

  let action: ReactNode = null;
  if (status && status.configured) {
    if (redirecting) {
      action = (
        <button type="button" style={buttonStyle(true, true)} disabled>
          Connecting…
        </button>
      );
    } else if (status.connected) {
      action = (
        <button type="button" style={buttonStyle(false, busy)} disabled={busy} onClick={onDisconnect}>
          {busy ? "Disconnecting…" : "Disconnect"}
        </button>
      );
    } else {
      action = (
        <button type="button" style={buttonStyle(true, false)} onClick={onConnect}>
          {expired || notice?.kind === "error" ? "Reconnect" : "Connect GitHub"}
        </button>
      );
    }
  }

  return (
    <>
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          marginTop: 12,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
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
            <GithubMark />
          </div>
          <ConnectorStatus name="GitHub" state={state} detail={detail} />
        </div>
        {action}
      </header>

      {notice?.kind === "ok" && connected && (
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
          <span>{notice.text}</span>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => {
              setNotice(null);
              clearGithubQuery();
            }}
            style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", fontSize: 16, lineHeight: 1 }}
          >
            ×
          </button>
        </div>
      )}

      {notice?.kind === "error" && (
        <div
          role="alert"
          style={{ background: "#fdecec", color: "#b42318", borderRadius: 12, padding: "10px 14px", fontSize: 13 }}
        >
          {notice.text}
        </div>
      )}

      <section style={cardStyle} aria-labelledby="github-account">
        <h3 id="github-account" style={cardTitleStyle}>Account</h3>
        {status && status.configured && status.connected ? (
          <>
            <div style={rowStyle}>
              <span style={labelStyle}>Login</span>
              <span style={valueStyle}>{status.login}</span>
            </div>
            <div style={rowStyle}>
              <span style={labelStyle}>Profile</span>
              <a href={status.url} target="_blank" rel="noopener noreferrer" style={linkStyle}>
                {status.url.replace(/^https:\/\//, "")} ↗
              </a>
            </div>
            <div style={rowStyle}>
              <span style={labelStyle}>Access</span>
              <span style={valueStyle}>Read-only GitHub App authorization</span>
            </div>
            {status.expiresAt !== undefined && (
              <div style={rowStyle}>
                <span style={labelStyle}>Token renews</span>
                <span style={valueStyle}>{formatTime(status.expiresAt)}</span>
              </div>
            )}
          </>
        ) : (
          <div style={{ fontSize: 13, color: "var(--oui-muted, #6b6b70)", lineHeight: 1.5 }}>
            {status && !status.configured ? GITHUB_UNCONFIGURED : GITHUB_NOT_CONNECTED}
          </div>
        )}
      </section>
    </>
  );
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
  // Errors from a Calendar attempt while Gmail stays connected (status reports "connected").
  const [urlError, setUrlError] = useState<ErrorCode | null>(null);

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
      if (isErrorCode(errorParam)) setUrlError(errorParam);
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

  const onAddCalendar = () => {
    setConnecting(true);
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/api/gmail/auth/start?mode=calendar");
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
    setUrlError(null);
    applyStatus(await fetchStatus(null));
    setBusy(false);
  };

  const onLogout = async () => {
    if (!window.confirm("Log out of all connectors on this browser? Gmail access is revoked and you'll need to connect again.")) {
      return;
    }
    setBusy(true);
    try {
      await fetch("/api/session/logout", { method: "POST" });
    } catch {
      // Status refetch below shows the real state.
    }
    clearQuery();
    setShowConnected(false);
    setUrlError(null);
    applyStatus(await fetchStatus(null));
    setBusy(false);
  };

  const view: ViewState = connecting ? "connecting" : (status?.state ?? "loading");
  const pill = PILL[view];
  const isConnected = view === "connected";
  const scopes = status?.scopes ?? [];
  const readGranted = isConnected && scopes.includes(GMAIL_READ_SCOPE);
  const calendarGranted = isConnected && status?.calendar === true;
  const errorMessage =
    view === "error" && status?.error
      ? ERROR_MESSAGES[status.error]
      : isConnected && urlError
        ? ERROR_MESSAGES[urlError]
        : null;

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
          <div style={rowStyle}>
            <span style={labelStyle}>Google Calendar — Create events</span>
            {calendarGranted ? (
              <span style={{ ...valueStyle, color: "#137333" }}>Granted</span>
            ) : isConnected ? (
              <button type="button" style={buttonStyle(false, false)} onClick={onAddCalendar}>
                Add Calendar access
              </button>
            ) : (
              <span style={{ ...valueStyle, color: "var(--oui-muted, #6b6b70)" }}>Connect Gmail first</span>
            )}
          </div>
          <div style={rowStyle}>
            <span style={labelStyle}>Gmail — Send email</span>
            {isConnected && status?.canSend === true ? (
              <span style={{ ...valueStyle, color: "#137333" }}>Granted</span>
            ) : isConnected ? (
              <button
                type="button"
                style={buttonStyle(false, false)}
                onClick={() => {
                  setConnecting(true);
                  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                  window.location.assign("/api/gmail/auth/start?mode=send");
                }}
              >
                Allow sending
              </button>
            ) : (
              <span style={{ ...valueStyle, color: "var(--oui-muted, #6b6b70)" }}>Connect Gmail first</span>
            )}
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

        <GithubConnector />

        <button
          type="button"
          onClick={onLogout}
          disabled={busy}
          style={{
            justifySelf: "center",
            background: "none",
            border: "none",
            padding: 4,
            fontSize: 13,
            color: "var(--oui-muted, #6b6b70)",
            textDecoration: "underline",
            cursor: busy ? "not-allowed" : "pointer",
          }}
        >
          Log out of all connectors on this browser
        </button>
      </div>
    </main>
  );
}

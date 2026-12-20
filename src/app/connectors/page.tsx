"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  ConfirmActionModal,
  SettingsBadge,
  SettingsCard,
  SettingsExternalLink,
  SettingsKeyValueRow,
  SettingsRow,
  SettingsSection,
  settingsButtonStyle,
  type SettingsBadgeTone,
} from "@/components/kit";
import { SearchWorkspaceModal } from "@/components/search-workspace-modal";
import {
  useSidebarOpen,
  WorkspaceSidebar,
  type SidebarFilter,
} from "@/components/workspace-sidebar";
import { useAssistantName } from "@/hooks/use-assistant-name";
import { ERROR_MESSAGES, isErrorCode, type ErrorCode, type PublicStatus } from "@/lib/gmail/types";
import {
  ASSISTANT_ITEM_ID,
  GUITAR_ITEM_ID,
  loadInboxItems,
  markItemUnarchived,
  saveInboxItems,
  type InboxItem,
} from "@/lib/inbox-store";
import {
  CURATED_SAMPLE_IDS,
  runSidebarCleanupOnce,
  SIDEBAR_CLEANUP_TITLES,
} from "@/lib/sidebar-cleanup";

const GMAIL_READ_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";

type ConnectorId = "gmail" | "github";
type FilterOption = "all" | "connected" | "disconnected";
type GmailPendingAction = "connect" | "send" | "calendar" | "all" | null;
type GmailViewState = PublicStatus["state"] | "connecting" | "loading";
type GithubViewState = "loading" | "connecting" | "unconfigured" | "connected" | "expired" | "disconnected" | "error";

type GithubStatus =
  | { configured: false }
  | { configured: true; connected: true; login: string; url: string; expiresAt?: number }
  | { configured: true; connected: false; expired: boolean };

const GMAIL_BADGE: Record<GmailViewState, { label: string; tone: SettingsBadgeTone }> = {
  loading: { label: "Checking…", tone: "neutral" },
  disconnected: { label: "Not connected", tone: "neutral" },
  connecting: { label: "Connecting…", tone: "info" },
  connected: { label: "Connected", tone: "success" },
  expired: { label: "Expired", tone: "warning" },
  error: { label: "Error", tone: "danger" },
};

const GITHUB_BADGE: Record<GithubViewState, { label: string; tone: SettingsBadgeTone }> = {
  loading: { label: "Checking…", tone: "neutral" },
  disconnected: { label: "Not connected", tone: "neutral" },
  unconfigured: { label: "Not configured", tone: "neutral" },
  connecting: { label: "Connecting…", tone: "info" },
  connected: { label: "Connected", tone: "success" },
  expired: { label: "Expired", tone: "warning" },
  error: { label: "Error", tone: "danger" },
};

const GITHUB_UNCONFIGURED = "GitHub App credentials aren't configured on this server.";
const GITHUB_NOT_CONNECTED = "Connect your GitHub account to access your repositories and pull requests.";

const GITHUB_ERRORS: Record<string, string> = {
  github_unconfigured: GITHUB_UNCONFIGURED,
  redirect_mismatch: "The GitHub callback URL doesn't match this server's GITHUB_REDIRECT_URI.",
  consent_denied: "GitHub authorization was cancelled.",
  state_mismatch: "The GitHub sign-in expired or came from another browser. Try again.",
  token_exchange_failed: "GitHub didn't issue an access token. Try again.",
  identity_invalid: "Couldn't read your GitHub account. Try again.",
  cookie_too_large: "GitHub returned a token that is too large to store. Try again.",
};

const softSurfaceControlStyle: CSSProperties = {
  background: "#ffffff",
  border: "none",
  borderRadius: 12,
  boxShadow: "0 1px 2px rgba(15, 23, 42, 0.03), 0 4px 14px rgba(15, 23, 42, 0.035)",
};

function GmailMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path fill="#4caf50" d="M45 16.2l-5 2.75-5 4.75V40h7a3 3 0 0 0 3-3V16.2z" />
      <path fill="#1e88e5" d="M3 16.2l3.61 1.71L13 23.7V40H6a3 3 0 0 1-3-3V16.2z" />
      <polygon fill="#e53935" points="35,11.2 24,19.45 13,11.2 12,17 13,23.7 24,31.95 35,23.7 36,17" />
      <path fill="#c62828" d="M3 12.3v3.9l10 7.5V11.2L9.88 8.86A4.03 4.03 0 0 0 3 12.3z" />
      <path fill="#fbc02d" d="M45 12.3v3.9l-10 7.5V11.2l3.12-2.34A4.03 4.03 0 0 1 45 12.3z" />
    </svg>
  );
}

function GithubMark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" fill="#18181b" style={{ flexShrink: 0 }}>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

function BackArrowIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M19 12H5" />
      <path d="m12 19-7-7 7-7" />
    </svg>
  );
}

const backButtonStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  width: "fit-content",
  minHeight: 36,
  padding: "8px 12px",
  marginLeft: -12,
  borderRadius: 10,
  border: "none",
  background: "transparent",
  fontSize: 13.5,
  fontWeight: 500,
  lineHeight: 1.2,
  color: "#6b7280",
  textDecoration: "none",
  cursor: "pointer",
};

function ConnectorsBackButton({
  label,
  href,
  onClick,
}: {
  label: string;
  href?: string;
  onClick?: () => void;
}) {
  if (href) {
    return (
      <Link href={href} className="oui-ghost-btn" style={backButtonStyle}>
        <BackArrowIcon />
        <span>{label}</span>
      </Link>
    );
  }
  return (
    <button type="button" className="oui-ghost-btn" onClick={onClick} style={backButtonStyle}>
      <BackArrowIcon />
      <span>{label}</span>
    </button>
  );
}

function ChevronRightIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#9ca3af" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 6h18" />
      <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
    </svg>
  );
}

function formatTime(ms: number | undefined): string {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "—";
  return new Date(ms).toLocaleString(undefined, {
    month: "numeric",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function accountDisplayName(email?: string): string {
  if (!email) return "Google Account";
  const local = email.split("@")[0] ?? "";
  if (!local) return email;
  return local.charAt(0).toUpperCase() + local.slice(1);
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

async function fetchGmailStatus(errorParam: string | null): Promise<PublicStatus | null> {
  const query = errorParam ? `?error=${encodeURIComponent(errorParam)}` : "";
  try {
    const res = await fetch(`/api/gmail/status${query}`, { cache: "no-store" });
    const body: unknown = await res.json();
    return isPublicStatus(body) ? body : null;
  } catch {
    return null;
  }
}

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

function updateQueryApp(nextApp: ConnectorId | null, clearParams: string[] = []) {
  const url = new URL(window.location.href);
  for (const key of clearParams) url.searchParams.delete(key);
  if (nextApp) url.searchParams.set("app", nextApp);
  else url.searchParams.delete("app");
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
}

export default function ConnectorsPage() {
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useSidebarOpen();
  const assistant = useAssistantName();
  const assistantLabel = assistant.name ?? "My Assistant";

  const [inboxItems, setInboxItems] = useState<InboxItem[]>([]);
  const [sidebarFilter, setSidebarFilter] = useState<SidebarFilter>("all");
  const [showArchived, setShowArchived] = useState(false);
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const mainScrollRef = useRef<HTMLDivElement>(null);

  const [activeApp, setActiveApp] = useState<ConnectorId | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterOption>("all");
  const [filterOpen, setFilterOpen] = useState(false);
  const filterMenuRef = useRef<HTMLDivElement>(null);

  // Gmail & Calendar state
  const [gmailStatus, setGmailStatus] = useState<PublicStatus | null>(null);
  const [gmailLoadFailed, setGmailLoadFailed] = useState(false);
  const [gmailPendingAction, setGmailPendingAction] = useState<GmailPendingAction>(null);
  const [gmailBusy, setGmailBusy] = useState(false);
  const [gmailConnectedBanner, setGmailConnectedBanner] = useState(false);
  const [gmailUrlError, setGmailUrlError] = useState<ErrorCode | null>(null);

  // GitHub state
  const [githubStatus, setGithubStatus] = useState<GithubStatus | null | undefined>(undefined);
  const [githubRedirecting, setGithubRedirecting] = useState(false);
  const [githubBusy, setGithubBusy] = useState(false);
  const [githubNotice, setGithubNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const [logoutBusy, setLogoutBusy] = useState(false);
  const [disconnectModal, setDisconnectModal] = useState<"gmail" | "github" | "all" | null>(null);

  const applyGmailStatus = useCallback((s: PublicStatus | null) => {
    setGmailStatus(s ?? { state: "disconnected" });
    setGmailLoadFailed(s === null);
  }, []);

  useEffect(() => {
    const loaded = loadInboxItems();
    try {
      const result = runSidebarCleanupOnce(loaded, window.localStorage, {
        titles: SIDEBAR_CLEANUP_TITLES,
        curatedIds: CURATED_SAMPLE_IDS,
      });
      setInboxItems(result.changed ? saveInboxItems(result.items) : result.items);
    } catch {
      setInboxItems(loaded);
    }

    const params = new URLSearchParams(window.location.search);
    const appParam = params.get("app");
    const gmailErr = params.get("error");
    const gmailJustConnected = params.get("connected") === "1";
    const ghErr = params.get("github_error");
    const ghJustConnected = params.get("github") === "connected";

    if (appParam === "gmail" || gmailJustConnected || gmailErr) {
      setActiveApp("gmail");
    } else if (appParam === "github" || ghJustConnected || ghErr) {
      setActiveApp("github");
    }

    let cancelled = false;
    void fetchGmailStatus(gmailErr).then((s) => {
      if (cancelled) return;
      applyGmailStatus(s);
      if (isErrorCode(gmailErr)) setGmailUrlError(gmailErr);
      if (gmailJustConnected && s?.state === "connected") setGmailConnectedBanner(true);
    });

    void fetchGithubStatus().then((s) => {
      if (cancelled) return;
      setGithubStatus(s);
      if (ghErr) {
        setGithubNotice({ kind: "error", text: GITHUB_ERRORS[ghErr] ?? "GitHub authorization failed. Try again." });
      } else if (ghJustConnected && s?.configured && s.connected) {
        setGithubNotice({ kind: "ok", text: "GitHub connected" });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [applyGmailStatus]);

  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setGmailPendingAction(null);
        setGithubRedirecting(false);
      }
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && filterOpen) {
        e.preventDefault();
        setFilterOpen(false);
        return;
      }
      if (e.key === "Escape" && chatSearchOpen) {
        e.preventDefault();
        setChatSearchOpen(false);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setChatSearchOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [chatSearchOpen, filterOpen]);

  useEffect(() => {
    if (!filterOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (filterMenuRef.current && !filterMenuRef.current.contains(e.target as Node)) {
        setFilterOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [filterOpen]);

  const navigateApp = (next: ConnectorId | null) => {
    setActiveApp(next);
    updateQueryApp(next);
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
  };

  // Single-click all Google capabilities (Gmail read + send + Calendar) in one verification
  const startGoogleOAuth = useCallback(
    (mode: "all" | "send" | "calendar", trigger: GmailPendingAction) => {
      setGmailPendingAction(trigger);
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`/api/gmail/auth/start?mode=${mode}`);
    },
    [],
  );

  const confirmDisconnectGmail = async () => {
    setGmailBusy(true);
    try {
      await fetch("/api/gmail/disconnect", { method: "POST" });
    } catch {
      // Status refetch below shows the real state.
    }
    updateQueryApp(activeApp, ["error", "connected"]);
    setGmailConnectedBanner(false);
    setGmailUrlError(null);
    applyGmailStatus(await fetchGmailStatus(null));
    setGmailBusy(false);
    setDisconnectModal(null);
  };

  const startGithubConnect = useCallback(() => {
    setGithubRedirecting(true);
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/api/github/auth/start");
  }, []);

  const confirmDisconnectGithub = async () => {
    setGithubBusy(true);
    try {
      await fetch("/api/github/disconnect", { method: "POST" });
    } catch {
      // Status refetch below shows the real state.
    }
    updateQueryApp(activeApp, ["github", "github_error"]);
    setGithubNotice(null);
    setGithubStatus(await fetchGithubStatus());
    setGithubBusy(false);
    setDisconnectModal(null);
  };

  const refreshGithub = async () => {
    setGithubStatus(await fetchGithubStatus());
  };

  const confirmLogoutAll = async () => {
    setLogoutBusy(true);
    try {
      await fetch("/api/session/logout", { method: "POST" });
    } catch {
      // Status refetch below shows the real state.
    }
    updateQueryApp(activeApp, ["error", "connected", "github", "github_error"]);
    setGmailConnectedBanner(false);
    setGmailUrlError(null);
    setGithubNotice(null);
    applyGmailStatus(await fetchGmailStatus(null));
    setGithubStatus(await fetchGithubStatus());
    setLogoutBusy(false);
    setDisconnectModal(null);
  };

  // Derived Gmail state — keep existing connection UI stable while redirecting for extra access
  const rawGmailState = gmailStatus?.state ?? "loading";
  const gmailConnected = rawGmailState === "connected";
  const gmailView: GmailViewState =
    gmailPendingAction !== null && !gmailConnected ? "connecting" : rawGmailState;
  const gmailBadge = GMAIL_BADGE[gmailView];
  const gmailRedirecting = gmailPendingAction !== null;
  const gmailScopes = gmailStatus?.scopes ?? [];
  const gmailReadGranted = gmailConnected && gmailScopes.includes(GMAIL_READ_SCOPE);
  const gmailSendGranted = gmailConnected && gmailStatus?.canSend === true;
  const calendarGranted = gmailConnected && gmailStatus?.calendar === true;
  const allGoogleGranted = gmailReadGranted && gmailSendGranted && calendarGranted;
  const gmailErrorMsg =
    rawGmailState === "error" && gmailStatus?.error
      ? ERROR_MESSAGES[gmailStatus.error]
      : gmailConnected && gmailUrlError
        ? ERROR_MESSAGES[gmailUrlError]
        : null;

  // Derived GitHub state — keep existing connection state intact when redirecting
  const ghConnected = githubStatus?.configured === true && githubStatus.connected;
  const ghExpired = githubStatus?.configured === true && !githubStatus.connected && githubStatus.expired;
  const ghView: GithubViewState =
    githubRedirecting && !ghConnected
      ? "connecting"
      : githubStatus === undefined
        ? "loading"
        : githubStatus === null
          ? "error"
          : !githubStatus.configured
            ? "unconfigured"
            : ghConnected
              ? "connected"
              : ghExpired
                ? "expired"
                : "disconnected";
  const ghBadge = GITHUB_BADGE[ghView];

  const connectorsList = useMemo(() => {
    const items: {
      id: ConnectorId;
      name: string;
      description: string;
      connected: boolean;
      canConnect: boolean;
      badge: { label: string; tone: SettingsBadgeTone };
      actionLabel: string;
      busy: boolean;
      onQuickConnect: () => void;
      icon: ReactNode;
    }[] = [
      {
        id: "gmail",
        name: "Gmail & Calendar",
        description: "Read emails, send approved drafts, and plan calendar events in one click.",
        connected: gmailConnected,
        canConnect: gmailView !== "loading" && !gmailRedirecting,
        badge: gmailBadge,
        actionLabel: gmailRedirecting
          ? "Connecting…"
          : rawGmailState === "expired" || rawGmailState === "error"
            ? "Reconnect"
            : "Connect",
        busy: gmailRedirecting,
        onQuickConnect: () => startGoogleOAuth("all", "connect"),
        icon: <GmailMark size={27} />,
      },
      {
        id: "github",
        name: "GitHub",
        description: "Access your repositories, pull requests, and reviews.",
        connected: ghConnected,
        canConnect: Boolean(githubStatus?.configured) && !githubRedirecting,
        badge: ghBadge,
        actionLabel: githubRedirecting
          ? "Connecting…"
          : ghExpired || githubNotice?.kind === "error"
            ? "Reconnect"
            : "Connect",
        busy: githubRedirecting,
        onQuickConnect: startGithubConnect,
        icon: <GithubMark size={26} />,
      },
    ];

    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === "connected" && !item.connected) return false;
      if (filter === "disconnected" && item.connected) return false;
      if (q && !`${item.name} ${item.description}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [
    filter,
    ghBadge,
    ghConnected,
    ghExpired,
    githubNotice?.kind,
    githubRedirecting,
    githubStatus?.configured,
    gmailBadge,
    gmailConnected,
    gmailRedirecting,
    gmailView,
    rawGmailState,
    search,
    startGithubConnect,
    startGoogleOAuth,
  ]);

  const filterOptions: { id: FilterOption; label: string; count: number; icon: ReactNode }[] = [
    {
      id: "all",
      label: "All",
      count: 2,
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <line x1="8" y1="6" x2="21" y2="6" />
          <line x1="8" y1="12" x2="21" y2="12" />
          <line x1="8" y1="18" x2="21" y2="18" />
          <circle cx="4" cy="6" r="1" fill="currentColor" stroke="none" />
          <circle cx="4" cy="12" r="1" fill="currentColor" stroke="none" />
          <circle cx="4" cy="18" r="1" fill="currentColor" stroke="none" />
        </svg>
      ),
    },
    {
      id: "connected",
      label: "Connected",
      count: (gmailConnected ? 1 : 0) + (ghConnected ? 1 : 0),
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="m8.5 12.2 2.4 2.4 4.8-4.9" />
        </svg>
      ),
    },
    {
      id: "disconnected",
      label: "Not connected",
      count: (gmailConnected ? 0 : 1) + (ghConnected ? 0 : 1),
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 2v5" />
          <path d="M15 2v5" />
          <path d="M6 7h12v4a6 6 0 0 1-12 0V7z" />
          <path d="M12 17v5" />
        </svg>
      ),
    },
  ];
  const activeFilterOption = filterOptions.find((opt) => opt.id === filter) ?? filterOptions[0];

  const capabilitySummary = useMemo(() => {
    const parts: string[] = [];
    if (gmailReadGranted || gmailSendGranted) parts.push("Gmail");
    if (calendarGranted) parts.push("Calendar");
    return parts.join(" · ") || "Google Workspace";
  }, [calendarGranted, gmailReadGranted, gmailSendGranted]);

  const activeModalConfig =
    disconnectModal === "gmail"
      ? {
          title: "Disconnect Gmail & Calendar?",
          description:
            "Disconnects your Google account and revokes Gmail and Calendar access in this browser. Reconnecting may be required to restore full access.",
          confirmLabel: gmailBusy ? "Disconnecting…" : "Disconnect",
          busy: gmailBusy,
          onConfirm: () => void confirmDisconnectGmail(),
        }
      : disconnectModal === "github"
        ? {
            title: "Disconnect GitHub?",
            description:
              "Disconnects your GitHub account and revokes its access in this browser. Reconnecting does not automatically restore organization installations.",
            confirmLabel: githubBusy ? "Disconnecting…" : "Disconnect",
            busy: githubBusy,
            onConfirm: () => void confirmDisconnectGithub(),
          }
        : disconnectModal === "all"
          ? {
              title: "Log out of all connectors?",
              description:
                "Revokes both Google and GitHub authorizations on this browser. You can reconnect either account anytime.",
              confirmLabel: logoutBusy ? "Logging out…" : "Log out",
              busy: logoutBusy,
              onConfirm: () => void confirmLogoutAll(),
            }
          : null;

  const sidebarAccount = useMemo(() => {
    const email = gmailConnected ? gmailStatus?.email : undefined;
    const login = ghConnected && githubStatus?.configured && githubStatus.connected ? githubStatus.login : undefined;
    return {
      name: email ? email.split("@")[0] : login,
      picture: gmailConnected ? gmailStatus?.picture : undefined,
      email,
      connected: gmailConnected || ghConnected,
    };
  }, [ghConnected, githubStatus, gmailConnected, gmailStatus?.email, gmailStatus?.picture]);

  return (
    <div className="oui-app-shell">
      <WorkspaceSidebar
        sidebarOpen={sidebarOpen}
        onSetSidebarOpen={setSidebarOpen}
        activeRoute="connectors"
        items={inboxItems}
        selectedId={null}
        searchOpen={chatSearchOpen}
        sidebarFilter={sidebarFilter}
        onSidebarFilterChange={setSidebarFilter}
        showArchived={showArchived}
        onToggleShowArchived={() => setShowArchived((v) => !v)}
        assistantLabel={assistantLabel}
        account={sidebarAccount}
        onLogout={() => setDisconnectModal("all")}
        onSelectHome={() => router.push("/")}
        onOpenSearch={() => setChatSearchOpen(true)}
        onSelectThreadsNav={() => {
          if (!sidebarOpen) {
            setSidebarOpen(true);
            return;
          }
          const first = inboxItems.find(
            (item) => item.id !== ASSISTANT_ITEM_ID && item.id !== GUITAR_ITEM_ID && item.status !== "archived",
          );
          if (first) router.push(`/?chat=${encodeURIComponent(first.id)}`);
        }}
        onSelectGuitar={() => router.push("/?chat=" + GUITAR_ITEM_ID)}
        onSelectAssistant={() => router.push(`/?chat=${encodeURIComponent(ASSISTANT_ITEM_ID)}`)}
        onSelectThread={(id) => router.push(`/?chat=${encodeURIComponent(id)}`)}
        onUnarchive={(item) => setInboxItems((prev) => markItemUnarchived(prev, item.id))}
      />

      <main
        className="oui-app-main"
        style={{
          background: "#fafafc",
          color: "#111827",
        }}
      >
        {/* Matching OpenUI Top Bar (pinned identically to Home / My Assistant / threads) */}
        <div
          style={{
            height: 46,
            flexShrink: 0,
            padding: "0 20px",
            display: "flex",
            alignItems: "center",
            background: "transparent",
          }}
        >
          <span className="oui-workspace-header-label">OpenUI</span>
        </div>

        <div ref={mainScrollRef} style={{ flex: 1, minHeight: 0, overflowY: "auto", scrollbarGutter: "stable" }}>
        {/* Hardcoded Fixed Top Header (identical position on index & detail) */}
        <header
          style={{
            position: "sticky",
            top: 0,
            zIndex: 12,
            background: "rgba(250, 250, 252, 0.92)",
            backdropFilter: "blur(12px)",
            WebkitBackdropFilter: "blur(12px)",
            padding: "24px 24px 16px",
          }}
        >
          <div style={{ width: "100%", maxWidth: 680, margin: "0 auto", display: "grid", gap: 10 }}>
            <h1
              style={{
                margin: 0,
                fontSize: 25,
                fontWeight: 500,
                letterSpacing: "-0.025em",
                lineHeight: 1.2,
                color: "#111827",
              }}
            >
              Connectors
            </h1>

            {activeApp === null ? (
              <ConnectorsBackButton label="Back" href="/" />
            ) : (
              <ConnectorsBackButton label="Back" onClick={() => navigateApp(null)} />
            )}
          </div>
        </header>

        {/* Centered Main Column */}
        <div
          style={{
            width: "100%",
            maxWidth: 680,
            margin: "0 auto",
            padding: "8px 24px 80px",
            display: "grid",
            gap: 24,
          }}
        >
          {activeApp === null ? (
            <>
              <p style={{ margin: "-4px 0 0", fontSize: 14, color: "#6b7280", lineHeight: 1.45 }}>
                Connect your accounts to unlock more capabilities.
              </p>

              {/* Search + Filter Bar (Borderless elevated surfaces) */}
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <div
                  className="oui-field-surface"
                  style={{
                    ...softSurfaceControlStyle,
                    flex: "1 1 260px",
                    height: 44,
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "0 15px",
                  }}
                >
                  <svg
                    width="15.5"
                    height="15.5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#9ca3af"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    style={{ flexShrink: 0 }}
                  >
                    <circle cx="11" cy="11" r="7.5" />
                    <path d="m20.5 20.5-3.8-3.8" />
                  </svg>
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search connectors"
                    aria-label="Search connectors"
                    style={{
                      flex: 1,
                      minWidth: 0,
                      border: "none",
                      outline: "none",
                      background: "transparent",
                      fontSize: 14,
                      color: "#111827",
                    }}
                  />
                </div>

                <div ref={filterMenuRef} style={{ position: "relative", minWidth: 164 }}>
                  <button
                    type="button"
                    aria-label="Filter connectors"
                    aria-haspopup="listbox"
                    aria-expanded={filterOpen}
                    onClick={() => setFilterOpen((v) => !v)}
                    className="oui-press"
                    style={{
                      ...softSurfaceControlStyle,
                      width: "100%",
                      height: 44,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      padding: "0 14px",
                      fontSize: 14,
                      fontWeight: 500,
                      color: "#111827",
                      cursor: "pointer",
                    }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}>
                      <span>{activeFilterOption.label}</span>
                      <span style={{ color: "#6b7280", fontWeight: 450 }}>({activeFilterOption.count})</span>
                    </span>
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="#6b7280"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                      style={{
                        flexShrink: 0,
                        transform: filterOpen ? "rotate(180deg)" : "rotate(0deg)",
                        transition: "transform 160ms ease",
                      }}
                    >
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>

                  {filterOpen && (
                    <div
                      role="listbox"
                      aria-label="Connector status filter"
                      className="oui-fade-in"
                      style={{
                        position: "absolute",
                        top: "calc(100% + 8px)",
                        right: 0,
                        minWidth: 224,
                        background: "#ffffff",
                        borderRadius: 16,
                        padding: 6,
                        boxShadow:
                          "0 12px 32px rgba(15, 23, 42, 0.1), 0 2px 6px rgba(15, 23, 42, 0.04)",
                        zIndex: 40,
                        display: "grid",
                        gap: 2,
                      }}
                    >
                      {filterOptions.map((opt) => {
                        const selected = opt.id === filter;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            role="option"
                            aria-selected={selected}
                            className="oui-menu-item"
                            onClick={() => {
                              setFilter(opt.id);
                              setFilterOpen(false);
                            }}
                            style={{
                              width: "100%",
                              border: "none",
                              background: "transparent",
                              borderRadius: 10,
                              padding: "10px 12px",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 14,
                              cursor: "pointer",
                              color: "#18181b",
                              fontSize: 14,
                              fontWeight: selected ? 500 : 450,
                              textAlign: "left",
                            }}
                          >
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                              <span style={{ color: "#3f3f46", display: "inline-flex", alignItems: "center" }}>
                                {opt.icon}
                              </span>
                              <span>
                                {opt.label}{" "}
                                <span style={{ color: "#71717a", fontWeight: 450 }}>({opt.count})</span>
                              </span>
                            </span>
                            {selected && (
                              <svg
                                width="15"
                                height="15"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="#27272a"
                                strokeWidth="2.1"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                                style={{ flexShrink: 0 }}
                              >
                                <path d="m5 12.5 4.5 4.5L19 7.5" />
                              </svg>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Single Grouped Borderless Connectors Card */}
              <SettingsCard ariaLabel="Available connectors">
                {connectorsList.length === 0 ? (
                  <div
                    style={{
                      padding: "32px 20px",
                      textAlign: "center",
                      fontSize: 14,
                      color: "#6b7280",
                      display: "grid",
                      gap: 12,
                      justifyItems: "center",
                    }}
                  >
                    <span>No connectors match your filter.</span>
                    <button
                      type="button"
                      className="oui-press"
                      onClick={() => {
                        setSearch("");
                        setFilter("all");
                      }}
                      style={settingsButtonStyle("secondary")}
                    >
                      Reset filter
                    </button>
                  </div>
                ) : (
                  connectorsList.map((item, idx) => (
                    <SettingsRow
                      key={item.id}
                      divider={idx > 0}
                      onClick={() => { if (item.id !== "github" || item.connected) navigateApp(item.id); }}
                      style={{ padding: "18px 20px" }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 15, minWidth: 0 }}>
                        <div
                          style={{
                            width: 36,
                            height: 36,
                            display: "grid",
                            placeItems: "center",
                            flexShrink: 0,
                          }}
                        >
                          {item.icon}
                        </div>
                        <div style={{ display: "grid", gap: 3, minWidth: 0 }}>
                          <span
                            style={{
                              fontSize: 15.5,
                              fontWeight: 600,
                              color: "#111827",
                              letterSpacing: "-0.016em",
                            }}
                          >
                            {item.name}
                          </span>
                          <span style={{ fontSize: 13.5, color: "#6b7280", lineHeight: 1.4 }}>
                            {item.description}
                          </span>
                        </div>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
                        {item.id === "github" && !item.connected ? (
                          <span style={{ fontSize: 12, color: "#71717a", fontWeight: 600 }}>Coming soon</span>
                        ) : item.connected ? (
                          <SettingsBadge tone={item.badge.tone} label={item.badge.label} dot role="status" />
                        ) : item.canConnect ? (
                          <button
                            type="button"
                            className="oui-press"
                            disabled={item.busy}
                            onClick={(e) => {
                              e.stopPropagation();
                              item.onQuickConnect();
                            }}
                            style={settingsButtonStyle("secondary", item.busy)}
                          >
                            {item.actionLabel}
                          </button>
                        ) : (
                          <SettingsBadge tone={item.badge.tone} label={item.badge.label} dot role="status" />
                        )}
                        <ChevronRightIcon />
                      </div>
                    </SettingsRow>
                  ))
                )}
              </SettingsCard>

              <button
                type="button"
                onClick={() => setDisconnectModal("all")}
                disabled={logoutBusy}
                style={{
                  justifySelf: "center",
                  background: "none",
                  border: "none",
                  padding: "6px 12px",
                  fontSize: 13,
                  color: "#6b7280",
                  textDecoration: "underline",
                  textUnderlineOffset: 3,
                  cursor: logoutBusy ? "not-allowed" : "pointer",
                }}
              >
                {logoutBusy ? "Logging out…" : "Log out of all connectors on this browser"}
              </button>
            </>
          ) : activeApp === "gmail" ? (
            <>
              {/* App Header */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 14,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <GmailMark size={30} />
                  <h2
                    style={{
                      margin: 0,
                      fontSize: 21,
                      fontWeight: 500,
                      letterSpacing: "-0.02em",
                      color: "#111827",
                    }}
                  >
                    Gmail &amp; Calendar
                  </h2>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  {gmailConnected ? (
                    <>
                      {(!allGoogleGranted || !gmailStatus?.picture) && (
                        <button
                          type="button"
                          className="oui-press"
                          disabled={gmailRedirecting}
                          onClick={() => startGoogleOAuth("all", "all")}
                          style={settingsButtonStyle("primary", gmailRedirecting)}
                        >
                          {gmailPendingAction === "all" ? "Connecting…" : !allGoogleGranted ? "Enable all access" : "Refresh profile photo"}
                        </button>
                      )}
                      <button
                        type="button"
                        className="oui-press"
                        disabled={gmailBusy}
                        onClick={() => setDisconnectModal("gmail")}
                        style={settingsButtonStyle("secondary", gmailBusy)}
                      >
                        {gmailBusy ? "Disconnecting…" : "Disconnect"}
                      </button>
                    </>
                  ) : gmailView === "connecting" ? (
                    <button type="button" disabled style={settingsButtonStyle("primary", true)}>
                      Connecting…
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="oui-press"
                      onClick={() => startGoogleOAuth("all", "connect")}
                      style={settingsButtonStyle("primary", false)}
                    >
                      {rawGmailState === "expired" || rawGmailState === "error" ? "Reconnect" : "Connect"}
                    </button>
                  )}
                </div>
              </div>

              {gmailConnectedBanner && gmailConnected && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    background: "#e8f8ed",
                    color: "#15803d",
                    borderRadius: 14,
                    padding: "12px 16px",
                    fontSize: 13.5,
                    fontWeight: 550,
                  }}
                >
                  <span>Gmail &amp; Calendar connected</span>
                  <button
                    type="button"
                    aria-label="Dismiss"
                    onClick={() => {
                      setGmailConnectedBanner(false);
                      updateQueryApp("gmail", ["connected"]);
                    }}
                    style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", fontSize: 18, lineHeight: 1 }}
                  >
                    ×
                  </button>
                </div>
              )}

              {gmailErrorMsg && (
                <div role="alert" style={{ background: "#fee2e2", color: "#b91c1c", borderRadius: 14, padding: "12px 16px", fontSize: 13.5 }}>
                  {gmailErrorMsg}
                </div>
              )}

              {rawGmailState === "expired" && (
                <div style={{ background: "#fef3c7", color: "#b45309", borderRadius: 14, padding: "12px 16px", fontSize: 13.5 }}>
                  Google access has expired. Reconnect to keep using Gmail and Calendar.
                </div>
              )}

              {gmailLoadFailed && (
                <div style={{ fontSize: 13.5, color: "#6b7280" }}>Couldn&apos;t load Gmail status.</div>
              )}

              {/* Account Section */}
              <SettingsSection id="gmail-accounts-heading" title="Account">
                <SettingsCard>
                  {gmailConnected ? (
                    <SettingsRow style={{ padding: "16px 20px", flexWrap: "wrap" }}>
                      <div style={{ display: "grid", gap: 4, minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <span style={{ fontSize: 14.5, fontWeight: 600, color: "#111827" }}>
                            {accountDisplayName(gmailStatus?.email)}
                          </span>
                          <SettingsBadge tone="success" label="Connected" square />
                        </div>
                        <div style={{ fontSize: 13, color: "#6b7280", overflowWrap: "anywhere" }}>
                          {gmailStatus?.email ?? "—"} · {capabilitySummary}
                        </div>
                      </div>

                      <button
                        type="button"
                        className="oui-press"
                        disabled={gmailBusy}
                        onClick={() => setDisconnectModal("gmail")}
                        style={settingsButtonStyle("secondary", gmailBusy)}
                      >
                        <TrashIcon />
                        <span>{gmailBusy ? "Disconnecting…" : "Disconnect"}</span>
                      </button>
                    </SettingsRow>
                  ) : (
                    <SettingsRow style={{ padding: "16px 20px" }}>
                      <span style={{ fontSize: 13.5, color: "#6b7280" }}>
                        {gmailView === "loading"
                          ? "Checking Google connection…"
                          : gmailView === "connecting"
                            ? "Redirecting to Google…"
                            : "No Google account connected yet."}
                      </span>
                      {gmailView !== "loading" && (
                        <button
                          type="button"
                          className="oui-press"
                          disabled={gmailRedirecting}
                          onClick={() => startGoogleOAuth("all", "connect")}
                          style={settingsButtonStyle("primary", gmailRedirecting)}
                        >
                          {gmailRedirecting
                            ? "Connecting…"
                            : rawGmailState === "expired" || rawGmailState === "error"
                              ? "Reconnect"
                              : "Connect"}
                        </button>
                      )}
                    </SettingsRow>
                  )}
                </SettingsCard>
              </SettingsSection>

              {/* Access Section */}
              <SettingsSection
                id="gmail-access-heading"
                title="Access"
                hint={!allGoogleGranted ? "One-click grants Gmail + Calendar together" : undefined}
              >
                <SettingsCard>
                  <SettingsRow>
                    <div style={{ display: "grid", gap: 3 }}>
                      <span style={{ fontSize: 14, fontWeight: 560, color: "#111827" }}>Gmail</span>
                      <span style={{ fontSize: 12.5, color: "#6b7280" }}>
                        {gmailReadGranted ? "Read access granted" : "Read emails and digest summaries"}
                      </span>
                    </div>
                    {gmailReadGranted ? (
                      <SettingsBadge tone="success" label="Granted" square />
                    ) : (
                      <button
                        type="button"
                        className="oui-press"
                        disabled={gmailRedirecting}
                        onClick={() => startGoogleOAuth("all", "connect")}
                        style={settingsButtonStyle("secondary", gmailRedirecting)}
                      >
                        {gmailPendingAction === "connect"
                          ? "Connecting…"
                          : rawGmailState === "expired" || rawGmailState === "error"
                            ? "Reconnect"
                            : "Connect"}
                      </button>
                    )}
                  </SettingsRow>

                  <SettingsRow divider>
                    <div style={{ display: "grid", gap: 3 }}>
                      <span style={{ fontSize: 14, fontWeight: 560, color: "#111827" }}>
                        Gmail — Send email
                      </span>
                      <span style={{ fontSize: 12.5, color: "#6b7280" }}>
                        {gmailSendGranted ? "Granted for confirmed sends" : "Send approved drafts and exports"}
                      </span>
                    </div>
                    {gmailSendGranted ? (
                      <SettingsBadge tone="success" label="Granted" square />
                    ) : gmailConnected ? (
                      <button
                        type="button"
                        className="oui-press"
                        disabled={gmailRedirecting}
                        onClick={() =>
                          startGoogleOAuth(!calendarGranted ? "all" : "send", "send")
                        }
                        style={settingsButtonStyle("secondary", gmailRedirecting)}
                      >
                        {gmailPendingAction === "send"
                          ? "Connecting…"
                          : !calendarGranted
                            ? "Allow all access"
                            : "Allow sending"}
                      </button>
                    ) : (
                      <span style={{ fontSize: 13, color: "#9ca3af" }}>Included on Connect</span>
                    )}
                  </SettingsRow>

                  <SettingsRow divider>
                    <div style={{ display: "grid", gap: 3 }}>
                      <span style={{ fontSize: 14, fontWeight: 560, color: "#111827" }}>Calendar</span>
                      <span style={{ fontSize: 12.5, color: "#6b7280" }}>
                        {calendarGranted ? "Granted for schedule planning" : "Check conflicts and create scheduled events"}
                      </span>
                    </div>
                    {calendarGranted ? (
                      <SettingsBadge tone="success" label="Granted" square />
                    ) : gmailConnected ? (
                      <button
                        type="button"
                        className="oui-press"
                        disabled={gmailRedirecting}
                        onClick={() =>
                          startGoogleOAuth(!gmailSendGranted ? "all" : "calendar", "calendar")
                        }
                        style={settingsButtonStyle("secondary", gmailRedirecting)}
                      >
                        {gmailPendingAction === "calendar"
                          ? "Connecting…"
                          : !gmailSendGranted
                            ? "Allow all access"
                            : "Add Calendar access"}
                      </button>
                    ) : (
                      <span style={{ fontSize: 13, color: "#9ca3af" }}>Included on Connect</span>
                    )}
                  </SettingsRow>

                  {gmailConnected && gmailScopes.length > 0 && (
                    <details
                      style={{
                        borderTop: "1px solid rgba(15, 23, 42, 0.05)",
                        padding: "12px 20px 14px",
                      }}
                    >
                      <summary
                        style={{
                          fontSize: 12.5,
                          fontWeight: 550,
                          color: "#6b7280",
                          cursor: "pointer",
                          userSelect: "none",
                        }}
                      >
                        Granted OAuth scopes ({gmailScopes.length})
                      </summary>
                      <ul
                        style={{
                          margin: "8px 0 0",
                          paddingLeft: 18,
                          fontSize: 12,
                          color: "#6b7280",
                          display: "grid",
                          gap: 3,
                        }}
                      >
                        {gmailScopes.map((scope) => (
                          <li key={scope} style={{ overflowWrap: "anywhere" }}>
                            {scope}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </SettingsCard>
              </SettingsSection>

              {/* Information Section */}
              <SettingsSection id="gmail-info-heading" title="Information">
                <SettingsCard>
                  <SettingsKeyValueRow
                    label="Status"
                    value={<SettingsBadge tone={gmailBadge.tone} label={gmailBadge.label} square role="status" />}
                  />
                  <SettingsKeyValueRow
                    divider
                    label="Account"
                    value={gmailConnected ? gmailStatus?.email ?? "—" : "—"}
                  />
                  <SettingsKeyValueRow
                    divider
                    label="Connected on"
                    value={gmailConnected ? formatTime(gmailStatus?.connectedAt) : "—"}
                  />
                  <SettingsKeyValueRow
                    divider
                    label="Website"
                    value={<SettingsExternalLink href="https://mail.google.com" label="https://mail.google.com" />}
                  />
                  <SettingsKeyValueRow
                    divider
                    label="Privacy policy"
                    value={<SettingsExternalLink href="https://policies.google.com/privacy" label="Open" />}
                  />
                </SettingsCard>
              </SettingsSection>
            </>
          ) : (
            <>
              {/* Screen 3: GitHub Detail View */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 14,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <GithubMark size={28} />
                  <h2
                    style={{
                      margin: 0,
                      fontSize: 21,
                      fontWeight: 500,
                      letterSpacing: "-0.02em",
                      color: "#111827",
                    }}
                  >
                    GitHub
                  </h2>
                </div>

                {githubStatus && githubStatus.configured && (
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    {githubRedirecting ? (
                      <button type="button" disabled style={settingsButtonStyle("primary", true)}>
                        Connecting…
                      </button>
                    ) : githubStatus.connected ? (
                      <button
                        type="button"
                        className="oui-press"
                        disabled={githubBusy}
                        onClick={() => setDisconnectModal("github")}
                        style={settingsButtonStyle("secondary", githubBusy)}
                      >
                        {githubBusy ? "Disconnecting…" : "Disconnect"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="oui-press"
                        onClick={startGithubConnect}
                        style={settingsButtonStyle("primary", false)}
                      >
                        {ghExpired || githubNotice?.kind === "error" ? "Reconnect" : "Connect GitHub"}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {githubNotice?.kind === "ok" && ghConnected && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    background: "#e8f8ed",
                    color: "#15803d",
                    borderRadius: 14,
                    padding: "12px 16px",
                    fontSize: 13.5,
                    fontWeight: 550,
                  }}
                >
                  <span>{githubNotice.text}</span>
                  <button
                    type="button"
                    aria-label="Dismiss"
                    onClick={() => {
                      setGithubNotice(null);
                      updateQueryApp("github", ["github"]);
                    }}
                    style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", fontSize: 18, lineHeight: 1 }}
                  >
                    ×
                  </button>
                </div>
              )}

              {githubNotice?.kind === "error" && (
                <div role="alert" style={{ background: "#fee2e2", color: "#b91c1c", borderRadius: 14, padding: "12px 16px", fontSize: 13.5 }}>
                  {githubNotice.text}
                </div>
              )}

              {/* Information Section */}
              <SettingsSection id="github-info-heading" title="Information">
                <SettingsCard>
                  <SettingsKeyValueRow
                    label="Status"
                    value={<SettingsBadge tone={ghBadge.tone} label={ghBadge.label} square role="status" />}
                  />
                  <SettingsKeyValueRow
                    divider
                    label="Account"
                    value={
                      githubStatus && githubStatus.configured && githubStatus.connected ? (
                        <SettingsExternalLink href={githubStatus.url} label={githubStatus.login} />
                      ) : (
                        "—"
                      )
                    }
                  />
                  <SettingsKeyValueRow
                    divider
                    label="Access"
                    value={ghConnected ? "Read-only GitHub App authorization" : "Not connected"}
                  />
                  {githubStatus && githubStatus.configured && githubStatus.connected && githubStatus.expiresAt !== undefined && (
                    <SettingsKeyValueRow
                      divider
                      label="Token renews"
                      value={formatTime(githubStatus.expiresAt)}
                    />
                  )}
                  <SettingsKeyValueRow
                    divider
                    label="Website"
                    value={<SettingsExternalLink href="https://github.com" label="https://github.com" />}
                  />
                  <SettingsKeyValueRow
                    divider
                    label="Privacy policy"
                    value={<SettingsExternalLink href="https://docs.github.com/site-policy" label="Open" />}
                  />
                </SettingsCard>
              </SettingsSection>

              {/* Organizations & Repositories Section */}
              <SettingsSection
                id="github-repos-heading"
                title="Organizations & Repositories"
                action={
                  <button
                    type="button"
                    className="oui-ghost-btn"
                    title="Refresh GitHub status"
                    aria-label="Refresh GitHub status"
                    onClick={() => void refreshGithub()}
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 8,
                      border: "none",
                      background: "transparent",
                      color: "#6b7280",
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <svg width="14.5" height="14.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                      <path d="M21 3v6h-6" />
                    </svg>
                  </button>
                }
              >
                <SettingsCard style={{ padding: "15px 20px" }}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 14,
                      flexWrap: "wrap",
                    }}
                  >
                    <span style={{ fontSize: 13.5, color: "#6b7280", lineHeight: 1.5 }}>
                      {githubStatus && !githubStatus.configured
                        ? GITHUB_UNCONFIGURED
                        : ghConnected
                          ? "Public repositories work automatically. Install the GitHub App on organizations for private repository access."
                          : GITHUB_NOT_CONNECTED}
                    </span>
                    {ghConnected && (
                      <a
                        href="https://github.com/settings/installations"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="oui-press"
                        style={settingsButtonStyle("secondary", false)}
                      >
                        <span>Manage installations</span>
                      </a>
                    )}
                  </div>
                </SettingsCard>
              </SettingsSection>
            </>
          )}
        </div>
        </div>
      </main>

      <SearchWorkspaceModal
        open={chatSearchOpen}
        onClose={() => setChatSearchOpen(false)}
        items={inboxItems}
        assistantLabel={assistantLabel}
        onSelectAssistant={() =>
          router.push(`/?chat=${encodeURIComponent(ASSISTANT_ITEM_ID)}`)
        }
        onSelectConnectors={(app) => navigateApp(app ?? null)}
        onSelectThread={(id) => router.push(`/?chat=${encodeURIComponent(id)}`)}
      />

      <ConfirmActionModal
        open={activeModalConfig !== null}
        title={activeModalConfig?.title ?? ""}
        description={activeModalConfig?.description ?? ""}
        confirmLabel={activeModalConfig?.confirmLabel ?? "Disconnect"}
        tone="danger"
        busy={activeModalConfig?.busy ?? false}
        onConfirm={() => activeModalConfig?.onConfirm()}
        onCancel={() => setDisconnectModal(null)}
      />
    </div>
  );
}

"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { Guitar } from "lucide-react";
import { OpenUISantaLogo } from "@/components/openui-santa-logo";
import {
  ASSISTANT_ITEM_ID,
  GUITAR_ITEM_ID,
  SEEDED_INBOX_ITEMS,
  type InboxItem,
} from "@/lib/inbox-store";

export type SidebarFilter = "all" | "starred";

const SIDEBAR_OPEN_STORAGE_KEY = "smart-inbox:sidebar-open";
const sidebarListeners = new Set<() => void>();
let cachedSidebarOpen: boolean | null = null;

const SEEDED_ID_SET = new Set(SEEDED_INBOX_ITEMS.map((seed) => seed.id));

function readStoredSidebarOpen(): boolean | null {
  try {
    const raw = window.sessionStorage.getItem(SIDEBAR_OPEN_STORAGE_KEY);
    if (raw === "0") return false;
    if (raw === "1") return true;
  } catch {
    // Ignore storage restrictions
  }
  return null;
}

function getSidebarSnapshot(): boolean {
  if (cachedSidebarOpen === null) {
    const stored = readStoredSidebarOpen();
    if (stored !== null) {
      cachedSidebarOpen = stored;
    } else if (typeof window.matchMedia === "function") {
      cachedSidebarOpen = !window.matchMedia("(max-width: 720px)").matches;
    } else {
      cachedSidebarOpen = true;
    }
  }
  return cachedSidebarOpen;
}

function getSidebarServerSnapshot(): boolean {
  return true;
}

function subscribeSidebarOpen(onChange: () => void): () => void {
  sidebarListeners.add(onChange);
  const narrow =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 720px)")
      : null;
  const onResize = () => {
    if (readStoredSidebarOpen() !== null || !narrow) return;
    const next = !narrow.matches;
    if (cachedSidebarOpen !== next) {
      cachedSidebarOpen = next;
      onChange();
    }
  };
  narrow?.addEventListener("change", onResize);
  return () => {
    sidebarListeners.delete(onChange);
    narrow?.removeEventListener("change", onResize);
  };
}

/** Shared expanded/collapsed rail preference synced across workspace and /connectors with zero flash. */
export function useSidebarOpen(): [boolean, (open: boolean) => void] {
  const sidebarOpen = useSyncExternalStore(
    subscribeSidebarOpen,
    getSidebarSnapshot,
    getSidebarServerSnapshot,
  );

  const setSidebarOpen = useCallback((next: boolean) => {
    cachedSidebarOpen = next;
    try {
      window.sessionStorage.setItem(SIDEBAR_OPEN_STORAGE_KEY, next ? "1" : "0");
    } catch {
      // Ignore storage restrictions
    }
    for (const listener of sidebarListeners) listener();
  }, []);

  return [sidebarOpen, setSidebarOpen];
}

// ---------- Coherent solid-filled monochrome glyph set (Patreon / Image 5 weight) ----------

function SidebarToggleGlyph({ size = 20 }: { size?: number }) {
  // Single even-odd filled silhouette so the inner left bar is a true transparent cutout
  // over any resting, hover, or active background.
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M5.6 3h8.8A3.6 3.6 0 0 1 18 6.6v6.8a3.6 3.6 0 0 1-3.6 3.6H5.6A3.6 3.6 0 0 1 2 13.4V6.6A3.6 3.6 0 0 1 5.6 3Zm.5 2.7a1 1 0 0 0-1 1v6.6a1 1 0 0 0 2 0V6.7a1 1 0 0 0-1-1Z"
      />
    </svg>
  );
}

function HomeFilledGlyph({ size = 21 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12.97 2.59a1.5 1.5 0 0 0-1.94 0l-7.5 6.36A2 2 0 0 0 2.8 10.48V19a2.5 2.5 0 0 0 2.5 2.5h3.2a1 1 0 0 0 1-1v-4.25a2.5 2.5 0 0 1 5 0V20.5a1 1 0 0 0 1 1h3.2a2.5 2.5 0 0 0 2.5-2.5v-8.52a2 2 0 0 0-.73-1.53l-7.5-6.36Z" />
    </svg>
  );
}

function SearchFilledGlyph({ size = 21 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M10.75 3a7.75 7.75 0 1 0 4.67 13.94l3.52 3.53a1.5 1.5 0 0 0 2.12-2.12l-3.53-3.52A7.75 7.75 0 0 0 10.75 3ZM6 10.75a4.75 4.75 0 1 1 9.5 0 4.75 4.75 0 0 1-9.5 0Z"
      />
    </svg>
  );
}

function ThreadsFilledGlyph({ size = 21 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M9.6 3.5c4.05 0 7.35 2.66 7.35 5.95 0 3.28-3.3 5.95-7.35 5.95-.95 0-1.86-.15-2.7-.42l-2.8 1.2a.95.95 0 0 1-1.29-1.08l.56-2.46A5.55 5.55 0 0 1 2.25 9.45C2.25 6.16 5.55 3.5 9.6 3.5Z" />
      <path d="M18.6 9.35a6.4 6.4 0 0 1 .1 1.1c0 3.92-3.75 7.1-8.48 7.35 1.1 1.33 2.9 2.2 4.98 2.2.82 0 1.6-.13 2.32-.37l2.53 1.08a.86.86 0 0 0 1.17-.98l-.5-2.2a4.8 4.8 0 0 0 1.1-3.04c0-2.16-1.31-4.03-3.22-4.82-.01-.11 0-.22 0-.32Z" />
    </svg>
  );
}

function ThreadRowFilledGlyph({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M12 3.25c5.11 0 9.25 3.43 9.25 7.66 0 4.23-4.14 7.66-9.25 7.66-1.15 0-2.25-.18-3.27-.5l-3.68 1.54a1 1 0 0 1-1.35-1.17l.75-3.02a7.05 7.05 0 0 1-1.7-4.51c0-4.23 4.14-7.66 9.25-7.66Z" />
    </svg>
  );
}

function AssistantFilledGlyph({ size = 21 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M11.15 2.9a.9.9 0 0 1 1.7 0l1.55 4.42a3.2 3.2 0 0 0 1.98 1.98l4.42 1.55a.9.9 0 0 1 0 1.7l-4.42 1.55a3.2 3.2 0 0 0-1.98 1.98l-1.55 4.42a.9.9 0 0 1-1.7 0L9.6 16.08a3.2 3.2 0 0 0-1.98-1.98L3.2 12.55a.9.9 0 0 1 0-1.7l4.42-1.55a3.2 3.2 0 0 0 1.98-1.98l1.55-4.42Z" />
      <path d="M18.6 3.1a.6.6 0 0 1 1.14 0l.46 1.32a1.4 1.4 0 0 0 .87.87l1.32.46a.6.6 0 0 1 0 1.14l-1.32.46a1.4 1.4 0 0 0-.87.87l-.46 1.32a.6.6 0 0 1-1.14 0l-.46-1.32a1.4 1.4 0 0 0-.87-.87l-1.32-.46a.6.6 0 0 1 0-1.14l1.32-.46a1.4 1.4 0 0 0 .87-.87l.46-1.32Z" opacity="0.88" />
    </svg>
  );
}

function PlugFilledGlyph({ size = 21 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M8.75 2.5a1.5 1.5 0 0 1 1.5 1.5v3.25h3.5V4a1.5 1.5 0 0 1 3 0v3.25h.75A2 2 0 0 1 19.5 9.25v1.6a7.5 7.5 0 0 1-6 7.35v2.3a1.5 1.5 0 0 1-3 0v-2.3a7.5 7.5 0 0 1-6-7.35v-1.6a2 2 0 0 1 2-2h.75V4a1.5 1.5 0 0 1 1.5-1.5Z" />
    </svg>
  );
}

function PlusFilledGlyph({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path d="M10 3a1.4 1.4 0 0 1 1.4 1.4v4.2h4.2a1.4 1.4 0 1 1 0 2.8h-4.2v4.2a1.4 1.4 0 1 1-2.8 0v-4.2H4.4a1.4 1.4 0 1 1 0-2.8h4.2V4.4A1.4 1.4 0 0 1 10 3Z" />
    </svg>
  );
}

function SettingsFilledGlyph({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M10.42 2.5a1.6 1.6 0 0 1 3.16 0l.24 1.53a7.9 7.9 0 0 1 1.92.8l1.26-.9a1.6 1.6 0 0 1 2.23 2.23l-.9 1.26c.34.6.61 1.25.8 1.92l1.53.24a1.6 1.6 0 0 1 0 3.16l-1.53.24a7.9 7.9 0 0 1-.8 1.92l.9 1.26a1.6 1.6 0 0 1-2.23 2.23l-1.26-.9a7.9 7.9 0 0 1-1.92.8l-.24 1.53a1.6 1.6 0 0 1-3.16 0l-.24-1.53a7.9 7.9 0 0 1-1.92-.8l-1.26.9a1.6 1.6 0 0 1-2.23-2.23l.9-1.26a7.9 7.9 0 0 1-.8-1.92L2.5 13.58a1.6 1.6 0 0 1 0-3.16l1.53-.24c.19-.67.46-1.32.8-1.92l-.9-1.26a1.6 1.6 0 0 1 2.23-2.23l1.26.9c.6-.34 1.25-.61 1.92-.8l.24-1.53ZM12 8.75a3.25 3.25 0 1 0 0 6.5 3.25 3.25 0 0 0 0-6.5Z"
      />
    </svg>
  );
}

function LogoutFilledGlyph({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M5.5 3.25A2.75 2.75 0 0 0 2.75 6v12a2.75 2.75 0 0 0 2.75 2.75h5.25a1.5 1.5 0 0 0 0-3H5.75V6.25h5a1.5 1.5 0 0 0 0-3H5.5Z" />
      <path d="M15.1 7.1a1.35 1.35 0 0 1 1.9 0l4.05 4.05a1.2 1.2 0 0 1 0 1.7L17 16.9a1.35 1.35 0 0 1-1.9-1.9l1.75-1.75H10.5a1.35 1.35 0 0 1 0-2.7h6.35L15.1 8.99a1.35 1.35 0 0 1 0-1.9Z" />
    </svg>
  );
}

function UserFilledGlyph({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 3.25a4.75 4.75 0 1 0 0 9.5 4.75 4.75 0 0 0 0-9.5Z" />
      <path d="M4.5 19.35A5.85 5.85 0 0 1 10.35 13.5h3.3a5.85 5.85 0 0 1 5.85 5.85v.65a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5v-.65Z" />
    </svg>
  );
}

function deriveInitials(name?: string, email?: string): string | null {
  const source = name?.trim() || email?.split("@")[0]?.trim() || "";
  if (!source) return null;
  const parts = source.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export interface SidebarAccountInfo {
  name?: string;
  email?: string;
  picture?: string;
  connected: boolean;
}

export interface WorkspaceSidebarProps {
  sidebarOpen: boolean;
  onSetSidebarOpen: (open: boolean) => void;
  activeRoute: "workspace" | "connectors";
  items: InboxItem[];
  selectedId: string | null;
  searchOpen?: boolean;
  sidebarFilter?: SidebarFilter;
  onSidebarFilterChange?: (next: SidebarFilter) => void;
  showArchived: boolean;
  onToggleShowArchived: () => void;
  assistantLabel: string;
  account?: SidebarAccountInfo;
  onLogout?: () => void | Promise<void>;
  onSelectHome: () => void;
  onNewChat?: () => void;
  onOpenSearch: () => void;
  onSelectThreadsNav: () => void;
  onSelectGuitar: () => void;
  onSelectAssistant: () => void;
  onSelectThread: (id: string) => void;
  onUnarchive: (item: InboxItem) => void;
}

export function WorkspaceSidebar({
  sidebarOpen,
  onSetSidebarOpen,
  activeRoute,
  items,
  selectedId,
  searchOpen = false,
  sidebarFilter = "all",
  showArchived,
  onToggleShowArchived,
  assistantLabel,
  account,
  onLogout,
  onSelectHome,
  onNewChat,
  onOpenSearch,
  onSelectThreadsNav,
  onSelectGuitar,
  onSelectAssistant,
  onSelectThread,
  onUnarchive,
}: WorkspaceSidebarProps) {
  const menuId = useId();
  const [accountOpen, setAccountOpen] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const accountWrapRef = useRef<HTMLDivElement>(null);
  const accountBtnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const sidebarItems = useMemo(
    () => items.filter((item) => item.id !== ASSISTANT_ITEM_ID && item.id !== GUITAR_ITEM_ID),
    [items],
  );
  const visibleSidebarItems = useMemo(
    () => sidebarItems.filter((item) => item.status !== "archived"),
    [sidebarItems],
  );
  const archivedCount = sidebarItems.length - visibleSidebarItems.length;

  const filteredItems = useMemo(() => {
    const base = showArchived ? sidebarItems : visibleSidebarItems;
    if (sidebarFilter === "starred") {
      return base.filter((item) => item.messages.some((m) => m.starred));
    }
    return base;
  }, [sidebarItems, visibleSidebarItems, showArchived, sidebarFilter]);

  const personalItems = useMemo(
    () => filteredItems.filter((item) => !SEEDED_ID_SET.has(item.id)),
    [filteredItems],
  );
  const sampleItems = useMemo(
    () => filteredItems.filter((item) => SEEDED_ID_SET.has(item.id)),
    [filteredItems],
  );

  const activeCount = useMemo(
    () => sidebarItems.filter((i) => i.status === "needs_reply").length,
    [sidebarItems],
  );

  const [transitionReady, setTransitionReady] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setTransitionReady(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!accountOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (accountWrapRef.current && !accountWrapRef.current.contains(e.target as Node)) {
        setAccountOpen(false);
      }
    };
    const onFocusIn = (e: FocusEvent) => {
      if (accountWrapRef.current && !accountWrapRef.current.contains(e.target as Node)) {
        setAccountOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setAccountOpen(false);
        accountBtnRef.current?.focus();
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("focusin", onFocusIn);
    window.addEventListener("keydown", onKeyDown);
    const frame = requestAnimationFrame(() => {
      const first = menuRef.current?.querySelector<HTMLElement>(
        '[role="menuitem"]:not([aria-disabled="true"]):not([disabled])',
      );
      first?.focus();
    });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [accountOpen]);

  const handleMenuKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!menuRef.current) return;
    const itemsEl = Array.from(
      menuRef.current.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([aria-disabled="true"]):not([disabled])',
      ),
    );
    if (itemsEl.length === 0) return;
    const idx = itemsEl.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      itemsEl[(idx + 1) % itemsEl.length].focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      itemsEl[idx <= 0 ? itemsEl.length - 1 : idx - 1].focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      itemsEl[0].focus();
    } else if (e.key === "End") {
      e.preventDefault();
      itemsEl[itemsEl.length - 1].focus();
    }
  };

  const handleNewChat = onNewChat ?? onSelectHome;
  const isHomeActive = activeRoute === "workspace" && !selectedId;
  const isThreadsActive =
    activeRoute === "workspace" && Boolean(selectedId) && selectedId !== ASSISTANT_ITEM_ID && selectedId !== GUITAR_ITEM_ID;
  const isAssistantActive =
    activeRoute === "workspace" && selectedId === ASSISTANT_ITEM_ID;
  const isConnectorsActive = activeRoute === "connectors";

  const displayName =
    account?.name?.trim() ||
    (account?.email ? account.email.split("@")[0] : "") ||
    "Account";
  const [failedPicture, setFailedPicture] = useState("");
  const initials = deriveInitials(account?.name, account?.email);
  const canLogOut = Boolean(account?.connected && onLogout);

  const triggerLogout = async () => {
    if (!onLogout || logoutBusy) return;
    setLogoutBusy(true);
    try {
      await onLogout();
      setAccountOpen(false);
    } finally {
      setLogoutBusy(false);
    }
  };

  const renderThreadRow = (item: InboxItem) => {
    const selected = activeRoute === "workspace" && selectedId === item.id;
    const archived = item.status === "archived";
    return (
      <div key={item.id} className="oui-sidebar-row" style={{ position: "relative" }}>
        <button
          type="button"
          className="oui-sidebar-btn"
          aria-current={selected ? "page" : undefined}
          onClick={() => onSelectThread(item.id)}
          style={{
            width: "100%",
            textAlign: "left",
            border: "none",
            background: selected ? "rgba(17, 17, 17, 0.075)" : "transparent",
            color: selected ? "#111111" : "#44444a",
            borderRadius: 9,
            padding: "6.5px 10px",
            marginBottom: 1,
            fontSize: 13,
            fontWeight: selected ? 580 : 470,
            letterSpacing: "-0.012em",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <span
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              minWidth: 0,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            <span style={{ color: selected ? "#18181b" : "#8b8b92", display: "inline-flex" }}>
              <ThreadRowFilledGlyph size={14} />
            </span>
            <span
              style={{
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {item.subject || item.slug}
            </span>
            {archived && (
              <span style={{ flexShrink: 0, fontSize: 10.5, color: "#8e8e93" }}>Archived</span>
            )}
          </span>
        </button>
        {archived && (
          <button
            type="button"
            className="oui-sidebar-unarchive"
            title="Unarchive chat"
            aria-label={`Unarchive ${item.subject || item.slug}`}
            onClick={() => onUnarchive(item)}
          >
            Unarchive
          </button>
        )}
      </div>
    );
  };

  return (
    <>
      {sidebarOpen && (
        <div
          className="oui-sidebar-backdrop"
          aria-hidden="true"
          onClick={() => onSetSidebarOpen(false)}
        />
      )}
      <aside
        aria-label="Workspace Navigation"
        className="oui-workspace-sidebar"
        data-expanded={sidebarOpen}
        style={{
          width: sidebarOpen ? 248 : 60,
          flexShrink: 0,
          background: "var(--oui-canvas-bg, #f4f4f3)",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          minHeight: 0,
          overflow: "visible",
          position: "relative",
          zIndex: 30,
          willChange: "width",
          transition: transitionReady ? "width 220ms cubic-bezier(0.22, 1, 0.36, 1)" : "none",
        }}
      >
        <div
          style={{
            width: "100%",
            display: "flex",
            flexDirection: "column",
            minHeight: 0,
            flex: 1,
          }}
        >
          {/* Top OpenUI Sheep Mascot + Exact Solid Filled Collapse Toggle (fixed left icon anchor) */}
          <div
            style={{
              height: 54,
              padding: "0 10px",
              display: "flex",
              alignItems: "center",
              position: "relative",
              flexShrink: 0,
            }}
          >
            <button
              type="button"
              className="oui-sidebar-logo-btn"
              aria-label={sidebarOpen ? "OpenUI home" : "Open sidebar"}
              onClick={() => {
                if (!sidebarOpen) {
                  onSetSidebarOpen(true);
                } else {
                  onSelectHome();
                }
              }}
              style={{
                height: 40,
                width: sidebarOpen ? "calc(100% - 36px)" : 40,
                minWidth: 40,
                borderRadius: 11,
                border: "none",
                background: "transparent",
                color: "#111111",
                cursor: "pointer",
                padding: 0,
                display: "flex",
                alignItems: "center",
                position: "relative",
                transition: transitionReady
                  ? "width 220ms cubic-bezier(0.22, 1, 0.36, 1), background-color 150ms ease"
                  : "none",
              }}
            >
              <span className="oui-sidebar-icon-slot">
                <OpenUISantaLogo size={27} />
              </span>

              {!sidebarOpen && (
                <span className="oui-logo-tooltip" aria-hidden="true">Open sidebar</span>
              )}

              <span
                className="oui-sidebar-float-label"
                data-open={sidebarOpen}
                style={{
                  left: 44,
                  fontSize: 16.5,
                  fontWeight: 650,
                  color: "#111111",
                  letterSpacing: "-0.03em",
                  fontFamily:
                    'Inter, -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif',
                }}
              >
                OpenUI
              </span>
            </button>

            <button
              type="button"
              className="oui-sidebar-btn oui-sidebar-collapse-btn"
              data-open={sidebarOpen}
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
              aria-hidden={!sidebarOpen}
              tabIndex={sidebarOpen ? 0 : -1}
              onClick={() => onSetSidebarOpen(false)}
              style={{
                position: "absolute",
                right: 10,
                top: 11,
                width: 32,
                height: 32,
                borderRadius: 9,
                border: "none",
                background: "transparent",
                color: "#57575e",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <SidebarToggleGlyph size={20} />
            </button>
          </div>

          {/* Primary Navigation Rail — Icons stay anchored at x=10px across expand/collapse */}
          <nav
            aria-label="Primary"
            style={{
              padding: "4px 10px 10px",
              display: "flex",
              flexDirection: "column",
              alignItems: "stretch",
              gap: 3,
              flexShrink: 0,
            }}
          >
            <button
              type="button"
              className="oui-sidebar-btn oui-sidebar-nav-item"
              aria-label="Home"
              aria-current={isHomeActive ? "page" : undefined}
              onClick={onSelectHome}
              style={{
                width: "100%",
                height: 40,
                border: "none",
                background: isHomeActive ? "rgba(17, 17, 17, 0.065)" : "transparent",
                color: isHomeActive ? "#111111" : "#66666e",
                padding: 0,
                borderRadius: 11,
                fontSize: 13.5,
                fontWeight: isHomeActive ? 580 : 500,
                letterSpacing: "-0.014em",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                position: "relative",
              }}
            >
              <span className="oui-sidebar-icon-slot">
                <HomeFilledGlyph size={21} />
              </span>
              {!sidebarOpen && <span className="oui-sidebar-tooltip" aria-hidden="true">Home</span>}
              <span className="oui-sidebar-float-label" data-open={sidebarOpen}>Home</span>
            </button>

            <button
              type="button"
              className="oui-sidebar-btn oui-sidebar-nav-item"
              aria-label="Search chats"
              aria-keyshortcuts="Control+Shift+K Meta+Shift+K"
              onClick={onOpenSearch}
              style={{
                width: "100%",
                height: 40,
                border: "none",
                background: searchOpen ? "rgba(17, 17, 17, 0.065)" : "transparent",
                color: searchOpen ? "#111111" : "#66666e",
                padding: 0,
                borderRadius: 11,
                fontSize: 13.5,
                fontWeight: searchOpen ? 580 : 500,
                letterSpacing: "-0.014em",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                position: "relative",
              }}
            >
              <span className="oui-sidebar-icon-slot">
                <SearchFilledGlyph size={21} />
              </span>
              {!sidebarOpen && <span className="oui-sidebar-tooltip" aria-hidden="true">Search chats</span>}
              <span className="oui-sidebar-float-label" data-open={sidebarOpen}>Search</span>
            </button>

            <button
              type="button"
              className="oui-sidebar-btn oui-sidebar-nav-item"
              aria-label="Threads"
              aria-current={isThreadsActive ? "page" : undefined}
              onClick={onSelectThreadsNav}
              style={{
                width: "100%",
                height: 40,
                border: "none",
                background: isThreadsActive ? "rgba(17, 17, 17, 0.065)" : "transparent",
                color: isThreadsActive ? "#111111" : "#66666e",
                padding: 0,
                borderRadius: 11,
                fontSize: 13.5,
                fontWeight: isThreadsActive ? 580 : 500,
                letterSpacing: "-0.014em",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                position: "relative",
              }}
            >
              <span className="oui-sidebar-icon-slot" style={{ position: "relative" }}>
                <ThreadsFilledGlyph size={21} />
                {activeCount > 0 && (
                  <span
                    aria-hidden="true"
                    style={{
                      position: "absolute",
                      top: 7,
                      right: 6,
                      width: 7,
                      height: 7,
                      borderRadius: 9999,
                      background: "#22c55e",
                      border: "1.5px solid var(--oui-canvas-bg, #f4f4f3)",
                    }}
                  />
                )}
              </span>
              {!sidebarOpen && <span className="oui-sidebar-tooltip" aria-hidden="true">Threads</span>}
              <span className="oui-sidebar-float-label" data-open={sidebarOpen}>Threads</span>
            </button>

            {[
              { id: ASSISTANT_ITEM_ID, label: assistantLabel, active: isAssistantActive, select: onSelectAssistant, icon: <AssistantFilledGlyph size={21} /> },
              { id: GUITAR_ITEM_ID, label: "Guitar Studio", active: selectedId === GUITAR_ITEM_ID, select: onSelectGuitar, icon: <Guitar size={21} /> },
            ].map(({id, label, active, select, icon}) => (
              <button key={id}
                type="button"
                className="oui-sidebar-btn oui-sidebar-nav-item"
                aria-label={label}
                aria-current={active ? "page" : undefined}
                onClick={select}
                style={{
                  width: "100%",
                  height: 40,
                  border: "none",
                  background: active ? "rgba(17, 17, 17, 0.065)" : "transparent",
                  color: active ? "#111111" : "#66666e",
                  padding: 0,
                  borderRadius: 11,
                  fontSize: 13.5,
                  fontWeight: active ? 580 : 500,
                  letterSpacing: "-0.014em",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  position: "relative",
                }}
              >
                <span className="oui-sidebar-icon-slot">
                  {icon}
                </span>
                {!sidebarOpen && <span className="oui-sidebar-tooltip" aria-hidden="true">{label}</span>}
                <span className="oui-sidebar-float-label" data-open={sidebarOpen}>{label}</span>
              </button>
            ))}

            <Link
              href="/connectors"
              className="oui-sidebar-btn oui-sidebar-nav-item"
              aria-label="Connectors"
              aria-current={isConnectorsActive ? "page" : undefined}
              style={{
                width: "100%",
                height: 40,
                border: "none",
                background: isConnectorsActive ? "rgba(17, 17, 17, 0.065)" : "transparent",
                color: isConnectorsActive ? "#111111" : "#66666e",
                padding: 0,
                borderRadius: 11,
                fontSize: 13.5,
                fontWeight: isConnectorsActive ? 580 : 500,
                letterSpacing: "-0.014em",
                textDecoration: "none",
                display: "flex",
                alignItems: "center",
                position: "relative",
              }}
            >
              <span className="oui-sidebar-icon-slot">
                <PlugFilledGlyph size={21} />
              </span>
              {!sidebarOpen && <span className="oui-sidebar-tooltip" aria-hidden="true">Connectors</span>}
              <span className="oui-sidebar-float-label" data-open={sidebarOpen}>Connectors</span>
            </Link>

            {/* New Chat — Stable Geometry across expanded & collapsed states (zero jump) */}
            <button
              type="button"
              className={sidebarOpen ? "oui-sidebar-btn oui-sidebar-nav-item" : "oui-sidebar-btn oui-sidebar-nav-item oui-sidebar-newchat-circle"}
              aria-label="New chat"
              onClick={handleNewChat}
              style={{
                width: "100%",
                height: 40,
                marginTop: 6,
                border: sidebarOpen ? "none" : "1.5px solid transparent",
                background: "transparent",
                color: "#111111",
                padding: 0,
                borderRadius: 11,
                fontSize: 13.5,
                fontWeight: 540,
                letterSpacing: "-0.014em",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                position: "relative",
              }}
            >
              <span className="oui-sidebar-icon-slot">
                <span
                  className="oui-sidebar-newchat-ring"
                  aria-hidden="true"
                >
                  <PlusFilledGlyph size={15} />
                </span>
              </span>
              {!sidebarOpen && <span className="oui-sidebar-tooltip" aria-hidden="true">New chat</span>}
              <span className="oui-sidebar-float-label" data-open={sidebarOpen}>New chat</span>
            </button>
          </nav>

          {/* Expanded History List — remains mounted with clipped opacity/transform (zero layout snap) */}
          <div
            aria-hidden={!sidebarOpen}
            inert={!sidebarOpen}
            className="oui-sidebar-history-wrap"
            data-open={sidebarOpen}
          >
            <div style={{ width: 248, display: "flex", flexDirection: "column", minHeight: 0, flex: 1 }}>
              <div style={{ flex: 1, overflowY: "auto", padding: "6px 10px 12px" }}>
                {personalItems.length > 0 && (
                  <div style={{ marginBottom: sampleItems.length > 0 ? 14 : 0 }}>
                    <div className="oui-sidebar-section-label">Threads</div>
                    {personalItems.map(renderThreadRow)}
                  </div>
                )}

                {sampleItems.length > 0 && (
                  <div>
                    <div className="oui-sidebar-section-label">Examples</div>
                    {sampleItems.map(renderThreadRow)}
                  </div>
                )}

                {personalItems.length === 0 && sampleItems.length === 0 && (
                  <div style={{ padding: "8px 10px", fontSize: 12.5, color: "#71717a" }}>
                    No conversations yet.
                  </div>
                )}

                {(archivedCount > 0 || showArchived) && (
                  <div style={{ padding: "10px 8px 0" }}>
                    <button
                      type="button"
                      className="oui-sidebar-archived-toggle"
                      onClick={onToggleShowArchived}
                      aria-pressed={showArchived}
                    >
                      {showArchived ? "Hide archived" : "Archived"}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom-Anchored Account Avatar & Floating Popover (fixed x=10px icon slot) */}
        <div
          ref={accountWrapRef}
          style={{
            padding: "8px 10px 12px",
            position: "relative",
            flexShrink: 0,
            display: "flex",
          }}
        >
          <button
            ref={accountBtnRef}
            type="button"
            className="oui-sidebar-btn"
            aria-haspopup="menu"
            aria-expanded={accountOpen}
            aria-controls={accountOpen ? menuId : undefined}
            aria-label={account?.connected ? `Account menu for ${displayName}` : "Account menu"}
            onClick={() => setAccountOpen((open) => !open)}
            style={{
              width: "100%",
              height: 44,
              border: "none",
              background: accountOpen ? "rgba(17, 17, 17, 0.065)" : "transparent",
              color: "#18181b",
              padding: 0,
              borderRadius: 12,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              position: "relative",
            }}
          >
            <span className="oui-sidebar-icon-slot" style={{ height: 44 }}>
              <span className="oui-sidebar-avatar" aria-hidden="true">
                {account?.picture && account.picture !== failedPicture
                  ? <img src={account.picture} alt="" referrerPolicy="no-referrer" onError={() => setFailedPicture(account.picture!)} style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: "50%" }} />
                  : initials || <UserFilledGlyph size={16} />}
              </span>
            </span>
            {!sidebarOpen && !accountOpen && (
              <span className="oui-sidebar-tooltip" aria-hidden="true">{account?.connected ? displayName : "Account"}</span>
            )}
            <span
              className="oui-sidebar-float-label"
              data-open={sidebarOpen}
              style={{
                left: 44,
                right: 10,
                display: "flex",
                flexDirection: "column",
                alignItems: "flex-start",
                textAlign: "left",
              }}
            >
              <span
                style={{
                  fontSize: 13,
                  fontWeight: 560,
                  color: "#111111",
                  letterSpacing: "-0.014em",
                  lineHeight: 1.25,
                  maxWidth: "100%",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {account?.connected ? displayName : "Not connected"}
              </span>
            </span>
          </button>

          {accountOpen && (
            <div
              id={menuId}
              ref={menuRef}
              role="menu"
              aria-label="Account menu"
              className="oui-account-popover"
              onKeyDown={handleMenuKeyDown}
            >
              <div className="oui-account-popover-header">
                <span className="oui-sidebar-avatar" aria-hidden="true">
                  {account?.picture && account.picture !== failedPicture
                  ? <img src={account.picture} alt="" referrerPolicy="no-referrer" onError={() => setFailedPicture(account.picture!)} style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: "50%" }} />
                  : initials || <UserFilledGlyph size={16} />}
                </span>
                <div style={{ minWidth: 0, display: "grid", gap: 1 }}>
                  <span className="oui-account-name">
                    {account?.connected ? displayName : "No account connected"}
                  </span>
                </div>
              </div>

              <div className="oui-account-divider" role="separator" />

              <button
                type="button"
                role="menuitem"
                aria-disabled="true"
                disabled
                className="oui-account-item"
              >
                <SettingsFilledGlyph size={16} />
                <span style={{ flex: 1, textAlign: "left" }}>Settings</span>
                <span className="oui-account-hint">Soon</span>
              </button>

              <Link
                href="/connectors"
                role="menuitem"
                className="oui-account-item"
                onClick={() => setAccountOpen(false)}
              >
                <PlugFilledGlyph size={16} />
                <span style={{ flex: 1, textAlign: "left" }}>Connectors</span>
              </Link>

              <div className="oui-account-divider" role="separator" />

              <button
                type="button"
                role="menuitem"
                disabled={!canLogOut || logoutBusy}
                aria-disabled={!canLogOut || logoutBusy}
                className="oui-account-item"
                onClick={() => void triggerLogout()}
              >
                <LogoutFilledGlyph size={16} />
                <span style={{ flex: 1, textAlign: "left" }}>
                  {logoutBusy ? "Logging out…" : "Log out"}
                </span>
              </button>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}

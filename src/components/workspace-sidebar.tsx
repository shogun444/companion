"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { OpenUISantaLogo } from "@/components/openui-santa-logo";
import {
  ASSISTANT_ITEM_ID,
  SEEDED_INBOX_ITEMS,
  type InboxItem,
} from "@/lib/inbox-store";

export type SidebarFilter = "all" | "starred";

const SIDEBAR_OPEN_STORAGE_KEY = "smart-inbox:sidebar-open";
const sidebarListeners = new Set<() => void>();
let cachedSidebarOpen: boolean | null = null;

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

const SIDEBAR_FILTERS: { id: SidebarFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "starred", label: "Starred" },
];

export interface WorkspaceSidebarProps {
  sidebarOpen: boolean;
  onSetSidebarOpen: (open: boolean) => void;
  activeRoute: "workspace" | "connectors";
  items: InboxItem[];
  selectedId: string | null;
  searchOpen?: boolean;
  sidebarFilter: SidebarFilter;
  onSidebarFilterChange: (next: SidebarFilter) => void;
  showArchived: boolean;
  onToggleShowArchived: () => void;
  assistantLabel: string;
  onSelectHome: () => void;
  onOpenSearch: () => void;
  onSelectThreadsNav: () => void;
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
  sidebarFilter,
  onSidebarFilterChange,
  showArchived,
  onToggleShowArchived,
  assistantLabel,
  onSelectHome,
  onOpenSearch,
  onSelectThreadsNav,
  onSelectAssistant,
  onSelectThread,
  onUnarchive,
}: WorkspaceSidebarProps) {
  const sidebarItems = useMemo(
    () => items.filter((item) => item.id !== ASSISTANT_ITEM_ID),
    [items],
  );
  const visibleSidebarItems = useMemo(
    () => sidebarItems.filter((item) => item.status !== "archived"),
    [sidebarItems],
  );
  const archivedCount = sidebarItems.length - visibleSidebarItems.length;
  const hasPersonalChats = useMemo(
    () => visibleSidebarItems.some((item) => !SEEDED_INBOX_ITEMS.some((seed) => seed.id === item.id)),
    [visibleSidebarItems],
  );
  const filteredItems = useMemo(() => {
    const base = showArchived ? sidebarItems : visibleSidebarItems;
    if (sidebarFilter === "starred") {
      return base.filter((item) => item.messages.some((m) => m.starred));
    }
    return base;
  }, [sidebarItems, visibleSidebarItems, showArchived, sidebarFilter]);

  const activeCount = useMemo(
    () => sidebarItems.filter((i) => i.status === "needs_reply").length,
    [sidebarItems],
  );

  const [transitionReady, setTransitionReady] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setTransitionReady(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  const isHomeActive = activeRoute === "workspace" && !selectedId;
  const isThreadsActive =
    activeRoute === "workspace" && Boolean(selectedId) && selectedId !== ASSISTANT_ITEM_ID;
  const isAssistantActive =
    activeRoute === "workspace" && selectedId === ASSISTANT_ITEM_ID;
  const isConnectorsActive = activeRoute === "connectors";

  return (
    <aside
      aria-label="Workspace Navigation"
      className="oui-workspace-sidebar"
      data-expanded={sidebarOpen}
      style={{
        width: sidebarOpen ? 256 : 60,
        flexShrink: 0,
        background: "var(--oui-sidebar-bg, #f7f7f6)",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        minHeight: 0,
        overflow: sidebarOpen ? "hidden" : "visible",
        position: "relative",
        zIndex: 30,
        transition: transitionReady ? "width 240ms cubic-bezier(0.22, 1, 0.36, 1)" : "none",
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
        {/* Top Logo + Seamless Collapse/Open Control */}
        <div
          style={{
            height: 52,
            padding: "0 12px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            className="oui-sidebar-logo-btn"
            aria-label={sidebarOpen ? "Home" : "Open sidebar"}
            onClick={() => {
              if (!sidebarOpen) {
                onSetSidebarOpen(true);
              } else {
                onSelectHome();
              }
            }}
            style={{
              height: 36,
              width: sidebarOpen ? "auto" : 36,
              minWidth: 36,
              borderRadius: 10,
              border: "none",
              background: "transparent",
              color: "#18181b",
              cursor: "pointer",
              padding: 0,
              display: "flex",
              alignItems: "center",
              gap: sidebarOpen ? 8 : 0,
            }}
          >
            <span
              style={{
                width: 36,
                height: 36,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <OpenUISantaLogo size={27} />
            </span>

            {!sidebarOpen && (
              <span className="oui-logo-tooltip">Open sidebar</span>
            )}

            <span
              style={{
                fontSize: 17,
                fontWeight: 650,
                color: "#111111",
                letterSpacing: "-0.03em",
                fontFamily:
                  'Inter, -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif',
                whiteSpace: "nowrap",
                opacity: sidebarOpen ? 1 : 0,
                width: sidebarOpen ? "auto" : 0,
                overflow: "hidden",
                transition: "opacity 160ms ease",
              }}
            >
              OpenUI
            </span>
          </button>

          <button
            type="button"
            className="oui-sidebar-btn"
            title="Collapse sidebar"
            aria-label="Collapse sidebar"
            onClick={() => onSetSidebarOpen(false)}
            style={{
              width: 28,
              height: 28,
              borderRadius: 8,
              border: "none",
              background: "transparent",
              color: "#52525b",
              cursor: "pointer",
              display: sidebarOpen ? "inline-flex" : "none",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
              <rect x="2" y="3" width="16" height="14" rx="4.2" fill="currentColor" />
              <rect x="5.4" y="5.7" width="2" height="8.6" rx="1" fill="var(--oui-sidebar-bg, #f7f7f6)" />
            </svg>
          </button>
        </div>

        {/* Seamless Anchored Navigation */}
        <div style={{ padding: "2px 12px 8px", display: "grid", gap: 3, flexShrink: 0 }}>
          <button
            type="button"
            className="oui-sidebar-btn"
            title={sidebarOpen ? "Home" : undefined}
            aria-current={isHomeActive ? "page" : undefined}
            onClick={onSelectHome}
            style={{
              width: sidebarOpen ? "100%" : 36,
              height: 36,
              border: "none",
              background: isHomeActive ? "rgba(15, 23, 42, 0.06)" : "transparent",
              color: isHomeActive ? "#18181b" : "#3f3f46",
              padding: 0,
              borderRadius: 10,
              fontSize: 13,
              fontWeight: isHomeActive ? 550 : 500,
              letterSpacing: "-0.014em",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              overflow: sidebarOpen ? "hidden" : "visible",
              position: "relative",
            }}
          >
            <span
              style={{
                width: 36,
                height: 36,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <svg width="16.5" height="16.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3.5 10.5 12 3.5l8.5 7v9a1.5 1.5 0 0 1-1.5 1.5h-4v-5.5a3 3 0 0 0-6 0V21H5a1.5 1.5 0 0 1-1.5-1.5v-9Z" />
              </svg>
            </span>
            {!sidebarOpen && <span className="oui-sidebar-tooltip">Home</span>}
            <span
              style={{
                display: sidebarOpen ? "inline" : "none",
                whiteSpace: "nowrap",
                overflow: "hidden",
              }}
            >
              Home
            </span>
          </button>

          <button
            type="button"
            className="oui-sidebar-btn"
            title={sidebarOpen ? "Search chats (Ctrl+Shift+K)" : undefined}
            onClick={onOpenSearch}
            style={{
              width: sidebarOpen ? "100%" : 36,
              height: 36,
              border: "none",
              background: searchOpen ? "rgba(15, 23, 42, 0.06)" : "transparent",
              color: "#3f3f46",
              padding: 0,
              borderRadius: 10,
              fontSize: 13,
              fontWeight: 500,
              letterSpacing: "-0.012em",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              overflow: sidebarOpen ? "hidden" : "visible",
              position: "relative",
            }}
          >
            <span
              style={{
                width: 36,
                height: 36,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="7.5" />
                <path d="m20.5 20.5-3.8-3.8" />
              </svg>
            </span>
            {!sidebarOpen && <span className="oui-sidebar-tooltip">Search chats</span>}
            <span
              style={{
                display: sidebarOpen ? "inline" : "none",
                whiteSpace: "nowrap",
                overflow: "hidden",
              }}
            >
              Search chats
            </span>
          </button>

          <button
            type="button"
            className="oui-sidebar-btn"
            title={sidebarOpen ? "Threads" : undefined}
            onClick={onSelectThreadsNav}
            style={{
              width: sidebarOpen ? "100%" : 36,
              height: 36,
              border: "none",
              background: isThreadsActive ? "rgba(15, 23, 42, 0.06)" : "transparent",
              color: isThreadsActive ? "#18181b" : "#3f3f46",
              padding: 0,
              borderRadius: 10,
              fontSize: 13,
              fontWeight: isThreadsActive ? 550 : 500,
              letterSpacing: "-0.012em",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              overflow: sidebarOpen ? "hidden" : "visible",
              position: "relative",
            }}
          >
            <span
              style={{
                position: "relative",
                width: 36,
                height: 36,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </svg>
              {activeCount > 0 && (
                <span
                  style={{
                    position: "absolute",
                    top: 3,
                    right: 3,
                    width: 7,
                    height: 7,
                    borderRadius: 9999,
                    background: "#22c55e",
                    border: "1.5px solid var(--oui-sidebar-bg, #f7f7f6)",
                  }}
                />
              )}
            </span>
            {!sidebarOpen && <span className="oui-sidebar-tooltip">Threads</span>}
            <span
              style={{
                display: sidebarOpen ? "inline" : "none",
                whiteSpace: "nowrap",
                overflow: "hidden",
              }}
            >
              Threads
            </span>
          </button>

          <button
            type="button"
            className="oui-sidebar-btn"
            title={sidebarOpen ? assistantLabel : undefined}
            aria-current={isAssistantActive ? "page" : undefined}
            onClick={onSelectAssistant}
            style={{
              width: sidebarOpen ? "100%" : 36,
              height: 36,
              border: "none",
              background: isAssistantActive ? "rgba(15, 23, 42, 0.06)" : "transparent",
              color: isAssistantActive ? "#18181b" : "#3f3f46",
              padding: 0,
              borderRadius: 10,
              fontSize: 13,
              fontWeight: isAssistantActive ? 550 : 500,
              letterSpacing: "-0.012em",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              overflow: sidebarOpen ? "hidden" : "visible",
              position: "relative",
            }}
          >
            <span
              style={{
                width: 36,
                height: 36,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 3.5l1.9 4.6 4.6 1.9-4.6 1.9-1.9 4.6-1.9-4.6-4.6-1.9 4.6-1.9z" />
                <path d="M19 15.5l.8 1.7 1.7.8-1.7.8-.8 1.7-.8-1.7-1.7-.8 1.7-.8z" />
              </svg>
            </span>
            {!sidebarOpen && <span className="oui-sidebar-tooltip">{assistantLabel}</span>}
            <span
              style={{
                display: sidebarOpen ? "inline" : "none",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {assistantLabel}
            </span>
          </button>

          <Link
            href="/connectors"
            className="oui-sidebar-btn"
            title={sidebarOpen ? "Connectors" : undefined}
            aria-current={isConnectorsActive ? "page" : undefined}
            style={{
              width: sidebarOpen ? "100%" : 36,
              height: 36,
              border: "none",
              background: isConnectorsActive ? "rgba(15, 23, 42, 0.06)" : "transparent",
              color: isConnectorsActive ? "#18181b" : "#3f3f46",
              padding: 0,
              borderRadius: 10,
              fontSize: 13,
              fontWeight: isConnectorsActive ? 550 : 500,
              letterSpacing: "-0.012em",
              textDecoration: "none",
              display: "flex",
              alignItems: "center",
              overflow: sidebarOpen ? "hidden" : "visible",
              position: "relative",
            }}
          >
            <span
              style={{
                width: 36,
                height: 36,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 2v5" />
                <path d="M15 2v5" />
                <path d="M6 7h12v4a6 6 0 0 1-12 0V7z" />
                <path d="M12 17v5" />
              </svg>
            </span>
            {!sidebarOpen && <span className="oui-sidebar-tooltip">Connectors</span>}
            <span
              style={{
                display: sidebarOpen ? "inline" : "none",
                whiteSpace: "nowrap",
                overflow: "hidden",
              }}
            >
              Connectors
            </span>
          </Link>
        </div>

        {/* Smoothly Revealed Thread Filters & List when Sidebar Extends */}
        <div
          aria-hidden={!sidebarOpen}
          style={{
            flex: 1,
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
            opacity: sidebarOpen ? 1 : 0,
            pointerEvents: sidebarOpen ? "auto" : "none",
            overflow: "hidden",
            transition: "opacity 160ms ease",
          }}
        >
          <div style={{ width: 256, display: "flex", flexDirection: "column", minHeight: 0, flex: 1 }}>
            <div style={{ display: "flex", gap: 6, padding: "4px 12px 4px" }}>
              {SIDEBAR_FILTERS.map((f) => {
                const active = sidebarFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onSidebarFilterChange(f.id)}
                    style={{
                      border: active ? "1px solid #18181b" : "1px solid transparent",
                      borderRadius: 9999,
                      padding: "3.5px 11px",
                      fontSize: 11.5,
                      fontWeight: 600,
                      letterSpacing: "-0.01em",
                      cursor: "pointer",
                      background: active ? "#18181b" : "transparent",
                      color: active ? "#ffffff" : "#71717a",
                    }}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>

            <div
              style={{
                padding: "6px 14px 4px",
                fontSize: 11,
                fontWeight: 600,
                color: "#8e8e93",
                letterSpacing: "-0.01em",
              }}
            >
              All
            </div>

            <div style={{ flex: 1, overflowY: "auto", padding: "2px 10px 12px" }}>
              {!hasPersonalChats && !showArchived && sidebarFilter === "all" && (
                <div style={{ padding: "4px 10px 8px", fontSize: 12, color: "#8e8e93" }}>
                  No chats yet — start one from Home.
                </div>
              )}
              {filteredItems.map((item) => {
                const selected = activeRoute === "workspace" && selectedId === item.id;
                const archived = item.status === "archived";
                return (
                  <div key={item.id} className="oui-sidebar-row" style={{ position: "relative" }}>
                    <button
                      type="button"
                      className="oui-sidebar-btn"
                      onClick={() => onSelectThread(item.id)}
                      style={{
                        width: "100%",
                        textAlign: "left",
                        border: "none",
                        background: selected ? "rgba(15, 23, 42, 0.06)" : "transparent",
                        color: selected ? "#18181b" : "#3f3f46",
                        borderRadius: 9,
                        padding: "6.5px 10px",
                        marginBottom: 2,
                        fontSize: 12.75,
                        fontWeight: selected ? 600 : 470,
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
                        <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="#8e8e93" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                        </svg>
                        <span
                          style={{
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {item.subject || item.slug}
                        </span>
                        {SEEDED_INBOX_ITEMS.some((seed) => seed.id === item.id) && (
                          <span
                            title="Sample conversation, not real account data"
                            style={{ flexShrink: 0, fontSize: 10, color: "#8e8e93", border: "1px solid #e5e5ea", borderRadius: 999, padding: "0 6px", lineHeight: "16px" }}
                          >
                            Sample
                          </span>
                        )}
                        {archived && (
                          <span style={{ flexShrink: 0, fontSize: 10, color: "#a1a1aa" }}>Archived</span>
                        )}
                      </span>

                      {item.messages.some((m) => m.starred) && (
                        <span style={{ fontSize: 11, color: "#f59e0b", flexShrink: 0 }}>★</span>
                      )}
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
              })}
              {(archivedCount > 0 || showArchived) && (
                <div style={{ padding: "8px 2px 0" }}>
                  <button
                    type="button"
                    onClick={onToggleShowArchived}
                    aria-pressed={showArchived}
                    style={{
                      border: showArchived ? "1px solid #18181b" : "1px solid transparent",
                      borderRadius: 9999,
                      padding: "3.5px 11px",
                      fontSize: 11.5,
                      fontWeight: 600,
                      letterSpacing: "-0.01em",
                      cursor: "pointer",
                      background: showArchived ? "#18181b" : "transparent",
                      color: showArchived ? "#ffffff" : "#71717a",
                    }}
                  >
                    {showArchived ? "Hide archived" : `Show archived (${archivedCount})`}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}

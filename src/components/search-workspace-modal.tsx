"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ASSISTANT_ITEM_ID, SEEDED_INBOX_ITEMS, type InboxItem } from "@/lib/inbox-store";

interface QuickEntry {
  id: string;
  title: string;
  subtitle: string;
  keywords: string;
  badge?: string;
  icon: ReactNode;
  onSelect: () => void;
}

export interface SearchWorkspaceModalProps {
  open: boolean;
  onClose: () => void;
  items: InboxItem[];
  assistantLabel: string;
  onSelectAssistant: () => void;
  onSelectConnectors: (app?: "gmail" | "github") => void;
  onSelectThread: (id: string) => void;
}

function SparkleIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#52525b" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M12 3.5l1.9 4.6 4.6 1.9-4.6 1.9-1.9 4.6-1.9-4.6-4.6-1.9 4.6-1.9z" />
      <path d="M19 15.5l.8 1.7 1.7.8-1.7.8-.8 1.7-.8-1.7-1.7-.8 1.7-.8z" />
    </svg>
  );
}

function PlugIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#52525b" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M9 2v5" />
      <path d="M15 2v5" />
      <path d="M6 7h12v4a6 6 0 0 1-12 0V7z" />
      <path d="M12 17v5" />
    </svg>
  );
}

function GmailIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 48 48" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path fill="#4caf50" d="M45 16.2l-5 2.75-5 4.75V40h7a3 3 0 0 0 3-3V16.2z" />
      <path fill="#1e88e5" d="M3 16.2l3.61 1.71L13 23.7V40H6a3 3 0 0 1-3-3V16.2z" />
      <polygon fill="#e53935" points="35,11.2 24,19.45 13,11.2 12,17 13,23.7 24,31.95 35,23.7 36,17" />
      <path fill="#c62828" d="M3 12.3v3.9l10 7.5V11.2L9.88 8.86A4.03 4.03 0 0 0 3 12.3z" />
      <path fill="#fbc02d" d="M45 12.3v3.9l-10 7.5V11.2l3.12-2.34A4.03 4.03 0 0 1 45 12.3z" />
    </svg>
  );
}

function GithubIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="#18181b" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

function ChatBubbleIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#6b6b70" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  );
}

/** Wide, organized search modal covering My Assistant, Connectors, and all chats with zero clipping. */
export function SearchWorkspaceModal({
  open,
  onClose,
  items,
  assistantLabel,
  onSelectAssistant,
  onSelectConnectors,
  onSelectThread,
}: SearchWorkspaceModalProps) {
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setActiveIdx(0);
    const id = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(id);
  }, [open]);

  const trimmed = query.trim().toLowerCase();

  const workspaceEntries = useMemo<QuickEntry[]>(() => {
    const all: QuickEntry[] = [
      {
        id: "quick:assistant",
        title: assistantLabel,
        subtitle: "Personal assistant conversation",
        keywords: `${assistantLabel.toLowerCase()} my assistant personal ai helper chat`,
        badge: "Assistant",
        icon: <SparkleIcon />,
        onSelect: () => {
          onClose();
          onSelectAssistant();
        },
      },
      {
        id: "quick:connectors",
        title: "Connectors",
        subtitle: "Manage Gmail, Calendar, and GitHub connections",
        keywords: "connectors integrations apps accounts settings oauth",
        badge: "Page",
        icon: <PlugIcon />,
        onSelect: () => {
          onClose();
          onSelectConnectors();
        },
      },
      {
        id: "quick:gmail",
        title: "Gmail & Calendar",
        subtitle: "Email read, send drafts, and calendar access",
        keywords: "gmail calendar google email mail connector integration",
        badge: "Connector",
        icon: <GmailIcon />,
        onSelect: () => {
          onClose();
          onSelectConnectors("gmail");
        },
      },
      {
        id: "quick:github",
        title: "GitHub",
        subtitle: "Repositories, pull requests, and reviews",
        keywords: "github git pr pull request repo connector integration",
        badge: "Connector",
        icon: <GithubIcon />,
        onSelect: () => {
          onClose();
          onSelectConnectors("github");
        },
      },
    ];

    if (!trimmed) {
      return all.slice(0, 2);
    }
    return all.filter(
      (entry) =>
        entry.title.toLowerCase().includes(trimmed) ||
        entry.subtitle.toLowerCase().includes(trimmed) ||
        entry.keywords.includes(trimmed),
    );
  }, [assistantLabel, onClose, onSelectAssistant, onSelectConnectors, trimmed]);

  const matchingChats = useMemo(() => {
    const chats = items.filter((item) => item.id !== ASSISTANT_ITEM_ID);
    if (!trimmed) return chats;
    return chats.filter(
      (item) =>
        (item.subject ?? "").toLowerCase().includes(trimmed) ||
        item.sender.toLowerCase().includes(trimmed) ||
        item.slug.toLowerCase().includes(trimmed) ||
        item.messages.some((m) => m.content.toLowerCase().includes(trimmed)),
    );
  }, [items, trimmed]);

  const totalCount = workspaceEntries.length + matchingChats.length;
  const safeActiveIdx = totalCount > 0 ? Math.min(activeIdx, totalCount - 1) : 0;

  if (!open) return null;

  const selectAtIndex = (index: number) => {
    if (index < workspaceEntries.length) {
      workspaceEntries[index]?.onSelect();
      return;
    }
    const chat = matchingChats[index - workspaceEntries.length];
    if (chat) {
      onClose();
      onSelectThread(chat.id);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Search chats, assistant, and connectors"
      className="oui-fade-in"
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 80,
        background: "rgba(244, 244, 243, 0.56)",
        backdropFilter: "blur(8px)",
        WebkitBackdropFilter: "blur(8px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
      }}
    >
      <div
        className="oui-modal-pop"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(92vw, 740px)",
          maxHeight: "min(78vh, 600px)",
          background: "#ffffff",
          borderRadius: 22,
          boxShadow: "0 24px 64px rgba(15, 23, 42, 0.14), 0 2px 8px rgba(15, 23, 42, 0.05)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {/* Search Input Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "15px 20px",
            borderBottom: "1px solid #f0f0ef",
            flexShrink: 0,
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6b6b70" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
            <circle cx="11" cy="11" r="7.5" />
            <path d="m20.5 20.5-3.8-3.8" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIdx((i) => (totalCount > 0 ? (i + 1) % totalCount : 0));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIdx((i) =>
                  totalCount > 0 ? (i - 1 + totalCount) % totalCount : 0,
                );
              } else if (e.key === "Enter" && totalCount > 0) {
                e.preventDefault();
                selectAtIndex(safeActiveIdx);
              } else if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              }
            }}
            placeholder="Search chats, My Assistant, or Connectors..."
            style={{
              flex: 1,
              minWidth: 0,
              border: "none",
              outline: "none",
              background: "transparent",
              fontSize: 14.5,
              fontWeight: 500,
              color: "#111111",
            }}
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setActiveIdx(0);
                inputRef.current?.focus();
              }}
              style={{
                border: "none",
                background: "#f4f4f5",
                color: "#52525b",
                borderRadius: 9999,
                padding: "3px 9px",
                fontSize: 11.5,
                fontWeight: 500,
                cursor: "pointer",
                flexShrink: 0,
              }}
            >
              Clear
            </button>
          )}
          <button
            type="button"
            aria-label="Close search"
            onClick={onClose}
            style={{
              width: 28,
              height: 28,
              borderRadius: 9999,
              border: "none",
              background: "transparent",
              color: "#52525b",
              cursor: "pointer",
              fontSize: 17,
              lineHeight: 1,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            ×
          </button>
        </div>

        {/* Organized Scrollable Results */}
        <div
          style={{
            padding: "12px 14px 16px",
            overflowY: "auto",
            overflowX: "hidden",
            flex: 1,
            display: "grid",
            gap: 14,
            alignContent: "start",
          }}
        >
          {workspaceEntries.length > 0 && (
            <div style={{ display: "grid", gap: 3, minWidth: 0 }}>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 500,
                  color: "#8e8e93",
                  padding: "0 12px 4px",
                }}
              >
                Workspace
              </div>
              {workspaceEntries.map((entry, idx) => {
                const highlighted = idx === safeActiveIdx;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={entry.onSelect}
                    style={{
                      width: "100%",
                      minWidth: 0,
                      border: "none",
                      background: highlighted ? "#f0f0f2" : "transparent",
                      borderRadius: 12,
                      padding: "9px 14px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 14,
                      cursor: "pointer",
                      textAlign: "left",
                      overflow: "hidden",
                    }}
                  >
                    <span
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 11,
                        minWidth: 0,
                        flex: 1,
                        overflow: "hidden",
                      }}
                    >
                      {entry.icon}
                      <span
                        style={{
                          fontSize: 13.5,
                          fontWeight: 500,
                          color: "#111111",
                          whiteSpace: "nowrap",
                          flexShrink: 0,
                        }}
                      >
                        {entry.title}
                      </span>
                      <span
                        style={{
                          fontSize: 12.5,
                          color: "#71717a",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          minWidth: 0,
                        }}
                      >
                        {entry.subtitle}
                      </span>
                    </span>
                    {entry.badge && (
                      <span
                        style={{
                          flexShrink: 0,
                          fontSize: 11,
                          fontWeight: 500,
                          color: "#6b7280",
                          background: highlighted ? "#e4e4e7" : "#f4f4f5",
                          borderRadius: 9999,
                          padding: "2px 8px",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {entry.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {matchingChats.length > 0 && (
            <div style={{ display: "grid", gap: 3, minWidth: 0 }}>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 500,
                  color: "#8e8e93",
                  padding: "0 12px 4px",
                }}
              >
                {trimmed ? "Chats" : "Recent Chats"}
              </div>
              {matchingChats.map((item, chatIdx) => {
                const flatIdx = workspaceEntries.length + chatIdx;
                const highlighted = flatIdx === safeActiveIdx;
                const isSample = SEEDED_INBOX_ITEMS.some((seed) => seed.id === item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => setActiveIdx(flatIdx)}
                    onClick={() => {
                      onClose();
                      onSelectThread(item.id);
                    }}
                    style={{
                      width: "100%",
                      minWidth: 0,
                      border: "none",
                      background: highlighted ? "#f0f0f2" : "transparent",
                      borderRadius: 12,
                      padding: "9px 14px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 16,
                      cursor: "pointer",
                      textAlign: "left",
                      overflow: "hidden",
                    }}
                  >
                    <span
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 11,
                        minWidth: 0,
                        flex: 1,
                        overflow: "hidden",
                      }}
                    >
                      <ChatBubbleIcon />
                      <span
                        style={{
                          fontSize: 13.5,
                          fontWeight: 500,
                          color: "#111111",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          minWidth: 0,
                        }}
                      >
                        {item.subject || item.slug}
                      </span>
                      {isSample && (
                        <span
                          title="Sample conversation, not real account data"
                          style={{
                            flexShrink: 0,
                            fontSize: 10.5,
                            color: "#71717a",
                            background: highlighted ? "#e4e4e7" : "#f4f4f5",
                            borderRadius: 9999,
                            padding: "1px 7px",
                            lineHeight: "16px",
                            whiteSpace: "nowrap",
                          }}
                        >
                          Sample
                        </span>
                      )}
                      {item.status === "archived" && (
                        <span
                          style={{
                            flexShrink: 0,
                            fontSize: 10.5,
                            color: "#a1a1aa",
                            whiteSpace: "nowrap",
                          }}
                        >
                          Archived
                        </span>
                      )}
                    </span>
                    <span
                      style={{
                        fontSize: 12,
                        color: "#8e8e93",
                        flexShrink: 0,
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.timestamp}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {totalCount === 0 && (
            <div style={{ padding: "28px 12px", textAlign: "center", fontSize: 13.5, color: "#8e8e93" }}>
              No matching chats, assistant shortcuts, or connectors
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

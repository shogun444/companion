"use client";

// "Received N emails" footer line under a Gmail summary turn. Opens a compact
// popover listing the source emails (metadata only). Email values are
// untrusted and rendered only as React text nodes.

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { GmailSource } from "@/lib/gmail/summary-context";

export interface GmailSourcesPopoverProps {
  sources: GmailSource[];
  /** Called with the row's source and its index within `sources`. */
  onOpen: (source: GmailSource, index: number) => void;
  /** Trigger and heading text; defaults to "Received N emails". */
  label?: string;
}

const OPEN_DELAY_MS = 150;
const CLOSE_DELAY_MS = 250;

function EnvelopeIcon({ size = 14 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <path d="m4 7 8 6 8-6" />
    </svg>
  );
}

/** Splits "Name <email>" into its parts; a bare address yields an empty name. */
export function splitSender(from: string): { name: string; email: string } {
  const value = (from ?? "").trim();
  const match = /^(.*?)\s*<([^<>]+)>$/.exec(value);
  if (match) {
    const name = match[1].replace(/^"(.*)"$/, "$1").trim();
    return { name, email: match[2].trim() };
  }
  return { name: "", email: value };
}

/** Today → "3:04 PM"; otherwise "Mar 4, 3:04 PM". Empty for unknown dates. */
export function formatShortReceived(iso: string, now: Date = new Date()): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return time;
  const day = d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return `${day}, ${time}`;
}

const triggerStyle = (open: boolean): CSSProperties => ({
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  border: "none",
  background: open ? "rgba(17, 17, 17, 0.05)" : "transparent",
  color: "#6b6b70",
  fontSize: 12.5,
  fontWeight: 550,
  padding: "4px 8px",
  borderRadius: 9999,
  cursor: "pointer",
  lineHeight: 1.3,
});

const popoverStyle: CSSProperties = {
  position: "absolute",
  left: 0,
  top: "calc(100% + 6px)",
  zIndex: 60,
  width: "min(360px, calc(100vw - 32px))",
  background: "#ffffff",
  border: "1px solid rgba(17, 17, 17, 0.08)",
  borderRadius: 16,
  boxShadow: "0 14px 36px rgba(0, 0, 0, 0.14)",
  padding: 6,
  display: "grid",
  gap: 2,
};

const ellipsis: CSSProperties = {
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  minWidth: 0,
};

export function GmailSourcesPopover({ sources, onOpen, label: labelProp }: GmailSourcesPopoverProps) {
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState<number | null>(null);
  const popoverId = useId();
  const headingId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const schedule = useCallback(
    (next: boolean, delay: number) => {
      clearTimer();
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setOpen(next);
      }, delay);
    },
    [clearTimer],
  );

  useEffect(() => clearTimer, [clearTimer]);

  // Escape closes and returns focus; pointer down outside closes.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      clearTimer();
      setOpen(false);
      triggerRef.current?.focus();
    };
    const onPointerDown = (event: PointerEvent) => {
      const root = rootRef.current;
      if (root && event.target instanceof Node && !root.contains(event.target)) {
        clearTimer();
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open, clearTimer]);

  const onPointerEnter = (event: ReactPointerEvent) => {
    if (event.pointerType !== "mouse") return;
    schedule(true, open ? 0 : OPEN_DELAY_MS);
  };
  const onPointerLeave = (event: ReactPointerEvent) => {
    if (event.pointerType !== "mouse") return;
    schedule(false, CLOSE_DELAY_MS);
  };

  const focusRow = (index: number) => {
    const rows = rowRefs.current.filter((r): r is HTMLButtonElement => r !== null);
    if (rows.length === 0) return;
    const i = (index + rows.length) % rows.length;
    rows[i].focus();
  };

  const onTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      clearTimer();
      setOpen(true);
      window.requestAnimationFrame(() => focusRow(0));
    }
  };

  const onRowKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusRow(index + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusRow(index - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusRow(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusRow(sources.length - 1);
    }
  };

  const n = sources.length;
  if (n === 0) return null;
  const label = labelProp || `Received ${n} ${n === 1 ? "email" : "emails"}`;
  const now = new Date();

  return (
    <div
      ref={rootRef}
      data-gmail-popover=""
      style={{ position: "relative", display: "inline-block", paddingLeft: 2 }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <button
        ref={triggerRef}
        type="button"
        data-gmail-popover-trigger=""
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={popoverId}
        onClick={() => {
          clearTimer();
          setOpen((v) => !v);
        }}
        onKeyDown={onTriggerKeyDown}
        style={triggerStyle(open)}
      >
        <EnvelopeIcon />
        <span>{label}</span>
      </button>

      {open && (
        <div
          id={popoverId}
          role="dialog"
          aria-labelledby={headingId}
          className="oui-fade-in"
          style={popoverStyle}
        >
          <div
            id={headingId}
            style={{ fontSize: 12, fontWeight: 600, color: "#6b6b70", padding: "6px 10px 4px" }}
          >
            {label}
          </div>
          {sources.map((source, index) => {
            const sender = splitSender(source.from);
            const when = formatShortReceived(source.date, now);
            return (
              <button
                key={`${source.messageId || source.threadId}-${index}`}
                ref={(el) => {
                  rowRefs.current[index] = el;
                }}
                type="button"
                onKeyDown={(event) => onRowKeyDown(event, index)}
                onClick={() => {
                  clearTimer();
                  // The row unmounts when the popover closes; move focus to the
                  // trigger first so the drawer can return focus to it.
                  triggerRef.current?.focus({ preventScroll: true });
                  setOpen(false);
                  onOpen(source, index);
                }}
                onMouseEnter={() => setHovered(index)}
                onMouseLeave={() => setHovered((h) => (h === index ? null : h))}
                className="oui-row"
                style={{
                  display: "grid",
                  gridTemplateColumns: "auto minmax(0, 1fr) auto",
                  alignItems: "center",
                  gap: 10,
                  width: "100%",
                  border: "none",
                  background: hovered === index ? "rgba(15, 23, 42, 0.05)" : "transparent",
                  transition: "background-color 140ms ease",
                  borderRadius: 10,
                  padding: "7px 10px",
                  textAlign: "left",
                  cursor: "pointer",
                  color: "#111111",
                }}
              >
                <span style={{ color: "#98989e", display: "inline-flex" }}>
                  <EnvelopeIcon size={15} />
                </span>
                <span style={{ display: "grid", gap: 1, minWidth: 0 }}>
                  <span style={{ ...ellipsis, fontSize: 13, fontWeight: 600 }}>
                    {sender.name || sender.email || "Unknown sender"}
                  </span>
                  <span style={{ ...ellipsis, fontSize: 12.5, color: "#6b6b70" }}>
                    {source.subject || "(no subject)"}
                  </span>
                </span>
                <span style={{ fontSize: 11.5, color: "#98989e", whiteSpace: "nowrap" }}>{when}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default GmailSourcesPopover;

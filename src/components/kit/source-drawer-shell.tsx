"use client";

// Generic right-side drawer used to show one source (an email, a PR, a
// document page). Extracted from the Gmail email drawer. Non-modal: the chat
// stays usable and is never scrolled by opening or closing the drawer.

import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { color } from "./tokens";

export interface SourceDrawerNav {
  index: number;
  total: number;
  onPrev: () => void;
  onNext: () => void;
  prevLabel?: string;
  nextLabel?: string;
}

export interface SourceDrawerShellProps {
  open: boolean;
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  headerActions?: ReactNode;
  nav?: SourceDrawerNav;
  children?: ReactNode;
  footer?: ReactNode;
  ariaLabel?: string;
  /** Accessible name of the close button. Defaults to "Close". */
  closeLabel?: string;
  /** Changing this scrolls the body back to the top (navigation resets too). */
  contentKey?: string;
}

const NARROW_QUERY = "(max-width: 719px)";
const POPOVER_SELECTOR = "[data-gmail-popover], [data-source-popover]";
const TRIGGER_SELECTOR = "[data-gmail-popover-trigger], [data-source-popover-trigger]";

function subscribeNarrow(callback: () => void): () => void {
  const mql = window.matchMedia(NARROW_QUERY);
  mql.addEventListener("change", callback);
  return () => mql.removeEventListener("change", callback);
}

export function useNarrowViewport(): boolean {
  return useSyncExternalStore(
    subscribeNarrow,
    () => window.matchMedia(NARROW_QUERY).matches,
    () => false,
  );
}

const mutedStyle: CSSProperties = { fontSize: 12, color: color.muted, lineHeight: 1.5 };

export function DrawerIconButton({
  label,
  title,
  disabled,
  onClick,
  children,
}: {
  label: string;
  title?: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  const [hover, setHover] = useState(false);
  return (
    <button
      type="button"
      aria-label={label}
      title={title ?? label}
      disabled={disabled}
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      className="oui-press"
      style={{
        width: 32,
        height: 32,
        flexShrink: 0,
        borderRadius: 9999,
        border: "none",
        background: hover && !disabled ? "rgba(17, 17, 17, 0.07)" : "transparent",
        color: disabled ? "#c4c4c8" : "#3f3f46",
        cursor: disabled ? "default" : "pointer",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        transition: "background-color 140ms ease, transform 80ms ease",
      }}
    >
      {children}
    </button>
  );
}

function Chevron({ dir }: { dir: "left" | "right" }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={dir === "left" ? "m15 18-6-6 6-6" : "m9 18 6-6-6-6"} />
    </svg>
  );
}

export function SourceDrawerShell({
  open,
  title,
  subtitle,
  onClose,
  headerActions,
  nav,
  children,
  footer,
  ariaLabel,
  closeLabel = "Close",
  contentKey,
}: SourceDrawerShellProps) {
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const narrow = useNarrowViewport();

  const onCloseLatest = useRef(onClose);
  useEffect(() => {
    onCloseLatest.current = onClose;
  }, [onClose]);

  // Scroll back to the top whenever a different source is shown.
  const scrollKey = open ? `${nav?.index ?? ""}:${contentKey ?? ""}` : "";
  useEffect(() => {
    if (scrollKey && scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [scrollKey]);

  // Open/close lifecycle: remember the opener, focus the heading, and on close
  // restore focus without scrolling the chat.
  useEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    openerRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
    headingRef.current?.focus({ preventScroll: true });
    return () => {
      let target = openerRef.current;
      if (!target || !target.isConnected) {
        const triggers = document.querySelectorAll<HTMLElement>(TRIGGER_SELECTOR);
        target = triggers.length > 0 ? triggers[triggers.length - 1] : null;
      }
      openerRef.current = null;
      target?.focus({ preventScroll: true });
    };
  }, [open]);

  // Escape and outside pointerdown close. Clicks inside the drawer or a
  // sources popover are ignored.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (document.querySelector("[data-gmail-share-confirmation]")) return;
      event.preventDefault();
      onCloseLatest.current();
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest("[data-gmail-share-confirmation]")) return;
      if (asideRef.current?.contains(target)) return;
      if (target.closest(POPOVER_SELECTOR)) return;
      onCloseLatest.current();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  if (!open) return null;

  const showNav = nav !== undefined && nav.total > 1;

  return (
    <aside
      ref={asideRef}
      role="dialog"
      aria-modal="false"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabel ? undefined : headingId}
      className="slide-panel-right"
      style={{
        position: "fixed",
        top: 0,
        right: 0,
        bottom: 0,
        zIndex: 70,
        width: narrow ? "100vw" : "min(480px, 100vw)",
        height: "100dvh",
        background: "#ffffff",
        borderLeft: narrow ? "none" : "1px solid rgba(17, 17, 17, 0.08)",
        boxShadow: narrow ? "none" : "-18px 0 48px rgba(15, 23, 42, 0.08)",
        display: "flex",
        flexDirection: "column",
        color: "#111111",
      }}
    >
      <header
        style={{
          position: "sticky",
          top: 0,
          background: "#ffffff",
          padding: "14px 12px 12px 20px",
          borderBottom: `1px solid ${color.divider}`,
          display: "flex",
          alignItems: "flex-start",
          gap: 8,
        }}
      >
        <div style={{ flex: 1, minWidth: 0, display: "grid", gap: 4 }}>
          <h2
            id={headingId}
            ref={headingRef}
            tabIndex={-1}
            style={{
              margin: 0,
              fontSize: 16.5,
              fontWeight: 650,
              letterSpacing: "-0.015em",
              lineHeight: 1.35,
              overflowWrap: "anywhere",
              outline: "none",
            }}
          >
            {title}
          </h2>
          {subtitle && (
            <div style={{ ...mutedStyle, display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>{subtitle}</div>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 2, flexShrink: 0 }}>
          {showNav && (
            <>
              <DrawerIconButton label={nav.prevLabel ?? "Previous"} disabled={nav.index <= 0} onClick={nav.onPrev}>
                <Chevron dir="left" />
              </DrawerIconButton>
              <span style={{ ...mutedStyle, whiteSpace: "nowrap", minWidth: 40, textAlign: "center" }}>
                {nav.index + 1} of {nav.total}
              </span>
              <DrawerIconButton
                label={nav.nextLabel ?? "Next"}
                disabled={nav.index >= nav.total - 1}
                onClick={nav.onNext}
              >
                <Chevron dir="right" />
              </DrawerIconButton>
            </>
          )}
          {headerActions}
          <DrawerIconButton label={closeLabel} title="Close" onClick={onClose}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </DrawerIconButton>
        </div>
      </header>

      <div
        ref={scrollRef}
        style={{
          flex: 1,
          overflowY: "auto",
          overscrollBehavior: "contain",
          padding: "16px 20px 24px",
          display: "grid",
          alignContent: "start",
          gap: 14,
        }}
      >
        {children}
      </div>

      {footer && (
        <div
          style={{
            padding: "12px 20px 16px",
            borderTop: `1px solid ${color.divider}`,
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-end",
            gap: 12,
          }}
        >
          {footer}
        </div>
      )}
    </aside>
  );
}

export default SourceDrawerShell;

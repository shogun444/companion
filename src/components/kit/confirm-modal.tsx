"use client";

import { useEffect, useId, useRef, type CSSProperties } from "react";

export interface ConfirmActionModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "primary";
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  onDismiss?: () => void;
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const backdropStyle: CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 1000,
  background: "rgba(255, 255, 255, 0.76)",
  backdropFilter: "blur(6px)",
  WebkitBackdropFilter: "blur(6px)",
  display: "grid",
  placeItems: "center",
  padding: 20,
};

const cardStyle: CSSProperties = {
  width: "100%",
  maxWidth: 420,
  background: "#ffffff",
  color: "#111827",
  border: "none",
  borderRadius: 22,
  boxShadow: "0 20px 60px -12px rgba(15, 23, 42, 0.16), 0 4px 16px rgba(15, 23, 42, 0.06)",
  padding: "24px 26px",
  display: "grid",
  gap: 12,
};

export function ConfirmActionModal({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "danger",
  busy = false,
  onConfirm,
  onCancel,
  onDismiss = onCancel,
}: ConfirmActionModalProps) {
  const titleId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const onCancelRef = useRef(onDismiss);
  const busyRef = useRef(busy);

  useEffect(() => {
    onCancelRef.current = onDismiss;
    busyRef.current = busy;
  }, [onDismiss, busy]);

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelRef.current?.focus();
    return () => {
      if (prev && prev.isConnected) prev.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!busyRef.current) onCancelRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const root = dialogRef.current;
      if (!root) return;
      const focusable = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (!root.contains(active)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="oui-fade-in"
      style={backdropStyle}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onDismiss();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="oui-modal-pop"
        style={cardStyle}
      >
        <h2
          id={titleId}
          style={{
            margin: 0,
            fontSize: 21,
            fontWeight: 700,
            letterSpacing: "-0.025em",
            lineHeight: 1.25,
            color: "#111827",
          }}
        >
          {title}
        </h2>
        <p
          id={descId}
          style={{
            margin: 0,
            fontSize: 14,
            lineHeight: 1.55,
            color: "#6b7280",
          }}
        >
          {description}
        </p>
        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            alignItems: "center",
            gap: 10,
            marginTop: 8,
          }}
        >
          <button
            ref={cancelRef}
            type="button"
            disabled={busy}
            className="oui-press"
            onClick={onCancel}
            style={{
              padding: "10px 20px",
              borderRadius: 9999,
              border: "none",
              background: "#f4f4f5",
              color: "#18181b",
              fontSize: 13.5,
              fontWeight: 600,
              cursor: busy ? "not-allowed" : "pointer",
              opacity: busy ? 0.58 : 1,
            }}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            aria-busy={busy}
            className="oui-press"
            onClick={() => {
              if (!busy) onConfirm();
            }}
            style={{
              padding: "10px 20px",
              borderRadius: 9999,
              border: "none",
              background: tone === "danger" ? "#e11d48" : "#18181b",
              color: "#ffffff",
              fontSize: 13.5,
              fontWeight: 600,
              cursor: busy ? "not-allowed" : "pointer",
              opacity: busy ? 0.65 : 1,
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

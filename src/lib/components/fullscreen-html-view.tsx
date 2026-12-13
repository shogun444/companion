"use client";

import {
  useCallback,
  useEffect,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

export interface FullscreenHtmlViewProps
  extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  title?: string;
  height?: number;
  children?: ReactNode;
}

export function FullscreenHtmlView({
  title,
  height,
  children,
  style,
  ...rest
}: FullscreenHtmlViewProps) {
  const [expanded, setExpanded] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const exit = useCallback(() => setExpanded(false), []);

  useEffect(() => {
    if (!expanded) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setExpanded(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [expanded]);

  const inlineMinHeight = Math.max(height ?? 540, 540);

  const toolbar = (isFs: boolean) => (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        padding: isFs ? "10px 18px" : "10px 14px",
        background: isFs ? "#11141c" : "#fafaf9",
        borderBottom: isFs
          ? "1px solid rgba(255, 255, 255, 0.08)"
          : "1px solid #efefed",
        flexShrink: 0,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
        <span
          style={{
            width: 8,
            height: 8,
            borderRadius: 9999,
            background: isFs ? "#22c55e" : "#007aff",
            flexShrink: 0,
          }}
        />
        <span
          style={{
            fontSize: 12.5,
            fontWeight: 600,
            color: isFs ? "#f4f4f5" : "#111111",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {title?.trim() || "Interactive Canvas"}
        </span>
      </div>

      <button
        type="button"
        onClick={() => (isFs ? exit() : setExpanded(true))}
        aria-pressed={isFs}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          padding: "5px 12px",
          borderRadius: 9999,
          border: isFs
            ? "1px solid rgba(255, 255, 255, 0.14)"
            : "1px solid rgba(17, 17, 17, 0.08)",
          background: isFs ? "rgba(255, 255, 255, 0.1)" : "#ffffff",
          color: isFs ? "#ffffff" : "#111111",
          fontSize: 12,
          fontWeight: 600,
          cursor: "pointer",
          flexShrink: 0,
        }}
      >
        {isFs ? (
          <>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3" />
            </svg>
            Exit Fullscreen (Esc)
          </>
        ) : (
          <>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
            </svg>
            Fullscreen
          </>
        )}
      </button>
    </div>
  );

  const inlineStyle: CSSProperties = {
    position: "relative",
    width: "100%",
    minHeight: inlineMinHeight,
    borderRadius: 22,
    border: "1px solid rgba(15, 23, 42, 0.06)",
    background: "#ffffff",
    boxShadow: "0 10px 30px rgba(15, 23, 42, 0.05)",
    overflow: "hidden",
    display: "flex",
    flexDirection: "column",
    ...style,
  };

  const fullscreenOverlay = (
    <div
      className="slide-stage-enter"
      data-fullscreen="true"
      role="dialog"
      aria-modal="true"
      aria-label={title || "Interactive Canvas"}
      style={{
        position: "fixed",
        inset: 0,
        width: "100vw",
        height: "100dvh",
        zIndex: 99999,
        display: "flex",
        flexDirection: "column",
        background: "#0b0d12",
      }}
    >
      {toolbar(true)}
      <div
        className="oui-fullscreen-body"
        style={{
          flex: 1,
          minHeight: 0,
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {children}
      </div>
    </div>
  );

  if (expanded && mounted && typeof document !== "undefined") {
    return (
      <>
        <div
          style={{
            ...inlineStyle,
            alignItems: "center",
            justifyContent: "center",
            minHeight: 160,
            padding: 24,
            color: "#6b6b70",
            fontSize: 13,
          }}
        >
          Expanded in Fullscreen — press Esc to return.
        </div>
        {createPortal(fullscreenOverlay, document.body)}
      </>
    );
  }

  return (
    <div
      className="slide-stage-enter"
      data-fullscreen="false"
      aria-label={title || "Interactive Canvas"}
      style={inlineStyle}
      {...rest}
    >
      {toolbar(false)}
      <div
        style={{
          flex: 1,
          minHeight: inlineMinHeight,
          width: "100%",
          display: "flex",
          flexDirection: "column",
        }}
      >
        {children}
      </div>
    </div>
  );
}

"use client";

import React, { useEffect, useState } from "react";

export type DynamicIslandMode =
  | "idle"
  | "ring"
  | "timer"
  | "record"
  | "music"
  | "airdrop"
  | "airdropMini"
  | "lowBattery"
  | "phone"
  | "findmy"
  | "screenRecord";

const MODES: DynamicIslandMode[] = [
  "idle",
  "ring",
  "timer",
  "record",
  "music",
  "airdrop",
  "airdropMini",
  "lowBattery",
  "phone",
  "findmy",
  "screenRecord",
];

export interface DynamicIslandCardProps {
  initialMode?: DynamicIslandMode;
  title?: string;
}

export function DynamicIslandCard({
  initialMode = "music",
  title = "iOS Dynamic Island",
}: DynamicIslandCardProps) {
  const [mode, setMode] = useState<DynamicIslandMode>(
    MODES.includes(initialMode) ? initialMode : "idle",
  );
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [timerSec, setTimerSec] = useState(142);

  useEffect(() => {
    if (mode !== "timer") return;
    const id = window.setInterval(() => {
      setTimerSec((s) => (s > 0 ? s - 1 : 142));
    }, 1000);
    return () => window.clearInterval(id);
  }, [mode]);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isFullscreen]);

  const mins = String(Math.floor(timerSec / 60)).padStart(2, "0");
  const secs = String(timerSec % 60).padStart(2, "0");

  const islandDims = (() => {
    switch (mode) {
      case "idle":
        return { width: 122, height: 34, radius: 9999 };
      case "airdropMini":
      case "lowBattery":
        return { width: 196, height: 36, radius: 9999 };
      case "ring":
      case "record":
      case "screenRecord":
        return { width: 226, height: 38, radius: 9999 };
      case "timer":
      case "phone":
      case "findmy":
        return { width: 292, height: 68, radius: 28 };
      case "music":
      case "airdrop":
        return { width: 326, height: 78, radius: 30 };
    }
  })();

  return (
    <div
      style={
        isFullscreen
          ? {
              position: "fixed",
              inset: 0,
              zIndex: 70,
              background: "#f8f8f9",
              display: "flex",
              flexDirection: "column",
              padding: 20,
              fontFamily:
                "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Inter', sans-serif",
            }
          : {
              position: "relative",
              width: "100%",
              minHeight: 340,
              borderRadius: 22,
              background: "#f9f9fa",
              padding: 18,
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              overflow: "hidden",
              fontFamily:
                "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Inter', sans-serif",
            }
      }
    >
      {/* Top iOS Floating Controls */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
        }}
      >
        <div
          style={{
            height: 32,
            padding: "0 11px",
            borderRadius: 10,
            background: "#ffffff",
            boxShadow: "0 2px 10px rgba(0,0,0,0.05)",
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            fontSize: 12,
            fontWeight: 600,
            color: "#111111",
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="4" />
            <path d="M9 3v18" />
          </svg>
          <span>{title}</span>
        </div>

        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 2,
            background: "#ffffff",
            borderRadius: 9999,
            padding: 3,
            boxShadow: "0 2px 10px rgba(0,0,0,0.05)",
          }}
        >
          <button
            type="button"
            title="Reset to idle"
            onClick={() => setMode("idle")}
            style={{
              width: 28,
              height: 28,
              borderRadius: 9999,
              border: "none",
              background: "transparent",
              color: "#52525b",
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 3v6h-6" />
            </svg>
          </button>
          <button
            type="button"
            title={isFullscreen ? "Exit Fullscreen (Esc)" : "Fullscreen"}
            onClick={() => setIsFullscreen((v) => !v)}
            style={{
              width: 28,
              height: 28,
              borderRadius: 9999,
              border: "none",
              background: isFullscreen ? "#111111" : "transparent",
              color: isFullscreen ? "#ffffff" : "#52525b",
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
            </svg>
          </button>
        </div>
      </div>

      {/* Center Dynamic Island + Floating Options Card */}
      <div
        style={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 18,
          flexWrap: "wrap",
          padding: "20px 6px 8px",
        }}
      >
        {/* Interactive Dynamic Island Stage */}
        <div
          style={{
            flex: "1 1 280px",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 14,
          }}
        >
          <div
            style={{
              width: islandDims.width,
              height: islandDims.height,
              borderRadius: islandDims.radius,
              background: "#09090b",
              color: "#ffffff",
              boxShadow: "0 16px 38px rgba(0, 0, 0, 0.18)",
              padding: islandDims.height > 44 ? "10px 14px" : "0 13px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              transition: "all 0.32s cubic-bezier(0.22, 1, 0.36, 1)",
              overflow: "hidden",
            }}
          >
            {mode === "idle" && (
              <div style={{ width: "100%", display: "flex", justifyContent: "flex-end" }}>
                <span style={{ width: 10, height: 10, borderRadius: 9999, background: "#1e293b", border: "1px solid #334155" }} />
              </div>
            )}

            {mode === "ring" && (
              <>
                <span style={{ fontSize: 13 }}>🔔</span>
                <span style={{ fontSize: 12.5, fontWeight: 600 }}>Ring Mode</span>
                <span style={{ fontSize: 11, color: "#4ade80", fontWeight: 600 }}>On</span>
              </>
            )}

            {mode === "timer" && (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                  <div style={{ width: 32, height: 32, borderRadius: 9999, background: "rgba(251, 146, 60, 0.2)", color: "#fb923c", display: "grid", placeItems: "center", fontSize: 14 }}>
                    ⏱
                  </div>
                  <div>
                    <div style={{ fontSize: 11, color: "#a1a1aa", fontWeight: 500 }}>Timer</div>
                    <div style={{ fontSize: 17, fontWeight: 700, color: "#fb923c", fontVariantNumeric: "tabular-nums" }}>
                      {mins}:{secs}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMode("idle")}
                  style={{ border: "none", width: 28, height: 28, borderRadius: 9999, background: "rgba(255,255,255,0.14)", color: "#fff", cursor: "pointer", fontSize: 12 }}
                >
                  ✕
                </button>
              </>
            )}

            {(mode === "record" || mode === "screenRecord") && (
              <>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600 }}>
                  <span style={{ width: 9, height: 9, borderRadius: 9999, background: "#ef4444" }} />
                  {mode === "screenRecord" ? "Screen Recording" : "Voice Memo"}
                </span>
                <span style={{ fontSize: 11.5, color: "#fca5a5", fontVariantNumeric: "tabular-nums" }}>0:18</span>
              </>
            )}

            {mode === "music" && (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                  <div
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 12,
                      background: "linear-gradient(135deg, #6366f1, #ec4899, #f59e0b)",
                      flexShrink: 0,
                    }}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      Midnight City
                    </div>
                    <div style={{ fontSize: 11.5, color: "#a1a1aa" }}>M83 · Now Playing</div>
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 3 }}>
                  {[12, 20, 15, 22, 11].map((h, i) => (
                    <span key={i} style={{ width: 2.5, height: h, borderRadius: 99, background: "#c084fc" }} />
                  ))}
                </div>
              </>
            )}

            {mode === "airdrop" && (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <div style={{ width: 40, height: 40, borderRadius: 9999, background: "rgba(59, 130, 246, 0.22)", color: "#60a5fa", display: "grid", placeItems: "center", fontSize: 17 }}>
                    ⌁
                  </div>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>AirDrop from Sarah</div>
                    <div style={{ fontSize: 11.5, color: "#93c5fd" }}>IMG_2048.png · Sent</div>
                  </div>
                </div>
                <span style={{ fontSize: 12, fontWeight: 700, color: "#60a5fa" }}>✓</span>
              </>
            )}

            {mode === "airdropMini" && (
              <>
                <span style={{ fontSize: 12, color: "#60a5fa", fontWeight: 600 }}>⌁ AirDrop</span>
                <span style={{ fontSize: 11.5, color: "#d4d4d8" }}>Receiving...</span>
              </>
            )}

            {mode === "lowBattery" && (
              <>
                <span style={{ fontSize: 12, fontWeight: 600 }}>Low Battery</span>
                <span style={{ fontSize: 11.5, fontWeight: 700, color: "#ef4444" }}>14%</span>
              </>
            )}

            {mode === "phone" && (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                  <div style={{ width: 34, height: 34, borderRadius: 9999, background: "linear-gradient(135deg, #f43f5e, #fb923c)", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 700 }}>
                    S
                  </div>
                  <div>
                    <div style={{ fontSize: 11, color: "#a1a1aa" }}>iPhone</div>
                    <div style={{ fontSize: 13.5, fontWeight: 600 }}>Sarah</div>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <span style={{ width: 28, height: 28, borderRadius: 9999, background: "#ef4444", display: "grid", placeItems: "center", fontSize: 12 }}>✕</span>
                  <span style={{ width: 28, height: 28, borderRadius: 9999, background: "#22c55e", display: "grid", placeItems: "center", fontSize: 12 }}>✓</span>
                </div>
              </>
            )}

            {mode === "findmy" && (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                  <div style={{ width: 32, height: 32, borderRadius: 9999, background: "rgba(52, 211, 153, 0.2)", color: "#34d399", display: "grid", placeItems: "center", fontSize: 14 }}>
                    ◎
                  </div>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>AirPods Pro</div>
                    <div style={{ fontSize: 11.5, color: "#34d399" }}>0.4 m · Nearby</div>
                  </div>
                </div>
                <span style={{ fontSize: 12, color: "#a1a1aa" }}>›</span>
              </>
            )}
          </div>
          <span style={{ fontSize: 11.5, color: "#8e8e93" }}>
            Active state: <strong style={{ color: "#111111" }}>{mode}</strong>
          </span>
        </div>

        {/* Image 3 Right-Hand Floating Options Panel */}
        <div
          style={{
            width: 236,
            background: "#ffffff",
            border: "1px solid rgba(17, 17, 17, 0.06)",
            borderRadius: 20,
            padding: "12px 12px 14px",
            boxShadow: "0 8px 26px rgba(0, 0, 0, 0.05)",
            display: "grid",
            gap: 10,
            marginLeft: "auto",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              color: "#71717a",
              fontSize: 12,
              fontWeight: 550,
            }}
          >
            <span style={{ letterSpacing: 1.5 }}>⋮⋮</span>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
              <span>Options</span>
              <button
                type="button"
                onClick={() => setMode("idle")}
                title="Reset"
                style={{ border: "none", background: "transparent", color: "#71717a", cursor: "pointer", padding: 0, fontSize: 12 }}
              >
                ↻
              </button>
            </div>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {MODES.map((m) => {
              const active = mode === m;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  style={{
                    border: "none",
                    borderRadius: 9999,
                    padding: "5px 10px",
                    fontSize: 11.5,
                    fontWeight: active ? 600 : 500,
                    cursor: "pointer",
                    background: active ? "#111111" : "#f2f2f4",
                    color: active ? "#ffffff" : "#3a3a3c",
                    flex: m === "screenRecord" ? "1 1 100%" : undefined,
                  }}
                >
                  {m}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

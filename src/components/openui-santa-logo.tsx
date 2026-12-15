"use client";

import React, { type CSSProperties } from "react";
import { OPENUI_LOGO } from "@/lib/starters";

export interface OpenUISantaLogoProps {
  size?: number;
  style?: CSSProperties;
  alt?: string;
}

/**
 * OpenUI dog mascot topped with a proportional Christmas Santa hat.
 * Scales cleanly from 22px sidebar/message icons up to 86px hero display.
 */
export function OpenUISantaLogo({
  size = 28,
  style,
  alt = "OpenUI",
}: OpenUISantaLogoProps) {
  const hatWidth = Math.round(size * 0.64);
  const hatHeight = Math.round(size * 0.52);

  return (
    <div
      style={{
        position: "relative",
        width: size,
        height: size,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        ...style,
      }}
    >
      <img
        src={OPENUI_LOGO}
        alt={alt}
        style={{
          width: size,
          height: size,
          objectFit: "contain",
          display: "block",
          borderRadius: 6,
        }}
      />
      <svg
        width={hatWidth}
        height={hatHeight}
        viewBox="0 0 64 52"
        aria-hidden="true"
        style={{
          position: "absolute",
          top: -Math.round(size * 0.22),
          right: -Math.round(size * 0.04),
          transform: "rotate(14deg)",
          filter: "drop-shadow(0 2px 4px rgba(15, 23, 42, 0.16))",
          pointerEvents: "none",
        }}
      >
        <path
          d="M12 36 C16 14, 34 6, 52 16 C48 20, 44 26, 46 36 Z"
          fill="#dc2626"
          stroke="#111111"
          strokeWidth="2.8"
          strokeLinejoin="round"
        />
        <rect
          x="8"
          y="33"
          width="42"
          height="10"
          rx="5"
          fill="#ffffff"
          stroke="#111111"
          strokeWidth="2.8"
        />
        <circle
          cx="54"
          cy="17"
          r="6.2"
          fill="#ffffff"
          stroke="#111111"
          strokeWidth="2.6"
        />
      </svg>
    </div>
  );
}

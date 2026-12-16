"use client";

import React, { type CSSProperties } from "react";
import { OPENUI_LOGO } from "@/lib/starters";

export interface OpenUISantaLogoProps {
  size?: number;
  style?: CSSProperties;
  alt?: string;
}

/**
 * OpenUI dog mascot topped with a fluffy scalloped-trim red Santa hat
 * matching the official OpenUI seasonal mark (without wordmark by default).
 */
export function OpenUISantaLogo({
  size = 28,
  style,
  alt = "OpenUI",
}: OpenUISantaLogoProps) {
  const hatWidth = Math.round(size * 0.7);
  const hatHeight = Math.round(size * 0.58);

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
        viewBox="0 0 72 60"
        aria-hidden="true"
        style={{
          position: "absolute",
          top: -Math.round(size * 0.25),
          right: -Math.round(size * 0.08),
          transform: "rotate(12deg)",
          filter: "drop-shadow(0 1px 2px rgba(17, 17, 17, 0.14))",
          pointerEvents: "none",
        }}
      >
        <defs>
          <linearGradient id="oui-santa-cap-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#d92b2b" />
            <stop offset="100%" stopColor="#a91919" />
          </linearGradient>
        </defs>
        {/* Curved pointed red Santa cap */}
        <path
          d="M14 38 C16 14, 34 6, 48 12 C56 16, 60 24, 59 32 C54 27, 49 27, 46 34 L14 38 Z"
          fill="url(#oui-santa-cap-grad)"
          stroke="#111111"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
        {/* Fluffy scalloped cloud trim cuff */}
        <path
          d="M11 38 C8 35, 11 30, 16 31 C19 27, 26 27, 30 31 C35 28, 42 29, 46 33 C51 33, 53 38, 49 41 C47 45, 40 45, 35 43 C29 45, 22 44, 17 42 C12 43, 9 41, 11 38 Z"
          fill="#ffffff"
          stroke="#111111"
          strokeWidth="3.1"
          strokeLinejoin="round"
        />
        {/* Pom-pom */}
        <circle
          cx="60"
          cy="34"
          r="6.2"
          fill="#ffffff"
          stroke="#111111"
          strokeWidth="3"
        />
      </svg>
    </div>
  );
}

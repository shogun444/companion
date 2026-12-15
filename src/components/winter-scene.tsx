"use client";

import React from "react";

const SNOWFLAKES = Array.from({ length: 24 }, (_, i) => ({
  left: `${(i * 4.3 + (i % 4) * 2.1) % 98}%`,
  size: 3 + (i % 4) * 1.15,
  duration: `${13 + (i % 7) * 1.9}s`,
  delay: `-${(i * 1.4) % 16}s`,
  opacity: 0.28 + (i % 4) * 0.12,
}));

/**
 * Subtle Z.ai-compatible winter atmosphere: slow-drifting translucent snow particles
 * and a frosted-glass snow horizon anchored cleanly along the bottom edge.
 */
export function WinterScene() {
  return (
    <div
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        pointerEvents: "none",
        zIndex: 0,
      }}
    >
      {/* Slow-drifting translucent white snow particles */}
      {SNOWFLAKES.map((flake, i) => (
        <span
          key={i}
          className="oui-snowflake"
          style={{
            left: flake.left,
            width: flake.size,
            height: flake.size,
            opacity: flake.opacity,
            animationDuration: flake.duration,
            animationDelay: flake.delay,
          }}
        />
      ))}

      {/* Clean frosted-glass snow horizon along bottom edge */}
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: 64,
          background:
            "linear-gradient(180deg, rgba(255, 255, 255, 0) 0%, rgba(255, 255, 255, 0.7) 100%)",
          backdropFilter: "blur(12px)",
          WebkitBackdropFilter: "blur(12px)",
          borderTop: "1px solid rgba(255, 255, 255, 0.55)",
        }}
      />
    </div>
  );
}

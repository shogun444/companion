"use client";

import React from "react";

/**
 * Static transparent 8x8 Bayer ordered-dithered winter village backdrop generated
 * directly from the source Christmas village artwork into /images/winter-village-dither.png.
 * Renders cleanly with zero procedural shapes, zero animations, and pointer-events: none.
 */
export function HalftoneWinterDither() {
  return (
    <div
      aria-hidden="true"
      className="oui-winter-dither-bg"
      style={{
        width: "100%",
        height: "100%",
        backgroundImage: "url('/images/winter-village-dither.png')",
        backgroundRepeat: "no-repeat",
        backgroundPosition: "center top",
        backgroundSize: "cover",
        imageRendering: "pixelated",
        pointerEvents: "none",
      }}
    />
  );
}

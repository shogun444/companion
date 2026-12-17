import type { CSSProperties } from "react";

export interface OpenUISantaLogoProps {
  size?: number;
  style?: CSSProperties;
  alt?: string;
}

export function OpenUISantaLogo({
  size = 28,
  style,
  alt = "OpenUI",
}: OpenUISantaLogoProps) {
  return (
    <div
      style={{
        width: size,
        height: size,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        ...style,
      }}
    >
      {/* SVG scales directly without raster optimization. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/openui-santa-logo.svg"
        alt={alt}
        width={size}
        height={size}
        style={{ objectFit: "contain", display: "block" }}
      />
    </div>
  );
}

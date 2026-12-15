"use client";

import React, { useEffect, useRef } from "react";

// Normalized 8x8 Bayer ordered dithering threshold matrix (0..63)
const BAYER_8X8 = [
  [0, 32, 8, 40, 2, 34, 10, 42],
  [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44, 4, 36, 14, 46, 6, 38],
  [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41],
  [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47, 7, 39, 13, 45, 5, 37],
  [63, 31, 55, 23, 61, 29, 53, 21],
];

interface HalftoneCell {
  u: number;
  v: number;
  radiusNorm: number;
  alpha: number;
  r: number;
  g: number;
  b: number;
  warm: boolean;
  phase: number;
}

function clamp01(val: number): number {
  return val < 0 ? 0 : val > 1 ? 1 : val;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Draws the snowy alpine Christmas village composition (jagged peaks, frosted spruce
 * forests, snow-laden chalets with icicles and warm glowing windows, winding stone lane,
 * picket fences, street lanterns, and traveler) onto an offscreen canvas so the
 * halftone matrix & 8x8 Bayer ordered dithering stage samples real pixel luminances.
 */
function rasterizeChristmasVillageScene(w: number, h: number): ImageData | null {
  if (typeof document === "undefined") return null;
  const off = document.createElement("canvas");
  off.width = w;
  off.height = h;
  const ctx = off.getContext("2d");
  if (!ctx) return null;

  const px = (nx: number) => nx * w;
  const py = (ny: number) => ny * h;

  // 1. Crisp alpine twilight dusk sky gradient (frost lavender-blue -> pale horizon)
  const skyGrad = ctx.createLinearGradient(0, 0, 0, h * 0.56);
  skyGrad.addColorStop(0, "#7b89a6");
  skyGrad.addColorStop(0.45, "#a7b4cb");
  skyGrad.addColorStop(1, "#dbe3ef");
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h);

  // Soft wispy dusk cloud strata
  ctx.fillStyle = "rgba(226, 232, 244, 0.48)";
  ctx.fillRect(0, py(0.16), w, py(0.05));
  ctx.fillStyle = "rgba(199, 206, 229, 0.36)";
  ctx.fillRect(0, py(0.24), w, py(0.04));

  // Falling snow dots in upper sky
  for (let i = 0; i < 90; i++) {
    const sx = ((Math.sin(i * 19.37) * 43758.5453) % 1 + 1) % 1;
    const sy = ((Math.cos(i * 41.73) * 19283.123) % 1 + 1) % 1;
    if (sy < 0.38) {
      ctx.fillStyle = "rgba(255, 255, 255, 0.8)";
      ctx.fillRect(px(sx), py(sy), 1.4, 1.4);
    }
  }

  // 2. Central Jagged Snowy Alpine Peaks
  const drawMountainPeak = (
    peakX: number,
    peakY: number,
    leftX: number,
    rightX: number,
    baseY: number,
  ) => {
    // Shadowed left face
    ctx.fillStyle = "#5b6b82";
    ctx.beginPath();
    ctx.moveTo(px(peakX), py(peakY));
    ctx.lineTo(px(leftX), py(baseY));
    ctx.lineTo(px(peakX + 0.02), py(baseY));
    ctx.closePath();
    ctx.fill();

    // Lit snowy right face
    ctx.fillStyle = "#d9e3f0";
    ctx.beginPath();
    ctx.moveTo(px(peakX), py(peakY));
    ctx.lineTo(px(peakX + 0.015), py(baseY));
    ctx.lineTo(px(rightX), py(baseY));
    ctx.closePath();
    ctx.fill();

    // Snow ridge highlight streak
    ctx.fillStyle = "#f1f5f9";
    ctx.beginPath();
    ctx.moveTo(px(peakX), py(peakY));
    ctx.lineTo(px(peakX - 0.025), py(peakY + 0.09));
    ctx.lineTo(px(peakX + 0.045), py(peakY + 0.14));
    ctx.closePath();
    ctx.fill();
  };

  drawMountainPeak(0.35, 0.12, 0.18, 0.48, 0.42);
  drawMountainPeak(0.64, 0.1, 0.49, 0.82, 0.42);
  drawMountainPeak(0.49, 0.04, 0.31, 0.67, 0.42);

  // 3. Snowy Valley Ground Slope
  const groundGrad = ctx.createLinearGradient(0, py(0.36), 0, h);
  groundGrad.addColorStop(0, "#cfdbe7");
  groundGrad.addColorStop(0.5, "#dfe8f2");
  groundGrad.addColorStop(1, "#cbd5e1");
  ctx.fillStyle = groundGrad;
  ctx.fillRect(0, py(0.36), w, py(0.64));

  // Helper: Draw snow-draped evergreen pine tree
  const drawSnowPine = (cx: number, topY: number, height: number, width: number) => {
    const tiers = 5;
    for (let t = 0; t < tiers; t++) {
      const f0 = t / tiers;
      const f1 = (t + 1.12) / tiers;
      const y0 = topY + f0 * height * 0.82;
      const y1 = topY + f1 * height;
      const halfW = width * (0.28 + f0 * 0.72) * 0.5;

      // Dark pine boughs
      ctx.fillStyle = t % 2 === 0 ? "#1f3a44" : "#2b4c57";
      ctx.beginPath();
      ctx.moveTo(px(cx), py(y0));
      ctx.lineTo(px(cx - halfW), py(y1));
      ctx.lineTo(px(cx + halfW), py(y1));
      ctx.closePath();
      ctx.fill();

      // Fresh white snow cap on bough tips
      ctx.fillStyle = "#e2eef5";
      ctx.beginPath();
      ctx.moveTo(px(cx), py(y0));
      ctx.lineTo(px(cx - halfW * 0.72), py(y0 + (y1 - y0) * 0.58));
      ctx.lineTo(px(cx + halfW * 0.72), py(y0 + (y1 - y0) * 0.58));
      ctx.closePath();
      ctx.fill();
    }
  };

  // Back ridge treeline
  const backPines = [
    [0.12, 0.2, 0.25, 0.09],
    [0.2, 0.16, 0.28, 0.1],
    [0.29, 0.22, 0.23, 0.085],
    [0.41, 0.24, 0.2, 0.075],
    [0.57, 0.24, 0.2, 0.075],
    [0.69, 0.21, 0.24, 0.085],
    [0.78, 0.17, 0.28, 0.1],
    [0.87, 0.2, 0.26, 0.095],
  ];
  for (const [cx, ty, th, tw] of backPines) {
    drawSnowPine(cx, ty, th, tw);
  }

  // Helper: Draw snowy alpine timber chalet with icicles & warm glowing windows
  const drawChalet = (
    cx: number,
    topY: number,
    cw: number,
    ch: number,
    windows: number,
  ) => {
    const left = cx - cw * 0.5;
    const roofH = ch * 0.44;
    const bodyTop = topY + roofH;
    const bodyH = ch * 0.56;

    // Chimney
    ctx.fillStyle = "#475569";
    ctx.fillRect(px(cx + cw * 0.22), py(topY - 0.02), px(cw * 0.12), py(roofH * 0.65));

    // Cabin timber wall
    ctx.fillStyle = "#3c312b";
    ctx.fillRect(px(left + cw * 0.08), py(bodyTop), px(cw * 0.84), py(bodyH));

    // Subtle timber framing beams
    ctx.fillStyle = "#261d19";
    ctx.fillRect(px(left + cw * 0.08), py(bodyTop), px(cw * 0.84), py(0.012));

    // Steep snow-covered gabled roof
    ctx.fillStyle = "#e8f0f7";
    ctx.beginPath();
    ctx.moveTo(px(cx), py(topY));
    ctx.lineTo(px(left - cw * 0.06), py(bodyTop + 0.012));
    ctx.lineTo(px(left + cw * 1.06), py(bodyTop + 0.012));
    ctx.closePath();
    ctx.fill();

    // Eave shadow & icicles
    ctx.fillStyle = "#94a3b8";
    ctx.fillRect(px(left - cw * 0.04), py(bodyTop + 0.01), px(cw * 1.08), py(0.01));

    // Warm lit cabin windows & door
    for (let wi = 0; wi < windows; wi++) {
      const wx = left + cw * (0.24 + (wi / Math.max(1, windows)) * 0.54);
      const wy = bodyTop + bodyH * 0.34;
      const ww = cw * 0.14;
      const wh = bodyH * 0.36;

      // Soft warm glow halo around window
      const glow = ctx.createRadialGradient(
        px(wx + ww * 0.5),
        py(wy + wh * 0.5),
        1,
        px(wx + ww * 0.5),
        py(wy + wh * 0.5),
        px(cw * 0.24),
      );
      glow.addColorStop(0, "rgba(251, 191, 36, 0.72)");
      glow.addColorStop(1, "rgba(251, 191, 36, 0)");
      ctx.fillStyle = glow;
      ctx.fillRect(px(wx - cw * 0.12), py(wy - ch * 0.1), px(cw * 0.38), py(ch * 0.48));

      ctx.fillStyle = "#fbbf24";
      ctx.fillRect(px(wx), py(wy), px(ww), py(wh));
    }
  };

  // Four village chalets framing the cobblestone valley
  drawChalet(0.31, 0.35, 0.13, 0.16, 1);
  drawChalet(0.69, 0.34, 0.16, 0.18, 2);
  drawChalet(0.5, 0.44, 0.15, 0.18, 2);
  drawChalet(0.27, 0.54, 0.17, 0.2, 2);

  // 4. Winding dark-slate cobblestone lane down the center
  for (let step = 0; step < 34; step++) {
    const t = step / 33;
    const y = 0.62 + t * 0.38;
    const laneCenter = 0.5 + Math.sin(t * 4.4) * 0.032;
    const laneHalf = 0.028 + t * 0.135;

    ctx.fillStyle = step % 2 === 0 ? "#475569" : "#64748b";
    ctx.fillRect(px(laneCenter - laneHalf), py(y), px(laneHalf * 2), py(0.015));

    // Snow highlight mortar flecks along stones
    ctx.fillStyle = "#cbd5e1";
    ctx.fillRect(px(laneCenter - laneHalf * 0.4), py(y), px(0.008), py(0.008));
  }

  // Rustic wooden picket fences beside the lane
  ctx.fillStyle = "#3f322c";
  for (let p = 0; p < 14; p++) {
    const t = p / 13;
    const y = 0.64 + t * 0.34;
    const laneCenter = 0.5 + Math.sin(t * 4.4) * 0.032;
    const laneHalf = 0.036 + t * 0.145;
    ctx.fillRect(px(laneCenter - laneHalf), py(y - 0.025), px(0.008), py(0.04));
    ctx.fillRect(px(laneCenter + laneHalf), py(y - 0.025), px(0.008), py(0.04));
  }

  // Glowing iron street lanterns flanking the snow lane
  const lanterns: [number, number][] = [
    [0.37, 0.69],
    [0.65, 0.65],
    [0.63, 0.74],
  ];
  for (const [lx, ly] of lanterns) {
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(px(lx - 0.003), py(ly), px(0.006), py(0.08));

    const lGlow = ctx.createRadialGradient(px(lx), py(ly), 1, px(lx), py(ly), px(0.045));
    lGlow.addColorStop(0, "rgba(251, 191, 36, 0.95)");
    lGlow.addColorStop(0.5, "rgba(245, 158, 11, 0.35)");
    lGlow.addColorStop(1, "rgba(245, 158, 11, 0)");
    ctx.fillStyle = lGlow;
    ctx.beginPath();
    ctx.arc(px(lx), py(ly), px(0.045), 0, Math.PI * 2);
    ctx.fill();
  }

  // Traveler figure in dark winter coat standing on cobblestone lane
  ctx.fillStyle = "#1e293b";
  ctx.fillRect(px(0.475), py(0.74), px(0.022), py(0.075));
  ctx.beginPath();
  ctx.arc(px(0.486), py(0.73), px(0.01), 0, Math.PI * 2);
  ctx.fill();

  // Heavy foreground flanking spruce silhouettes (tall pines framing left & right edges)
  const forePines = [
    [0.04, 0.12, 0.72, 0.19],
    [0.13, 0.25, 0.64, 0.17],
    [0.96, 0.13, 0.72, 0.19],
    [0.86, 0.26, 0.64, 0.17],
  ];
  for (const [cx, ty, th, tw] of forePines) {
    drawSnowPine(cx, ty, th, tw);
  }

  return ctx.getImageData(0, 0, w, h);
}

/**
 * Samples the rasterized Christmas alpine village scene through an 8x8 Bayer
 * ordered-dithering & variable-radius halftone matrix with a smooth frosted
 * gradient vignette (zero muddy yellow background wash).
 */
function buildChristmasHalftoneMatrix(): HalftoneCell[] {
  const cols = 128;
  const rows = 68;
  const img = rasterizeChristmasVillageScene(cols, rows);
  const cells: HalftoneCell[] = [];

  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const u = gx / (cols - 1);
      const v = gy / (rows - 1);

      let r = 100;
      let g = 116;
      let b = 139;
      if (img) {
        const idx = (gy * cols + gx) * 4;
        r = img.data[idx];
        g = img.data[idx + 1];
        b = img.data[idx + 2];
      }

      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      const warmSignal = clamp01((r - b - 34) / 130);

      // Smooth outer gradient mask + top-left clear fade dissolving cleanly into #FAFAFC
      const edgeX = smoothstep(0.0, 0.14, u) * smoothstep(1.0, 0.86, u);
      const edgeY = smoothstep(0.06, 0.24, v) * smoothstep(1.0, 0.84, v);
      const topLeftFade = smoothstep(0.14, 0.44, Math.hypot(u * 0.9, v * 1.15));
      const outerGrad = edgeX * edgeY * topLeftFade;
      if (outerGrad <= 0.03) continue;

      // Soft center contrast breather right behind heading & composer card
      const centerDist = Math.hypot((u - 0.5) * 1.45, (v - 0.5) * 1.9);
      const centerFade = 0.22 + 0.78 * smoothstep(0.18, 0.62, centerDist);

      // Gradient density combining inverted pixel luminance + warm lantern highlights
      const contrastTone = clamp01((1 - lum) * 0.92 + warmSignal * 0.42);
      const effectiveDensity = contrastTone * outerGrad * centerFade;

      const bayer = (BAYER_8X8[gy % 8][gx % 8] + 0.5) / 64;
      if (effectiveDensity <= bayer * 0.34) continue;

      // Blend cool winter gradient colors (indigo-slate sky/mountains -> pine slate)
      const isWarm = warmSignal > 0.38;
      let dotR = 71;
      let dotG = 85;
      let dotB = 105;
      if (isWarm) {
        dotR = 234;
        dotG = 148;
        dotB = 34;
      } else {
        // Vertical & tonal frost-indigo gradient across the halftone matrix
        dotR = Math.round(52 + (1 - v) * 36);
        dotG = Math.round(78 + (1 - v) * 28);
        dotB = Math.round(112 + (1 - v) * 58);
      }

      const pseudoPhase =
        Math.abs(Math.sin(gx * 12.9898 + gy * 78.233) * 43758.5453) % 1;

      cells.push({
        u,
        v,
        radiusNorm: clamp01(0.28 + effectiveDensity * 0.78),
        alpha: clamp01(0.09 + effectiveDensity * 0.24) * outerGrad,
        r: dotR,
        g: dotG,
        b: dotB,
        warm: isWarm,
        phase: pseudoPhase * Math.PI * 2,
      });
    }
  }

  return cells;
}

/**
 * Interactive Christmas Village Halftone Matrix & 8x8 Bayer Ordered Dithering canvas.
 * Builds a pixel-sampled halftone gradient from the snowy village composition and reacts
 * smoothly to cursor hover with frost-indigo illumination and subtle displacement.
 */
export function HalftoneWinterDither() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cellsRef = useRef<HalftoneCell[] | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (!cellsRef.current) {
      cellsRef.current = buildChristmasHalftoneMatrix();
    }
    const cells = cellsRef.current;

    let rafId = 0;
    let width = 0;
    let height = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const pointer = { x: -9999, y: -9999, active: false };
    const smoothPointer = { x: -9999, y: -9999 };

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      width = parent.clientWidth;
      height = parent.clientHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    if (ro && canvas.parentElement) {
      ro.observe(canvas.parentElement);
    }
    window.addEventListener("resize", resize);

    const onMouseMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom
      ) {
        pointer.x = e.clientX - rect.left;
        pointer.y = e.clientY - rect.top;
        pointer.active = true;
      } else {
        pointer.active = false;
      }
    };

    const onMouseLeave = () => {
      pointer.active = false;
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseleave", onMouseLeave);

    let tick = 0;
    const render = () => {
      tick += 0.018;
      ctx.clearRect(0, 0, width, height);

      if (pointer.active) {
        if (smoothPointer.x < -1000) {
          smoothPointer.x = pointer.x;
          smoothPointer.y = pointer.y;
        } else {
          smoothPointer.x += (pointer.x - smoothPointer.x) * 0.16;
          smoothPointer.y += (pointer.y - smoothPointer.y) * 0.16;
        }
      } else {
        smoothPointer.x = -9999;
        smoothPointer.y = -9999;
      }

      const radiusInfluence = 140;
      const boxW = Math.min(width * 0.96, 1140);
      const boxH = Math.min(height * 0.94, 520);
      const offsetX = (width - boxW) * 0.5;
      const offsetY = (height - boxH) * 0.5;

      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        const baseX = offsetX + cell.u * boxW;
        const baseY = offsetY + cell.v * boxH;

        let drawX = baseX;
        let drawY = baseY + Math.sin(tick + cell.phase) * 0.45;
        let dotRadius = 0.85 + cell.radiusNorm * 1.55;
        let boost = 0;

        if (smoothPointer.x > -1000) {
          const dx = baseX - smoothPointer.x;
          const dy = baseY - smoothPointer.y;
          const dist = Math.hypot(dx, dy);
          if (dist < radiusInfluence && dist > 0.5) {
            const strength = 1 - dist / radiusInfluence;
            const push = strength * strength * 14;
            drawX += (dx / dist) * push;
            drawY += (dy / dist) * push;
            dotRadius += strength * 1.15;
            boost = strength;
          }
        }

        const finalAlpha = Math.min(0.68, cell.alpha + boost * 0.34);
        if (boost > 0.25 && !cell.warm) {
          const mix = Math.min(1, boost * 1.1);
          const rr = Math.round(cell.r * (1 - mix) + 79 * mix);
          const gg = Math.round(cell.g * (1 - mix) + 130 * mix);
          const bb = Math.round(cell.b * (1 - mix) + 235 * mix);
          ctx.fillStyle = `rgba(${rr}, ${gg}, ${bb}, ${finalAlpha})`;
        } else {
          ctx.fillStyle = `rgba(${cell.r}, ${cell.g}, ${cell.b}, ${finalAlpha})`;
        }

        ctx.beginPath();
        ctx.arc(drawX, drawY, dotRadius, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseleave", onMouseLeave);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        zIndex: 1,
      }}
    />
  );
}

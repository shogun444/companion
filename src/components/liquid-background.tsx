"use client";

import { memo, useEffect, useId, useRef } from "react";

const LIQUID_ASSET_SRC = "/images/delta-drift-blue.webp";
const INITIAL_PHASE = 1.89;
const PHASE_SPEED_PER_MS = 0.00014;
const MAX_FRAME_DELTA_MS = 60;

const VERTEX_SHADER = `attribute vec2 a;varying vec2 v;
void main(){v=a*vec2(.5,-.5)+.5;gl_Position=vec4(a,0.,1.);}`;

const FRAGMENT_SHADER = `precision highp float;
varying vec2 v;uniform sampler2D tex;uniform float t;
void main(){vec2 q=v;
q.x+=.105*sin(q.y*5.+t+.65*sin(6.*q.x-t*.74))+.034*cos(9.*q.y-t*.67);
q.y+=.13*cos(q.x*5.4-t*.84+sin(q.y*4.+t*.47))+.042*sin(12.*q.x+t*1.16);
q=1.-abs(1.-abs(q));
vec3 c=texture2D(tex,q).rgb;
// Deepen only the blue pigment. Neutral highlights stay intact.
gl_FragColor=vec4(c-max(c.b-c.r,0.)*vec3(.21,.45,.52),1.);
}`;

export const LiquidBackground = memo(function LiquidBackground() {
  const panelRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rawId = useId();
  const filterId = `oui-liquid-drift-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  useEffect(() => {
    const panel = panelRef.current;
    const img = imgRef.current;
    const canvas = canvasRef.current;
    if (!panel || !img || !canvas) return;

    let cancelled = false;
    let contextLost = false;
    let revealed = false;
    let frameId = 0;
    let time = INITIAL_PHASE;
    let last = 0;
    let gl: WebGLRenderingContext | null = null;
    let program: WebGLProgram | null = null;
    let buffer: WebGLBuffer | null = null;
    let texture: WebGLTexture | null = null;
    let observer: ResizeObserver | null = null;
    let reduced: MediaQueryList | null = null;
    let syncSizeAndLoop: (() => void) | null = null;
    let onVisibilityChange: (() => void) | null = null;
    let onReducedChange: (() => void) | null = null;

    // Keep the undistorted source image hidden during normal WebGL startup so the
    // viewport never jumps from the raw WebP to the distorted t=1.89 shader frame.
    // The SVG filter is attached only if we actually fall back to the static image.
    const showStaticFallback = () => {
      canvas.style.display = "none";
      img.style.filter = `url(#${filterId})`;
      img.style.opacity = "1";
    };

    canvas.style.display = "block";
    canvas.style.opacity = "0";
    img.style.filter = "none";
    img.style.opacity = "0";

    const stopLoop = () => {
      if (frameId) {
        cancelAnimationFrame(frameId);
        frameId = 0;
      }
    };

    const onContextLost = () => {
      contextLost = true;
      stopLoop();
      showStaticFallback();
    };

    canvas.addEventListener("webglcontextlost", onContextLost);

    (async () => {
      try {
        await img.decode();
      } catch {
        return;
      }
      if (cancelled || contextLost) return;

      gl = canvas.getContext("webgl", { alpha: true, antialias: false });
      if (!gl) {
        showStaticFallback();
        return;
      }

      const createdProgram = gl.createProgram();
      if (!createdProgram) {
        showStaticFallback();
        return;
      }
      program = createdProgram;

      const attach = (type: number, src: string): boolean => {
        if (!gl || !program) return false;
        const shader = gl.createShader(type);
        if (!shader) return false;
        gl.shaderSource(shader, src);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
          gl.deleteShader(shader);
          return false;
        }
        gl.attachShader(program, shader);
        gl.deleteShader(shader);
        return true;
      };

      if (
        !attach(gl.VERTEX_SHADER, VERTEX_SHADER) ||
        !attach(gl.FRAGMENT_SHADER, FRAGMENT_SHADER)
      ) {
        gl.deleteProgram(program);
        program = null;
        showStaticFallback();
        return;
      }

      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        gl.deleteProgram(program);
        program = null;
        showStaticFallback();
        return;
      }
      gl.useProgram(program);

      const pos = gl.getAttribLocation(program, "a");
      const clock = gl.getUniformLocation(program, "t");
      if (pos < 0 || !clock) {
        gl.deleteProgram(program);
        program = null;
        showStaticFallback();
        return;
      }

      buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 3, -1, -1, 3]),
        gl.STATIC_DRAW,
      );
      gl.enableVertexAttribArray(pos);
      gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);

      // Single texture upload for the lifetime of this component instance.
      texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);

      reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

      const drawFrame = () => {
        if (!gl) return;
        gl.uniform1f(clock, time);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };

      const revealCanvas = () => {
        if (revealed) return;
        revealed = true;
        if (reduced?.matches) {
          canvas.style.transition = "none";
        }
        canvas.style.opacity = "1";
      };

      const scheduleNext = () => {
        if (cancelled || contextLost || document.hidden || reduced?.matches) return;
        if (frameId) return;
        frameId = requestAnimationFrame(render);
      };

      const render = (now: number) => {
        frameId = 0;
        if (cancelled || contextLost || !gl) return;
        if (last) {
          time += Math.min(MAX_FRAME_DELTA_MS, Math.max(0, now - last)) * PHASE_SPEED_PER_MS;
        }
        last = now;
        drawFrame();
        scheduleNext();
      };

      const resizeIfChanged = (): boolean => {
        if (!gl) return false;
        const w = panel.clientWidth;
        const h = panel.clientHeight;
        if (w <= 0 || h <= 0) return false;
        const scale = Math.min(
          window.devicePixelRatio || 1,
          1920 / Math.max(w, h, 1),
        );
        const nextW = Math.max(1, Math.round(w * scale));
        const nextH = Math.max(1, Math.round(h * scale));
        // Only touch the WebGL drawing buffer when dimensions actually change;
        // reassigning canvas.width/height to the same value clears the buffer.
        if (canvas.width === nextW && canvas.height === nextH) {
          return false;
        }
        canvas.width = nextW;
        canvas.height = nextH;
        gl.viewport(0, 0, nextW, nextH);
        return true;
      };

      syncSizeAndLoop = () => {
        if (cancelled || contextLost || !gl) return;
        const resized = resizeIfChanged();
        if (resized || !revealed) {
          if (panel.clientWidth > 0 && panel.clientHeight > 0) {
            // Paint the current phase immediately after a real resize or before first reveal
            // without resetting the animation clock.
            drawFrame();
            revealCanvas();
          }
        }
        if (document.hidden || reduced?.matches) {
          stopLoop();
          last = 0;
          return;
        }
        scheduleNext();
      };

      onVisibilityChange = () => {
        if (cancelled || contextLost || !gl) return;
        if (document.hidden) {
          stopLoop();
          last = 0;
        } else {
          last = 0;
          scheduleNext();
        }
      };

      onReducedChange = () => {
        if (cancelled || contextLost || !gl) return;
        if (reduced?.matches) {
          stopLoop();
          last = 0;
          canvas.style.transition = "none";
          drawFrame();
        } else {
          last = 0;
          scheduleNext();
        }
      };

      // Render the initial t=1.89 frame and reveal BEFORE observing future resizes.
      syncSizeAndLoop();
      observer = new ResizeObserver(syncSizeAndLoop);
      observer.observe(panel);
      document.addEventListener("visibilitychange", onVisibilityChange);
      reduced.addEventListener("change", onReducedChange);
    })();

    return () => {
      cancelled = true;
      stopLoop();
      observer?.disconnect();
      if (onVisibilityChange) {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      if (onReducedChange) {
        reduced?.removeEventListener("change", onReducedChange);
      }
      canvas.removeEventListener("webglcontextlost", onContextLost);
      if (gl) {
        if (buffer) gl.deleteBuffer(buffer);
        if (texture) gl.deleteTexture(texture);
        if (program) gl.deleteProgram(program);
      }
    };
  }, [filterId]);

  return (
    <div
      ref={panelRef}
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        pointerEvents: "none",
        borderRadius: "inherit",
        background: "#e7edf5",
        zIndex: 0,
      }}
    >
      <svg width="0" height="0" aria-hidden="true">
        <filter id={filterId} colorInterpolationFilters="sRGB">
          <feColorMatrix values="1.21 0 -.21 0 0 .45 1 -.45 0 0 .52 0 .48 0 0 0 0 0 1 0" />
        </filter>
      </svg>
      <img
        ref={imgRef}
        src={LIQUID_ASSET_SRC}
        alt=""
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          display: "block",
          opacity: 0,
          pointerEvents: "none",
        }}
      />
      <canvas
        ref={canvasRef}
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          display: "block",
          opacity: 0,
          transition: "opacity 240ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      />
    </div>
  );
});

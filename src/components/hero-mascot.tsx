"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";

const art = "/openui-santa-logo.svg";
const limit = (value: number, distance: number) => Math.min(distance, Math.max(-distance, value));

export function HeroMascot() {
  const gesture = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const hat = useRef<SVGGElement>(null);
  const hatMotion = useRef<Animation | null>(null);
  const winkTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [winking, setWinking] = useState(false);

  useEffect(() => () => {
    clearTimeout(winkTimer.current);
    hatMotion.current?.cancel();
  }, []);

  function wave(event: PointerEvent<HTMLButtonElement>, entering: boolean) {
    if (event.pointerType === "touch" || !hat.current || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const current = getComputedStyle(hat.current).transform;
    hatMotion.current?.cancel();
    hatMotion.current = hat.current.animate(
      (entering ? [current, "rotate(-7deg)", "rotate(6deg)", "rotate(-3deg)", "rotate(0deg)"] : [current, "rotate(0deg)"])
        .map((transform) => ({ transform })),
      { duration: entering ? 760 : 180, easing: "ease-in-out" },
    );
  }

  function finish(event: PointerEvent<HTMLButtonElement>) {
    const held = gesture.current;
    if (held?.id !== event.pointerId) return;
    suppressClick.current = held.moved || event.type !== "pointerup";
    gesture.current = null;
    delete event.currentTarget.dataset.dragging;
    event.currentTarget.style.removeProperty("--mascot-x");
    event.currentTarget.style.removeProperty("--mascot-y");
  }

  return (
    <button
      type="button"
      className="oui-hero-mascot"
      aria-label="Make the OpenUI mascot wink"
      onPointerEnter={(event) => wave(event, true)}
      onPointerLeave={(event) => wave(event, false)}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
        suppressClick.current = false;
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const held = gesture.current;
        if (held?.id !== event.pointerId) return;
        const x = event.clientX - held.x;
        const y = event.clientY - held.y;
        if (!held.moved && Math.hypot(x, y) < 6) return;
        held.moved = true;
        event.currentTarget.dataset.dragging = "true";
        event.currentTarget.style.setProperty("--mascot-x", limit(x, 46) + "px");
        event.currentTarget.style.setProperty("--mascot-y", limit(y, 30) + "px");
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
      onClick={(event) => {
        if (event.detail > 0 && suppressClick.current) return;
        clearTimeout(winkTimer.current);
        setWinking(true);
        winkTimer.current = setTimeout(() => setWinking(false), 260);
      }}
    >
      <svg viewBox="0 -35 206 196" fill="none" aria-hidden="true">
        <use href={art + "#mascot-face"} />
        <g className="oui-hero-mascot-eye" data-wink={winking || undefined}>
          <use href={art + "#mascot-eye"} />
        </g>
        <use href={art + "#mascot-details"} />
        <g ref={hat} className="oui-hero-mascot-hat">
          <use href={art + "#mascot-hat"} />
        </g>
      </svg>
    </button>
  );
}

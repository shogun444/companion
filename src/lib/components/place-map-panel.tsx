"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";

export interface MapPlaceReview {
  author: string;
  rating: string;
  snippet: string;
  sourceName: string;
  sourceUrl?: string;
}

export interface MapPlacePin {
  name: string;
  address?: string;
  lat?: number;
  lng?: number;
  rating?: number;
  tag?: string;
  reviewCount?: string;
  cuisine?: string;
  priceRange?: string;
  ticketPriceRange?: string;
  hoursNote?: string;
  highlights?: string[];
  peopleLove?: string[];
  photoUrl?: string;
  bookingLinks?: { label: string; url: string }[];
  reviews?: MapPlaceReview[];
  topReview?: MapPlaceReview;
}

export interface PlaceMapPanelProps {
  location: string;
  places: MapPlacePin[];
  activePlaceName?: string | null;
  onSelectPlace?: (name: string) => void;
  onSearchArea?: (location: string) => void;
  onClose: () => void;
}

interface GeocodedMarker {
  name: string;
  lat: number;
  lng: number;
  exact: boolean;
}

const TILE_SIZE = 256;

function lngToWorldX(lng: number, zoom: number): number {
  return ((lng + 180) / 360) * TILE_SIZE * Math.pow(2, zoom);
}

function latToWorldY(lat: number, zoom: number): number {
  const sin = Math.sin((lat * Math.PI) / 180);
  const clamped = Math.min(Math.max(sin, -0.9999), 0.9999);
  const y = 0.5 - Math.log((1 + clamped) / (1 - clamped)) / (4 * Math.PI);
  return y * TILE_SIZE * Math.pow(2, zoom);
}

function toFiveScale(score?: number): string {
  if (score === undefined || !Number.isFinite(score)) return "";
  const val = score > 5 ? score / 2 : score;
  return val.toFixed(1);
}

function getPlaceCategoryEmoji(pin?: MapPlacePin, location?: string): string {
  const txt = `${pin?.name ?? ""} ${pin?.cuisine ?? ""} ${pin?.tag ?? ""} ${location ?? ""}`.toLowerCase();
  if (
    txt.includes("inox") ||
    txt.includes("pvr") ||
    txt.includes("cinepolis") ||
    txt.includes("cinema") ||
    txt.includes("multiplex") ||
    txt.includes("movie") ||
    txt.includes("theater") ||
    txt.includes("theatre") ||
    txt.includes("imax")
  ) {
    return "🍿";
  }
  if (
    txt.includes("cafe") ||
    txt.includes("coffee") ||
    txt.includes("bakery") ||
    txt.includes("bistro") ||
    txt.includes("tea")
  ) {
    return "☕";
  }
  if (
    txt.includes("hotel") ||
    txt.includes("resort") ||
    txt.includes("lodge") ||
    txt.includes("inn") ||
    txt.includes("stay") ||
    txt.includes("taj mahal palace")
  ) {
    return "🏨";
  }
  if (
    txt.includes("gateway") ||
    txt.includes("monument") ||
    txt.includes("cave") ||
    txt.includes("terminus") ||
    txt.includes("heritage") ||
    txt.includes("museum") ||
    txt.includes("temple") ||
    txt.includes("fort") ||
    txt.includes("memorial")
  ) {
    return "🏛️";
  }
  if (
    txt.includes("marine drive") ||
    txt.includes("promenade") ||
    txt.includes("beach") ||
    txt.includes("harbour") ||
    txt.includes("lake")
  ) {
    return "🌊";
  }
  if (txt.includes("park") || txt.includes("garden") || txt.includes("forest") || txt.includes("zoo")) {
    return "🌿";
  }
  if (
    txt.includes("restaurant") ||
    txt.includes("kitchen") ||
    txt.includes("dining") ||
    txt.includes("dhaba") ||
    txt.includes("grill") ||
    txt.includes("bbq") ||
    txt.includes("barbeque") ||
    txt.includes("veg") ||
    txt.includes("tandoor") ||
    txt.includes("momo") ||
    txt.includes("food") ||
    txt.includes("himalayan")
  ) {
    return "🍽️";
  }
  if (txt.includes("mall") || txt.includes("market") || txt.includes("shop")) {
    return "🛍️";
  }
  return "📍";
}

const MAP_THUMB_FALLBACK =
  "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=600&q=80";

function safeHttp(url?: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function PlaceMapPanel({
  location,
  places,
  activePlaceName,
  onSelectPlace,
  onSearchArea,
  onClose,
}: PlaceMapPanelProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const isHoveredRef = useRef(false);
  const isFocusedRef = useRef(false);

  const [size, setSize] = useState({ width: 520, height: 640 });
  const [sheetHiddenFor, setSheetHiddenFor] = useState<string | null>(null);
  const [camera, setCamera] = useState<{ lat: number; lng: number; zoom: number }>({
    lat: 19.076,
    lng: 72.8777,
    zoom: 13,
  });
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const animRafRef = useRef<number | null>(null);
  const [markers, setMarkers] = useState<GeocodedMarker[]>([]);
  const [loading, setLoading] = useState(false);

  const zoom = camera.zoom;
  const center = { lat: camera.lat, lng: camera.lng };

  const stopAnimation = () => {
    if (animRafRef.current !== null) {
      window.cancelAnimationFrame(animRafRef.current);
      animRafRef.current = null;
    }
  };

  const animateCameraTo = (
    target: { lat?: number; lng?: number; zoom?: number },
    durationMs = 420,
  ) => {
    stopAnimation();
    const start = { ...cameraRef.current };
    const end = {
      lat: target.lat ?? start.lat,
      lng: target.lng ?? start.lng,
      zoom: Math.min(20, Math.max(8, target.zoom ?? start.zoom)),
    };
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / Math.max(1, durationMs));
      const eased = 1 - Math.pow(1 - t, 3);
      const next = {
        lat: start.lat + (end.lat - start.lat) * eased,
        lng: start.lng + (end.lng - start.lng) * eased,
        zoom: start.zoom + (end.zoom - start.zoom) * eased,
      };
      cameraRef.current = next;
      setCamera(next);
      if (t < 1) {
        animRafRef.current = window.requestAnimationFrame(step);
      } else {
        animRafRef.current = null;
      }
    };

    animRafRef.current = window.requestAnimationFrame(step);
  };

  useEffect(() => () => stopAnimation(), []);

  const dragRef = useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    origCenterWorldX: number;
    origCenterWorldY: number;
    lastX: number;
    lastY: number;
    lastTime: number;
    vx: number;
    vy: number;
  } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: rect.width, height: rect.height });
      }
    };
    update();
    if (typeof ResizeObserver !== "undefined") {
      const obs = new ResizeObserver(update);
      obs.observe(el);
      return () => obs.disconnect();
    }
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  // Capture trackpad pinch / Ctrl+Wheel / wheel scrolling inside map with smooth 60fps zoom glide.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const delta = e.deltaY < 0 ? 0.65 : -0.65;
      animateCameraTo({ zoom: cameraRef.current.zoom + delta }, 220);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Capture Ctrl+Enter / Ctrl+= / Ctrl+- when cursor is over the map OR map is focused so the page never zooms.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isHoveredRef.current && !isFocusedRef.current) return;
      if ((e.ctrlKey || e.metaKey) && (e.key === "Enter" || e.key === "=" || e.key === "+")) {
        e.preventDefault();
        e.stopPropagation();
        animateCameraTo({ zoom: cameraRef.current.zoom + 1 }, 280);
      } else if ((e.ctrlKey || e.metaKey) && (e.key === "-" || e.key === "_")) {
        e.preventDefault();
        e.stopPropagation();
        animateCameraTo({ zoom: cameraRef.current.zoom - 1 }, 280);
      }
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, []);

  const placesKey = useMemo(
    () =>
      JSON.stringify({
        location,
        places: places.map((p) => ({
          name: p.name,
          address: p.address ?? "",
          lat: typeof p.lat === "number" && Number.isFinite(p.lat) ? p.lat : null,
          lng: typeof p.lng === "number" && Number.isFinite(p.lng) ? p.lng : null,
        })),
      }),
    [location, places],
  );

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function geocode() {
      const preResolved = places
        .map((p) =>
          typeof p.lat === "number" &&
          Number.isFinite(p.lat) &&
          typeof p.lng === "number" &&
          Number.isFinite(p.lng)
            ? { name: p.name, lat: p.lat, lng: p.lng, exact: true }
            : null,
        )
        .filter((m): m is GeocodedMarker => Boolean(m));

      if (preResolved.length > 0) {
        const avgLat =
          preResolved.reduce((acc, m) => acc + m.lat, 0) / preResolved.length;
        const avgLng =
          preResolved.reduce((acc, m) => acc + m.lng, 0) / preResolved.length;
        animateCameraTo({ lat: avgLat, lng: avgLng, zoom: 13 }, 460);
        setMarkers(preResolved);
      }

      if (preResolved.length === places.length && preResolved.length > 0) {
        setLoading(false);
        return;
      }

      setLoading(true);
      try {
        const res = await fetch("/api/geocode", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: placesKey,
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          center?: { lat: number; lng: number };
          markers?: GeocodedMarker[];
        };
        if (cancelled) return;
        if (data.center && preResolved.length === 0) {
          animateCameraTo({ lat: data.center.lat, lng: data.center.lng, zoom: 13 }, 460);
        }
        if (Array.isArray(data.markers)) {
          const merged = data.markers.map((m) => {
            const direct = preResolved.find((d) => d.name === m.name);
            return direct ?? m;
          });
          setMarkers(merged);
        }
      } catch {
        // Ignore aborts cleanly.
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    if (places.length > 0) {
      void geocode();
    }
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [placesKey, places]);

  useEffect(() => {
    if (!activePlaceName) return;
    setSheetHiddenFor(null);
    const found = markers.find((m) => m.name === activePlaceName);
    if (found) {
      // Slightly shift camera west so the selected pin stays cleanly visible beside the 57% left detail sheet.
      const targetZoom = Math.max(cameraRef.current.zoom, 14.6);
      const scale = TILE_SIZE * Math.pow(2, targetZoom);
      const pinWorldX = lngToWorldX(found.lng, targetZoom);
      const shiftedWorldX = pinWorldX - size.width * 0.22;
      const shiftedLng = (shiftedWorldX / scale) * 360 - 180;
      animateCameraTo({ lat: found.lat, lng: shiftedLng, zoom: targetZoom }, 520);
    }
  }, [activePlaceName, markers, size.width]);

  const activePlaceDetail = useMemo(
    () =>
      activePlaceName && sheetHiddenFor !== activePlaceName
        ? places.find((p) => p.name === activePlaceName) ?? null
        : null,
    [activePlaceName, places, sheetHiddenFor],
  );

  const effectiveTileZoom = Math.min(19, Math.max(8, Math.floor(zoom)));
  const tileScale = Math.pow(2, zoom - effectiveTileZoom);
  const worldCenterX = lngToWorldX(center.lng, zoom);
  const worldCenterY = latToWorldY(center.lat, zoom);
  const topLeftWorldX = worldCenterX - size.width / 2;
  const topLeftWorldY = worldCenterY - size.height / 2;

  const tiles = useMemo(() => {
    const n = Math.pow(2, effectiveTileZoom);
    const renderTileSize = TILE_SIZE * tileScale;
    const minTileX = Math.floor(topLeftWorldX / renderTileSize);
    const maxTileX = Math.floor((topLeftWorldX + size.width) / renderTileSize);
    const minTileY = Math.floor(topLeftWorldY / renderTileSize);
    const maxTileY = Math.floor((topLeftWorldY + size.height) / renderTileSize);

    const list: { key: string; url: string; fallbackUrl: string; left: number; top: number; size: number }[] = [];
    for (let tx = minTileX; tx <= maxTileX; tx++) {
      for (let ty = minTileY; ty <= maxTileY; ty++) {
        if (ty < 0 || ty >= n) continue;
        const wrappedX = ((tx % n) + n) % n;
        list.push({
          key: `${effectiveTileZoom}-${tx}-${ty}`,
          // Free, keyless, zero-watermark Esri World Street Map + OSM automatic fallback
          url: `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${effectiveTileZoom}/${ty}/${wrappedX}`,
          fallbackUrl: `https://tile.openstreetmap.org/${effectiveTileZoom}/${wrappedX}/${ty}.png`,
          left: tx * renderTileSize - topLeftWorldX,
          top: ty * renderTileSize - topLeftWorldY,
          size: renderTileSize,
        });
      }
    }
    return list;
  }, [effectiveTileZoom, tileScale, topLeftWorldX, topLeftWorldY, size.width, size.height]);

  const worldToLatLng = (wx: number, wy: number, z: number): { lat: number; lng: number } | null => {
    const scale = TILE_SIZE * Math.pow(2, z);
    const lng = (wx / scale) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * wy) / scale;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    stopAnimation();
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    const now = performance.now();
    dragRef.current = {
      dragging: true,
      startX: e.clientX,
      startY: e.clientY,
      origCenterWorldX: worldCenterX,
      origCenterWorldY: worldCenterY,
      lastX: e.clientX,
      lastY: e.clientY,
      lastTime: now,
      vx: 0,
      vy: 0,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag?.dragging) return;
    const now = performance.now();
    const dt = Math.max(8, now - drag.lastTime);
    drag.vx = (e.clientX - drag.lastX) / dt;
    drag.vy = (e.clientY - drag.lastY) / dt;
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
    drag.lastTime = now;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const coords = worldToLatLng(
      drag.origCenterWorldX - dx,
      drag.origCenterWorldY - dy,
      cameraRef.current.zoom,
    );
    if (coords) {
      const next = { ...coords, zoom: cameraRef.current.zoom };
      cameraRef.current = next;
      setCamera(next);
    }
  };

  const onPointerUp = () => {
    const drag = dragRef.current;
    if (!drag) return;
    drag.dragging = false;
    const speed = Math.hypot(drag.vx, drag.vy);
    if (speed > 0.08) {
      const z = cameraRef.current.zoom;
      const curX = lngToWorldX(cameraRef.current.lng, z);
      const curY = latToWorldY(cameraRef.current.lat, z);
      const inertia = worldToLatLng(curX - drag.vx * 140, curY - drag.vy * 140, z);
      if (inertia) {
        animateCameraTo({ lat: inertia.lat, lng: inertia.lng, zoom: z }, 320);
      }
    }
  };

  return (
    <aside
      aria-label="Places Map"
      style={{
        height: "100%",
        width: "100%",
        padding: 0,
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div
        ref={containerRef}
        tabIndex={0}
        onMouseEnter={() => {
          isHoveredRef.current = true;
        }}
        onMouseLeave={() => {
          isHoveredRef.current = false;
        }}
        onFocus={() => {
          isFocusedRef.current = true;
        }}
        onBlur={() => {
          isFocusedRef.current = false;
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        style={{
          position: "relative",
          flex: 1,
          borderRadius: 24,
          overflow: "hidden",
          background: "#e7f1ee",
          boxShadow: "0 4px 24px rgba(0, 0, 0, 0.06)",
          cursor: "grab",
          userSelect: "none",
          outline: "none",
        }}
      >
        {/* Free Keyless Pastel Map Tiles (Esri World Street + OSM Fallback) */}
        <div style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
          {tiles.map((tile) => (
            <img
              key={tile.key}
              src={tile.url}
              alt=""
              draggable={false}
              onError={(e) => {
                const img = e.currentTarget;
                if (img.dataset.fallbackApplied) return;
                img.dataset.fallbackApplied = "1";
                img.src = tile.fallbackUrl;
              }}
              style={{
                position: "absolute",
                left: tile.left,
                top: tile.top,
                width: tile.size,
                height: tile.size,
              }}
            />
          ))}
        </div>

        {/* Top-Center "Search this area" Pill */}
        <div
          style={{
            position: "absolute",
            top: 14,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 20,
          }}
        >
          <button
            type="button"
            onClick={() => onSearchArea?.(location)}
            style={{
              border: "none",
              background: "#ffffff",
              color: "#111111",
              borderRadius: 9999,
              padding: "8px 16px",
              fontSize: 12.5,
              fontWeight: 600,
              boxShadow: "0 4px 16px rgba(0, 0, 0, 0.12)",
              cursor: "pointer",
              whiteSpace: "nowrap",
            }}
          >
            {loading ? "Locating places..." : "Search this area"}
          </button>
        </div>

        {/* Top-Right Close Pill */}
        <button
          type="button"
          aria-label="Close map"
          onClick={onClose}
          style={{
            position: "absolute",
            top: 14,
            right: 14,
            zIndex: 20,
            width: 34,
            height: 34,
            borderRadius: 9999,
            border: "none",
            background: "#ffffff",
            color: "#111111",
            fontSize: 17,
            fontWeight: 600,
            boxShadow: "0 4px 14px rgba(0, 0, 0, 0.12)",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          ×
        </button>

        {/* Google-Maps-Inspired Floating Circular Icon + Label Pill Pins */}
        {markers.map((marker, idx) => {
          const mx = lngToWorldX(marker.lng, zoom) - topLeftWorldX;
          const my = latToWorldY(marker.lat, zoom) - topLeftWorldY;
          if (mx < -80 || my < -60 || mx > size.width + 80 || my > size.height + 60) {
            return null;
          }
          const placeMeta = places[idx];
          const isSelected = activePlaceName === marker.name;
          const rating = toFiveScale(placeMeta?.rating);
          const emoji = getPlaceCategoryEmoji(placeMeta, location);

          return (
            <button
              key={`${marker.name}-${idx}`}
              type="button"
              onClick={() => onSelectPlace?.(marker.name)}
              style={{
                position: "absolute",
                left: mx,
                top: my,
                transform: "translate(-50%, -100%)",
                zIndex: isSelected ? 22 : 10 + idx,
                border: "none",
                background: "transparent",
                padding: 0,
                cursor: "pointer",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 4,
              }}
            >
              <span
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 9999,
                  background: isSelected ? "#2563eb" : "#181a20",
                  fontSize: 16,
                  lineHeight: 1,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  boxShadow: isSelected
                    ? "0 6px 18px rgba(37, 99, 235, 0.42)"
                    : "0 4px 12px rgba(0, 0, 0, 0.24)",
                  border: isSelected ? "2px solid #ffffff" : "2px solid rgba(255, 255, 255, 0.88)",
                }}
              >
                {emoji}
              </span>
              <span
                style={{
                  background: isSelected ? "#2563eb" : "rgba(24, 26, 32, 0.92)",
                  color: "#ffffff",
                  borderRadius: 9999,
                  padding: "3px 10px",
                  fontSize: 11.5,
                  fontWeight: 600,
                  boxShadow: "0 3px 10px rgba(0, 0, 0, 0.2)",
                  whiteSpace: "nowrap",
                  maxWidth: 175,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {marker.name}
                {rating ? ` · ★${rating}` : ""}
              </span>
            </button>
          );
        })}

        {/* Floating Left-Docked Place Detail Sheet (57% width, 60% height) */}
        {activePlaceDetail && (
          <div
            className="slide-panel-right"
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              position: "absolute",
              top: 12,
              left: 12,
              width: "57%",
              minWidth: 260,
              maxWidth: "calc(100% - 24px)",
              height: "60%",
              maxHeight: "calc(100% - 24px)",
              zIndex: 35,
              borderRadius: 20,
              background: "rgba(21, 24, 31, 0.96)",
              backdropFilter: "blur(18px)",
              color: "#f4f4f5",
              boxShadow: "0 18px 46px rgba(0, 0, 0, 0.34)",
              border: "1px solid rgba(255, 255, 255, 0.1)",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
              cursor: "default",
            }}
          >
            <div style={{ padding: "14px 14px 10px", display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 16, fontWeight: 700, color: "#ffffff", letterSpacing: "-0.02em", lineHeight: 1.25 }}>
                  {activePlaceDetail.name}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap", fontSize: 12, color: "#a1a1aa", marginTop: 4 }}>
                  {activePlaceDetail.rating !== undefined && (
                    <span style={{ color: "#fbbf24", fontWeight: 650 }}>
                      {toFiveScale(activePlaceDetail.rating)} ★
                    </span>
                  )}
                  {activePlaceDetail.reviewCount && (
                    <span>({activePlaceDetail.reviewCount.replace(/\s*reviews?/i, "")})</span>
                  )}
                  {activePlaceDetail.priceRange && <span>· {activePlaceDetail.priceRange}</span>}
                  {activePlaceDetail.ticketPriceRange && (
                    <span style={{ color: "#93c5fd", fontWeight: 600 }}>
                      · 🎟 {activePlaceDetail.ticketPriceRange}
                    </span>
                  )}
                </div>
                {(activePlaceDetail.cuisine || activePlaceDetail.address) && (
                  <div style={{ fontSize: 11.5, color: "#a1a1aa", marginTop: 2, lineHeight: 1.35 }}>
                    {[activePlaceDetail.cuisine, activePlaceDetail.address].filter(Boolean).join(" · ")}
                  </div>
                )}
                {activePlaceDetail.hoursNote && (
                  <div style={{ fontSize: 11.5, color: "#4ade80", fontWeight: 600, marginTop: 3 }}>
                    {activePlaceDetail.hoursNote}
                  </div>
                )}
              </div>

              <button
                type="button"
                aria-label="Close place details"
                onClick={() => setSheetHiddenFor(activePlaceDetail.name)}
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 9999,
                  border: "none",
                  background: "rgba(255, 255, 255, 0.12)",
                  color: "#e4e4e7",
                  fontSize: 15,
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                ×
              </button>
            </div>

            <div style={{ flex: 1, overflowY: "auto", padding: "0 14px 12px", display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
                <a
                  href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${activePlaceDetail.name} ${activePlaceDetail.address ?? ""} ${location}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    background: "rgba(255,255,255,0.1)",
                    color: "#ffffff",
                    textDecoration: "none",
                    borderRadius: 9999,
                    padding: "6px 12px",
                    fontSize: 11.5,
                    fontWeight: 600,
                    border: "1px solid rgba(255,255,255,0.12)",
                  }}
                >
                  Directions
                </a>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${activePlaceDetail.name} ${activePlaceDetail.address ?? ""} ${location}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    background: "rgba(255,255,255,0.1)",
                    color: "#ffffff",
                    textDecoration: "none",
                    borderRadius: 9999,
                    padding: "6px 12px",
                    fontSize: 11.5,
                    fontWeight: 600,
                    border: "1px solid rgba(255,255,255,0.12)",
                  }}
                >
                  Open in Google Maps
                </a>
                {activePlaceDetail.bookingLinks?.map((link, idx) => {
                  const href = safeHttp(link.url);
                  if (!href) return null;
                  return (
                    <a
                      key={`${link.label}-${idx}`}
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        background: "rgba(37, 99, 235, 0.28)",
                        color: "#93c5fd",
                        textDecoration: "none",
                        borderRadius: 9999,
                        padding: "6px 12px",
                        fontSize: 11.5,
                        fontWeight: 600,
                        border: "1px solid rgba(147, 197, 253, 0.3)",
                      }}
                    >
                      {link.label} ↗
                    </a>
                  );
                })}
              </div>

              <div style={{ width: "100%", height: 124, borderRadius: 14, overflow: "hidden", background: "#27272a", flexShrink: 0 }}>
                <img
                  src={safeHttp(activePlaceDetail.photoUrl) ?? MAP_THUMB_FALLBACK}
                  alt={activePlaceDetail.name}
                  onError={(e) => {
                    const img = e.currentTarget;
                    if (img.dataset.fallbackApplied) return;
                    img.dataset.fallbackApplied = "1";
                    img.src = MAP_THUMB_FALLBACK;
                  }}
                  style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                />
              </div>

              {activePlaceDetail.peopleLove && activePlaceDetail.peopleLove.length > 0 && (
                <div style={{ display: "grid", gap: 6 }}>
                  <div style={{ fontSize: 12, fontWeight: 650, color: "#e4e4e7" }}>
                    People love to order
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                    {activePlaceDetail.peopleLove.slice(0, 4).map((chip, i) => (
                      <span
                        key={i}
                        style={{
                          fontSize: 11,
                          fontWeight: 500,
                          color: "#e4e4e7",
                          background: "rgba(255,255,255,0.09)",
                          padding: "3px 9px",
                          borderRadius: 9999,
                        }}
                      >
                        {chip}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {activePlaceDetail.highlights && activePlaceDetail.highlights.length > 0 && (
                <div style={{ display: "grid", gap: 5 }}>
                  <div style={{ fontSize: 12, fontWeight: 650, color: "#e4e4e7" }}>
                    People go here for
                  </div>
                  <ul style={{ margin: 0, paddingLeft: 16, display: "grid", gap: 4, fontSize: 11.5, lineHeight: 1.45, color: "#d4d4d8" }}>
                    {activePlaceDetail.highlights
                      .filter((h) => !/^online reviews?:/i.test(h.trim()))
                      .slice(0, 3)
                      .map((hl, i) => (
                        <li key={i}>{hl}</li>
                      ))}
                  </ul>
                </div>
              )}

              {(() => {
                const reviewList =
                  activePlaceDetail.reviews && activePlaceDetail.reviews.length > 0
                    ? activePlaceDetail.reviews
                    : activePlaceDetail.topReview
                      ? [activePlaceDetail.topReview]
                      : [];
                if (reviewList.length === 0) return null;
                return (
                  <div style={{ display: "grid", gap: 6 }}>
                    <div style={{ fontSize: 12, fontWeight: 650, color: "#e4e4e7" }}>
                      Reviews ({reviewList.length})
                    </div>
                    <div
                      style={{
                        display: "flex",
                        gap: 10,
                        overflowX: "auto",
                        paddingBottom: 4,
                      }}
                    >
                      {reviewList.map((rev, rIdx) => {
                        const revHref = safeHttp(rev.sourceUrl);
                        return (
                          <div
                            key={`${rev.sourceName}-${rIdx}`}
                            style={{
                              minWidth: 240,
                              maxWidth: 256,
                              flexShrink: 0,
                              background: "rgba(255,255,255,0.06)",
                              borderRadius: 14,
                              padding: "10px 12px",
                              display: "flex",
                              flexDirection: "column",
                              justifyContent: "space-between",
                              gap: 8,
                            }}
                          >
                            <div style={{ display: "flex", gap: 7, alignItems: "flex-start" }}>
                              <span style={{ fontFamily: "Georgia, serif", fontSize: 22, lineHeight: 0.9, color: "#f472b6", fontWeight: 700 }}>&ldquo;</span>
                              <span style={{ fontSize: 11.5, lineHeight: 1.45, color: "#e4e4e7", fontStyle: "italic" }}>
                                {rev.snippet}
                              </span>
                            </div>
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                              <span style={{ fontSize: 10.5, color: "#a1a1aa" }}>
                                {rev.author} · {rev.rating}
                              </span>
                              {revHref ? (
                                <a
                                  href={revHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  style={{
                                    fontSize: 10.5,
                                    fontWeight: 600,
                                    color: "#93c5fd",
                                    background: "rgba(37, 99, 235, 0.25)",
                                    padding: "2px 8px",
                                    borderRadius: 9999,
                                    textDecoration: "none",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {rev.sourceName} ↗
                                </a>
                              ) : (
                                <span style={{ fontSize: 10.5, color: "#a1a1aa" }}>
                                  {rev.sourceName}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>

            <div style={{ padding: "10px 14px 14px", borderTop: "1px solid rgba(255,255,255,0.08)" }}>
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${activePlaceDetail.name} ${activePlaceDetail.address ?? ""} ${location}`)}`}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: "block",
                  width: "100%",
                  textAlign: "center",
                  background: "#2563eb",
                  color: "#ffffff",
                  textDecoration: "none",
                  borderRadius: 9999,
                  padding: "9px 14px",
                  fontSize: 12.5,
                  fontWeight: 600,
                }}
              >
                Open in Google Maps
              </a>
            </div>
          </div>
        )}

        {/* Bottom-Right Zoom Controls (+ Hint for Ctrl+Enter / Scroll) */}
        <div
          style={{
            position: "absolute",
            right: 14,
            bottom: 24,
            zIndex: 20,
            display: "flex",
            flexDirection: "column",
            background: "#ffffff",
            borderRadius: 14,
            overflow: "hidden",
            boxShadow: "0 4px 16px rgba(0, 0, 0, 0.14)",
          }}
        >
          <button
            type="button"
            aria-label="Zoom in (Ctrl+Enter)"
            title="Zoom in (Ctrl+Enter or scroll)"
            onClick={() => animateCameraTo({ zoom: cameraRef.current.zoom + 1 }, 280)}
            style={{
              width: 36,
              height: 36,
              border: "none",
              borderBottom: "1px solid #efefed",
              background: "#ffffff",
              color: "#111111",
              fontSize: 18,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            +
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            title="Zoom out (Ctrl+- or scroll)"
            onClick={() => animateCameraTo({ zoom: cameraRef.current.zoom - 1 }, 280)}
            style={{
              width: 36,
              height: 36,
              border: "none",
              background: "#ffffff",
              color: "#111111",
              fontSize: 18,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            −
          </button>
        </div>

        {/* Attribution */}
        <div
          style={{
            position: "absolute",
            left: 12,
            bottom: 8,
            zIndex: 15,
            fontSize: 10,
            color: "#52525b",
            background: "rgba(255, 255, 255, 0.8)",
            padding: "2px 7px",
            borderRadius: 6,
          }}
        >
          © Esri · OpenStreetMap
        </div>
      </div>
    </aside>
  );
}

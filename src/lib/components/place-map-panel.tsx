"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { BrandMark } from "@/components/brand-mark";
import { PlaceMapBasemap } from "@/lib/components/place-map-basemap";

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
  id: string;
  name: string;
  lat: number;
  lng: number;
  exact: boolean;
}

function placeEntityId(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

function MapReviewCarousel({ reviews }: { reviews: MapPlaceReview[] }) {
  const [idx, setIdx] = useState(0);
  if (reviews.length === 0) return null;
  const safeIdx = Math.min(idx, reviews.length - 1);
  const rev = reviews[safeIdx];
  const revHref = safeHttp(rev.sourceUrl);
  const hasPrev = safeIdx > 0;
  const hasNext = safeIdx < reviews.length - 1;

  return (
    <div style={{ display: "grid", gap: 6 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 650, color: "#18181b" }}>
          Reviews ({reviews.length})
        </span>
        {reviews.length > 1 && (
          <div className="oui-review-carousel-controls">
            <span style={{ fontSize: 11, color: "#71717a", fontVariantNumeric: "tabular-nums", marginRight: 2 }}>
              {safeIdx + 1} / {reviews.length}
            </span>
            <button
              type="button"
              className="oui-review-arrow-btn"
              disabled={!hasPrev}
              aria-label="Previous review"
              onClick={() => setIdx(Math.max(0, safeIdx - 1))}
            >
              <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m12.5 15-5-5 5-5" />
              </svg>
            </button>
            <button
              type="button"
              className="oui-review-arrow-btn"
              disabled={!hasNext}
              aria-label="Next review"
              onClick={() => setIdx(Math.min(reviews.length - 1, safeIdx + 1))}
            >
              <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m7.5 15 5-5-5-5" />
              </svg>
            </button>
          </div>
        )}
      </div>

      <div
        role="region"
        aria-label="Venue reviews"
        tabIndex={reviews.length > 1 ? 0 : undefined}
        onKeyDown={(e) => {
          if (reviews.length <= 1) return;
          if (e.key === "ArrowLeft" && hasPrev) {
            e.preventDefault();
            setIdx(safeIdx - 1);
          } else if (e.key === "ArrowRight" && hasNext) {
            e.preventDefault();
            setIdx(safeIdx + 1);
          }
        }}
        style={{
          background: "#f7f7f5",
          borderRadius: 14,
          padding: "11px 13px",
          display: "grid",
          gap: 8,
          minHeight: 82,
        }}
      >
        <div style={{ fontSize: 12, lineHeight: 1.48, color: "#27272a", fontStyle: "italic" }}>
          &ldquo;{rev.snippet}&rdquo;
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
          <span style={{ fontSize: 11, color: "#6b6b70" }}>
            {[rev.author, rev.rating].filter(Boolean).join(" · ")}
          </span>
          {revHref ? (
            <a
              href={revHref}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                fontSize: 10.5,
                fontWeight: 600,
                color: "#1a56db",
                background: "#eff6ff",
                padding: "2px 8px",
                borderRadius: 9999,
                textDecoration: "none",
                whiteSpace: "nowrap",
              }}
            >
              {rev.sourceName} ↗
            </a>
          ) : (
            <span style={{ fontSize: 10.5, color: "#6b6b70" }}>{rev.sourceName}</span>
          )}
        </div>
      </div>
    </div>
  );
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
  const [unlocatedIds, setUnlocatedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [loading, setLoading] = useState(false);
  const placesRef = useRef(places);
  placesRef.current = places;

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
      if (e.target instanceof Element && e.target.closest("[data-map-overlay], .maplibregl-ctrl-attrib")) return;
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
      if (!isHoveredRef.current && !containerRef.current?.contains(document.activeElement)) return;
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
    const currentPlaces = placesRef.current;

    async function geocode() {
      const preResolved: GeocodedMarker[] = [];
      for (const p of currentPlaces) {
        if (
          typeof p.lat === "number" &&
          Number.isFinite(p.lat) &&
          typeof p.lng === "number" &&
          Number.isFinite(p.lng) &&
          Math.abs(p.lat) <= 90 &&
          Math.abs(p.lng) <= 180
        ) {
          preResolved.push({
            id: placeEntityId(p.name),
            name: p.name,
            lat: p.lat,
            lng: p.lng,
            exact: true,
          });
        }
      }

      if (preResolved.length > 0) {
        const avgLat = preResolved.reduce((acc, m) => acc + m.lat, 0) / preResolved.length;
        const avgLng = preResolved.reduce((acc, m) => acc + m.lng, 0) / preResolved.length;
        animateCameraTo({ lat: avgLat, lng: avgLng, zoom: 13 }, 460);
        setMarkers(preResolved);
      }

      if (preResolved.length === currentPlaces.length && preResolved.length > 0) {
        setUnlocatedIds(new Set());
        setLoading(false);
        return;
      }

      const preIds = new Set(preResolved.map((m) => m.id));
      setLoading(true);
      try {
        const res = await fetch("/api/geocode", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: placesKey,
          signal: controller.signal,
        });
        if (!res.ok) {
          if (!cancelled) {
            setMarkers(preResolved);
            setUnlocatedIds(
              new Set(
                currentPlaces
                  .map((p) => placeEntityId(p.name))
                  .filter((id) => !preIds.has(id)),
              ),
            );
          }
          return;
        }
        const data = (await res.json()) as {
          center?: { lat: number; lng: number } | null;
          markers?: Array<{ name: string; lat: number; lng: number; exact: boolean }>;
          unlocated?: string[];
        };
        if (cancelled) return;
        const merged: GeocodedMarker[] = [...preResolved];
        if (Array.isArray(data.markers)) {
          for (const marker of data.markers) {
            const id = placeEntityId(marker.name);
            if (preIds.has(id) || merged.some((m) => m.id === id)) continue;
            if (Number.isFinite(marker.lat) && Number.isFinite(marker.lng)) {
              merged.push({ ...marker, id });
            }
          }
        }
        setMarkers(merged);
        const locatedIds = new Set(merged.map((m) => m.id));
        const missing = new Set<string>();
        for (const p of currentPlaces) {
          const id = placeEntityId(p.name);
          if (!locatedIds.has(id)) missing.add(id);
        }
        if (Array.isArray(data.unlocated)) {
          for (const name of data.unlocated) missing.add(placeEntityId(name));
        }
        setUnlocatedIds(missing);

        if (preResolved.length === 0) {
          if (merged.length > 0) {
            const avgLat = merged.reduce((acc, m) => acc + m.lat, 0) / merged.length;
            const avgLng = merged.reduce((acc, m) => acc + m.lng, 0) / merged.length;
            animateCameraTo({ lat: avgLat, lng: avgLng, zoom: 13 }, 460);
          } else if (data.center) {
            animateCameraTo({ lat: data.center.lat, lng: data.center.lng, zoom: 13 }, 460);
          }
        }
      } catch {
        // Ignore aborts cleanly.
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    if (currentPlaces.length > 0) {
      void geocode();
    } else {
      setMarkers([]);
      setUnlocatedIds(new Set());
    }
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [placesKey]);

  const activeEntityId = activePlaceName ? placeEntityId(activePlaceName) : null;
  const prevActiveEntityRef = useRef<string | null>(activeEntityId);

  useEffect(() => {
    if (prevActiveEntityRef.current !== activeEntityId) {
      prevActiveEntityRef.current = activeEntityId;
      setSheetHiddenFor(null);
    }
    if (!activeEntityId) return;
    const found = markers.find((m) => m.id === activeEntityId);
    if (found) {
      // Gently center the selected pin beside the expanded card without pushing sibling pins off-screen.
      const targetZoom = Math.max(cameraRef.current.zoom, 13.8);
      const scale = TILE_SIZE * Math.pow(2, targetZoom);
      const pinWorldX = lngToWorldX(found.lng, targetZoom);
      const shiftedWorldX = pinWorldX - size.width * 0.16;
      const shiftedLng = (shiftedWorldX / scale) * 360 - 180;
      animateCameraTo({ lat: found.lat, lng: shiftedLng, zoom: targetZoom }, 460);
    }
  }, [activeEntityId, markers, size.width]);

  const activePlaceDetail = useMemo(
    () =>
      activeEntityId && sheetHiddenFor !== activeEntityId
        ? places.find((p) => placeEntityId(p.name) === activeEntityId) ?? null
        : null,
    [activeEntityId, places, sheetHiddenFor],
  );

  const [placePhoto, setPlacePhoto] = useState<{ query: string; imageUrl: string; pageUrl: string | null } | null>(null);
  const [failedPhotoUrls, setFailedPhotoUrls] = useState<ReadonlySet<string>>(() => new Set());
  const [loadedDetailPhotoUrls, setLoadedDetailPhotoUrls] = useState<ReadonlySet<string>>(() => new Set());
  const detailImgRef = useRef<HTMLImageElement>(null);
  const [photoLoading, setPhotoLoading] = useState(false);
  const photoQuery = activePlaceDetail && !safeHttp(activePlaceDetail.photoUrl)
    ? [activePlaceDetail.name, location].filter(Boolean).join(" ")
    : null;
  useEffect(() => {
    if (!photoQuery) {
      setPhotoLoading(false);
      return;
    }
    setPhotoLoading(true);
    const controller = new AbortController();
    void fetch("/api/place-photo?q=" + encodeURIComponent(photoQuery), { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((photo) => {
        const imageUrl = typeof photo?.imageUrl === "string" ? safeHttp(photo.imageUrl) : null;
        if (!controller.signal.aborted && imageUrl) {
          setPlacePhoto({ query: photoQuery, imageUrl, pageUrl: typeof photo?.pageUrl === "string" ? safeHttp(photo.pageUrl) : null });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setPhotoLoading(false);
      });
    return () => controller.abort();
  }, [photoQuery]);
  const selectedPhoto = placePhoto?.query === photoQuery ? placePhoto : null;
  const activeDetailPhotoUrl = activePlaceDetail
    ? safeHttp(activePlaceDetail.photoUrl) ?? selectedPhoto?.imageUrl ?? null
    : null;
  useEffect(() => {
    const el = detailImgRef.current;
    if (
      activeDetailPhotoUrl &&
      el &&
      el.complete &&
      el.naturalWidth > 0 &&
      el.currentSrc === activeDetailPhotoUrl
    ) {
      setLoadedDetailPhotoUrls((prev) => {
        if (prev.has(activeDetailPhotoUrl)) return prev;
        const next = new Set(prev);
        next.add(activeDetailPhotoUrl);
        return next;
      });
    }
  }, [activeDetailPhotoUrl]);

  function selectPlace(name: string) {
    setSheetHiddenFor(null);
    onSelectPlace?.(name);
  }

  const worldCenterX = lngToWorldX(center.lng, zoom);
  const worldCenterY = latToWorldY(center.lat, zoom);
  const topLeftWorldX = worldCenterX - size.width / 2;
  const topLeftWorldY = worldCenterY - size.height / 2;

  const worldToLatLng = (wx: number, wy: number, z: number): { lat: number; lng: number } | null => {
    const scale = TILE_SIZE * Math.pow(2, z);
    const lng = (wx / scale) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * wy) / scale;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button, a, [data-map-overlay], .maplibregl-ctrl-attrib")) return;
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
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        style={{
          position: "relative",
          flex: 1,
          borderRadius: 24,
          overflow: "hidden",
          background: "#f2f2ef",
          border: "1px solid rgba(17, 17, 17, 0.06)",
          boxShadow: "0 4px 20px rgba(0, 0, 0, 0.05)",
          cursor: "grab",
          userSelect: "none",
          outline: "none",
        }}
      >
        <PlaceMapBasemap camera={camera} />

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
          <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.7" strokeLinecap="round"><path d="m5 5 14 14M19 5 5 19"/></svg>
        </button>

        {/* Google-Maps-Inspired Floating Circular Icon + Label Pill Pins */}
        {markers.map((marker, idx) => {
          const mx = lngToWorldX(marker.lng, zoom) - topLeftWorldX;
          const my = latToWorldY(marker.lat, zoom) - topLeftWorldY;
          if (mx < -240 || my < -160 || mx > size.width + 240 || my > size.height + 160) {
            return null;
          }
          const placeMeta = places.find((place) => placeEntityId(place.name) === marker.id);
          const isSelected = activeEntityId === marker.id;
          const rating = toFiveScale(placeMeta?.rating);
          const emoji = getPlaceCategoryEmoji(placeMeta, location);

          return (
            <button
              key={marker.id}
              type="button"
              onClick={() => selectPlace(placeMeta?.name ?? marker.name)}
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
                  width: isSelected ? 38 : 34,
                  height: isSelected ? 38 : 34,
                  borderRadius: 9999,
                  background: isSelected ? "#2563eb" : "#181a20",
                  fontSize: isSelected ? 17 : 16,
                  lineHeight: 1,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  boxShadow: isSelected
                    ? "0 8px 22px rgba(37, 99, 235, 0.44)"
                    : "0 4px 12px rgba(0, 0, 0, 0.24)",
                  border: isSelected ? "2px solid #ffffff" : "2px solid rgba(255, 255, 255, 0.88)",
                  transition: "width 180ms cubic-bezier(0.22, 1, 0.36, 1), height 180ms cubic-bezier(0.22, 1, 0.36, 1), background-color 140ms ease",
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
                  maxWidth: 180,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {marker.name}
                {rating ? ` · ★${rating}` : ""}
                {!marker.exact ? " (approx)" : ""}
              </span>
            </button>
          );
        })}

        {/* Single Persistent Floating Card: smoothly expands in place from Places List to Venue Details */}
        {places.length > 0 && (
          <section
            role="region"
            aria-label={activePlaceDetail ? activePlaceDetail.name : "Places on the map"}
            className="oui-map-smart-card"
            data-expanded={activePlaceDetail ? "true" : "false"}
            data-map-overlay
            onPointerDown={(e) => e.stopPropagation()}
          >
            {!activePlaceDetail ? (
              <>
                <div style={{ padding: "12px 14px 8px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <h3 style={{ margin: 0, fontSize: 13, fontWeight: 650, color: "#111111", letterSpacing: "-0.015em" }}>
                    Places
                  </h3>
                  <span style={{ fontSize: 11.5, fontWeight: 550, color: "#71717a", fontVariantNumeric: "tabular-nums" }}>
                    {places.length}
                  </span>
                </div>
                <ul className="oui-map-smart-list">
                  {places.map((place, index) => {
                    const id = placeEntityId(place.name);
                    const isUnlocated = unlocatedIds.has(id) && !markers.some((m) => m.id === id);
                    return (
                      <li key={`${id}-${index}`}>
                        <button
                          type="button"
                          aria-pressed={activeEntityId === id}
                          onClick={() => selectPlace(place.name)}
                        >
                          <strong style={{ fontSize: 13, fontWeight: 600, color: "#111111" }}>{place.name}</strong>
                          <span style={{ color: "#6b6b70", fontSize: 11.5, overflowWrap: "anywhere" }}>
                            {[
                              place.rating !== undefined ? `★ ${toFiveScale(place.rating)}` : "",
                              place.cuisine || place.tag,
                              place.priceRange || place.ticketPriceRange,
                            ].filter(Boolean).join(" · ") || place.address || "View details"}
                          </span>
                          {isUnlocated && (
                            <span style={{ color: "#92400e", fontSize: 10.5, fontWeight: 550, marginTop: 1 }}>
                              Location unverified on map
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : (
              <div key={placeEntityId(activePlaceDetail.name)} className="oui-map-card-reveal" style={{ display: "flex", flexDirection: "column", minHeight: 0, flex: 1 }}>
                <div style={{ padding: "12px 14px 8px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, borderBottom: "1px solid #f0f0ee" }}>
                  <button
                    type="button"
                    aria-label="Back to places"
                    onClick={() => setSheetHiddenFor(placeEntityId(activePlaceDetail.name))}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      border: "none",
                      background: "#f4f4f5",
                      color: "#18181b",
                      borderRadius: 9999,
                      width: 32, height: 32, justifyContent: "center",
                      fontSize: 11.5,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M10 5 3 12l7 7M4 12h17"/></svg>
                  </button>

                  <button
                    type="button"
                    aria-label="Collapse place details"
                    title="Back to places"
                    onClick={() => setSheetHiddenFor(placeEntityId(activePlaceDetail.name))}
                    style={{
                      width: 32, height: 32,
                      borderRadius: 9999,
                      border: "none",
                      background: "#f4f4f5",
                      color: "#3f3f46",
                      fontSize: 15,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.7" strokeLinecap="round"><path d="m5 5 14 14M19 5 5 19"/></svg>
                  </button>
                </div>

                <div style={{ padding: "12px 14px 10px", display: "grid", gap: 4 }}>
                  <div style={{ fontSize: 17, fontWeight: 700, color: "#111111", letterSpacing: "-0.022em", lineHeight: 1.22 }}>
                    {activePlaceDetail.name}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap", fontSize: 12, color: "#6b6b70" }}>
                    {activePlaceDetail.rating !== undefined && (
                      <span style={{ color: "#111111", fontWeight: 650 }}>
                        <span style={{ color: "#f59e0b" }}>★</span> {toFiveScale(activePlaceDetail.rating)}
                      </span>
                    )}
                    {typeof activePlaceDetail.reviewCount === "string" && activePlaceDetail.reviewCount.trim() && (
                      <span>({activePlaceDetail.reviewCount.replace(/\s*reviews?/i, "")})</span>
                    )}
                    {activePlaceDetail.priceRange && <span>· {activePlaceDetail.priceRange}</span>}
                    {activePlaceDetail.ticketPriceRange && (
                      <span style={{ color: "#1d4ed8", fontWeight: 600 }}>
                        · {activePlaceDetail.ticketPriceRange}
                      </span>
                    )}
                  </div>
                  {(activePlaceDetail.cuisine || activePlaceDetail.address) && (
                    <div style={{ fontSize: 11.5, color: "#6b6b70", lineHeight: 1.35 }}>
                      {[activePlaceDetail.cuisine, activePlaceDetail.address].filter(Boolean).join(" · ")}
                    </div>
                  )}
                  {activePlaceDetail.hoursNote && (
                    <div style={{ fontSize: 11.5, color: "#15803d", fontWeight: 600 }}>
                      {activePlaceDetail.hoursNote}
                    </div>
                  )}
                </div>

                <div style={{ flex: 1, overflowY: "auto", overscrollBehavior: "contain", padding: "0 14px 12px", display: "flex", flexDirection: "column", gap: 12 }}>
                  <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
                    <a
                      href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${activePlaceDetail.name} ${activePlaceDetail.address ?? ""} ${location}`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        background: "#f4f4f5",
                        color: "#18181b",
                        textDecoration: "none",
                        borderRadius: 9999,
                        padding: "6px 12px",
                        fontSize: 11.5,
                        fontWeight: 600,
                        border: "1px solid rgba(17, 17, 17, 0.06)",
                      }}
                    >
                      Directions
                    </a>
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${activePlaceDetail.name} ${activePlaceDetail.address ?? ""} ${location}`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        background: "#f4f4f5",
                        color: "#18181b",
                        textDecoration: "none",
                        borderRadius: 9999,
                        padding: "6px 12px",
                        fontSize: 11.5,
                        fontWeight: 600,
                        border: "1px solid rgba(17, 17, 17, 0.06)",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                      }}
                    >
                      <BrandMark hint="google maps" size={12} />
                      <span>Google Maps</span>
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
                            background: "#18181b",
                            color: "#ffffff",
                            textDecoration: "none",
                            borderRadius: 9999,
                            padding: "6px 12px",
                            fontSize: 11.5,
                            fontWeight: 600,
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                          }}
                        >
                          <BrandMark url={href} hint={link.label} size={12} />
                          <span>{link.label}</span>
                        </a>
                      );
                    })}
                  </div>

                  {(() => {
                    const detailPhotoUrl = activeDetailPhotoUrl;
                    const photoOk = Boolean(detailPhotoUrl && !failedPhotoUrls.has(detailPhotoUrl));
                    if (!photoOk && photoLoading) {
                      return (
                        <div
                          className="oui-image-shimmer"
                          aria-label="Loading venue photo"
                          style={{ width: "100%", height: 146, borderRadius: 16, flexShrink: 0 }}
                        />
                      );
                    }
                    if (!photoOk || !detailPhotoUrl) return null;
                    const isLoaded = loadedDetailPhotoUrls.has(detailPhotoUrl);
                    return (
                      <div style={{ display: "grid", gap: 4, flexShrink: 0 }}>
                        <div style={{ position: "relative", width: "100%", height: 146, borderRadius: 16, overflow: "hidden", background: "#f2f2f0" }}>
                          {!isLoaded && (
                            <div className="oui-image-shimmer" aria-hidden="true" style={{ position: "absolute", inset: 0 }} />
                          )}
                          <img
                            ref={detailImgRef}
                            src={detailPhotoUrl}
                            alt={activePlaceDetail.name}
                            loading="eager"
                            referrerPolicy="no-referrer"
                            onLoad={() =>
                              setLoadedDetailPhotoUrls((prev) => {
                                if (prev.has(detailPhotoUrl)) return prev;
                                const next = new Set(prev);
                                next.add(detailPhotoUrl);
                                return next;
                              })
                            }
                            onError={() =>
                              setFailedPhotoUrls((prev) => {
                                if (prev.has(detailPhotoUrl)) return prev;
                                const next = new Set(prev);
                                next.add(detailPhotoUrl);
                                return next;
                              })
                            }
                            style={{
                              width: "100%",
                              height: "100%",
                              objectFit: "cover",
                              display: "block",
                              opacity: isLoaded ? 1 : 0,
                              transition: "opacity 200ms ease",
                            }}
                          />
                        </div>
                        {selectedPhoto?.pageUrl && (
                          <a className="oui-map-photo-source" href={selectedPhoto.pageUrl} target="_blank" rel="noopener noreferrer">Photo source</a>
                        )}
                      </div>
                    );
                  })()}

                  {activePlaceDetail.peopleLove && activePlaceDetail.peopleLove.length > 0 && (
                    <div style={{ display: "grid", gap: 6 }}>
                      <div style={{ fontSize: 12, fontWeight: 650, color: "#18181b" }}>
                        Highlights
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                        {activePlaceDetail.peopleLove.slice(0, 5).map((chip, i) => (
                          <span
                            key={i}
                            style={{
                              fontSize: 11,
                              fontWeight: 520,
                              color: "#27272a",
                              background: "#f4f4f5",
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
                    <ul style={{ margin: 0, paddingLeft: 16, display: "grid", gap: 4, fontSize: 11.5, lineHeight: 1.45, color: "#3f3f46" }}>
                      {activePlaceDetail.highlights
                        .filter((h) => !/^online reviews?:/i.test(h.trim()))
                        .slice(0, 3)
                        .map((hl, i) => (
                          <li key={i}>{hl}</li>
                        ))}
                    </ul>
                  )}

                  {(() => {
                    const reviewList =
                      activePlaceDetail.reviews && activePlaceDetail.reviews.length > 0
                        ? activePlaceDetail.reviews
                        : activePlaceDetail.topReview
                          ? [activePlaceDetail.topReview]
                          : [];
                    return (
                      <MapReviewCarousel
                        key={placeEntityId(activePlaceDetail.name)}
                        reviews={reviewList}
                      />
                    );
                  })()}
                </div>

                <div style={{ padding: "10px 14px 14px", borderTop: "1px solid #ececea" }}>
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${activePlaceDetail.name} ${activePlaceDetail.address ?? ""} ${location}`)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      display: "block",
                      width: "100%",
                      textAlign: "center",
                      background: "#18181b",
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
          </section>
        )}

        {/* Bottom-Right Light Zoom Controls (+ Hint for Ctrl+Enter / Scroll) */}
        <div
          style={{
            position: "absolute",
            right: 14,
            bottom: 24,
            zIndex: 20,
            display: "flex",
            flexDirection: "column",
            background: "#ffffff",
            border: "1px solid rgba(17, 17, 17, 0.08)",
            borderRadius: 12,
            overflow: "hidden",
            boxShadow: "0 4px 14px rgba(15, 23, 42, 0.09)",
          }}
        >
          <button
            type="button"
            aria-label="Zoom in (Ctrl+Enter)"
            title="Zoom in (Ctrl+Enter or scroll)"
            onClick={() => animateCameraTo({ zoom: cameraRef.current.zoom + 1 }, 280)}
            style={{
              width: 34,
              height: 34,
              border: "none",
              borderBottom: "1px solid #ececea",
              background: "#ffffff",
              color: "#18181b",
              fontSize: 17,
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
              width: 34,
              height: 34,
              border: "none",
              background: "#ffffff",
              color: "#18181b",
              fontSize: 17,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            −
          </button>
        </div>


      </div>
    </aside>
  );
}

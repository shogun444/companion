"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as MapInstance } from "maplibre-gl";

type Camera = { lat: number; lng: number; zoom: number };
const LIGHT_MAP_STYLE = "https://tiles.openfreemap.org/styles/positron";

export function PlaceMapBasemap({ camera }: { camera: Camera }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapInstance | null>(null);
  const currentCamera = useRef(camera);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    currentCamera.current = camera;
    // The existing overlay projects on 256 px tiles. MapLibre uses a 512 px world.
    map.current?.jumpTo({ center: [camera.lng, camera.lat], zoom: camera.zoom - 1 });
  }, [camera]);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    let cancelled = false;
    let loaded = false;
    let observer: ResizeObserver | undefined;
    const stallTimer = window.setTimeout(() => {
      if (!cancelled && !loaded) setUnavailable(true);
    }, 10000);
    void import("maplibre-gl").then(({ Map, setWorkerUrl }) => {
      if (cancelled) return;
      setWorkerUrl(new URL("/api/map-worker", window.location.origin).href);
      const { lat, lng, zoom } = currentCamera.current;
      const instance = new Map({
        container: element,
        style: LIGHT_MAP_STYLE,
        center: [lng, lat],
        zoom: zoom - 1,
        minZoom: 7,
        maxZoom: 19,
        interactive: false,
        attributionControl: { compact: true },
      });
      map.current = instance;
      observer = new ResizeObserver(() => instance.resize());
      observer.observe(element);
      instance.on("error", () => {
        if (!cancelled && !instance.getStyle()?.layers?.length) setUnavailable(true);
      });
      instance.on("load", () => {
        if (cancelled) return;
        loaded = true;
        window.clearTimeout(stallTimer);
        setUnavailable(false);
        instance.resize();
      });
    }).catch(() => {
      if (!cancelled) setUnavailable(true);
    });
    return () => {
      cancelled = true;
      window.clearTimeout(stallTimer);
      observer?.disconnect();
      map.current?.remove();
      map.current = null;
    };
  }, []);

  return (
    <>
      <div ref={container} className="oui-map-basemap" />
      {unavailable && <p className="oui-map-unavailable" role="status">The map couldn’t load. You can still browse places.</p>}
    </>
  );
}

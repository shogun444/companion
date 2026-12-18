"use client";

import { useEffect, useMemo, useState } from "react";

export type DecisionDomain = "movie" | "place" | "product" | "trip" | "general";

export interface ReviewQuote {
  author: string;
  rating: string;
  snippet: string;
  sourceName: string;
  sourceUrl: string;
}

export interface PlaceBookingLink {
  label: string;
  url: string;
}

export interface NearbyVenuePin {
  name: string;
  address?: string;
  lat?: number;
  lng?: number;
  formats?: string;
}

export interface RankedPlaceItem {
  rank: number;
  name: string;
  overallScore: number;
  priceRange?: string;
  ticketPriceRange?: string;
  address?: string;
  lat?: number;
  lng?: number;
  qualityScore: number;
  cleanlinessScore: number;
  valueScore: number;
  verdict: string;
  imageUrl?: string;
  cuisineOrCategory?: string;
  hoursNote?: string;
  highlights?: string[];
  highlightTag?: string;
  reviewCount?: string;
  peopleLove?: string[];
  mapUrl?: string;
  bookingLinks?: PlaceBookingLink[];
  culturalNote?: string;
  releaseInfo?: string;
  synopsis?: string;
  ticketTiers?: string[];
  nearbyVenues?: NearbyVenuePin[];
  bestFor?: string;
  specs?: string[];
  buzzLabel?: string;
  reviews: ReviewQuote[];
}

export interface OtherRecommendation {
  name: string;
  tag: string;
  note: string;
  rating?: number;
}

export interface ReviewRankCardProps {
  title: string;
  location: string;
  category?: string;
  items: RankedPlaceItem[];
  otherRecommendations?: OtherRecommendation[];
  domain?: DecisionDomain;
}

export type DecisionCardProps = ReviewRankCardProps;

type SortKey = "overall" | "loved" | "popular" | "value";

function safeHttpUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:"
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

/** Normalizes any 10-point score down to /5 so ratings always display out of 5. */
function toFiveScale(score: number): number {
  if (!Number.isFinite(score)) return 4.5;
  return score > 5 ? Number((score / 2).toFixed(1)) : Number(score.toFixed(1));
}

function hasValidCoords(item: { lat?: number; lng?: number }): boolean {
  return (
    typeof item.lat === "number" &&
    Number.isFinite(item.lat) &&
    typeof item.lng === "number" &&
    Number.isFinite(item.lng) &&
    Math.abs(item.lat) <= 90 &&
    Math.abs(item.lng) <= 180
  );
}

function resolveDomain(
  explicitDomain: DecisionDomain | undefined,
  title: string,
  category: string | undefined,
  items: RankedPlaceItem[],
): DecisionDomain {
  if (explicitDomain) return explicitDomain;
  const blob = `${title} ${category ?? ""}`.toLowerCase();
  if (
    items.some(
      (i) =>
        Boolean(i.releaseInfo) ||
        Boolean(i.synopsis) ||
        (i.ticketTiers && i.ticketTiers.length > 0) ||
        (i.nearbyVenues && i.nearbyVenues.length > 0),
    ) ||
    /\b(movie|movies|film|cinema|hollywood|bollywood|showtime|theaters?|theatres?)\b/i.test(
      blob,
    )
  ) {
    return "movie";
  }
  const hasGeo = items.some((i) => hasValidCoords(i));
  if (
    !hasGeo &&
    (items.some((i) => Boolean(i.bestFor) || (i.specs && i.specs.length > 0)) ||
      /\b(product|moisturizer|cream|serum|cleanser|sunscreen|skincare|beauty|laptop|phone|headphone|earbud|monitor|camera|gadget|gear|appliance|mattress|chair)\b/i.test(
        blob,
      ))
  ) {
    return "product";
  }
  if (/\b(trip|itinerary|travel|vacation|getaway|tour)\b/i.test(blob)) {
    return "trip";
  }
  if (
    hasGeo ||
    /\b(restaurant|restaurants|food|dining|cafe|coffee|landmark|heritage|monument|place|places|hotel|resort|park|beach|visit)\b/i.test(
      blob,
    )
  ) {
    return "place";
  }
  return "general";
}

function tagColors(tag?: string): { bg: string; color: string } {
  const lower = (tag ?? "").toLowerCase();
  if (
    lower.includes("loved") ||
    lower.includes("favorite") ||
    lower.includes("iconic") ||
    lower.includes("top pick") ||
    lower.includes("watch")
  ) {
    return { bg: "#fce7f3", color: "#9d174d" };
  }
  if (lower.includes("value") || lower.includes("budget") || lower.includes("dermatologist")) {
    return { bg: "#dcfce7", color: "#166534" };
  }
  if (lower.includes("popular") || lower.includes("trending") || lower.includes("buzz")) {
    return { bg: "#dbeafe", color: "#1d4ed8" };
  }
  if (lower.includes("heritage") || lower.includes("history") || lower.includes("sci-fi")) {
    return { bg: "#ede9fe", color: "#5b21b6" };
  }
  return { bg: "#fef3c7", color: "#92400e" };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function getDomainFallbackSvg(domain: DecisionDomain, name: string): string {
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "UI";

  let bg1 = "#eef2ff";
  let bg2 = "#e0e7ff";
  let accent = "#4f46e5";
  const w = domain === "movie" ? 124 : 136;
  const h = domain === "movie" ? 172 : 136;
  const cx = Math.round(w / 2);
  let glyph = `<circle cx="${cx}" cy="58" r="18" fill="none" stroke="${accent}" stroke-width="2.5"/><text x="${cx}" y="63" text-anchor="middle" font-family="system-ui, sans-serif" font-size="13" font-weight="700" fill="${accent}">${escapeXml(initials)}</text>`;

  if (domain === "movie") {
    bg1 = "#1e1b4b";
    bg2 = "#312e81";
    accent = "#c7d2fe";
    glyph = `<rect x="34" y="48" width="56" height="44" rx="8" fill="none" stroke="${accent}" stroke-width="2.5"/><line x1="34" y1="62" x2="90" y2="62" stroke="${accent}" stroke-width="2"/><polygon points="57,74 57,86 70,80" fill="${accent}"/><text x="${cx}" y="120" text-anchor="middle" font-family="system-ui, sans-serif" font-size="13" font-weight="700" fill="${accent}">${escapeXml(initials)}</text>`;
  } else if (domain === "product") {
    bg1 = "#f8fafc";
    bg2 = "#e2e8f0";
    accent = "#0f172a";
    glyph = `<rect x="52" y="34" width="32" height="10" rx="3" fill="none" stroke="${accent}" stroke-width="2.4"/><rect x="44" y="47" width="48" height="52" rx="10" fill="#ffffff" stroke="${accent}" stroke-width="2.4"/><text x="${cx}" y="77" text-anchor="middle" font-family="system-ui, sans-serif" font-size="13" font-weight="700" fill="${accent}">${escapeXml(initials)}</text>`;
  } else if (domain === "place" || domain === "trip") {
    bg1 = "#ecfdf5";
    bg2 = "#d1fae5";
    accent = "#047857";
    glyph = `<path d="M68 32c-13.2 0-24 10.4-24 23.5 0 16.5 24 39.5 24 39.5s24-23 24-39.5C92 42.4 81.2 32 68 32z" fill="#ffffff" stroke="${accent}" stroke-width="2.5"/><circle cx="68" cy="55" r="7.5" fill="${accent}"/>`;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bg1}"/><stop offset="100%" stop-color="${bg2}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/>${glyph}</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * Module-level cache keyed by entity query so streaming re-renders or image errors
 * NEVER re-trigger infinite fetch/shimmer loops.
 */
const PHOTO_CACHE = new Map<string, string>();

function ShimmerPlacePhoto({
  domain,
  name,
  location,
  cuisineOrCategory,
  initialImageUrl,
}: {
  domain: DecisionDomain;
  name: string;
  location: string;
  cuisineOrCategory?: string;
  initialImageUrl?: string;
}) {
  const query = useMemo(() => {
    if (domain === "movie") return `${name} movie poster`.trim();
    if (domain === "product") return `${name} ${cuisineOrCategory ?? "product"}`.trim();
    return [name, location, cuisineOrCategory].filter(Boolean).join(" ").trim();
  }, [domain, name, location, cuisineOrCategory]);

  const fallbackSvg = useMemo(
    () => getDomainFallbackSvg(domain, name),
    [domain, name],
  );
  const initialValid = initialImageUrl ? safeHttpUrl(initialImageUrl) : null;

  const [resolvedUrl, setResolvedUrl] = useState<string>(() => {
    if (initialValid) return initialValid;
    return PHOTO_CACHE.get(query) || fallbackSvg;
  });
  const [status, setStatus] = useState<"loading" | "ready">("loading");
  const [matchedSource, setMatchedSource] = useState<{ query: string; url: string } | null>(null);

  useEffect(() => {
    if (initialValid) {
      PHOTO_CACHE.set(query, initialValid);
      setResolvedUrl(initialValid);
      return;
    }
    if (!query) {
      setResolvedUrl(fallbackSvg);
      setStatus("ready");
      return;
    }
    if (PHOTO_CACHE.has(query)) {
      setResolvedUrl(PHOTO_CACHE.get(query) || fallbackSvg);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    async function fetchOnce() {
      try {
        const res = await fetch(
          `/api/place-photo?q=${encodeURIComponent(query)}`,
          { signal: controller.signal },
        );
        if (!res.ok) {
          PHOTO_CACHE.set(query, fallbackSvg);
          if (!cancelled) {
            setResolvedUrl(fallbackSvg);
            setStatus("ready");
          }
          return;
        }
        const data = (await res.json()) as { imageUrl?: string | null; pageUrl?: string | null };
        const valid = data.imageUrl ? safeHttpUrl(data.imageUrl) : null;
        const chosen = valid || fallbackSvg;
        PHOTO_CACHE.set(query, chosen);
        if (!cancelled) {
          setResolvedUrl(chosen);
          if (valid && data.pageUrl) {
            const page = new URL(data.pageUrl);
            const article = decodeURIComponent(page.pathname.split("/").at(-1) ?? "")
              .replace(/_/g, " ").replace(/\s*\([^)]*\)$/, "").trim().toLowerCase();
            if (page.hostname === "en.wikipedia.org" && article === name.trim().toLowerCase()) {
              setMatchedSource({ query, url: valid });
            }
          }
          if (!valid) setStatus("ready");
        }
      } catch {
        if (!cancelled && !controller.signal.aborted) {
          PHOTO_CACHE.set(query, fallbackSvg);
          setResolvedUrl(fallbackSvg);
          setStatus("ready");
        }
      }
    }

    void fetchOnce();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [initialValid, query, fallbackSvg, name]);

  const isPoster = domain === "movie";

  return (
    <div
      style={{
        position: "relative",
        width: isPoster ? 124 : 136,
        height: isPoster ? 172 : 136,
        borderRadius: isPoster ? 18 : 20,
        overflow: "hidden",
        flexShrink: 0,
        background: domain === "movie" ? "#1e1b4b" : "#ecece9",
        boxShadow: "0 6px 18px rgba(0, 0, 0, 0.08)",
      }}
    >
      {status !== "ready" && (
        <div
          className="oui-image-shimmer"
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
          }}
        />
      )}

      <img
        src={resolvedUrl}
        alt={name}
        data-email-photo={status === "ready" && matchedSource?.query === query && matchedSource.url === resolvedUrl ? name : undefined}
        onLoad={() => setStatus("ready")}
        onError={(e) => {
          const img = e.currentTarget;
          if (!img.dataset.fallbackApplied && resolvedUrl !== fallbackSvg) {
            img.dataset.fallbackApplied = "1";
            PHOTO_CACHE.set(query, fallbackSvg);
            setResolvedUrl(fallbackSvg);
          }
          setStatus("ready");
        }}
        style={{
          position: "relative",
          width: "100%",
          height: "100%",
          objectFit: "cover",
          display: "block",
          opacity: status === "ready" ? 1 : 0,
          transition: "opacity 200ms ease",
        }}
      />
    </div>
  );
}

function ScoreProgressRow({
  label,
  value,
  fill,
}: {
  label: string;
  value: number;
  fill: string;
}) {
  const score = toFiveScale(value);
  const pct = Math.max(10, Math.min(100, (score / 5) * 100));
  return (
    <div
      style={{
        background: "#ffffff",
        borderRadius: 12,
        padding: "8px 10px",
        display: "grid",
        gap: 5,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          fontSize: 11.5,
          fontWeight: 600,
          color: "#27272a",
        }}
      >
        <span>{label}</span>
        <span>{score.toFixed(1)}/5</span>
      </div>
      <div
        style={{
          height: 5,
          borderRadius: 9999,
          background: "#ededeb",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            width: `${pct}%`,
            height: "100%",
            borderRadius: 9999,
            background: fill,
          }}
        />
      </div>
    </div>
  );
}

function PinOnMapSvg() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  );
}

function GoogleMapsPinSvg() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z" fill="#EA4335" />
      <path d="M12 2c-3.87 0-7 3.13-7 7 0 2.02.86 3.84 2.23 5.12L12 9V2z" fill="#4285F4" />
      <path d="M12 15.5c2.25 0 4.2-1.22 5.24-3.04L12 9l-4.77 5.12C8.4 15 10.12 15.5 12 15.5z" fill="#34A853" />
      <path d="M12 2v7l5.24 3.46C18.35 11.4 19 10.27 19 9c0-3.87-3.13-7-7-7z" fill="#FBBC05" />
      <circle cx="12" cy="9" r="2.7" fill="#FFFFFF" />
    </svg>
  );
}

function BookingLinkSvg({ label, url }: { label: string; url: string }) {
  const txt = `${label} ${url}`.toLowerCase();
  if (txt.includes("zomato") || txt.includes("dineout") || txt.includes("swiggy") || txt.includes("reserve") || txt.includes("table")) {
    return (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2" />
        <path d="M7 2v20" />
        <path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" />
      </svg>
    );
  }
  if (txt.includes("district")) {
    return (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="4" width="18" height="18" rx="4" />
        <path d="M8 2v4M16 2v4M3 10h18" />
        <circle cx="12" cy="15" r="1.5" fill="currentColor" />
      </svg>
    );
  }
  if (txt.includes("bookmyshow") || txt.includes("movie") || txt.includes("ticket")) {
    return (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />
        <path d="M13 5v2M13 17v2M13 11v2" />
      </svg>
    );
  }
  if (txt.includes("amazon") || txt.includes("nykaa") || txt.includes("buy") || txt.includes("shop")) {
    return (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
        <path d="M3 6h18" />
        <path d="M16 10a4 4 0 0 1-8 0" />
      </svg>
    );
  }
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="M2 12h20" />
      <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
    </svg>
  );
}

function PriceTrendSvg() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
      <polyline points="16 7 22 7 22 13" />
    </svg>
  );
}

function FeatureChipSvg({ text }: { text: string }) {
  const t = text.toLowerCase();
  if (/unlimited|buffet|endless|platter|thali/i.test(t)) {
    return (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#52525b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18.178 8c5.096 0 5.096 8 0 8-5.095 0-7.133-8-12.739-8-4.585 0-4.585 8 0 8 5.606 0 7.644-8 12.74-8z" />
      </svg>
    );
  }
  if (/group|family|celebration|crowd|team|party/i.test(t)) {
    return (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#52525b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    );
  }
  if (/grill|dining|momo|thukpa|pizza|food|chicken|paneer|tandoor|cuisine|meal/i.test(t)) {
    return (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#52525b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2" />
        <path d="M7 2v20" />
        <path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" />
      </svg>
    );
  }
  if (/cafe|coffee|tea|latte|chai|balcony|terrace/i.test(t)) {
    return (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#52525b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M10 2v2M14 2v2M6 8h11a4 4 0 0 1 0 8h-1" />
        <path d="M6 8v9a4 4 0 0 0 4 4h2a4 4 0 0 0 4-4V8Z" />
      </svg>
    );
  }
  if (/hygiene|spotless|clean|gentle|fragrance|non-comedogenic|safe/i.test(t)) {
    return (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#52525b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        <path d="m9 12 2 2 4-4" />
      </svg>
    );
  }
  if (/3d|atmos|imax|cast|screen|cinema|ferry|sunset|harbour|lights|architecture/i.test(t)) {
    return (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#52525b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
      </svg>
    );
  }
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#52525b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
      <line x1="7" y1="7" x2="7.01" y2="7" />
    </svg>
  );
}

function getMorePromptButtonLabel(
  domain: DecisionDomain,
  title: string,
  category?: string,
): string {
  const txt = `${title} ${category ?? ""}`.toLowerCase();
  if (/restaurant|dining|food|ambience|dinner|lunch|cafe|eat/i.test(txt)) {
    return "Need more Restaurants?";
  }
  if (domain === "movie") return "Need more Movies?";
  if (domain === "product") return "Need more Products?";
  if (domain === "place" || domain === "trip") return "Need more Places?";
  return "Need more Picks?";
}

function getHeaderSubtitle(domain: DecisionDomain, title: string): string {
  const txt = title.toLowerCase();
  if (/restaurant|food|dining|dinner|ambience|cafe/i.test(txt)) {
    return "Great food, warm vibes, and verified diner reviews.";
  }
  if (domain === "movie") {
    return "Now playing specs, ticket price tiers, and nearby theaters.";
  }
  if (domain === "product") {
    return "Active ingredients, scores, and verified buyer verdicts.";
  }
  if (domain === "trip" || domain === "place") {
    return "Cultural stories, crowd favorites, and map-pinned highlights.";
  }
  return "Verified ratings, highlights, and real community reviews.";
}

function parseReviewCountNumber(raw?: string): number {
  if (!raw) return 0;
  const digits = raw.replace(/,/g, "").match(/\d+/);
  return digits ? Number(digits[0]) : 0;
}

function getTabSortWeight(place: RankedPlaceItem, tab: SortKey): number {
  const tag = (place.highlightTag ?? "").toLowerCase();
  const price = `${place.priceRange ?? ""} ${place.ticketPriceRange ?? ""}`.toLowerCase();
  const reviewsNum = parseReviewCountNumber(place.reviewCount);
  if (tab === "loved") {
    const tagBonus = /loved|favorite|iconic|top pick|must/i.test(tag) ? 1.5 : 0;
    return toFiveScale(place.qualityScore) * 3 + toFiveScale(place.overallScore) + tagBonus;
  }
  if (tab === "popular") {
    const tagBonus = /popular|trending|classic|buzz/i.test(tag) ? 1.4 : 0;
    const volumeBonus = reviewsNum > 0 ? Math.min(2.2, Math.log10(reviewsNum + 10) * 0.48) : 0;
    return toFiveScale(place.cleanlinessScore) * 2.5 + volumeBonus + tagBonus;
  }
  if (tab === "value") {
    const tagBonus = /value|budget|free/i.test(tag) ? 1.6 : 0;
    const freeBonus = price.includes("free") ? 1.4 : /₹200|₹180|₹450|₹150/.test(price) ? 0.6 : 0;
    return toFiveScale(place.valueScore) * 3 + tagBonus + freeBonus;
  }
  return toFiveScale(place.overallScore) * 3 - place.rank * 0.05;
}

export function ReviewRankCard({
  title,
  location,
  category = "Verified Reviews",
  items,
  otherRecommendations,
  domain: explicitDomain,
}: ReviewRankCardProps) {
  const [sortBy, setSortBy] = useState<SortKey>("overall");

  const effectiveDomain = useMemo(
    () => resolveDomain(explicitDomain, title, category, items ?? []),
    [explicitDomain, title, category, items],
  );

  const sortTabs: { key: SortKey; label: string }[] = useMemo(() => {
    if (effectiveDomain === "movie") {
      return [
        { key: "overall", label: "Top Pick" },
        { key: "loved", label: "Hype & Critics" },
        { key: "popular", label: "Big Screen" },
        { key: "value", label: "Best Value" },
      ];
    }
    if (effectiveDomain === "product") {
      return [
        { key: "overall", label: "Top Rated" },
        { key: "loved", label: "Quality / Efficacy" },
        { key: "popular", label: "Safety / Build" },
        { key: "value", label: "Best Value" },
      ];
    }
    return [
      { key: "overall", label: "Top Rated" },
      { key: "loved", label: "Most Loved" },
      { key: "popular", label: "Popular" },
      { key: "value", label: "Best Value" },
    ];
  }, [effectiveDomain]);

  const sorted = useMemo(() => {
    const list = [...(items ?? [])];
    list.sort((a, b) => getTabSortWeight(b, sortBy) - getTabSortWeight(a, sortBy));
    return list;
  }, [items, sortBy]);

  const activeTabLabel =
    sortTabs.find((t) => t.key === sortBy)?.label ?? "Top Rated";
  const moreCtaLabel = useMemo(
    () => getMorePromptButtonLabel(effectiveDomain, title, category),
    [effectiveDomain, title, category],
  );
  const headerSubtitle = useMemo(
    () => getHeaderSubtitle(effectiveDomain, title),
    [effectiveDomain, title],
  );

  const triggerNextTurnTabSearch = (tabLabel: string) => {
    if (typeof window === "undefined") return;
    const scope = location ? ` in ${location}` : "";
    const prompt = `Find 5 distinct ${tabLabel} options for "${title}"${scope} that focus specifically on ${tabLabel.toLowerCase()}.`;
    window.dispatchEvent(
      new CustomEvent("smart-inbox:host-action", {
        detail: {
          type: "continue_conversation",
          humanFriendlyMessage: prompt,
          params: { message: prompt },
        },
      }),
    );
  };

  // Build spatial pins ONLY when items or nearbyVenues provide valid coordinates.
  const spatialPins = useMemo(() => {
    const safeItems = items ?? [];
    if (effectiveDomain === "movie") {
      const seen = new Set<string>();
      const pins: Array<{
        name: string;
        address?: string;
        lat: number;
        lng: number;
        rating?: number;
        tag?: string;
        reviewCount?: string;
        cuisine?: string;
        priceRange?: string;
        ticketPriceRange?: string;
        hoursNote?: string;
        highlights?: string[];
        peopleLove?: string[];
        bookingLinks?: PlaceBookingLink[];
        photoUrl?: string;
        reviews: ReviewQuote[];
        topReview?: ReviewQuote;
      }> = [];

      for (const movie of safeItems) {
        for (const venue of movie.nearbyVenues ?? []) {
          if (!hasValidCoords(venue)) continue;
          const key = venue.name.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          pins.push({
            name: venue.name,
            address: venue.address,
            lat: venue.lat!,
            lng: venue.lng!,
            rating: movie.overallScore,
            tag: venue.formats || "Cinema",
            reviewCount: movie.reviewCount,
            cuisine: venue.formats ? `Cinema · ${venue.formats}` : "Cinema & Multiplex",
            priceRange: movie.priceRange,
            ticketPriceRange: movie.ticketPriceRange,
            hoursNote: movie.hoursNote,
            highlights: movie.highlights,
            peopleLove: movie.peopleLove,
            bookingLinks: movie.bookingLinks,
            photoUrl: movie.imageUrl ? safeHttpUrl(movie.imageUrl) ?? undefined : undefined,
            reviews: movie.reviews ?? [],
            topReview: movie.reviews?.[0],
          });
        }
        if (hasValidCoords(movie)) {
          const key = movie.name.toLowerCase();
          if (!seen.has(key)) {
            seen.add(key);
            pins.push({
              name: movie.name,
              address: movie.address,
              lat: movie.lat!,
              lng: movie.lng!,
              rating: movie.overallScore,
              tag: movie.highlightTag,
              reviewCount: movie.reviewCount,
              cuisine: movie.cuisineOrCategory || "Cinema",
              priceRange: movie.priceRange,
              ticketPriceRange: movie.ticketPriceRange,
              hoursNote: movie.hoursNote,
              highlights: movie.highlights,
              peopleLove: movie.peopleLove,
              bookingLinks: movie.bookingLinks,
              photoUrl: movie.imageUrl ? safeHttpUrl(movie.imageUrl) ?? undefined : undefined,
              reviews: movie.reviews ?? [],
              topReview: movie.reviews?.[0],
            });
          }
        }
      }
      return pins;
    }

    return safeItems
      .filter((p) => hasValidCoords(p))
      .map((p) => {
        const q = [p.name, location, p.cuisineOrCategory].filter(Boolean).join(" ").trim();
        const cachedPhoto = PHOTO_CACHE.get(q);
        return {
          name: p.name,
          address: p.address,
          lat: p.lat!,
          lng: p.lng!,
          rating: p.overallScore,
          tag: p.highlightTag,
          reviewCount: p.reviewCount,
          cuisine: p.cuisineOrCategory,
          priceRange: p.priceRange,
          ticketPriceRange: p.ticketPriceRange,
          hoursNote: p.hoursNote,
          highlights: p.highlights,
          peopleLove: p.peopleLove,
          bookingLinks: p.bookingLinks,
          photoUrl:
            (p.imageUrl ? safeHttpUrl(p.imageUrl) : null) ||
            (cachedPhoto && !cachedPhoto.startsWith("data:") ? cachedPhoto : undefined),
          reviews: p.reviews ?? [],
          topReview: p.reviews?.[0],
        };
      });
  }, [effectiveDomain, items, location]);

  const dispatchMapSync = (focusName?: string, forceOpen = false) => {
    if (typeof window === "undefined") return;
    if (spatialPins.length === 0 && !forceOpen) {
      window.dispatchEvent(new CustomEvent("smart-inbox:close-map"));
      return;
    }

    const fallbackPins =
      spatialPins.length > 0
        ? spatialPins
        : (items ?? []).map((p) => ({
            name: p.name,
            address: p.address,
            rating: p.overallScore,
            tag: p.highlightTag,
            reviewCount: p.reviewCount,
            cuisine: p.cuisineOrCategory,
            priceRange: p.priceRange,
            ticketPriceRange: p.ticketPriceRange,
            hoursNote: p.hoursNote,
            highlights: p.highlights,
            peopleLove: p.peopleLove,
            bookingLinks: p.bookingLinks,
            photoUrl: p.imageUrl ? safeHttpUrl(p.imageUrl) ?? undefined : undefined,
            reviews: p.reviews ?? [],
            topReview: p.reviews?.[0],
          }));

    window.dispatchEvent(
      new CustomEvent("smart-inbox:open-map", {
        detail: {
          location: location || title || items[0]?.address || items[0]?.name || "",
          focusName: focusName ?? null,
          autoOpen: spatialPins.length > 0,
          forceOpen,
          places: fallbackPins,
        },
      }),
    );
  };

  useEffect(() => {
    if (!items || items.length === 0) return;
    if (spatialPins.length > 0) {
      dispatchMapSync();
    } else if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("smart-inbox:close-map"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location, items?.length, spatialPins.length]);

  const hasSpatialUi =
    effectiveDomain === "movie"
      ? spatialPins.length > 0 || items.some((i) => (i.nearbyVenues?.length ?? 0) > 0)
      : effectiveDomain === "place" ||
        effectiveDomain === "trip" ||
        spatialPins.length > 0;

  return (
    <section
      style={{
        width: "100%",
        maxWidth: "none",
        display: "grid",
        gap: 18,
        color: "#111111",
      }}
    >
      <header
        style={{
          display: "grid",
          gap: 14,
          fontFamily:
            '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Inter", system-ui, sans-serif',
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 16,
            flexWrap: "wrap",
          }}
        >
          <div style={{ flex: "1 1 540px", minWidth: 0, maxWidth: 740 }}>
            <h3
              style={{
                fontSize: 32,
                fontWeight: 700,
                letterSpacing: "-0.032em",
                lineHeight: 1.12,
                color: "#111111",
                margin: 0,
                WebkitFontSmoothing: "antialiased",
              }}
            >
              {title}
            </h3>
            <div
              style={{
                fontSize: 13.5,
                fontWeight: 500,
                color: "#6e6e73",
                letterSpacing: "-0.01em",
                marginTop: 6,
                lineHeight: 1.38,
              }}
            >
              {location} · {category} · {sorted.length} picks
            </div>
            <div
              style={{
                fontSize: 15,
                fontWeight: 450,
                color: "#6e6e73",
                letterSpacing: "-0.014em",
                marginTop: 4,
                lineHeight: 1.42,
              }}
            >
              {headerSubtitle}
            </div>
          </div>

          <button
            type="button"
            className="oui-pill-btn oui-press"
            onClick={() => triggerNextTurnTabSearch(activeTabLabel)}
            title={`Ask for more ${activeTabLabel.toLowerCase()} picks in a new turn`}
            style={{
              border: "1px solid #e5e5ea",
              background: "#f5f5f7",
              color: "#111111",
              borderRadius: 9999,
              padding: "8px 14px",
              fontSize: 12.5,
              fontWeight: 600,
              letterSpacing: "-0.01em",
              cursor: "pointer",
              whiteSpace: "nowrap",
              flexShrink: 0,
            }}
          >
            {moreCtaLabel}
          </button>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <div
            style={{
              display: "inline-flex",
              gap: 3,
              background: "#f2f2f7",
              padding: 4,
              borderRadius: 9999,
            }}
          >
            {sortTabs.map((tab) => {
              const active = sortBy === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  className="oui-press"
                  onClick={() => setSortBy(tab.key)}
                  style={{
                    border: "none",
                    borderRadius: 9999,
                    padding: "6px 14px",
                    fontSize: 12.5,
                    fontWeight: 600,
                    letterSpacing: "-0.01em",
                    cursor: "pointer",
                    background: active ? "#ffffff" : "transparent",
                    color: active ? "#111111" : "#6e6e73",
                    boxShadow: active ? "0 1px 4px rgba(0, 0, 0, 0.08)" : "none",
                    transition: "background-color 140ms ease, color 140ms ease, box-shadow 140ms ease",
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Seamless zero-gap vertical list with subtle hairline dividers */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 0,
          borderRadius: 24,
          overflow: "hidden",
          background: "#f7f7f5",
        }}
      >
        {sorted.map((place, index) => {
          const rating5 = toFiveScale(place.overallScore);
          const badge = place.highlightTag
            ? tagColors(place.highlightTag)
            : index === 0
              ? { bg: "#fce7f3", color: "#9d174d" }
              : index === 1
                ? { bg: "#dbeafe", color: "#1d4ed8" }
                : null;
          const badgeLabel =
            place.highlightTag ||
            (index === 0 ? "Most Loved" : index === 1 ? "Popular" : null);

          const mapsHref =
            hasSpatialUi &&
            (place.mapUrl
              ? safeHttpUrl(place.mapUrl)
              : place.address || (location && effectiveDomain !== "product")
                ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${place.name} ${place.address ?? ""} ${location}`)}`
                : null);

          const cleanHighlights = (place.highlights ?? []).filter(
            (hl) => !/^online reviews?:/i.test(hl.trim()),
          );

          const focusTargetName =
            effectiveDomain === "movie"
              ? place.nearbyVenues?.[0]?.name || place.name
              : place.name;

          const canClickToMap =
            hasSpatialUi &&
            (effectiveDomain !== "movie" || (place.nearbyVenues?.length ?? 0) > 0 || hasValidCoords(place));

          const chipList =
            effectiveDomain === "product"
              ? place.specs && place.specs.length > 0
                ? place.specs
                : place.peopleLove
              : place.peopleLove;

          return (
            <article
              key={`${place.name}-${place.rank}`}
              onClick={
                canClickToMap
                  ? (e) => {
                      if ((e.target as HTMLElement).closest("a, button")) return;
                      dispatchMapSync(focusTargetName, true);
                    }
                  : undefined
              }
              title={canClickToMap ? `Click card to focus ${focusTargetName} on map` : undefined}
              style={{
                border: "none",
                borderTop: index === 0 ? "none" : "1px solid #e7e7e4",
                borderRadius: 0,
                padding: "20px 22px",
                background: "#f7f7f5",
                display: "flex",
                flexDirection: "column",
                gap: 14,
                cursor: canClickToMap ? "pointer" : "default",
              }}
            >
              {/* Clean Editorial Row Header: Enlarged Image (136x136 / 124x172) + Meta + Compact Action Row */}
              <div
                style={{
                  display: "flex",
                  gap: 18,
                  alignItems: "flex-start",
                  minWidth: 0,
                }}
              >
                <ShimmerPlacePhoto
                  domain={effectiveDomain}
                  name={place.name}
                  location={location}
                  cuisineOrCategory={place.cuisineOrCategory}
                  initialImageUrl={place.imageUrl}
                />

                <div style={{ minWidth: 0, flex: 1, display: "grid", gap: 6 }}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      justifyContent: "space-between",
                      gap: 10,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <span
                        style={{
                          fontSize: 11.5,
                          fontWeight: 700,
                          color: "#111111",
                          background: "#ffffff",
                          padding: "3px 9px",
                          borderRadius: 9999,
                        }}
                      >
                        #{index + 1}
                      </span>
                      {badge && badgeLabel && (
                        <span
                          style={{
                            fontSize: 11.5,
                            fontWeight: 650,
                            padding: "3px 10px",
                            borderRadius: 9999,
                            background: badge.bg,
                            color: badge.color,
                          }}
                        >
                          {badgeLabel}
                        </span>
                      )}
                      {place.buzzLabel && (
                        <span
                          style={{
                            fontSize: 11.5,
                            fontWeight: 600,
                            color: "#6d28d9",
                            background: "#f3e8ff",
                            padding: "3px 10px",
                            borderRadius: 9999,
                          }}
                        >
                          {place.buzzLabel}
                        </span>
                      )}
                      {place.bestFor && (
                        <span
                          style={{
                            fontSize: 11.5,
                            fontWeight: 600,
                            color: "#065f46",
                            background: "#d1fae5",
                            padding: "3px 10px",
                            borderRadius: 9999,
                          }}
                        >
                          Best for: {place.bestFor}
                        </span>
                      )}
                      {place.priceRange && (
                        <span
                          style={{
                            fontSize: 11.5,
                            fontWeight: 600,
                            color: "#52525b",
                            background: "#ffffff",
                            padding: "3px 9px",
                            borderRadius: 9999,
                          }}
                        >
                          {place.priceRange}
                        </span>
                      )}
                      {place.ticketPriceRange && (
                        <span
                          style={{
                            fontSize: 11.5,
                            fontWeight: 600,
                            color: "#1d4ed8",
                            background: "#eff6ff",
                            padding: "3px 10px",
                            borderRadius: 9999,
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                          }}
                        >
                          <PriceTrendSvg />
                          <span>{place.ticketPriceRange}</span>
                        </span>
                      )}
                    </div>

                    {/* Sleek Rating Pill */}
                    <div
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                        background: "#ffffff",
                        padding: "5px 11px",
                        borderRadius: 9999,
                        boxShadow: "0 1px 4px rgba(0, 0, 0, 0.05)",
                        flexShrink: 0,
                      }}
                    >
                      <span style={{ color: "#f59e0b", fontSize: 13.5 }}>★</span>
                      <span style={{ fontSize: 14, fontWeight: 700, color: "#111111" }}>
                        {rating5.toFixed(1)}
                      </span>
                      <span style={{ fontSize: 11, color: "#71717a" }}>/5</span>
                      {place.reviewCount && (
                        <span style={{ fontSize: 11, color: "#71717a" }}>
                          · {place.reviewCount.replace(/\s*reviews?/i, "")}
                        </span>
                      )}
                    </div>
                  </div>

                  <h3
                    style={{
                      margin: 0,
                      fontSize: 19,
                      fontWeight: 750,
                      color: "#111111",
                      letterSpacing: "-0.024em",
                      lineHeight: 1.24,
                    }}
                  >
                    {place.name}
                  </h3>

                  {place.releaseInfo && (
                    <div style={{ fontSize: 12.5, fontWeight: 550, color: "#52525b" }}>
                      {place.releaseInfo}
                    </div>
                  )}

                  {(place.cuisineOrCategory || place.address || place.hoursNote) && (
                    <div
                      style={{
                        fontSize: 12.8,
                        color: "#52525b",
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        flexWrap: "wrap",
                        lineHeight: 1.4,
                      }}
                    >
                      {(place.cuisineOrCategory || place.address) && (
                        <span>
                          {[place.cuisineOrCategory, place.address]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      )}
                      {place.hoursNote && (
                        <span style={{ fontSize: 12.2, color: "#15803d", fontWeight: 600 }}>
                          {(place.cuisineOrCategory || place.address) ? "· " : ""}
                          {place.hoursNote}
                        </span>
                      )}
                    </div>
                  )}

                  {(canClickToMap || mapsHref || (place.bookingLinks && place.bookingLinks.length > 0)) && (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 7,
                        flexWrap: "wrap",
                        marginTop: 2,
                      }}
                    >
                      {canClickToMap && (
                        <button
                          type="button"
                          className="oui-pill-btn oui-press"
                          onClick={() => dispatchMapSync(focusTargetName, true)}
                          style={{
                            border: "1px solid #e4e4e7",
                            background: "#ffffff",
                            color: "#111111",
                            borderRadius: 9999,
                            padding: "6px 13px",
                            fontSize: 12,
                            fontWeight: 600,
                            cursor: "pointer",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                          }}
                        >
                          <PinOnMapSvg />
                          <span>Pin on map</span>
                        </button>
                      )}
                      {mapsHref && (
                        <a
                          href={mapsHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="oui-pill-btn oui-press"
                          style={{
                            background: "#ffffff",
                            border: "1px solid #e4e4e7",
                            color: "#111111",
                            borderRadius: 9999,
                            padding: "6px 13px",
                            fontWeight: 600,
                            textDecoration: "none",
                            fontSize: 12,
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                          }}
                        >
                          <GoogleMapsPinSvg />
                          <span>Google Maps ↗</span>
                        </a>
                      )}
                      {place.bookingLinks?.map((link, bIdx) => {
                        const bHref = safeHttpUrl(link.url);
                        if (!bHref) return null;
                        return (
                          <a
                            key={`${link.label}-${bIdx}`}
                            href={bHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={bIdx === 0 ? "oui-press" : "oui-pill-btn oui-press"}
                            style={{
                              background: bIdx === 0 ? "#111111" : "#ffffff",
                              border: bIdx === 0 ? "none" : "1px solid #e4e4e7",
                              color: bIdx === 0 ? "#ffffff" : "#111111",
                              borderRadius: 9999,
                              padding: "6px 14px",
                              fontSize: 12,
                              fontWeight: 600,
                              textDecoration: "none",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 6,
                            }}
                          >
                            <BookingLinkSvg label={link.label} url={link.url} />
                            <span>{link.label} ↗</span>
                          </a>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Movie Newcomer Synopsis Box */}
              {effectiveDomain === "movie" && (place.synopsis || place.verdict) && (
                <div
                  style={{
                    background: "#ffffff",
                    borderRadius: 16,
                    padding: "11px 14px",
                    fontSize: 13.5,
                    lineHeight: 1.54,
                    color: "#27272a",
                  }}
                >
                  <span style={{ fontWeight: 700, color: "#111111" }}>
                    What it&apos;s about &amp; why watch:{" "}
                  </span>
                  {place.synopsis || place.verdict}
                </div>
              )}

              {/* Movie Ticket Tiers + Clickable Nearby Cinemas */}
              {effectiveDomain === "movie" &&
                ((place.ticketTiers && place.ticketTiers.length > 0) ||
                  (place.nearbyVenues && place.nearbyVenues.length > 0)) && (
                  <div style={{ display: "grid", gap: 8 }}>
                    {place.ticketTiers && place.ticketTiers.length > 0 && (
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {place.ticketTiers.map((tier, tIdx) => (
                          <span
                            key={tIdx}
                            style={{
                              background: "#ffffff",
                              color: "#18181b",
                              borderRadius: 9999,
                              padding: "4px 11px",
                              fontSize: 12,
                              fontWeight: 600,
                            }}
                          >
                            {tier}
                          </span>
                        ))}
                      </div>
                    )}

                    {place.nearbyVenues && place.nearbyVenues.length > 0 && (
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                        <span style={{ fontSize: 11.5, fontWeight: 650, color: "#52525b" }}>
                          Playing near you:
                        </span>
                        {place.nearbyVenues.map((venue, vIdx) => (
                          <button
                            key={`${venue.name}-${vIdx}`}
                            type="button"
                            onClick={() => dispatchMapSync(venue.name, true)}
                            style={{
                              border: "none",
                              background: "#ffffff",
                              color: "#111111",
                              borderRadius: 9999,
                              padding: "4px 11px",
                              fontSize: 12,
                              fontWeight: 600,
                              cursor: "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                            }}
                          >
                            <span>🍿</span>
                            <span>{venue.name}</span>
                            {venue.formats && (
                              <span style={{ color: "#6b6b70", fontWeight: 500 }}>
                                · {venue.formats}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

              {/* Historical / Cultural Story (for cities, landmarks & heritage places) */}
              {place.culturalNote && (
                <div
                  style={{
                    background: "#ffffff",
                    borderRadius: 16,
                    padding: "11px 14px",
                    fontSize: 13,
                    lineHeight: 1.5,
                    color: "#27272a",
                  }}
                >
                  <span style={{ fontWeight: 700, color: "#111111" }}>
                    Why people connect:{" "}
                  </span>
                  {place.culturalNote}
                </div>
              )}

              {/* Summary Verdict (shown outside movie synopsis when distinct or non-movie) */}
              {(effectiveDomain !== "movie" ||
                (place.synopsis && place.verdict && place.synopsis !== place.verdict)) && (
                <div style={{ fontSize: 13.8, lineHeight: 1.55, color: "#27272a" }}>
                  {place.verdict}
                </div>
              )}

              {/* Key Specs / Active Ingredients (product) or People love this chips */}
              {chipList && chipList.length > 0 && (
                <div style={{ display: "grid", gap: 6 }}>
                  <div
                    style={{
                      fontSize: 11.5,
                      fontWeight: 650,
                      color: "#52525b",
                    }}
                  >
                    {effectiveDomain === "product"
                      ? "Key specs & active ingredients"
                      : effectiveDomain === "movie"
                        ? "Audience highlights"
                        : "People love this"}
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {chipList.slice(0, 5).map((item, i) => (
                      <span
                        key={i}
                        style={{
                          background: "#ffffff",
                          border: "1px solid #ececee",
                          color: "#18181b",
                          borderRadius: 9999,
                          padding: "5px 12px",
                          fontSize: 12,
                          fontWeight: 550,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                        }}
                      >
                        <FeatureChipSvg text={item} />
                        <span>{item}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* 3-Axis Score Bars for Products */}
              {effectiveDomain === "product" && (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                    gap: 8,
                  }}
                >
                  <ScoreProgressRow
                    label="Quality / Efficacy"
                    value={place.qualityScore}
                    fill="#10b981"
                  />
                  <ScoreProgressRow
                    label="Safety / Build"
                    value={place.cleanlinessScore}
                    fill="#3b82f6"
                  />
                  <ScoreProgressRow
                    label="Value"
                    value={place.valueScore}
                    fill="#f59e0b"
                  />
                </div>
              )}

              {/* Quote Cards */}
              {place.reviews && place.reviews.length > 0 && (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                    gap: 10,
                  }}
                >
                  {place.reviews.slice(0, 4).map((rev, idx) => {
                    const href = safeHttpUrl(rev.sourceUrl);
                    return (
                      <div
                        key={`${rev.sourceName}-${idx}`}
                        style={{
                          background: "#ffffff",
                          border: "none",
                          borderRadius: 16,
                          padding: "12px 14px",
                          display: "grid",
                          gap: 8,
                        }}
                      >
                        <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                          <span
                            aria-hidden="true"
                            style={{
                              fontFamily: "Georgia, serif",
                              fontSize: 34,
                              fontWeight: 700,
                              lineHeight: 0.8,
                              color: "#f472b6",
                              flexShrink: 0,
                              marginTop: 2,
                              userSelect: "none",
                            }}
                          >
                            &ldquo;
                          </span>
                          <span
                            style={{
                              fontSize: 13.5,
                              fontWeight: 480,
                              lineHeight: 1.52,
                              color: "#1f1f23",
                              fontStyle: "italic",
                            }}
                          >
                            {rev.snippet}
                          </span>
                        </div>

                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 8,
                            paddingTop: 2,
                          }}
                        >
                          <span style={{ fontSize: 11.5, color: "#6b6b70" }}>
                            {rev.author} · {rev.rating}
                          </span>

                          {href ? (
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{
                                fontSize: 11,
                                fontWeight: 600,
                                color: "#2563eb",
                                background: "#eff6ff",
                                padding: "2px 9px",
                                borderRadius: 9999,
                                textDecoration: "none",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {rev.sourceName} ↗
                            </a>
                          ) : (
                            <span
                              style={{
                                fontSize: 11,
                                color: "#6b6b70",
                                background: "#f2f2f0",
                                padding: "2px 9px",
                                borderRadius: 9999,
                              }}
                            >
                              {rev.sourceName}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {cleanHighlights.length > 0 && (
                <ul
                  style={{
                    margin: 0,
                    paddingLeft: 18,
                    display: "grid",
                    gap: 4,
                    fontSize: 12.8,
                    lineHeight: 1.48,
                    color: "#3f3f46",
                  }}
                >
                  {cleanHighlights.slice(0, 4).map((hl, i) => (
                    <li key={i}>{hl}</li>
                  ))}
                </ul>
              )}

              {/* Compact Sub-scores out of 5 for non-product cards */}
              {effectiveDomain !== "product" && (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <span
                    style={{
                      fontSize: 11.5,
                      fontWeight: 600,
                      padding: "4px 10px",
                      borderRadius: 9999,
                      background: "#eefaf2",
                      color: "#166534",
                    }}
                  >
                    {effectiveDomain === "movie" ? "Hype & Critics" : "Love"}{" "}
                    {toFiveScale(place.qualityScore).toFixed(1)}/5
                  </span>
                  <span
                    style={{
                      fontSize: 11.5,
                      fontWeight: 600,
                      padding: "4px 10px",
                      borderRadius: 9999,
                      background: "#edf5ff",
                      color: "#1d4ed8",
                    }}
                  >
                    {effectiveDomain === "movie" ? "Big Screen" : "Popularity"}{" "}
                    {toFiveScale(place.cleanlinessScore).toFixed(1)}/5
                  </span>
                  <span
                    style={{
                      fontSize: 11.5,
                      fontWeight: 600,
                      padding: "4px 10px",
                      borderRadius: 9999,
                      background: "#fef7e6",
                      color: "#a16207",
                    }}
                  >
                    Value {toFiveScale(place.valueScore).toFixed(1)}/5
                  </span>
                </div>
              )}
            </article>
          );
        })}
      </div>

      {/* Other Recommendations (soft borderless Primary Purpose / Key Controls tiles) */}
      {otherRecommendations && otherRecommendations.length > 0 && (
        <div
          style={{
            display: "grid",
            gap: 10,
          }}
        >
          <div style={{ fontSize: 14, fontWeight: 650, letterSpacing: "-0.018em", color: "#111111", paddingLeft: 2 }}>
            Other Recommendations
          </div>
          <div className="oui-next-steps-grid">
            {otherRecommendations.map((rec, i) => (
              <div
                key={`${rec.name}-${i}`}
                style={{
                  background: "#f5f5f4",
                  border: "none",
                  borderRadius: 18,
                  padding: "16px 20px",
                  boxShadow: "none",
                  display: "grid",
                  gap: 6,
                  alignContent: "start",
                }}
              >
                <div style={{ fontSize: 13.5, fontWeight: 600, color: "#111111", letterSpacing: "-0.014em" }}>
                  {rec.name}
                </div>
                <div style={{ fontSize: 13, lineHeight: 1.5, color: "#6b6b70" }}>
                  {rec.note}
                  {rec.tag ? ` · ${rec.tag}` : ""}
                  {rec.rating !== undefined ? ` · ★ ${toFiveScale(rec.rating).toFixed(1)}` : ""}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export const DecisionCard = ReviewRankCard;

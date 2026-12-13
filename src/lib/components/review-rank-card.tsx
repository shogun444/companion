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
  let glyph = `<circle cx="48" cy="40" r="14" fill="none" stroke="${accent}" stroke-width="2.5"/><text x="48" y="45" text-anchor="middle" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="${accent}">${escapeXml(initials)}</text>`;

  if (domain === "movie") {
    bg1 = "#1e1b4b";
    bg2 = "#312e81";
    accent = "#c7d2fe";
    glyph = `<rect x="24" y="34" width="48" height="36" rx="6" fill="none" stroke="${accent}" stroke-width="2.4"/><line x1="24" y1="45" x2="72" y2="45" stroke="${accent}" stroke-width="2"/><polygon points="44,54 44,64 55,59" fill="${accent}"/><text x="48" y="92" text-anchor="middle" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="${accent}">${escapeXml(initials)}</text>`;
  } else if (domain === "product") {
    bg1 = "#f8fafc";
    bg2 = "#e2e8f0";
    accent = "#0f172a";
    glyph = `<rect x="36" y="24" width="24" height="8" rx="2.5" fill="none" stroke="${accent}" stroke-width="2.2"/><rect x="30" y="34" width="36" height="38" rx="8" fill="#ffffff" stroke="${accent}" stroke-width="2.2"/><text x="48" y="57" text-anchor="middle" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="${accent}">${escapeXml(initials)}</text>`;
  } else if (domain === "place" || domain === "trip") {
    bg1 = "#ecfdf5";
    bg2 = "#d1fae5";
    accent = "#047857";
    glyph = `<path d="M48 22c-9.9 0-18 7.8-18 17.5 0 12.2 18 29.5 18 29.5s18-17.3 18-29.5C66 29.8 57.9 22 48 22z" fill="#ffffff" stroke="${accent}" stroke-width="2.3"/><circle cx="48" cy="39" r="5.5" fill="${accent}"/>`;
  }

  const w = 96;
  const h = domain === "movie" ? 128 : 96;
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
        const data = (await res.json()) as { imageUrl?: string | null };
        const valid = data.imageUrl ? safeHttpUrl(data.imageUrl) : null;
        const chosen = valid || fallbackSvg;
        PHOTO_CACHE.set(query, chosen);
        if (!cancelled) {
          setResolvedUrl(chosen);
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
  }, [initialValid, query, fallbackSvg]);

  const isPoster = domain === "movie";

  return (
    <div
      style={{
        position: "relative",
        width: 96,
        height: isPoster ? 128 : 96,
        borderRadius: isPoster ? 16 : 18,
        overflow: "hidden",
        flexShrink: 0,
        background: domain === "movie" ? "#1e1b4b" : "#ecece9",
        boxShadow: "0 4px 14px rgba(0, 0, 0, 0.06)",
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
    list.sort((a, b) => {
      if (sortBy === "loved") return b.qualityScore - a.qualityScore;
      if (sortBy === "popular") return b.cleanlinessScore - a.cleanlinessScore;
      if (sortBy === "value") return b.valueScore - a.valueScore;
      return b.overallScore - a.overallScore;
    });
    return list;
  }, [items, sortBy]);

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
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-end",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div>
          <div style={{ fontSize: 12, fontWeight: 550, color: "#71717a" }}>
            {location} · {category} · {sorted.length} picks
          </div>
          <h3
            style={{
              fontSize: 20,
              fontWeight: 700,
              letterSpacing: "-0.02em",
              color: "#111111",
              margin: "3px 0 0",
            }}
          >
            {title}
          </h3>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <div
            style={{
              display: "inline-flex",
              gap: 3,
              background: "#f3f3f1",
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
                  onClick={() => setSortBy(tab.key)}
                  style={{
                    border: "none",
                    borderRadius: 9999,
                    padding: "5px 12px",
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: "pointer",
                    background: active ? "#ffffff" : "transparent",
                    color: active ? "#111111" : "#6b6b70",
                    boxShadow: active ? "0 1px 4px rgba(0, 0, 0, 0.08)" : "none",
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Static vertical stack (never cramped 3-col cards, zero hover lift) */}
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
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
              style={{
                border: "none",
                borderRadius: 24,
                padding: 18,
                background: "#f7f7f5",
                display: "flex",
                flexDirection: "column",
                gap: 13,
              }}
            >
              {/* Single Row Header: Domain Photo / Movie Poster + Meta + Score Pill */}
              <div
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  justifyContent: "space-between",
                  gap: 16,
                }}
              >
                <div style={{ display: "flex", gap: 16, alignItems: "flex-start", minWidth: 0, flex: 1 }}>
                  <div
                    role={canClickToMap ? "button" : undefined}
                    tabIndex={canClickToMap ? 0 : undefined}
                    title={canClickToMap ? `Pin ${focusTargetName} on map` : undefined}
                    onClick={canClickToMap ? () => dispatchMapSync(focusTargetName, true) : undefined}
                    onKeyDown={
                      canClickToMap
                        ? (e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              dispatchMapSync(focusTargetName, true);
                            }
                          }
                        : undefined
                    }
                    style={{ cursor: canClickToMap ? "pointer" : "default", flexShrink: 0 }}
                  >
                    <ShimmerPlacePhoto
                      domain={effectiveDomain}
                      name={place.name}
                      location={location}
                      cuisineOrCategory={place.cuisineOrCategory}
                      initialImageUrl={place.imageUrl}
                    />
                  </div>

                  <div style={{ minWidth: 0, display: "grid", gap: 5, flex: 1 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
                      <span
                        style={{
                          fontSize: 11.5,
                          fontWeight: 700,
                          color: "#52525b",
                          background: "#ffffff",
                          padding: "2px 9px",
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
                            padding: "2px 9px",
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
                            padding: "2px 9px",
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
                            padding: "2px 9px",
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
                            padding: "2px 8px",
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
                            padding: "2px 9px",
                            borderRadius: 9999,
                          }}
                        >
                          🎟 {place.ticketPriceRange}
                        </span>
                      )}
                    </div>

                    <h3
                      onClick={canClickToMap ? () => dispatchMapSync(focusTargetName, true) : undefined}
                      title={canClickToMap ? `Pin ${focusTargetName} on map` : undefined}
                      style={{
                        margin: 0,
                        fontSize: 17.5,
                        fontWeight: 700,
                        color: "#111111",
                        letterSpacing: "-0.02em",
                        cursor: canClickToMap ? "pointer" : "default",
                      }}
                    >
                      {place.name}
                    </h3>

                    {place.releaseInfo && (
                      <div style={{ fontSize: 12.5, fontWeight: 550, color: "#52525b" }}>
                        {place.releaseInfo}
                      </div>
                    )}

                    <div
                      style={{
                        fontSize: 12.5,
                        color: "#6b6b70",
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      <span>
                        {[place.cuisineOrCategory, place.address]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      {canClickToMap && (
                        <button
                          type="button"
                          onClick={() => dispatchMapSync(focusTargetName, true)}
                          style={{
                            border: "none",
                            background: "#ffffff",
                            color: "#111111",
                            borderRadius: 9999,
                            padding: "2px 9px",
                            fontSize: 11.5,
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          Pin on map
                        </button>
                      )}
                      {mapsHref && (
                        <a
                          href={mapsHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            color: "#2563eb",
                            fontWeight: 600,
                            textDecoration: "none",
                            fontSize: 12,
                          }}
                        >
                          Google Maps ↗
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
                            style={{
                              background: bIdx === 0 ? "#007aff" : "#ffffff",
                              color: bIdx === 0 ? "#ffffff" : "#111111",
                              borderRadius: 9999,
                              padding: "3px 10px",
                              fontSize: 11.5,
                              fontWeight: 600,
                              textDecoration: "none",
                            }}
                          >
                            {link.label} ↗
                          </a>
                        );
                      })}
                    </div>

                    {place.hoursNote && (
                      <div style={{ fontSize: 12, color: "#15803d", fontWeight: 550 }}>
                        {place.hoursNote}
                      </div>
                    )}
                  </div>
                </div>

                {/* Rating out of 5 */}
                <div style={{ textAlign: "right", flexShrink: 0 }}>
                  <div
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      background: "#ffffff",
                      padding: "6px 11px",
                      borderRadius: 9999,
                      boxShadow: "0 1px 4px rgba(0, 0, 0, 0.05)",
                    }}
                  >
                    <span style={{ color: "#f59e0b", fontSize: 14 }}>★</span>
                    <span style={{ fontSize: 15, fontWeight: 700, color: "#111111" }}>
                      {rating5.toFixed(1)}
                    </span>
                    <span style={{ fontSize: 11.5, color: "#71717a" }}>/ 5</span>
                  </div>
                  {place.reviewCount && (
                    <div style={{ fontSize: 11, color: "#71717a", marginTop: 4 }}>
                      {place.reviewCount}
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
                          color: "#18181b",
                          borderRadius: 9999,
                          padding: "4px 11px",
                          fontSize: 12,
                          fontWeight: 550,
                        }}
                      >
                        {item}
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

      {/* Other Recommendations */}
      {otherRecommendations && otherRecommendations.length > 0 && (
        <div
          style={{
            background: "#f7f7f5",
            borderRadius: 22,
            padding: "16px 18px",
            display: "grid",
            gap: 10,
          }}
        >
          <div style={{ fontSize: 13.5, fontWeight: 700, color: "#111111" }}>
            Other Recommendations
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {otherRecommendations.map((rec, i) => (
              <div
                key={`${rec.name}-${i}`}
                style={{
                  background: "#ffffff",
                  borderRadius: 16,
                  padding: "11px 14px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "grid", gap: 3 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 13.5, fontWeight: 650, color: "#111111" }}>
                      {rec.name}
                    </span>
                    <span
                      style={{
                        fontSize: 10.5,
                        fontWeight: 600,
                        background: "#f3f3f1",
                        color: "#52525b",
                        borderRadius: 9999,
                        padding: "2px 8px",
                      }}
                    >
                      {rec.tag}
                    </span>
                  </div>
                  <span style={{ fontSize: 12.5, color: "#6b6b70" }}>
                    {rec.note}
                  </span>
                </div>
                {rec.rating !== undefined && (
                  <span style={{ fontSize: 13, fontWeight: 700, color: "#111111" }}>
                    ★ {toFiveScale(rec.rating).toFixed(1)} / 5
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export const DecisionCard = ReviewRankCard;

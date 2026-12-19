"use client";

import { ReviewMark } from "./review-mark";
import { useEffect, useMemo, useState } from "react";
import { InlineMap, PlaceCards } from "./inline-map";
import type { Place } from "../turn-results";
import { displayPlaceName } from "@/lib/gmail/invitation";
import { matchesWikipediaPhotoSource } from "@/lib/gmail/photo-draft";
import { BrandMark, PinFilledGlyph } from "@/components/brand-mark";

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
  if (explicitDomain && explicitDomain !== "general") return explicitDomain;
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
  if (/\b(trips?|itinerar(?:y|ies)|travel|vacations?|getaways?|tours?|destinations?|landmarks?|cities|towns?|hill stations?)\b/i.test(blob)) {
    return "trip";
  }
  const hasGeo = items.some((i) => hasValidCoords(i) || i.address || i.culturalNote || i.mapUrl);
  if (
    !hasGeo &&
    (items.some((i) => Boolean(i.bestFor) || (i.specs && i.specs.length > 0)) ||
      /\b(products?|moisturizers?|creams?|serums?|cleansers?|sunscreens?|skincare|beauty|laptops?|phones?|headphones?|earbuds?|monitors?|cameras?|gadgets?|gear|appliances?|mattresses|mattress|chairs?)\b/i.test(
        blob,
      ))
  ) {
    return "product";
  }
  if (
    hasGeo ||
    /\b(restaurants?|food|dining|cafés?|cafes?|coffee|landmarks?|heritage|monuments?|places?|hotels?|resorts?|parks?|beach(?:es)?|visit|spots?|venues?)\b/i.test(
      blob,
    )
  ) {
    return "place";
  }
  return "general";
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function safeText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function safeRating(score: unknown): number | null {
  if (typeof score !== "number" || !Number.isFinite(score) || score <= 0) return null;
  return score > 5 ? Number((score / 2).toFixed(1)) : Number(score.toFixed(1));
}

function safeInitials(name: unknown): string {
  const clean = safeText(name);
  if (!clean) return "·";
  return (
    clean
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "·"
  );
}

function getDomainFallbackSvg(domain: DecisionDomain, name: unknown): string {
  const initials = safeInitials(name);
  const w = domain === "movie" ? 116 : 112;
  const h = domain === "movie" ? 162 : 112;
  const cx = Math.round(w / 2);
  const cy = Math.round(h / 2) + 5;
  // Clean, restrained neutral fallback — no giant bright map-pin SVGs or gradients.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#ecece9"/><text x="${cx}" y="${cy}" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, Inter, sans-serif" font-size="22" font-weight="600" letter-spacing="-0.03em" fill="#71717a">${escapeXml(initials)}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function normalizeReviews(raw: unknown): ReviewQuote[] {
  if (!Array.isArray(raw)) return [];
  const out: ReviewQuote[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const obj = r as Partial<ReviewQuote>;
    const snippet = safeText(obj.snippet);
    if (!snippet) continue;
    out.push({
      author: safeText(obj.author),
      rating: safeText(obj.rating),
      snippet,
      sourceName: safeText(obj.sourceName) || "Source",
      sourceUrl: safeText(obj.sourceUrl),
    });
  }
  return out;
}

function normalizeRankItem(raw: unknown, index: number): RankedPlaceItem | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Partial<RankedPlaceItem>;
  const name = safeText(obj.name);
  if (!name) return null;
  const score = typeof obj.overallScore === "number" && Number.isFinite(obj.overallScore) ? obj.overallScore : 0;
  return {
    ...obj,
    rank: typeof obj.rank === "number" && Number.isFinite(obj.rank) ? obj.rank : index + 1,
    name,
    overallScore: score,
    qualityScore: typeof obj.qualityScore === "number" && Number.isFinite(obj.qualityScore) ? obj.qualityScore : 0,
    cleanlinessScore: typeof obj.cleanlinessScore === "number" && Number.isFinite(obj.cleanlinessScore) ? obj.cleanlinessScore : 0,
    valueScore: typeof obj.valueScore === "number" && Number.isFinite(obj.valueScore) ? obj.valueScore : 0,
    verdict: safeText(obj.verdict),
    imageUrl: safeText(obj.imageUrl) || undefined,
    reviewCount: safeText(obj.reviewCount) || undefined,
    nearbyVenues: Array.isArray(obj.nearbyVenues)
      ? obj.nearbyVenues
          .filter((v): v is NearbyVenuePin => Boolean(v && safeText(v.name)))
          .map((v) => ({ ...v, name: safeText(v.name) }))
      : undefined,
    bookingLinks: Array.isArray(obj.bookingLinks)
      ? obj.bookingLinks.filter((l): l is PlaceBookingLink => Boolean(l && safeText(l.label) && safeHttpUrl(l.url)))
      : undefined,
    highlights: Array.isArray(obj.highlights) ? obj.highlights.map(safeText).filter(Boolean) : undefined,
    peopleLove: Array.isArray(obj.peopleLove) ? obj.peopleLove.map(safeText).filter(Boolean) : undefined,
    specs: Array.isArray(obj.specs) ? obj.specs.map(safeText).filter(Boolean) : undefined,
    reviews: normalizeReviews(obj.reviews),
  };
}

// Only cache URLs that a browser actually decoded. A temporary CDN failure
// should never permanently suppress an image in later conversations.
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
  const safeName = safeText(name);
  const query = domain === "movie" ? `${safeName} movie poster`
    : domain === "product" ? safeName
    : [safeName, safeText(location).split("·")[0].trim(), safeText(cuisineOrCategory)].filter(Boolean).join(" ");
  const fallbackSvg = useMemo(
    () => getDomainFallbackSvg(domain, name),
    [domain, name],
  );
  const isPoster = domain === "movie";
  const isVenue = domain === "place" || domain === "trip";
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [lookup, setLookup] = useState<{ query: string; urls: string[] } | null>(null);
  const initial = initialImageUrl && safeHttpUrl(initialImageUrl.replace(/&amp;|\\&/g, "&"));
  const urls = lookup?.query === query ? lookup.urls : undefined;
  const resolvedUrl = [initial, PHOTO_CACHE.get(query), ...(urls ?? [])]
    .find((url): url is string => Boolean(url && !failed.includes(url))) ?? fallbackSvg;
  const isShowingFallback = resolvedUrl === fallbackSvg;
  const waiting = Boolean(safeName && isShowingFallback && !urls);
  const ready = isShowingFallback ? !waiting : loadedUrl === resolvedUrl;

  // A stalled external host may never fire an error. Move on to the next
  // candidate rather than leaving the card in its loading state indefinitely.
  useEffect(() => {
    if (isShowingFallback || ready) return;
    const timeout = window.setTimeout(() => {
      setFailed(prev => [...prev, resolvedUrl]);
    }, 10000);
    return () => window.clearTimeout(timeout);
  }, [isShowingFallback, ready, resolvedUrl]);

  useEffect(() => {
    if (!waiting) return;
    const controller = new AbortController();
    async function fetchOnce() {
      let candidates: string[] = [];
      try {
        const params = new URLSearchParams({ q: query, domain });
        const res = await fetch(`/api/place-photo?${params}`, { method: "POST", signal: controller.signal });
        if (res.ok) {
          const data = await res.json() as { images?: string[]; imageUrl?: string; pageUrl?: string };
          candidates = (data.images ?? []).map(safeHttpUrl).filter((url): url is string => !!url);
          if (data.imageUrl && matchesWikipediaPhotoSource(data.pageUrl, safeName)) {
            const wiki = safeHttpUrl(data.imageUrl);
            if (wiki) candidates.push(wiki);
          }
        }
      } catch {
        // Render the text fallback if the search service is unavailable.
      }
      if (!controller.signal.aborted) setLookup({ query, urls: candidates });
    }
    // Avoid searches for partial names while the model is streaming.
    const timer = window.setTimeout(fetchOnce, 650);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [domain, query, safeName, waiting]);

  if (isVenue && isShowingFallback && ready) return null;

  return (
    <div
      style={{
        position: "relative",
        width: isVenue ? "100%" : isPoster ? 116 : 112,
        height: isVenue ? "clamp(185px, 32cqw, 288px)" : isPoster ? 162 : 112,
        borderRadius: isVenue ? 0 : isPoster ? 14 : 16,
        overflow: "hidden",
        flexShrink: 0,
        background: domain === "product" ? "#fff" : "#ecece9",
      }}
    >
      {!ready && (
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
        ref={(el) => {
          // Cached images can finish before React attaches its load listener.
          if (!ready && !isShowingFallback && el?.complete && el.naturalWidth > 0 && el.currentSrc === resolvedUrl) {
            setLoadedUrl(resolvedUrl);
          }
        }}
        key={resolvedUrl}
        src={resolvedUrl}
        alt={safeName || "Recommended item"}
        loading="eager"
        referrerPolicy="no-referrer"
        data-email-photo={!isShowingFallback && ready ? safeName : undefined}
        onLoad={(e) => {
          if (!isShowingFallback && e.currentTarget.naturalWidth > 0) {
            if (PHOTO_CACHE.size >= 200) PHOTO_CACHE.delete(PHOTO_CACHE.keys().next().value!);
            PHOTO_CACHE.set(query, resolvedUrl);
            setLoadedUrl(resolvedUrl);
          }
        }}
        onError={() => {
          if (isShowingFallback) return;
          setFailed(prev => [...prev, resolvedUrl]);
        }}
        style={{
          position: "relative",
          width: "100%",
          height: "100%",
          objectFit: domain === "product" ? "contain" : "cover",
          display: "block",
          opacity: ready ? 1 : 0,
        }}
      />
    </div>
  );
}

function PinOnMapSvg() {
  return <PinFilledGlyph size={13} />;
}

function GoogleMapsPinSvg() {
  return <BrandMark hint="google maps" size={13} />;
}

function BookingLinkSvg({ label, url }: { label: string; url: string }) {
  return <BrandMark url={url} hint={label} size={14} />;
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

function compactMetaLabel(location: string, category: string, count: number): string {
  const genericCategory = /^(verified(\s+online)?\s+reviews?|online\s+reviews?|reviews?|recommendations?)$/i;
  const parts = [
    location,
    category && !genericCategory.test(category) ? category : "",
    count > 0 ? `${count} ${count === 1 ? "pick" : "picks"}` : "",
  ].filter(Boolean);
  return parts.join(" · ");
}

function ReviewCarousel({ reviews }: { reviews: ReviewQuote[] }) {
  const [idx, setIdx] = useState(0);
  if (!reviews.length) return null;
  const safeIdx = Math.min(idx, reviews.length - 1);
  const rev = reviews[safeIdx];
  const href = safeHttpUrl(rev.sourceUrl);
  const hasPrev = safeIdx > 0;
  const hasNext = safeIdx < reviews.length - 1;

  return (
    <div
      role="region"
      className="oui-review-carousel"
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
      aria-label="Reviews"
    >
      <div style={{ fontSize: 13.5, lineHeight: 1.5, color: "#1f1f23", fontStyle: "italic" }}>
        <ReviewMark/>{rev.snippet}
      </div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontSize: 11.5, color: "#6b6b70" }}>
          {[rev.author, rev.rating].filter(Boolean).join(" · ")}
          {[rev.author, rev.rating].filter(Boolean).length > 0 ? " · " : ""}
          {href ? (
            <a href={href} target="_blank" rel="noopener noreferrer" style={{ color: "#1a56db", fontWeight: 560, textDecoration: "none" }}>
              {rev.sourceName} ↗
            </a>
          ) : (
            <span>{rev.sourceName}</span>
          )}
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
    </div>
  );
}

function ReviewRankCardSkeleton() {
  return (
    <div style={{ display: "grid", gap: 0, borderRadius: 20, overflow: "hidden", background: "#f5f5f4" }} aria-label="Loading recommendations">
      {[0, 1, 2].map((i) => (
        <div key={i} style={{ display: "flex", gap: 16, padding: "18px 20px", borderTop: i === 0 ? "none" : "1px solid #e7e7e4" }}>
          <div className="oui-image-shimmer" style={{ width: 112, height: 112, borderRadius: 16, flexShrink: 0 }} />
          <div style={{ flex: 1, display: "grid", gap: 9, alignContent: "start", paddingTop: 4 }}>
            <div className="oui-image-shimmer" style={{ width: "42%", height: 18, borderRadius: 8 }} />
            <div className="oui-image-shimmer" style={{ width: "62%", height: 13, borderRadius: 6 }} />
            <div className="oui-image-shimmer" style={{ width: "84%", height: 13, borderRadius: 6 }} />
            <div style={{ display: "flex", gap: 8, paddingTop: 4 }}>
              <div className="oui-image-shimmer" style={{ width: 88, height: 28, borderRadius: 9999 }} />
              <div className="oui-image-shimmer" style={{ width: 102, height: 28, borderRadius: 9999 }} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function ReviewRankCard({
  title,
  location,
  category = "Verified Reviews",
  items: rawItems,
  otherRecommendations,
  domain: explicitDomain,
}: ReviewRankCardProps) {

  const items = useMemo(
    () =>
      Array.isArray(rawItems)
        ? rawItems.map((it, idx) => normalizeRankItem(it, idx)).filter((it): it is RankedPlaceItem => Boolean(it))
        : [],
    [rawItems],
  );

  const safeTitle = safeText(title) || "Recommendations";
  const safeLocation = safeText(location);
  const safeCategory = safeText(category) || "Verified Reviews";

  const effectiveDomain = useMemo(
    () => resolveDomain(explicitDomain, safeTitle, safeCategory, items),
    [explicitDomain, safeTitle, safeCategory, items],
  );

  const moreCtaLabel = useMemo(
    () => getMorePromptButtonLabel(effectiveDomain, safeTitle, safeCategory),
    [effectiveDomain, safeTitle, safeCategory],
  );
  const headerMeta = useMemo(
    () => compactMetaLabel(safeLocation, safeCategory, items.length),
    [safeLocation, safeCategory, items.length],
  );

  const requestMore = () => {
    if (typeof window === "undefined") return;
    const scope = safeLocation ? ` in ${safeLocation}` : "";
    const prompt = `Find 10 more distinct options for "${safeTitle}"${scope}. Exclude previous picks.`;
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
        const q = [safeText(p.name), safeText(location).split("·")[0].trim(), safeText(p.cuisineOrCategory)].filter(Boolean).join(" ").trim();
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
            cachedPhoto ?? (p.imageUrl ? safeHttpUrl(p.imageUrl) ?? undefined : undefined),
          reviews: p.reviews ?? [],
          topReview: p.reviews?.[0],
        };
      });
  }, [effectiveDomain, items, location]);

  const [active,hover]=useState<string>();
  const [focus,setFocus]=useState<{id:string}>();
  const mapPlaces=useMemo<Place[]>(()=>spatialPins.map(pin=>{
    const source=safeHttpUrl(pin.topReview?.sourceUrl||"") || "https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(pin.name+" "+location);
    return {
      id:pin.name,name:pin.name,lat:pin.lat,lng:pin.lng,address:pin.address||location,
      rating:pin.rating && pin.rating<=5?pin.rating:undefined,category:pin.cuisine||"",source,
      description:items.find(p=>p.name===pin.name)?.verdict||"",reviews:pin.reviewCount,
      hours:pin.hoursNote,price:pin.priceRange,highlight:pin.topReview?.snippet,
      photos:pin.photoUrl && effectiveDomain!=="movie"?[{imageUrl:pin.photoUrl,pageUrl:source}]:[],
      reservation:pin.bookingLinks?.find(link=>/reserv|book/i.test(link.label))?.url
    };
  }),[spatialPins,items,location,effectiveDomain]);
  // Older OpenUI programs store all recommendations in items, even when
  // only a subset arrived with coordinates. Never build the list from pins.
  const restaurants=useMemo<Place[]>(()=>items.map(item=>{
    const source=safeHttpUrl(item.reviews[0]?.sourceUrl||"") ||
      "https://www.google.com/maps/search/?api=1&query="+encodeURIComponent([item.name,item.address,location].filter(Boolean).join(" "));
    const image=safeHttpUrl(item.imageUrl||"");
    const links=item.bookingLinks||[];
    return {
      id:JSON.stringify([item.name,item.address,location,item.rank]),
      name:item.name,city:safeLocation.split("·")[0].trim(),address:item.address||safeLocation,
      category:item.cuisineOrCategory||safeText(category),description:[item.verdict,item.culturalNote].filter(Boolean).join(" "),source,
      rating:safeRating(item.overallScore)??undefined,reviews:item.reviewCount,
      price:item.priceRange||item.ticketPriceRange,hours:item.hoursNote,
      highlights:[...new Set([...(item.peopleLove||[]),...(item.highlights||[]),item.bestFor,item.highlightTag].filter((s):s is string=>!!s))],
      feedback:item.reviews.flatMap(r=>{
        const url=safeHttpUrl(r.sourceUrl);
        const rating=Number.parseFloat(r.rating);
        return url && r.snippet?[{text:r.snippet,url,rating:rating>0 && rating<=5?rating:undefined}]:[];
      }),
      website:links.find(l=>/website|official/i.test(l.label))?.url,
      reservation:links.find(l=>/reserv|book/i.test(l.label))?.url,
      menu:links.find(l=>/menu/i.test(l.label))?.url,
      photos:image?[{imageUrl:image,pageUrl:source}]:[],
      ...(hasValidCoords(item)?{lat:item.lat,lng:item.lng}:{})
    };
  }),[items,safeLocation,category,location]);
  const dispatchMapSync=(name?:string)=>{if(name)setFocus({id:name});};

  const isVenue = effectiveDomain === "place" || effectiveDomain === "trip";
  const hasSpatialUi =
    effectiveDomain === "movie"
      ? spatialPins.length > 0 || items.some((i) => (i.nearbyVenues?.length ?? 0) > 0)
      : effectiveDomain === "place" ||
        effectiveDomain === "trip" ||
        spatialPins.length > 0;

  if(items.length && (isVenue || (effectiveDomain==="general" &&
    /restaurant|dining|steakhouse|caf[eé]|eatery|eateries|food spots/i.test([safeTitle,safeCategory,...items.map(p=>p.cuisineOrCategory)].join(" "))))){
    return <section className="geo-ranked">
      <h3>{safeTitle}</h3>
      <PlaceCards places={restaurants} legacy destinations={effectiveDomain==="trip" || /\b(?:destinations?|itinerar(?:y|ies)|cities|states|weekend getaways|travel|trips?)\b/i.test(safeTitle+" "+safeCategory)}/>
      {otherRecommendations?.map(rec=><p key={rec.name}><strong>{rec.name}</strong> {rec.note}</p>)}
      <button type="button" className="geo-more" onClick={requestMore}>{moreCtaLabel}</button>
    </section>;
  }
  return (
    <section
      className="oui-recommendations"
      style={{
        containerType: "inline-size",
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
              {isVenue ? displayPlaceName(safeTitle) : safeTitle}
            </h3>
            {headerMeta && (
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
                {headerMeta}
              </div>
            )}
          </div>

          <button
            type="button"
            className="oui-pill-btn oui-press"
            onClick={requestMore}
            style={{
              border: "none",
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
      </header>

      <div className={isVenue ? "oui-venue-grid" : "oui-result-list"}>
        {items.length === 0 ? (
          <ReviewRankCardSkeleton />
        ) : items.map((place, index) => {
          const rating5 = safeRating(place.overallScore);
          const displayName = isVenue ? displayPlaceName(place.name) : place.name;
          const displayPrice = place.ticketPriceRange?.trim() || place.priceRange?.trim();
          const tags = [place.bestFor ? "Best for " + place.bestFor : place.highlightTag || place.buzzLabel];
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
            hasSpatialUi && mapPlaces.some(p=>p.id===focusTargetName) &&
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
                      dispatchMapSync(focusTargetName);
                    }
                  : undefined
              }
              title={canClickToMap ? `Click card to focus ${focusTargetName} on map` : undefined}
              onMouseEnter={()=>hover(focusTargetName)} onMouseLeave={()=>hover(undefined)}
              data-active={active===focusTargetName}
              className="oui-result-card oui-ranked-pick" data-kind={effectiveDomain}
              style={{ cursor: canClickToMap ? "pointer" : "default" }}
            >
              <div className="oui-result-head">
                <div className="oui-result-media">
                  <ShimmerPlacePhoto
                    domain={effectiveDomain}
                    name={place.name}
                    location={location}
                    cuisineOrCategory={place.cuisineOrCategory}
                    initialImageUrl={place.imageUrl}
                  />
                  {isVenue && (
                    <div className="oui-venue-caption">
                      <div className="oui-venue-rank">
                        {["#" + (index + 1), ...tags].filter(Boolean).join(" \u00b7 ")}
                      </div>
                      <h3>{displayName}</h3>
                    </div>
                  )}
                </div>
                <div className="oui-result-info">
                  {!isVenue && (
                    <>
                      <div className="oui-venue-rank">
                        {["#" + (index + 1), ...tags].filter(Boolean).join(" \u00b7 ")}
                      </div>
                      <h3>{displayName}</h3>
                    </>
                  )}
                  {(rating5 !== null || displayPrice) && (
                    <div className="oui-result-facts">
                      {rating5 !== null && <strong>&#9733; {rating5.toFixed(1)}</strong>}
                      {place.reviewCount && !/^(?:Google\s+)?\d(?:\.\d+)?\/5$/i.test(place.reviewCount) && (
                        <span>{/^\d+$/.test(place.reviewCount) ? place.reviewCount + " reviews" : place.reviewCount}</span>
                      )}
                      {displayPrice && <span className="oui-result-price">{displayPrice}</span>}
                    </div>
                  )}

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
                        <span className="oui-result-season" style={{ fontSize: 12.2, color: "#15803d", fontWeight: 600 }}>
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
                          onClick={() => dispatchMapSync(focusTargetName)}
                          style={{
                            border: "none",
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
                            border: "none",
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
                              background: bIdx === 0 ? "#007aff" : "#e5f1ff",
                              border: "none",
                              color: bIdx === 0 ? "#ffffff" : "#0065ce",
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
                            onClick={() => dispatchMapSync(venue.name)}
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
                            <PinFilledGlyph size={12} />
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
                    textAlign: "left",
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
                <div style={{ fontSize: 15, lineHeight: 1.46, letterSpacing: "-.012em", color: "#424245" }}>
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
                          border: "none",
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

              {/* Compact Editorial Review Carousel (1 concise review at a time, prev/next arrows) */}
              {place.reviews && place.reviews.length > 0 && (
                <ReviewCarousel reviews={place.reviews} />
              )}

              {cleanHighlights.length > 0 && (
                <ul
                  style={{
                    margin: 0,
                    paddingLeft: 18,
                    display: "grid",
                    gap: 3,
                    fontSize: 12.8,
                    lineHeight: 1.48,
                    color: "#3f3f46",
                  }}
                >
                  {cleanHighlights.slice(0, 3).map((hl, i) => (
                    <li key={i}>{hl}</li>
                  ))}
                </ul>
              )}
            </article>
          );
        })}
      </div>

      {mapPlaces.length>0 && <InlineMap places={mapPlaces} focus={focus} active={active} hover={hover}/>}
      {/* Other Recommendations (soft borderless Primary Purpose / Key Controls tiles) */}
      {Array.isArray(otherRecommendations) && otherRecommendations.length > 0 && (
        <div
          style={{
            display: "grid",
            gap: 10,
          }}
        >
          <div style={{ fontSize: 14, fontWeight: 650, letterSpacing: "-0.018em", color: "#111111", paddingLeft: 2 }}>
            More suggestions
          </div>
          <div className="oui-next-steps-grid oui-more-venues">
            {otherRecommendations.map((rec, i) => {
              const recName = safeText(rec?.name);
              if (!recName) return null;
              const recNote = safeText(rec?.note);
              const recTag = safeText(rec?.tag);
              const recRating = safeRating(rec?.rating);
              return (
                <div
                  key={`${recName}-${i}`}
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
                    {isVenue ? displayPlaceName(recName) : recName}
                  </div>
                  <div style={{ fontSize: 13, lineHeight: 1.5, color: "#6b6b70" }}>
                    {[recNote, recTag, recRating !== null ? `★ ${recRating.toFixed(1)}` : ""].filter(Boolean).join(" · ")}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

export const DecisionCard = ReviewRankCard;

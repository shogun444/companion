"use client";

import { useEffect, useMemo, useState } from "react";
import { FormattedProseMarkdown } from "@/components/formatted-prose-markdown";

export interface DeepDiveStatTile {
  label: string;
  value: string;
  sublabel?: string;
}

export interface DeepDiveHighlight {
  title: string;
  caption: string;
  imageUrl?: string;
}

export interface DeepDiveItem {
  name: string;
  roleOrSubtitle: string;
  group: string;
  imageUrl?: string;
  badge?: string;
}

export interface DeepDiveSource {
  title: string;
  domain: string;
  url: string;
}

export interface EntityDeepDiveCardProps {
  title: string;
  subtitle?: string;
  badge?: string;
  heroImageUrl?: string;
  summary: string;
  stats?: DeepDiveStatTile[];
  visualHighlights?: DeepDiveHighlight[];
  tabsLabel?: string;
  items?: DeepDiveItem[];
  calloutTitle?: string;
  calloutBody?: string;
  sources?: DeepDiveSource[];
}

function safeHttpUrl(url?: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:"
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

const DEEP_DIVE_PHOTO_CACHE = new Map<string, string | null>();

const HIGHLIGHT_GRADIENTS = [
  "linear-gradient(135deg, #1e293b 0%, #0f172a 55%, #312e81 100%)",
  "linear-gradient(135deg, #064e3b 0%, #0f172a 60%, #1e3a8a 100%)",
  "linear-gradient(135deg, #4c1d95 0%, #1e1b4b 55%, #0f172a 100%)",
  "linear-gradient(135deg, #7c2d12 0%, #1e293b 60%, #0f172a 100%)",
];

function useResolvedImage(
  providedUrl: string | undefined,
  fallbackQuery: string,
): {
  imageUrl: string | null;
  failed: boolean;
  markFailed: () => void;
} {
  const validInitial = safeHttpUrl(providedUrl);
  const [resolved, setResolved] = useState<string | null>(() => {
    if (validInitial) return validInitial;
    return DEEP_DIVE_PHOTO_CACHE.get(fallbackQuery) ?? null;
  });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    if (validInitial) {
      DEEP_DIVE_PHOTO_CACHE.set(fallbackQuery, validInitial);
      setResolved(validInitial);
      return;
    }
    if (!fallbackQuery.trim()) return;
    if (DEEP_DIVE_PHOTO_CACHE.has(fallbackQuery)) {
      setResolved(DEEP_DIVE_PHOTO_CACHE.get(fallbackQuery) ?? null);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    async function load() {
      try {
        const res = await fetch(
          `/api/place-photo?q=${encodeURIComponent(fallbackQuery)}`,
          { signal: controller.signal },
        );
        if (!res.ok) {
          DEEP_DIVE_PHOTO_CACHE.set(fallbackQuery, null);
          return;
        }
        const data = (await res.json()) as { imageUrl?: string | null };
        const valid = safeHttpUrl(data.imageUrl ?? undefined);
        DEEP_DIVE_PHOTO_CACHE.set(fallbackQuery, valid);
        if (!cancelled && valid) {
          setResolved(valid);
        }
      } catch {
        // Ignore cleanly; card uses gradient scrim fallback.
      }
    }

    void load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [validInitial, fallbackQuery]);

  return {
    imageUrl: failed ? null : resolved,
    failed,
    markFailed: () => setFailed(true),
  };
}

function HighlightVisualTile({
  highlight,
  subjectTitle,
  index,
}: {
  highlight: DeepDiveHighlight;
  subjectTitle: string;
  index: number;
}) {
  const { imageUrl, markFailed } = useResolvedImage(
    highlight.imageUrl,
    `${subjectTitle} ${highlight.title}`.trim(),
  );

  return (
    <div
      style={{
        position: "relative",
        minHeight: 182,
        borderRadius: 16,
        overflow: "hidden",
        background: HIGHLIGHT_GRADIENTS[index % HIGHLIGHT_GRADIENTS.length],
        border: "1px solid rgba(15, 23, 42, 0.08)",
        display: "flex",
        flexDirection: "column",
        justifyContent: "flex-end",
      }}
    >
      {imageUrl && (
        <img
          src={imageUrl}
          alt={highlight.title}
          onError={markFailed}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
            display: "block",
          }}
        />
      )}

      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          background:
            "linear-gradient(180deg, rgba(15, 23, 42, 0.14) 0%, rgba(15, 23, 42, 0.52) 48%, rgba(9, 11, 16, 0.92) 100%)",
        }}
      />

      <div
        style={{
          position: "relative",
          zIndex: 1,
          padding: "14px 16px",
          display: "grid",
          gap: 4,
        }}
      >
        <div
          style={{
            fontSize: 14,
            fontWeight: 700,
            color: "#ffffff",
            letterSpacing: "-0.015em",
            lineHeight: 1.28,
          }}
        >
          {highlight.title}
        </div>
        <div
          style={{
            fontSize: 12.5,
            fontWeight: 460,
            color: "rgba(255, 255, 255, 0.88)",
            lineHeight: 1.42,
          }}
        >
          {highlight.caption}
        </div>
      </div>
    </div>
  );
}

function DeepDiveMemberCard({ item }: { item: DeepDiveItem }) {
  const validPhoto = safeHttpUrl(item.imageUrl);
  const [imgFailed, setImgFailed] = useState(false);
  const showPhoto = validPhoto && !imgFailed;

  return (
    <div className="oui-capability-row">
      <div className="oui-capability-marker oui-response-row-note" data-photo={showPhoto ? true : undefined}>
        {showPhoto ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={validPhoto} alt="" width={38} height={38} onError={() => setImgFailed(true)} />
        ) : (item.badge || item.group)}
      </div>
      <div className="oui-capability-title oui-response-row-title">{item.name}</div>
      <div className="oui-capability-description oui-response-row-note">{item.roleOrSubtitle}</div>
    </div>
  );
}

/**
 * Rich multi-image visual deep-dive board for unscoped queries ("Tell me about X",
 * "Full cast of X", "Explain X") featuring a hero poster banner, 4 stat tiles,
 * 3-4 visual highlight cards, interactive client-side group filter tabs,
 * callout card, and clickable web sources.
 */
export function EntityDeepDiveCard({
  title,
  subtitle,
  badge,
  heroImageUrl,
  summary,
  stats,
  visualHighlights,
  tabsLabel = "Key Breakdown",
  items,
  calloutTitle,
  calloutBody,
  sources,
}: EntityDeepDiveCardProps) {
  const [activeGroup, setActiveGroup] = useState<string>("All");

  const hero = useResolvedImage(heroImageUrl, `${title} ${subtitle ?? ""}`.trim());

  const uniqueGroups = useMemo(() => {
    const seen = new Set<string>();
    const groups: string[] = [];
    for (const item of items ?? []) {
      const g = item.group?.trim();
      if (g && !seen.has(g)) {
        seen.add(g);
        groups.push(g);
      }
    }
    return groups;
  }, [items]);

  const filteredItems = useMemo(() => {
    const list = items ?? [];
    if (activeGroup === "All") return list;
    return list.filter((it) => it.group?.trim() === activeGroup);
  }, [items, activeGroup]);

  return (
    <section
      className="oui-deep-dive"
      style={{
        width: "100%",
        minWidth: 0,
        display: "grid",
        gap: 20,
        color: "#111111",
      }}
    >
      {/* Top Header */}
      <header style={{ display: "grid", gap: 6 }}>
        <div className="oui-response-inline">
          {badge && (
            <span
              style={{
                fontSize: 11.5,
                fontWeight: 650,
                background: "#eef2ff",
                color: "#3730a3",
                padding: "3px 10px",
                borderRadius: 9999,
              }}
            >
              {badge}
            </span>
          )}
          {subtitle && (
            <span className="oui-response-meta">
              {subtitle}
            </span>
          )}
        </div>

        <h2 className="oui-response-title">
          {title}
        </h2>
      </header>

      {/* Left-Aligned Image Only (no oversized dark/blurred filler wrapper) */}
      {hero.imageUrl && (
        <div
          style={{
            display: "flex",
            justifyContent: "flex-start",
          }}
        >
          <img
            src={hero.imageUrl}
            alt={title}
            onError={hero.markFailed}
            style={{
              display: "block",
              width: "auto",
              maxWidth: "100%",
              maxHeight: 360,
              height: "auto",
              borderRadius: 16,
              objectFit: "cover",
            }}
          />
        </div>
      )}

      {/* Narrative Summary */}
      <FormattedProseMarkdown text={summary} />

      {/* 4-Tile Metadata Grid */}
      {stats && stats.length > 0 && (
        <div className="oui-response-group oui-response-rows">
          {stats.slice(0, 4).map((tile, idx) => (
            <div
              key={`${tile.label}-${idx}`}
              className="oui-stat-row"
            >
              <div style={{ display: "grid", gap: 2 }}>
                <span className="oui-response-row-title">
                  {tile.label}
                </span>
                {tile.sublabel && (
                  <span className="oui-response-meta">
                    {tile.sublabel}
                  </span>
                )}
              </div>
              <span className="oui-response-meta">
                {tile.value}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Multi-Image Visual Highlights Gallery (3-4+ visual cards) */}
      {visualHighlights && visualHighlights.length > 0 && (
        <div style={{ display: "grid", gap: 10 }}>
          <h3 className="oui-response-section-title">
            Premise &amp; Visual Highlights
          </h3>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
              gap: 12,
            }}
          >
            {visualHighlights.slice(0, 4).map((hl, idx) => (
              <HighlightVisualTile
                key={`${hl.title}-${idx}`}
                highlight={hl}
                subjectTitle={title}
                index={idx}
              />
            ))}
          </div>
        </div>
      )}

      {/* Interactive Filter Tabs + Visual Item Cards */}
      {items && items.length > 0 && (
        <div style={{ display: "grid", gap: 12 }}>
          <div
            className="oui-response-count-heading"
          >
            <h3 className="oui-response-section-title">
              {tabsLabel}
            </h3>
            <span className="oui-response-meta">
              Showing {filteredItems.length} of {items.length}
            </span>
          </div>

          {uniqueGroups.length > 0 && (
            <div className="oui-response-inline">
              <button
                type="button"
                className="oui-press"
                onClick={() => setActiveGroup("All")}
                style={{
                  border: "1px solid",
                  borderColor: activeGroup === "All" ? "#111111" : "#e4e4e7",
                  background: activeGroup === "All" ? "#111111" : "#ffffff",
                  color: activeGroup === "All" ? "#ffffff" : "#3f3f46",
                  borderRadius: 9999,
                  padding: "5px 12px",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer",
                  transition: "background-color 140ms ease, color 140ms ease, border-color 140ms ease",
                }}
              >
                All ({items.length})
              </button>
              {uniqueGroups.map((group) => {
                const active = activeGroup === group;
                const count = items.filter((i) => i.group?.trim() === group).length;
                return (
                  <button
                    key={group}
                    type="button"
                    className="oui-press"
                    onClick={() => setActiveGroup(group)}
                    style={{
                      border: "1px solid",
                      borderColor: active ? "#111111" : "#e4e4e7",
                      background: active ? "#111111" : "#ffffff",
                      color: active ? "#ffffff" : "#3f3f46",
                      borderRadius: 9999,
                      padding: "5px 12px",
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: "pointer",
                      transition: "background-color 140ms ease, color 140ms ease, border-color 140ms ease",
                    }}
                  >
                    {group} ({count})
                  </button>
                );
              })}
            </div>
          )}

          <div
            className="oui-response-group"
            style={{
              display: "grid",
              gridTemplateColumns: "minmax(0, 1fr)",
              gap: 16,
            }}
          >
            {filteredItems.map((item, idx) => (
              <DeepDiveMemberCard
                key={`${item.name}-${item.group}-${idx}`}
                item={item}
              />
            ))}
          </div>
        </div>
      )}

      {/* Optional Highlighted Callout Card */}
      {(calloutTitle || calloutBody) && (
        <div
          style={{
            background: "#f5f5f4",
            border: "none",
            borderRadius: 18,
            padding: "18px 22px",
            display: "grid",
            gap: 6,
          }}
        >
          {calloutTitle && (
            <h3 className="oui-response-section-title">
              {calloutTitle}
            </h3>
          )}
          {calloutBody && (
            <div className="oui-response-row-note">
              {calloutBody}
            </div>
          )}
        </div>
      )}

      {/* Clickable Sources Strip */}
      {sources && sources.length > 0 && (
        <div style={{ display: "grid", gap: 8 }}>
          <h3 className="oui-response-section-title">
            Sources
          </h3>
          <div className="oui-response-group oui-response-rows">
            {sources.slice(0, 6).map((src, idx) => {
              const href = safeHttpUrl(src.url);
              if (!href) return null;
              return (
                <a
                  key={`${src.domain}-${idx}`}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="oui-source-link"
                >
                  <span className="oui-response-row-title">
                    {src.title}
                  </span>
                  <span className="oui-response-meta oui-source-domain">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M7 17 17 7M7 7h10v10" />
                    </svg>
                    {src.domain}
                  </span>
                </a>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

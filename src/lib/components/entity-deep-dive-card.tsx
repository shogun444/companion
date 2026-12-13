"use client";

import { useEffect, useMemo, useState } from "react";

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

function groupAvatarColors(group: string): { bg: string; text: string } {
  const g = group.toLowerCase();
  if (g.includes("avengers") && !g.includes("new")) {
    return { bg: "#dbeafe", text: "#1e40af" };
  }
  if (g.includes("fantastic")) {
    return { bg: "#e0f2fe", text: "#0369a1" };
  }
  if (g.includes("x-men") || g.includes("mutant")) {
    return { bg: "#fef3c7", text: "#92400e" };
  }
  if (g.includes("new") || g.includes("thunderbolt")) {
    return { bg: "#ede9fe", text: "#5b21b6" };
  }
  if (g.includes("wakanda") || g.includes("talokan")) {
    return { bg: "#dcfce7", text: "#166534" };
  }
  if (g.includes("villain") || g.includes("doom")) {
    return { bg: "#fce7f3", text: "#9d174d" };
  }
  return { bg: "#f1f5f9", text: "#334155" };
}

function getInitials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "•"
  );
}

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

function DeepDiveMemberCard({
  item,
}: {
  item: DeepDiveItem;
}) {
  const validPhoto = safeHttpUrl(item.imageUrl);
  const [imgFailed, setImgFailed] = useState(false);
  const colors = groupAvatarColors(item.group || "");

  return (
    <div
      style={{
        background: "#f8f8fa",
        border: "1px solid #ececee",
        borderRadius: 14,
        padding: "10px 12px",
        display: "flex",
        alignItems: "center",
        gap: 10,
        minWidth: 0,
      }}
    >
      {validPhoto && !imgFailed ? (
        <img
          src={validPhoto}
          alt={item.name}
          onError={() => setImgFailed(true)}
          style={{
            width: 38,
            height: 38,
            borderRadius: 9999,
            objectFit: "cover",
            flexShrink: 0,
            border: "1px solid rgba(15, 23, 42, 0.08)",
          }}
        />
      ) : (
        <div
          style={{
            width: 38,
            height: 38,
            borderRadius: 9999,
            background: colors.bg,
            color: colors.text,
            fontSize: 12.5,
            fontWeight: 700,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }}
        >
          {getInitials(item.name)}
        </div>
      )}

      <div style={{ minWidth: 0, flex: 1, display: "grid", gap: 2 }}>
        <div
          style={{
            fontSize: 13.5,
            fontWeight: 650,
            color: "#111111",
            letterSpacing: "-0.012em",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {item.name}
        </div>
        <div
          style={{
            fontSize: 12,
            color: "#6b6b70",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {item.roleOrSubtitle}
        </div>
      </div>

      {(item.badge || item.group) && (
        <span
          style={{
            fontSize: 10.5,
            fontWeight: 650,
            background: colors.bg,
            color: colors.text,
            borderRadius: 9999,
            padding: "3px 8px",
            whiteSpace: "nowrap",
            flexShrink: 0,
          }}
        >
          {item.badge || item.group}
        </span>
      )}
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
      style={{
        width: "100%",
        background: "#FFFFFF",
        border: "1px solid #ECECEE",
        borderRadius: 22,
        padding: "22px 24px",
        boxShadow: "0 10px 30px rgba(15, 23, 42, 0.05)",
        display: "grid",
        gap: 20,
        color: "#111111",
      }}
    >
      {/* Top Header */}
      <header style={{ display: "grid", gap: 6 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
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
            <span style={{ fontSize: 12.5, fontWeight: 550, color: "#6b6b70" }}>
              {subtitle}
            </span>
          )}
        </div>

        <h2
          style={{
            margin: 0,
            fontSize: 23,
            fontWeight: 750,
            letterSpacing: "-0.025em",
            lineHeight: 1.2,
            color: "#111111",
          }}
        >
          {title}
        </h2>
      </header>

      {/* Blurred Backdrop + Centered Hero Banner */}
      <div
        style={{
          position: "relative",
          height: 220,
          borderRadius: 18,
          overflow: "hidden",
          background: "linear-gradient(135deg, #0f172a 0%, #1e1b4b 55%, #312e81 100%)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 16,
        }}
      >
        {hero.imageUrl && (
          <img
            src={hero.imageUrl}
            alt=""
            aria-hidden="true"
            onError={hero.markFailed}
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
              filter: "blur(24px) brightness(0.62)",
              transform: "scale(1.18)",
            }}
          />
        )}

        {hero.imageUrl ? (
          <img
            src={hero.imageUrl}
            alt={title}
            onError={hero.markFailed}
            style={{
              position: "relative",
              zIndex: 1,
              maxHeight: 188,
              maxWidth: "85%",
              borderRadius: 12,
              objectFit: "contain",
              boxShadow: "0 16px 36px rgba(0, 0, 0, 0.45)",
              display: "block",
            }}
          />
        ) : (
          <div
            style={{
              position: "relative",
              zIndex: 1,
              textAlign: "center",
              color: "#ffffff",
              display: "grid",
              gap: 6,
            }}
          >
            <span style={{ fontSize: 22, fontWeight: 750, letterSpacing: "-0.02em" }}>
              {title}
            </span>
            {subtitle && (
              <span style={{ fontSize: 13, color: "rgba(255,255,255,0.78)" }}>
                {subtitle}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Narrative Summary */}
      <div
        style={{
          fontSize: 14.8,
          fontWeight: 480,
          lineHeight: 1.62,
          color: "#1f2937",
          letterSpacing: "-0.012em",
        }}
      >
        {summary}
      </div>

      {/* 4-Tile Metadata Grid */}
      {stats && stats.length > 0 && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
            gap: 10,
          }}
        >
          {stats.slice(0, 4).map((tile, idx) => (
            <div
              key={`${tile.label}-${idx}`}
              style={{
                background: "#f8f8fa",
                border: "1px solid #ececee",
                borderRadius: 14,
                padding: "12px 14px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <div style={{ display: "grid", gap: 2 }}>
                <span style={{ fontSize: 13, fontWeight: 650, color: "#111111" }}>
                  {tile.label}
                </span>
                {tile.sublabel && (
                  <span style={{ fontSize: 11.5, color: "#6b6b70" }}>
                    {tile.sublabel}
                  </span>
                )}
              </div>
              <span
                style={{
                  fontSize: 13.5,
                  fontWeight: 700,
                  color: "#111111",
                  textAlign: "right",
                }}
              >
                {tile.value}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Multi-Image Visual Highlights Gallery (3-4+ visual cards) */}
      {visualHighlights && visualHighlights.length > 0 && (
        <div style={{ display: "grid", gap: 10 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: "#111111", letterSpacing: "-0.018em" }}>
            Premise &amp; Visual Highlights
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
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
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            <span style={{ fontSize: 15, fontWeight: 700, color: "#111111", letterSpacing: "-0.018em" }}>
              {tabsLabel}
            </span>
            <span style={{ fontSize: 12, fontWeight: 550, color: "#6b6b70" }}>
              Showing {filteredItems.length} of {items.length}
            </span>
          </div>

          {uniqueGroups.length > 0 && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button
                type="button"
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
                    }}
                  >
                    {group} ({count})
                  </button>
                );
              })}
            </div>
          )}

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(235px, 1fr))",
              gap: 10,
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
            background: "#f8f8fa",
            border: "1px solid #ececee",
            borderRadius: 16,
            padding: "14px 16px",
            display: "grid",
            gap: 5,
          }}
        >
          {calloutTitle && (
            <div style={{ fontSize: 14, fontWeight: 700, color: "#111111" }}>
              {calloutTitle}
            </div>
          )}
          {calloutBody && (
            <div style={{ fontSize: 13.5, lineHeight: 1.55, color: "#3f3f46" }}>
              {calloutBody}
            </div>
          )}
        </div>
      )}

      {/* Clickable Sources Strip */}
      {sources && sources.length > 0 && (
        <div style={{ display: "grid", gap: 8 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: "#52525b" }}>
            Sources
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
              gap: 8,
            }}
          >
            {sources.slice(0, 6).map((src, idx) => {
              const href = safeHttpUrl(src.url);
              if (!href) return null;
              return (
                <a
                  key={`${src.domain}-${idx}`}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    background: "#fafafa",
                    border: "1px solid #ececee",
                    borderRadius: 12,
                    padding: "9px 12px",
                    textDecoration: "none",
                    display: "grid",
                    gap: 3,
                  }}
                >
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 650,
                      color: "#2563eb",
                    }}
                  >
                    {src.domain} ↗
                  </span>
                  <span
                    style={{
                      fontSize: 12.5,
                      fontWeight: 600,
                      color: "#111111",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {src.title}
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

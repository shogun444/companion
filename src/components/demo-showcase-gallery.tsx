"use client";

import React, { useEffect, useMemo, useState } from "react";

export type DemoCategory = "Featured" | "Playground" | "Community projects";

export interface OpenUIDemoItem {
  id: string;
  title: string;
  category: DemoCategory;
  url: string;
  githubRepo?: string;
}

export const OPENUI_DEMOS: OpenUIDemoItem[] = [
  // Featured (7)
  {
    id: "f1-dashboard",
    title: "F1 Dashboard",
    category: "Featured",
    url: "https://www.openui.com/demo/f1-dashboard",
    githubRepo: "thesysdev/openui-f1-dashboard",
  },
  {
    id: "sales-dashboard",
    title: "Sales Dashboard",
    category: "Featured",
    url: "https://www.openui.com/demo/sales-dashboard",
    githubRepo: "thesysdev/openui-sales-dashboard",
  },
  {
    id: "open-intelligent-ui",
    title: "Open Intelligent UI",
    category: "Featured",
    url: "https://www.openui.com/demo/intelligent-ui",
    githubRepo: "thesysdev/open-intelligent-ui",
  },
  {
    id: "appless",
    title: "AppLess",
    category: "Featured",
    url: "https://www.openui.com/appless",
    githubRepo: "thesysdev/appless",
  },
  {
    id: "trip-planner",
    title: "Trip Planner",
    category: "Featured",
    url: "https://www.openui.com/demo/trip-planner/planner",
    githubRepo: "thesysdev/openui-trip-planner",
  },
  {
    id: "the-hn-times",
    title: "The HN Times",
    category: "Featured",
    url: "https://thehntimes.com/",
    githubRepo: "thesysdev/hntimes",
  },
  {
    id: "openui-chat",
    title: "OpenUI Chat",
    category: "Featured",
    url: "https://www.openui.com/chat",
  },
  // Playground (2)
  {
    id: "compare",
    title: "Compare",
    category: "Playground",
    url: "https://www.openui.com/compare",
  },
  {
    id: "openui-vs-json",
    title: "OpenUI vs JSON",
    category: "Playground",
    url: "https://www.openui.com/openui-vs-json",
  },
  // Community projects (13)
  {
    id: "learnify",
    title: "Learnify",
    category: "Community projects",
    url: "https://learnify.ahmedfahim.dev/",
    githubRepo: "ahmedfahim21/Learnify",
  },
  {
    id: "curio",
    title: "Curio",
    category: "Community projects",
    url: "https://curio-landing-phi.vercel.app/",
    githubRepo: "JoseEstevez520/curio",
  },
  {
    id: "openui-forge",
    title: "OpenUI Forge",
    category: "Community projects",
    url: "https://spruce-prism-8yya.here.now/",
    githubRepo: "OthmanAdi/openui-forge",
  },
  {
    id: "gaia",
    title: "GAIA",
    category: "Community projects",
    url: "https://heygaia.io/",
    githubRepo: "theexperiencecompany/gaia",
  },
  {
    id: "qwenpaw-openui",
    title: "QwenPaw OpenUI",
    category: "Community projects",
    url: "https://qwenpaw.agentscope.io/",
    githubRepo: "agentscope-ai/QwenPaw",
  },
  {
    id: "airi",
    title: "AIRI",
    category: "Community projects",
    url: "https://airi.moeru.ai/docs/",
    githubRepo: "moeru-ai/airi",
  },
  {
    id: "openalgo",
    title: "OpenAlgo",
    category: "Community projects",
    url: "https://docs.openalgo.in/",
    githubRepo: "marketcalls/openalgo",
  },
  {
    id: "windshift",
    title: "Windshift",
    category: "Community projects",
    url: "https://windshift.sh/",
    githubRepo: "Windshiftapp/core",
  },
  {
    id: "peri",
    title: "Peri",
    category: "Community projects",
    url: "https://docs.peri-code.dev/",
    githubRepo: "KonghaYao/peri",
  },
  {
    id: "origintrail-dkg",
    title: "OriginTrail DKG",
    category: "Community projects",
    url: "https://origintrail.io/",
    githubRepo: "OriginTrail/dkg",
  },
  {
    id: "openui-sports",
    title: "OpenUI Sports",
    category: "Community projects",
    url: "https://naivesolution.dev/projects/openui-sports",
    githubRepo: "mireabot/openui-gen",
  },
  {
    id: "bb-dashboards",
    title: "bb Dashboards",
    category: "Community projects",
    url: "https://muhammad-ahsan-dev.vercel.app/products/bb-dashboards",
    githubRepo: "ahsan7162/bb-plugin-dashboards",
  },
  {
    id: "commonly",
    title: "Commonly",
    category: "Community projects",
    url: "https://commonly.me/",
    githubRepo: "Team-Commonly/commonly",
  },
];

const FILTERS: ("All" | DemoCategory)[] = [
  "All",
  "Featured",
  "Playground",
  "Community projects",
];

/**
 * Minimalist OpenUI Demos Gallery fetched live from https://www.openui.com/demos.
 * Renders frosted filter pills (+ an × button to collapse/restore demos),
 * image shimmer while loading, real preview images, pure top-right SVG arrow, and title only.
 */
export function DemoShowcaseGallery() {
  const [filter, setFilter] = useState<"All" | DemoCategory>("All");
  const [demosVisible, setDemosVisible] = useState(true);
  const [images, setImages] = useState<Record<string, string>>({});
  const [fetched, setFetched] = useState(false);
  const [loadedMap, setLoadedMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let cancelled = false;
    fetch("/api/openui-demos")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { images?: Record<string, string> } | null) => {
        if (!cancelled && data?.images) {
          setImages(data.images);
        }
      })
      .catch(() => {
        // Fallback handled per card via GitHub OpenGraph preview when available
      })
      .finally(() => {
        if (!cancelled) setFetched(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const visibleDemos = useMemo(() => {
    if (filter === "All") return OPENUI_DEMOS;
    return OPENUI_DEMOS.filter((d) => d.category === filter);
  }, [filter]);

  return (
    <section
      aria-label="OpenUI Demos"
      style={{
        width: "100%",
        maxWidth: 1120,
        margin: "16px auto 0",
        padding: "0 24px 72px",
        textAlign: "left",
      }}
    >
      {/* Centered Filter Pills + Cross (×) Toggle directly under Prompt Bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexWrap: "wrap",
          gap: 8,
          marginBottom: demosVisible ? 28 : 0,
        }}
      >
        {FILTERS.map((cat) => {
          const active = demosVisible && filter === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setFilter(cat);
                setDemosVisible(true);
              }}
              style={{
                border: "none",
                outline: "none",
                background: active
                  ? "#18181b"
                  : "rgba(255, 255, 255, 0.84)",
                backdropFilter: "blur(8px)",
                color: active ? "#ffffff" : "#52525b",
                fontSize: 12,
                fontWeight: 500,
                padding: "6px 14px",
                borderRadius: 9999,
                cursor: "pointer",
                letterSpacing: "-0.01em",
              }}
            >
              {cat}
            </button>
          );
        })}

        {demosVisible && (
          <button
            type="button"
            title="Hide demos"
            aria-label="Hide demos"
            onClick={() => setDemosVisible(false)}
            style={{
              width: 28,
              height: 28,
              borderRadius: 9999,
              border: "none",
              outline: "none",
              background: "rgba(255, 255, 255, 0.84)",
              backdropFilter: "blur(8px)",
              color: "#71717a",
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        )}
      </div>

      {/* Real-Image Demo Grid */}
      {demosVisible && (
        <div className="oui-demo-grid">
          {visibleDemos.map((demo) => {
            const fallbackOg = demo.githubRepo
              ? `https://opengraph.githubassets.com/1/${demo.githubRepo}`
              : "";
            const imgSrc = images[demo.id] || (fetched ? fallbackOg : "");
            const isImgReady = Boolean(imgSrc && loadedMap[demo.id]);

            return (
              <a
                key={demo.id}
                href={demo.url}
                target="_blank"
                rel="noopener noreferrer"
                className="oui-demo-card"
              >
                <div className="oui-demo-thumb">
                  {/* Built-in image shimmer stays visible until image finishes loading */}
                  {!isImgReady && (
                    <div
                      className="oui-image-shimmer"
                      style={{
                        position: "absolute",
                        inset: 0,
                        width: "100%",
                        height: "100%",
                      }}
                    />
                  )}

                  {imgSrc && (
                    <img
                      src={imgSrc}
                      alt={demo.title}
                      loading="lazy"
                      onLoad={() =>
                        setLoadedMap((prev) => ({ ...prev, [demo.id]: true }))
                      }
                      onError={(e) => {
                        const img = e.currentTarget;
                        if (fallbackOg && img.src !== fallbackOg) {
                          img.src = fallbackOg;
                        } else {
                          img.style.display = "none";
                          setLoadedMap((prev) => ({ ...prev, [demo.id]: true }));
                        }
                      }}
                      style={{
                        width: "100%",
                        height: "100%",
                        objectFit: "cover",
                        display: "block",
                        opacity: isImgReady ? 1 : 0,
                        transition: "opacity 220ms ease",
                      }}
                    />
                  )}

                  {/* Plain Top-Right SVG Arrow (no background, no roundness, no animation) */}
                  <span className="oui-demo-arrow" aria-hidden="true">
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.1"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M7 17 17 7" />
                      <path d="M7 7h10v10" />
                    </svg>
                  </span>
                </div>

                <div
                  style={{
                    fontSize: 13.5,
                    fontWeight: 500,
                    color: "#18181b",
                    letterSpacing: "-0.015em",
                    textAlign: "left",
                    padding: "0 6px",
                  }}
                >
                  {demo.title}
                </div>
              </a>
            );
          })}
        </div>
      )}
    </section>
  );
}

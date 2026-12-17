"use client";

import React, { useEffect, useId, useRef, useState } from "react";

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
  "Featured",
  "Playground",
  "Community projects",
  "All",
];

export function DemoShowcaseGallery() {
  const panelId = useId();
  const showcase = useRef<HTMLElement>(null);
  const [filter, setFilter] = useState<"All" | DemoCategory | null>(null);

  useEffect(() => {
    if (filter === null) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    showcase.current?.scrollIntoView({ behavior: reducedMotion ? "instant" : "smooth", block: "start" });
  }, [filter]);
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

  const visibleDemos = filter === "All" ? OPENUI_DEMOS : OPENUI_DEMOS.filter((demo) => demo.category === filter);

  return (
    <section ref={showcase} aria-label="OpenUI Demos" className="oui-home-showcase">
      <div className="oui-showcase-filters">
        {FILTERS.map((category) => (
          <button
            key={category}
            type="button"
            className="oui-showcase-filter"
            aria-controls={panelId}
            aria-expanded={filter === category}
            onClick={() => setFilter((current) => current === category ? null : category)}
          >
            {category === "All" ? "All projects" : category === "Community projects" ? "Community" : category}
          </button>
        ))}
        {filter !== null && (
          <button
            type="button"
            className="oui-showcase-filter oui-showcase-close"
            aria-label="Hide demo cards"
            aria-controls={panelId}
            onClick={(event) => {
              event.currentTarget.parentElement?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus();
              setFilter(null);
            }}
          >
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="m4 4 8 8m0-8-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        )}
      </div>

      <div id={panelId} className="oui-showcase-panel" hidden={filter === null}>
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
                    fontSize: 17,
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
      </div>
    </section>
  );
}

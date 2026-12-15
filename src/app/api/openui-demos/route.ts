import { NextResponse } from "next/server";

export const runtime = "nodejs";

interface DemoTarget {
  id: string;
  title: string;
  matchers: string[];
  siteUrl: string;
  githubRepo?: string;
}

const DEMO_TARGETS: DemoTarget[] = [
  {
    id: "f1-dashboard",
    title: "F1 Dashboard",
    matchers: ["f1-dashboard", "f1 dashboard", "openf1"],
    siteUrl: "https://www.openui.com/demo/f1-dashboard",
    githubRepo: "thesysdev/openui-f1-dashboard",
  },
  {
    id: "sales-dashboard",
    title: "Sales Dashboard",
    matchers: ["sales-dashboard", "sales dashboard"],
    siteUrl: "https://www.openui.com/demo/sales-dashboard",
    githubRepo: "thesysdev/openui-sales-dashboard",
  },
  {
    id: "open-intelligent-ui",
    title: "Open Intelligent UI",
    matchers: ["intelligent-ui", "open intelligent ui"],
    siteUrl: "https://www.openui.com/demo/intelligent-ui",
    githubRepo: "thesysdev/open-intelligent-ui",
  },
  {
    id: "appless",
    title: "AppLess",
    matchers: ["appless"],
    siteUrl: "https://www.openui.com/appless",
    githubRepo: "thesysdev/appless",
  },
  {
    id: "trip-planner",
    title: "Trip Planner",
    matchers: ["trip-planner", "trip planner", "trivago"],
    siteUrl: "https://www.openui.com/demo/trip-planner/planner",
    githubRepo: "thesysdev/openui-trip-planner",
  },
  {
    id: "the-hn-times",
    title: "The HN Times",
    matchers: ["hntimes", "thehntimes", "hn times"],
    siteUrl: "https://thehntimes.com/",
    githubRepo: "thesysdev/hntimes",
  },
  {
    id: "openui-chat",
    title: "OpenUI Chat",
    matchers: ["openui-chat", "openui chat", "/chat"],
    siteUrl: "https://www.openui.com/chat",
  },
  {
    id: "compare",
    title: "Compare",
    matchers: ["/compare", "compare"],
    siteUrl: "https://www.openui.com/compare",
  },
  {
    id: "openui-vs-json",
    title: "OpenUI vs JSON",
    matchers: ["openui-vs-json", "openui vs json"],
    siteUrl: "https://www.openui.com/openui-vs-json",
  },
  {
    id: "learnify",
    title: "Learnify",
    matchers: ["learnify"],
    siteUrl: "https://learnify.ahmedfahim.dev/",
    githubRepo: "ahmedfahim21/Learnify",
  },
  {
    id: "curio",
    title: "Curio",
    matchers: ["curio"],
    siteUrl: "https://curio-landing-phi.vercel.app/",
    githubRepo: "JoseEstevez520/curio",
  },
  {
    id: "openui-forge",
    title: "OpenUI Forge",
    matchers: ["openui-forge", "openui forge"],
    siteUrl: "https://spruce-prism-8yya.here.now/",
    githubRepo: "OthmanAdi/openui-forge",
  },
  {
    id: "gaia",
    title: "GAIA",
    matchers: ["heygaia", "gaia"],
    siteUrl: "https://heygaia.io/",
    githubRepo: "theexperiencecompany/gaia",
  },
  {
    id: "qwenpaw-openui",
    title: "QwenPaw OpenUI",
    matchers: ["qwenpaw"],
    siteUrl: "https://qwenpaw.agentscope.io/",
    githubRepo: "agentscope-ai/QwenPaw",
  },
  {
    id: "airi",
    title: "AIRI",
    matchers: ["airi.moeru", "moeru-ai/airi", "airi"],
    siteUrl: "https://airi.moeru.ai/docs/",
    githubRepo: "moeru-ai/airi",
  },
  {
    id: "openalgo",
    title: "OpenAlgo",
    matchers: ["openalgo"],
    siteUrl: "https://docs.openalgo.in/",
    githubRepo: "marketcalls/openalgo",
  },
  {
    id: "windshift",
    title: "Windshift",
    matchers: ["windshift"],
    siteUrl: "https://windshift.sh/",
    githubRepo: "Windshiftapp/core",
  },
  {
    id: "peri",
    title: "Peri",
    matchers: ["peri-code", "konghayao/peri", "peri"],
    siteUrl: "https://docs.peri-code.dev/",
    githubRepo: "KonghaYao/peri",
  },
  {
    id: "origintrail-dkg",
    title: "OriginTrail DKG",
    matchers: ["origintrail", "dkg"],
    siteUrl: "https://origintrail.io/",
    githubRepo: "OriginTrail/dkg",
  },
  {
    id: "openui-sports",
    title: "OpenUI Sports",
    matchers: ["openui-sports", "openui sports", "openui-gen"],
    siteUrl: "https://naivesolution.dev/projects/openui-sports",
    githubRepo: "mireabot/openui-gen",
  },
  {
    id: "bb-dashboards",
    title: "bb Dashboards",
    matchers: ["bb-dashboards", "bb dashboards", "bb-plugin-dashboards"],
    siteUrl: "https://muhammad-ahsan-dev.vercel.app/products/bb-dashboards",
    githubRepo: "ahsan7162/bb-plugin-dashboards",
  },
  {
    id: "commonly",
    title: "Commonly",
    matchers: ["commonly"],
    siteUrl: "https://commonly.me/",
    githubRepo: "Team-Commonly/commonly",
  },
];

function resolveAssetUrl(raw: string, baseUrl: string): string | null {
  const cleaned = raw
    .replace(/\\u0026/g, "&")
    .replace(/\\\//g, "/")
    .replace(/&amp;/g, "&")
    .trim();
  if (!cleaned || cleaned.startsWith("data:") || /\.(?:ico)(?:$|\?)/i.test(cleaned)) {
    return null;
  }

  // Unwrap Next.js image optimization URLs so browser fetches cleanly
  if (cleaned.includes("/_next/image") && cleaned.includes("url=")) {
    try {
      const full = new URL(cleaned, baseUrl);
      const inner = full.searchParams.get("url");
      if (inner) {
        return new URL(inner, baseUrl).toString();
      }
    } catch {
      // Fall through cleanly
    }
  }

  try {
    const resolved = new URL(cleaned, baseUrl).toString();
    if (!/^https?:\/\//i.test(resolved)) return null;
    if (/favicon|apple-touch-icon|logo-mark|openui-logo/i.test(resolved)) return null;
    return resolved;
  } catch {
    return null;
  }
}

function extractImageUrlsFromHtml(html: string, baseUrl: string): { pos: number; url: string }[] {
  const out: { pos: number; url: string }[] = [];
  const seen = new Set<string>();

  const pushAt = (pos: number, raw: string) => {
    const url = resolveAssetUrl(raw, baseUrl);
    if (!url || seen.has(url)) return;
    seen.add(url);
    out.push({ pos, url });
  };

  // 1) Standard <img src="..."> and <video poster="...">
  const imgRegex = /<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = imgRegex.exec(html)) !== null) {
    pushAt(m.index, m[1]);
  }

  const posterRegex = /<video\b[^>]*\bposter=["']([^"']+)["'][^>]*>/gi;
  while ((m = posterRegex.exec(html)) !== null) {
    pushAt(m.index, m[1]);
  }

  // 2) Escaped/raw image paths in Next.js RSC payload or inline JSON (png, jpg, jpeg, webp, avif, gif)
  const pathRegex =
    /["']((?:https?:\/\/|\/)[^"'\\\s<>]+?\.(?:png|jpe?g|webp|avif|gif)(?:\?[^"'\\\s<>]*)?)["']/gi;
  while ((m = pathRegex.exec(html)) !== null) {
    pushAt(m.index, m[1]);
  }

  // 3) Next/Image URL references
  const nextImgRegex = /["'](\/_next\/image\?url=[^"'\\\s<>]+)["']/gi;
  while ((m = nextImgRegex.exec(html)) !== null) {
    pushAt(m.index, m[1]);
  }

  return out;
}

function extractOgImage(html: string, baseUrl: string): string | null {
  const patterns = [
    /<meta\b[^>]*\bproperty=["']og:image["'][^>]*\bcontent=["']([^"']+)["']/i,
    /<meta\b[^>]*\bcontent=["']([^"']+)["'][^>]*\bproperty=["']og:image["']/i,
    /<meta\b[^>]*\bname=["']twitter:image["'][^>]*\bcontent=["']([^"']+)["']/i,
    /<meta\b[^>]*\bcontent=["']([^"']+)["'][^>]*\bname=["']twitter:image["']/i,
  ];
  for (const re of patterns) {
    const match = re.exec(html);
    if (match?.[1]) {
      const resolved = resolveAssetUrl(match[1], baseUrl);
      if (resolved) return resolved;
    }
  }
  return null;
}

async function fetchWithTimeout(url: string, ms: number): Promise<string | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
      },
      next: { revalidate: 3600 },
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function GET() {
  const images: Record<string, string> = {};
  const demosHtml = await fetchWithTimeout("https://www.openui.com/demos", 5500);

  if (demosHtml) {
    const htmlLower = demosHtml.toLowerCase();
    const extracted = extractImageUrlsFromHtml(demosHtml, "https://www.openui.com");
    const usedUrls = new Set<string>();

    for (const demo of DEMO_TARGETS) {
      let bestUrl: string | null = null;

      // Pass 1: Filename/path directly contains the demo slug
      const slugHit = extracted.find((img) => {
        if (usedUrls.has(img.url)) return false;
        const low = img.url.toLowerCase();
        return demo.matchers.some((m) => low.includes(m.replace(/\s+/g, "-")) || low.includes(m.replace(/\s+/g, "")));
      });
      if (slugHit) {
        bestUrl = slugHit.url;
      }

      // Pass 2: Closest <img> near the demo's title or URL occurrence inside openui.com/demos HTML
      if (!bestUrl) {
        let anchorIdx = -1;
        for (const m of demo.matchers) {
          const idx = htmlLower.indexOf(m);
          if (idx !== -1) {
            anchorIdx = idx;
            break;
          }
        }
        if (anchorIdx !== -1) {
          let minDist = 2600;
          for (const img of extracted) {
            if (usedUrls.has(img.url)) continue;
            const dist = Math.abs(img.pos - anchorIdx);
            if (dist < minDist) {
              minDist = dist;
              bestUrl = img.url;
            }
          }
        }
      }

      if (bestUrl) {
        usedUrls.add(bestUrl);
        images[demo.id] = bestUrl;
      }
    }
  }

  // Fallback pass for any demo whose image wasn't inline on openui.com/demos:
  // check its live site og:image (or real GitHub OpenGraph preview image).
  const missing = DEMO_TARGETS.filter((d) => !images[d.id]);
  if (missing.length > 0) {
    await Promise.allSettled(
      missing.map(async (demo) => {
        const html = await fetchWithTimeout(demo.siteUrl, 3000);
        const og = html ? extractOgImage(html, demo.siteUrl) : null;
        if (og) {
          images[demo.id] = og;
        } else if (demo.githubRepo) {
          images[demo.id] = `https://opengraph.githubassets.com/1/${demo.githubRepo}`;
        }
      }),
    );
  }

  return NextResponse.json(
    { images },
    {
      headers: {
        "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
      },
    },
  );
}

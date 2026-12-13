import { openui } from "@/lib/openui";
import { NextRequest, NextResponse } from "next/server";

async function fetchWikipediaImage(query: string, signal: AbortSignal): Promise<{ imageUrl: string | null; pageUrl: string | null }> {
  try {
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=1`;
    const searchRes = await fetch(searchUrl, {
      signal,
      headers: { "User-Agent": "smart-inbox-openui/1.0" },
    });
    if (!searchRes.ok) return { imageUrl: null, pageUrl: null };
    const searchData = (await searchRes.json()) as {
      query?: { search?: { title?: string }[] };
    };
    const title = searchData.query?.search?.[0]?.title;
    if (!title) return { imageUrl: null, pageUrl: null };

    const summaryRes = await fetch(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`,
      {
        signal,
        headers: { "User-Agent": "smart-inbox-openui/1.0" },
      },
    );
    if (!summaryRes.ok) return { imageUrl: null, pageUrl: null };
    const summary = (await summaryRes.json()) as {
      thumbnail?: { source?: string };
      originalimage?: { source?: string };
      content_urls?: { desktop?: { page?: string } };
    };
    return {
      imageUrl: summary.thumbnail?.source ?? summary.originalimage?.source ?? null,
      pageUrl: summary.content_urls?.desktop?.page ?? null,
    };
  } catch {
    return { imageUrl: null, pageUrl: null };
  }
}

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q")?.trim();
  if (!q) {
    return NextResponse.json({ imageUrl: null, pageUrl: null }, { status: 400 });
  }

  try {
    const res = await openui.search.images(
      { query: q, numResults: 2 },
      { signal: req.signal },
    );
    const first = res.results?.find((r) => Boolean(r.imageUrl || r.thumbnailUrl));
    if (first) {
      return NextResponse.json(
        {
          imageUrl: first.imageUrl || first.thumbnailUrl || null,
          pageUrl: first.pageUrl || null,
        },
        {
          headers: {
            "Cache-Control": "public, max-age=3600",
          },
        },
      );
    }
  } catch {
    // Fall through to Wikipedia image lookup for landmarks, places, animals, etc.
  }

  const wiki = await fetchWikipediaImage(q, req.signal);
  return NextResponse.json(wiki, {
    headers: {
      "Cache-Control": "public, max-age=3600",
    },
  });
}

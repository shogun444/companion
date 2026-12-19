import type { OpenUIClient } from "@openuidev/server";

type Search = Pick<OpenUIClient["search"], "images" | "web">;
type Photo = { imageUrl: string; pageUrl: string };

// Prefer the original over a thumbnail. Keep other candidates for browsers
// where the original won't decode or the source blocks external embeds.
export async function recommendationPhotos(search: Search, query: string, signal?: AbortSignal, gallery = false): Promise<Photo[]> {
  const photos = new Map<string, Photo>();
  function add(url: string | undefined, pageUrl: string) {
    if (url?.startsWith("https://") && !photos.has(url)) photos.set(url, { imageUrl: url, pageUrl });
  }
  try {
    const { results } = await search.images({ query, numResults: gallery ? 10 : 5 }, { signal });
    for (const result of results) {
      add(result.imageUrl, result.pageUrl);
      if(!gallery || !result.imageUrl) add(result.thumbnailUrl, result.pageUrl);
    }
  } catch (error) {
    if (signal?.aborted) throw error;
  }
  if (!photos.size) {
    // Web results can still contain publisher photos when image search is unavailable.
    const { results } = await search.web({ query, numResults: 8 }, { signal });
    const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
    const terms = [...new Set(words(query).filter(word => word.length > 2))];
    const scored = results.map(result => {
      const text = new Set(words(result.title + " " + result.url));
      return { result, score: terms.filter(word => text.has(word)).length };
    });
    for (const { result, score } of scored.sort((a, b) => b.score - a.score)) {
      if (score >= Math.min(terms.length, 2)) add(result.image, result.url);
    }
  }
  return [...photos.values()];
}

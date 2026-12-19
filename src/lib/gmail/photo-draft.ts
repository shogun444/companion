const PHOTO_HOSTS = new Set(["img.restaurantguru.com", "img3.restaurantguru.com", "img4.restaurantguru.com"]);

export function matchesWikipediaPhotoSource(pageUrl: string | null | undefined, name: string): boolean {
  if (!pageUrl || !name) return false;
  try {
    const page = new URL(pageUrl);
    const article = decodeURIComponent(page.pathname.split("/").at(-1) ?? "")
      .replace(/_/g, " ")
      .replace(/\s*\([^)]*\)$/, "")
      .trim()
      .toLowerCase();
    return page.hostname === "en.wikipedia.org" && article === name.trim().toLowerCase();
  } catch {
    return false;
  }
}

export function restaurantPhotoUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && PHOTO_HOSTS.has(url.hostname) &&
        !url.username && !url.password && !url.port && !url.search && !url.hash &&
        /^\/w\d{2,4}\/h\d{2,4}\/[a-z0-9_.%~-]+\.jpe?g$/i.test(url.pathname) &&
        url.pathname.length < 300) return url.href;
  } catch {
    // A malformed photo URL stays in the plain-text draft.
  }
  return undefined;
}

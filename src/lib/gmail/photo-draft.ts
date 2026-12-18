const PHOTO_HOSTS = new Set(["img.restaurantguru.com", "img3.restaurantguru.com", "img4.restaurantguru.com"]);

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

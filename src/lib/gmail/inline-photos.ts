import { restaurantPhotoUrl } from "./photo-draft.ts";

const MAX_PHOTOS = 8;
const MAX_PHOTO_BYTES = 512 * 1024;

async function downloadPhoto(url: string, fetchImpl: typeof fetch): Promise<Buffer> {
  // URLs are restricted to fixed public HTTPS CDN origins and a JPEG path.
  const response = await fetchImpl(url, {
    redirect: "error",
    credentials: "omit",
    cache: "no-store",
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok || !response.body ||
      response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "image/jpeg" ||
      Number(response.headers.get("content-length")) > MAX_PHOTO_BYTES) {
    await response.body?.cancel();
    throw new Error("photo_unavailable");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_PHOTO_BYTES) {
        await reader.cancel();
        throw new Error("photo_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = Buffer.concat(chunks, length);
  if (bytes.length < 5 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new Error("invalid_jpeg");
  return bytes;
}

export async function embedRestaurantPhotos(html: string | undefined, fetchImpl: typeof fetch) {
  if (!html) return { html, inlinePhotos: [] };
  const imageSrc = /(<img\s+src=")(https:\/\/[^"<>\s]+)(")/gi;
  const photos = new Map<string, string>();
  const rewritten = html.replace(imageSrc, (tag, before: string, raw: string, after: string) => {
    const url = restaurantPhotoUrl(raw);
    if (!url) return tag;
    const id = photos.get(url) ?? `restaurant-${photos.size + 1}@openui.local`;
    photos.set(url, id);
    return `${before}cid:${id}${after}`;
  });
  if (photos.size > MAX_PHOTOS) throw new Error("too_many_photos");
  const inlinePhotos = await Promise.all([...photos].map(async ([url, id]) => ({ id, bytes: await downloadPhoto(url, fetchImpl) })));
  return { html: rewritten, inlinePhotos };
}

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { artworkId, stationery } from "./stationery.ts";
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

export async function embedRestaurantPhotos(
  html: string | undefined,
  fetchImpl: typeof fetch,
  { allowRemoteFallback = false } = {},
) {
  if (!html) return { html, inlinePhotos: [] };
  const plots:{id:string;bytes:Buffer}[]=[];
  html=html.replace(/<img src="data:image\/png;base64,([A-Za-z0-9+/]+=*)"/g,(_,data:string)=>{
    const bytes=Buffer.from(data,"base64");
    if(plots.length>=64 || bytes.length>MAX_PHOTO_BYTES || bytes.subarray(0,8).toString("hex")!=="89504e470d0a1a0a")throw Error("invalid_plot");
    const id="plot-"+plots.length+"@openui.local";
    plots.push({id,bytes});
    return '<img src="cid:'+id+'"';
  });
  const imageSrc = /(<img\s+src=")(https:\/\/[^"<>\s]+)(")/gi;
  const photos = new Map<string, string>();
  for (const [, , raw] of html.matchAll(imageSrc)) {
    const url = restaurantPhotoUrl(raw);
    if (!url || photos.has(url)) continue;
    if (allowRemoteFallback && photos.size >= MAX_PHOTOS) break;
    photos.set(url, `restaurant-${photos.size + 1}@openui.local`);
  }
  if (photos.size > MAX_PHOTOS) throw new Error("too_many_photos");
  const downloads = await Promise.all([...photos].map(async ([url, id]) => {
    const bytes = await downloadPhoto(url, fetchImpl).catch((error: unknown) => {
      if (!allowRemoteFallback) throw error;
      photos.delete(url);
      return null;
    });
    return bytes ? { id, bytes } : null;
  }));
  const inlinePhotos = downloads.filter((photo) => photo !== null);
  const rewritten = html.replace(imageSrc, (tag, before: string, raw: string, after: string) => {
    const url = restaurantPhotoUrl(raw);
    const id = url && photos.get(url);
    return id ? `${before}cid:${id}${after}` : tag;
  });
  const artwork = await Promise.all(stationery
    .filter(name => rewritten.includes(`src="cid:${artworkId(name)}"`))
    .map(async name => ({
      id: artworkId(name),
      bytes: await readFile(join(process.cwd(), "public", "mail", name + ".png")),
    })));
  return { html: rewritten, inlinePhotos: [...inlinePhotos, ...plots, ...artwork] };
}

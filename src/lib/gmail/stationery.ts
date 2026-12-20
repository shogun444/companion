// The draft and outgoing MIME share the same image references. Only the
// browser preview needs local URLs instead of Content-IDs.
export const stationery = ["holly", "pine", "mascot"] as const;
export type Artwork = typeof stationery[number];

export function artworkId(name: Artwork) {
  return `companion-${name}@openui.local`;
}

export function previewArtwork(html: string) {
  for (const name of stationery) {
    html = html.replaceAll(`src="cid:${artworkId(name)}"`, `src="/mail/${name}.png"`);
  }
  return html;
}

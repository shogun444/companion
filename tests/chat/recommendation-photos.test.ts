import assert from "node:assert/strict";
import test from "node:test";
import { recommendationPhotos } from "../../src/lib/recommendation-photos.ts";

test("a failed original has thumbnail and secondary candidates without duplicate downloads", async () => {
  const pageUrl = "https://example.org/product";
  const original = { title: "Face cream", source: "Example", pageUrl, imageUrl: pageUrl + ".jpg", thumbnailUrl: pageUrl + "-small.jpg" };
  const photos = await recommendationPhotos({
    images: async ({ query }) => ({ query, results: [original, original, { ...original, imageUrl: pageUrl + "-2.jpg" }] }),
    web: async () => assert.fail("unnecessary web search"),
  }, "Face cream");
  assert.deepEqual(photos.map(photo => photo.imageUrl), [original.imageUrl, original.thumbnailUrl, pageUrl + "-2.jpg"]);
});

test("unavailable image search falls back to relevant publisher images in order", async () => {
  const photos = await recommendationPhotos({
    images: async () => { throw new Error("429"); },
    web: async ({ query }) => ({ query, results: [
      { title: "Winter holidays", url: "https://example.org", image: "https://example.org/snow.jpg" },
      { title: "Atoderm Creme", url: "https://shop.example", image: "https://shop.example/photo.jpg" },
      { title: "Bioderma Atoderm Crème Ultra", url: "https://brand.example", image: "https://brand.example/photo.jpg" },
    ] }),
  }, "Bioderma Atoderm Creme Ultra");
  assert.deepEqual(photos.map(photo => photo.pageUrl), ["https://brand.example", "https://shop.example"]);
});

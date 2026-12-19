import type { OpenUIClient } from "@openuidev/server";
import { recommendationPhotos } from "./recommendation-photos";
import { executeGetWeather, getWeatherTool } from "@/lib/tools/get-weather";
import { normalizeStockRange } from "@/lib/stocks/types";
import { getStocksBatch } from "@/lib/stocks/yahoo";
import { tool } from "ai";
import { z } from "zod";

import { destination } from "./place-geocode";
import { locate, placesTool } from "./place-results";

export const weatherTools = {
  get_weather: tool({
    description: getWeatherTool.description,
    inputSchema: z.object({
      location: z.string().trim().min(1).describe("City or place name, e.g. Berlin."),
    }),
    execute: ({ location }, { abortSignal }) =>
      executeGetWeather(JSON.stringify({ location }), { signal: abortSignal }),
  }),
} as const;

export const createAppTools = (openui: OpenUIClient, save: (id:string,data:unknown)=>void = ()=>{}) => {
  const evidence = new Map<string,string>();
  return {
  present_places: placesTool(openui,evidence,save),
  ...weatherTools,
  get_stock_data: tool({
    description:
      "Fetch REAL stock quotes, market status, currencies, and validated performance stats from Yahoo Finance for one or more company names or ticker symbols (US, Indian NSE/BSE, global). ALWAYS call this before writing any stock summary or rendering StockMarket(symbols, range, asOf).",
    inputSchema: z.object({
      symbols: z
        .array(z.string().trim().min(1))
        .min(1)
        .max(12)
        .describe(
          "Company names or ticker symbols, e.g. ['AAPL', 'NVDA', 'META'] or ['TCS', 'Infosys'] or ['Reliance Industries'].",
        ),
      range: z
        .enum(["1d", "5d", "1mo", "6mo", "1y", "5y"])
        .optional()
        .describe(
          "Time range inferred from the prompt: '1d' (today/default), '5d' (this week), '1mo' (last month), '6mo' (last 6 months), '1y' (last year), '5y' (last 5 years).",
        ),
    }),
    execute: async ({ symbols, range }, { abortSignal, toolCallId }) => {
      const normalizedRange = normalizeStockRange(range);
      const data = await getStocksBatch(symbols, normalizedRange, abortSignal);
      // Omit the full sparkline point array from LLM context to keep token usage lean;
      save(toolCallId,data);
      return {
        range: data.range,
        asOf: data.asOf,
        source: data.source,
        symbols: data.items.map((item) => item.symbol || item.requestedSymbol),
        quotes: data.items.map((item) =>
          item.ok
            ? {
                ok: true,
                symbol: item.symbol,
                companyName: item.companyName,
                exchange: item.exchange,
                currency: item.currency,
                currentPrice: item.currentPrice,
                previousClose: item.previousClose,
                baselinePrice: item.baselinePrice,
                baselineKind: item.baselineKind,
                change: item.change,
                changePercent: item.changePercent,
                marketStatus: item.marketStatus,
                asOf: item.asOf,
                timezone: item.timezone,
                historyPointCount: item.history.length,
              }
            : {
                ok: false,
                symbol: item.symbol,
                requestedSymbol: item.requestedSymbol,
                error: item.error,
              },
        ),
      };
    },
  }),
  universal_lookup: tool({
    description:
      "All-in-one live search, multi-image enrichment (>= 5 distinct images), review/source evidence, and optional local geocoding tool across ALL domains (movie, place, product, trip, general, deep-dive). Always call this first when answering unscoped deep-dive questions ('tell me about X', 'full cast of X') OR scoped comparisons ('top 5 X', 'best Y').",
    inputSchema: z.object({
      domain: z
        .enum(["movie", "place", "product", "trip", "general"])
        .describe("Decision domain to tailor search, images, and optional map coordinates."),
      query: z
        .string()
        .trim()
        .min(2)
        .describe(
          "Comprehensive web search query, e.g. 'Avengers Doomsday plot cast release date Russo Brothers' or 'top Hollywood movies playing in Siliguri INOX ticket prices 2026'",
        ),
      entityQueries: z
        .array(z.string().trim().min(2))
        .min(1)
        .max(16)
        .optional()
        .describe(
          "Specific names/topics to fetch targeted photos for, e.g. ['Avengers Doomsday movie poster', 'Robert Downey Jr Doctor Doom Comic-Con', 'Russo Brothers Avengers Doomsday', 'Fantastic Four First Steps cast', 'X-Men Marvel cast']",
        ),
      city: z
        .string()
        .trim()
        .optional()
        .describe("City/location for spatial domains (movie cinemas, restaurants, public places, trips). Leave omitted for non-spatial topics or products."),
      venueQueries: z
        .array(z.string().trim().min(2))
        .max(16)
        .optional()
        .describe(
          "For movies/places/trips in a city: specific venue/theater names to geocode into real lat/lng coordinates for the map.",
        ),
    }),
    execute: async (
      { domain, query, entityQueries, city, venueQueries },
      { abortSignal },
    ) => {
      const webPromise = openui.search.web(
        { query, numResults: 10 },
        { signal: abortSignal },
      );

      const targets = domain==="place" ? [] :
        entityQueries && entityQueries.length > 0 ? entityQueries : [query];

      // Fetch per-entity images + a broad multi-result image fan-out in parallel so we always return >= 5 distinct images.
      const perEntityImagePromise = Promise.allSettled(
        targets.map(async (rawTarget) => {
          const imgQuery =
            domain === "movie" &&
            !/\b(?:poster|cast|scene|director|logo|still)\b/i.test(rawTarget)
              ? `${rawTarget} movie poster`
              : rawTarget;
          const res = await openui.search.images(
            { query: imgQuery, numResults: 2 },
            { signal: abortSignal },
          );
          return (res.results ?? []).map((item) => ({
            query: rawTarget,
            imageUrl: item.imageUrl ?? item.thumbnailUrl ?? null,
            pageUrl: item.pageUrl ?? null,
          }));
        }),
      );

      const galleryImagePromise = domain==="place" ? Promise.resolve({results:[]}) : openui.search
        .images({ query, numResults: 8 }, { signal: abortSignal })
        .catch(() => ({ results: [] }));

      const isSpatial =
        domain!=="place" && Boolean(city?.trim()) &&
        (domain === "movie" || domain === "trip");
      const geoTargets = isSpatial
        ? (venueQueries && venueQueries.length > 0
            ? venueQueries
            : domain === "trip"
              ? targets
              : [`${city} cinema`])
        : [];

      const geoPromise = isSpatial
        ? Promise.allSettled(
            geoTargets.map(async (v) => {
              const coords = domain==="trip" ? await destination(v,"",city!,abortSignal) : await locate(v, city!, abortSignal);
              return {
                name: v,
                lat: coords?.lat ?? null,
                lng: coords?.lng ?? null,
              };
            }),
          )
        : Promise.resolve([]);

      const [webSettled, perEntityImgSettled, galleryImgRes, geoSettled] =
        await Promise.all([
          webPromise.catch(() => ({ query, results: [] })),
          perEntityImagePromise,
          galleryImagePromise,
          geoPromise,
        ]);

      const rawResults = webSettled.results ?? [];

      // Deduplicate images while guaranteeing at least 5 distinct image URLs when available.
      const seenImageUrls = new Set<string>();
      const collectedImages: {
        query: string;
        imageUrl: string;
        pageUrl: string | null;
      }[] = [];

      const pushImage = (
        label: string,
        url?: string | null,
        pageUrl?: string | null,
      ) => {
        if (!url || typeof url !== "string") return;
        const clean = url.trim();
        if (!/^https?:\/\//i.test(clean) || seenImageUrls.has(clean)) return;
        seenImageUrls.add(clean);
        collectedImages.push({
          query: label,
          imageUrl: clean,
          pageUrl: pageUrl ?? null,
        });
      };

      for (const entry of perEntityImgSettled) {
        if (entry.status === "fulfilled") {
          for (const item of entry.value) {
            pushImage(item.query, item.imageUrl, item.pageUrl);
          }
        }
      }
      for (const item of galleryImgRes.results ?? []) {
        pushImage(query, item.imageUrl ?? item.thumbnailUrl, item.pageUrl);
      }
      for (const webItem of rawResults) {
        pushImage(webItem.title || query, webItem.image, webItem.url);
      }

      const sources = rawResults
        .filter((item) => Boolean(item.url))
        .slice(0, 10)
        .map((item) => {
          let domainName = "Source";
          try {
            domainName = new URL(item.url).hostname.replace(/^www\./, "");
          } catch {
            // Keep default label cleanly.
          }
          return {
            title: item.title || domainName,
            domain: domainName,
            url: item.url,
          };
        });

      for (const row of rawResults) evidence.set(row.url,[row.title,row.text,row.url].join(" "));
      return {
        domain,
        query: webSettled.query ?? query,
        city: city ?? null,
        results: rawResults.map((item) => ({
          title: item.title,
          url: item.url,
          snippet: (item.text ?? "").slice(0, 650),
          image: item.image ?? null,
          publishedDate: item.publishedDate ?? null,
          author: item.author ?? null,
        })),
        images: collectedImages.slice(0, 32),
        sources,
        coordinates: geoSettled
          .map((entry) => (entry.status === "fulfilled" ? entry.value : null))
          .filter(
            (v): v is { name: string; lat: number; lng: number } =>
              Boolean(v && typeof v.lat === "number" && typeof v.lng === "number"),
          ),
      };
    },
  }),
  search_reviews: tool({
    description:
      "Search live web reviews and ratings (out of 5) for places, restaurants, products, books, or animals. Returns snippets, review sources, and exact URLs to populate requested items (default 10) in ReviewRankCard.",
    inputSchema: z.object({
      query: z
        .string()
        .trim()
        .min(2)
        .describe("Search query, e.g. 'top restaurants in Thane reviews ratings' or 'best family dog breeds'"),
      numResults: z
        .number()
        .int()
        .min(4)
        .max(10)
        .optional()
        .describe("Number of web sources to return (default 10)."),
    }),
    execute: async ({ query, numResults }, { abortSignal }) => {
      const limit = numResults ?? 10;
      const webRes = await openui.search.web(
        { query, numResults: limit },
        { signal: abortSignal },
      );

      for (const row of webRes.results) evidence.set(row.url,[row.title,row.text,row.url].join(" "));
      return {
        query: webRes.query,
        results: (webRes.results ?? []).map((item) => ({
          title: item.title,
          url: item.url,
          snippet: item.text ?? "",
          image: item.image ?? null,
          publishedDate: item.publishedDate ?? null,
          author: item.author ?? null,
        })),
      };
    },
  }),
  search_entity_images: tool({
    description:
      "Fetch 1 real photo URL per item (restaurant, place, animal, product, etc.) in parallel from image search. ALWAYS call this once after picking the requested items (default 10) for ReviewRankCard so every item gets its own 1 accurate imageUrl.",
    inputSchema: z.object({
      queries: z
        .array(z.string().trim().min(2))
        .min(1)
        .max(16)
        .describe(
          "One specific search query per item, e.g. ['The Caravan Menu Thane restaurant', 'Barbeque Nation Thane', 'Hotel Satkar Residency Thane']",
        ),
    }),
    execute: async ({ queries }, { abortSignal }) => {
      const settled = await Promise.allSettled(
        queries.map(async (q) => {
          const [first] = await recommendationPhotos(openui.search, q, abortSignal);
          return {
            query: q,
            imageUrl: first?.imageUrl ?? null,
            pageUrl: first?.pageUrl ?? null,
          };
        }),
      );

      return {
        images: settled.map((entry, i) =>
          entry.status === "fulfilled"
            ? entry.value
            : { query: queries[i], imageUrl: null, pageUrl: null },
        ),
      };
    },
  }),
  lookup_booking_options: tool({
    description:
      "Check real local venue/theater/restaurant/appointment availability and booking platform URLs via OpenUI web search. Automatically performs a nearby fallback search in the same city when a specific format or venue (like IMAX) is unavailable.",
    inputSchema: z.object({
      category: z
        .enum(["movie", "restaurant", "event", "appointment", "travel"])
        .describe("Booking category"),
      query: z
        .string()
        .trim()
        .min(1)
        .describe("Movie title, restaurant, clinic, or event name"),
      city: z
        .string()
        .trim()
        .min(1)
        .describe("City or neighborhood, e.g. Siliguri"),
      venueOrFormat: z
        .string()
        .trim()
        .optional()
        .describe("Optional theater, screen format (e.g. IMAX, 4DX), or venue"),
      date: z.string().trim().optional().describe("Requested date, e.g. Dec 17, 2026"),
      time: z.string().trim().optional().describe("Requested time, e.g. 7:30 PM"),
    }),
    execute: async (
      { category, query, city, venueOrFormat, date, time },
      { abortSignal },
    ) => {
      const citySlug = city
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");

      const platformHint =
        category === "movie" || category === "event"
          ? "BookMyShow District showtimes tickets"
          : category === "restaurant"
            ? "Zomato EazyDiner table reservation"
            : category === "appointment"
              ? "Practo appointment booking"
              : "booking availability";

      const primarySearchQuery = [query, venueOrFormat, city, date, platformHint]
        .filter(Boolean)
        .join(" ");

      const primaryRes = await openui.search.web(
        { query: primarySearchQuery, numResults: 6 },
        { signal: abortSignal },
      );

      const primaryResults = (primaryRes.results ?? []).map((item) => ({
        title: item.title,
        url: item.url,
        snippet: (item.text ?? "").slice(0, 320),
      }));

      const formatTokens = (venueOrFormat ?? "")
        .toLowerCase()
        .split(/\s+/)
        .filter((t) => t.length >= 3);
      const cityLower = city.toLowerCase();
      const requestedFormatMatched =
        formatTokens.length === 0 ||
        primaryResults.some((r) => {
          const blob = `${r.title} ${r.snippet}`.toLowerCase();
          return (
            blob.includes(cityLower) &&
            formatTokens.some((tok) => blob.includes(tok))
          );
        });

      let nearbyFallbackResults: { title: string; url: string; snippet: string }[] = [];
      if (venueOrFormat || primaryResults.length === 0) {
        const fallbackQuery =
          category === "movie"
            ? `best movie theaters cinemas in ${city} ${query} BookMyShow District`
            : `${category} options in ${city} ${query} ${platformHint}`;
        try {
          const fallbackRes = await openui.search.web(
            { query: fallbackQuery, numResults: 5 },
            { signal: abortSignal },
          );
          nearbyFallbackResults = (fallbackRes.results ?? []).map((item) => ({
            title: item.title,
            url: item.url,
            snippet: (item.text ?? "").slice(0, 300),
          }));
        } catch {
          nearbyFallbackResults = [];
        }
      }

      const defaultPlatforms: { label: string; url: string }[] =
        category === "movie" || category === "event"
          ? [
              {
                label: "Book on BookMyShow",
                url: citySlug
                  ? `https://in.bookmyshow.com/explore/movies-${citySlug}`
                  : "https://in.bookmyshow.com/",
              },
              {
                label: "Book on District",
                url: citySlug
                  ? `https://www.district.in/movies/${citySlug}-movie-tickets`
                  : "https://www.district.in/",
              },
            ]
          : category === "restaurant"
            ? [
                {
                  label: "Book on Zomato",
                  url: citySlug
                    ? `https://www.zomato.com/${citySlug}/restaurants`
                    : "https://www.zomato.com/",
                },
                {
                  label: "Open in Google Maps",
                  url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${query} ${city}`)}`,
                },
              ]
            : [
                {
                  label: "Open in Google Maps",
                  url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${query} ${venueOrFormat ?? ""} ${city}`)}`,
                },
              ];

      const typicalTicketPriceRange =
        category === "movie"
          ? "₹180 – ₹420"
          : category === "event"
            ? "₹499 – ₹1,999"
            : category === "restaurant"
              ? "₹600 – ₹1,500 for two"
              : null;

      return {
        category,
        query,
        city,
        venueOrFormat: venueOrFormat ?? null,
        date: date ?? null,
        time: time ?? null,
        liveBookingSupported: false,
        requestedFormatMatched,
        typicalTicketPriceRange,
        primaryResults,
        nearbyFallbackResults,
        bookingLinks: defaultPlatforms,
        note: "Live seat inventory and checkout cannot be verified or reserved directly here; include ticketPriceRange and direct bookingLinks in ReviewRankCard or @OpenUrl actions so the user can book in one click.",
      };
    },
  }),
  ...openui.search.tools({ numResults: 8 }),
} as const;
};

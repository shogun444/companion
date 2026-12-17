import { NextRequest, NextResponse } from "next/server";
import { localDemoOnly } from "@/lib/local-demo";

interface GeocodePlaceInput {
  name: string;
  address?: string;
}

interface NominatimHit {
  lat: string;
  lon: string;
}

async function queryNominatim(
  query: string,
  signal: AbortSignal,
): Promise<{ lat: number; lng: number } | null> {
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`;
    const res = await fetch(url, {
      signal,
      headers: {
        "User-Agent": "smart-inbox-openui/1.0 (https://openui.com)",
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as NominatimHit[];
    const hit = data?.[0];
    if (!hit) return null;
    const lat = Number(hit.lat);
    const lng = Number(hit.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return { lat, lng };
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  const denied = localDemoOnly(req);
  if (denied) return denied;
  let body: { location?: string; places?: GeocodePlaceInput[] } = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const location = (body.location ?? "").trim();
  const places = Array.isArray(body.places) ? body.places.slice(0, 8) : [];

  const cityCenter = location
    ? await queryNominatim(location, req.signal)
    : null;
  const fallbackCenter = cityCenter ?? { lat: 26.7271, lng: 88.3953 };

  const settled = await Promise.allSettled(
    places.map(async (p, idx) => {
      const queries = [
        `${p.name}, ${location}`,
        p.address ? `${p.address}, ${location}` : "",
      ].filter(Boolean);

      for (const q of queries) {
        const hit = await queryNominatim(q, req.signal);
        if (hit) {
          return { name: p.name, lat: hit.lat, lng: hit.lng, exact: true };
        }
      }

      // Deterministic clean spiral offset near the city center so unindexed venues still plot cleanly.
      const angle = idx * 1.45;
      const radius = 0.008 + idx * 0.004;
      return {
        name: p.name,
        lat: Number((fallbackCenter.lat + Math.sin(angle) * radius).toFixed(5)),
        lng: Number((fallbackCenter.lng + Math.cos(angle) * radius).toFixed(5)),
        exact: false,
      };
    }),
  );

  const markers = settled.map((item, idx) =>
    item.status === "fulfilled"
      ? item.value
      : {
          name: places[idx]?.name ?? `Place ${idx + 1}`,
          lat: fallbackCenter.lat,
          lng: fallbackCenter.lng,
          exact: false,
        },
  );

  return NextResponse.json(
    {
      center: fallbackCenter,
      markers,
    },
    {
      headers: { "Cache-Control": "no-store" },
    },
  );
}

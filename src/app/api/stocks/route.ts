import { NextRequest, NextResponse } from "next/server";
import { normalizeStockRange } from "@/lib/stocks/types";
import { getStocksBatch } from "@/lib/stocks/yahoo";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const rawSymbols = req.nextUrl.searchParams.get("symbols") ?? "";
  const symbols = rawSymbols
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 12);

  if (symbols.length === 0) {
    return NextResponse.json(
      { error: "Provide at least one ticker or company name in ?symbols=" },
      { status: 400 },
    );
  }

  const range = normalizeStockRange(req.nextUrl.searchParams.get("range"));

  try {
    const data = await getStocksBatch(symbols, range, req.signal);
    const cacheHeader =
      range === "1d"
        ? "public, s-maxage=60, stale-while-revalidate=120"
        : "public, s-maxage=300, stale-while-revalidate=600";

    return NextResponse.json(data, {
      headers: { "Cache-Control": cacheHeader },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to load market data.",
      },
      { status: 502 },
    );
  }
}

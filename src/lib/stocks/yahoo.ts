import {
  normalizeStockRange,
  type StockBatchResponse,
  type StockHistoryPoint,
  type StockLookupItem,
  type StockMarketStatus,
  type StockQuoteData,
  type StockRange,
} from "./types";

const YAHOO_HOSTS = [
  "https://query1.finance.yahoo.com",
  "https://query2.finance.yahoo.com",
] as const;

const REQUEST_HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; smart-inbox-openui/1.0)",
  Accept: "application/json",
};

const RANGE_TO_INTERVAL: Record<StockRange, string> = {
  "1d": "5m",
  "5d": "15m",
  "1mo": "1d",
  "6mo": "1d",
  "1y": "1wk",
  "5y": "1mo",
};

const MAX_CACHE_ENTRIES = 200;
const MAX_SPARKLINE_POINTS = 140;

interface CacheEntry {
  value: StockLookupItem;
  expiresAt: number;
}

const quoteCache = new Map<string, CacheEntry>();
const inflightQuotes = new Map<string, Promise<StockLookupItem>>();

const INDIAN_NAME_HINTS: Record<string, string> = {
  "reliance": "RELIANCE.NS",
  "reliance industries": "RELIANCE.NS",
  "tcs": "TCS.NS",
  "tata consultancy": "TCS.NS",
  "tata consultancy services": "TCS.NS",
  "infosys": "INFY.NS",
  "hdfc bank": "HDFCBANK.NS",
  "icici bank": "ICICIBANK.NS",
  "sbi": "SBIN.NS",
  "state bank of india": "SBIN.NS",
  "wipro": "WIPRO.NS",
  "bharti airtel": "BHARTIARTL.NS",
  "airtel": "BHARTIARTL.NS",
  "itc": "ITC.NS",
  "tata motors": "TATAMOTORS.NS",
  "hcl tech": "HCLTECH.NS",
  "hcl technologies": "HCLTECH.NS",
  "mahindra": "M&M.NS",
  "adani enterprises": "ADANIENT.NS",
  "zomato": "ETERNAL.NS",
  "eternal": "ETERNAL.NS",
};

function cacheGet(key: string): StockLookupItem | null {
  const entry = quoteCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    quoteCache.delete(key);
    return null;
  }
  return entry.value;
}

function cacheSet(key: string, value: StockLookupItem, ttlMs: number) {
  if (quoteCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = quoteCache.keys().next().value;
    if (oldestKey) quoteCache.delete(oldestKey);
  }
  quoteCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

function ttlFor(item: StockLookupItem, range: StockRange): number {
  if (!item.ok) return 30_000;
  if (range === "1d") {
    return item.marketStatus === "live" ? 60_000 : 5 * 60_000;
  }
  if (range === "5d") return 5 * 60_000;
  return 15 * 60_000;
}

function buildSignal(callerSignal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(8_000);
  if (!callerSignal) return timeout;
  return typeof AbortSignal.any === "function"
    ? AbortSignal.any([callerSignal, timeout])
    : callerSignal;
}

async function fetchYahooJson<T>(path: string, signal?: AbortSignal): Promise<T | null> {
  for (const host of YAHOO_HOSTS) {
    try {
      const res = await fetch(`${host}${path}`, {
        headers: REQUEST_HEADERS,
        signal: buildSignal(signal),
        cache: "no-store",
      });
      if (res.status === 404) return null;
      if (res.status === 429 || res.status >= 500) continue;
      if (!res.ok) return null;
      return (await res.json()) as T;
    } catch {
      if (signal?.aborted) return null;
    }
  }
  return null;
}

interface YahooSearchResponse {
  quotes?: {
    symbol?: string;
    shortname?: string;
    longname?: string;
    quoteType?: string;
    exchange?: string;
    score?: number;
  }[];
}

async function searchYahooSymbol(query: string, signal?: AbortSignal): Promise<string | null> {
  const hint = INDIAN_NAME_HINTS[query.trim().toLowerCase()];
  if (hint) return hint;

  const data = await fetchYahooJson<YahooSearchResponse>(
    `/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=6&newsCount=0`,
    signal,
  );
  const quotes = data?.quotes ?? [];
  if (quotes.length === 0) return null;

  const preferred =
    quotes.find((q) => q.symbol && (q.quoteType === "EQUITY" || q.quoteType === "ETF")) ??
    quotes.find((q) => Boolean(q.symbol));
  return preferred?.symbol ?? null;
}

function looksLikeTicker(raw: string): boolean {
  return /^[A-Za-z0-9^][A-Za-z0-9.=\-]{0,14}$/.test(raw.trim()) && !/\s/.test(raw.trim());
}

function mapMarketStatus(rawState?: string | null): StockMarketStatus {
  const state = (rawState ?? "").toUpperCase();
  if (state === "REGULAR") return "live";
  if (state === "PRE") return "pre";
  if (state === "POST") return "after_hours";
  if (state === "CLOSED" || state === "POSTPOST" || state === "PREPRE") return "closed";
  return "unknown";
}

function downsamplePoints(points: StockHistoryPoint[], maxCount: number): StockHistoryPoint[] {
  if (points.length <= maxCount) return points;
  const result: StockHistoryPoint[] = [];
  const step = (points.length - 1) / (maxCount - 1);
  for (let i = 0; i < maxCount; i++) {
    const idx = Math.round(i * step);
    const point = points[Math.min(idx, points.length - 1)];
    if (point) result.push(point);
  }
  return result;
}

interface YahooChartResponse {
  chart?: {
    result?: {
      meta?: {
        symbol?: string;
        shortName?: string;
        longName?: string;
        exchangeName?: string;
        fullExchangeName?: string;
        currency?: string;
        regularMarketPrice?: number;
        regularMarketTime?: number;
        chartPreviousClose?: number;
        previousClose?: number;
        exchangeTimezoneName?: string;
        marketState?: string;
      };
      timestamp?: number[];
      indicators?: {
        quote?: { close?: (number | null)[] }[];
        adjclose?: { adjclose?: (number | null)[] }[];
      };
    }[];
    error?: { code?: string; description?: string } | null;
  };
}

function parseChartPayload(
  payload: YahooChartResponse | null,
  requestedSymbol: string,
  range: StockRange,
  interval: string,
): StockQuoteData | null {
  const result = payload?.chart?.result?.[0];
  const meta = result?.meta;
  if (!result || !meta || !meta.symbol) return null;

  const timestamps = result.timestamp ?? [];
  const useAdjusted = range === "1mo" || range === "6mo" || range === "1y" || range === "5y";
  const adjCloses = result.indicators?.adjclose?.[0]?.adjclose;
  const rawCloses = result.indicators?.quote?.[0]?.close ?? [];
  const series = useAdjusted && adjCloses && adjCloses.length > 0 ? adjCloses : rawCloses;

  const historyRaw: StockHistoryPoint[] = [];
  const count = Math.min(timestamps.length, series.length);
  for (let i = 0; i < count; i++) {
    const ts = timestamps[i];
    const px = series[i];
    if (typeof ts !== "number" || !Number.isFinite(ts)) continue;
    if (typeof px !== "number" || !Number.isFinite(px) || px <= 0) continue;
    historyRaw.push({ timestamp: ts * 1000, price: Number(px.toFixed(px < 1 ? 4 : 2)) });
  }

  const history = downsamplePoints(historyRaw, MAX_SPARKLINE_POINTS);
  const lastHistoryPrice = history[history.length - 1]?.price ?? null;
  const currentPriceRaw =
    typeof meta.regularMarketPrice === "number" && Number.isFinite(meta.regularMarketPrice)
      ? meta.regularMarketPrice
      : lastHistoryPrice;

  if (currentPriceRaw === null || currentPriceRaw <= 0) return null;

  const currentPrice = Number(currentPriceRaw.toFixed(currentPriceRaw < 1 ? 4 : 2));
  const previousCloseRaw =
    range === "1d"
      ? typeof meta.chartPreviousClose === "number" && Number.isFinite(meta.chartPreviousClose)
        ? meta.chartPreviousClose
        : typeof meta.previousClose === "number" && Number.isFinite(meta.previousClose)
          ? meta.previousClose
          : null
      : typeof meta.previousClose === "number" && Number.isFinite(meta.previousClose)
        ? meta.previousClose
        : typeof meta.chartPreviousClose === "number" && Number.isFinite(meta.chartPreviousClose)
          ? meta.chartPreviousClose
          : null;

  const previousClose =
    previousCloseRaw !== null && previousCloseRaw > 0
      ? Number(previousCloseRaw.toFixed(previousCloseRaw < 1 ? 4 : 2))
      : null;

  const isIntraday = range === "1d";
  const baselineKind: StockQuoteData["baselineKind"] = isIntraday
    ? "previous_close"
    : "range_start";

  const baselineCandidate = isIntraday
    ? previousClose ?? history[0]?.price ?? currentPrice
    : (typeof meta.chartPreviousClose === "number" &&
      Number.isFinite(meta.chartPreviousClose) &&
      meta.chartPreviousClose > 0
        ? meta.chartPreviousClose
        : history[0]?.price ?? previousClose ?? currentPrice);

  const baselinePrice = Number(
    baselineCandidate.toFixed(baselineCandidate < 1 ? 4 : 2),
  );
  const change = Number((currentPrice - baselinePrice).toFixed(currentPrice < 1 ? 4 : 2));
  const changePercent =
    baselinePrice > 0 ? Number(((change / baselinePrice) * 100).toFixed(2)) : 0;

  const marketTimeMs =
    typeof meta.regularMarketTime === "number" && Number.isFinite(meta.regularMarketTime)
      ? meta.regularMarketTime * 1000
      : history[history.length - 1]?.timestamp ?? Date.now();

  const symbol = meta.symbol.toUpperCase();
  const companyName = ({GLD:"SPDR Gold Shares (ETF)", "GC=F":"Gold futures", "SI=F":"Silver futures",SLV:"iShares Silver Trust (ETF)"} as Record<string,string>)[symbol] ?? (meta.shortName || meta.longName || symbol).trim();

  return {
    symbol,
    requestedSymbol,
    companyName,
    exchange: (meta.fullExchangeName || meta.exchangeName || "").trim(),
    currency: (meta.currency || "USD").toUpperCase(),
    logoUrl: null,
    currentPrice,
    previousClose,
    baselinePrice,
    baselineKind,
    change,
    changePercent,
    marketStatus: mapMarketStatus(meta.marketState),
    asOf: new Date(marketTimeMs).toISOString(),
    timezone: meta.exchangeTimezoneName || "America/New_York",
    range,
    interval,
    history,
    source: "Yahoo Finance",
    sourceUrl: `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}`,
  };
}

async function fetchSingleStock(
  rawInput: string,
  range: StockRange,
  signal?: AbortSignal,
): Promise<StockLookupItem> {
  const requestedSymbol = rawInput.trim();
  if (!requestedSymbol) {
    return {
      ok: false,
      symbol: "",
      requestedSymbol,
      error: "Empty ticker symbol.",
    };
  }

  const lower = requestedSymbol.toLowerCase();
  const directHint = ({ gold:"GC=F", silver:"SI=F", apple:"AAPL", google:"GOOGL", alphabet:"GOOGL", nvidia:"NVDA", tesla:"TSLA", microsoft:"MSFT" } as Record<string,string>)[lower] ?? INDIAN_NAME_HINTS[lower];
  const initialSymbol = directHint
    ? directHint
    : looksLikeTicker(requestedSymbol)
      ? requestedSymbol.toUpperCase()
      : await searchYahooSymbol(requestedSymbol, signal);

  if (!initialSymbol) {
    return {
      ok: false,
      symbol: requestedSymbol.toUpperCase(),
      requestedSymbol,
      error: `No matching stock symbol found for "${requestedSymbol}".`,
    };
  }

  const interval = RANGE_TO_INTERVAL[range];
  const chartPath = (sym: string) =>
    `/v8/finance/chart/${encodeURIComponent(sym)}?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}&includePrePost=false`;

  let payload = await fetchYahooJson<YahooChartResponse>(chartPath(initialSymbol), signal);
  let parsed = parseChartPayload(payload, requestedSymbol, range, interval);

  // If a bare ticker wasn't recognized (e.g. "NVIDIA" or "TCS"), resolve via search once.
  if (!parsed && !directHint && looksLikeTicker(requestedSymbol)) {
    const resolved = await searchYahooSymbol(requestedSymbol, signal);
    if (resolved && resolved.toUpperCase() !== initialSymbol.toUpperCase()) {
      payload = await fetchYahooJson<YahooChartResponse>(chartPath(resolved), signal);
      parsed = parseChartPayload(payload, requestedSymbol, range, interval);
    }
  }

  if (!parsed) {
    return {
      ok: false,
      symbol: initialSymbol.toUpperCase(),
      requestedSymbol,
      error: `Market data unavailable for "${requestedSymbol}".`,
    };
  }

  return { ok: true, ...parsed };
}

export async function getStockQuote(
  rawSymbol: string,
  rangeInput?: string | null,
  signal?: AbortSignal,
): Promise<StockLookupItem> {
  const range = normalizeStockRange(rangeInput);
  const key = `${rawSymbol.trim().toUpperCase()}|${range}`;

  const cached = cacheGet(key);
  if (cached) return cached;

  const inflight = inflightQuotes.get(key);
  if (inflight) return inflight;

  const promise = fetchSingleStock(rawSymbol, range, signal)
    .then((item) => {
      cacheSet(key, item, ttlFor(item, range));
      // Also cache under the canonical ticker returned by Yahoo so follow-ups hit cache immediately.
      if (item.ok) {
        const canonicalKey = `${item.symbol.toUpperCase()}|${range}`;
        if (canonicalKey !== key) {
          cacheSet(canonicalKey, item, ttlFor(item, range));
        }
      }
      return item;
    })
    .finally(() => {
      inflightQuotes.delete(key);
    });

  inflightQuotes.set(key, promise);
  return promise;
}

export async function getStocksBatch(
  rawSymbols: string[],
  rangeInput?: string | null,
  signal?: AbortSignal,
): Promise<StockBatchResponse> {
  const range = normalizeStockRange(rangeInput);
  const seen = new Set<string>();
  const cleaned: string[] = [];

  for (const raw of rawSymbols) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const dedupeKey = trimmed.toUpperCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    cleaned.push(trimmed);
    if (cleaned.length >= 12) break;
  }

  const settled = await Promise.all(
    cleaned.map((symbol) => getStockQuote(symbol, range, signal)),
  );

  const latestAsOf =
    settled
      .filter((item): item is Extract<StockLookupItem, { ok: true }> => item.ok)
      .map((item) => item.asOf)
      .sort()
      .at(-1) ?? new Date().toISOString();

  return {
    range,
    asOf: latestAsOf,
    source: "Yahoo Finance",
    items: settled,
  };
}

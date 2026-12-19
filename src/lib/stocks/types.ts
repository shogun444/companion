export type StockRange = "1d" | "5d" | "1mo" | "6mo" | "1y" | "5y";

export type StockMarketStatus = "live" | "pre" | "after_hours" | "closed" | "delayed" | "unknown";

export interface StockHistoryPoint {
  /** Unix epoch milliseconds */
  timestamp: number;
  /** Split/adjusted close (or regular intraday close for 1d/5d) */
  price: number;
}

export interface StockQuoteData {
  symbol: string;
  requestedSymbol: string;
  companyName: string;
  exchange: string;
  currency: string;
  logoUrl: string | null;
  currentPrice: number;
  previousClose: number | null;
  /** Baseline used for change/changePercent calculation (previousClose for 1d, range start for multi-day) */
  baselinePrice: number;
  baselineKind: "previous_close" | "range_start";
  change: number;
  changePercent: number;
  marketStatus: StockMarketStatus;
  /** ISO timestamp of the latest trade/quote reported by the provider */
  asOf: string;
  timezone: string;
  range: StockRange;
  interval: string;
  history: StockHistoryPoint[];
  source: string;
  sourceUrl: string;
}

export interface StockQuoteError {
  symbol: string;
  requestedSymbol: string;
  error: string;
}

export type StockLookupItem =
  | ({ ok: true } & StockQuoteData)
  | ({ ok: false } & StockQuoteError);

export interface StockBatchResponse {
  range: StockRange;
  asOf: string;
  source: string;
  items: StockLookupItem[];
}

export function normalizeStockRange(input?: string | null): StockRange {
  const raw = (input ?? "").trim().toLowerCase();
  if (raw === "1d" || raw === "today" || raw === "day" || raw === "intraday") return "1d";
  if (raw === "5d" || raw === "1w" || raw === "week" || raw === "this week") return "5d";
  if (raw === "1mo" || raw === "1m" || raw === "month" || raw === "last month") return "1mo";
  if (raw === "6mo" || raw === "6m" || raw === "6 months" || raw === "last 6 months") return "6mo";
  if (raw === "1y" || raw === "1yr" || raw === "year" || raw === "last year") return "1y";
  if (raw === "5y" || raw === "5yr" || raw === "5 years" || raw === "last 5 years") return "5y";
  return "1d";
}

export function stockRangeLabel(range: StockRange): string {
  switch (range) {
    case "1d":
      return "Today";
    case "5d":
      return "5D";
    case "1mo":
      return "1M";
    case "6mo":
      return "6M";
    case "1y":
      return "1Y";
    case "5y":
      return "5Y";
  }
}

export function formatStockPrice(price: number, currency: string): string {
  const code = (currency || "USD").toUpperCase();
  const locale = code === "INR" ? "en-IN" : "en-US";
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
      minimumFractionDigits: price >= 1000 ? 2 : 2,
      maximumFractionDigits: price < 1 ? 4 : 2,
    }).format(price);
  } catch {
    return `${code} ${price.toFixed(2)}`;
  }
}

export function formatHistoryLabel(
  timestampMs: number,
  range: StockRange,
  timezone: string,
): string {
  const date = new Date(timestampMs);
  const safeTz = timezone || "UTC";
  try {
    if (range === "1d") {
      return new Intl.DateTimeFormat("en-US", {
        timeZone: safeTz,
        hour: "numeric",
        minute: "2-digit",
      }).format(date);
    }
    if (range === "5d") {
      return new Intl.DateTimeFormat("en-US", {
        timeZone: safeTz,
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).format(date);
    }
    if (range === "1mo" || range === "6mo") {
      return new Intl.DateTimeFormat("en-US", {
        timeZone: safeTz,
        month: "short",
        day: "numeric",
      }).format(date);
    }
    if (range === "5y") {
      return new Intl.DateTimeFormat("en-US", {
        timeZone: safeTz,
        month: "short",
        year: "numeric",
      }).format(date);
    }
    return new Intl.DateTimeFormat("en-US", {
      timeZone: safeTz,
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

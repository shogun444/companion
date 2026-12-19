"use client";

import React, {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  formatHistoryLabel,
  formatStockPrice,
  normalizeStockRange,
  stockRangeLabel,
  type StockBatchResponse,
  type StockHistoryPoint,
  type StockLookupItem,
  type StockMarketStatus,
  type StockQuoteData,
  type StockRange,
} from "@/lib/stocks/types";

const POSITIVE_COLOR = "#16B866";
const NEGATIVE_COLOR = "#F04444";
const FLAT_COLOR = "#8E8E93";

const SNAPSHOT_PREFIX = "openui-stocks:v1:";
const SNAPSHOT_INDEX_KEY = "openui-stocks:v1:index";
const MAX_STORED_SNAPSHOTS = 25;

const STOCK_SCOPED_CSS = `
.oui-stock-wrap {
  width: 100%;
  max-width: 780px;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif;
}

.oui-stock-grid {
  display: grid;
  gap: 14px;
  width: 100%;
}

.oui-stock-grid[data-count="1"] {
  grid-template-columns: minmax(0, 440px);
}

.oui-stock-grid[data-count="2"] {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.oui-stock-grid[data-count="3"] {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.oui-stock-grid[data-count="many"] {
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
}

.oui-stock-card {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-width: 0;
  min-height: 222px;
  background: #ffffff;
  border: 1px solid rgba(0, 0, 0, 0.045);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.025);
  border-radius: 20px;
  overflow: hidden;
  user-select: none;
  -webkit-user-select: none;
}

.oui-stock-card[data-single="true"] {
  min-height: 266px;
}

.oui-stock-card-body {
  padding: 16px 18px 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.oui-stock-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.oui-stock-identity {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.oui-stock-logo {
  width: 20px;
  height: 20px;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #5076ad;
}

.oui-stock-logo svg,
.oui-stock-logo img {
  width: 20px;
  height: 20px;
  display: block;
  object-fit: contain;
  filter: none;
}

.oui-stock-logo-initials {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: #5076ad;
}

.oui-stock-ticker {
  font-size: 15px;
  font-weight: 560;
  letter-spacing: -0.018em;
  color: #18181b;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.oui-stock-change {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  font-size: 14px;
  font-weight: 520;
  letter-spacing: -0.01em;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.oui-stock-subtitle {
  margin-top: 2px;
  font-size: 14px;
  font-weight: 420;
  line-height: 1.35;
  color: #8e8e93;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-height: 19px;
}

.oui-stock-price {
  margin-top: 10px;
  font-size: 26px;
  font-weight: 580;
  line-height: 1.15;
  letter-spacing: -0.028em;
  color: #111111;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  min-height: 30px;
}

.oui-stock-card[data-single="true"] .oui-stock-price {
  font-size: 32px;
  min-height: 37px;
}

.oui-stock-val {
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  vertical-align: bottom;
}

@keyframes oui-stock-focus-in {
  from {
    opacity: 0.4;
    filter: blur(2px);
    transform: translateY(2px);
  }
  to {
    opacity: 1;
    filter: blur(0px);
    transform: translateY(0);
  }
}

.oui-stock-val[data-animating="true"] {
  animation: oui-stock-focus-in 145ms cubic-bezier(0.22, 1, 0.36, 1) backwards;
}

.oui-stock-sparkline {
  position: relative;
  width: 100%;
  margin-top: auto;
  cursor: crosshair;
  touch-action: pan-y;
  outline: none;
  display: block;
}

.oui-stock-sparkline:focus-visible {
  box-shadow: inset 0 0 0 2px rgba(17, 17, 17, 0.16);
}

.oui-stock-sparkline svg {
  display: block;
  width: 100%;
  height: 100%;
}

.oui-stock-empty-chart {
  display: flex;
  align-items: flex-end;
  justify-content: flex-start;
  padding: 0 18px 16px;
  font-size: 12px;
  color: #8e8e93;
  height: 88px;
}

.oui-stock-footer {
  margin-top: 9px;
  padding: 0 2px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  font-weight: 450;
  color: #8e8e93;
  font-variant-numeric: tabular-nums;
}

.oui-stock-footer a {
  color: inherit;
  text-decoration: none;
}

.oui-stock-footer a:hover {
  text-decoration: underline;
  text-underline-offset: 2px;
}

.oui-stock-skeleton-line {
  border-radius: 6px;
  background: #f0f0f2;
  animation: oui-stock-pulse 1.5s ease-in-out infinite;
}

@keyframes oui-stock-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.52; }
}

.oui-stock-error-body {
  padding: 18px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 10px;
  flex: 1;
}

@media (max-width: 640px) {
  .oui-stock-grid[data-count="2"],
  .oui-stock-grid[data-count="3"],
  .oui-stock-grid[data-count="many"] {
    display: flex;
    overflow-x: auto;
    scroll-snap-type: x proximity;
    padding-bottom: 4px;
    -webkit-overflow-scrolling: touch;
  }

  .oui-stock-grid[data-count="2"] .oui-stock-card,
  .oui-stock-grid[data-count="3"] .oui-stock-card,
  .oui-stock-grid[data-count="many"] .oui-stock-card {
    flex: 0 0 min(232px, 78vw);
    scroll-snap-align: start;
  }
}

@media (prefers-reduced-motion: reduce) {
  .oui-stock-val[data-animating="true"],
  .oui-stock-skeleton-line {
    animation: none !important;
  }
}
`;

function snapshotStorageKey(symbols: string[], range: StockRange, asOf?: string): string {
  const symKey = symbols
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean)
    .join(",");
  return `${SNAPSHOT_PREFIX}${symKey}|${range}|${asOf?.trim() || "latest"}`;
}

function readSnapshot(key: string): StockBatchResponse | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StockBatchResponse;
    if (!parsed || !Array.isArray(parsed.items)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeSnapshot(key: string, data: StockBatchResponse) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(data));
    const idxRaw = window.localStorage.getItem(SNAPSHOT_INDEX_KEY);
    const prev = idxRaw ? (JSON.parse(idxRaw) as string[]) : [];
    const next = [...prev.filter((k) => k !== key), key];
    while (next.length > MAX_STORED_SNAPSHOTS) {
      const oldest = next.shift();
      if (oldest) window.localStorage.removeItem(oldest);
    }
    window.localStorage.setItem(SNAPSHOT_INDEX_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota/private mode errors.
  }
}

function formatAsOfCaption(iso: string, timezone: string): string {
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return new Intl.DateTimeFormat("en-US", {
      timeZone: timezone || "UTC",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(date);
  } catch {
    return iso;
  }
}

function statusLabel(status: StockMarketStatus): string {
  switch (status) {
    case "live":
      return "Live";
    case "pre":
      return "Pre-market";
    case "after_hours":
      return "After hours";
    case "delayed":
      return "Delayed";
    case "closed":
      return "Market closed";
    default:
      return "Latest close";
  }
}

function cleanCompanyLabel(name: string, symbol: string): string {
  const trimmed = name.trim();
  if (!trimmed) return symbol;
  if (symbol === "NVDA" && /nvidia/i.test(trimmed)) return "Nvidia";
  if (symbol === "META" && /meta platforms/i.test(trimmed)) return "Meta";
  if (symbol === "GOOGL" || symbol === "GOOG") {
    if (/alphabet/i.test(trimmed)) return "Alphabet";
  }
  return trimmed
    .replace(/\s*,\s*Inc\.?$/i, " Inc.")
    .replace(/\s+Corporation$/i, " Corp.")
    .replace(/\s+Limited$/i, " Ltd.")
    .trim();
}

function DirectionTriangle({ direction, color }: { direction: "up" | "down" | "flat"; color: string }) {
  if (direction === "flat") {
    return (
      <svg width="8" height="2" viewBox="0 0 8 2" aria-hidden="true">
        <rect width="8" height="2" rx="1" fill={color} />
      </svg>
    );
  }
  return (
    <svg width="9" height="8" viewBox="0 0 10 8" aria-hidden="true">
      {direction === "up" ? (
        <path d="M5 0.5 9.5 7.5H0.5Z" fill={color} />
      ) : (
        <path d="M5 7.5 0.5 0.5H9.5Z" fill={color} />
      )}
    </svg>
  );
}

function BrandFallback({ symbol }: { symbol: string }) {
  const base = symbol.toUpperCase().replace(/\.(NS|BO)$/i, "");
  switch (base) {
    case "AAPL":
      return (
        <svg viewBox="0 0 24 24" fill="#747981" aria-hidden="true">
          <path d="M16.36 12.66c-.02-2.08 1.7-3.08 1.78-3.13-.97-1.42-2.48-1.61-3.01-1.63-1.28-.13-2.5.75-3.15.75-.65 0-1.65-.73-2.72-.71-1.4.02-2.69.81-3.41 2.06-1.45 2.52-.37 6.26 1.04 8.31.69 1 1.52 2.13 2.61 2.09 1.05-.04 1.44-.68 2.71-.68 1.26 0 1.62.68 2.73.66 1.13-.02 1.84-1.02 2.53-2.03.8-1.16 1.13-2.29 1.15-2.35-.03-.01-2.22-.85-2.25-3.34ZM14.3 6.53c.57-.7.96-1.66.85-2.63-.83.03-1.83.55-2.42 1.25-.53.61-.99 1.59-.87 2.54.92.07 1.87-.47 2.44-1.16Z" />
        </svg>
      );
    case "NVDA":
      return <svg viewBox="0 0 24 18" fill="#76b900" aria-hidden="true">
        <path d="M9 0h15v18H9v-2c4 .4 8-1 12.6-5l-2.2-1.4c-3.7 3.7-7.1 4.8-10.4 4.3V12c3.4.6 6.8-1.1 9.1-4C15 5 12.3 4.4 9 4.6V3c4-.2 7.6.8 11.8 4.1l1.2-.9C18.4 3 14.2 1.3 9 1.5zM9 1.5V3C5.3 3.5 2.2 7 2.2 7s2.1 5.3 6.8 6.9V16C2.5 14.8 0 7 0 7s3.7-4.9 9-5.5M9 4.6v1.7C7.5 6.6 6.2 8 6.2 8S7.1 9.8 9 10.2V12C5.8 11.4 4 7.8 4 7.8s2-2.7 5-3.2M9 6.3c2-.3 3.6 1 4.6 3.2L16 8c-1.9 1.9-4.1 2.8-7 2.2z"/>
      </svg>;
    case "META":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="#0866ff" strokeWidth="2.05" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4.2 15.2c0-3.2 2-6.7 4-6.7 1.6 0 2.8 1.5 3.8 3.4 1-1.9 2.2-3.4 3.8-3.4 2 0 4 3.5 4 6.7 0 1.8-.9 2.9-2.2 2.9-1.5 0-2.6-1.6-4.2-4.6l-1.4-2.6-1.4 2.6c-1.6 3-2.7 4.6-4.2 4.6-1.3 0-2.2-1.1-2.2-2.9Z" />
        </svg>
      );
    case "MSFT":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <rect fill="#f25022" x="3" y="3" width="8.3" height="8.3" rx="0.8" />
          <rect fill="#7fba00" x="12.7" y="3" width="8.3" height="8.3" rx="0.8" />
          <rect fill="#00a4ef" x="3" y="12.7" width="8.3" height="8.3" rx="0.8" />
          <rect fill="#ffb900" x="12.7" y="12.7" width="8.3" height="8.3" rx="0.8" />
        </svg>
      );
    case "GOOGL":
    case "GOOG":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path fill="#4285f4" d="M21.35 12.23c0-.68-.06-1.36-.18-2.02H12v3.82h5.25a4.48 4.48 0 0 1-1.95 2.94v2.45h3.15c1.85-1.7 2.9-4.21 2.9-7.19Z" />
          <path fill="#34a853" d="M12 21.75c2.63 0 4.83-.87 6.45-2.36l-3.15-2.45c-.87.58-1.99.93-3.3.93-2.53 0-4.68-1.71-5.44-4.01H3.3v2.52A9.75 9.75 0 0 0 12 21.75Z" />
          <path fill="#fbbc05" d="M6.56 13.86a5.83 5.83 0 0 1 0-3.72V7.62H3.3a9.75 9.75 0 0 0 0 8.76l3.26-2.52Z" />
          <path fill="#ea4335" d="M12 6.13c1.43 0 2.71.49 3.72 1.45l2.79-2.79C16.82 3.21 14.62 2.25 12 2.25A9.75 9.75 0 0 0 3.3 7.62l3.26 2.52C7.32 7.84 9.47 6.13 12 6.13Z" />
        </svg>
      );
    case "TSLA":
      return (
        <svg viewBox="0 0 24 24" fill="#e31937" aria-hidden="true">
          <path d="M12 5.2c2.8 0 5.6.5 7.9 1.5l-1.1 1.7c-1.8-.6-3.9-.9-5.8-.9L12 19.6 11 7.5c-1.9 0-4 .3-5.8.9L4.1 6.7c2.3-1 5.1-1.5 7.9-1.5Zm0-2.4c3.4 0 6.7.7 9.4 2l-.9 1.2C18 4.9 15 4.3 12 4.3S6 4.9 3.5 6l-.9-1.2c2.7-1.3 6-2 9.4-2Z" />
        </svg>
      );
    case "AMZN":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="#ef9400" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4.5 15.8c4.2 3 10.2 3.2 14.8.4" />
          <path d="m16.7 15.2 2.8.8-.9 2.7" />
          <path d="M9.5 10.5a2.7 2.7 0 0 1 5.2-.8v4.2" />
          <path d="M14.7 11.4c-1.7 0-5.4.1-5.4 2.2 0 1.3 1.2 1.8 2.4 1.8 1.4 0 2.5-.7 3-1.7" />
        </svg>
      );
    case "AMD":
      return (
        <svg viewBox="0 0 24 24" fill="#15764d" aria-hidden="true">
          <path d="M4 4h16v16l-4.6-4.6V8.6H8.6L4 4Zm0 16v-7.2l4.6-4.6v7.2h7.2L11.2 20H4Z" />
        </svg>
      );
    case "INTC":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="#0068b5" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <ellipse cx="12" cy="12" rx="9" ry="5.5" transform="rotate(-12 12 12)" />
          <path d="M12 8.8v6.4" />
        </svg>
      );
    case "NFLX":
      return (
        <svg viewBox="0 0 24 24" fill="#e50914" aria-hidden="true">
          <path d="M6.5 3h3.2l4.6 12.2V3h3.2v18h-3.2L9.7 8.8V21H6.5V3Z" />
        </svg>
      );
    default:
      return <span className="oui-stock-logo-initials">{base.slice(0, 2)}</span>;
  }
}

const issuerDomains: Record<string,string> = {
  AAPL:"apple.com", NVDA:"nvidia.com", META:"meta.com", MSFT:"microsoft.com", TSLA:"tesla.com",
  AMZN:"amazon.com", AMD:"amd.com", INTC:"intel.com", NFLX:"netflix.com",
  ADBE:"adobe.com", CRM:"salesforce.com", ORCL:"oracle.com", IBM:"ibm.com",
  AVGO:"broadcom.com", QCOM:"qualcomm.com", TSM:"tsmc.com", PLTR:"palantir.com",
  SHOP:"shopify.com", UBER:"uber.com", SPOT:"spotify.com", DIS:"disney.com",
  V:"visa.com", MA:"mastercard.com", JPM:"jpmorganchase.com", BRK:"berkshirehathaway.com",
  NKE:"nike.com", KO:"coca-cola.com", WMT:"walmart.com", COST:"costco.com",
  TCS:"tcs.com", INFY:"infosys.com", RELIANCE:"ril.com", HDFCBANK:"hdfcbank.com",
  ICICIBANK:"icicibank.com", SBIN:"sbi.co.in", WIPRO:"wipro.com", ITC:"itcportal.com",
  BHARTIARTL:"airtel.in", HCLTECH:"hcltech.com", TATAMOTORS:"tatamotors.com",
};

function StockLogo({symbol,logoUrl}:{symbol:string;logoUrl?:string|null}){
  const base=symbol.toUpperCase().replace(/\.(NS|BO)$/,"");
  const domain=issuerDomains[base];
  const [failed,setFailed]=useState<string[]>([]);
  const candidates=[
    logoUrl,
    base==="GOOG" || base==="GOOGL" ? "/logos/google-light.svg" : null,
    domain ? "https://www.google.com/s2/favicons?sz=64&domain="+domain : null,
  ];
  const src=candidates.find(url=>url && !failed.includes(url));
  const metal=/^(GC|MGC|SI|SIL)=F$/.test(base);
  const gold=base==="GC=F" || base==="MGC=F";
  return <span className="oui-stock-logo" aria-hidden="true">
    {src ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} key={src} alt="" referrerPolicy="no-referrer" onError={()=>setFailed(prev=>[...prev,src])}/>
    ) : metal ? (
      <svg viewBox="0 0 24 24">
        <path fill={gold?"#ffc34b":"#b7c4d4"} d="M2 14 13 6h7l3 8-11 7H1z"/>
        <path fill={gold?"#ffe09a":"#e4eaf2"} d="m3 14 11-8h6L9 14z"/>
        <path fill={gold?"#d79316":"#8191a6"} d="m9 14 11-8 3 8-11 7z"/>
      </svg>
    ) : <BrandFallback symbol={base}/>}
  </span>;
}

export interface AnimatedStockValueProps {
  value: string;
  className?: string;
  style?: React.CSSProperties;
}

export const AnimatedStockValue = memo(function AnimatedStockValue({
  value,
  className,
  style,
}: AnimatedStockValueProps) {
  const prevValueRef = useRef(value);
  const lastChangeMsRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const [animKey, setAnimKey] = useState(0);
  const [animating, setAnimating] = useState(false);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (value === prevValueRef.current) return;
    prevValueRef.current = value;

    const now = performance.now();
    const dt = now - lastChangeMsRef.current;
    lastChangeMsRef.current = now;

    // During very rapid scrubbing (< 70ms), update instantaneously with zero blur
    // so text stays crisp and never sits stuck in a blurred intermediate state.
    if (dt < 70) {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setAnimating(false);
      return;
    }

    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    setAnimating(true);
    setAnimKey((k) => k + 1);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setAnimating(false);
    }, 155);
  }, [value]);

  return (
    <span
      key={animating ? animKey : 0}
      className={className ? `oui-stock-val ${className}` : "oui-stock-val"}
      data-animating={animating ? "true" : undefined}
      style={style}
    >
      {value}
    </span>
  );
});

export interface StockSparklineProps {
  points: StockHistoryPoint[];
  color: string;
  height: number;
  activeIndex: number | null;
  onHoverIndexChange: (index: number | null) => void;
  ariaLabel: string;
  describePoint?: (index: number) => string;
}

const SVG_WIDTH = 300;

export const StockSparkline = memo(function StockSparkline({
  points,
  color,
  height,
  activeIndex,
  onHoverIndexChange,
  ariaLabel,
  describePoint,
}: StockSparklineProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const pendingClientXRef = useRef<number | null>(null);
  const rawId = useId();
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const gradId = `oui-stock-grad-${safeId}`;
  const clipId = `oui-stock-clip-${safeId}`;

  const geometry = useMemo(() => {
    if (points.length < 2) return null;

    let min = Infinity;
    let max = -Infinity;
    for (const p of points) {
      if (p.price < min) min = p.price;
      if (p.price > max) max = p.price;
    }

    const span = max - min;
    const padTop = height * 0.14;
    const padBottom = height * 0.16;
    const innerH = Math.max(1, height - padTop - padBottom);

    const coords = points.map((p, idx) => {
      const x = (idx / (points.length - 1)) * SVG_WIDTH;
      const y =
        span > 0
          ? padTop + (1 - (p.price - min) / span) * innerH
          : padTop + innerH * 0.5;
      return { x, y };
    });

    const linePath = coords
      .map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x.toFixed(2)},${pt.y.toFixed(2)}`)
      .join(" ");

    const areaPath = `${linePath} L${SVG_WIDTH},${height} L0,${height} Z`;

    return { coords, linePath, areaPath };
  }, [points, height]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const resolveNearestIndex = useCallback(
    (clientX: number) => {
      const el = containerRef.current;
      if (!el || points.length < 2) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const idx = Math.round(ratio * (points.length - 1));
      onHoverIndexChange(idx);
    },
    [points.length, onHoverIndexChange],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (points.length < 2) return;
      pendingClientXRef.current = e.clientX;
      if (rafRef.current !== null) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        if (pendingClientXRef.current !== null) {
          resolveNearestIndex(pendingClientXRef.current);
        }
      });
    },
    [points.length, resolveNearestIndex],
  );

  const handlePointerLeave = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    pendingClientXRef.current = null;
    onHoverIndexChange(null);
  }, [onHoverIndexChange]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (points.length < 2) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        const next = activeIndex === null ? points.length - 1 : Math.min(points.length - 1, activeIndex + 1);
        onHoverIndexChange(next);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        const next = activeIndex === null ? points.length - 1 : Math.max(0, activeIndex - 1);
        onHoverIndexChange(next);
      } else if (e.key === "Home") {
        e.preventDefault();
        onHoverIndexChange(0);
      } else if (e.key === "End") {
        e.preventDefault();
        onHoverIndexChange(points.length - 1);
      } else if (e.key === "Escape") {
        e.preventDefault();
        onHoverIndexChange(null);
      }
    },
    [activeIndex, points.length, onHoverIndexChange],
  );

  if (!geometry) {
    return (
      <div className="oui-stock-empty-chart" style={{ height }}>
        Historical chart unavailable
      </div>
    );
  }

  const activePoint =
    activeIndex !== null && activeIndex >= 0 && activeIndex < geometry.coords.length
      ? geometry.coords[activeIndex]
      : null;

  const activePctX = activePoint ? (activePoint.x / SVG_WIDTH) * 100 : 0;
  const activePctY = activePoint ? (activePoint.y / height) * 100 : 0;

  return (
    <div
      ref={containerRef}
      className="oui-stock-sparkline"
      style={{ height }}
      tabIndex={0}
      role="slider"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={points.length - 1}
      aria-valuenow={activeIndex ?? points.length - 1}
      aria-valuetext={
        describePoint ? describePoint(activeIndex ?? points.length - 1) : undefined
      }
      onPointerDown={handlePointerMove}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onPointerCancel={handlePointerLeave}
      onBlur={handlePointerLeave}
      onKeyDown={handleKeyDown}
    >
      <svg
        viewBox={`0 0 ${SVG_WIDTH} ${height}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.22" />
            <stop offset="100%" stopColor={color} stopOpacity="0.025" />
          </linearGradient>
          <clipPath id={clipId}>
            <rect x="0" y="0" width={SVG_WIDTH} height={height} />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <path d={geometry.areaPath} fill={`url(#${gradId})`} />
          <path
            d={geometry.linePath}
            fill="none"
            stroke={color}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </g>
      </svg>

      {activePoint && (
        <span
          aria-hidden="true"
          style={{
            position: "absolute",
            left: `${activePctX}%`,
            top: `${activePctY}%`,
            width: 11,
            height: 11,
            borderRadius: "50%",
            background: color,
            border: "2.5px solid #ffffff",
            boxShadow: `0 0 0 4px ${color}29, 0 1px 4px rgba(0, 0, 0, 0.16)`,
            transform: "translate(-50%, -50%)",
            pointerEvents: "none",
          }}
        />
      )}
    </div>
  );
});

export interface StockCardProps {
  data: StockQuoteData;
  single?: boolean;
}

export const StockCard = memo(function StockCard({
  data,
  single = false,
}: StockCardProps) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const handleHoverChange = useCallback((idx: number | null) => {
    setHoverIndex((prev) => (prev === idx ? prev : idx));
  }, []);

  const hoveredPoint =
    hoverIndex !== null && hoverIndex >= 0 && hoverIndex < data.history.length
      ? data.history[hoverIndex]
      : null;

  const displayedPrice = hoveredPoint ? hoveredPoint.price : data.currentPrice;
  const displayedChangePct = hoveredPoint
    ? data.baselinePrice > 0
      ? ((hoveredPoint.price - data.baselinePrice) / data.baselinePrice) * 100
      : 0
    : data.changePercent;

  const direction: "up" | "down" | "flat" =
    displayedChangePct > 0.004
      ? "up"
      : displayedChangePct < -0.004
        ? "down"
        : "flat";

  const color =
    direction === "up"
      ? POSITIVE_COLOR
      : direction === "down"
        ? NEGATIVE_COLOR
        : FLAT_COLOR;

  // Color of the card's line reflects the headline session/range performance consistently.
  const lineDirection: "up" | "down" | "flat" =
    data.changePercent > 0.004
      ? "up"
      : data.changePercent < -0.004
        ? "down"
        : "flat";
  const lineColor =
    lineDirection === "up"
      ? POSITIVE_COLOR
      : lineDirection === "down"
        ? NEGATIVE_COLOR
        : FLAT_COLOR;

  const formattedPrice = formatStockPrice(displayedPrice, data.currency);
  const formattedPct = `${Math.abs(displayedChangePct).toFixed(2)}%`;
  const companyLabel = cleanCompanyLabel(data.companyName, data.symbol);
  const displayedSubtitle = hoveredPoint
    ? formatHistoryLabel(hoveredPoint.timestamp, data.range, data.timezone)
    : companyLabel;

  const describePoint = useCallback(
    (idx: number) => {
      const pt = data.history[idx];
      if (!pt) return `${companyLabel} ${formatStockPrice(data.currentPrice, data.currency)}`;
      const pct =
        data.baselinePrice > 0
          ? ((pt.price - data.baselinePrice) / data.baselinePrice) * 100
          : 0;
      const sign = pct > 0 ? "+" : "";
      return `${formatHistoryLabel(pt.timestamp, data.range, data.timezone)}: ${formatStockPrice(pt.price, data.currency)} (${sign}${pct.toFixed(2)}%)`;
    },
    [companyLabel, data],
  );

  return (
    <article
      className="oui-stock-card"
      data-single={single ? "true" : undefined}
      aria-label={`${companyLabel} (${data.symbol})`}
    >
      <div className="oui-stock-card-body">
        <div className="oui-stock-top">
          <span className="oui-stock-identity">
            <StockLogo symbol={data.symbol} logoUrl={data.logoUrl} />
            <span className="oui-stock-ticker">{data.symbol}</span>
          </span>
          <span className="oui-stock-change" style={{ color }}>
            <DirectionTriangle direction={direction} color={color} />
            <AnimatedStockValue value={formattedPct} />
          </span>
        </div>

        <div className="oui-stock-subtitle">
          <AnimatedStockValue value={displayedSubtitle} />
        </div>

        <div className="oui-stock-price">
          <AnimatedStockValue value={formattedPrice} />
        </div>
      </div>

      {data.history.length < 2 ? <small style={{padding:18,color:"#737373"}}>History unavailable</small> : <StockSparkline
        points={data.history}
        color={lineColor}
        height={single ? 128 : 88}
        activeIndex={hoverIndex}
        onHoverIndexChange={handleHoverChange}
        ariaLabel={`${companyLabel} ${stockRangeLabel(data.range)} price chart`}
        describePoint={describePoint}
      />}
    </article>
  );
});

function StockSkeletonCard({ single }: { single?: boolean }) {
  return (
    <div
      className="oui-stock-card"
      data-single={single ? "true" : undefined}
      aria-hidden="true"
    >
      <div className="oui-stock-card-body">
        <div className="oui-stock-top">
          <div className="oui-stock-skeleton-line" style={{ width: 72, height: 18 }} />
          <div className="oui-stock-skeleton-line" style={{ width: 52, height: 16 }} />
        </div>
        <div className="oui-stock-skeleton-line" style={{ width: 92, height: 14, marginTop: 6 }} />
        <div className="oui-stock-skeleton-line" style={{ width: 108, height: 28, marginTop: 12 }} />
      </div>
      <div
        className="oui-stock-skeleton-line"
        style={{
          width: "100%",
          height: single ? 128 : 88,
          borderRadius: 0,
          marginTop: "auto",
        }}
      />
    </div>
  );
}

function StockErrorCard({ symbol, error }: { symbol: string; error: string }) {
  return (
    <article className="oui-stock-card" aria-label={`${symbol || "Ticker"} unavailable`}>
      <div className="oui-stock-error-body">
        <div className="oui-stock-top">
          <span className="oui-stock-identity">
            <StockLogo symbol={symbol || "?"} />
            <span className="oui-stock-ticker">{symbol || "Unavailable"}</span>
          </span>
        </div>
        <div>
          <div style={{ fontSize: 13.5, fontWeight: 520, color: "#3f3f46" }}>
            Quote unavailable
          </div>
          <div style={{ fontSize: 12.5, color: "#8e8e93", marginTop: 4, lineHeight: 1.4 }}>
            {error}
          </div>
        </div>
      </div>
    </article>
  );
}

export interface StockMarketProps {
  saved?: StockBatchResponse;
  symbols: string[];
  range?: string | null;
  asOf?: string | null;
}

export function StockMarket({ symbols, range: rawRange, asOf, saved }: StockMarketProps) {
  const range = normalizeStockRange(rawRange);
  const normalizedSymbols = useMemo(
    () =>
      Array.from(
        new Set(
          (Array.isArray(symbols) ? symbols : [])
            .map((s) => (typeof s === "string" ? s.trim() : ""))
            .filter(Boolean),
        ),
      ).slice(0, 12),
    [symbols],
  );

  const symbolsKey = normalizedSymbols.map((s) => s.toUpperCase()).join(",");
  const cacheKey = useMemo(
    () => snapshotStorageKey(normalizedSymbols, range, asOf ?? undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [symbolsKey, range, asOf],
  );

  const [snapshot, setSnapshot] = useState<StockBatchResponse | null>(() => {
    if (saved) return saved;
    if (!symbolsKey) return null;
    // Restore exact historical snapshot without refetching when reopening a thread.
    return asOf ? readSnapshot(cacheKey) : null;
  });
  const [loading, setLoading] = useState<boolean>(() => !snapshot && Boolean(symbolsKey));
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (saved) return;
    if (!symbolsKey) {
      setLoading(false);
      return;
    }

    const stored = asOf ? readSnapshot(cacheKey) : null;
    if (stored) {
      setSnapshot(stored);
      setLoading(false);
      setLoadError(null);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);

    const url = `/api/stocks?symbols=${encodeURIComponent(symbolsKey)}&range=${encodeURIComponent(range)}`;
    fetch(url, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errBody.error || "Unable to fetch market data right now.");
        }
        return (await res.json()) as StockBatchResponse;
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        setSnapshot(data);
        setLoading(false);
        writeSnapshot(cacheKey, data);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setLoadError(err instanceof Error ? err.message : "Unable to fetch market data right now.");
        setLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [cacheKey, symbolsKey, range, asOf, saved]);

  if (normalizedSymbols.length === 0) return null;

  const count = normalizedSymbols.length;
  const gridAttr = count === 1 ? "1" : count === 2 ? "2" : count === 3 ? "3" : "many";
  const single = count === 1;

  const items: StockLookupItem[] = saved?.items ?? snapshot?.items ?? [];
  const firstValid = items.find(
    (item): item is Extract<StockLookupItem, { ok: true }> => item.ok,
  );
  const footerRange = range !== "1d" ? stockRangeLabel(range) : null;

  return (
    <section className="oui-stock-wrap" aria-label="Stock market overview">
      <style>{STOCK_SCOPED_CSS}</style>

      {loading ? (
        <div className="oui-stock-grid" data-count={gridAttr}>
          {normalizedSymbols.map((sym) => (
            <StockSkeletonCard key={sym} single={single} />
          ))}
        </div>
      ) : loadError && items.length === 0 ? (
        <StockErrorCard symbol={normalizedSymbols[0] ?? "Market"} error={loadError} />
      ) : (
        <>
          <div className="oui-stock-grid" data-count={gridAttr}>
            {items.map((item) =>
              item.ok ? (
                <StockCard key={item.symbol} data={item} single={single} />
              ) : (
                <StockErrorCard
                  key={item.requestedSymbol || item.symbol}
                  symbol={item.symbol || item.requestedSymbol}
                  error={item.error}
                />
              ),
            )}
          </div>

          {firstValid && (
            <div className="oui-stock-footer">
              <a href={firstValid.sourceUrl} target="_blank" rel="noopener noreferrer">
                {firstValid.source}
              </a>
              <span aria-hidden="true">·</span>
              <span>{statusLabel(firstValid.marketStatus)}</span>
              {footerRange && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {footerRange} ({firstValid.baselineKind === "previous_close" ? "vs prev close" : "vs range start"})
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{formatAsOfCaption(firstValid.asOf, firstValid.timezone)}</span>
            </div>
          )}
        </>
      )}
    </section>
  );
}

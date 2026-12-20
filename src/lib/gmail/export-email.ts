// Results export email builder (Requirement 16.14). Pure and client-safe.
// Parses DecisionCard / ReviewRankCard items out of an OpenUI Lang program
// and renders an email-client-safe HTML message with a text alternative.

import { artworkId } from "./stationery.ts";
import { createParser } from "@openuidev/lang-core";
import { DEFAULT_TIMEZONE, isValidDate, parseTime } from "../calendar/plan.ts";
import { AnalysisError, formatNumber, type Filter } from "../documents/analysis.ts";
import { computeChart, computeKpis, computeTable, type DataChartSpec, type DataTableSpec, type KpiMetricSpec } from "../documents/chart-spec.ts";
import type { StoredDoc } from "../documents/doc-store.ts";
import type { EmailResultTarget } from "./action-intent.ts";
import { buildGoogleCalendarUrl, formatEventSummary, type InviteEventDetails } from "./ics.ts";
import { displayPlaceName, parseItineraryLine, type InvitationAgendaItem, type InvitationDetails } from "./invitation.ts";

export type ExportSourceLink = { label: string; url: string };

export type ExportItem = {
  dataset?: { id: string; filter?: Filter[] };
  series?:number[];
  graphic?:string;
  city?:string;
  kind?: string;
  rank?: number;
  review?: {text:string;url:string};
  name: string;
  subtitle?: string;
  /** The item's address, else the card's location (used for calendar notes). */
  address?: string;
  rating?: string;
  priceRange?: string;
  summary?: string;
  imageUrl?: string;
  optional?: boolean;
  sourceUrls: ExportSourceLink[];
  mapsUrl?: string;
  details?: string[];
  table?: { headings: string[]; rows: string[][] };
};

export type ResultsEmail = { subject: string; html: string; text: string };

export type ResultsEmailOptions = { title: string; subject?: string; intro?: string; from?: string };

export type DraftEmailOptions = {
  subject?: string;
  invitation?: InvitationDetails | null;
  /** Signed per-recipient or batch RSVP confirmation URLs (server send only). */
  rsvpYesUrl?: string;
  rsvpNoUrl?: string;
  /** Override Google Calendar template URL (defaults to `buildGoogleCalendarUrl(invitation)`). */
  calendarUrl?: string;
  /** True when an `.ics` file is attached to the outgoing MIME message. */
  icsAttached?: boolean;
  /** When true, renders the RSVP action preview in composer without live tokenized links. */
  previewRsvp?: boolean;
  showFooter?: boolean;
};

type ParserSchema = Parameters<typeof createParser>[0];

const EXPORT_COMPONENTS = new Set(["DecisionCard", "ReviewRankCard"]);
const SUMMARY_MAX = 300;
const SUBJECT_MAX = 150;
const FOOTER =
  "Sent from OpenUI Companion · Links open the original sources. Interactive features are available in the app.";

// ---------- helpers ----------

type Rec = Record<string, unknown>;

export function githubReportItem(pr: { title: string; owner: string; repo: string; number: number; state: string; author: string; reviewDecision: string | null; mergedAt: string | null }): ExportItem {
  const url = safeUrl(`https://github.com/${encodeURIComponent(pr.owner)}/${encodeURIComponent(pr.repo)}/pull/${pr.number}`);
  return {
    name: pr.title,
    subtitle: `${pr.owner}/${pr.repo} #${pr.number} · ${pr.state}`,
    summary: [pr.author && `Author: ${pr.author}`, pr.reviewDecision && `Review: ${pr.reviewDecision}`, pr.mergedAt && `Merged: ${pr.mergedAt.slice(0, 10)}`].filter(Boolean).join(" · "),
    sourceUrls: url ? [{ label: "Open pull request", url }] : [],
  };
}

function isRec(v: unknown): v is Rec {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t ? t : undefined;
}

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

/** Returns the normalized URL when it parses and uses one of the allowed protocols. */
export function safeUrl(raw: unknown, protocols: readonly string[] = ["https:"]): string | undefined {
  const s = str(raw);
  if (!s) return undefined;
  try {
    const u = new URL(s);
    return protocols.includes(u.protocol) && !u.username && !u.password ? u.href : undefined;
  } catch {
    return undefined;
  }
}

function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
}

function mapsSearchUrl(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function hostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

// ---------- extraction ----------

function toItem(raw: Rec, cardLocation: string | undefined, rich: boolean): ExportItem | null {
  const name = str(raw.name);
  if (!name) return null;

  const category = str(raw.cuisineOrCategory);
  const address = str(raw.address);
  const subtitleParts = [category, address ?? cardLocation].filter((p): p is string => !!p);

  const score = num(raw.overallScore);
  const reviewCount = str(raw.reviewCount);
  const rating =
    score !== undefined ? (reviewCount ? `${score} · ${reviewCount}` : String(score)) : undefined;

  const summaryRaw = str(raw.verdict) ?? str(raw.synopsis);

  const sourceUrls: ExportSourceLink[] = [];
  const seen = new Set<string>();
  const addLink = (label: unknown, url: unknown) => {
    const safe = safeUrl(url);
    if (!safe || seen.has(safe)) return;
    seen.add(safe);
    sourceUrls.push({ label: str(label) ?? hostname(safe), url: safe });
  };
  if (Array.isArray(raw.reviews)) {
    for (const r of raw.reviews) if (isRec(r)) addLink(r.sourceName, r.sourceUrl);
  }
  if (Array.isArray(raw.bookingLinks)) {
    for (const b of raw.bookingLinks) if (isRec(b)) addLink(b.label, b.url);
  }

  const lat = num(raw.lat);
  const lng = num(raw.lng);
  let mapsUrl: string | undefined;
  if (lat !== undefined && lng !== undefined && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
    mapsUrl = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  } else {
    const where = address ?? cardLocation;
    mapsUrl = mapsSearchUrl(where ? `${name}, ${where}` : name);
  }

  const item: ExportItem = { name, sourceUrls, mapsUrl: rich ? safeUrl(raw.mapUrl) ?? mapsUrl : mapsUrl };
  const placeAddress = address ?? cardLocation;
  if (placeAddress) item.address = placeAddress;
  if (subtitleParts.length) item.subtitle = subtitleParts.join(" · ");
  if (rating) item.rating = rating;
  const price = str(raw.priceRange) ?? str(raw.ticketPriceRange);
  if (price) item.priceRange = price;
  if (summaryRaw) item.summary = truncate(summaryRaw, SUMMARY_MAX);
  const image = safeEmailImage(raw.imageUrl) ?? safeEmailImage(raw.posterUrl) ?? safeEmailImage(raw.photoUrl);
  if (image) item.imageUrl = image;
  if (rich) {
    item.rank = num(raw.rank);
    const quote=records(raw.reviews).find(r=>str(r.snippet) && safeUrl(r.sourceUrl));
    if(quote)item.review={text:truncate(str(quote.snippet)!,320),url:safeUrl(quote.sourceUrl)!};
    const values = [raw.specs, raw.highlights, raw.peopleLove, [raw.bestFor,raw.highlightTag]].flatMap((value) =>
      Array.isArray(value) ? value.flatMap((entry) => str(entry) ?? []) : [],
    ).filter((entry) => !/^online reviews?:/i.test(entry));
    item.details = [...new Set([...values, str(raw.culturalNote), str(raw.hoursNote), str(raw.releaseInfo)].filter((value): value is string => Boolean(value)))]
      .slice(0, 10).map((value) => truncate(value, 250));
  }
  return item;
}

function records(value: unknown): Rec[] {
  return Array.isArray(value) ? value.filter(isRec) : [];
}

function addItem(out: ExportItem[], name: unknown, fields: Partial<Omit<ExportItem, "name">>): void {
  const label = str(name);
  if (label) out.push({ name: label, sourceUrls: [], ...fields });
}

function scalar(value: unknown): string | undefined {
  return str(value) ?? (typeof value === "number" || typeof value === "boolean" ? String(value) : undefined);
}

type EmailExtraction = { target?: EmailResultTarget; getDocument?: (id: string) => StoredDoc | undefined; skipCalendar?: boolean };

function collectDocument(type: string, props: Rec, out: ExportItem[], options: EmailExtraction): void {
  const id = str(props.fileId);
  const doc = id ? options.getDocument?.(id) : undefined;
  if (!doc) return;
  const title = str(props.title) ?? doc.name;
  const summary = `Computed from ${doc.name}`;
  if (type === "DataChart") {
    const chart = computeChart(doc, props as unknown as DataChartSpec);
    const headings = chart.kind === "scatter" ? [str(props.x) ?? "X", str(props.y) ?? "Y", "Source row"] : [str(props.x) ?? "Group", str(props.y) ?? chart.agg];
    const rows = chart.kind === "scatter"
      ? chart.points.map((point) => [String(point.x), String(point.y), String(point.row)])
      : chart.points.map((point) => [point.label, String(point.value)]);
    if (rows.length) addItem(out, title, { kind:"chart", summary, table: { headings, rows } });
  } else if (type === "DataTable") {
    const table = computeTable(doc, props as DataTableSpec);
    const rows = table.rows.map((row) => [String(row.row), ...table.columns.map((col) => scalar(row.cells[col]) ?? "")]);
    if (rows.length) addItem(out, title, { summary, table: { headings: ["Source row", ...table.columns], rows } });
  } else {
    const metrics = records(props.metrics).filter(m => m.agg === "count" || str(m.column));
    const { values } = computeKpis(doc, metrics as unknown as KpiMetricSpec[], props.filter as Filter[] | undefined);
    if (values.length) addItem(out, title, { summary, table: { headings: ["Metric", "Value"], rows: values.map((value) => [value.label, Number.isFinite(value.value) ? formatNumber(value.value) : "Unavailable"]) } });
  }
}

const STRUCTURED_TARGET: Record<string, EmailResultTarget> = {
  EntityDeepDiveCard: "profile",
  Table: "data",
  Chart: "data",
  DataChart: "data",
  DataTable: "data",
  DataKpi: "data",
  CalendarPlan: "calendar",
};

const VISUAL_LAYOUT = new Set(["Col", "Row", "Grid"]);

function visualCard(value: unknown): ExportItem[] {
  const titles: string[] = [];
  const details: string[] = [];
  const badges: string[] = [];
  const images: { url: string; alt?: string }[] = [];
  const links = new Map<string, string>();
  const addLink = (raw: unknown, label: unknown) => {
    const url = safeUrl(raw);
    if (url) links.set(url, str(label) ?? hostname(url));
  };
  function addActionLinks(action: unknown, label: unknown, depth = 0): void {
    if (depth > 8) return;
    if (Array.isArray(action)) {
      for (const step of action) addActionLinks(step, label, depth + 1);
    } else if (isRec(action)) {
      if (action.type === "open_url") addLink(action.url, label);
      // OpenUI's parser retains actions as AST nodes until the renderer runs them.
      if (action.k === "Comp" && action.name === "OpenUrl") {
        const url = isRec(action.mappedProps) ? action.mappedProps.url : Array.isArray(action.args) ? action.args[0] : undefined;
        if (isRec(url) && url.k === "Str") addLink(url.v, label);
      } else if (action.k === "Comp" && action.name === "Action") {
        addActionLinks(action.args, label, depth + 1);
      } else if (action.k === "Arr") {
        addActionLinks(action.items, label, depth + 1);
      }
    }
  }
  function visit(node: unknown, depth: number): void {
    if (depth > 24 || titles.length + details.length + badges.length + images.length + links.size >= 30) return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child, depth + 1);
      return;
    }
    if (!isRec(node) || !isRec(node.props)) return;
    const { props } = node;
    const label = str(props.text) ?? str(props.title);
    if (typeof node.typeName === "string" && VISUAL_LAYOUT.has(node.typeName)) visit(props.children, depth + 1);
    else if (node.typeName === "Title" && label) titles.push(truncate(label, 250));
    else if ((node.typeName === "Text" || node.typeName === "Caption") && label) details.push(truncate(label, 600));
    else if (node.typeName === "Badge" && label) badges.push(truncate(label, 150));
    else if (node.typeName === "Link") addLink(props.url, label);
    else if (node.typeName === "Button" || node.typeName === "IconButton") addActionLinks(props.action, props.label);
    else if (node.typeName === "Image") {
      const url = safeEmailImage(props.src);
      if (url) images.push({ url, alt: str(props.alt) });
    }
  }
  visit(value, 0);
  const [image, ...others] = images;
  const name = titles.shift() ?? details.shift() ?? image?.alt ?? [...links.values()][0] ?? badges[0];
  if (!name && !image) return [];
  return [{
    name: name ?? "Image",
    subtitle: badges.length ? badges.join(" · ") : undefined,
    details: [...titles, ...details],
    imageUrl: image?.url,
    sourceUrls: [...links].map(([url, label]) => ({ url, label })),
  }, ...others.map(({ url, alt }) => ({ name: alt ?? "Image", imageUrl: url, sourceUrls: [] }))];
}

function collectStructured(type: string, props: Rec, out: ExportItem[], options: EmailExtraction): boolean {
  if (STRUCTURED_TARGET[type] && options.target && options.target !== "any" && STRUCTURED_TARGET[type] !== options.target) return true;
  switch (type) {
    case "DataChart":
    case "DataTable":
    case "DataKpi":
      // A partial or stale panel must not break the rest of a streamed report.
      try {
        const start = out.length;
        collectDocument(type, props, out, options);
        if (out.length > start) out[start].dataset = { id: String(props.fileId), filter: props.filter as Filter[] | undefined };
      } catch (error) {
        if (!(error instanceof AnalysisError)) throw error;
      }
      return true;
    case "EntityDeepDiveCard": {
      const sources = records(props.sources).flatMap((source) => {
        const url = safeUrl(source.url);
        return url ? [{ label: str(source.title) ?? hostname(url), url }] : [];
      });
      addItem(out, props.title, { kind:"profile", subtitle: str(props.subtitle), summary: str(props.summary), imageUrl: safeUrl(props.heroImageUrl), sourceUrls: sources });
      for (const stat of records(props.stats)) {
        addItem(out, stat.label, { subtitle: str(stat.value), summary: str(stat.sublabel) });
      }
      for (const highlight of records(props.visualHighlights)) {
        addItem(out, highlight.title, { kind:"profile", summary: str(highlight.caption), imageUrl: safeUrl(highlight.imageUrl) });
      }
      for (const item of records(props.items)) {
        addItem(out, item.name, { kind:"profile", subtitle: str(item.group), summary: str(item.roleOrSubtitle), imageUrl: safeUrl(item.imageUrl) });
      }
      addItem(out, props.calloutTitle, { summary: str(props.calloutBody) });
      return true;
    }
    case "Table": {
      const columns = Array.isArray(props.columns) ? props.columns : [];
      const rows = Array.isArray(props.rows) ? props.rows : [];
      const headings=columns.map((col,i)=>scalar(col) ?? "Column "+(i+1));
      const values=rows.filter(Array.isArray).map(row=>row.map((cell:unknown)=>scalar(cell)??""));
      if(values.length)addItem(out,str(props.title)??"Table",{table:{headings,rows:values}});
      return true;
    }
    case "Chart": {
      const data=records(props.data);
      const headings=[...new Set(data.flatMap(r=>Object.keys(r)))];
      if (data.length) {
        const rows = data.map(r => headings.map(h => scalar(r[h]) ?? ""));
        const summary = rows.length === 1
          ? headings.map((h,i) => h + ": " + rows[0][i]).join(" \u00b7 ")
          : undefined;
        addItem(out, str(props.title) ?? str(props.y) ?? "Chart", {kind:"chart",summary,table:{headings,rows}});
      }
      return true;
    }
    case "CalendarPlan":
      if (options.skipCalendar) return true;
      for (const event of records(props.events)) {
        const days = Array.isArray(event.days) ? event.days.map(str).filter(Boolean).join(", ") : undefined;
        addItem(out, event.title, {
          subtitle: [str(event.date) ?? str(event.startDate), str(event.start), str(event.end) && `to ${str(event.end)}`, str(props.timezone)].filter(Boolean).join(" "),
          summary: [str(event.recurrence), days, str(event.until) && `Until ${str(event.until)}`, str(event.notes)].filter(Boolean).join(" · "),
        });
      }
      return true;
    default:
      return false;
  }
}

function collect(node: unknown, out: ExportItem[], options?: EmailExtraction, depth = 0, inCard = false): void {
  if (depth > 64 || node === null || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const child of node) collect(child, out, options, depth + 1, inCard);
    return;
  }
  const rec = node as Rec;
  const props = isRec(rec.props) ? rec.props : undefined;
  if (typeof rec.typeName === "string" && props) {
    const includeVisuals = options && (!options.target || options.target === "any");
    if (rec.typeName === "EmailComposerCard") return;
    if (includeVisuals && rec.typeName === "Card") {
      out.push(...visualCard(props.children));
      collect(props.children, out, options, depth + 1, true);
      return;
    }
    if (includeVisuals && !inCard && (rec.typeName === "Image" || rec.typeName === "Link" || rec.typeName === "Button")) {
      out.push(...visualCard(node));
      return;
    }
    if (EXPORT_COMPONENTS.has(rec.typeName)) {
      const target = options?.target;
      const label = `${str(props.category) ?? ""} ${str(props.title) ?? ""}`;
      const ranked = records(props.items);
      const movie = /\b(?:movies?|films?|cinema|showtimes?)\b/i.test(label) || ranked.some((item) => Boolean(item.synopsis || item.releaseInfo));
      const place = /\b(?:restaurants?|cafes?|places?|dining|food)\b/i.test(label) || ranked.some((item) => item.address || (num(item.lat) !== undefined && num(item.lng) !== undefined));
      const domain = props.domain ?? (movie ? "movie" : place ? "place" : undefined);
      if (target && target !== "any" && !((target === "movies" && domain === "movie") || (target === "places" && domain === "place"))) return;
      const location = str(props.location);
      if (Array.isArray(props.items)) {
        for (const raw of props.items) {
          if (!isRec(raw)) continue;
          const item = toItem(raw, location, Boolean(options));
          if (item) {
            if(options){
              item.city=location;
              item.kind=str(domain) ?? (raw.specs || raw.bestFor ? "product":"general");
              if(item.kind==="movie" || item.kind==="product"){
                delete item.mapsUrl;
                delete item.address;
                item.subtitle=str(raw.cuisineOrCategory) ?? str(raw.releaseInfo);
              }
            }
            out.push(item);
          }
        }
      }
      if (options) {
        for (const extra of records(props.otherRecommendations)) {
          const score = num(extra.rating);
          addItem(out, extra.name, { optional: true, subtitle: str(extra.tag), summary: str(extra.note), rating: score === undefined ? undefined : String(score) });
        }
      }
      return;
    }
    if (!options || !collectStructured(rec.typeName, props, out, options)) collect(Object.values(props), out, options, depth + 1, inCard);
    return;
  }
  collect(Object.values(rec), out, options, depth + 1, inCard);
}

// The generated spec stores DecisionCard as a `$ref` alias of ReviewRankCard
// (they share one props schema), so `$defs` has no DecisionCard entry and the
// parser reports it as unknown. Add the alias on a shallow copy when missing.
function withDecisionCardAlias(schema: ParserSchema): ParserSchema {
  const rec = schema as unknown as Rec;
  const defs = isRec(rec.$defs) ? rec.$defs : undefined;
  if (!defs || defs.DecisionCard || !defs.ReviewRankCard) return schema;
  return { ...rec, $defs: { ...defs, DecisionCard: defs.ReviewRankCard } } as unknown as ParserSchema;
}

/** Parses an OpenUI Lang program and returns exportable DecisionCard / ReviewRankCard items. */
export function extractExportItems(program: string, schema: ParserSchema): ExportItem[] {
  const parser = createParser(withDecisionCardAlias(schema), "root");
  const result = parser.parse(program);
  const out: ExportItem[] = [];
  collect(result.root, out);
  return out;
}

export function extractEmailItems(program: string, schema: ParserSchema, options: EmailExtraction = {}): ExportItem[] {
  const parser = createParser(withDecisionCardAlias(schema), "root");
  const { root } = parser.parse(program);
  const out: ExportItem[] = [];
  collect(root, out, options);
  return out;
}

/** Extracts the first CalendarPlan event as a synchronized InviteEventDetails (never swallows venue cards). */
export function extractCalendarInvite(program: string, schema: ParserSchema): InviteEventDetails | null {
  let root: unknown;
  try {
    const parser = createParser(withDecisionCardAlias(schema), "root");
    root = parser.parse(program).root;
  } catch {
    return null;
  }
  const findPlan = (node: unknown, depth = 0): Rec | null => {
    if (depth > 48 || !node || typeof node !== "object") return null;
    if (Array.isArray(node)) {
      for (const child of node) {
        const found = findPlan(child, depth + 1);
        if (found) return found;
      }
      return null;
    }
    const rec = node as Rec;
    if (rec.typeName === "CalendarPlan" && isRec(rec.props)) return rec.props;
    const values = isRec(rec.props) ? Object.values(rec.props) : Object.values(rec);
    for (const v of values) {
      const found = findPlan(v, depth + 1);
      if (found) return found;
    }
    return null;
  };
  const plan = findPlan(root);
  if (!plan) return null;
  const firstEvent = records(plan.events).find((ev) =>
    ev.kind !== "info" && (!ev.recurrence || ev.recurrence === "once") &&
    str(ev.title) && isValidDate(str(ev.date) ?? str(ev.startDate)),
  );
  if (!firstEvent) return null;
  const date = str(firstEvent.date) ?? str(firstEvent.startDate) ?? "";
  const start = parseTime(firstEvent.start);
  const end = parseTime(firstEvent.end);
  return {
    title: str(firstEvent.title)!,
    date,
    allDay: !start,
    ...(start ? { start } : {}),
    ...(end ? { end } : {}),
    timezone: str(plan.timezone) ?? DEFAULT_TIMEZONE,
    ...(str(firstEvent.notes) ? { description: str(firstEvent.notes) } : {}),
  };
}

// ---------- rendering ----------

export class ExportEmailError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExportEmailError";
  }
}

export function headerSafe(s: string, max = SUBJECT_MAX): string {
  const clean = s.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return truncate(clean, max);
}

const FONT =
  "-apple-system,BlinkMacSystemFont,'SF Pro Text',Inter,'Helvetica Neue','Segoe UI',Arial,sans-serif";
const SUBTLE_BG = "transparent";
const TEXT = "#1d1d1f";
const BODY = "#424245";
const MUTED = "#66666b";
const ACCENT = "#0066cc";
const HAIRLINE = "#ececea";

function link(url: string, label: string): string {
  const safe = safeUrl(url, ["https:", "mailto:"]);
  if (!safe) return escapeHtml(label);
  return `<a href="${escapeHtml(safe)}" style="color:${ACCENT};text-decoration:none;font-weight:500;">${escapeHtml(label)}</a>`;
}

function inlineText(text: string): string {
  let offset = 0;
  let html = "";
  for (const match of text.matchAll(/\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)|\*\*([^*\n]+)\*\*|https:\/\/[^\s<>]+/g)) {
    html += escapeHtml(text.slice(offset, match.index));
    html += match[1] ? link(match[2], match[1]) : match[3]
      ? `<strong>${escapeHtml(match[3])}</strong>`
      : link(match[0], match[0]);
    offset = match.index + match[0].length;
  }
  return html + escapeHtml(text.slice(offset));
}

/**
 * Normalizes shouting ALL-CAPS draft headings like "MOVIE:" or "HEALTHY & TASTY FOOD:"
 * into calm editorial headings ("Movie", "Healthy & tasty food") while keeping short
 * acronyms like INOX, PR, API, CSV, Q4, or URL untouched.
 */
function formatEditorialHeading(raw: string): string {
  const trimmed = raw.trim().replace(/\s*:\s*$/, "");
  if (!trimmed) return raw;
  const letters = trimmed.replace(/[^A-Za-z]/g, "");
  const isAllCaps = letters.length >= 4 && letters === letters.toUpperCase();
  if (!isAllCaps) return trimmed;
  const keepUpper = new Set(["INOX", "API", "CSV", "PR", "PRS", "URL", "Q1", "Q2", "Q3", "Q4", "USD", "INR", "AI", "UI", "UAE", "UK", "US", "TV", "IMAX"]);
  const words = trimmed.split(/(\s+)/);
  let sawFirstWord = false;
  return words
    .map((part) => {
      if (/^\s+$/.test(part)) return part;
      const clean = part.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
      if (keepUpper.has(clean)) {
        sawFirstWord = true;
        return part;
      }
      const lower = part.toLowerCase();
      if (!sawFirstWord) {
        sawFirstWord = true;
        return lower.charAt(0).toUpperCase() + lower.slice(1);
      }
      return lower;
    })
    .join("");
}

/**
 * Restrained editorial image tag. Keeps `src="..."` immediately after `<img `
 * so `inline-photos.ts` CID-embedding matches 100%. Width attribute caps legacy
 * email clients while `max-height` + `object-fit: cover` frames portrait photos cleanly.
 */
function photoHtml(url: string, alt: string): string {
  return `<img src="${escapeHtml(url)}" alt="${escapeHtml(alt)}" width="540" class="oui-draft-img" style="display:block;width:100%;max-width:540px;height:auto;border:0;border-radius:14px;">`;
}

function chartHtml(item:ExportItem){
  const kind = item.kind === "score" ? "score" : "chart";
  return item.graphic && /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(item.graphic)
    ? `<img src="${item.graphic}" alt="${escapeHtml(item.name)} ${kind}" style="width:100%;height:auto;display:block;margin-top:12px;border:0">`:"";
}

function stockRow(items:ExportItem[]){
  return `<table role="presentation" width="100%" cellspacing="6" cellpadding="0" style="table-layout:fixed;margin:12px 0"><tr>${items.map(item=>{
    const logo=safeEmailImage(item.imageUrl);
    const url=safeUrl(item.sourceUrls[0]?.url);
    return `<td class="oui-tile" valign="top" style="border:1px solid #e7eaf0;border-radius:18px;background:white;overflow:hidden">
<div style="padding:14px 12px 0;font-size:14px">
<strong style="color:${item.rating?.startsWith("-")?"#ef4444":"#009f55"};float:right">${escapeHtml(item.rating||"")}</strong>
${logo?`<img src="${escapeHtml(logo)}" width="16" height="16" alt="">`:""} <b>${escapeHtml(item.name)}</b>
<div style="color:#717784;margin:6px 0">${escapeHtml(item.subtitle||"")}</div>
<strong style="font-size:21px;letter-spacing:-.6px">${escapeHtml(item.priceRange||"")}</strong></div>
${chartHtml(item)}
<div style="padding:10px;font-size:11px;color:#687386">${url?link(url,item.sourceUrls[0].label):""} ${escapeHtml(item.summary||"")}</div></td>`;
  }).join("")}</tr></table>`;
}

function recommendationHtml(item: ExportItem, rank: number, extra = ""): string {
  const esc = escapeHtml;
  const src = safeEmailImage(item.imageUrl);
  const product = item.kind === "product";
  const name = item.mapsUrl || item.kind === "place" ? displayPlaceName(item.name) : item.name;
  const media = src ? `<td class="oui-cover" width="132" valign="top" style="width:132px;padding-right:16px">
    <img src="${esc(src)}" alt="${esc(item.name)}" width="132" height="132" style="display:block;width:132px;height:132px;object-fit:${product || item.kind==="movie" ? "contain":"cover"};background:white;border-radius:15px;border:0"></td>` : "";
  const actions = [...(item.mapsUrl ? [{label:"Open in Maps",url:item.mapsUrl}] : []), ...item.sourceUrls];
  const buttons = actions.flatMap(({label,url},i)=>{
    const href = safeUrl(url);
    if (!href) return [];
    return [`<a href="${esc(href)}" style="display:inline-block;text-decoration:none;font-size:13px;font-weight:600;line-height:18px;padding:7px 13px;margin:6px 5px 0 0;border-radius:20px;background:${i?"#e5f1ff":"#007aff"};color:${i?"#0062ca":"white"}">${esc(label || hostname(href))}</a>`];
  }).slice(0,3).join("");
  const tags = item.details?.slice(0,4).map(t=>`<span style="display:inline-block;margin:8px 5px 0 0;padding:5px 11px;background:white;border-radius:18px;color:#36445a;font-size:13px">${esc(t)}</span>`).join("");
  const review = item.review;
  const source = safeUrl(review?.url);
  const subtitle = item.subtitle?.split(" · ").filter(t=>t!==item.address).join(" · ");
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:14px 0;border-spacing:0;table-layout:fixed">
<tr><td class="oui-pick" style="border-top:1px solid #e4e8ed;padding:20px 0;overflow-wrap:anywhere;color:#17202e;font-size:15px;line-height:1.5">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${media}<td valign="middle">
<div style="color:#617187;font-size:13px;font-weight:500">#${item.rank || rank}${subtitle?" · "+esc(subtitle):""}</div>
<h2 style="margin:4px 0;font-size:21px;line-height:1.2;letter-spacing:-.6px;color:#161e29">${esc(name)}</h2>
${item.rating ? `<strong>★ ${esc(item.rating.replace(/^★\s*/,""))}</strong> `:""}
${item.priceRange ? `<strong>${esc(item.priceRange)}</strong>`:""}
${item.address ? `<div style="color:#586981;font-size:14px;margin-top:4px">${esc(item.address)}</div>`:""}
${buttons}</td></tr></table>
${item.summary ? `<p style="margin:13px 0 2px;color:#35445a">${esc(item.summary)}</p>`:""}${tags || ""}
${review && source ? `<div style="margin-top:12px;background:white;border-radius:15px;padding:13px"><span style="color:#ed5487;font-size:24px;line-height:16px">“</span> <em>${esc(review.text)}</em><br><a style="display:inline-block;margin-top:7px;color:#0066d4;text-decoration:none;font-size:13px" href="${esc(source)}">${esc(hostname(source))} ↗</a></div>`:""}
</td></tr></table>${extra}`;
}

function pickKey(name:string){
  return name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu,"");
}

type DraftChunk={title?:string;lines:string[]};
function readPick(chunk:DraftChunk,kind:string,known:readonly ExportItem[]){
  const heading=chunk.title?.replace(/\*\*/g,"").trim();
  if(!heading)return;
  const rated=parseStructuredDraftHeading(heading);
  const [label,...description]=heading.split(/\s+[–—-]\s+/);
  const suffix=label.match(/\s+\(([^()]+)\)$/);
  const name=rated?.title ?? (suffix && !known.some(i=>pickKey(i.name)===pickKey(label)) && (kind==="place" || kind==="trip" || known.some(i=>pickKey(i.name)===pickKey(label.replace(suffix[0],"")))) ? label.replace(suffix[0],"") : label);
  const source=known.find(i=>!i.table && i.kind!=="stock" && pickKey(i.name)===pickKey(name));
  const rest:string[]=[];
  const fields=new Map<string,string>();
  for(const line of chunk.lines){
    const pair=/^\s*(?:[-•*]\s+)?(?:\*\*)?(rating|address|location|details|description|price|cost|hours|photo|image)\s*:\s*(?:\*\*)?\s*(.+)$/i.exec(line);
    if(pair && !fields.has(pair[1].toLowerCase()) && (!/photo|image/i.test(pair[1]) || safeEmailImage(pair[2])))fields.set(pair[1].toLowerCase(),pair[2].trim());
    else if(!/^\s*[-_=]{3,}\s*$/.test(line))rest.push(line);
  }
  const address=fields.get("address")||fields.get("location");
  if(!source && !rated && !(address && (fields.has("details") || fields.has("rating") || fields.has("description"))) &&
    !(description.length && kind!=="general"))return;
  const parts=rated?.subtitle?.split(/\s+\|\s+/) || [];
  const price=fields.get("price")||fields.get("cost")||(/^[₹£$€¥]/.test(parts[0]||"")?parts.shift():undefined);
  const item:ExportItem={...source,name,kind:source?.kind || (address?"place":kind),
    address:address || source?.address || (!rated?suffix?.[1]:undefined),
    rating:fields.get("rating")?.replace(/★/g,"").trim() || rated?.rating || source?.rating,
    priceRange:price || source?.priceRange,subtitle:parts.join(" · ")||source?.subtitle,
    summary:[!rated && description.join(" — "),fields.get("details"),fields.get("description"),fields.has("hours") && "Hours: " + fields.get("hours")].filter(Boolean).join(" · ") || source?.summary,
    imageUrl:source?.imageUrl || safeEmailImage(fields.get("image")||fields.get("photo")),
    sourceUrls:source?.sourceUrls??[]};
  if(item.address && !item.mapsUrl && (item.kind==="place" || item.kind==="trip"))item.mapsUrl=mapsSearchUrl(name+", "+item.address);
  return {item,rest};
}

export function draftPicks(body:string,subject:string,known:readonly ExportItem[]=[]):ExportItem[]{
  const kind=/\b(movies?|films?|cinema)\b/i.test(subject)?"movie":
    /\b(products?|skincare|moisturi[sz]ers?|creams?)\b/i.test(subject)?"product":
    /\b(trips?|destinations?|travel|holidays?|itinerary)\b/i.test(subject)?"trip":
    /\b(places?|spots?|outing|restaurants?|cafes?|parks?|hotels?|attractions?|sightseeing|dates?|visit|hangouts?)\b/i.test(subject+" "+body.slice(0,200))?"place":"general";
  const chunks=draftChunks(body);
  const listKind=kind==="general" && chunks.filter(c=>c.title && /\s[—–]\s/.test(c.title)).length>=2 &&
    /\b(?:park|market|temple|bridge|monastery|museum|garden|beach|lake|zoo|falls|fort|valley|mountain|palace|cathedral|tower|plaza|stadium)\b/i.test(body)?"place":kind;
  const picks=chunks.flatMap(chunk=>readPick(chunk,listKind,known)?.item??[]);
  const included=new Set(picks.map(i=>pickKey(i.name)));
  return [...picks,...known.filter(i=>!included.has(pickKey(i.name)))];
}

function itemHtml(item: ExportItem, column = false): string {
  const imageUrl = safeEmailImage(item.imageUrl);
  const name = item.mapsUrl || item.optional ? displayPlaceName(item.name) : item.name;
  const rating = item.rating?.replace(/^(\d(?:\.\d+)?)\s*·\s*(?:Google\s+)?\1(?:\/5)?(?:\s+on Google)?$/i, "$1");
  const meta = [rating && `★ ${rating}`, item.priceRange].filter((value): value is string => Boolean(value));
  const body = [
    `<div style="font-size:19px;line-height:23px;font-weight:650;letter-spacing:-.035em;color:${TEXT};">${escapeHtml(name)}</div>`,
  ];
  if (meta.length) body.push(`<div style="margin-top:6px;font-size:13px;line-height:19px;font-weight:600;color:${BODY};">${meta.map(value => `<div>${escapeHtml(value)}</div>`).join("")}</div>`);
  if (item.subtitle) body.push(`<div style="margin-top:6px;font-size:13px;line-height:18px;color:${MUTED};">${escapeHtml(item.subtitle)}</div>`);
  if (item.summary) body.push(`<div style="margin-top:10px;font-size:15px;line-height:21px;color:${BODY};">${escapeHtml(item.summary)}</div>`);
  const highlights = item.details?.filter((detail) => !item.summary?.toLowerCase().includes(detail.toLowerCase())).slice(0, 3);
  if (highlights?.length) {
    body.push(`<div style="margin-top:8px;font-size:13px;line-height:19px;color:${MUTED};">${highlights.map(escapeHtml).join(" · ")}</div>`);
  }
  if(item.graphic)body.push(chartHtml(item));
  if (item.table) {
    const cell = (tag: "th" | "td", value: string) =>
      `<${tag}${tag === "th" ? ' scope="col"' : ""} style="padding:8px 10px;text-align:left;overflow-wrap:anywhere;border-bottom:1px solid ${HAIRLINE};${tag === "th" ? `font-size:11.5px;font-weight:600;color:${MUTED};background:${SUBTLE_BG};` : `font-size:13px;color:${BODY};`}">${escapeHtml(value)}</${tag}>`;
    body.push(
      `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px;border-collapse:separate;border-spacing:0;table-layout:fixed;border-radius:10px;overflow:hidden;"><thead><tr>${item.table.headings.map((value) => cell("th", value)).join("")}</tr></thead><tbody>${item.table.rows.map((row) => `<tr>${row.map((value) => cell("td", value)).join("")}</tr>`).join("")}</tbody></table>`,
    );
  }
  const links: string[] = [];
  if (item.mapsUrl) links.push(link(item.mapsUrl, "Open in Maps →"));
  for (const s of item.sourceUrls.slice(0, 3)) {
    links.push(link(s.url, s.label || hostname(s.url)));
  }
  if (links.length) {
    body.push(`<div style="font-size:14px;line-height:23px;margin-top:12px;">${links.map(html => `<span style="display:inline-block;max-width:100%;margin-right:12px;">${html}</span>`).join("")}</div>`);
  }
  const media = imageUrl
    ? `<img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(name)}" width="${column ? 260 : 552}" class="oui-card-img" style="display:block;width:100%;${column ? "height:178px;" : "height:auto;max-height:330px;"}object-fit:cover;border:0;border-radius:20px 20px 0 0;">`
    : "";
  return `<div style="overflow:hidden;overflow-wrap:anywhere;">
${media}<div style="padding:14px 0 18px;">${body.join("")}</div></div>`;
}

function itemText(item: ExportItem, index: number): string {
  const lines = [`${index + 1}. ${item.name}`];
  if (item.subtitle) lines.push(`   ${item.subtitle}`);
  const meta = [item.rating ? `Rating: ${item.rating}` : "", item.priceRange ?? ""].filter(Boolean);
  if (meta.length) lines.push(`   ${meta.join(" · ")}`);
  if (item.summary) lines.push(`   ${item.summary}`);
  for (const detail of item.details ?? []) lines.push(`   • ${detail}`);
  if (item.table) {
    lines.push(`   ${item.table.headings.map((value) => truncate(value, 160)).join(" | ")}`);
    for (const row of item.table.rows) lines.push(`   ${row.map((value) => truncate(value, 160)).join(" | ")}`);
  }
  const imageUrl = safeEmailImage(item.imageUrl);
  if (imageUrl) lines.push(`   Image: ${imageUrl}`);
  if (item.mapsUrl) lines.push(`   Open in Maps: ${item.mapsUrl}`);
  for (const s of item.sourceUrls) lines.push(`   ${s.label}: ${s.url}`);
  return lines.join("\n");
}

// ---------- reusable editorial & invitation blocks ----------
// Static email-safe HTML + inline CSS only (no JS, forms, or AMP).
// Every image tag keeps `src="https://..."` immediately after `<img ` so
// `inline-photos.ts` CID-embedding matches 100%.

function mapsSearchUrlSafe(location: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}`;
}

export function renderSourceFooter(text = FOOTER): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:28px;border-top:1px solid #e4e8ed;"><tr>
<td width="44" valign="middle" style="padding:18px 12px 0 0;"><img src="cid:${artworkId("mascot")}" alt="" width="44" height="44" style="display:block;border:0;"></td>
<td valign="middle" style="padding-top:18px;font-size:12px;line-height:18px;color:${MUTED};">${escapeHtml(text)}</td>
</tr></table>`;
}

export function renderInvitationHero(opts: {
  title: string;
  hostName?: string;
  greeting?: string;
  heroImageUrl?: string;
}): string {
  const imageUrl = safeEmailImage(opts.heroImageUrl);
  const parts: string[] = [];
  if (imageUrl) {
    parts.push(
      `<div style="margin:0 0 20px 0;"><img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(opts.title)}" width="552" class="oui-hero-img" style="display:block;width:100%;max-width:552px;height:auto;max-height:260px;object-fit:cover;object-position:center;border:0;border-radius:20px;background:${SUBTLE_BG};"></div>`,
    );
  }
  parts.push(
    `<div style="font-size:15px;line-height:21px;font-weight:500;letter-spacing:-.012em;color:${MUTED};margin:0 0 6px 0;">${escapeHtml(opts.hostName ? `Invitation from ${opts.hostName}` : "Invitation")}</div>`,
  );
  parts.push(
    `<h1 style="margin:0;font-size:30px;line-height:35px;font-weight:700;letter-spacing:-.04em;color:${TEXT};">${escapeHtml(opts.title)}</h1>`,
  );
  if (opts.greeting) {
    parts.push(
      `<p style="margin:10px 0 0 0;font-size:15px;line-height:23px;color:${BODY};">${escapeHtml(opts.greeting)}</p>`,
    );
  }
  return `<div style="padding:0 0 20px 0;">${parts.join("")}</div>`;
}

export function renderEventDateTime(opts: {
  dateLabel: string;
  timeLabel: string;
  timezoneLabel: string;
  fullWidth?: boolean;
}): string {
  return `<td valign="top" style="padding:14px 16px;vertical-align:top;width:${opts.fullWidth ? "100%" : "50%"};">
<div style="font-size:14px;line-height:19px;font-weight:500;letter-spacing:-.012em;color:${MUTED};margin-bottom:4px;">When</div>
<div style="font-size:15px;line-height:20px;font-weight:650;color:${TEXT};letter-spacing:-0.015em;">${escapeHtml(opts.dateLabel)}</div>
<div style="font-size:13px;line-height:18px;color:${BODY};margin-top:2px;">${escapeHtml(opts.timeLabel)}</div>
<div style="font-size:11.5px;line-height:16px;color:${MUTED};margin-top:2px;">${escapeHtml(opts.timezoneLabel)}</div>
</td>`;
}

export function renderEventLocation(opts: { location?: string; mapsUrl?: string }): string {
  if (!opts.location) return "";
  const href = safeUrl(opts.mapsUrl ?? mapsSearchUrlSafe(opts.location));
  return `<td valign="top" style="padding:14px 16px;vertical-align:top;width:50%;">
<div style="font-size:14px;line-height:19px;font-weight:500;letter-spacing:-.012em;color:${MUTED};margin-bottom:4px;">Where</div>
<div style="font-size:14.5px;line-height:20px;font-weight:600;color:${TEXT};letter-spacing:-0.012em;">${escapeHtml(opts.location)}</div>
${href ? `<div style="margin-top:6px;font-size:12.5px;line-height:16px;">${link(href, "Open in Google Maps →")}</div>` : ""}
</td>`;
}

export function renderAgenda(items: readonly InvitationAgendaItem[]): string {
  if (!items.length) return "";
  const rows = items.map((entry) => `<tr>
<td valign="top" width="80" style="width:80px;padding:16px 12px 0 0;white-space:nowrap;font-size:14px;line-height:22px;font-weight:500;color:${MUTED};font-variant-numeric:tabular-nums;">${escapeHtml(entry.time ?? "")}</td>
<td valign="top" style="padding:16px 0 0;overflow-wrap:anywhere;">
<div style="font-size:16px;line-height:22px;font-weight:600;letter-spacing:-.022em;color:${TEXT};">${inlineText(displayPlaceName(entry.title))}</div>
${entry.detail ? `<div style="font-size:15px;line-height:22px;letter-spacing:-.012em;margin-top:4px;color:${MUTED};">${inlineText(entry.detail)}</div>` : ""}
</td></tr>`);
  return `<div class="oui-itinerary" style="margin:20px 0;padding:20px 22px 24px;background:${SUBTLE_BG};border-radius:20px;">
<h2 style="font-size:19px;line-height:24px;font-weight:650;letter-spacing:-.03em;color:${TEXT};margin:0 0 4px;">Itinerary</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">${rows.join("")}</table>
</div>`;
}

export function renderRsvpActions(opts: {
  yesUrl?: string;
  noUrl?: string;
  rsvpNote?: string;
  previewOnly?: boolean;
}): string {
  const yesHref = safeUrl(opts.yesUrl, ["https:", "http:"]);
  const noHref = safeUrl(opts.noUrl, ["https:", "http:"]);
  const note = opts.rsvpNote
    ? `<div style="font-size:12.5px;line-height:18px;color:${MUTED};margin-top:10px;">${escapeHtml(opts.rsvpNote)}</div>`
    : opts.previewOnly
      ? `<div style="font-size:12px;line-height:17px;color:${MUTED};margin-top:10px;">Unique RSVP confirmation links are generated automatically when you send.</div>`
      : "";
  const yesBtn = yesHref
    ? `<a href="${escapeHtml(yesHref)}" style="display:inline-block;padding:11px 22px;background:${TEXT};color:#ffffff;font-size:13.5px;font-weight:600;letter-spacing:-0.01em;text-decoration:none;border-radius:9999px;">Yes, I&rsquo;ll be there</a>`
    : `<span style="display:inline-block;padding:11px 22px;background:${TEXT};color:#ffffff;font-size:13.5px;font-weight:600;letter-spacing:-0.01em;border-radius:9999px;">Yes, I&rsquo;ll be there</span>`;
  const noBtn = noHref
    ? `<a href="${escapeHtml(noHref)}" style="display:inline-block;padding:11px 20px;background:#ffffff;color:${TEXT};font-size:13.5px;font-weight:600;letter-spacing:-0.01em;text-decoration:none;border-radius:9999px;">Sorry, I can&rsquo;t make it</a>`
    : `<span style="display:inline-block;padding:11px 20px;background:#ffffff;color:${TEXT};font-size:13.5px;font-weight:600;letter-spacing:-0.01em;border-radius:9999px;">Sorry, I can&rsquo;t make it</span>`;
  return `<div style="margin:22px 0 0 0;padding:18px 20px;background:${SUBTLE_BG};border-radius:14px;">
<div style="font-size:19px;line-height:24px;font-weight:650;letter-spacing:-.03em;color:${TEXT};margin:0 0 14px;">Will you make it?</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;"><tr>
<td class="oui-rsvp-choice" style="padding:0 10px 0 0;">${yesBtn}</td>
<td class="oui-rsvp-choice">${noBtn}</td>
</tr></table>
${note}
</div>`;
}

export function renderCalendarAction(opts: { calendarUrl?: string; icsAttached?: boolean }): string {
  const href = safeUrl(opts.calendarUrl);
  if (!href && !opts.icsAttached) return "";
  const parts: string[] = [];
  if (href) {
    parts.push(
      `<a href="${escapeHtml(href)}" style="display:inline-block;color:${ACCENT};font-size:13px;font-weight:600;text-decoration:none;">Add to Google Calendar →</a>`,
    );
  }
  if (opts.icsAttached) {
    parts.push(
      `<span style="font-size:12.5px;color:${MUTED};">${href ? " · " : ""}Calendar invite (.ics) attached</span>`,
    );
  }
  return `<div style="margin:14px 0 0 0;font-size:13px;line-height:20px;">${parts.join("")}</div>`;
}

export function renderRecommendationCollection(items: readonly ExportItem[], heading?: string): string {
  if (!items.length) return "";
  const cards = items;
  const rows: string[] = [];
  for (let i = 0; i < cards.length;) {
    const first = cards[i++];
    if(first.kind==="stock"){
      const group=[first];
      while(group.length<3 && cards[i]?.kind==="stock")group.push(cards[i++]);
      rows.push(stockRow(group));
      continue;
    }
    if(first.kind && first.kind!=="profile" && !first.table){
      rows.push(recommendationHtml(first,i));
      continue;
    }
    const second = cards[i];
    if (!second || second.kind || first.table || second.table ||
        Boolean(safeEmailImage(first.imageUrl)) !== Boolean(safeEmailImage(second.imageUrl)) ||
        (!first.mapsUrl && !first.imageUrl && !first.optional)) {
      rows.push(`<div style="margin-top:14px;">${itemHtml(first)}</div>`);
      continue;
    }
    i++;
    const left = rows.length % 2 ? 45 : 55;
    const tileStyle = `overflow:hidden;`;
    rows.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;table-layout:fixed;border-collapse:separate;border-spacing:0;margin-top:14px;">
<tr><td class="oui-tile" width="${left}%" valign="top" style="${tileStyle}">${itemHtml(first, true)}</td>
<td class="oui-tile-gap" width="14" style="width:14px;"></td>
<td class="oui-tile" valign="top" style="${tileStyle}">${itemHtml(second, true)}</td></tr></table>`);
  }
  return `<div style="margin-top:26px;">
${heading ? `<h2 style="font-size:21px;line-height:26px;font-weight:650;letter-spacing:-.035em;color:${TEXT};margin:0;">${escapeHtml(heading)}</h2>` : ""}
${rows.join("\n")}</div>`;
}

export function renderProfileSummary(opts: {
  name: string;
  subtitle?: string;
  summary?: string;
  imageUrl?: string;
}): string {
  const imageUrl = safeEmailImage(opts.imageUrl);
  const avatar = imageUrl
    ? `<td width="48" valign="middle" style="padding-right:12px;width:48px;"><img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(opts.name)}" width="48" style="display:block;width:48px;height:48px;object-fit:cover;border:0;border-radius:9999px;background:${SUBTLE_BG};"></td>`
    : "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;background:${SUBTLE_BG};border-radius:12px;margin:14px 0;"><tr><td style="padding:12px 14px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${avatar}<td valign="middle">
<div style="font-size:14px;line-height:19px;font-weight:650;color:${TEXT};">${escapeHtml(opts.name)}</div>
${opts.subtitle ? `<div style="font-size:12.5px;line-height:17px;color:${MUTED};">${escapeHtml(opts.subtitle)}</div>` : ""}
${opts.summary ? `<div style="font-size:13px;line-height:18px;color:${BODY};margin-top:4px;">${escapeHtml(opts.summary)}</div>` : ""}
</td></tr></table></td></tr></table>`;
}

function emailEdge(name: "holly" | "pine") {
  return `<td class="oui-edge" width="10%" valign="top" style="padding-top:18px;"><img src="cid:${artworkId(name)}" alt="" width="76" style="display:block;width:100%;max-width:76px;height:auto;border:0;"></td>`;
}

function emailDocument(title: string, heading: string, content: string, showFooter = true): string {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><meta name="color-scheme" content="light"><title>${escapeHtml(title)}</title><style>
@media only screen and (max-width: 520px) {
  .oui-pick { padding:14px !important; }
  .oui-cover { width:92px !important; padding-right:11px !important; }
  .oui-cover img { width:92px !important; height:92px !important; }
  .oui-pick h2 { font-size:18px !important; }
  .oui-tile { display:block !important; width:100% !important; box-sizing:border-box !important; }
  .oui-tile-gap { display:block !important; height:14px !important; }
  .oui-itinerary { padding:16px !important; }
  .oui-edge { width:6% !important; }
  .oui-sheet-pad { padding: 24px 8px !important; }
  .oui-card-img, .oui-hero-img { max-width: 100% !important; width: 100% !important; height: auto !important; max-height: 220px !important; }
  .oui-invite-meta td { display:block !important; width:100% !important; box-sizing:border-box !important; }
  .oui-rsvp-choice { display: block !important; padding: 0 0 8px !important; }
}
</style></head>
<body style="margin:0;padding:0;font-family:${FONT};color:${TEXT};-webkit-font-smoothing:antialiased;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="padding:16px 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:760px;width:100%;font-family:${FONT};">
<tr>${emailEdge("holly")}<td class="oui-sheet-pad" valign="top" style="padding:32px 24px 28px;">
${heading ? `<div style="padding:0 0 16px;">${heading}</div>` : ""}
<div>${content}</div>
${showFooter ? renderSourceFooter() : ""}
</td>${emailEdge("pine")}</tr>
</table></td></tr></table>
</body></html>`;
}

/**
 * Formats a compact rated entry heading like `City Centre Mall (4.3/5) — Uttorayon, Matigara`
 * into a clean editorial title + muted location/rating line so drafts never look like raw dumps.
 */
function parseStructuredDraftHeading(raw: string): { title: string; rating?: string; subtitle?: string } | null {
  const m = /^(.+?)\s*\((\d(?:\.\d)?\s*(?:\/\s*5|★|stars?))\)\s*(?:[—–-]\s*(.+))?$/i.exec(raw.trim());
  if (!m) return null;
  return {
    title: m[1].trim(),
    rating: `★ ${m[2].replace(/\s*stars?$/i, "").replace(/\s+/g, "")}`,
    subtitle: m[3]?.trim() || undefined,
  };
}

function draftChunks(body:string):DraftChunk[]{
  const chunks: { title?: string; lines: string[] }[] = [{ lines: [] }];
  const FIELD_LABELS = new Set(["NOTE", "NOTES", "ADDRESS", "LOCATION", "TIME", "HOURS", "DATE", "PRICE", "COST", "BUDGET", "URL", "LINK", "TO", "CC", "FROM", "SUBJECT", "PHOTO", "IMAGE", "RATING", "PHONE"]);
  const draftLines = body.replace(/\r\n?/g, "\n").split("\n");
  const tableSeparator = /^\s*\|(?:\s*:?-{3,}:?\s*\|){3}\s*$/;
  for (const [index, line] of draftLines.entries()) {
    // Only consume table headers and dividers adjacent to an actual timed plan.
    if (tableSeparator.test(line) && parseItineraryLine(draftLines[index + 1] ?? "")) continue;
    if (line.trimStart().startsWith("|") && tableSeparator.test(draftLines[index + 1] ?? "") &&
        !parseItineraryLine(line) && parseItineraryLine(draftLines[index + 2] ?? "")) continue;
    if (/^\s*(?:#{1,6}\s+)?(?:\*\*)?(?:itinerary|schedule):?(?:\*\*)?\s*$/i.test(line)) {
      let next = index + 1;
      while (next < draftLines.length && !draftLines[next].trim()) next++;
      if (parseItineraryLine(draftLines[next] ?? "") ||
          (tableSeparator.test(draftLines[next + 1] ?? "") && parseItineraryLine(draftLines[next + 2] ?? ""))) continue;
    }
    const heading = /^\s*(?:\d+[.)]\s+|#{1,6}\s+)(\S.*)$/.exec(line) ??
      /^\s*\*\*([^*]+)\*\*\s*$/.exec(line) ??
      (/^\s*(?:rating|address|location):/i.test(draftLines[index+1]??"") && !line.includes(":")
        ? /^\s*([^-=\s].{1,100})$/.exec(line):null);
    const capsHeading = !heading && /^\s*([A-Z][A-Z0-9\s&/,'’()-]{2,48}):\s*(.*)$/.exec(line);
    if(/^\s*[-_=]{5,}\s*$/.test(line) && /(?:Address|Details|Rating):/i.test(body))continue;
    if (parseItineraryLine(line)) {
      chunks[chunks.length - 1].lines.push(line);
    } else if (heading) {
      const innerCaps = /^([A-Z][A-Z0-9\s&/,'’()-]{2,48}):\s*(.+)$/.exec(heading[1]);
      if (innerCaps && !FIELD_LABELS.has(innerCaps[1].trim())) {
        chunks.push({ title: formatEditorialHeading(innerCaps[1]), lines: [innerCaps[2].trim()] });
      } else {
        chunks.push({ title: formatEditorialHeading(heading[1]), lines: [] });
      }
    } else if (capsHeading && !FIELD_LABELS.has(capsHeading[1].trim())) {
      chunks.push({
        title: formatEditorialHeading(capsHeading[1]),
        lines: capsHeading[2]?.trim() ? [capsHeading[2].trim()] : [],
      });
    } else {
      chunks[chunks.length - 1].lines.push(line);
    }
  }
  return chunks.filter(({ title, lines }) => title || lines.some((line) => line.trim()));
}

function renderDraftChunks(body:string,remaining:ExportItem[]){
  const hasTrailingItems=remaining.length>0;
  let pickNumber=0;
  const visibleChunks=draftChunks(body);
  return visibleChunks.map((chunk,idx)=>{
    const {title}=chunk;
    const parsed=readPick(chunk,"general",remaining);
    const match=parsed ? remaining.findIndex(it=>!it.table && it.kind!=="stock" && pickKey(it.name)===pickKey(parsed.item.name)) : -1;
    const card=match>=0 ? parsed?.item : undefined;
    if(card)remaining.splice(match,1);
    const lines=card && parsed?parsed.rest:chunk.lines;
    const content: string[] = [];
    const kvRows: { label: string; value: string }[] = [];
    const scheduleRows: { time: string; title: string; detail?: string }[] = [];
    let list: string[] = [];
    const flushList = () => {
      if (list.length) content.push(`<ul style="margin:6px 0 8px;padding-left:18px;color:${BODY};">${list.join("")}</ul>`);
      list = [];
    };
    const flushKv = () => {
      if (!kvRows.length) return;
      const rows = kvRows.map((row, rIdx) => {
        const top = rIdx === 0 ? "none" : `1px solid ${HAIRLINE}`;
        return `<tr><td valign="top" style="padding:7px 12px 7px 0;font-size:12px;font-weight:600;color:${MUTED};white-space:nowrap;border-top:${top};width:110px;">${escapeHtml(row.label)}</td><td valign="top" style="padding:7px 0;font-size:13.5px;line-height:19px;color:${BODY};border-top:${top};">${inlineText(row.value)}</td></tr>`;
      });
      content.push(
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 4px;background:${SUBTLE_BG};border-radius:12px;border-collapse:collapse;"><tr><td style="padding:4px 14px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">${rows.join("")}</table></td></tr></table>`,
      );
      kvRows.length = 0;
    };
    const flushSchedule = () => {
      if (!scheduleRows.length) return;
      content.push(renderAgenda(scheduleRows));
      scheduleRows.length = 0;
    };
    const nextContent = (index: number) => {
      while (index < lines.length && !lines[index].trim()) index += 1;
      return index;
    };
    for (let li = 0; li < lines.length; li++) {
      const line = lines[li];
      const photo = /^\s*(?:[-*]\s+)?(?:\*\*)?(?:photo|image)\s*:(?:\*\*)?\s*(https\\?:\/\/\S+)\s*$/i.exec(line);
      const markdownImage = /^\s*!\[([^\]]*)\]\((https:\/\/[^\s)]+)\)\s*$/.exec(line);
      const image = safeEmailImage(photo?.[1]?.replace("\\:", ":") ?? markdownImage?.[2]);
      const timeMatch = parseItineraryLine(line);
      const kv = !timeMatch && /^\s*[-*•]\s*(?:\*\*)?([A-Za-z][A-Za-z0-9\s&/-]{1,28})(?:\*\*)?\s*:\s+(.+)$/.exec(line);
      const bullet = !timeMatch && /^\s*[-*•]\s+(\S.*)$/.exec(line);
      if (image) {
        flushSchedule();
        flushList();
        flushKv();
        content.push(`<div style="margin:4px 0 12px;">${photoHtml(image, markdownImage?.[1] || title || "Photo")}</div>`);
        continue;
      }
      if (timeMatch) {
        flushList();
        flushKv();
        let detail = timeMatch.detail;
        // Look ahead one non-empty line for a supporting description belonging to this stop.
        const nextIndex = nextContent(li + 1);
        const nextLine = lines[nextIndex];
        if (
          detail === undefined && nextLine &&
          nextLine.trim() &&
          !parseItineraryLine(nextLine) &&
          !/^\s*(?:[-*•]\s+|!\[|(?:photo|image)\s*:|bonus\b|let me know\b|hope\b|best\b|warmly\b|cheers\b)/i.test(nextLine)
        ) {
          detail = nextLine.trim();
          li = nextIndex;
        }
        scheduleRows.push({
          time: timeMatch.time,
          title: timeMatch.title,
          detail,
        });
        continue;
      }
      if (!line.trim()) {
        // Keep consecutive schedule stops inside ONE unified Itinerary card even across blank lines.
        if (scheduleRows.length && parseItineraryLine(lines[nextContent(li + 1)] ?? "")) {
          continue;
        }
        flushSchedule();
        flushKv();
        flushList();
        continue;
      }
      flushSchedule();
      if (kv) {
        flushList();
        kvRows.push({ label: kv[1].trim(), value: kv[2].trim() });
        continue;
      }
      flushKv();
      if (bullet) {
        list.push(`<li>${inlineText(bullet[1])}</li>`);
        continue;
      }
      flushList();
      content.push(`<p style="margin:0 0 9px;color:${BODY};">${inlineText(line)}</p>`);
    }
    flushSchedule();
    flushKv();
    flushList();

    const parsedHeading = title ? parseStructuredDraftHeading(title) : null;
    if(card)return recommendationHtml(card,++pickNumber,content.join(""));
    const padTop = idx === 0 ? "0" : "18px";
    const padBottom = idx === visibleChunks.length - 1 && !hasTrailingItems ? "0" : "16px";
    let headingHtml = "";
    if (parsedHeading) {
      headingHtml = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 0 6px 0;"><tr>
<td valign="baseline"><h2 style="font-size:16.5px;line-height:22px;font-weight:650;letter-spacing:-0.015em;color:${TEXT};margin:0;">${escapeHtml(parsedHeading.title)}</h2>${parsedHeading.subtitle ? `<div style="font-size:12.5px;line-height:17px;color:${MUTED};margin-top:2px;">${escapeHtml(parsedHeading.subtitle)}</div>` : ""}</td>
${parsedHeading.rating ? `<td valign="top" align="right" style="white-space:nowrap;padding-left:12px;"><span style="display:inline-block;padding:3px 9px;background:${SUBTLE_BG};border-radius:9999px;font-size:12px;font-weight:650;color:${TEXT};">${escapeHtml(parsedHeading.rating)}</span></td>` : ""}
</tr></table>`;
    } else if (title) {
      headingHtml = `<h2 style="font-size:16.5px;line-height:22px;font-weight:650;letter-spacing:-0.015em;color:${TEXT};margin:0 0 8px;">${inlineText(title)}</h2>`;
    }
    return `<div style="padding:${padTop} 0 ${padBottom};font-size:16px;line-height:1.52;letter-spacing:-.012em;color:${BODY};">${headingHtml}${content.join("")}</div>`;
  });
}

/** Shared by the MIME message, composer, and RSVP page. All dynamic text and URLs
 * go through the same escaping and protocol checks as the rest of the email. */
export function renderInvitationContent(
  body: string,
  items: readonly ExportItem[],
  agenda: readonly InvitationAgendaItem[] = [],
) {
  // Replace matching draft sections in place. Only unmentioned cards belong
  // in a separate collection after the invitation.
  const remaining = [...items];
  const rendered = renderDraftChunks(body, remaining);
  const stops = remaining.filter(item => !item.optional);
  const extras = remaining.filter(item => item.optional);
  const bodyStops = new Set(body.split(/\r?\n/).flatMap((line) => {
    const stop = parseItineraryLine(line);
    return stop ? [stop.time] : [];
  }));
  const extraAgenda = agenda.filter((item) => item.time
    ? !bodyStops.has(item.time)
    : !body.includes(item.detail ?? item.title));
  const markup = [
    ...rendered,
    renderAgenda(extraAgenda),
    renderRecommendationCollection(stops, stops.length === 1 ? "Featured stop" : `${stops.length} curated stops`),
    renderRecommendationCollection(extras, "More suggestions"),
  ].join("\n");
  return { markup, extraAgenda, remaining };
}

/**
 * Authored drafts always get one calm editorial HTML sheet (with structured
 * cards/metadata rows instead of raw text dumps). When `opts.invitation` is
 * supplied, renders the dedicated Invitation presentation mode with synchronized
 * date/time/location, optional agenda, RSVP links, and Calendar actions.
 */
export function buildDraftEmail(
  body: string,
  items: readonly ExportItem[] = [],
  opts: DraftEmailOptions = {},
): ResultsEmail {
  const selected = items;
  const invitation = opts.invitation;

  if (invitation) {
    const timing = formatEventSummary(invitation);
    const calUrl = opts.calendarUrl ?? buildGoogleCalendarUrl(invitation);
    const heroImage = safeEmailImage(invitation.heroImageUrl) ?? selected.map((i) => safeEmailImage(i.imageUrl)).find(Boolean);
    const heroHtml = renderInvitationHero({
      title: opts.subject ? headerSafe(opts.subject, 160) : invitation.title,
      hostName: invitation.hostName,
      greeting: invitation.greeting,
      heroImageUrl: heroImage,
    });
    // Patreon-inspired primary full-width dark pill button directly beneath hero.
    const primaryCalCta = safeUrl(calUrl)
      ? `<div style="margin:0 0 20px 0;"><a href="${escapeHtml(calUrl!)}" style="display:block;text-align:center;padding:14px 18px;background:${TEXT};color:#ffffff;font-size:14px;font-weight:600;letter-spacing:-0.012em;text-decoration:none;border-radius:10px;">Add to Google Calendar</a></div>`
      : "";
    const metaCells = [
      renderEventDateTime({ ...timing, fullWidth: !invitation.location }),
      renderEventLocation({ location: invitation.location }),
    ].filter(Boolean).join("");
    const metaStrip = `<table role="presentation" class="oui-invite-meta" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;background:${SUBTLE_BG};border-radius:14px;overflow:hidden;margin:0 0 18px 0;"><tr>${metaCells}</tr></table>`;
    const { markup, extraAgenda, remaining } = renderInvitationContent(body, selected, invitation.agenda);
    const rsvpHtml = invitation.rsvpEnabled
      ? renderRsvpActions({
          yesUrl: opts.rsvpYesUrl,
          noUrl: opts.rsvpNoUrl,
          rsvpNote: invitation.rsvpNote,
          previewOnly: Boolean(opts.previewRsvp && !opts.rsvpYesUrl),
        })
      : "";
    const calendarFooterNote = opts.icsAttached
      ? `<div style="margin:12px 0 0 0;font-size:12px;color:${MUTED};text-align:center;">Calendar invite (.ics) attached for Apple Calendar, Outlook &amp; Google Calendar</div>`
      : "";

    const textLines: string[] = [
      invitation.title,
      `${timing.dateLabel} · ${timing.timeLabel} (${timing.timezoneLabel})`,
    ];
    if (invitation.location) textLines.push(`Location: ${invitation.location}`);
    if (body.trim()) textLines.push("", body.trim());
    if (extraAgenda.length) {
      textLines.push("", "Plan:");
      for (const a of extraAgenda) {
        textLines.push(`- ${a.time ? `${a.time}: ` : ""}${a.title}${a.detail ? ` — ${a.detail}` : ""}`);
      }
    }
    if (remaining.length) textLines.push("", ...remaining.map(itemText));
    if (opts.rsvpYesUrl) textLines.push("", `Yes, I'll be there: ${opts.rsvpYesUrl}`);
    if (opts.rsvpNoUrl) textLines.push(`Sorry, I can't make it: ${opts.rsvpNoUrl}`);
    if (calUrl) textLines.push("", `Add to Google Calendar: ${calUrl}`);
    if (opts.icsAttached) textLines.push("Calendar invite (.ics) attached.");
    if (opts.showFooter !== false) textLines.push("", "--", FOOTER);

    return {
      subject: opts.subject ? headerSafe(opts.subject) : headerSafe(invitation.title),
      html: emailDocument(
        invitation.title,
        "",
        `${heroHtml}${primaryCalCta}${metaStrip}${markup}${rsvpHtml}${calendarFooterNote}`,
        opts.showFooter,
      ),
      text: textLines.join("\n"),
    };
  }

  const remaining=draftPicks(body,opts.subject||"",selected);
  const hasPicks=remaining.length>0;
  const rendered = renderDraftChunks(body,remaining);
  const title = opts.subject ? headerSafe(opts.subject) : "Email draft";
  const headingHtml =
    hasPicks && opts.subject
      ? `<h1 style="margin:0;font-size:24px;line-height:30px;font-weight:700;letter-spacing:-0.028em;color:${TEXT};">${escapeHtml(headerSafe(opts.subject, 160))}</h1>`
      : "";
  const itemsMarkup = renderRecommendationCollection(remaining, remaining.length > 1 && remaining.every(item => item.mapsUrl) ? `${remaining.length} curated picks` : undefined);
  return {
    subject: opts.subject ? headerSafe(opts.subject) : "",
    html: emailDocument(title, headingHtml, `${rendered.join("\n")}${itemsMarkup}`, opts.showFooter),
    text: [body, ...remaining.map(itemText)].filter(Boolean).join("\n\n"),
  };
}

/** Builds the export email. Throws ExportEmailError when there is nothing to export. */
export function buildResultsEmail(items: ExportItem[], opts: ResultsEmailOptions): ResultsEmail {
  if (!items.length) throw new ExportEmailError("No exportable results: the selection has no places or products.");
  const title = headerSafe(opts.title || "Results", 200) || "Results";
  const subject = headerSafe(opts.subject ?? `${title} — from OpenUI Companion`);
  const intro = opts.intro?.trim();
  const from = opts.from ? headerSafe(opts.from, 200) : "";

  const head: string[] = [
    `<h1 style="margin:0 0 8px 0;font-size:30px;line-height:35px;font-weight:700;letter-spacing:-.04em;color:${TEXT};">${escapeHtml(title)}</h1>`,
  ];
  if (items.length===1 && items[0].kind==="score") {
    const score=items[0];
    const fields=[score.subtitle,score.summary,intro].filter((value):value is string=>!!value);
    const image=chartHtml(score);
    const body=fields.map(line=>'<p style="margin:10px 0;font-size:16px;line-height:1.5;">'+escapeHtml(line).replace(/\r?\n/g,"<br>")+'</p>').join("");
    const caption="Full score attached as a PDF";
    return {subject,html:emailDocument(title,image,head.join("")+body+'<p style="border-top:1px solid #dee4ec;padding-top:16px;font-size:14px;color:#53647b;">'+caption+'</p>'),text:[title,...fields,caption,"--",FOOTER].join("\n\n")};
  }
  const metaParts = [from ? `From ${from}` : "", `${items.length} ${items.length === 1 ? "item" : "items"}`].filter(Boolean);
  head.push(`<div style="font-size:13px;line-height:18px;color:${MUTED};margin:0${intro ? " 0 12px 0" : ""};">${escapeHtml(metaParts.join(" · "))}</div>`);
  if (intro) head.push(`<p style="margin:0;font-size:15px;line-height:23px;color:${BODY};">${escapeHtml(intro).replace(/\r?\n/g, "<br>")}</p>`);

  const html = emailDocument(title, head.join(""), renderRecommendationCollection(items), true);

  const textParts = [title];
  if (from) textParts.push(`From ${from}`);
  if (intro) textParts.push(intro);
  textParts.push(items.map(itemText).join("\n\n"), "--", FOOTER);
  const text = textParts.join("\n\n");

  return { subject, html, text };
}

export function safeEmailImage(value: unknown): string | undefined {
  const safe = safeUrl(typeof value==="string"?value.replace(/&amp;|\\&/g,"&"):value);
  if (!safe || safe.length > 2000) return undefined;
  const url = new URL(safe);
  const host = url.hostname.replace(/\.$/, "");
  // Email photos are public HTTPS assets. Keep localhost, address literals,
  // local DNS names and vector placeholders out of the draft.
  if (url.port || !/^[a-z\d.-]+\.[a-z]{2,}$/i.test(host) ||
      /(?:^|\.)(?:localhost|local|internal|lan|home|test|onion)$/i.test(host) ||
      /\.(?:svgz?|ico|avif|bmp|tiff?)$/i.test(url.pathname)) return undefined;
  return safe;
}

/** Probe supported image references on the client. Failed photos don't affect other cards. */
export async function resolveEmailPhotos(
  items: ExportItem[],
  probe: (url: string) => Promise<boolean>,
): Promise<ExportItem[]> {
  const resolved: ExportItem[] = [];
  const checks = new Map<string, Promise<boolean>>();
  for (let i = 0; i < items.length; i += 6) {
    const batch = items.slice(i, i + 6);
    resolved.push(...await Promise.all(batch.map(async (item) => {
      const imageUrl = safeEmailImage(item.imageUrl);
      if (!imageUrl) return { ...item, imageUrl: undefined };
      const check = checks.get(imageUrl) ?? Promise.resolve().then(() => probe(imageUrl)).catch(() => false);
      checks.set(imageUrl, check);
      return { ...item, imageUrl: await check ? imageUrl : undefined };
    })));
  }
  return resolved;
}

export function probeEmailPhoto(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const image = new Image();
    const stop = (ok: boolean) => {
      clearTimeout(timeout);
      image.onload = null;
      image.onerror = null;
      if (!ok) image.removeAttribute("src");
      resolve(ok);
    };
    const timeout = setTimeout(() => stop(false), 2800);
    image.onload = () => stop(image.naturalWidth > 0);
    image.onerror = () => stop(false);
    image.referrerPolicy = "no-referrer";
    image.src = url;
  });
}

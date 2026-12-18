// Results export email builder (Requirement 16.14). Pure and client-safe.
// Parses DecisionCard / ReviewRankCard items out of an OpenUI Lang program
// and renders an email-client-safe HTML message with a text alternative.

import { createParser } from "@openuidev/lang-core";
import { computeChart, computeKpis, computeTable, type DataChartSpec, type DataTableSpec, type KpiMetricSpec } from "../documents/chart-spec.ts";
import type { StoredDoc } from "../documents/doc-store.ts";
import type { EmailResultTarget } from "./action-intent.ts";

export type ExportSourceLink = { label: string; url: string };

export type ExportItem = {
  name: string;
  subtitle?: string;
  /** The item's address, else the card's location (used for calendar notes). */
  address?: string;
  rating?: string;
  priceRange?: string;
  summary?: string;
  imageUrl?: string;
  sourceUrls: ExportSourceLink[];
  mapsUrl?: string;
  details?: string[];
  table?: { headings: string[]; rows: string[][] };
};

export type ResultsEmail = { subject: string; html: string; text: string };

export type ResultsEmailOptions = { title: string; subject?: string; intro?: string; from?: string };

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
  const image = safeUrl(raw.imageUrl);
  if (image) item.imageUrl = image;
  if (rich) {
    const values = [raw.highlights, raw.peopleLove].flatMap((value) =>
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

type EmailExtraction = { target?: EmailResultTarget; getDocument?: (id: string) => StoredDoc | undefined };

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
    if (rows.length) addItem(out, title, { summary, table: { headings, rows: rows.slice(0, 40) } });
  } else if (type === "DataTable") {
    const table = computeTable(doc, props as DataTableSpec);
    const rows = table.rows.slice(0, 40).map((row) => [String(row.row), ...table.columns.map((col) => scalar(row.cells[col]) ?? "")]);
    if (rows.length) addItem(out, title, { summary, table: { headings: ["Source row", ...table.columns], rows } });
  } else {
    const { values } = computeKpis(doc, records(props.metrics) as unknown as KpiMetricSpec[]);
    if (values.length) addItem(out, title, { summary, table: { headings: ["Metric", "Value"], rows: values.map((value) => [value.label, Number.isFinite(value.value) ? String(value.value) : "Unavailable"]) } });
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
      collectDocument(type, props, out, options);
      return true;
    case "EntityDeepDiveCard": {
      const sources = records(props.sources).flatMap((source) => {
        const url = safeUrl(source.url);
        return url ? [{ label: str(source.title) ?? hostname(url), url }] : [];
      });
      addItem(out, props.title, { subtitle: str(props.subtitle), summary: str(props.summary), imageUrl: safeUrl(props.heroImageUrl), sourceUrls: sources });
      for (const stat of records(props.stats)) {
        addItem(out, stat.label, { subtitle: str(stat.value), summary: str(stat.sublabel) });
      }
      for (const highlight of records(props.visualHighlights)) {
        addItem(out, highlight.title, { summary: str(highlight.caption), imageUrl: safeUrl(highlight.imageUrl) });
      }
      for (const item of records(props.items)) {
        addItem(out, item.name, { subtitle: str(item.group), summary: str(item.roleOrSubtitle), imageUrl: safeUrl(item.imageUrl) });
      }
      addItem(out, props.calloutTitle, { summary: str(props.calloutBody) });
      return true;
    }
    case "Table": {
      const columns = Array.isArray(props.columns) ? props.columns : [];
      const rows = Array.isArray(props.rows) ? props.rows : [];
      for (const [index, row] of rows.entries()) {
        if (!Array.isArray(row)) continue;
        const cells = row.flatMap((cell, column) => {
          const value = scalar(cell);
          return value === undefined ? [] : [`${str(columns[column]) ?? `Column ${column + 1}`}: ${value}`];
        });
        if (cells.length) addItem(out, `Row ${index + 1}`, { summary: cells.join(" · ") });
      }
      return true;
    }
    case "Chart":
      for (const [index, row] of records(props.data).entries()) {
        const x = str(props.x);
        const metrics = Object.entries(row).filter(([key]) => key !== x);
        addItem(out, (x && scalar(row[x])) || `Data point ${index + 1}`, {
          summary: metrics.map(([key, value]) => `${key}: ${scalar(value) ?? ""}`).join(" · "),
        });
      }
      return true;
    case "CalendarPlan":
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
            if (options && (domain === "movie" || domain === "product")) delete item.mapsUrl;
            out.push(item);
          }
        }
      }
      if (options) {
        for (const extra of records(props.otherRecommendations)) {
          const score = num(extra.rating);
          addItem(out, extra.name, { subtitle: str(extra.tag), summary: str(extra.note), rating: score === undefined ? undefined : String(score) });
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
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const TEXT = "#18181b";
const MUTED = "#6b6b70";
const LINK = "#007aff";
const BORDER = "#e4e4e7";

function link(url: string, label: string): string {
  const safe = safeUrl(url, ["https:", "mailto:"]);
  if (!safe) return escapeHtml(label);
  return `<a href="${escapeHtml(safe)}" style="color:${LINK};text-decoration:none;">${escapeHtml(label)}</a>`;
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

function photoHtml(url: string, alt: string): string {
  return `<img src="${escapeHtml(url)}" alt="${escapeHtml(alt)}" width="320" style="display:block;width:100%;max-width:320px;height:auto;border:0;border-radius:14px;">`;
}
function itemHtml(item: ExportItem): string {
  const rows: string[] = [];
  const imageUrl = safeEmailImage(item.imageUrl);
  if (imageUrl) {
    rows.push(
      `<tr><td style="padding:14px 18px 0;">${photoHtml(imageUrl, item.name)}</td></tr>`,
    );
  }
  const body: string[] = [
    `<div style="font-size:17px;line-height:24px;font-weight:600;color:${TEXT};">${escapeHtml(item.name)}</div>`,
  ];
  if (item.subtitle) {
    body.push(`<div style="font-size:14px;line-height:20px;color:${MUTED};margin-top:2px;">${escapeHtml(item.subtitle)}</div>`);
  }
  const meta = [item.rating ? `Rating: ${item.rating}` : "", item.priceRange ?? ""].filter(Boolean);
  if (meta.length) {
    body.push(`<div style="font-size:14px;line-height:20px;color:${TEXT};margin-top:6px;">${escapeHtml(meta.join(" · "))}</div>`);
  }
  if (item.summary) {
    body.push(`<div style="font-size:14px;line-height:21px;color:${TEXT};margin-top:8px;">${escapeHtml(item.summary)}</div>`);
  }
  if (item.details?.length) {
    body.push(`<ul style="margin:8px 0 0;padding-left:20px;font-size:14px;line-height:21px;color:${TEXT};">${item.details.map((detail) => `<li>${escapeHtml(detail)}</li>`).join("")}</ul>`);
  }
  if (item.table) {
    const cell = (tag: "th" | "td", value: string) => `<${tag}${tag === "th" ? ' scope="col"' : ""} style="padding:6px;text-align:left;overflow-wrap:anywhere;border-bottom:1px solid ${BORDER};">${escapeHtml(truncate(value, 160))}</${tag}>`;
    body.push(`<table width="100%" style="margin-top:8px;border-collapse:collapse;table-layout:fixed;font-size:13px;"><thead><tr>${item.table.headings.map((value) => cell("th", value)).join("")}</tr></thead><tbody>${item.table.rows.map((row) => `<tr>${row.map((value) => cell("td", value)).join("")}</tr>`).join("")}</tbody></table>`);
  }
  const links: string[] = [];
  if (item.mapsUrl) links.push(link(item.mapsUrl, "Open in Maps"));
  for (const s of item.sourceUrls) {
    const host = hostname(s.url);
    const label = host && host !== s.label ? `${s.label} (${host})` : s.label;
    links.push(link(s.url, label));
  }
  if (links.length) {
    body.push(`<div style="font-size:14px;line-height:22px;margin-top:10px;">${links.join(` <span style="color:${MUTED};">·</span> `)}</div>`);
  }
  rows.push(`<tr><td style="padding:16px 18px;">${body.join("")}</td></tr>`);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;background:#ffffff;border:1px solid ${BORDER};border-radius:12px;margin:0 0 16px 0;">${rows.join("")}</table>`;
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

function emailDocument(title: string, heading: string, content: string, showFooter = false): string {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><meta name="color-scheme" content="light"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:${FONT};color:${TEXT};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f4f5;"><tr><td align="center" style="padding:18px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;font-family:${FONT};">
${heading ? `<tr><td style="padding:0 0 8px 0;">${heading}</td></tr>` : ""}
<tr><td>${content}</td></tr>
${showFooter ? `<tr><td style="padding:8px 4px 0 4px;font-size:12px;line-height:18px;color:${MUTED};">${escapeHtml(FOOTER)}</td></tr>` : ""}
</table></td></tr></table>
</body></html>`;
}

/** Authored drafts always get HTML and retain the original plain-text alternative. */
export function buildDraftEmail(body: string, items: readonly ExportItem[] = []): ResultsEmail {
  const chunks: { title?: string; lines: string[] }[] = [{ lines: [] }];
  for (const line of body.replace(/\r\n?/g, "\n").split("\n")) {
    const heading = /^\s*(?:\d{1,2}[.)]\s+|#{1,6}\s+)(\S.*)$/.exec(line);
    if (heading) chunks.push({ title: heading[1], lines: [] });
    else chunks[chunks.length - 1].lines.push(line);
  }
  const rendered = chunks.filter(({ title, lines }) => title || lines.some((line) => line.trim())).map(({ title, lines }) => {
    const content: string[] = [];
    let list: string[] = [];
    const flush = () => {
      if (list.length) content.push(`<ul style="margin:0 0 10px;padding-left:20px;">${list.join("")}</ul>`);
      list = [];
    };
    for (const line of lines) {
      const photo = /^\s*(?:[-*]\s+)?(?:\*\*)?(?:photo|image)\s*:(?:\*\*)?\s*(https\\?:\/\/\S+)\s*$/i.exec(line);
      const markdownImage = /^\s*!\[([^\]]*)\]\((https:\/\/[^\s)]+)\)\s*$/.exec(line);
      const image = safeEmailImage(photo?.[1]?.replace("\\:", ":") ?? markdownImage?.[2]);
      const bullet = /^\s*[-*•]\s+(\S.*)$/.exec(line);
      if (!image && bullet) {
        list.push(`<li>${inlineText(bullet[1])}</li>`);
        continue;
      }
      flush();
      if (image) content.unshift(`<div style="margin:0 0 10px;">${photoHtml(image, markdownImage?.[1] || title || "Photo")}</div>`);
      else if (line.trim()) content.push(`<div>${inlineText(line)}</div>`);
      else if (content.length) content.push("<br>");
    }
    flush();
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#fff;border:1px solid ${BORDER};border-radius:14px;margin:0 0 12px;"><tr><td style="padding:16px 18px;font-size:14px;line-height:1.6;">${title ? `<h2 style="font-size:16px;margin:0 0 8px;">${inlineText(title)}</h2>` : ""}${content.join("")}</td></tr></table>`;
  });
  const selected = items.slice(0, 24);
  return {
    subject: "",
    html: emailDocument("Email draft", "", [...rendered, ...selected.map(itemHtml)].join("\n")),
    text: [body, ...selected.map(itemText)].filter(Boolean).join("\n\n"),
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
    `<h1 style="margin:0 0 8px 0;font-size:22px;line-height:28px;font-weight:700;color:${TEXT};">${escapeHtml(title)}</h1>`,
  ];
  if (from) head.push(`<div style="font-size:13px;line-height:18px;color:${MUTED};margin:0 0 8px 0;">From ${escapeHtml(from)}</div>`);
  if (intro) head.push(`<p style="margin:0 0 16px 0;font-size:15px;line-height:22px;color:${TEXT};">${escapeHtml(intro).replace(/\r?\n/g, "<br>")}</p>`);

  const html = emailDocument(title, head.join(""), items.map(itemHtml).join("\n"), true);

  const textParts = [title];
  if (from) textParts.push(`From ${from}`);
  if (intro) textParts.push(intro);
  textParts.push(items.map(itemText).join("\n\n"), "--", FOOTER);
  const text = textParts.join("\n\n");

  return { subject, html, text };
}

export function safeEmailImage(value: unknown): string | undefined {
  const safe = safeUrl(value);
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

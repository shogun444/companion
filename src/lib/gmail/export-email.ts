// Results export email builder (Requirement 16.14). Pure and client-safe.
// Parses DecisionCard / ReviewRankCard items out of an OpenUI Lang program
// and renders an email-client-safe HTML message with a text alternative.

import { createParser } from "@openuidev/lang-core";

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

function toItem(raw: Rec, cardLocation: string | undefined): ExportItem | null {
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

  const item: ExportItem = { name, sourceUrls, mapsUrl };
  const placeAddress = address ?? cardLocation;
  if (placeAddress) item.address = placeAddress;
  if (subtitleParts.length) item.subtitle = subtitleParts.join(" · ");
  if (rating) item.rating = rating;
  const price = str(raw.priceRange) ?? str(raw.ticketPriceRange);
  if (price) item.priceRange = price;
  if (summaryRaw) item.summary = truncate(summaryRaw, SUMMARY_MAX);
  const image = safeUrl(raw.imageUrl);
  if (image) item.imageUrl = image;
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

function collectStructured(type: string, props: Rec, out: ExportItem[]): boolean {
  switch (type) {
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

function collect(node: unknown, out: ExportItem[], rich = false, depth = 0): void {
  if (depth > 64 || node === null || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const child of node) collect(child, out, rich, depth + 1);
    return;
  }
  const rec = node as Rec;
  const props = isRec(rec.props) ? rec.props : undefined;
  if (typeof rec.typeName === "string" && props) {
    if (EXPORT_COMPONENTS.has(rec.typeName)) {
      const location = str(props.location);
      if (Array.isArray(props.items)) {
        for (const raw of props.items) {
          if (!isRec(raw)) continue;
          const item = toItem(raw, location);
          if (item) {
            if (rich && props.domain === "movie") delete item.mapsUrl;
            out.push(item);
          }
        }
      }
      if (rich) {
        for (const extra of records(props.otherRecommendations)) {
          const score = num(extra.rating);
          addItem(out, extra.name, { subtitle: str(extra.tag), summary: str(extra.note), rating: score === undefined ? undefined : String(score) });
        }
      }
      return;
    }
    if (!rich || !collectStructured(rec.typeName, props, out)) collect(Object.values(props), out, rich, depth + 1);
    return;
  }
  collect(Object.values(rec), out, rich, depth + 1);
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

export function extractEmailItems(program: string, schema: ParserSchema): ExportItem[] {
  const parser = createParser(withDecisionCardAlias(schema), "root");
  const out: ExportItem[] = [];
  collect(parser.parse(program).root, out, true);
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

function itemHtml(item: ExportItem): string {
  const rows: string[] = [];
  if (item.imageUrl) {
    rows.push(
      `<tr><td style="padding:0;"><img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.name)}" width="600" style="display:block;width:100%;max-width:100%;height:auto;border:0;border-radius:12px 12px 0 0;"></td></tr>`,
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
  if (item.imageUrl) lines.push(`   Image: ${item.imageUrl}`);
  if (item.mapsUrl) lines.push(`   Open in Maps: ${item.mapsUrl}`);
  for (const s of item.sourceUrls) lines.push(`   ${s.label}: ${s.url}`);
  return lines.join("\n");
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

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:${FONT};color:${TEXT};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f4f5;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;font-family:${FONT};">
<tr><td style="padding:0 0 8px 0;">${head.join("")}</td></tr>
<tr><td>${items.map(itemHtml).join("\n")}</td></tr>
<tr><td style="padding:8px 4px 0 4px;font-size:12px;line-height:18px;color:${MUTED};">${escapeHtml(FOOTER)}</td></tr>
</table></td></tr></table>
</body></html>`;

  const textParts = [title];
  if (from) textParts.push(`From ${from}`);
  if (intro) textParts.push(intro);
  textParts.push(items.map(itemText).join("\n\n"), "--", FOOTER);
  const text = textParts.join("\n\n");

  return { subject, html, text };
}

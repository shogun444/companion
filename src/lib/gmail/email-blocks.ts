// Safe structured email view. Converts untrusted email HTML (or plain text)
// into a small block list that the client renders with React elements only.
// Email HTML is never passed through to the browser.
//
// Pure module: relative imports, no `server-only`, no `@/`, so Node's native
// type stripping can load it in tests. Only server code imports it. Every
// exported function treats its input as untrusted and never throws.

import { parseDocument } from "htmlparser2";
import { htmlToText } from "./mime.ts";

export interface Run {
  text: string;
  href?: string;
  title?: string;
  warnHost?: string;
  bold?: boolean;
}

/** One card in a structured item list (for example a job in a job-alert email). */
export interface JobItem {
  title: string;
  subtitle?: string;
  meta?: string;
  href: string;
  actionLabel: "View job";
}

export type EmailBlock =
  | { t: "h"; level: 1 | 2 | 3; runs: Run[] }
  | { t: "p"; runs: Run[] }
  | { t: "list"; ordered: boolean; items: Run[][] }
  | { t: "btn"; text: string; href: string; host: string }
  | { t: "img"; src: string; alt: string }
  | { t: "items"; kind: "jobs"; items: JobItem[] }
  | { t: "hr" };

export interface EmailView {
  blocks: EmailBlock[];
  footerStart: number | null;
  imageCount: number;
  truncated: boolean;
}

export const MAX_BLOCKS = 500;
export const MAX_TEXT_CHARS = 60_000;
export const MAX_LABEL_CHARS = 40;
const MAX_ALT_CHARS = 200;
const MAX_BUTTON_TEXT = 40;
const MAX_DEPTH = 200;

const ZERO_WIDTH = /[\u200B-\u200D\uFEFF\u034F\u00AD\u2060]/g;
const SAFE_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

const FOOTER_PATTERN =
  /unsubscribe|privacy policy|you (are )?receiv(ed|ing) this|manage (your )?(email )?preferences|update your preferences|©|\(c\) \d{4}|all rights reserved/i;

// ---------------------------------------------------------------- links ----

/** Returns the href unchanged when it is an absolute http, https, or mailto URL; else null. */
export function safeHref(raw: unknown): string | null {
  try {
    if (typeof raw !== "string") return null;
    let href = raw.trim();
    if (href === "" || href.length > 8_192) return null;
    if (href.startsWith("//")) href = `https:${href}`;
    const url = new URL(href);
    if (!SAFE_PROTOCOLS.has(url.protocol)) return null;
    if (url.protocol !== "mailto:" && url.hostname === "") return null;
    return href;
  } catch {
    return null;
  }
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function clip(text: string, max: number): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  return chars.slice(0, max - 1).join("") + "…";
}

function displayHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, "");
}

/** A short, display-only label for a URL. Never used as the actual href. */
export function compactUrl(href: string): string {
  try {
    const url = new URL(href);
    if (url.protocol === "mailto:") {
      return clip(safeDecode(url.pathname), MAX_LABEL_CHARS);
    }
    const host = displayHost(url.hostname);
    const segments = url.pathname.split("/").filter(Boolean);
    const first = segments.length > 0 ? safeDecode(segments[0]) : "";
    const more = segments.length > 1 || url.search !== "" || url.hash !== "";
    const label = host + (first ? `/${first}` : "") + (more ? "…" : "");
    return clip(label, MAX_LABEL_CHARS);
  } catch {
    return clip(String(href), MAX_LABEL_CHARS);
  }
}

function collapse(text: string): string {
  return text.replace(ZERO_WIDTH, "").replace(/\s+/g, " ").trim();
}

const BARE_DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(\/\S*)?$/i;

function isUrlLike(text: string): boolean {
  if (/^(https?:\/\/|www\.)/i.test(text)) return true;
  return !/\s/.test(text) && !text.includes("@") && BARE_DOMAIN.test(text);
}

function hostOfText(text: string): string | null {
  try {
    const withScheme = /^https?:\/\//i.test(text) ? text : `https://${text}`;
    const host = new URL(withScheme).hostname;
    return host ? displayHost(host) : null;
  } catch {
    return null;
  }
}

function registrable(host: string): string {
  return host.split(".").filter(Boolean).slice(-2).join(".");
}

/** Label, full-URL title, and an optional warning host for one link. */
export function linkLabel(
  text: string,
  href: string,
): { label: string; title: string; warnHost?: string } {
  const clean = collapse(typeof text === "string" ? text : "");
  const result: { label: string; title: string; warnHost?: string } = {
    label: clean,
    title: href,
  };
  if (clean === "" || isUrlLike(clean)) result.label = compactUrl(href);
  if (clean !== "" && isUrlLike(clean)) {
    try {
      const url = new URL(href);
      if (url.protocol !== "mailto:") {
        const hrefHost = displayHost(url.hostname);
        const textHost = hostOfText(clean);
        if (textHost && registrable(textHost) !== registrable(hrefHost)) {
          result.warnHost = hrefHost;
        }
      }
    } catch {
      // No warning for an unparsable href; safeHref already vetted it.
    }
  }
  return result;
}

function hrefHost(href: string): string {
  try {
    const url = new URL(href);
    if (url.protocol === "mailto:") return compactUrl(href);
    return displayHost(url.hostname);
  } catch {
    return "";
  }
}

// ----------------------------------------------------------- run helpers ----

function sameAttrs(a: Run, b: Run): boolean {
  return (
    a.href === b.href &&
    a.title === b.title &&
    a.warnHost === b.warnHost &&
    Boolean(a.bold) === Boolean(b.bold)
  );
}

/** Trims paragraph edges and spaces around newlines, merges equal runs, drops empties. */
function tidyRuns(runs: Run[]): Run[] {
  const merged: Run[] = [];
  for (const run of runs) {
    const last = merged[merged.length - 1];
    if (last && sameAttrs(last, run) && !run.href) {
      last.text += run.text;
    } else {
      merged.push({ ...run });
    }
  }
  for (const run of merged) {
    if (!run.href) run.text = run.text.replace(/ *\n */g, "\n").replace(/ {2,}/g, " ");
  }
  // Trim leading whitespace.
  while (merged.length > 0 && !merged[0].href) {
    merged[0].text = merged[0].text.replace(/^\s+/, "");
    if (merged[0].text === "") merged.shift();
    else break;
  }
  while (merged.length > 0 && !merged[merged.length - 1].href) {
    const last = merged[merged.length - 1];
    last.text = last.text.replace(/\s+$/, "");
    if (last.text === "") merged.pop();
    else break;
  }
  const out = merged.filter((run) => run.text !== "");
  // Merge again where trimming made neighbours equal.
  const final: Run[] = [];
  for (const run of out) {
    const last = final[final.length - 1];
    if (last && !last.href && !run.href && sameAttrs(last, run)) last.text += run.text;
    else final.push(run);
  }
  return final;
}

function runsText(runs: Run[]): string {
  return runs.map((run) => run.text).join("");
}

function blockText(block: EmailBlock): string {
  switch (block.t) {
    case "h":
    case "p":
      return runsText(block.runs);
    case "list":
      return block.items.map(runsText).join("\n");
    case "btn":
      return block.text;
    case "img":
      return block.alt;
    case "items":
      return block.items
        .map((item) => [item.title, item.subtitle, item.meta].filter(Boolean).join("\n"))
        .join("\n");
    default:
      return "";
  }
}

// ------------------------------------------------------------ job cards ----

const MAX_CARD_LINE = 120;
const JOB_PATH = /\/jobs\/view\/\d+/;
const JOB_PATH_LOOSE = /\/jobs\/view\//;

function jobKey(href: string): string {
  try {
    const url = new URL(href);
    return displayHost(url.hostname) + url.pathname.replace(/\/+$/, "");
  } catch {
    return href;
  }
}

function pathMatches(href: string, pattern: RegExp): boolean {
  try {
    return pattern.test(new URL(href).pathname);
  } catch {
    return false;
  }
}

/** Merges entries with the same job path, filling missing fields from later duplicates. */
function dedupeJobs(items: JobItem[]): JobItem[] {
  const byKey = new Map<string, JobItem>();
  for (const item of items) {
    const key = jobKey(item.href);
    const seen = byKey.get(key);
    if (!seen) {
      byKey.set(key, { ...item });
      continue;
    }
    if (!seen.title && item.title) seen.title = item.title;
    if (!seen.subtitle && item.subtitle) seen.subtitle = item.subtitle;
    if (!seen.meta && item.meta) seen.meta = item.meta;
  }
  return [...byKey.values()].filter((item) => item.title !== "");
}

function makeJob(href: string, texts: string[]): JobItem {
  const item: JobItem = { title: texts[0] ?? "", href, actionLabel: "View job" };
  if (texts[1]) item.subtitle = texts[1];
  if (texts.length > 2) item.meta = texts.slice(2).join(" · ");
  return item;
}

function isShortPlain(text: string): boolean {
  return text !== "" && text.length <= MAX_CARD_LINE && !/https?:\/\/|www\./i.test(text);
}

/** Title link of an HTML job card: a button, or a paragraph holding only one job link. */
function htmlJobLink(block: EmailBlock): { title: string; href: string } | null {
  let title: string;
  let href: string;
  if (block.t === "btn") {
    title = block.text;
    href = block.href;
  } else if (block.t === "p" || block.t === "h") {
    const links = block.runs.filter((run) => run.href);
    const rest = block.runs.filter((run) => !run.href && run.text.trim() !== "");
    if (links.length !== 1 || rest.length > 0) return null;
    title = links[0].text;
    href = links[0].href ?? "";
  } else {
    return null;
  }
  if (!pathMatches(href, JOB_PATH)) return null;
  // A compact URL label means the link had no descriptive text.
  if (title === compactUrl(href)) title = "";
  return { title: collapse(title), href };
}

function plainParagraph(block: EmailBlock | undefined): string | null {
  if (!block || block.t !== "p" || block.runs.some((run) => run.href)) return null;
  const text = collapse(runsText(block.runs));
  return isShortPlain(text) ? text : null;
}

function htmlCard(blocks: EmailBlock[], i: number): { item: JobItem; end: number } | null {
  const link = i < blocks.length ? htmlJobLink(blocks[i]) : null;
  if (!link) return null;
  const texts = [link.title];
  let end = i + 1;
  while (texts.length < 3) {
    const text = plainParagraph(blocks[end]);
    if (text === null) break;
    texts.push(text);
    end += 1;
  }
  // An empty title is filled from a duplicate card during dedupe, or dropped.
  return { item: makeJob(link.href, texts), end };
}

/** Collapses runs of two or more HTML job cards into one `items` block. */
function collapseHtmlJobs(blocks: EmailBlock[]): EmailBlock[] {
  const out: EmailBlock[] = [];
  let i = 0;
  while (i < blocks.length) {
    const first = htmlCard(blocks, i);
    if (!first) {
      out.push(blocks[i]);
      i += 1;
      continue;
    }
    const group = [first.item];
    let end = first.end;
    for (;;) {
      let k = end;
      while (k < blocks.length && (blocks[k].t === "img" || blocks[k].t === "hr")) k += 1;
      const next = htmlCard(blocks, k);
      if (!next) break;
      group.push(next.item);
      end = next.end;
    }
    const items = dedupeJobs(group);
    if (items.length < 2) {
      out.push(blocks[i]);
      i += 1;
      continue;
    }
    // The first card's logo sits just before its title link.
    if (out.length > 0 && out[out.length - 1].t === "img") out.pop();
    out.push({ t: "items", kind: "jobs", items });
    i = end;
  }
  return out;
}

const VIEW_LINE = /^View (?:job|role|posting|listing)\s*:?\s*<?(https?:\/\/\S+?)>?$/i;
const BARE_URL_LINE = /^<?(https?:\/\/\S+?)>?$/i;
const RULE_LINE = /^\s*(?:-{3,}|_{3,})\s*$/;

/** A plain-text job card: 2–4 short lines, then "View job: <url>" or a bare job URL. */
function textJob(lines: string[]): JobItem | null {
  const clean = lines.map(collapse).filter((line) => line !== "");
  if (clean.length < 3 || clean.length > 5) return null;
  const last = clean[clean.length - 1];
  let url: string | null = null;
  const view = VIEW_LINE.exec(last);
  if (view) {
    url = view[1];
  } else {
    const bare = BARE_URL_LINE.exec(last);
    if (bare && pathMatches(bare[1], JOB_PATH_LOOSE)) url = bare[1];
  }
  const href = url ? safeHref(url) : null;
  if (!href) return null;
  const texts = clean.slice(0, -1);
  if (!texts.every(isShortPlain)) return null;
  return makeJob(href, texts);
}

function clipRuns(runs: Run[], max: number): Run[] {
  const out: Run[] = [];
  let left = max;
  for (const run of runs) {
    if (left <= 0) break;
    if (run.text.length <= left) {
      out.push(run);
      left -= run.text.length;
    } else {
      out.push({ ...run, text: run.text.slice(0, left) + "…" });
      left = 0;
    }
  }
  return out;
}

// --------------------------------------------------------- view builder ----

class ViewBuilder {
  blocks: EmailBlock[] = [];
  imageCount = 0;
  truncated = false;
  private chars = 0;

  get stopped(): boolean {
    return this.truncated;
  }

  push(block: EmailBlock): void {
    if (this.truncated) return;
    if (this.blocks.length >= MAX_BLOCKS) {
      this.truncated = true;
      return;
    }
    const length = blockText(block).length;
    if (this.chars + length > MAX_TEXT_CHARS) {
      const left = MAX_TEXT_CHARS - this.chars;
      if ((block.t === "p" || block.t === "h") && left > 0) {
        this.blocks.push({ ...block, runs: clipRuns(block.runs, left) });
      }
      this.chars = MAX_TEXT_CHARS;
      this.truncated = true;
      return;
    }
    this.chars += length;
    this.blocks.push(block);
    if (block.t === "img") this.imageCount += 1;
  }

  finish(): EmailView {
    return finalizeView(this.blocks, this.truncated, this.imageCount);
  }
}

function finalizeView(blocks: EmailBlock[], truncated: boolean, imageCount: number): EmailView {
  return { blocks, footerStart: findFooterStart(blocks), imageCount, truncated };
}

function findFooterStart(blocks: EmailBlock[]): number | null {
  const start = Math.floor(blocks.length * 0.6);
  for (let i = start; i < blocks.length; i += 1) {
    if (FOOTER_PATTERN.test(blockText(blocks[i]))) return i;
  }
  return null;
}

// ------------------------------------------------------------ HTML walk ----

interface DNode {
  type: string;
  name?: string;
  attribs?: Record<string, string>;
  children?: DNode[];
  data?: string;
  parent?: DNode | null;
}

const DROP_TAGS = new Set([
  "script", "style", "head", "title", "meta", "link", "iframe", "frame",
  "frameset", "object", "embed", "applet", "form", "input", "select",
  "textarea", "option", "svg", "math", "noscript", "template", "canvas",
  "video", "audio", "source", "track", "base", "param",
]);

const BLOCK_TAGS = new Set([
  "p", "div", "td", "th", "tr", "li", "h1", "h2", "h3", "h4", "h5", "h6",
  "blockquote", "section", "article", "header", "footer", "main", "aside",
  "nav", "table", "tbody", "thead", "tfoot", "center", "pre", "address",
  "dl", "dt", "dd", "figure", "figcaption", "body", "html", "ul", "ol",
]);

function isHidden(node: DNode): boolean {
  const attribs = node.attribs ?? {};
  if ("hidden" in attribs) return true;
  const style = attribs.style ?? "";
  return (
    /display\s*:\s*none/i.test(style) ||
    /visibility\s*:\s*hidden/i.test(style) ||
    /mso-hide\s*:\s*all/i.test(style)
  );
}

function isDropped(node: DNode): boolean {
  if (node.type === "script" || node.type === "style") return true;
  if (node.type !== "tag") return false;
  return DROP_TAGS.has(node.name ?? "") || isHidden(node);
}

/** Visible text of a subtree, stopping early once `limit` characters are collected. */
function textOf(node: DNode, limit: number): string {
  let out = "";
  const visit = (n: DNode, depth: number): void => {
    if (out.length > limit || depth > MAX_DEPTH) return;
    if (n.type === "text") {
      out += n.data ?? "";
      return;
    }
    if (isDropped(n)) return;
    if (n.type === "tag" && n.name === "br") {
      out += " ";
      return;
    }
    for (const child of n.children ?? []) visit(child, depth + 1);
  };
  visit(node, 0);
  return out;
}

function containsImage(node: DNode, depth = 0): boolean {
  if (depth > MAX_DEPTH || isDropped(node)) return false;
  if (node.type === "tag" && node.name === "img") return true;
  return (node.children ?? []).some((child) => containsImage(child, depth + 1));
}

function nearestBlock(node: DNode): DNode | null {
  let current = node.parent ?? null;
  while (current) {
    if (current.type === "tag" && BLOCK_TAGS.has(current.name ?? "")) {
      const name = current.name ?? "";
      return name === "body" || name === "html" ? null : current;
    }
    current = current.parent ?? null;
  }
  return null;
}

function sizeOf(attribs: Record<string, string>, dim: "width" | "height"): number | null {
  const style = attribs.style ?? "";
  const fromStyle = new RegExp(`(?:^|[;\\s])${dim}\\s*:\\s*(\\d+(?:\\.\\d+)?)\\s*(px)?\\s*(?:;|$)`, "i").exec(style);
  if (fromStyle) return Number(fromStyle[1]);
  const attr = attribs[dim];
  if (attr !== undefined && /^\s*\d+(\.\d+)?\s*(px)?\s*$/i.test(attr)) return parseFloat(attr);
  return null;
}

function imageBlock(node: DNode): EmailBlock | null {
  const attribs = node.attribs ?? {};
  const raw = (attribs.src ?? "").trim();
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname === "") return null;
  const width = sizeOf(attribs, "width");
  const height = sizeOf(attribs, "height");
  if ((width !== null && width <= 3) || (height !== null && height <= 3)) return null;
  if (width === null && height === null && /open|pixel|track|beacon/i.test(url.pathname)) {
    return null;
  }
  const alt = clip(collapse(attribs.alt ?? ""), MAX_ALT_CHARS);
  return { t: "img", src: raw, alt };
}

function isButtonAnchor(node: DNode, text: string): boolean {
  if (text === "" || Array.from(text).length > MAX_BUTTON_TEXT) return false;
  const attribs = node.attribs ?? {};
  const style = attribs.style ?? "";
  if (/(^|[;\s])(background(-color)?|border)\s*:/i.test(style)) return true;
  if (/button|btn/i.test(attribs.class ?? "")) return true;
  const block = nearestBlock(node);
  if (!block) return false;
  return collapse(textOf(block, text.length + 2)) === text;
}

class HtmlWalker {
  private runs: Run[] = [];
  private bold = 0;
  private list: { ordered: boolean; items: Run[][]; deferred: EmailBlock[] } | null = null;
  private listDepth = 0;

  private view: ViewBuilder;

  constructor(view: ViewBuilder) {
    this.view = view;
  }

  private text(text: string): void {
    const clean = text.replace(ZERO_WIDTH, "").replace(/[^\S\n]+|\n/g, " ");
    if (clean === "") return;
    this.runs.push(this.bold > 0 ? { text: clean, bold: true } : { text: clean });
  }

  private emit(block: EmailBlock): void {
    if (this.list) this.list.deferred.push(block);
    else this.view.push(block);
  }

  /** Ends the current paragraph. Inside a list item, it becomes a line break. */
  private flush(kind: "p" | { level: 1 | 2 | 3 } = "p"): void {
    if (this.list) {
      if (this.runs.length > 0) this.runs.push({ text: "\n" });
      return;
    }
    const runs = tidyRuns(this.runs);
    this.runs = [];
    if (runs.length === 0) return;
    if (kind === "p") this.view.push({ t: "p", runs });
    else this.view.push({ t: "h", level: kind.level, runs });
  }

  private finishItem(): void {
    if (!this.list) return;
    const runs = tidyRuns(this.runs);
    this.runs = [];
    if (runs.length > 0) this.list.items.push(runs);
  }

  walk(node: DNode, depth = 0): void {
    if (this.view.stopped || depth > MAX_DEPTH) return;
    if (node.type === "text") {
      this.text(node.data ?? "");
      return;
    }
    if (node.type === "root") {
      this.children(node, depth);
      this.flush();
      return;
    }
    if (node.type !== "tag" || isDropped(node)) return;

    const name = node.name ?? "";
    switch (name) {
      case "br":
        this.runs.push({ text: "\n" });
        return;
      case "hr":
        this.flush();
        this.emit({ t: "hr" });
        return;
      case "img": {
        const block = imageBlock(node);
        if (block) {
          this.flush();
          this.emit(block);
        }
        return;
      }
      case "a":
        this.anchor(node, depth);
        return;
      case "b":
      case "strong":
        this.bold += 1;
        this.children(node, depth);
        this.bold -= 1;
        return;
      case "ul":
      case "ol":
        this.listElement(node, depth, name === "ol");
        return;
      case "li":
        if (this.list) {
          this.finishItem();
          this.children(node, depth);
          this.finishItem();
          return;
        }
        break;
      case "h1":
      case "h2":
      case "h3": {
        this.flush();
        this.children(node, depth);
        if (this.list) this.flush();
        else this.flush({ level: Number(name[1]) as 1 | 2 | 3 });
        return;
      }
      case "h4":
      case "h5":
      case "h6":
        this.flush();
        this.bold += 1;
        this.children(node, depth);
        this.bold -= 1;
        this.flush();
        return;
    }

    if (BLOCK_TAGS.has(name)) {
      this.flush();
      this.children(node, depth);
      this.flush();
      return;
    }
    this.children(node, depth);
  }

  private children(node: DNode, depth: number): void {
    for (const child of node.children ?? []) {
      if (this.view.stopped) return;
      this.walk(child, depth + 1);
    }
  }

  private listElement(node: DNode, depth: number, ordered: boolean): void {
    if (this.list) {
      // Nested lists flatten into the outer list.
      this.finishItem();
      this.children(node, depth);
      this.finishItem();
      return;
    }
    this.flush();
    this.list = { ordered, items: [], deferred: [] };
    this.children(node, depth);
    this.finishItem();
    const list = this.list;
    this.list = null;
    if (list.items.length > 0) this.view.push({ t: "list", ordered, items: list.items });
    for (const block of list.deferred) this.view.push(block);
  }

  private anchor(node: DNode, depth: number): void {
    const text = collapse(textOf(node, 2_000));
    const href = safeHref(node.attribs?.href);
    if (!href) {
      // Unsafe or missing href: keep the content as plain text.
      this.children(node, depth);
      return;
    }
    if (text === "" && containsImage(node)) {
      this.children(node, depth);
      return;
    }
    const { label, title, warnHost } = linkLabel(text, href);
    if (!this.list && isButtonAnchor(node, text)) {
      this.flush();
      this.view.push({ t: "btn", text: label, href, host: hrefHost(href) });
      return;
    }
    const run: Run = { text: label, href, title };
    if (warnHost) run.warnHost = warnHost;
    this.runs.push(run);
  }
}

/** Builds the structured, inert view of an HTML email. Never throws. */
export function htmlToBlocks(html: string): EmailView {
  try {
    if (typeof html !== "string" || html.trim() === "") {
      return finalizeView([], false, 0);
    }
    const doc = parseDocument(html, { decodeEntities: true }) as unknown as DNode;
    const view = new ViewBuilder();
    new HtmlWalker(view).walk(doc);
    const blocks = collapseHtmlJobs(view.blocks);
    const images = blocks.filter((block) => block.t === "img").length;
    return finalizeView(blocks, view.truncated, images);
  } catch {
    return textToBlocks(htmlToText(typeof html === "string" ? html : ""));
  }
}

// ------------------------------------------------------------ plain text ----

const TEXT_LINK = /<(https?:\/\/[^\s<>]+)>|(https?:\/\/[^\s<>"]+)/gi;
const LIST_LINE = /^\s*[-*•]\s+/;

function trimUrl(url: string): string {
  let out = url;
  while (out.length > 0) {
    const last = out[out.length - 1];
    if (!").,;:!?'\"]>".includes(last)) break;
    if (last === ")") {
      const open = (out.match(/\(/g) ?? []).length;
      const close = (out.match(/\)/g) ?? []).length;
      if (open >= close) break;
    }
    out = out.slice(0, -1);
  }
  return out;
}

function linkify(text: string): Run[] {
  const runs: Run[] = [];
  let last = 0;
  TEXT_LINK.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TEXT_LINK.exec(text)) !== null) {
    const raw = match[1] ?? trimUrl(match[2]);
    const end = match[1] ? match.index + match[0].length : match.index + raw.length;
    const href = safeHref(raw);
    if (!href) continue;
    if (match.index > last) runs.push({ text: text.slice(last, match.index) });
    const { label, title } = linkLabel("", href);
    runs.push({ text: label, href, title });
    last = end;
    TEXT_LINK.lastIndex = end;
  }
  if (last < text.length) runs.push({ text: text.slice(last) });
  return runs;
}

/** Renders one blank-line-separated section as paragraphs and bullet lists. */
function renderTextSection(view: ViewBuilder, section: string[]): void {
  let lines: string[] = [];
  let items: Run[][] = [];
  const flushLines = () => {
    const runs = tidyRuns(linkify(lines.join("\n")));
    lines = [];
    if (runs.length > 0) view.push({ t: "p", runs });
  };
  const flushItems = () => {
    if (items.length > 0) view.push({ t: "list", ordered: false, items });
    items = [];
  };
  for (const line of section) {
    if (LIST_LINE.test(line)) {
      flushLines();
      const runs = tidyRuns(linkify(line.replace(LIST_LINE, "")));
      if (runs.length > 0) items.push(runs);
    } else {
      flushItems();
      lines.push(line);
    }
  }
  flushLines();
  flushItems();
}

/** Builds the structured view of a plain-text email. Never throws. */
export function textToBlocks(text: string): EmailView {
  const view = new ViewBuilder();
  try {
    if (typeof text !== "string") return view.finish();
    const clean = text.replace(/\r\n?/g, "\n").replace(ZERO_WIDTH, "");
    // Sections are separated by blank lines or rule lines; rule lines are dropped.
    const sections: string[][] = [[]];
    for (const line of clean.split("\n")) {
      if (line.trim() === "" || RULE_LINE.test(line)) {
        if (sections[sections.length - 1].length > 0) sections.push([]);
      } else {
        sections[sections.length - 1].push(line);
      }
    }
    if (sections[sections.length - 1].length === 0) sections.pop();

    let group: { lines: string[]; job: JobItem }[] = [];
    const flushGroup = () => {
      const items = dedupeJobs(group.map((entry) => entry.job));
      if (items.length >= 2) view.push({ t: "items", kind: "jobs", items });
      else for (const entry of group) renderTextSection(view, entry.lines);
      group = [];
    };
    for (const section of sections) {
      if (view.stopped) break;
      const job = textJob(section);
      if (job) {
        group.push({ lines: section, job });
        continue;
      }
      flushGroup();
      renderTextSection(view, section);
    }
    if (!view.stopped) flushGroup();
  } catch {
    // Return whatever was built.
  }
  return view.finish();
}

// Body_Decoder for Gmail MIME payloads. Pure module: no `server-only`, no `@/`
// imports, no dependencies, so Node's native type stripping can load it in
// tests. Every exported function treats its input as untrusted and never throws.
//
// Output is plain text meant to be rendered only as React text nodes or
// textarea values. Entities are decoded after tags are stripped, so an email
// containing `&lt;script&gt;` yields the literal text `<script>`. That text is
// inert because the UI never interprets it as HTML.

export const MAX_BODY_CHARS = 20_000;
export const TRUNCATION_MARKER = "\n[…truncated]";

const MAX_DEPTH = 20;
const MAX_PARTS = 500;

const BASE64_CHARS = /^[A-Za-z0-9+/_\-=\s]*$/;

/** Decodes base64url (or standard base64) into UTF-8 text. "" on any failure. */
export function decodeBase64Url(data: unknown): string {
  try {
    if (typeof data !== "string" || data.length === 0) return "";
    if (!BASE64_CHARS.test(data)) return "";
    const compact = data.replace(/\s+/g, "");
    const bytes = Buffer.from(compact, "base64url");
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  } catch {
    return "";
  }
}

interface PartLike {
  mimeType?: unknown;
  filename?: unknown;
  body?: unknown;
  parts?: unknown;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function baseMimeType(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.split(";")[0].trim().toLowerCase();
}

function partData(part: PartLike): unknown {
  return isObject(part.body) ? part.body.data : undefined;
}

/**
 * Walks the payload depth-first and returns the first non-empty `text/plain`
 * body, else the first non-empty `text/html` body converted to text, else "".
 * Attachment parts (non-empty `filename`) and their children are skipped.
 */
export function extractBody(payload: unknown): string {
  try {
    let html: string | null = null;
    const seen = new Set<object>();
    const stack: Array<{ node: unknown; depth: number }> = [
      { node: payload, depth: 0 },
    ];
    let visited = 0;

    while (stack.length > 0) {
      const { node, depth } = stack.pop()!;
      if (!isObject(node) || seen.has(node)) continue;
      if (depth > MAX_DEPTH || visited >= MAX_PARTS) continue;
      seen.add(node);
      visited += 1;

      const part = node as PartLike;
      if (typeof part.filename === "string" && part.filename.trim() !== "") {
        continue;
      }

      const type = baseMimeType(part.mimeType);
      if (type === "text/plain") {
        const text = decodeBase64Url(partData(part));
        if (text.trim() !== "") return finalize(text);
      } else if (type === "text/html" && html === null) {
        const text = htmlToText(decodeBase64Url(partData(part)));
        if (text.trim() !== "") html = text;
      }

      if (Array.isArray(part.parts)) {
        // Push in reverse so the first child is visited first.
        for (let i = part.parts.length - 1; i >= 0; i -= 1) {
          stack.push({ node: part.parts[i], depth: depth + 1 });
        }
      }
    }

    return html === null ? "" : finalize(html);
  } catch {
    return "";
  }
}

export const MAX_HTML_CHARS = 500_000;

/**
 * Returns the decoded first non-empty, non-attachment `text/html` part
 * (depth-first, same guards as `extractBody`), capped at MAX_HTML_CHARS.
 * "" when there is none. The result is untrusted HTML for the server-side
 * view builder only; it must never be sent to the browser as-is.
 */
export function extractHtml(payload: unknown): string {
  try {
    const seen = new Set<object>();
    const stack: Array<{ node: unknown; depth: number }> = [{ node: payload, depth: 0 }];
    let visited = 0;
    while (stack.length > 0) {
      const { node, depth } = stack.pop()!;
      if (!isObject(node) || seen.has(node)) continue;
      if (depth > MAX_DEPTH || visited >= MAX_PARTS) continue;
      seen.add(node);
      visited += 1;

      const part = node as PartLike;
      if (typeof part.filename === "string" && part.filename.trim() !== "") continue;

      if (baseMimeType(part.mimeType) === "text/html") {
        const html = decodeBase64Url(partData(part));
        if (html.trim() !== "") {
          if (html.length <= MAX_HTML_CHARS) return html;
          let end = MAX_HTML_CHARS;
          const code = html.charCodeAt(end - 1);
          if (code >= 0xd800 && code <= 0xdbff) end -= 1;
          return html.slice(0, end);
        }
      }

      if (Array.isArray(part.parts)) {
        for (let i = part.parts.length - 1; i >= 0; i -= 1) {
          stack.push({ node: part.parts[i], depth: depth + 1 });
        }
      }
    }
    return "";
  } catch {
    return "";
  }
}

function normalize(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\s+$/, ""))
    .join("\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .replace(/^\n+/, "")
    .replace(/\s+$/, "");
}

function finalize(text: string): string {
  const clean = normalize(text);
  if (clean.length <= MAX_BODY_CHARS) return clean;
  let end = MAX_BODY_CHARS;
  // Do not split a surrogate pair.
  const code = clean.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  return clean.slice(0, end) + TRUNCATION_MARKER;
}

const NAMED_ENTITIES: Readonly<Record<string, string>> = Object.freeze({
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  copy: "©",
  reg: "®",
  trade: "™",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  bull: "•",
  middot: "·",
  euro: "€",
  zwnj: "",
  zwj: "",
});

function fromCodePoint(code: number): string {
  if (
    !Number.isFinite(code) ||
    code <= 0 ||
    code > 0x10ffff ||
    (code >= 0xd800 && code <= 0xdfff)
  ) {
    return "\uFFFD";
  }
  return String.fromCodePoint(code);
}

/** Decodes HTML entities in plain text (for example Gmail snippets). Never throws. */
export function decodeEntities(text: string): string {
  if (typeof text !== "string") return "";
  // Single pass, so `&amp;lt;` becomes `&lt;` and not `<`.
  return text.replace(
    /&(#[xX][0-9a-fA-F]{1,8}|#[0-9]{1,10}|[a-zA-Z][a-zA-Z0-9]{1,31});/g,
    (match, ref: string) => {
      if (ref[0] === "#") {
        const hex = ref[1] === "x" || ref[1] === "X";
        return fromCodePoint(parseInt(ref.slice(hex ? 2 : 1), hex ? 16 : 10));
      }
      const named = NAMED_ENTITIES[ref.toLowerCase()];
      return named === undefined ? match : named;
    },
  );
}

/** Converts untrusted HTML to plain text. Never returns markup to interpret. */
export function htmlToText(html: string): string {
  try {
    if (typeof html !== "string" || html === "") return "";
    let text = html
      // Comments, including an unterminated one.
      .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
      // script/style/head with contents; unterminated drops to end.
      .replace(
        /<(script|style|head)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,
        "",
      )
      .replace(/<br\b[^>]*>/gi, "\n")
      .replace(/<\/(?:p|div|li|tr|h[1-6])\s*>/gi, "\n")
      .replace(/<[^>]*>/g, "")
      // A dangling, unclosed tag at the end of the input.
      .replace(/<[a-zA-Z/][\s\S]*$/, "");

    text = decodeEntities(text);

    return text
      .replace(/\r\n?/g, "\n")
      .replace(/[ \t\u00a0]+/g, " ")
      .split("\n")
      .map((line) => line.trim())
      .join("\n")
      .replace(/\n{4,}/g, "\n\n\n")
      .trim();
  } catch {
    return "";
  }
}

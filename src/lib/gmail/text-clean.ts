// Removes invisible padding that marketing emails put in snippets and
// preheaders (Requirement 16.4). Pure and client-safe: no imports.
//
// Real script content is preserved: letters, emoji, combining marks, and
// ZWJ/ZWNJ that join two visible characters (emoji ZWJ sequences, Indic
// conjuncts, Persian/Arabic word-internal ZWNJ).

// Always invisible padding: CGJ, ZWSP, word joiner and invisible operators,
// deprecated format chars, BOM, soft hyphen, Mongolian vowel separator,
// Hangul fillers, braille blank, Khmer inherent vowels.
const ALWAYS_INVISIBLE =
  /[\u034F\u200B\u2060-\u2064\u206A-\u206F\uFEFF\u00AD\u180E\u3164\u2800\uFFA0\u115F\u1160\u17B4\u17B5]/g;

// A visible character that a joiner may legitimately sit next to.
const VISIBLE = String.raw`[\p{L}\p{M}\p{N}\p{Extended_Pictographic}\p{Emoji_Modifier}]`;

// One joiner between two visible characters is kept (a run between visible
// characters collapses to its first joiner); every other joiner is dropped.
const JOINERS = new RegExp(
  String.raw`(?<=${VISIBLE})([\u200C\u200D])[\u200C\u200D]*(?=${VISIBLE})|[\u200C\u200D]+`,
  "gu",
);

// Variation selectors with no base: at the start or right after whitespace.
const ORPHAN_VS = /(^|\s)[\uFE00-\uFE0F\u{E0100}-\u{E01EF}]+/gu;

function stripOnce(text: string): string {
  return text
    .replace(ALWAYS_INVISIBLE, "")
    .replace(JOINERS, (_m, kept: string | undefined) => kept ?? "")
    .replace(ORPHAN_VS, "$1");
}

/** Removes invisible characters without touching whitespace. Loops until stable. */
function stripInvisible(text: string): string {
  let current = text;
  for (let i = 0; i < 8; i++) {
    const next = stripOnce(current);
    if (next === current) break;
    current = next;
  }
  return current;
}

/** Single-line clean: invisible padding removed, whitespace collapsed, trimmed. */
export function cleanInvisible(text: string): string {
  if (typeof text !== "string" || text === "") return "";
  return stripInvisible(text).replace(/\s+/g, " ").trim();
}

/**
 * Multi-line clean for bodies: like `cleanInvisible` but keeps line breaks.
 * Horizontal whitespace collapses per line; 3+ newlines become one blank line.
 */
export function cleanInvisibleMultiline(text: string): string {
  if (typeof text !== "string" || text === "") return "";
  return stripInvisible(text.replace(/\r\n?/g, "\n"))
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

type SegmenterLike = { segment(input: string): Iterable<{ segment: string }> };

function graphemes(text: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: object) => SegmenterLike })
    .Segmenter;
  if (typeof Seg === "function") {
    return Array.from(new Seg(undefined, { granularity: "grapheme" }).segment(text), (s) => s.segment);
  }
  return Array.from(text); // code points: never splits a surrogate pair
}

/** `cleanInvisible`, then truncation to `max` UTF-16 units on a grapheme boundary with "…". */
export function cleanSnippet(text: string, max = 200): string {
  const cleaned = cleanInvisible(text);
  const limit = Math.max(1, Math.trunc(max));
  if (cleaned.length <= limit) return cleaned;
  let out = "";
  for (const g of graphemes(cleaned)) {
    if (out.length + g.length > limit - 1) break;
    out += g;
  }
  return `${out.trimEnd()}…`;
}

/** Keeps the message text before a recognizable signature or quoted-reply header. */
export function cleanActivitySnippet(text: string): string {
  const marker = /(?:^|\s)Sent with Slashy\b|(?:^|\s)On (?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b[^\n]{0,180}?\bwrote:/i;
  const index = text.search(marker);
  return cleanSnippet(index === -1 ? text : text.slice(0, index), 150);
}

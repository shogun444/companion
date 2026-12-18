// Address header parsing for Gmail messages. Pure module: no `server-only`,
// no `@/` imports, no dependencies. Inputs are untrusted; nothing here throws.
import type { Address } from "./types.ts";

const EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+$/;
const ENCODED_WORD = /=\?([^?\s]+)\?([BbQq])\?([^?\s]*)\?=/g;
const ADJACENT_WORDS =
  /(=\?[^?\s]+\?[BbQq]\?[^?\s]*\?=)\s+(?==\?[^?\s]+\?[BbQq]\?[^?\s]*\?=)/g;

function wordBytes(encoding: string, text: string): Uint8Array | null {
  if (encoding === "b" || encoding === "B") {
    if (!/^[A-Za-z0-9+/=_-]*$/.test(text)) return null;
    return Buffer.from(text, "base64");
  }
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "_") {
      bytes.push(0x20);
    } else if (ch === "=" && /^[0-9A-Fa-f]{2}$/.test(text.slice(i + 1, i + 3))) {
      bytes.push(parseInt(text.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const code = ch.charCodeAt(0);
      if (code > 0x7f) return null;
      bytes.push(code);
    }
  }
  return Uint8Array.from(bytes);
}

function decoderFor(charset: string): TextDecoder | null {
  // RFC 2231 allows a language suffix: `UTF-8*en`.
  const label = charset.split("*")[0].trim().toLowerCase();
  try {
    return new TextDecoder(label, { fatal: false });
  } catch {
    return null;
  }
}

/**
 * Decodes RFC 2047 encoded-words (`=?UTF-8?B?...?=`, `=?ISO-8859-1?Q?...?=`).
 * Whitespace between adjacent encoded-words is dropped, and adjacent words in
 * the same charset are decoded together so multibyte characters split across
 * words survive. Unknown charsets or malformed words are left as raw text.
 */
export function decodeEncodedWords(s: string): string {
  try {
    if (typeof s !== "string" || !s.includes("=?")) {
      return typeof s === "string" ? s : "";
    }
    const joined = s.replace(ADJACENT_WORDS, "$1");
    let out = "";
    let last = 0;
    let runCharset = "";
    let runBytes: number[] = [];
    let runRaw = "";
    let runEnd = -1;

    const flush = () => {
      if (runRaw === "") return;
      const decoder = decoderFor(runCharset);
      out += decoder ? decoder.decode(Uint8Array.from(runBytes)) : runRaw;
      runCharset = "";
      runBytes = [];
      runRaw = "";
    };

    ENCODED_WORD.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = ENCODED_WORD.exec(joined)) !== null) {
      const [raw, charset, encoding, text] = match;
      const start = match.index;
      const bytes = wordBytes(encoding, text);
      const adjacent = start === runEnd;
      const sameCharset = runCharset.toLowerCase() === charset.toLowerCase();

      if (!adjacent || !sameCharset || bytes === null) flush();
      if (!adjacent || runRaw === "") {
        out += joined.slice(last, start);
      }
      if (bytes === null) {
        out += raw;
      } else {
        runCharset = charset;
        runBytes.push(...bytes);
        runRaw += raw;
      }
      last = start + raw.length;
      runEnd = last;
    }
    flush();
    return out + joined.slice(last);
  } catch {
    return typeof s === "string" ? s : "";
  }
}

/** Splits on commas that are not inside double quotes, angle brackets, or comments. */
function splitAddresses(header: string): string[] {
  const entries: string[] = [];
  let current = "";
  let inQuotes = false;
  let angle = 0;
  let paren = 0;
  for (let i = 0; i < header.length; i += 1) {
    const ch = header[i];
    if (inQuotes && ch === "\\" && i + 1 < header.length) {
      current += ch + header[i + 1];
      i += 1;
      continue;
    }
    if (ch === '"' && paren === 0) inQuotes = !inQuotes;
    else if (!inQuotes && ch === "<") angle += 1;
    else if (!inQuotes && ch === ">" && angle > 0) angle -= 1;
    else if (!inQuotes && ch === "(") paren += 1;
    else if (!inQuotes && ch === ")" && paren > 0) paren -= 1;

    if (ch === "," && !inQuotes && angle === 0 && paren === 0) {
      entries.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  entries.push(current);
  return entries.map((e) => e.trim()).filter((e) => e !== "");
}

function cleanName(raw: string): string {
  let name = raw.trim();
  if (name.length >= 2 && name.startsWith('"') && name.endsWith('"')) {
    name = name.slice(1, -1).replace(/\\([\s\S])/g, "$1");
  } else {
    name = name.replace(/"/g, "");
  }
  return decodeEncodedWords(name).replace(/\s+/g, " ").trim();
}

function cleanEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

function parseEntry(entry: string): Address | null {
  const angled = /^([\s\S]*?)<([^<>]*)>\s*(?:\([^()]*\))?\s*$/.exec(entry);
  if (angled) {
    const email = cleanEmail(angled[2]);
    if (!EMAIL_PATTERN.test(email)) return null;
    return { name: cleanName(angled[1]), email };
  }
  // `email (Name)` comment form.
  const commented = /^(\S+)\s*\(([^()]*)\)\s*$/.exec(entry);
  if (commented) {
    const email = cleanEmail(commented[1]);
    if (!EMAIL_PATTERN.test(email)) return null;
    return { name: cleanName(commented[2]), email };
  }
  const email = cleanEmail(entry);
  if (!EMAIL_PATTERN.test(email)) return null;
  return { name: "", email };
}

/** Parses a `From`/`To`/`Cc` header into addresses. Drops unparseable entries. */
export function parseAddressList(header: unknown): Address[] {
  try {
    if (typeof header !== "string" || header.trim() === "") return [];
    const result: Address[] = [];
    for (const entry of splitAddresses(header.replace(/\r?\n[ \t]+/g, " "))) {
      const parsed = parseEntry(entry);
      if (parsed) result.push(parsed);
    }
    return result;
  } catch {
    return [];
  }
}

/** First address in the header, or an empty address. */
export function parseAddress(header: unknown): Address {
  return parseAddressList(header)[0] ?? { name: "", email: "" };
}

/** The display name, or the email's local part when there is no name. */
export function displayName(a: Address): string {
  if (a && typeof a.name === "string" && a.name.trim() !== "") {
    return a.name.trim();
  }
  if (a && typeof a.email === "string") return a.email.split("@")[0] ?? "";
  return "";
}

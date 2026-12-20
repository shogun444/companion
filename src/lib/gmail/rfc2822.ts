// Pure RFC 2822 / MIME message builder for Gmail `users.messages.send`.
// No `server-only` and no `@/` imports, so plain `node --test` can load it.
//
// Output is the base64url encoding of an ASCII-only message with CRLF line
// endings. Header values are never allowed to contain CR or LF (header
// injection). `Date` and `Message-ID` are left to Gmail.

import { randomBytes } from "node:crypto";

export const MAX_RECIPIENTS = 50;
const MAX_ADDRESS_LENGTH = 254;
const CRLF = "\r\n";

/** A header value contained CR, LF, or NUL. */
export class HeaderInjectionError extends Error {
  readonly header: string;
  constructor(header: string) {
    super(`Invalid characters in ${header} header.`);
    this.name = "HeaderInjectionError";
    this.header = header;
  }
}

export type AddressErrorCode = "invalid_address" | "no_recipients" | "too_many_recipients";

/** An address was malformed, or there were no or too many recipients. */
export class AddressError extends Error {
  readonly code: AddressErrorCode;
  constructor(code: AddressErrorCode) {
    super(code);
    this.name = "AddressError";
    this.code = code;
  }
}

export interface IcsAttachmentInput {
  filename: string;
  content: string;
  method?: "PUBLISH" | "REQUEST";
}

export interface RawMessageInput {
  /** Bare address of the sender (the connected account). */
  from: string;
  to: string[];
  cc?: string[];
  subject: string;
  /** Plain-text body. */
  body: string;
  /** Optional HTML alternative; produces multipart/alternative. */
  html?: string;
  inlinePhotos?: readonly { id: string; bytes: Buffer }[];
  /** Optional RFC 5545 `.ics` calendar attachment; wraps message in multipart/mixed. */
  icsAttachment?: IcsAttachmentInput;
  scorePdf?: {filename:string;data:string};
  reportCsv?: {filename:string;data:string};
  /** A single `<msg-id>`. */
  inReplyTo?: string;
  /** Space-separated `<msg-id>` values. */
  references?: string;
}

const LOCAL = "[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*";
const LABEL = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?";
const ADDRESS_RE = new RegExp(`^${LOCAL}@${LABEL}(?:\\.${LABEL})+$`);
const MSG_ID_RE = /^<[\x21-\x3b\x3d\x3f-\x7e]{1,250}>$/;

/** Simple RFC 5322-ish check for a bare `local@domain` address (no display name). */
export function isValidEmailAddress(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_ADDRESS_LENGTH && ADDRESS_RE.test(value);
}

function assertHeaderSafe(name: string, value: string): void {
  if (/[\r\n\0]/.test(value)) throw new HeaderInjectionError(name);
}

function checkAddresses(name: string, list: readonly string[]): string[] {
  return list.map((raw) => {
    assertHeaderSafe(name, raw);
    const a = raw.trim();
    if (!isValidEmailAddress(a)) throw new AddressError("invalid_address");
    return a;
  });
}

/** Base64 wrapped at 76 characters per line with CRLF. */
export function base64Lines(data: string | Buffer): string {
  const b64 = (typeof data === "string" ? Buffer.from(data, "utf8") : data).toString("base64");
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += 76) lines.push(b64.slice(i, i + 76));
  return lines.join(CRLF);
}

/** Canonical text form: every line break becomes CRLF. */
function toCrlf(text: string): string {
  return text.replace(/\r\n|\r|\n/g, CRLF);
}

/**
 * RFC 2047 encoding for a header value. Printable ASCII passes through.
 * Otherwise the value becomes `=?UTF-8?B?…?=` words of at most 75 chars,
 * split on code-point boundaries and folded with CRLF + space.
 */
export function encodeHeaderWord(value: string): string {
  if (/^[\x20-\x7e]*$/.test(value)) return value;
  const words: string[] = [];
  let chunk = "";
  let bytes = 0;
  for (const ch of value) {
    const n = Buffer.byteLength(ch, "utf8");
    // 45 bytes → 60 base64 chars; with the 12-char wrapper a word stays ≤ 75.
    if (bytes + n > 45 && chunk) {
      words.push(chunk);
      chunk = "";
      bytes = 0;
    }
    chunk += ch;
    bytes += n;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w, "utf8").toString("base64")}?=`).join(`${CRLF} `);
}

function randomBoundary(): string {
  return `si_alt_${randomBytes(18).toString("hex")}`;
}

/** Builds the message and returns it base64url-encoded for Gmail's `raw` field. */
export function buildRawMessage(input: RawMessageInput): string {
  return Buffer.from(buildMessage(input), "utf8").toString("base64url");
}

/** Builds the CRLF message text (exported for tests). */
export function buildMessage(input: RawMessageInput): string {
  const [from] = checkAddresses("From", [input.from]);
  const to = checkAddresses("To", input.to ?? []);
  const cc = checkAddresses("Cc", input.cc ?? []);
  if (to.length === 0) throw new AddressError("no_recipients");
  if (to.length + cc.length > MAX_RECIPIENTS) throw new AddressError("too_many_recipients");

  assertHeaderSafe("Subject", input.subject);
  const headers: string[] = [`From: ${from}`, `To: ${to.join(`,${CRLF} `)}`];
  if (cc.length > 0) headers.push(`Cc: ${cc.join(`,${CRLF} `)}`);
  headers.push(`Subject: ${encodeHeaderWord(input.subject)}`);

  if (input.inReplyTo !== undefined) {
    assertHeaderSafe("In-Reply-To", input.inReplyTo);
    const id = input.inReplyTo.trim();
    if (!MSG_ID_RE.test(id)) throw new HeaderInjectionError("In-Reply-To");
    headers.push(`In-Reply-To: ${id}`);
  }
  if (input.references !== undefined) {
    assertHeaderSafe("References", input.references);
    const ids = input.references.trim().split(/\s+/).filter(Boolean);
    if (ids.length === 0 || !ids.every((id) => MSG_ID_RE.test(id))) {
      throw new HeaderInjectionError("References");
    }
    headers.push(`References: ${ids.join(`${CRLF} `)}`);
  }
  headers.push("MIME-Version: 1.0");

  const textPart = base64Lines(toCrlf(input.body));
  const sanitizeFilename = (raw: string): string => {
    const cleaned = raw.replace(/[\r\n\0"\\;]/g, "").replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 64);
    return cleaned.toLowerCase().endsWith(".ics") ? cleaned : `${cleaned || "invitation"}.ics`;
  };

  let innerContentType: string;
  let innerBody: string;

  if (input.html === undefined) {
    innerContentType = "text/plain; charset=UTF-8";
    innerBody = `Content-Transfer-Encoding: base64${CRLF}${CRLF}${textPart}${CRLF}`;
  } else {
    const boundary = randomBoundary();
    innerContentType = `multipart/alternative; boundary="${boundary}"`;
    const part = (type: string, content: string) =>
      [
        `--${boundary}`,
        `Content-Type: ${type}; charset=UTF-8`,
        "Content-Transfer-Encoding: base64",
        "",
        content,
      ].join(CRLF);
    const htmlPart = part("text/html", base64Lines(toCrlf(input.html)));
    const photos = input.inlinePhotos ?? [];
    let richPart = htmlPart;
    if (photos.length) {
      const related = randomBoundary();
      const attachments = photos.map(({ id, bytes }) => {
        if (!/^[a-z0-9-]+@openui\.local$/.test(id)) throw new HeaderInjectionError("Content-ID");
        return [
          `--${related}`,
          id.startsWith("plot-") || id.startsWith("companion-") ? "Content-Type: image/png" : "Content-Type: image/jpeg",
          "Content-Disposition: inline",
          "Content-Transfer-Encoding: base64",
          `Content-ID: <${id}>`,
          "",
          base64Lines(bytes),
        ].join(CRLF);
      });
      richPart = [
        `--${boundary}`,
        `Content-Type: multipart/related; type="text/html"; boundary="${related}"`,
        "",
        htmlPart.replace(`--${boundary}${CRLF}`, `--${related}${CRLF}`),
        ...attachments,
        `--${related}--`,
      ].join(CRLF);
    }
    innerBody = [
      part("text/plain", textPart),
      richPart,
      `--${boundary}--`,
      "",
    ].join(CRLF);
  }

  const attachment = input.scorePdf ?? input.reportCsv;
  if (attachment) {
    const mixed = randomBoundary();
    const type = input.scorePdf ? "application/pdf" : "text/csv; charset=UTF-8";
    const bytes = Buffer.from(attachment.data, input.scorePdf ? "base64" : "utf8");
    const filename = (attachment.filename.slice(0,-4).replace(/[^A-Za-z0-9._ -]/g,"-").slice(0,100).trim() || "Report") + (input.scorePdf ? ".pdf" : ".csv");
    headers.push(`Content-Type: multipart/mixed; boundary="${mixed}"`);
    return [...headers, "", `--${mixed}`, `Content-Type: ${innerContentType}`,
      ...(input.html===undefined?[]:[""]), innerBody, `--${mixed}`,
      `Content-Type: ${type}; name="${filename}"`,
      `Content-Disposition: attachment; filename="${filename}"`,
      "Content-Transfer-Encoding: base64","",base64Lines(bytes),
      `--${mixed}--`, ""].join(CRLF);
  }
  if (!input.icsAttachment) {
    if (input.html === undefined) {
      headers.push(`Content-Type: ${innerContentType}`, "Content-Transfer-Encoding: base64");
      return `${headers.join(CRLF)}${CRLF}${CRLF}${textPart}${CRLF}`;
    }
    headers.push(`Content-Type: ${innerContentType}`);
    return `${headers.join(CRLF)}${CRLF}${CRLF}${innerBody}`;
  }

  const mixed = `si_mix_${randomBytes(18).toString("hex")}`;
  const icsMethod = input.icsAttachment.method === "REQUEST" ? "REQUEST" : "PUBLISH";
  const icsName = sanitizeFilename(input.icsAttachment.filename);
  const icsB64 = base64Lines(toCrlf(input.icsAttachment.content));
  headers.push(`Content-Type: multipart/mixed; boundary="${mixed}"`);
  const innerMimePart = input.html === undefined
    ? [
        `--${mixed}`,
        `Content-Type: ${innerContentType}`,
        innerBody,
      ].join(CRLF)
    : [
        `--${mixed}`,
        `Content-Type: ${innerContentType}`,
        "",
        innerBody,
      ].join(CRLF);
  const icsPart = [
    `--${mixed}`,
    `Content-Type: text/calendar; charset="UTF-8"; method=${icsMethod}; name="${icsName}"`,
    `Content-Disposition: attachment; filename="${icsName}"`,
    "Content-Transfer-Encoding: base64",
    "",
    icsB64,
  ].join(CRLF);
  return `${headers.join(CRLF)}${CRLF}${CRLF}${[innerMimePart, icsPart, `--${mixed}--`, ""].join(CRLF)}`;
}

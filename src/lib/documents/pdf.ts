// Server-side PDF text extraction with unpdf (PDF.js serverless build).
// No "@/" imports so node:test can load this file directly.
import { getDocumentProxy } from "unpdf";

export const PDF_MAX_BYTES = 15 * 1024 * 1024;
export const PDF_MAX_PAGES = 300;
export const PDF_MAX_CHARS = 400_000;
export const PDF_TIMEOUT_MS = 20_000;

export type PdfPage = { page: number; text: string };

export type ParsedPdf = {
  pages: PdfPage[];
  pageCount: number;
  textChars: number;
  scannedLikely: boolean;
  truncated: boolean;
};

export type PdfParseErrorCode = "invalid" | "encrypted" | "timeout";

export class PdfParseError extends Error {
  readonly code: PdfParseErrorCode;
  constructor(code: PdfParseErrorCode, message: string) {
    super(message);
    this.name = "PdfParseError";
    this.code = code;
  }
}

export const PDF_UPLOAD_MESSAGES = {
  missing: "Attach a PDF file in the \"file\" field.",
  tooLarge: "PDF must be 15 MB or smaller.",
  notPdf: "Only .pdf files are supported.",
  empty: "The PDF file is empty.",
} as const;

export type PdfUploadCheck =
  | { ok: true }
  | { ok: false; status: 400 | 413; message: string };

/** Pure validator: size cap, `.pdf` extension, and `%PDF-` magic bytes. */
export function validatePdfUpload(
  file: { name: string; size: number },
  head: Uint8Array,
): PdfUploadCheck {
  if (file.size > PDF_MAX_BYTES) {
    return { ok: false, status: 413, message: PDF_UPLOAD_MESSAGES.tooLarge };
  }
  if (file.size === 0 || head.byteLength === 0) {
    return { ok: false, status: 400, message: PDF_UPLOAD_MESSAGES.empty };
  }
  if (!/\.pdf$/i.test(file.name.trim())) {
    return { ok: false, status: 400, message: PDF_UPLOAD_MESSAGES.notPdf };
  }
  const magic = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"
  if (head.byteLength < magic.length || magic.some((b, i) => head[i] !== b)) {
    return { ok: false, status: 400, message: PDF_UPLOAD_MESSAGES.notPdf };
  }
  return { ok: true };
}

/** Collapse runs of spaces/tabs, trim each line, keep at most one blank line. */
export function normalizePageText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

type TextItemLike = { str?: unknown; hasEOL?: unknown };

function itemsToText(items: readonly unknown[]): string {
  let out = "";
  for (const item of items) {
    const { str, hasEOL } = item as TextItemLike;
    if (typeof str === "string") out += str;
    if (hasEOL === true) out += "\n";
  }
  return out;
}

function classifyError(error: unknown): PdfParseError {
  if (error instanceof PdfParseError) return error;
  const name = (error as { name?: unknown } | null)?.name;
  if (name === "PasswordException") {
    return new PdfParseError("encrypted", "This PDF is password-protected.");
  }
  return new PdfParseError("invalid", "This PDF could not be read.");
}

/**
 * Extract per-page text. Throws only `PdfParseError` (never raw PDF.js errors).
 */
export async function parsePdf(
  buf: Uint8Array,
  opts: { timeoutMs?: number } = {},
): Promise<ParsedPdf> {
  const timeoutMs = opts.timeoutMs ?? PDF_TIMEOUT_MS;
  let doc: Awaited<ReturnType<typeof getDocumentProxy>> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const work = (async (): Promise<ParsedPdf> => {
    // PDF.js may transfer/detach the input buffer, so hand it a copy.
    doc = await getDocumentProxy(new Uint8Array(buf));
    const pageCount = doc.numPages;
    const limit = Math.min(pageCount, PDF_MAX_PAGES);
    const pages: PdfPage[] = [];
    let textChars = 0;
    let truncated = pageCount > PDF_MAX_PAGES;

    for (let n = 1; n <= limit; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let text = normalizePageText(itemsToText(content.items));
      page.cleanup();
      const remaining = PDF_MAX_CHARS - textChars;
      if (text.length > remaining) {
        text = text.slice(0, remaining);
        truncated = true;
      }
      textChars += text.length;
      pages.push({ page: n, text });
      if (textChars >= PDF_MAX_CHARS) {
        if (n < pageCount) truncated = true;
        break;
      }
    }

    return {
      pages,
      pageCount,
      textChars,
      scannedLikely: textChars < 20 * Math.max(1, pageCount),
      truncated,
    };
  })();

  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new PdfParseError("timeout", "Reading this PDF took too long.")),
      timeoutMs,
    );
  });

  try {
    return await Promise.race([work, timeout]);
  } catch (error) {
    throw classifyError(error);
  } finally {
    if (timer) clearTimeout(timer);
    work.catch(() => {});
    const d = doc as { destroy?: () => Promise<void> } | undefined;
    d?.destroy?.().catch(() => {});
  }
}

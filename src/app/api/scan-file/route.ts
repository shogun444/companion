import { type NextRequest, NextResponse } from "next/server";
import zlib from "node:zlib";
import { checkUpload } from "@/lib/upload";

export const runtime = "nodejs";

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

/**
 * Minimal ZIP central/local entry reader using Node built-in zlib (no external dependencies)
 * so .xlsx Excel spreadsheets can be unpacked and read reliably.
 */
function readZipEntries(buf: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>();
  let offset = 0;
  let remaining = 24 * 1024 * 1024;

  while (offset + 30 <= buf.length && remaining > 0 && entries.size < 512) {
    // Local file header signature: 0x04034b50
    if (buf.readUInt32LE(offset) !== 0x04034b50) break;

    const flags = buf.readUInt16LE(offset + 6);
    const compression = buf.readUInt16LE(offset + 8);
    let compSize = buf.readUInt32LE(offset + 18);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);

    const nameStart = offset + 30;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > buf.length) break;

    const fileName = buf.subarray(nameStart, nameEnd).toString("utf8");
    const dataStart = nameEnd + extraLen;

    // Handle data descriptor flag (bit 3) where compSize is 0 in local header
    if ((flags & 0x08) !== 0 && compSize === 0) {
      const nextSig = buf.indexOf(Buffer.from([0x50, 0x4b, 0x07, 0x08]), dataStart);
      if (nextSig !== -1 && nextSig + 16 <= buf.length) {
        compSize = buf.readUInt32LE(nextSig + 8);
      } else {
        break;
      }
    }

    const dataEnd = dataStart + compSize;
    if (dataEnd > buf.length) break;

    const rawSlice = buf.subarray(dataStart, dataEnd);
    try {
      if (compression === 0) {
        entries.set(fileName, rawSlice);
      } else if (compression === 8) {
        const inflated = zlib.inflateRawSync(rawSlice, { maxOutputLength: remaining });
        remaining -= inflated.length;
        entries.set(fileName, inflated);
      }
    } catch {
      // Skip corrupted/unsupported zip entry gracefully
    }

    offset = dataEnd + ((flags & 0x08) !== 0 ? 16 : 0);
  }

  return entries;
}

function parseXlsxBuffer(buf: Buffer): { summary: string; extractedText: string } {
  const files = readZipEntries(buf);
  const sharedStringsXml = files.get("xl/sharedStrings.xml")?.toString("utf8") ?? "";
  const sharedStrings: string[] = [];

  if (sharedStringsXml) {
    const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let m: RegExpExecArray | null;
    while ((m = siRegex.exec(sharedStringsXml)) !== null) {
      const texts: string[] = [];
      const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
      let tm: RegExpExecArray | null;
      while ((tm = tRegex.exec(m[1])) !== null) {
        texts.push(decodeXmlEntities(tm[1]));
      }
      sharedStrings.push(texts.join(""));
    }
  }

  const sheetNames = [...files.keys()]
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
    .sort();

  const sections: string[] = [];
  let totalRows = 0;

  for (const sheetName of sheetNames.slice(0, 2)) {
    const xml = files.get(sheetName)?.toString("utf8") ?? "";
    const rows: string[][] = [];
    const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
    let rm: RegExpExecArray | null;

    while ((rm = rowRegex.exec(xml)) !== null) {
      const rowCells: string[] = [];
      const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
      let cm: RegExpExecArray | null;

      while ((cm = cellRegex.exec(rm[1])) !== null) {
        const attrs = cm[1];
        const body = cm[2];
        const typeMatch = /\bt=["']([^"']+)["']/.exec(attrs);
        const cellType = typeMatch?.[1] ?? "";

        let val = "";
        if (cellType === "inlineStr") {
          const tMatch = /<t\b[^>]*>([\s\S]*?)<\/t>/.exec(body);
          val = tMatch ? decodeXmlEntities(tMatch[1]) : "";
        } else {
          const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body);
          if (vMatch) {
            const rawVal = decodeXmlEntities(vMatch[1]);
            if (cellType === "s") {
              const idx = Number(rawVal);
              val = Number.isInteger(idx) && sharedStrings[idx] !== undefined ? sharedStrings[idx] : rawVal;
            } else {
              val = rawVal;
            }
          }
        }
        rowCells.push(val.trim());
      }

      if (rowCells.some(Boolean)) {
        rows.push(rowCells);
      }
      if (rows.length >= 45) break;
    }

    totalRows += rows.length;
    if (rows.length > 0) {
      const label = sheetName.replace(/^xl\/worksheets\/|\.xml$/gi, "");
      const formattedRows = rows.map((r) => r.join(" | ")).join("\n");
      sections.push(`[${label}]\n${formattedRows}`);
    }
  }

  const extractedText = sections.join("\n\n").slice(0, 5000);
  const summary =
    totalRows > 0
      ? `${sheetNames.length || 1} sheet(s) · ${totalRows}+ rows scanned`
      : "Spreadsheet scanned";

  return {
    summary,
    extractedText: extractedText || "Excel workbook uploaded (binary cells / no inline strings parsed).",
  };
}

function parsePdfBuffer(buf: Buffer): { summary: string; extractedText: string } {
  const latin = buf.toString("latin1");
  const pageMatches = latin.match(/\/Type\s*\/Page\b(?!s)/g);
  const pageCount = pageMatches?.length ?? 1;

  const chunks: string[] = [];

  const extractPdfOperators = (source: string) => {
    const tjRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g;
    let m: RegExpExecArray | null;
    while ((m = tjRegex.exec(source)) !== null) {
      const cleaned = m[1]
        .replace(/\\n/g, "\n")
        .replace(/\\r/g, " ")
        .replace(/\\t/g, " ")
        .replace(/\\([()\\])/g, "$1")
        .replace(/[^\x20-\x7E\n]/g, " ")
        .trim();
      if (cleaned.length >= 2) chunks.push(cleaned);
    }

    const tjArrRegex = /\[((?:[^[\]]|\([^)]*\))*)\]\s*TJ/g;
    while ((m = tjArrRegex.exec(source)) !== null) {
      const parts: string[] = [];
      const innerStr = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
      let sm: RegExpExecArray | null;
      while ((sm = innerStr.exec(m[1])) !== null) {
        parts.push(
          sm[1]
            .replace(/\\([()\\])/g, "$1")
            .replace(/[^\x20-\x7E]/g, " "),
        );
      }
      const joined = parts.join("").trim();
      if (joined.length >= 2) chunks.push(joined);
    }
  };

  // Decompress FlateDecode PDF streams
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let sm: RegExpExecArray | null;
  while ((sm = streamRegex.exec(latin)) !== null && chunks.join(" ").length < 5000) {
    const startIdx = Math.max(0, sm.index - 220);
    const dictSlice = latin.slice(startIdx, sm.index);
    const rawBytes = Buffer.from(sm[1], "latin1");
    if (/FlateDecode/i.test(dictSlice)) {
      try {
        const inflated = zlib.inflateSync(rawBytes, { maxOutputLength: 4 * 1024 * 1024 }).toString("latin1");
        extractPdfOperators(inflated);
      } catch {
        // Ignore compressed non-text/image streams cleanly
      }
    } else {
      extractPdfOperators(sm[1]);
    }
  }

  const extractedText = chunks
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 5000);

  return {
    summary: `${pageCount} page${pageCount === 1 ? "" : "s"} scanned`,
    extractedText:
      extractedText ||
      `PDF document (${pageCount} page${pageCount === 1 ? "" : "s"}) attached cleanly. Ask any question about its contents.`,
  };
}

function getImageDimensions(buf: Buffer, mime: string): { width?: number; height?: number } {
  try {
    // PNG IHDR starts at byte 16
    if (mime.includes("png") && buf.length >= 24 && buf.toString("ascii", 1, 4) === "PNG") {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    // JPEG SOF markers
    if ((mime.includes("jpeg") || mime.includes("jpg")) && buf.length > 4) {
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) break;
        const marker = buf[i + 1];
        const segLen = buf.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xc3) {
          return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
        }
        if (segLen < 2) break;
        i += 2 + segLen;
      }
    }
  } catch {
    // Dimensions optional
  }
  return {};
}

export async function POST(req: NextRequest) {
  const denied = checkUpload(req);
  if (denied) return denied;
  try {
    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No file provided" }, { status: 400 });
    }

    const name = file.name || "uploaded-file";
    const mimeType = file.type || "application/octet-stream";
    const lower = name.toLowerCase();
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    if (buffer.byteLength > 12 * 1024 * 1024) {
      return NextResponse.json({ error: "File must be under 12 MB" }, { status: 400 });
    }

    if (mimeType.startsWith("image/") || /\.(?:png|jpe?g|webp|gif)$/i.test(lower)) {
      const dims = getImageDimensions(buffer, mimeType);
      const previewUrl =
        buffer.byteLength <= 2.5 * 1024 * 1024
          ? `data:${mimeType};base64,${buffer.toString("base64")}`
          : null;
      const dimLabel = dims.width && dims.height ? `${dims.width}×${dims.height}px` : "Image";
      return NextResponse.json({
        name,
        kind: "image",
        mimeType,
        sizeBytes: buffer.byteLength,
        summary: `${dimLabel} scanned`,
        previewUrl,
        extractedText: `[Attached Image: ${name} (${dimLabel}, ${Math.round(buffer.byteLength / 1024)} KB)]`,
      });
    }

    if (mimeType === "application/pdf" || lower.endsWith(".pdf")) {
      const parsed = parsePdfBuffer(buffer);
      return NextResponse.json({
        name,
        kind: "pdf",
        mimeType,
        sizeBytes: buffer.byteLength,
        summary: parsed.summary,
        extractedText: parsed.extractedText,
      });
    }

    if (
      lower.endsWith(".xlsx") ||
      mimeType.includes("spreadsheetml")
    ) {
      const parsed = parseXlsxBuffer(buffer);
      return NextResponse.json({
        name,
        kind: "excel",
        mimeType,
        sizeBytes: buffer.byteLength,
        summary: parsed.summary,
        extractedText: parsed.extractedText,
      });
    }

    if (lower.endsWith(".xls")) {
      const printable = buffer
        .toString("latin1")
        .match(/[\x20-\x7E]{4,}/g)
        ?.slice(0, 120)
        .join(" | ");
      return NextResponse.json({
        name,
        kind: "excel",
        mimeType,
        sizeBytes: buffer.byteLength,
        summary: "Legacy .xls scanned",
        extractedText: printable?.slice(0, 4000) || `Spreadsheet attached: ${name}`,
      });
    }

    // CSV / TSV / TXT / MD / JSON fallback
    const text = buffer.toString("utf8");
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    return NextResponse.json({
      name,
      kind: lower.endsWith(".csv") || lower.endsWith(".tsv") ? "excel" : "document",
      mimeType,
      sizeBytes: buffer.byteLength,
      summary: `${lines.length} line${lines.length === 1 ? "" : "s"} scanned`,
      extractedText: text.slice(0, 5000),
    });
  } catch (error) {
    console.error("File scan failed:", error);
    return NextResponse.json({ error: "Failed to scan file" }, { status: 500 });
  }
}

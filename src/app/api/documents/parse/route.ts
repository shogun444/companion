import { type NextRequest, NextResponse } from "next/server";
import { localDemoOnly } from "@/lib/local-demo";
import {
  PDF_MAX_BYTES,
  PDF_UPLOAD_MESSAGES,
  PdfParseError,
  parsePdf,
  validatePdfUpload,
} from "@/lib/documents/pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function fail(status: number, message: string) {
  return NextResponse.json({ error: message }, { status, headers: NO_STORE });
}

/** Stateless: parses the uploaded PDF and returns its pages; nothing is kept. */
export async function POST(req: NextRequest) {
  if (req.headers.get("sec-fetch-site") === "cross-site") {
    return fail(403, "Cross-site requests are not allowed.");
  }
  const denied = localDemoOnly(req);
  if (denied) return denied;

  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > PDF_MAX_BYTES + 64 * 1024) {
    return fail(413, PDF_UPLOAD_MESSAGES.tooLarge);
  }

  let file: FormDataEntryValue | null;
  try {
    file = (await req.formData()).get("file");
  } catch {
    return fail(400, PDF_UPLOAD_MESSAGES.missing);
  }
  if (!(file instanceof File)) return fail(400, PDF_UPLOAD_MESSAGES.missing);

  const name = file.name || "document.pdf";
  if (file.size > PDF_MAX_BYTES) return fail(413, PDF_UPLOAD_MESSAGES.tooLarge);

  const bytes = new Uint8Array(await file.arrayBuffer());
  const check = validatePdfUpload({ name, size: bytes.byteLength }, bytes.subarray(0, 8));
  if (!check.ok) return fail(check.status, check.message);

  try {
    const parsed = await parsePdf(bytes);
    return NextResponse.json(
      {
        name,
        pageCount: parsed.pageCount,
        pages: parsed.pages,
        scannedLikely: parsed.scannedLikely,
        truncated: parsed.truncated,
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    if (error instanceof PdfParseError) {
      return fail(error.code === "timeout" ? 422 : 400, error.message);
    }
    return fail(500, "This PDF could not be read.");
  }
}

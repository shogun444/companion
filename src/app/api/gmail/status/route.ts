import { NextResponse } from "next/server";
import { loadGmailConfig } from "@/lib/gmail/config";
import { cookieJar } from "@/lib/gmail/session";
import { NO_STORE_HEADERS, handleStatus } from "@/lib/gmail/status-core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const jar = await cookieJar();
  const { status, body } = handleStatus(new URL(request.url), jar, loadGmailConfig());
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

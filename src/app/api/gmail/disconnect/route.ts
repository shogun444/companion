import { NextResponse } from "next/server";
import { loadGmailConfig } from "@/lib/gmail/config";
import { revokeToken } from "@/lib/gmail/google";
import { cookieJar } from "@/lib/gmail/session";
import { NO_STORE_HEADERS, handleDisconnect } from "@/lib/gmail/status-core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const jar = await cookieJar();
  const { status, body } = await handleDisconnect(request, jar, loadGmailConfig(), {
    revoke: (token) => revokeToken(token),
  });
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

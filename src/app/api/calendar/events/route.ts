import "server-only";
import { loadGmailConfig } from "@/lib/gmail/config";
import { refreshAccessToken } from "@/lib/gmail/google";
import { applyCookies, requestCookieJar } from "@/lib/gmail/oauth-flow";
import { handleCreateEvents } from "@/lib/calendar/routes-core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const jar = requestCookieJar(request);
  const res = await handleCreateEvents(request, jar, {
    cfg: loadGmailConfig(),
    refresh: refreshAccessToken,
  });
  return applyCookies(res, jar);
}

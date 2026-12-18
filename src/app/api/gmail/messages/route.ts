import "server-only";
import { loadGmailConfig } from "@/lib/gmail/config";
import { refreshAccessToken } from "@/lib/gmail/google";
import { handleListMessages } from "@/lib/gmail/messages-core";
import { applyCookies, requestCookieJar } from "@/lib/gmail/oauth-flow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const jar = requestCookieJar(request);
  const res = await handleListMessages(request, jar, {
    cfg: loadGmailConfig(),
    refresh: refreshAccessToken,
  });
  return applyCookies(res, jar);
}

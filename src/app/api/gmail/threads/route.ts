import "server-only";
import { loadGmailConfig } from "@/lib/gmail/config";
import { refreshAccessToken } from "@/lib/gmail/google";
import { applyCookies, requestCookieJar } from "@/lib/gmail/oauth-flow";
import { handleListThreads } from "@/lib/gmail/threads-core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const jar = requestCookieJar(request);
  const res = await handleListThreads(request, jar, {
    cfg: loadGmailConfig(),
    refresh: refreshAccessToken,
  });
  return applyCookies(res, jar);
}

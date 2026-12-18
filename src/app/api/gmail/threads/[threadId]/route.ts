import "server-only";
import { loadGmailConfig } from "@/lib/gmail/config";
import { refreshAccessToken } from "@/lib/gmail/google";
import { applyCookies, requestCookieJar } from "@/lib/gmail/oauth-flow";
import { handleGetThread } from "@/lib/gmail/threads-core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ threadId: string }> },
): Promise<Response> {
  const { threadId } = await params;
  const jar = requestCookieJar(request);
  const res = await handleGetThread(request, jar, threadId, {
    cfg: loadGmailConfig(),
    refresh: refreshAccessToken,
  });
  return applyCookies(res, jar);
}

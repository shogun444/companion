import "server-only";
import { loadGmailConfig } from "@/lib/gmail/config";
import { refreshAccessToken } from "@/lib/gmail/google";
import { handleGetMessage } from "@/lib/gmail/messages-core";
import { applyCookies, requestCookieJar } from "@/lib/gmail/oauth-flow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ messageId: string }> },
): Promise<Response> {
  const { messageId } = await params;
  const jar = requestCookieJar(request);
  const res = await handleGetMessage(request, jar, messageId, {
    cfg: loadGmailConfig(),
    refresh: refreshAccessToken,
  });
  return applyCookies(res, jar);
}

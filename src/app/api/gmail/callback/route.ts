import "server-only";
import { verifyIdToken } from "@/lib/gmail/google";
import { applyCookies, handleCallback, requestCookieJar } from "@/lib/gmail/oauth-flow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const jar = requestCookieJar(request);
  const res = await handleCallback(request, jar, { verifyIdToken });
  return applyCookies(res, jar);
}

import "server-only";
import { applyCookies, requestCookieJar, startAuth } from "@/lib/gmail/oauth-flow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request): Response {
  const jar = requestCookieJar(request);
  return applyCookies(startAuth(request, jar), jar);
}

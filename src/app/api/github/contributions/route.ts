import "server-only";
import { applyCookies, handleContributions, requestCookieJar } from "@/lib/github/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  // The per-user token may be refreshed, which rewrites the si_github cookie.
  const jar = requestCookieJar(request);
  return applyCookies(await handleContributions(request, jar), jar);
}

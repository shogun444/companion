import "server-only";
import { applyCookies, requestCookieJar, startGithubAuth } from "@/lib/github/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request): Response {
  const jar = requestCookieJar(request);
  return applyCookies(startGithubAuth(request, jar), jar);
}

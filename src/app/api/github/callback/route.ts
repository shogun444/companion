import "server-only";
import { applyCookies, handleGithubCallback, requestCookieJar } from "@/lib/github/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const jar = requestCookieJar(request);
  return applyCookies(await handleGithubCallback(request, jar), jar);
}

import "server-only";
import { applyCookies, disconnectGithub, requestCookieJar } from "@/lib/github/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const jar = requestCookieJar(request);
  return applyCookies(await disconnectGithub(request, jar), jar);
}

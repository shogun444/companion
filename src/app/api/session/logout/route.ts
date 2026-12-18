import "server-only";
import { loadGmailConfig } from "@/lib/gmail/config";
import { revokeToken } from "@/lib/gmail/google";
import { applyCookies, requestCookieJar } from "@/lib/gmail/oauth-flow";
import { revokeGithubConnection } from "@/lib/github/server";
import { handleLogout } from "@/lib/session/logout-core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const jar = requestCookieJar(request);
  const { status, body } = await handleLogout(request, jar, loadGmailConfig(), {
    revoke: (token) => revokeToken(token),
    revokeGithub: (j) => revokeGithubConnection(j),
  });
  const res = new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
  return applyCookies(res, jar);
}

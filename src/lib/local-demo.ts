const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function localDemoOnly(request: Request): Response | undefined {
  const authority = request.headers.get("host");
  const local = authority && URL.parse("http://" + authority);
  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (
    process.env.NODE_ENV === "development" &&
    process.env.OPENUI_LOCAL_DEMO === "1" &&
    !process.env.VERCEL &&
    local && loopback.has(local.hostname) && local.host === authority &&
    request.headers.get("origin") === local.origin &&
    request.headers.get("sec-fetch-site") !== "cross-site" &&
    !request.headers.has("forwarded") &&
    (!forwardedHost || forwardedHost === authority) &&
    (!forwardedFor || ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(forwardedFor))
  ) {
    return;
  }

  return Response.json(
    { error: { message: "Developer-key access is available from the local development workspace." } },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}

// These parsers never use developer credentials or read user storage.
export function checkUpload(request: Request) {
  const origin = URL.parse(request.headers.get("origin") ?? "");
  const site = request.headers.get("sec-fetch-site");
  if (!origin || origin.host !== request.headers.get("host") ||
      !["http:", "https:"].includes(origin.protocol) || (site && site !== "same-origin")) {
    return Response.json({ error: "Upload files from the app on this site." }, { status: 403 });
  }
}

export function uploadError(status: number, error: unknown, fallback: string) {
  if (status === 413) return "File too large. Try a smaller file or crop the screenshot.";
  if (typeof error === "object" && error && "message" in error) error = error.message;
  return typeof error === "string" && error ? error : fallback;
}

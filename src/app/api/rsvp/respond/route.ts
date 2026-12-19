import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isConfigError, loadGmailConfig } from "@/lib/gmail/config";
import { verifyRsvpToken } from "@/lib/gmail/rsvp-token";
import { recordRsvpResponse } from "@/lib/gmail/rsvp-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RespondSchema = z.object({
  token: z.string().min(20).max(4096),
  response: z.enum(["yes", "no"]),
});

/**
 * Explicit POST-only RSVP confirmation endpoint.
 * GET requests NEVER mutate RSVP state so link scanners / email prefetchers
 * cannot accidentally record a Yes or No response.
 */
export async function POST(request: Request): Promise<Response> {
  const cfg = loadGmailConfig();
  if (isConfigError(cfg)) {
    return NextResponse.json(
      { ok: false, error: "RSVP service is not configured on this server." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  let parsedBody: unknown;
  try {
    const rawText = await request.text();
    if (Buffer.byteLength(rawText, "utf8") > 16 * 1024) {
      return NextResponse.json(
        { ok: false, error: "Request body is too large." },
        { status: 413, headers: { "Cache-Control": "no-store" } },
      );
    }
    parsedBody = JSON.parse(rawText);
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid request body." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const parsed = RespondSchema.safeParse(parsedBody);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "Invalid RSVP confirmation." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const payload = verifyRsvpToken(parsed.data.token, cfg.sessionSecret);
  if (!payload) {
    return NextResponse.json(
      { ok: false, error: "This invitation link is invalid or has expired." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  let saved: Awaited<ReturnType<typeof recordRsvpResponse>>;
  try {
    saved = await recordRsvpResponse({
      rsvpId: payload.rsvpId,
      uid: payload.uid,
      response: parsed.data.response,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Could not save your RSVP response right now. Please try again." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!saved.ok) {
    return NextResponse.json(
      { ok: false, error: "This invitation link has been revoked by the host." },
      { status: 410, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      response: saved.record.response,
      updatedAt: saved.record.updatedAt,
      changed: saved.changed,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}

import "server-only";
import { isConfigError, loadGmailConfig } from "@/lib/gmail/config";
import { verifyRsvpToken } from "@/lib/gmail/rsvp-token";
import { readInvitation, readRsvpRecord } from "@/lib/gmail/rsvp-store";
import { RsvpConfirmClient } from "@/components/rsvp-confirm-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata = { referrer: "no-referrer", robots: { index: false, follow: false } };

/**
 * RSVP confirmation page.
 * Strictly read-only on GET: email security scanners prefetch links, so GET
 * NEVER records or mutates an RSVP choice. The user confirms via POST.
 */
export default async function RsvpPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ choice?: string }>;
}) {
  const { token: rawToken } = await params;
  const query = await searchParams;
  let token = "";
  try {
    token = decodeURIComponent(rawToken || "");
  } catch {
    token = "";
  }
  const suggestedChoice = query.choice === "yes" ? "yes" : query.choice === "no" ? "no" : undefined;

  const cfg = loadGmailConfig();
  if (isConfigError(cfg)) {
    return (
      <main style={{ minHeight: "100vh", background: "#f5f5f4", display: "grid", placeItems: "center", padding: 20 }}>
        <div style={{ maxWidth: 460, background: "#fff", border: "1px solid #ececea", borderRadius: 20, padding: 28, textAlign: "center", color: "#111" }}>
          <h1 style={{ margin: "0 0 8px", fontSize: 20, fontWeight: 700 }}>RSVP unavailable</h1>
          <p style={{ margin: 0, fontSize: 14, color: "#6b6b70" }}>This server does not have RSVP verification configured yet.</p>
        </div>
      </main>
    );
  }

  const payload = verifyRsvpToken(token, cfg.sessionSecret);
  if (!payload) {
    return (
      <main style={{ minHeight: "100vh", background: "#f5f5f4", display: "grid", placeItems: "center", padding: 20 }}>
        <div style={{ maxWidth: 460, background: "#fff", border: "1px solid #ececea", borderRadius: 20, padding: 28, textAlign: "center", color: "#111" }}>
          <h1 style={{ margin: "0 0 8px", fontSize: 20, fontWeight: 700 }}>Link expired or invalid</h1>
          <p style={{ margin: 0, fontSize: 14, color: "#6b6b70" }}>Please ask the sender for a fresh invitation link.</p>
        </div>
      </main>
    );
  }

  const existing = await readRsvpRecord(payload.rsvpId);
  const invitation = readInvitation(existing, cfg.sessionSecret);

  return (
    <main style={{ minHeight: "100vh", background: "#f5f5f4", display: "grid", placeItems: "center", padding: "32px 16px" }}>
      <RsvpConfirmClient
        token={token}
        suggestedChoice={suggestedChoice}
        initialResponse={existing?.response ?? null}
        revoked={Boolean(existing?.revoked)}
        event={{
          uid: payload.uid,
          title: payload.title,
          hostName: payload.hostName,
          date: payload.date,
          allDay: payload.allDay,
          start: payload.start,
          end: payload.end,
          endDate: payload.endDate,
          timezone: payload.timezone,
          location: payload.location,
          description: invitation?.body ?? payload.description,
          rsvpNote: payload.rsvpNote,
          heroImageUrl: invitation?.heroImageUrl ?? payload.heroImageUrl,
          agenda: invitation?.agenda ?? payload.agenda,
          highlightItems: invitation?.items,
        }}
      />
    </main>
  );
}

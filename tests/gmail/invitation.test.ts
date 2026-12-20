import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildGoogleCalendarUrl, buildIcsContent, foldIcsLine } from "../../src/lib/gmail/ics.ts";
import { buildInvitationSeed, detectInvitationIntent } from "../../src/lib/gmail/invitation.ts";
import { buildDraftEmail, renderInvitationContent } from "../../src/lib/gmail/export-email.ts";
import { earlierDraftResults } from "../../src/lib/gmail/send-flow.ts";
import { buildMessage } from "../../src/lib/gmail/rfc2822.ts";
import { createRsvpToken, hashRecipientScope, verifyRsvpToken } from "../../src/lib/gmail/rsvp-token.ts";
import { readRsvpRecord, recordRsvpResponse, revokeRsvp } from "../../src/lib/gmail/rsvp-store.ts";

const SECRET = "test-session-secret-that-is-at-least-32-chars-long";

test("detectInvitationIntent separates invitations from ordinary reports", () => {
  assert.equal(
    detectInvitationIntent({
      subject: "New Year's Day Outing at City Centre",
      body: "You're invited to join us on Jan 1, 2027 at 4:00 PM.",
    }),
    true,
  );
  assert.equal(
    detectInvitationIntent({
      subject: "Weekly Pull Request Report",
      body: "Here is your weekly digest and summary of your inbox.",
    }),
    false,
  );
});

test("buildIcsContent produces valid RFC 5545 timed and all-day events", () => {
  const timed = buildIcsContent(
    {
      title: "New Year's Outing, Siliguri; City Centre",
      date: "2027-01-01",
      allDay: false,
      start: "16:00",
      end: "18:30",
      timezone: "Asia/Kolkata",
      location: "City Centre Mall, Matigara",
      description: "Meet at main entrance\nBring tickets",
      organizerEmail: "host@example.com",
    },
    { nowMs: Date.UTC(2026, 11, 19, 12, 0, 0) },
  );
  assert.match(timed, /^BEGIN:VCALENDAR\r\n/);
  assert.match(timed, /DTSTART;TZID=Asia\/Kolkata:20270101T160000\r\n/);
  assert.match(timed, /DTEND;TZID=Asia\/Kolkata:20270101T183000\r\n/);
  assert.match(timed, /SUMMARY:New Year's Outing\\, Siliguri\\; City Centre\r\n/);
  assert.match(timed, /DESCRIPTION:Meet at main entrance\\nBring tickets\r\n/);
  assert.doesNotMatch(timed, /DESCRIPTION:.*\\\\n/);
  assert.match(timed, /ORGANIZER:mailto:host@example\.com\r\n/);

  const allDay = buildIcsContent({
    title: "New Year's Day",
    date: "2027-01-01",
    allDay: true,
    timezone: "Asia/Kolkata",
  });
  assert.match(allDay, /DTSTART;VALUE=DATE:20270101\r\n/);
  assert.match(allDay, /DTEND;VALUE=DATE:20270102\r\n/);

  assert.throws(() =>
    buildIcsContent({
      title: "Missing start",
      date: "2027-01-01",
      allDay: false,
      timezone: "Asia/Kolkata",
    }),
  );
});

test("foldIcsLine folds long UTF-8 lines at 75 octets", () => {
  const folded = foldIcsLine(`DESCRIPTION:${"A".repeat(140)}`);
  for (const line of folded.split("\r\n")) {
    assert.ok(Buffer.byteLength(line, "utf8") <= 75);
  }
});

test("buildGoogleCalendarUrl stays synchronized with event window", () => {
  const url = buildGoogleCalendarUrl({
    title: "Movie Night",
    date: "2027-01-01",
    allDay: false,
    start: "19:30",
    end: "22:00",
    timezone: "Asia/Kolkata",
    location: "INOX City Centre",
  });
  assert.ok(url?.startsWith("https://calendar.google.com/calendar/render?"));
  assert.ok(url?.includes("dates=20270101T193000%2F20270101T220000"));
  assert.ok(url?.includes("ctz=Asia%2FKolkata"));
});

test("buildDraftEmail renders invitation RSVP links and preserves CID img regex order", () => {
  const seed = buildInvitationSeed({
    subject: "New Year's Day Outing (Jan 1, 2027)",
    body: "Hi!\nLet's meet on Jan 1, 2027 at 4:00 PM.\nLocation: City Centre Mall",
  });
  const built = buildDraftEmail("Hope you can make it!", [], {
    invitation: { ...seed, heroImageUrl: "https://img.restaurantguru.com/w550/h320/test.jpg" },
    rsvpYesUrl: "https://example.com/rsvp/tok?choice=yes",
    rsvpNoUrl: "https://example.com/rsvp/tok?choice=no",
    icsAttached: true,
  });
  assert.match(built.html, /<img\s+src="https:\/\/img\.restaurantguru\.com\/w550\/h320\/test\.jpg"/i);
  assert.match(built.html, /Yes, I&rsquo;ll be there/);
  assert.match(built.html, /Sorry, I can&rsquo;t make it/);
  assert.match(built.html, /Add to Google Calendar/);
  assert.match(built.html, /\.ics\) attached/);
  assert.doesNotMatch(built.html, /<script/i);
  assert.doesNotMatch(built.html, /<form/i);
});

test("buildDraftEmail omits RSVP buttons on ordinary drafts and formats ratings cleanly", () => {
  const built = buildDraftEmail(
    "Hi,\n1. City Centre Mall (4.3/5) — Matigara\n- Hours: 10:30 AM – 9:30 PM",
  );
  assert.doesNotMatch(built.html, /Yes, I&rsquo;ll be there/);
  assert.match(built.html, /★ 4\.3\/5/);
  assert.match(built.html, /City Centre Mall/);
  assert.match(built.html, /Hours/);
});

test("Dhupguri outing draft renders 4 source-backed HTML venue cards with NO automatic RSVP", () => {
  const isInvite = detectInvitationIntent({
    subject: "New Year's Day Outing Plan in Dhupguri (Jan 1, 10 AM – 5 PM)",
    body: "Here's our Jan 1 Dhupguri sibling outing plan from 10:00 AM to 5:00 PM.",
  });
  assert.equal(isInvite, false);

  assert.equal(
    detectInvitationIntent({
      subject: "Dhupguri Outing Plan",
      body: "No RSVP needed — just sharing our Jan 1 plan.",
    }),
    false,
  );

  const dhupguriFollowUp = earlierDraftResults(
    [
      { id: "u1", role: "user", content: "find the top places in dhupguri" },
      { id: "a1", role: "assistant", content: "ReviewRankCard(\"Top Hangout\", \"Dhupguri\")" },
      { id: "u2", role: "user", content: "now draft a beautiful email and send it to me on 1st jan 10am to 5pm and show the best places" },
      { id: "a2", role: "assistant", content: "EmailComposerCard(...)" },
    ],
    3,
  );
  assert.equal(dhupguriFollowUp?.id, "a1");

  const unrelatedEmail = earlierDraftResults(
    [
      { id: "u1", role: "user", content: "find the top places in dhupguri" },
      { id: "a1", role: "assistant", content: "ReviewRankCard(\"Top Hangout\", \"Dhupguri\")" },
      { id: "u2", role: "user", content: "draft an email to my landlord about rent" },
      { id: "a2", role: "assistant", content: "EmailComposerCard(...)" },
    ],
    3,
  );
  assert.equal(unrelatedEmail, undefined);

  const dhupguriItems = [
    {
      name: "SMILING JUICE",
      subtitle: "Juice Bar & Casual Hangout · Dhupguri, West Bengal",
      address: "Dhupguri, West Bengal",
      rating: "4.8 · 4.8 on Google",
      priceRange: "₹150 – ₹350 for two",
      summary: "Standout 4.8 Google rating for its upbeat atmosphere and budget-friendly menu.",
      imageUrl: "https://img.restaurantguru.com/w550/h320/smiling-juice.jpg",
      mapsUrl: "https://www.google.com/maps/search/?api=1&query=SMILING+JUICE+Dhupguri",
      sourceUrls: [{ label: "Restaurant Guru", url: "https://restaurantguru.com/smiling-juice" }],
    },
    {
      name: "Café yugen",
      subtitle: "Café · Chinese, Korean & Pizza · Vivekananda Para",
      address: "Satsangha Para, Falakata Rd, Dhupguri",
      rating: "4.5 · 1,947+ votes",
      priceRange: "₹300 – ₹600 for two",
      summary: "Cozy decor, soothing lighting, and generous portions.",
      imageUrl: "https://img.restaurantguru.com/w550/h320/cafe-yugen.jpg",
      mapsUrl: "https://www.google.com/maps/search/?api=1&query=Cafe+yugen+Dhupguri",
      sourceUrls: [{ label: "Restaurant Guru", url: "https://restaurantguru.com/cafe-yugen" }],
    },
    {
      name: "COFFEE HUT",
      subtitle: "Coffeehouse · Dhupguri, West Bengal",
      address: "Dhupguri, West Bengal",
      rating: "4.4 · 48+ votes",
      priceRange: "₹200 – ₹450 for two",
      summary: "Easygoing spot for affordable coffee and quick bites.",
      mapsUrl: "https://www.google.com/maps/search/?api=1&query=COFFEE+HUT+Dhupguri",
      sourceUrls: [{ label: "Restaurant Guru", url: "https://restaurantguru.com/coffee-hut" }],
    },
    {
      name: "GOLPO",
      subtitle: "Café & Casual Dining · Dhupguri, West Bengal",
      address: "Dhupguri, West Bengal",
      rating: "4.3 · 20+ votes",
      priceRange: "₹250 – ₹500 for two",
      summary: "Warm, inviting café space made for long conversations.",
      mapsUrl: "https://www.google.com/maps/search/?api=1&query=GOLPO+Dhupguri",
      sourceUrls: [{ label: "Restaurant Guru", url: "https://restaurantguru.com/golpo" }],
    },
  ];

  const draft = buildDraftEmail(
    "Hi,\nHere is our relaxed New Year's Day outing plan in Dhupguri (10:00 AM – 5:00 PM).",
    dhupguriItems,
    { subject: "New Year's Day Outing Plan in Dhupguri (Jan 1, 10 AM – 5 PM)" },
  );

  // All 4 venue cards preserved, with real images kept where available, and zero RSVP UI.
  for (const item of dhupguriItems) {
    assert.ok(draft.html.toLowerCase().includes(item.name.toLowerCase()), `Missing card for ${item.name}`);
  }
  assert.match(draft.html, /4 curated picks/);
  assert.match(draft.html, /<img\s+src="https:\/\/img\.restaurantguru\.com\/w550\/h320\/smiling-juice\.jpg"/i);
  assert.match(draft.html, /<img\s+src="https:\/\/img\.restaurantguru\.com\/w550\/h320\/cafe-yugen\.jpg"/i);
  assert.doesNotMatch(draft.html, /Yes, I&rsquo;ll be there/);
  assert.doesNotMatch(draft.html, /Sorry, I can&rsquo;t make it/);
  assert.match(draft.html, /Open in Maps/);
  // Check full Patreon-style outing email with unified Itinerary + hero + 4 cards + Calendar CTA + RSVP card.
  const fullOuting = buildDraftEmail(
    [
      "Hi,",
      "Here is our Jan 1 Dhupguri sibling outing plan:",
      "10:00 AM – Morning Kickoff: Tapri - The Tea House or COFFEE HUT",
      "Start the day slow with warm tea or coffee.",
      "",
      "12:30 PM – Lunch: Café yugen (Satsangha Para, Falakata Rd)",
      "Cozy lighting and generous portions.",
      "",
      "3:00 PM – Afternoon Refreshers: SMILING JUICE",
      "Top-rated upbeat spot for fresh juices.",
    ].join("\n"),
    dhupguriItems,
    {
      subject: "New Year's Day Sibling Outing in Dhupguri (Jan 1, 10 AM – 5 PM)",
      invitation: {
        title: "Dhupguri Sibling Outing",
        date: "2027-01-01",
        allDay: false,
        start: "10:00",
        end: "17:00",
        timezone: "Asia/Kolkata",
        rsvpEnabled: true,
      },
      rsvpYesUrl: "https://example.com/rsvp/tok?choice=yes",
      rsvpNoUrl: "https://example.com/rsvp/tok?choice=no",
      icsAttached: true,
    },
  );
  assert.equal((fullOuting.html.match(/>Itinerary</g) ?? []).length, 1);
  assert.match(fullOuting.html, />Smiling Juice</);
  assert.match(fullOuting.html, /Afternoon Refreshers: Smiling Juice/);
  assert.doesNotMatch(fullOuting.html, /text-transform:uppercase|border:1px solid/);
  assert.match(fullOuting.html, /Add to Google Calendar/);
  assert.match(fullOuting.html, /4 curated stops/);
  assert.match(fullOuting.html, /Yes, I&rsquo;ll be there/);
  assert.match(fullOuting.html, /Sorry, I can&rsquo;t make it/);
  assert.match(fullOuting.html, /<img\s+src="https:\/\/img\.restaurantguru\.com\/w550\/h320\/smiling-juice\.jpg"/i);
});

test("a pasted itinerary table renders as one schedule and keeps the closing note", () => {
  const { markup } = renderInvitationContent([
    "**Itinerary**", "",
    "| **10:00 AM** | **Morning: Tapri** | Start with tea. |",
    "| --- | --- | --- |",
    "| **3:00 PM** | **SMILING JUICE** | Fresh juice. |",
    "See you soon!",
  ].join("\n"), []);
  assert.equal(markup.match(/Itinerary/g)?.length, 1);
  assert.match(markup, /10:00 AM[\s\S]+Morning: Tapri[\s\S]+Start with tea[\s\S]+Smiling Juice[\s\S]+Fresh juice[\s\S]+<\/table>[\s\S]+See you soon!/);
  assert.doesNotMatch(markup, /\*\*|\| ---/);
});

test("opened invitation keeps the itinerary once, preserves links and separates extras", () => {
  const { markup, extraAgenda } = renderInvitationContent(
    "3:00 PM – [SMILING JUICE](https://example.org/FOOD/ABCD)\nGrab a drink.\n\nSee you there!",
    [
      { name: "SMILING JUICE", mapsUrl: "https://example.org/map", imageUrl: "https://example.org/photo.jpg", sourceUrls: [] },
      { name: "Dessert <optional>", optional: true, sourceUrls: [] },
    ],
    [{ time: "3:00 PM", title: "SMILING JUICE" }],
  );
  assert.deepEqual(extraAgenda, []);
  assert.equal(markup.match(/3:00 PM/g)?.length, 1);
  assert.match(markup, /href="https:\/\/example.org\/FOOD\/ABCD"[^>]*>Smiling Juice</);
  assert.match(markup, /Featured stop[\s\S]+photo.jpg[\s\S]+More suggestions[\s\S]+Dessert &lt;optional&gt;/);
});

test("buildMessage wraps HTML + .ics attachment in multipart/mixed", () => {
  const ics = buildIcsContent({
    title: "Outing",
    date: "2027-01-01",
    allDay: true,
    timezone: "Asia/Kolkata",
  });
  const msg = buildMessage({
    from: "host@example.com",
    to: ["guest@example.com"],
    subject: "Invite",
    body: "See you there",
    html: "<p>See you there</p>",
    icsAttachment: { filename: "outing.ics", content: ics, method: "PUBLISH" },
  });
  assert.match(msg, /Content-Type: multipart\/mixed; boundary="si_mix_/);
  assert.match(msg, /Content-Type: multipart\/alternative; boundary="si_alt_/);
  assert.match(msg, /Content-Type: text\/calendar; charset="UTF-8"; method=PUBLISH; name="outing\.ics"/);
  assert.match(msg, /Content-Disposition: attachment; filename="outing\.ics"/);
});

test("RSVP token round-trip, tamper rejection, expiry, and durable store idempotency", async () => {
  const nowMs = Date.UTC(2026, 11, 19, 12, 0, 0);
  const { token, payload } = createRsvpToken(
    {
      uid: "invite-123@openui.companion",
      scope: "single",
      recipientHash: hashRecipientScope(["guest@example.com"]),
      title: "New Year Outing",
      date: "2027-01-01",
      allDay: false,
      start: "16:00",
      end: "18:00",
      timezone: "Asia/Kolkata",
      nowMs,
      ttlMs: 60 * 60 * 1000,
    },
    SECRET,
  );
  const verified = verifyRsvpToken(token, SECRET, nowMs + 1000);
  assert.ok(verified);
  assert.equal(verified?.rsvpId, payload.rsvpId);
  assert.equal(verifyRsvpToken(`${token}x`, SECRET, nowMs + 1000), null);
  assert.equal(verifyRsvpToken(token, SECRET, nowMs + 2 * 60 * 60 * 1000), null);

  const dir = await mkdtemp(path.join(os.tmpdir(), "rsvp-test-"));
  const storeFile = path.join(dir, "rsvp.json");
  try {
    assert.equal(await readRsvpRecord(payload.rsvpId, storeFile), null);
    const first = await recordRsvpResponse(
      { rsvpId: payload.rsvpId, uid: payload.uid, response: "yes", nowMs },
      storeFile,
    );
    assert.equal(first.ok, true);
    if (first.ok) assert.equal(first.changed, true);

    const dup = await recordRsvpResponse(
      { rsvpId: payload.rsvpId, uid: payload.uid, response: "yes", nowMs: nowMs + 500 },
      storeFile,
    );
    assert.equal(dup.ok, true);
    if (dup.ok) {
      assert.equal(dup.changed, false);
      assert.equal(dup.record.updateCount, 1);
    }

    const updated = await recordRsvpResponse(
      { rsvpId: payload.rsvpId, uid: payload.uid, response: "no", nowMs: nowMs + 1000 },
      storeFile,
    );
    assert.equal(updated.ok, true);
    if (updated.ok) {
      assert.equal(updated.changed, true);
      assert.equal(updated.record.response, "no");
      assert.equal(updated.record.updateCount, 2);
    }

    await revokeRsvp(payload.rsvpId, payload.uid, storeFile);
    const afterRevoke = await recordRsvpResponse(
      { rsvpId: payload.rsvpId, uid: payload.uid, response: "yes", nowMs: nowMs + 2000 },
      storeFile,
    );
    assert.deepEqual(afterRevoke, { ok: false, code: "revoked" });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

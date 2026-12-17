"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChannelFrame } from "@/lib/components/channel-frame";
import { ChatMockCard } from "@/lib/components/chat-mock-card";
import { DynamicIslandCard } from "@/lib/components/dynamic-island-card";
import { EmailComposerCard } from "@/lib/components/email-composer-card";
import { FullscreenHtmlView } from "@/lib/components/fullscreen-html-view";
import { downloadPngDataUrl, loadSavedSnaps, type SavedSnap } from "@/lib/saved-snaps";
import {
  ReviewRankCard,
  type RankedPlaceItem,
} from "@/lib/components/review-rank-card";

const SAMPLE_PLACES: RankedPlaceItem[] = [
  {
    rank: 1,
    name: "Lama by Yeti",
    overallScore: 4.7,
    priceRange: "₹₹",
    address: "Vega Circle Ext, Sevoke Rd",
    qualityScore: 4.8,
    cleanlinessScore: 4.6,
    valueScore: 4.5,
    highlightTag: "Most Loved",
    reviewCount: "828 reviews",
    peopleLove: ["Cozy dining", "Pork momos", "Thukpa"],
    verdict:
      "Standout Himalayan kitchen with spotless dining room and attentive staff.",
    reviews: [
      {
        author: "Anirban S.",
        rating: "4.6 / 5",
        snippet:
          "Fresh thukpa and momos; crisp tables and fast lunch service.",
        sourceName: "TripAdvisor",
        sourceUrl:
          "https://www.tripadvisor.com/Restaurants-g659789-Siliguri_Darjeeling_District_West_Bengal.html",
      },
    ],
  },
  {
    rank: 2,
    name: "Dakini Cafe",
    overallScore: 4.5,
    priceRange: "₹-₹₹",
    address: "BSF Rd, Salugara",
    qualityScore: 4.5,
    cleanlinessScore: 4.4,
    valueScore: 4.8,
    highlightTag: "Best Value",
    reviewCount: "1,157 reviews",
    peopleLove: ["Balcony seating", "Wood-fired pizza"],
    verdict: "Best value for money with clean balcony seating and wood-fired pizzas.",
    reviews: [
      {
        author: "Tenzin D.",
        rating: "4.5 / 5",
        snippet:
          "Unbeatable prices for the quality — great momos and cozy terrace.",
        sourceName: "Zomato",
        sourceUrl: "https://www.zomato.com/siliguri",
      },
    ],
  },
];

export default function GalleryPage() {
  const [snapshots, setSnapshots] = useState<SavedSnap[]>([]);

  useEffect(() => {
    const load = () => setSnapshots(loadSavedSnaps());
    const frame = requestAnimationFrame(load);
    window.addEventListener("smart-inbox:snaps-updated", load);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("smart-inbox:snaps-updated", load);
    };
  }, []);

  return (
    <main
      style={{
        minHeight: "100vh",
        background: "#f6f6f7",
        color: "#111111",
        padding: "32px 24px 64px",
      }}
    >
      <div style={{ maxWidth: 960, margin: "0 auto", display: "grid", gap: 28 }}>
        <header
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, color: "#9a9aa1" }}>
              SMART INBOX · OFFLINE COMPONENT GALLERY
            </div>
            <h1 style={{ fontSize: 26, fontWeight: 700, margin: "4px 0 0", letterSpacing: "-0.02em" }}>
              OpenUI Workspace &amp; 6 Channel Skins
            </h1>
          </div>

          <Link
            href="/"
            style={{
              background: "#111111",
              color: "#ffffff",
              textDecoration: "none",
              padding: "9px 16px",
              borderRadius: 9999,
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            Back to Workspace
          </Link>
        </header>

        {snapshots.length > 0 && (
          <section className="oui-saved-snaps" aria-labelledby="saved-snaps-title">
            <h2 id="saved-snaps-title" style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>Saved Snaps</h2>
            <ul>
              {snapshots.map((snapshot) => (
                <li key={snapshot.id}>
                  <strong>{snapshot.subject || snapshot.sender}</strong>
                  <button type="button" onClick={() => downloadPngDataUrl(snapshot.dataUrl, "openui-snapshot.png")}>
                    Download PNG
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section style={{ display: "grid", gap: 18 }}>
          <h2 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>
            iOS Dynamic Island &amp; Live Activity Widget
          </h2>
          <DynamicIslandCard initialMode="music" title="iOS Dynamic Island" />
        </section>

        <section style={{ display: "grid", gap: 18 }}>
          <h2 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>
            Interactive Platform Chat Mockups (Telegram, Apple Messages, WhatsApp, Discord)
          </h2>
          <ChatMockCard
            platform="telegram"
            contactName="Sarah"
            statusText="last seen recently"
            avatarText="S"
            messages={[
              { type: "date", label: "Yesterday" },
              { sender: "them", text: "Honestly, I don't even know what to say anymore.", time: "9:14 PM", read: true },
              { sender: "them", text: "I'm really upset right now and I need some space.", time: "9:16 PM", read: true },
              { sender: "me", text: "Sarah, I'm so sorry. Things spiraled yesterday and I messed up.", time: "9:28 PM", read: true },
              { type: "date", label: "Today" },
              { sender: "me", text: "Whenever you're ready, please get back to me.", time: "1:42 PM", read: true, replyToAuthor: "Sarah", replyToText: "I'm really upset right now and I need some space." },
            ]}
            simulatedReplies={[
              "I saw your messages. I'm still really hurt about yesterday, honestly.",
              "Can we talk at 7 PM tonight?",
            ]}
          />
          <ChatMockCard
            platform="imessage"
            contactName="Silly Geese"
            statusText="iMessage"
            avatarText="SG"
            messages={[
              { type: "date", label: "Today 11:20 AM" },
              { sender: "them", senderName: "Mark Disler", text: "Anyone have plans this weekend?", time: "11:20 AM", read: true },
              { sender: "me", text: "Flying down to my sister's place to see the babies 🥰", time: "11:22 AM", read: true, reaction: "❤️" },
              { sender: "me", text: "What about y'all?", time: "11:22 AM", read: true },
              { sender: "them", senderName: "Will Xu", text: "Nada for me either!", time: "11:25 AM", read: true },
            ]}
          />
          <ChatMockCard
            platform="whatsapp"
            contactName="Elena Rostova"
            statusText="online"
            avatarText="ER"
            messages={[
              { type: "date", label: "Today" },
              { sender: "them", text: "Checkout p95 latency spiked right after the 10:35 deploy. Roll back v2.4.1?", time: "10:42 AM", read: true },
              { sender: "me", text: "Rolling back v2.4.1 now — will verify recovery in 2m.", time: "10:43 AM", read: true },
            ]}
          />
          <ChatMockCard
            platform="discord"
            contactName="Sarah"
            statusText="Idle · Direct Message"
            avatarText="S"
            messages={[
              { type: "date", label: "Today" },
              { sender: "them", text: "I'm still pretty upset about how yesterday went.", time: "1:10 PM", read: true },
              { sender: "me", text: "Totally fair. Whenever you have 5 minutes, ping me here.", time: "1:12 PM", read: true, reaction: "🙏" },
            ]}
          />
        </section>

        <section style={{ display: "grid", gap: 18 }}>
          <h2 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>
            Channel Skins (With Live 2x PNG Snapshot Export)
          </h2>

          <ChannelFrame
            channel="gmail"
            sender="Shadow"
            handleOrEmail="shadow@main.com"
            timestamp="Today 4:00 PM · Meet"
            status="needs_reply"
          >
            <EmailComposerCard
              recipients={["shadow@main.com", "aman@koli.mail.com"]}
              subject="6-Month Landing Page Partnership ($10,000 Budget)"
              draft={`Hi Shadow and Aman,\n\nI'm excited to partner with you on the 6-month landing page project ($10,000 budget). Let's connect today at 4:00 PM to align on the scope, milestones, and next steps.\n\nGoogle Meet: https://meet.google.com/abc-defg-hijk\n\nBest regards,\nSayan`}
              summaryLeftLabel="Partnership"
              summaryLeftValue="$10,000 · 6 Months"
              summaryRightLabel="Meet Today"
              summaryRightValue="4:00 PM"
              helperText="Editable recipients, subject, tone selector, and Google Meet link."
              defaultTone="Concise"
            />
          </ChannelFrame>

          <ChannelFrame
            channel="imessage"
            sender="Showtime Alert"
            handleOrEmail="+1 (415) 555-0192"
            timestamp="Today 9:02 AM"
            status="needs_reply"
            incomingMessage="Tickets just opened for the movie you're tracking. 4:30 PM or 7:30 PM. Interested?"
            draftReply="Yeah, book for 2 — let's do 7:30 PM!"
          />

          <ChannelFrame
            channel="whatsapp"
            sender="Elena Rostova"
            handleOrEmail="+1 (415) 890-3312"
            timestamp="10:42 AM"
            status="needs_reply"
            incomingMessage="Checkout p95 latency spiked right after the 10:35 deploy. Roll back canary v2.4.1?"
            draftReply="Rolling back v2.4.1 now — will verify p95 recovery in 2 min."
          />

          <ChannelFrame
            channel="telegram"
            sender="Team Foodies"
            handleOrEmail="@siliguri_crew"
            timestamp="12:05 PM"
            status="sent"
            incomingMessage="Anyone pulled verified restaurant rankings in Siliguri by cleanliness, food, and value?"
            draftReply="Shared Lama by Yeti (9.1/10) + Dakini Cafe (8.9/10) with source links."
          />

          <ChannelFrame
            channel="discord"
            sender="Kaelen Vance"
            handleOrEmail="#design-systems"
            timestamp="Yesterday"
            status="needs_reply"
            incomingMessage="Posted the new SketchBoard fullscreen canvas prototype — let me know how the shape tools feel."
          />

          <ChannelFrame
            channel="slack"
            sender="Priya Nair"
            handleOrEmail="#ops-approvals"
            timestamp="Yesterday"
            status="archived"
            incomingMessage="Signed off on the 70/30 Gateway-to-Search budget allocation for Q4."
          />
        </section>

        <section style={{ display: "grid", gap: 14 }}>
          <h2 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>
            Source-Linked Place &amp; Store Ranking Card
          </h2>
          <ReviewRankCard
            title="Top Restaurants in Siliguri"
            location="Siliguri, West Bengal"
            category="Verified Web Reviews"
            items={SAMPLE_PLACES}
          />
        </section>

        <section style={{ display: "grid", gap: 14 }}>
          <h2 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>
            Fullscreen Interactive HTML Canvas Wrapper
          </h2>
          <FullscreenHtmlView title="Demo Interactive Widget" height={240}>
            <div
              style={{
                height: "100%",
                display: "grid",
                placeItems: "center",
                background: "radial-gradient(#e5e7eb 1px, transparent 1px)",
                backgroundSize: "18px 18px",
                padding: 24,
                textAlign: "center",
              }}
            >
              <div>
                <div style={{ fontSize: 16, fontWeight: 700 }}>
                  Click &quot;Fullscreen&quot; above to expand edge-to-edge
                </div>
                <div style={{ fontSize: 13, color: "#6e6e73", marginTop: 6 }}>
                  Supports games, Excalidraw-style canvases, and Escape-to-exit.
                </div>
              </div>
            </div>
          </FullscreenHtmlView>
        </section>
      </div>
    </main>
  );
}

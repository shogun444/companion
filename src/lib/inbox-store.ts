"use client";

import type { Results } from "./turn-results";
import type { ChannelType } from "@/lib/components/channel-frame";
import { itemSource, persistableItems } from "@/lib/gmail/persistence";
import type { DigestKind, GmailSource } from "@/lib/gmail/summary-context";
import { applyArchive, CURATED_SAMPLE_IDS } from "@/lib/sidebar-cleanup";

export { itemSource, persistableItems };

export type InboxChannel = ChannelType;
export type InboxStatus = "needs_reply" | "sent" | "archived";

export interface ThreadAttachment {
  name: string;
  kind: "pdf" | "excel" | "image" | "document";
  summary: string;
  previewUrl?: string | null;
}

export interface ThreadTurn extends Results {
  id: string;
  role: "user" | "assistant";
  content: string;
  leadIn?: string;
  lookupStatus?: string;
  timestamp: string;
  starred?: boolean;
  reactions?: Record<string, number>;
  attachments?: ThreadAttachment[];
  /** Metadata of Gmail threads summarized in this turn. Never holds bodies. */
  gmailSources?: GmailSource[];
  /** Built locally (no model call); excluded from later AI request context. */
  localOnly?: boolean;
  /** Reply draft built from a Gmail message. IDs only, never the original email. */
  gmailDraft?: { draftId: string; threadId: string; messageId: string; sent?: boolean };
  /** A model-generated draft card in this turn was sent through Gmail. */
  draftSent?: boolean;
  /** Metadata-only incoming / self-sent email receipt shown inline in My Assistant. */
  emailEvent?: {
    kind: "received" | "sent_to_self";
    messageId: string;
    threadId: string;
    subject: string;
    fromName: string;
    fromEmail: string;
    snippet: string;
    receivedAt: string;
    showDivider?: boolean;
  };
  /** Digest batch info for the continuation control. IDs and tokens only. */
  gmailBatch?: {
    kind: DigestKind;
    remaining: number;
    nextPageToken?: string;
    filter?: "inbox" | "unread";
  };
}

export interface InboxItem {
  id: string;
  slug: string;
  channel: InboxChannel;
  sender: string;
  handleOrEmail: string;
  subject?: string;
  timestamp: string;
  status: InboxStatus;
  messages: ThreadTurn[];
  /** Undefined means demo data. "gmail" items live in memory only. */
  source?: "gmail" | "demo";
  gmail?: { threadId: string; snippet?: string; messageCount?: number };
}

const STORAGE_KEY = "smart-inbox:threads:v12";

/** Reserved conversation opened by the sidebar Personal Assistant entry. */
export const GUITAR_ITEM_ID = "guitar-studio";
export const ASSISTANT_ITEM_ID = "assistant-home";

const SKETCH_HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, Inter, sans-serif; }
  body { margin: 0; height: 100vh; display: flex; flex-direction: column; background: #fbfbfd; color: #111; }
  .bar { display: flex; gap: 6px; padding: 10px 14px; border-bottom: 1px solid #ececee; background: #fff; align-items: center; flex-wrap: wrap; }
  .btn { border: 1px solid #e4e4e7; background: #f4f4f6; color: #111; border-radius: 9999px; padding: 5px 11px; font-size: 12px; font-weight: 600; cursor: pointer; }
  .btn.active { background: #111; color: #fff; border-color: #111; }
  canvas { flex: 1; width: 100%; height: 100%; background: radial-gradient(#e5e7eb 1px, transparent 1px); background-size: 18px 18px; cursor: crosshair; display: block; }
</style>
</head>
<body>
  <div class="bar">
    <button class="btn active" data-tool="pen">Pen</button>
    <button class="btn" data-tool="rect">Rect</button>
    <button class="btn" data-tool="circle">Circle</button>
    <button class="btn" data-tool="eraser">Eraser</button>
    <button class="btn" id="undo">Undo</button>
    <button class="btn" id="clear">Clear</button>
  </div>
  <canvas id="c"></canvas>
  <script>
    const c = document.getElementById('c');
    const ctx = c.getContext('2d');
    let tool = 'pen', drawing = false, sx = 0, sy = 0, snap = null;
    const history = [];
    function resize() {
      const data = c.width && c.height ? ctx.getImageData(0, 0, c.width, c.height) : null;
      c.width = c.clientWidth; c.height = c.clientHeight;
      if (data) ctx.putImageData(data, 0, 0);
    }
    window.addEventListener('resize', resize);
    resize();
    document.querySelectorAll('[data-tool]').forEach(b => {
      b.onclick = () => {
        document.querySelectorAll('[data-tool]').forEach(x => x.classList.remove('active'));
        b.classList.add('active'); tool = b.dataset.tool;
      };
    });
    document.getElementById('undo').onclick = () => {
      if (history.length) ctx.putImageData(history.pop(), 0, 0);
    };
    document.getElementById('clear').onclick = () => {
      history.push(ctx.getImageData(0, 0, c.width, c.height));
      ctx.clearRect(0, 0, c.width, c.height);
    };
    c.onpointerdown = e => {
      drawing = true; sx = e.offsetX; sy = e.offsetY;
      history.push(ctx.getImageData(0, 0, c.width, c.height));
      snap = ctx.getImageData(0, 0, c.width, c.height);
      if (tool === 'pen' || tool === 'eraser') { ctx.beginPath(); ctx.moveTo(sx, sy); }
    };
    c.onpointermove = e => {
      if (!drawing) return;
      const x = e.offsetX, y = e.offsetY;
      ctx.lineCap = 'round';
      if (tool === 'eraser') {
        ctx.strokeStyle = '#fbfbfd'; ctx.lineWidth = 18; ctx.lineTo(x, y); ctx.stroke();
      } else if (tool === 'pen') {
        ctx.strokeStyle = '#111111'; ctx.lineWidth = 2.5; ctx.lineTo(x, y); ctx.stroke();
      } else {
        ctx.putImageData(snap, 0, 0);
        ctx.strokeStyle = '#5865f2'; ctx.lineWidth = 2.2;
        if (tool === 'rect') ctx.strokeRect(sx, sy, x - sx, y - sy);
        if (tool === 'circle') {
          const r = Math.hypot(x - sx, y - sy);
          ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.stroke();
        }
      }
    };
    window.onpointerup = () => { drawing = false; };
  </script>
</body>
</html>`;

export const SEEDED_INBOX_ITEMS: InboxItem[] = [
  {
    id: "gmail-partnership",
    slug: "gmail-partnership",
    channel: "gmail",
    sender: "Shadow",
    handleOrEmail: "shadow@main.com",
    subject: "Freelance Partnership: Landing Page Project (6 Months | $10,000)",
    timestamp: "11:20 AM",
    status: "needs_reply",
    messages: [
      {
        id: "gmail-u1",
        role: "user",
        timestamp: "11:20 AM",
        content:
          "Draft an email to shadow@main.com and aman@koli.mail.com for the 6-month landing page partnership ($10,000 budget) with a Google Meet link today at 4:00 PM.",
      },
      {
        id: "gmail-a1",
        role: "assistant",
        timestamp: "11:20 AM",
        content: `root = Col([frame])
frame = ChannelFrame("gmail", "Shadow", "shadow@main.com", "Today 4:00 PM · Meet", null, "needs_reply", [
  EmailComposerCard(
    ["shadow@main.com", "aman@koli.mail.com"],
    "6-Month Landing Page Partnership ($10,000 Budget)",
    "Hi Shadow and Aman,\\n\\nI'm excited to partner with you on the 6-month landing page project ($10,000 budget). Let's connect today at 4:00 PM to align on the scope, milestones, and next steps.\\n\\nGoogle Meet: https://meet.google.com/abc-defg-hijk\\n\\nBest regards,\\nSayan",
    "Partnership",
    "$10,000 · 6 Months",
    "Meet Today",
    "4:00 PM",
    "Editable recipients, subject, tone selector, and Google Meet link.",
    "Concise"
  )
])`,
      },
    ],
  },
  {
    id: "sarah-telegram",
    slug: "telegram-sarah",
    channel: "telegram",
    sender: "Sarah",
    handleOrEmail: "@sarah · last seen recently",
    subject: "Sarah DM — Telegram Mock UI",
    timestamp: "1:42 PM",
    status: "needs_reply",
    messages: [
      {
        id: "tg-sarah-u1",
        role: "user",
        timestamp: "1:42 PM",
        content:
          "Open a Telegram DM with Sarah where she's upset and I'm asking her to get back to me.",
      },
      {
        id: "tg-sarah-a1",
        role: "assistant",
        timestamp: "1:42 PM",
        content: `root = Col([
  ChatMockCard(
    "telegram",
    "Sarah",
    "last seen recently",
    "S",
    [
      { type: "date", label: "Yesterday" },
      { sender: "them", text: "Honestly, I don't even know what to say anymore.", time: "9:14 PM", read: true },
      { sender: "them", text: "You said you'd make time to talk this through and then just disappeared again.", time: "9:15 PM", read: true },
      { sender: "them", text: "I'm really upset right now and I need some space.", time: "9:16 PM", read: true },
      { sender: "me", text: "Sarah, I'm so sorry. Things completely spiraled yesterday and I messed up.", time: "9:28 PM", read: true },
      { sender: "me", text: "Please don't shut me out. You mean a lot to me and I want to fix this.", time: "9:29 PM", read: true },
      { type: "date", label: "Today" },
      { sender: "me", text: "Hey Sarah, I know you're still really upset with me and I completely understand why.", time: "1:41 PM", read: true, replyToAuthor: "Sarah", replyToText: "I'm really upset right now and I need some space." },
      { sender: "me", text: "Whenever you're ready, please get back to me. Even if it's just for five minutes so I can apologize properly.", time: "1:42 PM", read: true }
    ],
    [
      "I saw your messages. I'm still really hurt about yesterday, honestly.",
      "I appreciate you reaching out instead of brushing it off, though. Can we talk at 7 PM?"
    ]
  )
])`,
      },
    ],
  },
  {
    id: "reviews-siliguri",
    slug: "restaurant-reviews",
    channel: "telegram",
    sender: "Food & Reviews",
    handleOrEmail: "Siliguri, West Bengal",
    subject: "Top Picks for Value & Cozy Ambience",
    timestamp: "12:05 PM",
    status: "needs_reply",
    messages: [
      {
        id: "rev-u1",
        role: "user",
        timestamp: "12:05 PM",
        content:
          "Where should we go for a cozy, high-value dinner in Siliguri tonight?",
      },
      {
        id: "rev-a1",
        role: "assistant",
        timestamp: "12:05 PM",
        content: `root = Col([
  ReviewRankCard("Top Picks for Value & Cozy Ambience", "Siliguri, West Bengal", "Verified Online Reviews", [
    {
      rank: 1,
      name: "Lama by Yeti",
      overallScore: 4.7,
      priceRange: "₹₹",
      address: "Vega Circle Ext, Sevoke Rd",
      lat: 26.7429,
      lng: 88.4352,
      cuisineOrCategory: "Tibetan & Himalayan",
      hoursNote: "Open · Closes 10:30 PM",
      imageUrl: "https://images.unsplash.com/photo-1565299507177-b0ac66763828?auto=format&fit=crop&w=480&q=80",
      qualityScore: 4.8,
      cleanlinessScore: 4.6,
      valueScore: 4.5,
      highlightTag: "Most Loved",
      reviewCount: "828 reviews",
      peopleLove: ["Cozy dining", "Pork momos", "Thukpa", "Friendly staff"],
      verdict: "Standout Tibetan & Himalayan kitchen with clean seating and balanced pricing.",
      highlights: [
        "Atmosphere: Calm modern dining room near Vega Circle with warm lighting.",
        "Popular Picks: Pork momos, thukpa, shyaphaley, and ginger tea."
      ],
      reviews: [
        {
          author: "Anirban S.",
          rating: "5.0 ★",
          snippet: "Outstanding thukpa and momos; spotless tables and super attentive service near Vega Circle.",
          sourceName: "TripAdvisor",
          sourceUrl: "https://www.tripadvisor.com/Restaurants-g659789-Siliguri_Darjeeling_District_West_Bengal.html"
        },
        {
          author: "Riya M.",
          rating: "4.7 ★",
          snippet: "Consistently hygienic kitchen and generous platters for relaxed group dinners.",
          sourceName: "Zomato",
          sourceUrl: "https://www.zomato.com/siliguri"
        }
      ]
    },
    {
      rank: 2,
      name: "Grains Pure Veg (Udaan)",
      overallScore: 4.7,
      priceRange: "₹₹",
      address: "2nd Mile, Sevoke Rd",
      lat: 26.7347,
      lng: 88.4317,
      cuisineOrCategory: "Pure Veg & Multi-Cuisine",
      hoursNote: "Open · Closes 10:45 PM",
      imageUrl: "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=480&q=80",
      qualityScore: 4.6,
      cleanlinessScore: 4.8,
      valueScore: 4.4,
      highlightTag: "Popular",
      reviewCount: "283 reviews",
      peopleLove: ["Spotless hygiene", "Family dining", "Paneer dishes"],
      verdict: "Hotel-grade hygiene by Udaan Clover with calm family dining and fresh thalis.",
      highlights: [
        "Cleanliness Leader: Highest-rated washroom and kitchen cleanliness on Sevoke Rd.",
        "Popular Picks: Paneer tikka masala, dal makhani, and sizzlers."
      ],
      reviews: [
        {
          author: "Prashant K.",
          rating: "4.8 ★",
          snippet: "Spotless restrooms and dining room; calm family atmosphere right off 2nd Mile.",
          sourceName: "TripAdvisor",
          sourceUrl: "https://www.tripadvisor.com/Restaurants-g659789-Siliguri_Darjeeling_District_West_Bengal.html"
        },
        {
          author: "Sneha R.",
          rating: "4.6 ★",
          snippet: "Consistent vegetarian preparation with warm hospitality and zero rush.",
          sourceName: "Zomato",
          sourceUrl: "https://www.zomato.com/siliguri"
        }
      ]
    },
    {
      rank: 3,
      name: "Dakini Cafe",
      overallScore: 4.5,
      priceRange: "₹200–₹600",
      address: "BSF Rd, Salugara",
      lat: 26.7621,
      lng: 88.4426,
      cuisineOrCategory: "Cafe & Himalayan Kitchen",
      hoursNote: "Open · Closes 9:30 PM",
      imageUrl: "https://images.unsplash.com/photo-1554118811-1e0d58224f24?auto=format&fit=crop&w=480&q=80",
      qualityScore: 4.5,
      cleanlinessScore: 4.4,
      valueScore: 4.8,
      highlightTag: "Best Value",
      reviewCount: "1,157 reviews",
      peopleLove: ["Balcony seating", "Wood-fired pizza", "Pocket-friendly"],
      verdict: "Best value for money with airy balcony hangout tables and pocket-friendly plates.",
      highlights: [
        "Atmosphere: Airy terrace seating ideal for casual evening hangouts.",
        "Popular Picks: Wood-fired pizzas, steamed momos, and iced latte."
      ],
      ticketPriceRange: "₹250 – ₹750 for two",
      bookingLinks: [
        { label: "Book on Zomato", url: "https://www.zomato.com/siliguri" },
        { label: "Book on Swiggy Dineout", url: "https://www.swiggy.com/dineout" }
      ],
      reviews: [
        {
          author: "Tenzin D.",
          rating: "4.5 ★",
          snippet: "Unbeatable prices for the quality — pocket-friendly menu and cozy clean balcony terrace.",
          sourceName: "Zomato",
          sourceUrl: "https://www.zomato.com/siliguri"
        },
        {
          author: "Arjun B.",
          rating: "4.7 ★",
          snippet: "Great evening hangout vibe with quick coffee and fresh wood-fired crusts.",
          sourceName: "TripAdvisor",
          sourceUrl: "https://www.tripadvisor.com/Restaurants-g659789-Siliguri_Darjeeling_District_West_Bengal.html"
        }
      ]
    },
    {
      rank: 4,
      name: "Barbeque Nation, Siliguri",
      overallScore: 4.4,
      priceRange: "₹₹₹",
      address: "PRM Sevoke 1, Bhanu Nagar",
      lat: 26.7302,
      lng: 88.4337,
      cuisineOrCategory: "Live Grill & Buffet",
      hoursNote: "Open · Closes 11:00 PM",
      imageUrl: "https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=480&q=80",
      qualityScore: 4.5,
      cleanlinessScore: 4.6,
      valueScore: 4.5,
      highlightTag: "Popular",
      reviewCount: "4,800+ reviews",
      peopleLove: ["Live table grill", "Unlimited buffet", "Group celebrations"],
      verdict: "Lively live-grill starters and generous unlimited buffet spreads great for groups.",
      highlights: [
        "Value Pick: Unlimited starters, mains, and kulfi counter.",
        "Popular Picks: Cajun spiced potatoes, grilled prawns, and gulab jamun."
      ],
      ticketPriceRange: "₹799 – ₹1,099 per guest",
      bookingLinks: [
        { label: "Reserve on Zomato", url: "https://www.zomato.com/siliguri" },
        { label: "Book Table Direct", url: "https://www.barbequenation.com/" }
      ],
      reviews: [
        {
          author: "Sourav P.",
          rating: "4.5 ★",
          snippet: "Attentive table staff and endless grill skewers — unbeatable for big group dinners.",
          sourceName: "Zomato",
          sourceUrl: "https://www.zomato.com/siliguri"
        },
        {
          author: "Neha G.",
          rating: "4.4 ★",
          snippet: "Live grill at the table plus kulfi bar makes birthdays effortless here.",
          sourceName: "TripAdvisor",
          sourceUrl: "https://www.tripadvisor.com/Restaurants-g659789-Siliguri_Darjeeling_District_West_Bengal.html"
        }
      ]
    },
    {
      rank: 5,
      name: "Dhaba by Amber",
      overallScore: 4.3,
      priceRange: "₹₹",
      address: "Saluja Residency, Hill Cart Rd",
      lat: 26.7124,
      lng: 88.4264,
      cuisineOrCategory: "North Indian & Tandoor",
      hoursNote: "Open · Closes 11:00 PM",
      imageUrl: "https://images.unsplash.com/photo-1585937421612-70a008356fbe?auto=format&fit=crop&w=480&q=80",
      qualityScore: 4.4,
      cleanlinessScore: 4.3,
      valueScore: 4.4,
      highlightTag: "Classic Pick",
      reviewCount: "3,760+ reviews",
      peopleLove: ["Butter chicken", "Tandoori platters", "Matka kulfi"],
      verdict: "Classic North Indian curries and buttery breads in a warmly styled interior near Sevoke More.",
      highlights: [
        "Location: Central Hill Cart Rd access near Sevoke More.",
        "Popular Picks: Tandoori platters, butter chicken, and matka kulfi."
      ],
      reviews: [
        {
          author: "Monika S.",
          rating: "4.4 ★",
          snippet: "Beautiful interior, friendly service, rich Mughlai gravies, and must-try matka kulfi.",
          sourceName: "TripAdvisor",
          sourceUrl: "https://www.tripadvisor.com/Restaurants-g659789-Siliguri_Darjeeling_District_West_Bengal.html"
        },
        {
          author: "Karan T.",
          rating: "4.3 ★",
          snippet: "Reliable North Indian comfort food right off Hill Cart Rd when you want a sit-down meal.",
          sourceName: "Zomato",
          sourceUrl: "https://www.zomato.com/siliguri"
        }
      ]
    }
  ], [
    { name: "Netaji Cabin", tag: "Heritage Cafe", note: "Old-school breakfast & crisp toast since decades", rating: 4.5 },
    { name: "Punjabi Kadhai", tag: "Family Favorite", note: "Popular dhaba-style curries on Sevoke Rd", rating: 4.4 }
  ], "place"),
  NextSteps([
    "Compare Lama by Yeti vs Dakini Cafe for couples",
    "Show cozy late-night dessert cafes near Sevoke Rd"
  ])
])`,
      },
    ],
  },
  {
    id: "mumbai-landmarks",
    slug: "mumbai-heritage",
    channel: "telegram",
    sender: "Mumbai Landmarks",
    handleOrEmail: "Mumbai, Maharashtra",
    subject: "Iconic Historical Places in Mumbai",
    timestamp: "1:15 PM",
    status: "needs_reply",
    messages: [
      {
        id: "mum-u1",
        role: "user",
        timestamp: "1:15 PM",
        content:
          "Show me iconic Mumbai landmarks worth visiting around sunset.",
      },
      {
        id: "mum-a1",
        role: "assistant",
        timestamp: "1:15 PM",
        content: `root = Col([
  ReviewRankCard("Iconic Landmarks & Heritage in Mumbai", "Mumbai, Maharashtra", "Historical & Cultural Places", [
    {
      rank: 1,
      name: "Gateway of India",
      overallScore: 4.7,
      priceRange: "Free Entry",
      address: "Apollo Bandar, Colaba, Mumbai",
      lat: 18.922,
      lng: 72.8347,
      cuisineOrCategory: "20th-Century Arch Monument",
      hoursNote: "Open 24 Hours",
      qualityScore: 4.8,
      cleanlinessScore: 4.9,
      valueScore: 4.8,
      highlightTag: "Most Loved",
      reviewCount: "95,000+ reviews",
      peopleLove: ["Arabian Sea breeze", "Sunrise photography", "Ferries to Elephanta"],
      culturalNote: "Completed in 1924 in Indo-Saracenic basalt, the Gateway of India became the symbolic threshold of Bombay—and on February 28, 1948, the last British troops marched through this very arch as an independent India looked forward.",
      verdict: "Mumbai's defining waterfront arch overlooking Mumbai Harbour, bustling with ferries, street photographers, and sea breeze.",
      highlights: [
        "Architecture: 26-meter yellow basalt arch blending Hindu and Islamic motifs.",
        "Best Time: Early morning golden hour (6:30 AM - 8:30 AM) before crowds arrive."
      ],
      reviews: [
        {
          author: "Vikram D.",
          rating: "4.8 ★",
          snippet: "Standing under the basalt arch at sunrise with boats bobbing across the harbour gives you real goosebumps.",
          sourceName: "TripAdvisor",
          sourceUrl: "https://www.tripadvisor.com/Attraction_Review-g304554-d311667-Reviews-Gateway_of_India-Mumbai_Maharashtra.html"
        },
        {
          author: "Meera N.",
          rating: "4.7 ★",
          snippet: "The energy here captures Mumbai's spirit—historic, welcoming, and vibrant all day long.",
          sourceName: "Google Reviews",
          sourceUrl: "https://www.google.com/maps/search/?api=1&query=Gateway+of+India+Mumbai"
        }
      ]
    },
    {
      rank: 2,
      name: "Chhatrapati Shivaji Maharaj Terminus",
      overallScore: 4.8,
      priceRange: "Free Exterior",
      address: "Fort, Mumbai",
      lat: 18.9398,
      lng: 72.8355,
      cuisineOrCategory: "UNESCO World Heritage Station",
      hoursNote: "Open 24 Hours · Best lit at dusk",
      qualityScore: 4.8,
      cleanlinessScore: 4.9,
      valueScore: 4.8,
      highlightTag: "Popular",
      reviewCount: "48,000+ reviews",
      peopleLove: ["Evening illumination", "Victorian Gothic domes", "Living railway pulse"],
      culturalNote: "Built in 1887 (designed by Frederick William Stevens with Indian artisans), CSMT fuses Victorian Italianate Gothic stonework with sandstone peacocks and Mughal domes—serving over 3 million commuters daily as living heritage.",
      verdict: "One of the world's grandest functioning railway stations, glowing in warm amber and gold lights every evening.",
      highlights: [
        "UNESCO Status: Designated World Heritage Site in 2004.",
        "Craftsmanship: Hand-carved gargoyles, stained glass arches, and central octagonal dome."
      ],
      reviews: [
        {
          author: "Sana K.",
          rating: "4.9 ★",
          snippet: "More intricate than a palace—watch it light up right after sunset from across DN Road.",
          sourceName: "TripAdvisor",
          sourceUrl: "https://www.tripadvisor.com/Attraction_Review-g304554-d321489-Reviews-Chhatrapati_Shivaji_Terminus-Mumbai_Maharashtra.html"
        },
        {
          author: "Dev A.",
          rating: "4.8 ★",
          snippet: "Stunning Gothic stonework and glowing evening facade—an absolute must-see in Fort.",
          sourceName: "Google Reviews",
          sourceUrl: "https://www.google.com/maps/search/?api=1&query=Chhatrapati+Shivaji+Maharaj+Terminus+Mumbai"
        }
      ]
    },
    {
      rank: 3,
      name: "Elephanta Caves",
      overallScore: 4.5,
      priceRange: "₹40–₹600 + Ferry",
      address: "Gharapuri Island, Mumbai Harbour",
      lat: 18.9633,
      lng: 72.9315,
      cuisineOrCategory: "Ancient Rock-Cut Cave Temples",
      hoursNote: "9:00 AM - 5:30 PM · Closed Mondays",
      qualityScore: 4.7,
      cleanlinessScore: 4.6,
      valueScore: 4.5,
      highlightTag: "Heritage Icon",
      reviewCount: "21,000+ reviews",
      peopleLove: ["Trimurti sculpture", "Harbour ferry ride", "Basalt cave halls"],
      culturalNote: "Carved directly out of solid dark Deccan basalt between the 5th and 7th centuries, these island sanctuary halls house the towering 20-foot Trimurti Sadashiva—linking ancient coastal India across more than 1,400 years of devotion.",
      verdict: "An unforgettable one-hour boat ride from the Gateway of India leading into serene hill-top rock-cut caves.",
      highlights: [
        "Centerpiece: Massive 6-meter three-faced Trimurti sculpture of Shiva.",
        "Ferry Note: Boats depart every 30 minutes from Gateway of India."
      ],
      ticketPriceRange: "₹40 (Indians) · ₹600 (Foreigners) + ₹260 Ferry",
      bookingLinks: [
        { label: "Book ASI Entry Ticket", url: "https://asi.payumoney.com/" },
        { label: "Ferry Pier Info", url: "https://www.google.com/maps/search/?api=1&query=Gateway+of+India+Ferry+Wharf+Mumbai" }
      ],
      reviews: [
        {
          author: "Rohan P.",
          rating: "4.6 ★",
          snippet: "Carving entire colonnaded halls into solid rock 1,500 years ago feels surreal in person.",
          sourceName: "TripAdvisor",
          sourceUrl: "https://www.tripadvisor.com/Attraction_Review-g304554-d311665-Reviews-Elephanta_Caves-Mumbai_Maharashtra.html"
        },
        {
          author: "Nidhi M.",
          rating: "4.5 ★",
          snippet: "Morning ferry breeze across Mumbai Harbour sets up the cave walk beautifully.",
          sourceName: "Google Reviews",
          sourceUrl: "https://www.google.com/maps/search/?api=1&query=Elephanta+Caves+Mumbai"
        }
      ]
    },
    {
      rank: 4,
      name: "Marine Drive",
      overallScore: 4.8,
      priceRange: "Free Entry",
      address: "Netaji Subhash Chandra Bose Rd, South Mumbai",
      lat: 18.9432,
      lng: 72.8235,
      cuisineOrCategory: "Art Deco Promenade",
      hoursNote: "Open 24 Hours · Sunset peak",
      qualityScore: 4.9,
      cleanlinessScore: 4.9,
      valueScore: 5.0,
      highlightTag: "Most Loved",
      reviewCount: "110,000+ reviews",
      peopleLove: ["Queen's Necklace lights", "Art Deco skyline", "Late-night sea breeze"],
      culturalNote: "Built on reclaimed coastal land in the 1920s and framed by the world's second-largest ensemble of Art Deco buildings, Marine Drive's 3.6 km curve glows like a string of pearls—earning the beloved nickname 'Queen's Necklace.'",
      verdict: "Mumbai's living room along the Arabian Sea where locals, students, and travelers gather every evening.",
      highlights: [
        "Walkability: Seamless seafront promenade connecting Nariman Point to Chowpatty.",
        "Vibe: Magical golden-hour sunsets and cooling ocean wind."
      ],
      reviews: [
        {
          author: "Aditi V.",
          rating: "4.9 ★",
          snippet: "Nothing beats sitting on the tetrapods at dusk with hot chai watching the skyline light up.",
          sourceName: "Google Reviews",
          sourceUrl: "https://www.google.com/maps/search/?api=1&query=Marine+Drive+Mumbai"
        },
        {
          author: "Farhan K.",
          rating: "4.8 ★",
          snippet: "The Queen's Necklace curve lit up at twilight feels like the heart of South Mumbai.",
          sourceName: "TripAdvisor",
          sourceUrl: "https://www.tripadvisor.com/Attraction_Review-g304554-d311668-Reviews-Marine_Drive-Mumbai_Maharashtra.html"
        }
      ]
    }
  ], [
    { name: "Taj Mahal Palace", tag: "1903 Icon", note: "Historic waterfront hotel built by Jamsetji Tata opposite Gateway", rating: 4.8 },
    { name: "Kala Ghoda Art Precinct", tag: "Culture Walk", note: "19th-century museums, galleries & heritage cafes in Fort", rating: 4.6 }
  ], "trip"),
  NextSteps([
    "Build a 4:30 PM to 9:00 PM Colaba & Marine Drive walking loop",
    "Check best sunset rooftop cafes near Gateway of India"
  ])
])`,
      },
    ],
  },
  {
    id: "imessage-tickets",
    slug: "messages-concierge",
    channel: "imessage",
    sender: "Showtime Alert",
    handleOrEmail: "+1 (415) 555-0192",
    subject: "Movie ticket drop — 4:30 PM / 7:30 PM",
    timestamp: "9:02 AM",
    status: "needs_reply",
    messages: [
      {
        id: "im-u1",
        role: "user",
        timestamp: "9:02 AM",
        content: "Tickets opened for 4:30 PM or 7:30 PM — help me pick 2 seats and reply on Messages.",
      },
      {
        id: "im-a1",
        role: "assistant",
        timestamp: "9:02 AM",
        leadIn: "Two center seats (Row C · C6 & C7) just opened for 7:30 PM — reply right in iMessage below.",
        content: `root = Col([
  ChatMockCard(
    "imessage",
    "Showtime Alert",
    "iMessage",
    "SA",
    [
      { type: "date", label: "Today 9:02 AM" },
      { sender: "them", text: "Tickets just opened for the movie you're tracking. 4:30 PM or 7:30 PM. Two center seats in Row C (C6 & C7) are open — want them?", time: "9:02 AM", read: true },
      { sender: "me", text: "Yeah, book for 2", time: "9:03 AM", read: true },
      { sender: "me", text: "Let's do 7:30 PM", time: "9:03 AM", read: true }
    ],
    [
      "Locked in Row C (C6 & C7) for 7:30 PM — e-tickets sent to your wallet!",
      "4:30 PM also has center Row D seats open if you change your mind."
    ],
    null,
    "light",
    "Yeah, book Row C (C6 & C7) for 7:30 PM!"
  )
])`,
      },
    ],
  },
  {
    id: "whatsapp-deploy",
    slug: "whatsapp-deploy",
    channel: "whatsapp",
    sender: "Elena Rostova",
    handleOrEmail: "+1 (415) 890-3312",
    subject: "Canary v2.4.1 latency alert",
    timestamp: "10:42 AM",
    status: "needs_reply",
    messages: [
      {
        id: "wa-u1",
        role: "user",
        timestamp: "10:42 AM",
        content: "Elena pinged on WhatsApp about canary v2.4.1 latency — what should I reply?",
      },
      {
        id: "wa-a1",
        role: "assistant",
        timestamp: "10:42 AM",
        leadIn: "Checkout p95 jumped to 840ms after v2.4.1 — review and send your update on WhatsApp below.",
        content: `root = Col([
  ChatMockCard(
    "whatsapp",
    "Elena Rostova",
    "online",
    "ER",
    [
      { type: "date", label: "Today" },
      { sender: "them", text: "Checkout p95 latency jumped to 840ms right after the 10:35 deploy.", time: "10:41 AM", read: true },
      { sender: "them", text: "Should we roll back canary v2.4.1 before lunch traffic hits?", time: "10:42 AM", read: true },
      { sender: "me", text: "Rolling back v2.4.1 now — will verify checkout p95 drops below 250ms.", time: "10:43 AM", read: true, replyToAuthor: "Elena Rostova", replyToText: "Should we roll back canary v2.4.1 before lunch traffic hits?" }
    ],
    [
      "On it — Grafana shows error rate dropping already, p95 is back to 215ms!",
      "Thanks for jumping on that quickly."
    ],
    null,
    "dark",
    "Rolling back v2.4.1 now — checking p95 in 2 min."
  )
])`,
      },
    ],
  },
  {
    id: "discord-sketch",
    slug: "sketchboard-canvas",
    channel: "discord",
    sender: "Design Systems",
    handleOrEmail: "#canvas-prototypes",
    subject: "Interactive SketchBoard Canvas",
    timestamp: "Yesterday",
    status: "needs_reply",
    messages: [
      {
        id: "dc-u1",
        role: "user",
        timestamp: "Yesterday",
        content: "Open an Excalidraw-style canvas where I can draw shapes, erase, and expand Fullscreen.",
      },
      {
        id: "dc-a1",
        role: "assistant",
        timestamp: "Yesterday",
        leadIn: "Opened your interactive SketchBoard canvas—draw freehand or shapes inline, or click Fullscreen to expand edge-to-edge.",
        content: `root = Col([
  HtmlView(${JSON.stringify(SKETCH_HTML)}, 560, "SketchBoard Live Canvas")
])`,
      },
    ],
  },
  {
    id: "slack-budget",
    slug: "slack-ops",
    channel: "slack",
    sender: "Ops Approvals",
    handleOrEmail: "#ops-approvals",
    subject: "Q4 Gateway & Search Budget Split",
    timestamp: "Yesterday",
    status: "needs_reply",
    messages: [
      {
        id: "sl-u1",
        role: "user",
        timestamp: "Yesterday",
        content: "Where's our monthly AI Gateway & Search spend going right now?",
      },
      {
        id: "sl-a1",
        role: "assistant",
        timestamp: "Yesterday",
        leadIn:
          "You're averaging $1,200/mo across OpenUI Gateway inference and Web Review Search. Adjust the split below before approving.",
        content: `root = Col([slk])
$corePct = 70
$reply = "Approved at " + $corePct + "/" + (100 - $corePct) + " Gateway-to-Search split ($" + @Round(1200 * $corePct / 100) + "/mo Gateway)."
slk = ChannelFrame("slack", "Ops Approvals", "#ops-approvals", "Yesterday", null, "needs_reply", [
  Slider($corePct, 20, 90, 5, "Gateway Inference Share", "%"),
  Table(["Bucket", "Share", "Monthly USD"], [
    ["OpenUI Gateway", $corePct + "%", "$" + @Round(1200 * $corePct / 100)],
    ["Web Review Search", (100 - $corePct) + "%", "$" + @Round(1200 * (100 - $corePct) / 100)]
  ]),
  Row([
    Button("Archive", @ArchiveItem("Budget approved"), "soft", null, "md", "archive"),
    Button("Approve in Slack", @SendDmReply("slack", "#ops-approvals", $reply), "solid", "primary", "md", "send")
  ], 10, "center", "between", true)
], "gradient", "Read from Gateway Billing •0617 and Search Quota •1009. Ninety days of API usage categorized against your $1,200/mo cap.", [
  { label: "Budget Cap", value: "$1,200", sublabel: "per month", tone: "default" },
  { label: "Gateway", value: "$840", sublabel: "70% share", tone: "blue" },
  { label: "Saved", value: "$180", sublabel: "15% under cap", tone: "green" }
])`,
      },
    ],
  },
  {
    id: "ios-dynamic-island",
    slug: "ios-dynamic-island",
    channel: "imessage",
    sender: "iOS Live Widgets",
    handleOrEmail: "Dynamic Island",
    subject: "iOS Dynamic Island Showcase",
    timestamp: "Yesterday",
    status: "needs_reply",
    messages: [
      {
        id: "di-u1",
        role: "user",
        timestamp: "Yesterday",
        content: "Show an interactive iOS Dynamic Island component with Live Activity mode pills.",
      },
      {
        id: "di-a1",
        role: "assistant",
        timestamp: "Yesterday",
        content: `root = Col([
  DynamicIslandCard("music", "iOS Dynamic Island")
])`,
      },
    ],
  },
];

export function loadInboxItems(): InboxItem[] {
  if (typeof window === "undefined") return SEEDED_INBOX_ITEMS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return SEEDED_INBOX_ITEMS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return SEEDED_INBOX_ITEMS;
    }
    // Defense in depth: never restore live Gmail data from storage.
    const stored = persistableItems(parsed as InboxItem[]);
    return stored.length === 0 ? SEEDED_INBOX_ITEMS : stored;
  } catch {
    return SEEDED_INBOX_ITEMS;
  }
}

/**
 * Writes only demo items to localStorage. Returns the full `items` array,
 * including in-memory Gmail items, because callers feed it back into React state.
 */
export function saveInboxItems(items: InboxItem[]): InboxItem[] {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(persistableItems(items)),
      );
    } catch {
      // Ignore storage quota errors safely.
    }
  }
  return items;
}

export function appendThreadTurn(
  items: InboxItem[],
  itemId: string,
  turn: ThreadTurn,
): InboxItem[] {
  // Idempotent by turn id: re-appending the same turn never duplicates it.
  const next = items.map((item) =>
    item.id === itemId && !item.messages.some((m) => m.id === turn.id)
      ? { ...item, messages: [...item.messages, turn] }
      : item,
  );
  return saveInboxItems(next);
}

/**
 * One active draft per chat: removes the chat's unsent Gmail draft turns,
 * then appends `turn`. Sent drafts stay as history.
 */
export function replaceDraftTurn(items: InboxItem[], itemId: string, turn: ThreadTurn): InboxItem[] {
  const next = items.map((item) =>
    item.id === itemId
      ? {
          ...item,
          messages: [...item.messages.filter((m) => !m.gmailDraft || m.gmailDraft.sent === true), turn],
        }
      : item,
  );
  return saveInboxItems(next);
}

/** Marks a Gmail draft turn as sent (only after Gmail returned a message ID). */
export function markDraftTurnSent(items: InboxItem[], draftId: string): InboxItem[] {
  const next = items.map((item) =>
    item.messages.some((m) => m.gmailDraft?.draftId === draftId)
      ? {
          ...item,
          messages: item.messages.map((m) =>
            m.gmailDraft?.draftId === draftId ? { ...m, gmailDraft: { ...m.gmailDraft, sent: true } } : m,
          ),
        }
      : item,
  );
  return saveInboxItems(next);
}

/** Marks the generated draft card in a turn as sent (only after Gmail returned a message ID). */
export function markTurnDraftSent(items: InboxItem[], turnId: string): InboxItem[] {
  if (!items.some((item) => item.messages.some((m) => m.id === turnId))) return items;
  const next = items.map((item) =>
    item.messages.some((m) => m.id === turnId)
      ? { ...item, messages: item.messages.map((m) => (m.id === turnId ? { ...m, draftSent: true } : m)) }
      : item,
  );
  return saveInboxItems(next);
}

export function markItemSent(items: InboxItem[], id: string): InboxItem[] {
  const next = items.map((item) =>
    item.id === id ? { ...item, status: "sent" as const } : item,
  );
  return saveInboxItems(next);
}

export function markItemArchived(items: InboxItem[], id: string): InboxItem[] {
  const next = items.map((item) =>
    item.id === id ? { ...item, status: "archived" as const } : item,
  );
  return saveInboxItems(next);
}

/** Reverses an archive (sidebar cleanup or user archive). */
export function markItemUnarchived(items: InboxItem[], id: string): InboxItem[] {
  const next = items.map((item) =>
    item.id === id && item.status === "archived" ? { ...item, status: "needs_reply" as const } : item,
  );
  return saveInboxItems(next);
}

export function addInboxItem(items: InboxItem[], item: InboxItem): InboxItem[] {
  const next = [item, ...items];
  return saveInboxItems(next);
}

export function toggleTurnStar(
  items: InboxItem[],
  itemId: string,
  turnId: string,
): InboxItem[] {
  const next = items.map((item) =>
    item.id === itemId
      ? {
          ...item,
          messages: item.messages.map((m) =>
            m.id === turnId ? { ...m, starred: !m.starred } : m,
          ),
        }
      : item,
  );
  return saveInboxItems(next);
}

export function toggleTurnReaction(
  items: InboxItem[],
  itemId: string,
  turnId: string,
  emoji: string,
): InboxItem[] {
  const next = items.map((item) => {
    if (item.id !== itemId) return item;
    return {
      ...item,
      messages: item.messages.map((m) => {
        if (m.id !== turnId) return m;
        const current = { ...(m.reactions ?? {}) };
        if (current[emoji]) {
          delete current[emoji];
        } else {
          current[emoji] = 1;
        }
        return { ...m, reactions: current };
      }),
    };
  });
  return saveInboxItems(next);
}

export function resetInboxDemo(): InboxItem[] {
  // Non-curated samples come back archived (hidden but recoverable).
  const hidden = SEEDED_INBOX_ITEMS.filter((item) => !CURATED_SAMPLE_IDS.includes(item.id)).map((item) => item.id);
  return saveInboxItems(applyArchive(SEEDED_INBOX_ITEMS, hidden));
}

# companion-

**A Muse-inspired generative UI workspace & multi-domain decision companion built with OpenUI.**

> **Suggested GitHub Repo Description:**  
> `Muse-inspired generative UI workspace powered by OpenUI — turning chats, reviews, bookings, product comparisons, and live HTML apps into interactive surfaces with zero chat-wall friction.`

---

## Why `companion-`

Plain chat dumps walls of text and Markdown tables when you are trying to compare restaurants, pick a moisturizer, check nearby cinema showtimes, mock up a message, or dive into a complex topic.

`companion-` (`smart-inbox`) replaces plain chat replies with **two-mode visual routing** on top of `@openuidev/react-lang` and OpenUI Gateway:

1. **Unscoped Single-Topic Deep Dives (`EntityDeepDiveCard`)** — Queries like *"Tell me about Avengers: Doomsday"* render a blurred hero poster banner, a narrative summary, 4 metadata stat tiles, a 3–4 card multi-image visual highlights gallery, interactive client-side faction/category filter tabs (`0ms` filtering), callout cards, clickable web sources, and `NextSteps` follow-up cards.
2. **Scoped Comparisons & Local Lookups (`DecisionCard` / `ReviewRankCard`)** — Queries across **movies**, **places/restaurants**, **trips**, and **products** (skincare, creams, electronics) adapt polymorphically:
   - **Movies:** Vertical `96x128` posters, release metadata, newcomer plot synopsis, ticket price tiers (`Classic`, `Prime`, `Recliner`), clickable nearby cinema chips pinned on a live interactive map, and direct `Book on BookMyShow` / `Book on District` handoffs.
   - **Products:** Rounded `96x96` photos, `Best for` pill, active ingredients/spec chips, 3 horizontal score bars (`Quality / Efficacy`, `Safety / Build`, `Value`), verified buyer review cards, and buy links—with the map kept closed automatically.
   - **Places & Trips:** Static venue cards, cultural/historical notes, `People love this` chips, clickable review quotes (`TripAdvisor`, `Zomato`, `Google`), and a split-screen interactive map with category emoji pins (`🍿`, `🍽️`, `☕`, `🏛️`, `🏨`, `🌿`, `🌊`).
3. **Platform-Native Communication & Live Apps** — Includes `ChannelFrame`, `EmailComposerCard` (Gmail pills + instant `Concise` / `Warm` / `Formal` / `Casual` tone switching), `ChatMockCard` (single-pane interactive Telegram, Apple Messages, WhatsApp, Discord, and Slack mockups with `Simulate Reply`), `DynamicIslandCard` (interactive iOS Live Activities), `FullscreenHtmlView` (portaled edge-to-edge HTML/Canvas mini-apps), and 2x PNG snapshot exports (`Saved Snaps`).

---

## Architecture Overview

```text
Browser Workspace (src/components/cloud-chat.tsx)
├── Collapsible Sidebar & Command Palette (Cmd+K / Ctrl+Shift+K)
├── Persistent Multi-Turn Feed + Muse Lead-In Narrative
├── OpenUI <Renderer> (@openuidev/react-lang)
│   ├── EntityDeepDiveCard   (unscoped topic boards, >= 5 images, group filter tabs)
│   ├── DecisionCard         (polymorphic movie / product / place / trip cards)
│   ├── NextSteps            (clickable Muse follow-up prompt cards -> @ToAssistant)
│   ├── EmailComposerCard    (Gmail pill recipients, metric strip, tone selector)
│   ├── ChatMockCard         (Telegram, iMessage, WhatsApp, Discord, Slack mockups)
│   ├── DynamicIslandCard    (interactive iOS Dynamic Island & Live Activity pills)
│   ├── ChannelFrame         (native channel chrome + gradient metric header + 2x PNG snap)
│   └── FullscreenHtmlView   (portaled edge-to-edge HtmlView canvas/game runner)
└── Coordinate-Gated Split Map (src/lib/components/place-map-panel.tsx)
    ├── Category emoji markers + in-map horizontal review detail sheet
    └── Opens automatically only when valid lat/lng pins are present

Next.js App Router APIs
├── POST /api/chat           (streamText + generateSystemPrompt cloud:true + appTools)
│   ├── universal_lookup     (OpenUI web search + >= 5 deduplicated images + Nominatim geo)
│   ├── lookup_booking_options (real cinema/venue availability + nearby fallbacks + URLs)
│   ├── search_reviews       (live review snippet & source URL lookup)
│   ├── search_entity_images (parallel entity photo resolution)
│   └── get_weather          (Open-Meteo weather lookup)
├── POST /api/geocode        (Nominatim geocoding for spatial place pins)
└── GET  /api/place-photo    (OpenUI image search + Wikipedia REST image fallback)
```

---

## Key Files

| Area | Path | Purpose |
| :--- | :--- | :--- |
| **OpenUI Library & Spec** | `src/lib/library.ts` | Extends `@openuidev/intelligent-ui-library` with `DecisionCard`, `ReviewRankCard`, `EntityDeepDiveCard`, `NextSteps`, `ChannelFrame`, `ChatMockCard`, `EmailComposerCard`, `DynamicIslandCard`, `FullscreenHtmlView`, and custom actions. |
| **Prompt Routing Rules** | `src/lib/prompt-options.ts` | Enforces two-mode visual routing (`EntityDeepDiveCard` vs. `DecisionCard`), `NextSteps` follow-ups, and anti-hallucination 3-stage booking rules. |
| **Server Search Tools** | `src/lib/tools.ts` | Defines `universal_lookup`, `lookup_booking_options`, `search_reviews`, `search_entity_images`, and `get_weather`. |
| **Chat API Route** | `src/app/api/chat/route.ts` | Streams OpenUI Lang over Vercel AI SDK `streamText` using OpenUI Gateway (`THESYS_API_KEY`) and `src/generated/spec.json`. |
| **Workspace Shell** | `src/components/cloud-chat.tsx` | Multi-turn Muse canvas, coordinate-gated split map drawer, `Saved Snaps`, `Cmd+K` bar, and `@ToAssistant` action dispatch. |
| **Thread Seed & Store** | `src/lib/inbox-store.ts` | Pre-seeded multi-channel threads with `localStorage` persistence (`smart-inbox:threads:v10`). |

---

## Local Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure environment variables:**  
   Ensure `.env` contains your OpenUI Gateway key (`.env*` is already ignored in `.gitignore`):
   ```bash
   npx @openuidev/cli@latest generate-api-key
   ```
   ```env
   THESYS_API_KEY=...
   DEMO_USER_ID=demo-user
   APP_ID=smart-inbox
   ```
3. **Regenerate OpenUI spec & run dev server:**
   ```bash
   npm run generate
   npm run dev
   ```
4. **Typecheck & production build:**
   ```bash
   npx tsc --noEmit
   npm run build
   ```

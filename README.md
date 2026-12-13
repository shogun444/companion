# companion-

A calm, Muse-inspired generative UI companion powered by **OpenUI** and **Next.js**. Instead of dumping walls of text or plain Markdown tables, every prompt renders directly into interactive cards, live apps, native message mockups, and spatial maps.

---

## Highlights

- **Deep-Dive Boards (`EntityDeepDiveCard`)** — Unscoped questions (*"Tell me about Avengers: Doomsday"*) render a hero banner, 4 summary stat tiles, a multi-image visual highlights grid, interactive faction/topic filter tabs, clickable sources, and follow-up suggestions.
- **Universal Decision Cards (`DecisionCard` / `ReviewRankCard`)** — Scoped lookups adapt automatically by domain:
  - **Movies & Showtimes:** Movie posters, newcomer plot synopsis, ticket tiers (`Classic` / `Prime` / `Recliner`), nearby cinema chips pinned on the map, and booking links.
  - **Products & Skincare:** Photos, `Best for` highlights, ingredient/spec pills, 3-axis score bars, verified buyer review quotes, and buy links (with the map kept closed).
  - **Places & Trips:** Ranked picks, cultural context, `People love this` tags, clickable reviews, and an interactive split-screen map with category emoji pins (`🍿`, `🍽️`, `☕`, `🏛️`, `🏨`).
- **Next Steps (`NextSteps`)** — Clickable Muse-style follow-up prompt cards after answers to keep exploring in one tap.
- **Native Channels & Live Canvas** — Interactive Gmail composer with tone pills, single-pane Telegram / iMessage / WhatsApp / Discord / Slack mockups with reply simulation, iOS Dynamic Island widget, fullscreen HTML/Canvas apps, and 2x PNG snapshots (`Saved Snaps`).

---

## Tech Stack

- **Framework:** Next.js 16 (App Router) + React 19 + TypeScript
- **Generative UI:** `@openuidev/react-lang`, `@openuidev/intelligent-ui-library`, `@openuidev/server`, OpenUI Gateway (`THESYS_API_KEY`)
- **AI & Search:** Vercel AI SDK (`streamText`) + OpenUI Web & Image Search + Nominatim Geocoding

---

## Project Structure

- `src/components/cloud-chat.tsx` — Main workspace UI, split-screen map drawer, and action handlers
- `src/lib/library.ts` — Custom OpenUI components and action definitions
- `src/lib/prompt-options.ts` — Routing rules and OpenUI Lang few-shot examples
- `src/lib/tools.ts` — Server tools (`universal_lookup`, `lookup_booking_options`, `search_reviews`, `search_entity_images`, `get_weather`)
- `src/lib/components/` — Custom React cards (`EntityDeepDiveCard`, `DecisionCard`, `NextSteps`, `PlaceMapPanel`, `EmailComposerCard`, `ChatMockCard`, `DynamicIslandCard`, `ChannelFrame`, `FullscreenHtmlView`)
- `src/app/api/` — Streaming `/api/chat`, `/api/geocode`, and `/api/place-photo` routes

---

## Quick Start

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure `.env`** (`.env*` is git-ignored)
   ```env
   THESYS_API_KEY=your_openui_key
   DEMO_USER_ID=demo-user
   APP_ID=smart-inbox
   ```

3. **Generate OpenUI spec & start dev server**
   ```bash
   npm run generate
   npm run dev
   ```

4. **Typecheck & build**
   ```bash
   npx tsc --noEmit
   npm run build
   ```

# companion-

A minimal, multi-surface generative UI companion built with **OpenUI** and **Next.js**. Instead of dumping walls of text or plain Markdown tables, `companion-` renders every prompt directly into interactive decision boards, comparison cards, native communication mockups, spatial maps, and live fullscreen apps.

---

## Why `companion-`

- **Two-Mode Visual Routing** — Automatically picks the right interactive layout instead of flat text:
  - **Single-Topic Deep Dives (`EntityDeepDiveCard`):** Unscoped questions (*"Tell me about Avengers: Doomsday"*) render a hero banner, 4 metadata stat tiles, a multi-image visual highlights grid, interactive client-side filter tabs (`0ms` filtering), callouts, clickable sources, and follow-up cards.
  - **Scoped Domain Comparisons (`DecisionCard` / `ReviewRankCard`):** Polymorphic comparisons across **movies** (posters, newcomer synopsis, ticket price tiers, nearby cinema pins, booking links), **products** (photos, `Best for`, active specs, 3-axis progress bars, verified buyer quotes), and **places/trips** (ranked cards, cultural context, `People love this` pills, verified reviews).
- **Coordinate-Gated Split Map (`PlaceMapPanel`)** — Automatically opens alongside spatial queries with category emoji pins (`🍿`, `🍽️`, `☕`, `🏛️`, `🏨`, `🌿`, `🌊`), isolated wheel & keyboard zoom, and an interactive detail sheet with a horizontal review carousel; stays hidden automatically for non-spatial topics like skincare or electronics.
- **Interactive Follow-Ups (`NextSteps`)** — Renders contextual follow-up prompt cards below answers to continue exploring in one click.
- **Native Channels & Live Apps** — Built-in Gmail composer with recipient pills and tone switching (`EmailComposerCard`), single-pane Telegram / Apple Messages / WhatsApp / Discord / Slack DM mockups with live reply simulation (`ChatMockCard`), interactive activity states (`DynamicIslandCard`), portaled fullscreen HTML/Canvas runner (`FullscreenHtmlView`), and 2x PNG snapshots (`Saved Snaps`).

---

## Tech Stack

- **Framework:** Next.js 16 (App Router), React 19, TypeScript
- **Generative UI:** `@openuidev/react-lang`, `@openuidev/intelligent-ui-library`, `@openuidev/server`
- **Streaming & Search:** Vercel AI SDK (`streamText`), OpenUI Gateway Web & Image Search, Nominatim Geocoding

---

## Key Structure

- `src/components/cloud-chat.tsx` — Multi-turn companion canvas, split map drawer, command bar (`Cmd+K`), and `Saved Snaps`
- `src/lib/library.ts` — Custom OpenUI components (`EntityDeepDiveCard`, `DecisionCard`, `ReviewRankCard`, `NextSteps`, `ChannelFrame`, `ChatMockCard`, `EmailComposerCard`, `DynamicIslandCard`, `FullscreenHtmlView`) and actions
- `src/lib/prompt-options.ts` — Two-mode visual routing rules and OpenUI Lang examples
- `src/lib/tools.ts` — Multi-image `universal_lookup`, 3-stage `lookup_booking_options`, `search_reviews`, `search_entity_images`, and `get_weather`
- `src/lib/components/` — Modular React surfaces backing every custom OpenUI component
- `src/app/api/` — `/api/chat` streaming route, `/api/geocode`, and `/api/place-photo`

---

## Quick Start

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Add `.env`** (`.env*` is git-ignored)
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

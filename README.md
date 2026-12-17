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

- `src/components/cloud-chat.tsx` — Multi-turn companion canvas, split map drawer, command bar (`Cmd+K`)
- `src/lib/library.ts` — Custom OpenUI components (`EntityDeepDiveCard`, `DecisionCard`, `ReviewRankCard`, `NextSteps`, `ChannelFrame`, `ChatMockCard`, `EmailComposerCard`, `DynamicIslandCard`, `FullscreenHtmlView`) and actions
- `src/lib/prompt-options.ts` — Two-mode visual routing rules and OpenUI Lang examples
- `src/lib/tools.ts` — Multi-image `universal_lookup`, 3-stage `lookup_booking_options`, `search_reviews`, `search_entity_images`, and `get_weather`
- `src/lib/components/` — Modular React surfaces backing every custom OpenUI component
- `src/app/api/` — `/api/chat` streaming route, `/api/geocode`, and `/api/place-photo`

---

## Local buildathon demo

1. Run `npm install`.
2. Copy `.env.example` to `.env`. Add a server API key from the [Thesys Console](https://console.thesys.dev/keys) as `THESYS_API_KEY`.
3. Run `npm run dev` and open the loopback URL printed by Next.js. The script regenerates the OpenUI spec before starting.

The workspace opens directly. Choose a Gateway model in the composer and send a prompt. Sidebar conversations, the model preference, and Gallery snapshots persist in the current browser origin. To see earlier browser history, use the same hostname and port. The original OpenUI Cloud thread adapter still handles the Gateway conversation context. Keep any existing `APP_ID` or `DEMO_USER_ID` values to retain that scope.

Authentication, database storage, object storage, and per-user provider credentials are unnecessary for this demo.

### Gmail connector (demo)

The Connectors page (`/connectors`) links one allowlisted test Gmail account with read-only access. Tokens live in encrypted, HTTP-only cookies scoped to the current browser. There is no database. Real sending is disabled; the "Send via Gmail" button stays visible but inactive.

Google Cloud setup:

1. Create an OAuth client of type **Web application**.
2. Add the authorized redirect URI exactly `http://localhost:3000/api/gmail/callback`.
3. Keep the OAuth consent screen in **Testing** mode and add the test account as a test user.
4. The app requests the scopes `openid`, `https://www.googleapis.com/auth/userinfo.email`, and `https://www.googleapis.com/auth/gmail.readonly`.

Set these in `.env` yourself (see `.env.example`): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `GMAIL_SESSION_SECRET` (at least 32 random characters), and `GMAIL_ALLOWED_ACCOUNTS` (comma-separated). The legacy names `ClientID` / `Clientsecret` still work as fallbacks.

Open the app at `http://localhost:3000`, not `127.0.0.1`. OAuth cookies are host-scoped, so the connect flow redirects to the `GOOGLE_REDIRECT_URI` origin.

Note: the `.env*` rule in `.gitignore` also ignores `.env.example`. Adjust it if you want the example file committed.

### Verify

Run `npm run typecheck`, `npm test`, and `npm run build`. Use `npm run dev` for live inference checks.

The demo launcher binds Next.js to `127.0.0.1`. The chat and Cloud token routes require the local launcher and same-origin loopback requests. Production builds disable developer-key generation and frontend-token minting. Keep the development server private and avoid exposing it through a public tunnel or reverse proxy. A public inference deployment requires enforced quotas and a hard spending limit.

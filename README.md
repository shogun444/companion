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

The Connectors page (`/connectors`) connects a Gmail account with read-only access first. Sending is a separate, incremental grant (**Allow sending**), and every send needs a final preview and an explicit confirmation. Tokens live in encrypted, HTTP-only cookies bound to the browser's app session. There is no database. **Log out** revokes every connector on the browser.

Google Cloud setup:

1. Create an OAuth client of type **Web application**.
2. Add the authorized redirect URI exactly `http://localhost:3000/api/gmail/callback`.
3. Enable the **Gmail API** and the **Google Calendar API**.
4. On the OAuth consent screen, add the scopes `openid`, `https://www.googleapis.com/auth/userinfo.email`, `https://www.googleapis.com/auth/gmail.readonly`, `https://www.googleapis.com/auth/gmail.send`, and `https://www.googleapis.com/auth/calendar.events`.
5. Keep the consent screen in **Testing** mode and add every demo account as a test user. The Gmail scopes are restricted: making the app public requires Google's restricted-scope verification (including a security assessment).

Set these in `.env` yourself (see `.env.example`): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, and `GMAIL_SESSION_SECRET` (at least 32 random characters). The legacy names `ClientID` / `Clientsecret` still work as fallbacks.

Multi-user flags:

- `GMAIL_ALLOWED_ACCOUNTS`: comma-separated addresses allowed to connect or a standalone `*` for any verified account.
- `GMAIL_ALLOW_ANY_ACCOUNT=1` (with the allowlist empty): any verified Google account that the OAuth client permits may connect. In Testing mode that is still only the listed test users.
- `GMAIL_SEND_ALLOWLIST` (optional): use a standalone `*` for unrestricted To/Cc, or list allowed recipient addresses.

Set `GOOGLE_REDIRECT_URI` to the HTTPS production origin plus `/api/gmail/callback` and register that exact URL in Google Cloud. On Vercel production, a loopback callback falls back to the project production domain. Local .env changes do not configure Vercel.

Open the app at `http://localhost:3000`, not `127.0.0.1`. OAuth cookies are host-scoped, so the connect flow redirects to the `GOOGLE_REDIRECT_URI` origin.

Note: the `.env*` rule in `.gitignore` also ignores `.env.example`. Adjust it if you want the example file committed.

### GitHub connector (demo)

The GitHub views read contributions, pull requests, reviews, and bounty evidence through `/api/github/*`. Each browser connects its own GitHub account through a GitHub App user authorization. There is no shared developer token.

1. Create a GitHub App at [github.com/settings/apps/new](https://github.com/settings/apps/new) (or under an organization's Developer settings).
   - **Callback URL**: `http://localhost:3000/api/github/callback` (or your deployed origin plus `/api/github/callback`).
   - **Expire user authorization tokens**: on. User tokens then last 8 hours and the app refreshes them with the refresh token.
   - **Request user authorization (OAuth) during installation**: optional.
   - **Webhook**: not needed; uncheck "Active".
   - **Repository permissions**, all read-only: Metadata, Contents, Pull requests, Issues.
2. Copy the app's Client ID and generate a client secret. Set `GITHUB_APP_CLIENT_ID` and `GITHUB_APP_CLIENT_SECRET` in `.env`. `GITHUB_REDIRECT_URI` is optional and defaults to the `GOOGLE_REDIRECT_URI` origin plus `/api/github/callback`. `GMAIL_SESSION_SECRET` must be set too, because the GitHub cookie is encrypted with a key derived from it.
3. Restart the server, open `/connectors`, and choose **Connect GitHub**.

Public data works as soon as a user connects. Private repository data needs the app installed on those repositories or organizations; a user token can only read what both the user and the installation can access.

Tokens live only in an encrypted, HttpOnly `si_github` cookie bound to the browser's app session. **Disconnect** (and **Log out**) revokes the grant. Responses are cached in memory for 5 minutes per app session and token. Bounty awards and payments are never marked verified, because no award record source is connected.

### Manual setup

- Google Cloud: the OAuth client, APIs, scopes, and test users above.
- GitHub App: created as above.
- Env names (values only in `.env`): `THESYS_API_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `GMAIL_SESSION_SECRET`, `GMAIL_ALLOWED_ACCOUNTS`, `GMAIL_ALLOW_ANY_ACCOUNT`, `GMAIL_SEND_ALLOWLIST`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_REDIRECT_URI` (optional).
- Restart the dev server after editing `.env`.
- Open the app at `http://localhost:3000`.

### Demo checklist

**Assistant and answer types**

1. Open Personal Assistant, give it a name, then try "rename yourself to X" and "reset your name".
2. Every card opens with a one-line acknowledgement of the specific request, never a fixed sentence.
3. "What is GenUI?" answers in plain prose with no cards.
4. "Sam Altman" renders an entity profile (`EntityDeepDiveCard`) from the lookup.
5. "Interstellar" renders a movie profile.
6. "Create a button" renders a button that works (for example, a click count).

**Gmail**

1. On `/connectors`, connect an allowed account.
2. Ask "Check my Gmail". Confirm the consent dialog. A digest card appears.
3. Ask "Find my Stripe invoice". The app shows real matches or "No matching emails". Missing invoice fields show "Unknown".
4. Open an email in the drawer and choose **Draft reply**. Accept the consent prompt. The composer fills with the real sender and subject; automated or no-reply senders show a warning first.
5. Edit the draft, then ask "Send this email". If sending is not granted yet, choose **Allow sending** and return.
6. Check the final preview and choose **Send**. Success shows only after Gmail confirms it. Verify the message in Gmail's **Sent** folder.
7. Draft a reply, edit it in the card, then type "Send it". The edited text opens in one confirmation; confirm once and it sends once.
8. Ask "Send this to myself". The draft goes to the connected address after the same confirmation.
9. Send reasons: with Gmail disconnected, expired, without send permission, with an empty or invalid recipient, or with an empty body, **Send** explains why and offers the fix (Connect, Reconnect, Allow sending, Fix recipient, Edit message). A failed send offers **Try again**.

**Export**

- Ask "Find cafes in Darjeeling", then "Email these places to myself". Preview the HTML email and choose **Send to myself**.
- After a places answer, "Add these places to my calendar" renders a calendar plan with no invented times.

**GitHub** (requires the GitHub App and **Connect GitHub** on `/connectors`)

- "How many contributions did I make in 2026?"
- "Which PRs were merged?"
- "What did reviewers say about my PRs?"
- "What did CodeRabbit comment on?"
- "What bounties did I receive?" The card shows bounty evidence per PR and a note that no payout is verified, because no award record source is connected.
- "Show my PRs in thesysdev" → use the merged / open / closed chips → "What did reviewers say?" stays scoped to thesysdev → "Open this PR" opens the selected PR.
- Public profile lookup: "Show shogun444's PRs" lists that user's public PRs.

**Documents**

- Upload a CSV and ask "Plot monthly revenue".
- CSV: ask for several charts in one answer, ask a follow-up, switch to another chat and back (charts still render), then **Remove file**.
- Upload a PDF and ask "Key findings on page 8".

**Calendar**

1. Grant Calendar access on `/connectors` (or with "Add Calendar access" on the plan).
2. Ask "Add my weekly routine: dips and pull-ups, push and legs, rest, repeating; cook chicken daily for 100 g protein; code 5 hours a day".
3. A compact grouped plan appears. Times the app picked are labeled "Suggested"; reminders default to 15 minutes. Use an event's **Edit** disclosure to change it.
4. Choose **Add to Google Calendar**, check the final confirmation, and choose **Create N events**.
5. Open the created events from their links. Retrying the same plan shows "Already existed".

### Verify

Run `npm run typecheck`, `npm test`, and `npm run build`. Use `npm run dev` for live inference checks.

The demo launcher binds Next.js to `127.0.0.1`. The chat and Cloud token routes require the local launcher and same-origin loopback requests. Production builds disable developer-key generation and frontend-token minting. Keep the development server private and avoid exposing it through a public tunnel or reverse proxy. A public inference deployment requires enforced quotas and a hard spending limit.

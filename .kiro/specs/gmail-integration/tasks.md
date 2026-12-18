# Implementation Plan: Gmail Integration

## Overview

The plan builds the shortest working vertical slice: Connect Gmail → OAuth → fetch real threads → open a thread → populate the existing `EmailComposerCard`. Phases 1 and 2 are implemented first and stop at a checkpoint where a real OAuth connection and account status are verified, with changed files and test results reported before Gmail fetching begins. Real sending is deferred. TypeScript throughout; pure modules under `src/lib/gmail/` use relative imports so Node 24 can test them with native type stripping. The agent never reads, prints, or writes secret values in `.env`.

## Tasks

- [x] 1. Phase 1 — Connectors navigation and page
  - [x] 1.1 Add the Connectors sidebar link
    - In `src/components/cloud-chat.tsx`, duplicate the Gallery `<Link>` block directly after it with `href="/connectors"`, label "Connectors", and an inline plug icon in the same stroke style
    - Do not touch files in `public/` or existing SVG components
    - _Requirements: 1.1, 1.2, 1.4_
  - [x] 1.2 Create `src/lib/gmail/types.ts`
    - `ConnectionState`, `ErrorCode`, `PublicStatus`, `GmailSession`, `AccessState`, `OAuthTransaction`, and the fixed `ERROR_MESSAGES` table
    - _Requirements: 2.6_
  - [x] 1.3 Create `src/app/connectors/page.tsx`
    - Client component styled like the Gallery page and the Offloop reference: header with Gmail mark, status pill, action button; Account, Access, and Information cards
    - Fetch `/api/gmail/status` on load; render `disconnected`, local `connecting`, `connected`, `expired`, and `error`; Connect/Reconnect navigates to `/api/gmail/auth/start`; Disconnect POSTs `/api/gmail/disconnect` and refetches status
    - Error text comes only from `ERROR_MESSAGES`; exactly one connector
    - _Requirements: 1.3, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8_

- [x] 2. Phase 2 — Google OAuth with encrypted per-browser cookies
  - [x] 2.1 Read the Next.js 16 docs in `node_modules/next/dist/docs/` for route handlers, async `cookies()`, and redirects; install `google-auth-library` with `npm install google-auth-library`; extend the `test` script to also run `tests/gmail/*.test.ts`
    - _Requirements: 4.1, 12.3_
  - [x] 2.2 Implement `src/lib/gmail/config.ts`
    - Read `GOOGLE_CLIENT_ID` then `ClientID`, `GOOGLE_CLIENT_SECRET` then `Clientsecret`, `GOOGLE_REDIRECT_URI`, `GMAIL_SESSION_SECRET` (≥ 32 chars), and `GMAIL_ALLOWED_ACCOUNTS`; return `server_misconfigured` or `allowlist_unconfigured` without exposing values
    - _Requirements: 3.1, 4.5, 5.7_
  - [x] 2.3 Implement `src/lib/gmail/cookie-crypto.ts` (`deriveKey`, `seal`, `unseal`) with HKDF-SHA256 and AES-256-GCM
    - _Requirements: 5.1, 5.8_
  - [x] 2.4 Implement `src/lib/gmail/oauth-checks.ts`
    - `createTransaction`, `pkceChallenge`, `buildAuthUrl`, `matchesRedirectUri`, `statesMatch`, `checkIdentity`, `parseList`, `isAllowed`, `needsRefresh`
    - _Requirements: 3.2, 3.5, 3.6, 3.7, 4.2, 4.4, 5.9_
  - [x] 2.5 Implement `src/lib/gmail/google.ts` (server-only)
    - `exchangeCode`, `refreshAccessToken` with `invalid_grant` detection, `revokeToken`, and `verifyIdToken` wrapping `OAuth2Client.verifyIdToken({ idToken, audience: clientId })`; `no-store`, 10 s timeout, log only error codes
    - _Requirements: 3.9, 4.1, 4.3, 5.6, 5.10_
  - [x] 2.6 Implement `src/lib/gmail/session.ts` (server-only)
    - Read, write, and clear `si_gmail_session` and `si_gmail_access` with HttpOnly, SameSite=Lax, Path=/, and Secure on HTTPS; delete undecryptable cookies; `getAccessToken` refresh flow; `sameOrigin`; `toPublicStatus`; no module-level token state; never store the ID token
    - _Requirements: 5.1, 5.2, 5.3, 5.5, 5.6, 5.8, 5.9, 5.10, 5.12_
  - [x] 2.7 Implement `GET /api/gmail/auth/start` and `GET /api/gmail/callback`
    - Start: canonical-origin redirect, config errors, `si_gmail_tx` (10 min, Path=/api/gmail), 302 to Google
    - Callback: redirect URI match, Google `error`, state, code exchange, `verifyIdToken`, nonce and `email_verified`, allowlist with revoke on rejection, set both cookies, always delete `si_gmail_tx`, redirect to `/connectors` with a code
    - _Requirements: 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 4.1, 4.2, 4.3, 4.4, 4.5, 5.11_
  - [x] 2.8 Implement `GET /api/gmail/status` and `POST /api/gmail/disconnect`
    - Status returns `toPublicStatus` and echoes only known error codes; disconnect requires same origin, revokes best effort, and clears both cookies
    - _Requirements: 2.1, 2.4, 2.5, 2.8, 5.6, 5.12_
  - [x] 2.9 Write focused security tests in `tests/gmail/security.test.ts`
    - Cookie round trip and tamper/foreign-secret rejection; worst-case cookie size ≤ 4,000 bytes each (2,048 B access token, 512 B refresh token); `statesMatch`; `matchesRedirectUri` including `127.0.0.1` vs `localhost`; `buildAuthUrl` params and S256 challenge; allowlist case/whitespace and empty list; `checkIdentity` nonce and `email_verified`; `toPublicStatus` never contains token values
    - _Requirements: 3.2, 3.5, 3.7, 4.2, 4.4, 4.5, 5.1, 5.4, 5.6, 5.8_
  - [x] 2.10 Write callback integration tests in `tests/gmail/callback.test.ts`
    - Stub `fetch` and `verifyIdToken`; cover state mismatch, redirect mismatch, consent denied, ID token rejected, non-allowlisted account (revoke called, no session cookie), empty allowlist, short secret, and success (both cookies set with HttpOnly and SameSite=Lax, `si_gmail_tx` deleted)
    - _Requirements: 3.6, 3.7, 3.8, 3.10, 4.3, 4.4, 4.5, 5.3, 5.7_
  - [x] 2.11 Update `.env.example` and `README.md`
    - Add `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GMAIL_SESSION_SECRET`, and `GMAIL_ALLOWED_ACCOUNTS` with empty values and a note that `ClientID`/`Clientsecret` are accepted as fallbacks; tell the user to set the new values in `.env` themselves and to open the app at `http://localhost:3000`
    - _Requirements: 3.1, 4.5, 5.7_

- [x] 3. Checkpoint — Phases 1 and 2
  - Run `npm run typecheck`, `npm run build`, and `npm test`; confirm `git diff --stat public/` is empty
  - The user connects the allowlisted account and sees `connected` with the verified email, disconnects, and tries a non-allowlisted account to see `account_not_allowed`
  - Report the changed files and test results, then stop and wait for approval before Phase 3

- [x] 4. Phase 3 — Real Gmail data
  - [x] 4.1 Implement `src/lib/gmail/mime.ts` (`decodeBase64Url`, `extractBody`, `htmlToText`) and `src/lib/gmail/addresses.ts`
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6_
  - [x] 4.2 Implement `src/lib/gmail/gmail-api.ts` with `listThreads`, `getThread`, `toThreadSummary`, `toThreadDetail`, and `isValidThreadId`
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7_
  - [x] 4.3 Implement `GET /api/gmail/threads` and `GET /api/gmail/threads/[threadId]`
    - 401 with state when not connected, 400 on invalid ID or page token before any network call, reject `Sec-Fetch-Site: cross-site`, generic 502 on Gmail errors, `no-store`
    - _Requirements: 6.1, 6.3, 6.4, 6.6, 6.7, 6.8, 5.9, 5.10_
  - [x] 4.4 Write decoding and route tests in `tests/gmail/gmail-data.test.ts`
    - multipart/alternative, nested multipart/mixed with attachment, HTML-only with `<script>`, malformed base64, over-length body, chronological ordering, invalid thread ID 400, not-connected 401
    - _Requirements: 6.4, 6.6, 6.8, 7.2, 7.3, 7.4, 7.5, 7.6_
  - [x] 4.5 Extend `InboxItem` with `source` and `gmail` metadata, label fixtures as demo, and exclude `source === "gmail"` from `localStorage` persistence
    - _Requirements: 8.2, 8.5_
  - [x] 4.6 Implement `src/hooks/use-gmail.ts` and show Gmail_Items in the existing sidebar list
    - "Gmail" label on Gmail_Items, "Demo" label on fixtures, fixtures as fallback when not connected, non-blocking toast on list failure, "Load more" when `nextPageToken` exists; text-only rendering
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 6.3, 7.7_

- [x] 5. Checkpoint — Phase 3
  - Run typecheck, build, and tests; the user confirms real threads appear with correct sender, subject, and time, a multipart and an HTML-only email show clean text, and disconnecting returns to labeled fixtures; report results and wait for approval before Phase 4

- [x] 6. Phase 4 — Contextual Gmail in conversations
  - [x] 6.1 Remove Gmail threads from the sidebar and add guards
    - In `cloud-chat.tsx`, use `items` (not the Gmail-merged list) for the sidebar list, search, J/K navigation, and `activeItem`; remove the Gmail/Demo row pills, "Load more Gmail threads" button, list-error toast, and the `GmailThreadView` usage in the main panel; keep `useGmail`, `gmail-thread-view.tsx`, routes, and session code
    - `handleArchiveActive`: no-op with no toast when the active item is `source === "gmail"` (defense in depth)
    - _Requirements: 13.1, 13.13_
  - [x] 6.2 Add `limit` to the threads list route and `fetchLatest(n)` to `useGmail`
    - `GET /api/gmail/threads?limit=N` (integer 1–20, invalid → 400 before any network call) passed to `listThreads` `maxResults`; extend `tests/gmail/gmail-data.test.ts`
    - `useGmail().fetchLatest(n)`: status check, list with `limit=n`, then thread details in parallel; returns `{ ok: true, details: ThreadDetail[], accountEmail } | { ok: false, reason: "not_connected" | "expired" | "failed" }`; memory only
    - _Requirements: 13.4, 13.8_
  - [x] 6.3 Implement `src/lib/gmail/draft-builder.ts` with tests
    - `buildReplyContext`, `buildDraftProgram` (ChannelFrame + EmailComposerCard only, no bodies), `toOpenUIString`; Starter_Template; helper text "Loaded from Gmail · starter template, not AI-generated"; confirm positional signatures in `src/generated/spec.json`
    - `tests/gmail/draft-builder.test.ts`: parse with `@openuidev/lang-core` against the library spec for tricky strings, props equal built context; recipient dedupe and self-exclusion; "Re:" not doubled
    - _Requirements: 9.2, 9.3, 9.4, 9.5, 9.6, 7.7_
  - [x] 6.4 Implement `src/lib/gmail/summary-context.ts` with tests
    - `buildSummaryContext(details, accountEmail)` per the design revision: delimited untrusted email data, 2,000-char body cap, rendering instructions (one Gmail ChannelFrame, List/ListItem, Badge only for stated urgency, no Link/Image, no invented facts); `summarySources(details)` returns metadata only
    - Tests: bodies capped, delimiters escaped so an email cannot close its own block, exactly N emails in order, sources contain no bodies
    - _Requirements: 13.7, 13.8_
  - [x] 6.5 Add the Check Gmail entry to `InlineComposer`
    - Optional `onCheckGmail` prop; when set, a Gmail-branded first row in the `@` menu ("Check Gmail" / "Summarize your 5 latest emails") and a small Gmail chip next to Search/Canvas; existing styling and tokens; keyboard accessible
    - _Requirements: 13.2_
  - [x] 6.6 Implement `src/components/gmail-share-dialog.tsx`
    - Accessible modal listing sender and subject per email, disclosure text per Requirement 13.5, "Share and summarize" / "Cancel", Escape cancels, focus management; existing tokens
    - _Requirements: 13.5, 13.6_
  - [x] 6.7 Disable sending and fix copy
    - `EmailComposerCard`: disable "Send via Gmail" and "Send to N recipients" with tooltip "Sending is not enabled in this demo" (visuals otherwise unchanged); `SendEmail` host case shows only "Sending is not enabled. No email was sent." and never calls `markItemSent`; card dispatches `alreadyCopied: true` and the host only toasts
    - _Requirements: 10.3, 10.4, 10.5, 11.1, 11.2_
  - [x] 6.8 Wire the Check Gmail flow in `cloud-chat.tsx`
    - `ThreadTurn.gmailSources` and `ThreadTurn.localOnly` in `inbox-store.ts`; pass `onCheckGmail` to both `InlineComposer`s; not connected → toast linking to Connectors; connected → `fetchLatest(5)` → dialog → on confirm `sendCommand("Check Gmail — summarize my 5 latest emails", forceNewChannel when no active chat, buildSummaryContext(...))` and attach `summarySources` to the resulting assistant turn; on cancel nothing is sent
    - `sendCommand` skips `localOnly` assistant turns when building follow-up context
    - _Requirements: 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.12_
  - [x] 6.9 Implement the sources popover and right-side email drawer
    - `gmail-sources-popover.tsx` ("Received N emails" under turns with `gmailSources`; hover with close delay, click/tap toggle, Enter/Space, Escape, rows are buttons) and `gmail-email-drawer.tsx` (right side, real thread via `gmail.loadThread`, subject, sender, recipients, time, plain-text body, Open in Gmail when ID matches `^[0-9a-f]{16}$`, Close and Escape, "Draft reply" appends a `localOnly` assistant turn from `buildDraftProgram`); no AI calls; no `dangerouslySetInnerHTML`
    - _Requirements: 13.9, 13.10, 13.11, 9.1, 9.7_

- [x] 7. Checkpoint — Phase 4
  - Run typecheck, tests, and build; the user runs Check Gmail, declines once (nothing sent), confirms once, checks the summary against the 5 source emails, opens the popover by hover, click, and keyboard, opens the drawer, uses Draft reply, edits recipients/subject/body, switches tone, copies, uses Save PNG, sees disabled send, and confirms normal chat still streams; report results and wait for approval

- [x] 9. P0 — Personal Assistant, natural-language Gmail digests, safe email viewer
  - [x] 9.1 Sidebar and composer cleanup
    - Replace the Gallery sidebar link with a Personal Assistant entry placeholder (label "My Assistant", existing icon style) that opens or creates the `assistant-home` conversation; keep `/gallery`; remove the Check Gmail chip and `@` menu row from `InlineComposer` and stop passing `onCheckGmail`; exclude `assistant-home` from the Threads list
    - _Requirements: 14.1, 14.2, 14.3_
  - [x] 9.2 Implement assistant name logic, storage hook, and tests
    - `src/lib/assistant/assistant-name.ts` (`sanitizeAssistantName`, `parseNameIntent`, `assistantIdentityLine`), `src/hooks/use-assistant-name.ts`, `tests/assistant/assistant-name.test.ts`; extend the `test` script
    - _Requirements: 14.5, 14.6, 14.7, 14.8_
  - [x] 9.3 Implement Gmail message routes and API functions with tests
    - `getProfile`, `listMessages`, `getMessagesMeta`, `listHistory`, `getMessage`; routes `/api/gmail/messages`, `/api/gmail/messages/[messageId]` (message only for now), `/api/gmail/sync`; validation before auth; tests with stubbed fetch
    - _Requirements: 14.11, 14.12_
  - [x] 9.4 Implement digest state and Gmail intent detection with tests
    - `src/lib/gmail/digest-state.ts` and `src/lib/gmail/gmail-intent.ts`; tests for dedupe, equal timestamps, out-of-order IDs, pending carry-over, FIFO cap, decline leaves state unchanged, expired fallback, intent positives/negatives
    - _Requirements: 14.9, 14.12, 14.13, 14.14_
  - [x] 9.5 Implement safe email blocks with tests
    - Install `htmlparser2`; `src/lib/gmail/email-blocks.ts` (`htmlToBlocks`, `textToBlocks`, `safeHref`, `compactUrl`, `linkLabel`); tests for script removal, javascript: links, long URL labels, mismatched-host warning, tracking pixels, cid images, buttons, footer detection, caps
    - _Requirements: 14.20, 14.21, 14.22, 14.24_
  - [x] 9.6 Wire the Personal Assistant conversation in `cloud-chat.tsx`
    - Greeting, naming and reset via local turns, name in the sidebar entry and assistant headers, identity line in outbound prompts
    - _Requirements: 14.3, 14.4, 14.5, 14.6, 14.7, 14.8_
  - [x] 9.7 Digest prompt builder and `useGmail().checkDigest`
    - `buildDigestContext` with counts, labels, bulk hints, priority rules; `GmailSource.messageId`, `ThreadTurn.gmailBatch`; `checkDigest` with commit-after-consent persistence; tests for the context
    - _Requirements: 14.11, 14.12, 14.13, 14.14, 14.17, 14.18_
  - [x] 9.8 Add the email view to the message detail route
    - `GET /api/gmail/messages/[messageId]` returns `view` (blocks, footerStart, imageCount, plainText, unsubscribeUrl from an https `List-Unsubscribe` URL); tests
    - _Requirements: 14.20, 14.23_
  - [x] 9.9 Wire natural-language Gmail digests in `cloud-chat.tsx`
    - Intent routing in both composers, not-connected message, consent dialog per batch, digest turn with sources and batch meta, local "no new messages" reply, continuation control under the popover, popover label by kind
    - _Requirements: 14.9, 14.10, 14.13, 14.14, 14.15, 14.16_
  - [x] 9.10 Rebuild the email drawer with the safe viewer
    - `src/components/gmail-email-view.tsx`; drawer with visible close X, Escape, outside click, focus return, Previous/Next, Open in Gmail, Unsubscribe link, blocked images with opt-in, More details footer, plain-text toggle, narrow full-width sheet, no chat auto-scroll on close, Draft reply via thread
    - _Requirements: 14.19, 14.21, 14.22, 14.23, 14.24, 14.25_

- [x] 10. Checkpoint — P0 regression
  - Run typecheck, tests, build, lint on changed files, SVG/public diff, secret and unsafe-HTML greps; report passed, failed, and unverified items separately with the manual browser checklist; stop for approval

- [x] 11. Grounded Gmail and shared primitives
  - [x] 11.1 Anti-fabrication rules and status cleanup
    - Prompt rules in `prompt-options.ts`; remove Gmail "needs reply"/Archive/Paid unless real; label seeded chats as samples
    - _Requirements: 15.1, 15.2_
  - [x] 11.2 Gmail search query support with tests
    - `q` on `/api/gmail/messages`, `gmailSearchQuery`, `extractInvoiceFacts`
    - _Requirements: 15.3, 15.4_
  - [x] 11.3 Job-alert structured extraction with tests
    - _Requirements: 15.5_
  - [x] 11.4 Shared presentation primitives
    - `src/components/kit/*` and `SourceDrawerShell` refactor of the Gmail drawer
    - _Requirements: 15.6_
  - [x] 11.5 Gmail search results UI and model-facing `GmailSearch`
    - _Requirements: 15.2, 15.3, 15.4_

- [x] 12. GitHub connector
  - [x] 12.1 GitHub GraphQL client, queries, mappers, themes, bounty evidence with tests
    - _Requirements: 15.7, 15.9, 15.10_
  - [x] 12.2 GitHub routes with tests
    - _Requirements: 15.7, 15.8_
  - [x] 12.3 GitHub components, PR drawer, library registration, connectors card
    - _Requirements: 15.8, 15.9, 15.10, 15.18_

- [x] 13. Documents
  - [x] 13.1 PDF parsing route with `unpdf` and CSV parsing with tests
    - _Requirements: 15.11_
  - [x] 13.2 Document store and deterministic analysis with tests
    - _Requirements: 15.12, 15.13_
  - [x] 13.3 Data components, library registration, upload wiring, context with citations
    - _Requirements: 15.12, 15.13, 15.14_

- [x] 14. Google Calendar
  - [x] 14.1 Incremental Calendar authorization with tests
    - _Requirements: 15.15_
  - [x] 14.2 Calendar plan, conflicts, recurrence, idempotent API client and routes with tests
    - _Requirements: 15.16, 15.17_
  - [x] 14.3 CalendarPlan component, library registration, connectors card
    - _Requirements: 15.16, 15.17_

- [x] 15. Final regression checkpoint
  - Typecheck, tests, build, lint, security greps, README demo checklist; report live-verified vs mock-verified
- [x] 16. Intelligent UI refinement
  - [x] 16.1 Component policy, tone rules, request-aware lead-ins
    - _Requirements: 16.1, 16.2, 16.3_
  - [x] 16.2 Snippet invisible-character cleaner
    - _Requirements: 16.4_
  - [x] 16.3 App session, connector ownership, logout, optional allowlist
    - _Requirements: 16.5, 16.6_
  - [x] 16.4 GitHub App user authorization
    - _Requirements: 16.7_
  - [x] 16.5 Calendar recurrence and suggested times
    - _Requirements: 16.9_
  - [x] 16.6 Compact CalendarPlan refactor
    - _Requirements: 16.8_
  - [x] 16.7 Gmail send authorization and send route
    - _Requirements: 16.13_
  - [x] 16.8 Draft-reply generation route
    - _Requirements: 16.10, 16.11_
  - [x] 16.9 Results export email builder
    - _Requirements: 16.14_
  - [x] 16.10 Draft, single active draft, send, and export client wiring
    - _Requirements: 16.10, 16.11, 16.12, 16.13, 16.14_
  - [x] 16.11 Microinteractions
    - _Requirements: 16.15_

- [x] 17. Refinement regression checkpoint
  - Typecheck, tests, build, spec validation, security greps, README walkthrough
- [x] 18. Reliability and UX stabilization
  - [x] 18.1 Authoritative active draft, recipients, send-it routing, send reasons
    - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6_
  - [x] 18.2 GitHub scoped filters, public lookup, review-theme accuracy, scoped UI
    - _Requirements: 17.7, 17.8, 17.9_
  - [x] 18.3 Durable document store and single recovery state
    - _Requirements: 17.10, 17.11_
  - [x] 18.4 Conversation context and stale-result guards
    - _Requirements: 17.12_

- [x] 19. Stabilization regression checkpoint
  - Typecheck, tests, build, lint, security greps, git checkpoint without secrets
- [ ] 20. Chat UX consistency and inbox awareness
  - [x] 20.1 Duplicate submission and priority-email routing fixes
    - _Requirements: 18.2, 18.4_
  - [x] 20.2 Shared message shell and single message group
    - _Requirements: 18.1, 18.2, 18.3_
  - [x] 20.3 Sidebar cleanup with reversible archive filter
    - _Requirements: 18.5_
  - [ ] 20.4 In-app Gmail polling and grouped inbox activity
    - _Requirements: 18.6, 18.7, 18.8_

- [ ] 21. Chat UX regression checkpoint
  - Typecheck, tests, build, lint, git commit without secrets
- [ ] 8. Final verification
  - [x] 8.1 Run `npm run typecheck`, `npm run build`, and `npm test`
    - _Requirements: 12.1, 12.2, 12.3_
  - [x] 8.2 Run the secret-protection checks
    - Grep `.next/static` for `refresh_token`, `access_token`, and the client-secret and session-secret variable names; inspect status and thread responses for token fields; confirm server logs contain only error codes; grep new code for `dangerouslySetInnerHTML`
    - _Requirements: 5.5, 5.6, 7.7, 12.7_
  - [ ] 8.3 Add the manual verification checklist to `README.md` and walk the user through it
    - Check Gmail summary, popover, drawer, composer card, second browser profile isolation (disconnected and 401), and existing OpenUI chat streaming
    - _Requirements: 12.5, 12.6, 12.8_

## Notes

- Real sending (gmail.send scope, confirmation modal, recipient allowlist) is deferred and needs separate approval.
- Each checkpoint stops until the user confirms.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "2.1"] },
    { "id": 1, "tasks": ["1.3", "2.2", "2.3", "2.4"] },
    { "id": 2, "tasks": ["2.5", "2.6"] },
    { "id": 3, "tasks": ["2.7", "2.8", "2.9", "2.11"] },
    { "id": 4, "tasks": ["2.10"] },
    { "id": 5, "tasks": ["3"] },
    { "id": 6, "tasks": ["4.1", "4.5"] },
    { "id": 7, "tasks": ["4.2"] },
    { "id": 8, "tasks": ["4.3", "4.6"] },
    { "id": 9, "tasks": ["4.4"] },
    { "id": 10, "tasks": ["5"] },
    { "id": 11, "tasks": ["6.1", "6.2", "6.3", "6.4", "6.5", "6.6"] },
    { "id": 12, "tasks": ["6.7"] },
    { "id": 13, "tasks": ["6.8"] },
    { "id": 14, "tasks": ["6.9"] },
    { "id": 15, "tasks": ["7"] },
    { "id": 16, "tasks": ["9.1", "9.2", "9.3", "9.4", "9.5"] },
    { "id": 17, "tasks": ["9.6", "9.7", "9.8"] },
    { "id": 18, "tasks": ["9.9"] },
    { "id": 19, "tasks": ["9.10"] },
    { "id": 20, "tasks": ["10"] },
    { "id": 21, "tasks": ["11.1", "11.2", "11.3", "11.4", "12.1"] },
    { "id": 22, "tasks": ["11.5", "12.2", "13.1", "13.2", "14.1"] },
    { "id": 23, "tasks": ["12.3"] },
    { "id": 24, "tasks": ["13.3", "14.2"] },
    { "id": 25, "tasks": ["14.3"] },
    { "id": 26, "tasks": ["15"] },
    { "id": 27, "tasks": ["16.1", "16.2", "16.3", "16.5", "16.9"] },
    { "id": 28, "tasks": ["16.4", "16.6", "16.7", "16.8", "16.11"] },
    { "id": 29, "tasks": ["16.10"] },
    { "id": 30, "tasks": ["17"] },
    { "id": 31, "tasks": ["18.1", "18.2", "18.3"] },
    { "id": 32, "tasks": ["18.4"] },
    { "id": 33, "tasks": ["19"] },
    { "id": 34, "tasks": ["20.1"] },
    { "id": 35, "tasks": ["20.2"] },
    { "id": 36, "tasks": ["20.3"] },
    { "id": 37, "tasks": ["20.4"] },
    { "id": 38, "tasks": ["21"] },
    { "id": 39, "tasks": ["8.1", "8.2"] },
    { "id": 40, "tasks": ["8.3"] }
  ]
}
```

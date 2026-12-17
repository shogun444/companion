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

- [-] 3. Checkpoint — Phases 1 and 2
  - Run `npm run typecheck`, `npm run build`, and `npm test`; confirm `git diff --stat public/` is empty
  - The user connects the allowlisted account and sees `connected` with the verified email, disconnects, and tries a non-allowlisted account to see `account_not_allowed`
  - Report the changed files and test results, then stop and wait for approval before Phase 3

- [ ] 4. Phase 3 — Real Gmail data
  - [~] 4.1 Implement `src/lib/gmail/mime.ts` (`decodeBase64Url`, `extractBody`, `htmlToText`) and `src/lib/gmail/addresses.ts`
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6_
  - [~] 4.2 Implement `src/lib/gmail/gmail-api.ts` with `listThreads`, `getThread`, `toThreadSummary`, `toThreadDetail`, and `isValidThreadId`
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7_
  - [~] 4.3 Implement `GET /api/gmail/threads` and `GET /api/gmail/threads/[threadId]`
    - 401 with state when not connected, 400 on invalid ID or page token before any network call, reject `Sec-Fetch-Site: cross-site`, generic 502 on Gmail errors, `no-store`
    - _Requirements: 6.1, 6.3, 6.4, 6.6, 6.7, 6.8, 5.9, 5.10_
  - [~] 4.4 Write decoding and route tests in `tests/gmail/gmail-data.test.ts`
    - multipart/alternative, nested multipart/mixed with attachment, HTML-only with `<script>`, malformed base64, over-length body, chronological ordering, invalid thread ID 400, not-connected 401
    - _Requirements: 6.4, 6.6, 6.8, 7.2, 7.3, 7.4, 7.5, 7.6_
  - [~] 4.5 Extend `InboxItem` with `source` and `gmail` metadata, label fixtures as demo, and exclude `source === "gmail"` from `localStorage` persistence
    - _Requirements: 8.2, 8.5_
  - [~] 4.6 Implement `src/hooks/use-gmail.ts` and show Gmail_Items in the existing sidebar list
    - "Gmail" label on Gmail_Items, "Demo" label on fixtures, fixtures as fallback when not connected, non-blocking toast on list failure, "Load more" when `nextPageToken` exists; text-only rendering
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 6.3, 7.7_

- [~] 5. Checkpoint — Phase 3
  - Run typecheck, build, and tests; the user confirms real threads appear with correct sender, subject, and time, a multipart and an HTML-only email show clean text, and disconnecting returns to labeled fixtures; report results and wait for approval before Phase 4

- [ ] 6. Phase 4 — Populate the existing Gmail action card
  - [~] 6.1 Implement `src/lib/gmail/draft-builder.ts` (`buildReplyContext`, `buildThreadProgram`, `toOpenUIString`)
    - Confirm positional signatures for `Card`, `Text`, `Caption`, `ChannelFrame`, and `EmailComposerCard` in `src/generated/spec.json`; Starter_Template only; helper text "Loaded from Gmail · starter template, not AI-generated"; no `Markdown`, `HtmlView`, `Link`, or `Image` nodes
    - _Requirements: 9.2, 9.3, 9.4, 9.5, 9.6, 7.7_
  - [~] 6.2 Write `tests/gmail/draft-builder.test.ts`
    - Parse the built program with the `@openuidev/lang-core` parser for a thread with quotes, backslashes, newlines, and Unicode, and assert the `EmailComposerCard` props equal the built context; recipient dedupe and self-exclusion; "Re:" not doubled
    - _Requirements: 9.2, 9.3, 9.6_
  - [~] 6.3 Wire thread selection in `cloud-chat.tsx`
    - On selecting a Gmail_Item, fetch Thread_Detail and set an assistant `ThreadTurn` with the built program and the explicit lead-in "Loaded this thread from Gmail. The reply below is a starter template."; render through the existing `<Renderer>` with no `/api/chat` call
    - _Requirements: 9.1, 9.5, 9.7_
  - [~] 6.4 Disable sending and fix copy
    - In `EmailComposerCard`, disable "Send via Gmail" and the "Send to N recipients" menu item with a "Sending is not enabled in this demo" tooltip; change the `SendEmail` host case to show only "Sending is not enabled. No email was sent." without `markItemSent`; dispatch `alreadyCopied: true` from the card so the host only toasts
    - _Requirements: 10.3, 10.4, 10.5, 11.1, 11.2_
  - [~] 6.5 Add the AI share confirm
    - Inspect how `sendCommand` builds history; when the active item is a Gmail_Item, require a `window.confirm` naming the thread subject before the first follow-up reaches `/api/chat`; hold consent per thread in memory
    - _Requirements: 11.3_

- [~] 7. Checkpoint — Phase 4
  - Run typecheck, build, and tests; the user opens a real thread, sees the full thread and the populated card, edits recipients, subject, and body, switches tone, copies and pastes to confirm the edited text, uses Save PNG, sees the disabled send, and sees the AI share confirm before a follow-up; report results and wait for approval

- [ ] 8. Final verification
  - [~] 8.1 Run `npm run typecheck`, `npm run build`, and `npm test`
    - _Requirements: 12.1, 12.2, 12.3_
  - [~] 8.2 Run the secret-protection checks
    - Grep `.next/static` for `refresh_token`, `access_token`, and the client-secret and session-secret variable names; inspect status and thread responses for token fields; confirm server logs contain only error codes; grep new code for `dangerouslySetInnerHTML`
    - _Requirements: 5.5, 5.6, 7.7, 12.7_
  - [~] 8.3 Add the manual verification checklist to `README.md` and walk the user through it
    - Read a real message and a full thread, card population, editing, tone, copy, second browser profile isolation (disconnected and 401), and existing OpenUI chat streaming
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
    { "id": 11, "tasks": ["6.1", "6.4"] },
    { "id": 12, "tasks": ["6.2", "6.3"] },
    { "id": 13, "tasks": ["6.5"] },
    { "id": 14, "tasks": ["7"] },
    { "id": 15, "tasks": ["8.1", "8.2"] },
    { "id": 16, "tasks": ["8.3"] }
  ]
}
```

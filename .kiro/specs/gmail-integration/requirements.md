# Requirements Document

## Introduction

This feature connects one real, allowlisted test Gmail account to the existing OpenUI Companion Smart Inbox demo. The target is the shortest working vertical slice: connect Gmail on a Connectors page, complete a server-side Google OAuth authorization-code flow, fetch real threads, open a thread, and populate the existing `EmailComposerCard` inside `ChannelFrame("gmail", ...)` with that thread's real context.

Constraints that apply to every requirement:

- The existing OpenUI renderer, Gmail UI, OpenUI SVG assets, and chat/generation architecture (`/api/chat`, `generateSystemPrompt`, the `src/lib/library.ts` component set) are preserved.
- No application login/signup, Auth0, PostgreSQL, other database, or second storage system is added. Per-browser encrypted cookies are the only new state.
- No connector other than Gmail is implemented.
- Real sending through Gmail is deferred and out of scope. The existing "Send via Gmail" control stays disabled until sending is separately approved.
- Gmail content is never presented as AI-generated unless a model was actually invoked.
- Work is delivered in phases (Requirements 1–2 = Phase 1, 3–5 = Phase 2, 6–8 = Phase 3, 9–11 = Phase 4, 12 = verification). Phases 1 and 2 are implemented and verified with a real OAuth connection before Gmail fetching begins.

## Glossary

- **Smart_Inbox**: The existing Next.js OpenUI Companion Smart Inbox application in this workspace.
- **Sidebar**: The existing left navigation in `src/components/cloud-chat.tsx` that contains Home, Search chats, Threads, and Gallery.
- **Connectors_Page**: The new `/connectors` route that lists the Gmail connector.
- **Gmail_Connector**: The single connector entry on the Connectors_Page representing the Gmail integration.
- **Connection_State**: One of `disconnected`, `connecting`, `connected`, `expired`, or `error`.
- **OAuth_Service**: The server-side route handlers and helpers that run the Google authorization-code flow.
- **Google_Credentials**: The Google OAuth client ID, client secret, and redirect URI read from server environment variables. The documented names are `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI`; the names `ClientID` and `Clientsecret` currently used in the project's `.env` are accepted as fallbacks.
- **ID_Token_Verifier**: The `google-auth-library` `OAuth2Client.verifyIdToken` function, which verifies the Google ID token signature against Google's published keys and checks audience, issuer, and expiry.
- **Account_Allowlist**: The server environment variable `GMAIL_ALLOWED_ACCOUNTS`, a comma-separated list of Gmail addresses permitted to connect.
- **Session_Cookie**: The encrypted, HTTP-only cookie `si_gmail_session` scoped to one browser that holds that browser's refresh token and verified account identity.
- **Access_Cookie**: The encrypted, HTTP-only cookie `si_gmail_access` scoped to one browser that holds the current short-lived access token and its expiry.
- **OAuth_Transaction_Cookie**: A short-lived encrypted, HTTP-only cookie holding the OAuth `state`, PKCE verifier, and nonce for one authorization attempt.
- **Session_Secret**: The server environment variable `GMAIL_SESSION_SECRET` used to derive the cookie encryption key.
- **Cookie_Size_Limit**: 4,000 bytes for the full `Set-Cookie` name, value, and attributes of any single cookie, below the 4,096-byte minimum that browsers support per cookie.
- **Gmail_Service**: The server-side route handlers that call the Gmail API on behalf of the Session_Cookie owner.
- **Thread_Summary**: A list-level representation of a Gmail thread containing thread ID, sender, recipients, subject, timestamp, snippet, and message count.
- **Thread_Detail**: A full representation of a Gmail thread containing every message's ID, sender, recipients, subject, timestamp, and decoded plain-text body.
- **Body_Decoder**: The server-side function that walks a Gmail MIME payload and produces safe plain text.
- **Gmail_Item**: A Smart_Inbox sidebar `InboxItem` created from a real Gmail thread and labeled as live Gmail data.
- **Demo_Fixture**: An existing seeded `InboxItem` from `SEEDED_INBOX_ITEMS`.
- **Composer_Card**: The existing `EmailComposerCard` component rendered inside `ChannelFrame("gmail", ...)`.
- **Draft_Builder**: The client-side function that converts a Thread_Detail into an OpenUI Lang program rendering the thread and the Composer_Card, without any model invocation.
- **Starter_Template**: The fixed, non-AI reply text the Draft_Builder places in the Composer_Card draft.
- **AI_Service**: Thesys OpenUI Gateway or any other model provider reached through `/api/chat`.

## Requirements

### Requirement 1: Connectors navigation and page

**User Story:** As a demo presenter, I want a Connectors entry in the existing sidebar, so that I can manage the Gmail connection without leaving the app.

#### Acceptance Criteria

1. THE Sidebar SHALL display a "Connectors" link directly below the existing "Gallery" link using the same `oui-sidebar-btn` styling.
2. WHEN the user activates the "Connectors" link, THE Smart_Inbox SHALL navigate to `/connectors`.
3. THE Connectors_Page SHALL display exactly one connector, the Gmail_Connector.
4. THE Connectors_Page SHALL leave the existing OpenUI SVG files and the existing Gmail UI components unmodified.

### Requirement 2: Gmail connector states

**User Story:** As a demo presenter, I want the Gmail connector to show its real connection state, so that I know whether live Gmail data is available.

#### Acceptance Criteria

1. WHEN the Connectors_Page loads, THE Connectors_Page SHALL request the Connection_State from the server and display it.
2. WHILE no valid Session_Cookie exists, THE Gmail_Connector SHALL display the `disconnected` state with a "Connect" control.
3. WHEN the user activates "Connect", THE Gmail_Connector SHALL display the `connecting` state until the browser navigates to Google.
4. WHILE a valid Session_Cookie exists, THE Gmail_Connector SHALL display the `connected` state, the verified account email, the connection timestamp, and the granted access scopes.
5. WHILE the Session_Cookie holds a refresh token that Google has rejected, THE Gmail_Connector SHALL display the `expired` state with a "Reconnect" control.
6. IF the last connection attempt failed, THEN THE Gmail_Connector SHALL display the `error` state with a message selected from a fixed set of error codes and a "Reconnect" control.
7. WHILE the Gmail_Connector is in the `connected` state, THE Gmail_Connector SHALL display a "Disconnect" control.
8. WHEN the user activates "Disconnect", THE OAuth_Service SHALL revoke the Google token, delete the Session_Cookie and Access_Cookie, and return the Gmail_Connector to the `disconnected` state.

### Requirement 3: Google OAuth authorization-code flow

**User Story:** As a demo presenter, I want to connect Gmail through Google's consent screen, so that the app reads my test inbox without handling my password.

#### Acceptance Criteria

1. THE OAuth_Service SHALL read the Google_Credentials only from server environment variables, preferring `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` and falling back to `ClientID` and `Clientsecret`.
2. WHEN the user starts a connection, THE OAuth_Service SHALL redirect to Google's authorization endpoint with `response_type=code`, exactly the scopes `openid`, `https://www.googleapis.com/auth/userinfo.email`, and `https://www.googleapis.com/auth/gmail.readonly`, `access_type=offline`, `prompt=consent`, a random `state`, a random `nonce`, and a PKCE S256 code challenge.
3. WHEN the user starts a connection, THE OAuth_Service SHALL store the `state`, PKCE verifier, and `nonce` in an OAuth_Transaction_Cookie that expires within 10 minutes.
4. WHEN the user starts a connection from an origin different from the `GOOGLE_REDIRECT_URI` origin, THE OAuth_Service SHALL first redirect the browser to the same path on the `GOOGLE_REDIRECT_URI` origin.
5. THE OAuth_Service SHALL use the exact `GOOGLE_REDIRECT_URI` value as the `redirect_uri` in both the authorization request and the token exchange.
6. IF the callback `state` parameter does not match the OAuth_Transaction_Cookie `state`, THEN THE OAuth_Service SHALL reject the callback with the `state_mismatch` error code and store no tokens.
7. IF the callback request URL origin and path do not match `GOOGLE_REDIRECT_URI`, THEN THE OAuth_Service SHALL reject the callback with the `redirect_mismatch` error code and store no tokens.
8. IF Google returns an `error` parameter on the callback, THEN THE OAuth_Service SHALL redirect to the Connectors_Page with the `consent_denied` error code.
9. WHEN the callback is valid, THE OAuth_Service SHALL exchange the authorization code at Google's token endpoint using the client secret and PKCE verifier.
10. THE OAuth_Service SHALL delete the OAuth_Transaction_Cookie after every callback, whether successful or not.

### Requirement 4: Account identity and allowlist

**User Story:** As the demo owner, I want only my allowlisted test account to connect, so that no other Gmail account's data enters the demo.

#### Acceptance Criteria

1. WHEN tokens are received, THE OAuth_Service SHALL verify the ID token with the ID_Token_Verifier using the client ID as the audience.
2. WHEN the ID_Token_Verifier accepts the ID token, THE OAuth_Service SHALL confirm that the token `nonce` equals the OAuth_Transaction_Cookie `nonce` and that `email_verified` is true.
3. IF the ID_Token_Verifier rejects the ID token or a check in criterion 2 fails, THEN THE OAuth_Service SHALL store no Session_Cookie and redirect to the Connectors_Page with the `identity_invalid` error code.
4. IF the verified email is not in the Account_Allowlist (case-insensitive, whitespace-trimmed comparison), THEN THE OAuth_Service SHALL revoke the received token, store no Session_Cookie, and redirect to the Connectors_Page with the `account_not_allowed` error code.
5. IF the Account_Allowlist is empty or unset, THEN THE OAuth_Service SHALL refuse every connection with the `allowlist_unconfigured` error code.

### Requirement 5: Token protection, isolation, and refresh

**User Story:** As the demo owner, I want tokens stored securely per browser, so that visitors cannot use or see each other's Gmail access.

#### Acceptance Criteria

1. THE OAuth_Service SHALL store the refresh token and verified identity only in the Session_Cookie and the access token only in the Access_Cookie, each encrypted with AES-256-GCM using a key derived from the Session_Secret.
2. THE OAuth_Service SHALL never store the ID token in any cookie.
3. THE Session_Cookie and Access_Cookie SHALL be set with `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` whenever the request uses HTTPS.
4. THE Session_Cookie and Access_Cookie SHALL each stay within the Cookie_Size_Limit when the access token is 2,048 bytes and the refresh token is 512 bytes.
5. THE Smart_Inbox SHALL hold no Google token in a module-level variable, global object, file, or database shared across requests.
6. THE Smart_Inbox SHALL never send access tokens, refresh tokens, ID tokens, the client secret, or the Session_Secret to the browser in any response body, any header other than the encrypted cookies, or any log line.
7. IF the Session_Secret is missing or shorter than 32 characters, or a Google_Credential is missing, THEN THE OAuth_Service SHALL refuse to start a connection and report the `server_misconfigured` error code.
8. IF a Session_Cookie or Access_Cookie fails decryption or authentication, THEN THE OAuth_Service SHALL delete that cookie and treat it as absent.
9. WHEN a server request needs an access token and the Access_Cookie is absent or within 60 seconds of expiry, THE OAuth_Service SHALL obtain a new access token with the refresh token and rewrite the Access_Cookie.
10. IF Google rejects the refresh token with `invalid_grant`, THEN THE OAuth_Service SHALL mark the Session_Cookie as expired and return the `expired` Connection_State.
11. WHEN the user reconnects from the `expired` or `error` state, THE OAuth_Service SHALL run the full authorization-code flow and replace both cookies.
12. THE OAuth_Service SHALL reject a disconnect request whose `Origin` header does not match the Smart_Inbox origin.

### Requirement 6: Fetch Gmail threads

**User Story:** As a demo presenter, I want to see recent real Gmail threads, so that I can pick one to reply to.

#### Acceptance Criteria

1. WHILE the Connection_State is `connected`, WHEN the client requests threads, THE Gmail_Service SHALL return up to 10 Thread_Summary records from the INBOX label, newest first.
2. THE Gmail_Service SHALL include in each Thread_Summary the thread ID, sender, recipients, subject, timestamp, snippet, and message count.
3. WHEN the Gmail API returns a `nextPageToken`, THE Gmail_Service SHALL return it so the client can request the next page.
4. WHEN the client requests a thread by ID, THE Gmail_Service SHALL return a Thread_Detail containing every message in the thread in chronological order.
5. THE Gmail_Service SHALL include in each Thread_Detail message the message ID, `From`, `To`, `Cc`, `Subject`, `Date`, and decoded body.
6. IF a requested thread ID does not match the pattern `^[A-Za-z0-9_-]{1,64}$`, THEN THE Gmail_Service SHALL reject the request with HTTP 400 without calling the Gmail API.
7. IF the Gmail API returns an error, THEN THE Gmail_Service SHALL return a generic error message and status code to the client without Google response bodies or tokens.
8. WHILE the Connection_State is not `connected`, THE Gmail_Service SHALL return HTTP 401 with the current Connection_State for thread requests.

### Requirement 7: Safe body decoding

**User Story:** As the demo owner, I want email content treated as untrusted, so that a malicious email cannot run code in the app.

#### Acceptance Criteria

1. THE Body_Decoder SHALL decode base64url-encoded MIME part data into UTF-8 text.
2. WHEN a payload contains a `text/plain` part, THE Body_Decoder SHALL use the first `text/plain` part, searching nested `multipart/*` parts depth-first.
3. WHEN a payload contains no `text/plain` part and contains a `text/html` part, THE Body_Decoder SHALL convert the HTML to plain text by removing `script`, `style`, and `head` contents, removing all tags, and decoding HTML entities.
4. THE Body_Decoder SHALL ignore attachment parts (parts with a non-empty `filename`).
5. THE Body_Decoder SHALL limit each decoded body to 20,000 characters and append a truncation marker when it truncates.
6. IF a MIME part is malformed or undecodable, THEN THE Body_Decoder SHALL return an empty body for that part instead of throwing.
7. THE Smart_Inbox SHALL render email content only as React text nodes or textarea values, never through `dangerouslySetInnerHTML`, `Markdown`, `HtmlView`, or an iframe.

### Requirement 8: Map Gmail data to existing UI with labeled fallback

**User Story:** As a demo presenter, I want real threads to appear in the existing sidebar and cards, so that the demo looks the same with live data.

#### Acceptance Criteria

1. WHILE the Connection_State is `connected`, THE Smart_Inbox SHALL show Gmail_Items in the existing sidebar thread list using the existing Gmail channel styling.
2. THE Smart_Inbox SHALL label each Gmail_Item as live Gmail data and each Demo_Fixture as demo data.
3. WHILE the Connection_State is not `connected`, THE Smart_Inbox SHALL show the Demo_Fixtures as the Gmail fallback.
4. WHEN a Gmail list request fails, THE Smart_Inbox SHALL keep the Demo_Fixtures visible and show a non-blocking notice.
5. THE Smart_Inbox SHALL keep Gmail_Items in memory only and exclude them from the existing `localStorage` thread persistence.

### Requirement 9: Populate the existing Composer_Card from a selected thread

**User Story:** As a demo presenter, I want selecting a real thread to open the existing Gmail draft card filled with that thread's context, so that I can reply quickly.

#### Acceptance Criteria

1. WHEN the user selects a Gmail_Item, THE Smart_Inbox SHALL fetch the Thread_Detail and render the thread messages and the Composer_Card through the existing OpenUI renderer without calling the AI_Service.
2. THE Draft_Builder SHALL set the Composer_Card recipients to the latest message's `From` address plus its `To` and `Cc` addresses, excluding the connected account email and duplicates.
3. THE Draft_Builder SHALL set the Composer_Card subject to the thread subject prefixed with "Re: " unless it already starts with "Re:" (case-insensitive).
4. THE Draft_Builder SHALL set the Composer_Card draft to the Starter_Template, which contains only a greeting with the sender's display name, an empty body area, and a sign-off.
5. THE Smart_Inbox SHALL label the Gmail_Item lead-in and the Composer_Card helper text as loaded from Gmail with a starter template, and SHALL NOT describe the draft as AI-generated.
6. THE Draft_Builder SHALL produce an OpenUI Lang program that the existing `@openuidev/lang-core` parser accepts and that yields Composer_Card props equal to the built recipients, subject, and draft.
7. THE Smart_Inbox SHALL preserve the existing Composer_Card layout, styling, interactions, and Save PNG control.

### Requirement 10: Editing, tone, and copy

**User Story:** As a demo presenter, I want to edit the draft and copy exactly what I edited, so that the copied text is what I will send.

#### Acceptance Criteria

1. THE Composer_Card SHALL allow adding and removing recipients, editing the subject, and editing the draft body for Gmail_Items.
2. WHEN the user selects a tone, THE Composer_Card SHALL apply the existing `adaptDraftTone` behavior to the current edited draft.
3. WHEN the user activates "Copy Draft", THE Composer_Card SHALL copy the current edited draft body to the clipboard.
4. WHEN the user activates "Copy To + Subject + Body", THE Composer_Card SHALL copy the current recipients, current subject, and current draft body.
5. WHEN the user activates a copy control, THE Smart_Inbox SHALL write to the clipboard once and show a "Copied" confirmation.

### Requirement 11: Disabled sending and AI boundaries

**User Story:** As the demo owner, I want the app to never misstate what happened and never send email contents to an AI service on its own, so that the demo is honest and private.

#### Acceptance Criteria

1. THE Composer_Card SHALL render the existing "Send via Gmail" control as disabled, with a tooltip stating that sending is not enabled in this demo.
2. THE Smart_Inbox SHALL never display a "Sent" toast or mark any item `sent` from the `SendEmail` action.
3. THE Smart_Inbox SHALL never include Gmail_Item content in an `/api/chat` request unless the user confirms a dialog that names the thread being shared with the AI model.

### Requirement 12: Verification

**User Story:** As the demo owner, I want each phase verified, so that the buildathon demo works end to end.

#### Acceptance Criteria

1. THE Smart_Inbox SHALL pass `npm run typecheck` at each phase checkpoint.
2. THE Smart_Inbox SHALL pass `npm run build` at each phase checkpoint.
3. THE Smart_Inbox SHALL pass `npm test` at each phase checkpoint.
4. WHEN the Phase 2 checkpoint runs, THE Smart_Inbox SHALL demonstrate a real connection with the allowlisted account showing the verified email, a disconnect, and a rejected non-allowlisted account.
5. WHEN the final verification runs, THE Smart_Inbox SHALL demonstrate reading a real message, reading a complete thread, populating the Composer_Card, editing recipients, subject, and body, switching tone, and copying the correct draft.
6. WHEN the final verification runs, THE Smart_Inbox SHALL demonstrate that a second browser profile without the Session_Cookie sees the `disconnected` state and receives HTTP 401 from thread endpoints.
7. WHEN the final verification runs, THE Smart_Inbox SHALL demonstrate that no token or secret value appears in client bundles, API response bodies, or server logs.
8. WHEN the final verification runs, THE Smart_Inbox SHALL demonstrate that existing OpenUI chat streaming in `/api/chat` still renders a response.

### Requirement 13: Phase 4 revision — contextual Gmail in conversations

**User Story:** As a demo presenter, I want Gmail to appear as a contextual tool inside OpenUI conversations, so that the app does not feel like a second inbox.

This requirement supersedes Requirements 8.1 and 9.1 (live threads in the sidebar) and Requirement 11.3's dialog wording.

#### Acceptance Criteria

1. THE Sidebar SHALL list only normal chats, Gallery, and Connectors, and SHALL NOT list Gmail_Items.
2. THE chat composer SHALL offer a Gmail-branded "Check Gmail" action described as "Summarize your 5 latest emails".
3. WHEN the user activates "Check Gmail" while the Connection_State is not `connected`, THE Smart_Inbox SHALL show a message linking to `/connectors` and SHALL NOT call the AI_Service.
4. WHEN the user activates "Check Gmail" while connected, THE Smart_Inbox SHALL fetch the 5 latest INBOX threads with full bodies through the existing authenticated Gmail routes.
5. BEFORE any email content is sent to the AI_Service, THE Smart_Inbox SHALL show a confirmation dialog listing the sender and subject of each email to be shared and stating that the content is sent to the selected model through OpenUI Gateway and saved in the OpenUI Cloud thread history.
6. IF the user declines, THEN THE Smart_Inbox SHALL send nothing to the AI_Service.
7. WHEN the user confirms, THE Smart_Inbox SHALL generate the summary through the existing `/api/chat` pipeline as ONE assistant turn that renders a Gmail-branded card with up to 5 summaries, each with sender and subject, priority indicators only when the email content states urgency or a deadline, and no links or images.
8. THE Smart_Inbox SHALL send email bodies only in the outbound model context and SHALL NOT store email bodies in the visible user turn or in `localStorage`.
9. BELOW the summary turn, THE Smart_Inbox SHALL show "Received N emails" that opens, on hover, click, focus with Enter or Space, and touch, a popover listing each source email's sender, subject, and received time.
10. WHEN the user activates a popover row, THE Smart_Inbox SHALL open a right-side drawer that fetches and shows the real Gmail thread (subject, sender, recipients, received time, plain-text body), an "Open in Gmail" link when the thread ID is valid, and a Close control, without calling the AI_Service.
11. THE drawer SHALL offer "Draft reply", which inserts the existing Composer_Card populated by the Draft_Builder into the current chat without calling the AI_Service.
12. THE Smart_Inbox SHALL exclude locally built Gmail turns (Draft_Builder output) from the context of later AI requests.
13. THE Smart_Inbox SHALL never show an archive success toast for live Gmail data.

### Requirement 14: P0 — Personal Assistant, natural-language Gmail digests, safe email viewer

**User Story:** As a demo presenter, I want a named personal assistant that checks Gmail on request in batches and shows original emails cleanly, so that Gmail feels like a contextual tool inside conversations.

This requirement supersedes Requirement 13.2 (composer Check Gmail action) and Requirement 1.1's Gallery placement.

#### Acceptance Criteria

1. THE Sidebar SHALL show Home, Search chats, Threads, a Personal Assistant entry in the former Gallery position, and Connectors, and SHALL NOT show Gallery; the `/gallery` route SHALL remain available.
2. THE chat composer SHALL NOT show a Check Gmail chip or `@` menu row.
3. WHEN the Personal Assistant entry is activated, THE Smart_Inbox SHALL open (or create once) a dedicated assistant conversation.
4. WHEN the assistant conversation opens with no saved assistant name and no turns, THE Smart_Inbox SHALL show one local greeting asking what to call the assistant, without calling the AI_Service.
5. WHEN the user replies to the greeting with a name, or writes "rename yourself to X", "call yourself X", or "change your name to X" in any chat, THE Smart_Inbox SHALL save the sanitized name, confirm it in a local assistant reply, and SHALL NOT call the AI_Service for that message.
6. WHEN the user writes "reset your name", THE Smart_Inbox SHALL clear the saved name and confirm it.
7. THE assistant name SHALL be set only from user-typed messages, persisted in browser storage, reloaded on refresh and in new chats, and shown in the assistant entry and assistant message headers.
8. WHILE a name is saved, THE Smart_Inbox SHALL send the model an identity line naming the assistant, stating that only the user can change the name, and stating that the assistant cannot monitor email or calendar in the background.
9. WHEN the user sends a natural-language Gmail request (for example "Check my Gmail", "Summarize unread mail", or "What needs my attention?") while connected, THE Smart_Inbox SHALL run the Gmail digest flow instead of a plain chat request; drafting, replying, or sending requests SHALL NOT trigger it.
10. WHEN the user sends a Gmail request while not connected, THE Smart_Inbox SHALL show a message pointing to Connectors and SHALL NOT send the request to the AI_Service, except that "What needs my attention?" falls through to normal chat.
11. THE digest flow SHALL count messages (not threads), use batches of 5, and label what was counted ("5 latest inbox messages", "5 new messages since your last check", "5 unread messages").
12. THE Smart_Inbox SHALL keep per-account, per-browser digest state (Gmail history ID, seen message IDs, pending message IDs) and SHALL find new messages with the Gmail History API, falling back to the latest messages with a visible note when the history ID has expired.
13. THE Smart_Inbox SHALL NOT summarize a message already summarized in a previous batch, SHALL NOT silently drop new messages, and SHALL keep unsummarized new messages pending for the next batch.
14. THE digest state SHALL change only after the user confirms sharing; declining SHALL leave it unchanged.
15. WHEN more messages remain, THE digest SHALL offer a continuation control ("Next 5 · N remaining" or "Load 5 older") that runs the same consent-gated flow.
16. WHEN no new messages exist, THE Smart_Inbox SHALL say so in a local reply without calling the AI_Service.
17. THE digest SHALL highlight at most one most-important message, with a reason grounded in the email text (security alert, explicit deadline, direct request), and SHALL NOT mark promotional or bulk mail as needing a reply unless it is a security notice.
18. THE Smart_Inbox SHALL NOT claim that it monitors or delivers digests in the background.
19. THE right-side drawer SHALL load a message by ID, show subject, sender name and address, To and Cc, exact local timestamp, account, a safe body, and Open in Gmail; it SHALL have a visible header close X with an accessible label, close on Escape and on outside click, return focus to the element that opened it, keep the chat scroll position, offer Previous and Next among the digest's sources, and use full width on narrow screens.
20. THE email viewer SHALL render HTML email as a structured block list built on the server (headings, paragraphs, lists, inline links, call-to-action buttons, images, dividers) and SHALL never inject email HTML.
21. THE email viewer SHALL label links with their anchor text, or with a compact host and path ending in an ellipsis when the text is empty or a URL; it SHALL keep the exact original href, show the full URL in the link title, allow only http, https, and mailto links, and show the real destination host when anchor text names a different domain.
22. THE email viewer SHALL block external images by default, drop tracking-pixel-sized images, and load images only after the user opts in, with `referrerPolicy="no-referrer"`; THE server SHALL NOT fetch email URLs or images.
23. THE email viewer SHALL show Unsubscribe only when the `List-Unsubscribe` header contains an https URL, as a link that opens in a new tab and never runs automatically.
24. THE email viewer SHALL collapse detected footer content under "More details" without deleting it and SHALL offer a plain-text view.
25. THE Smart_Inbox SHALL keep Gmail read-only, keep Send via Gmail disabled, and show no sent or archive success messages for Gmail data.

### Requirement 15: Grounded data, shared primitives, GitHub, documents, Calendar (final sprint)

**User Story:** As a demo presenter, I want every answer about my Gmail, GitHub, documents, and Calendar to come from real data shown by deterministic components, so that the demo never shows fabricated facts.

#### Acceptance Criteria

1. THE system prompt SHALL instruct the model never to fabricate emails, invoices, amounts, payment states, GitHub activity, calendar events, or document values, and to render the grounded components for account data instead.
2. THE Smart_Inbox SHALL NOT show "needs reply", "Archive", "Paid", or similar status for Gmail content unless the value comes from real data and the action is permitted.
3. WHEN the user asks to find specific Gmail messages (sender, topic, invoice, today), THE Smart_Inbox SHALL search Gmail with a validated query and show the real matches, a Not found state, a Connect Gmail state, or an actionable error, without calling the AI_Service.
4. WHEN a matched email looks like an invoice or receipt, THE Smart_Inbox SHALL show only fields extracted verbatim from that email, with each missing field shown as "Unknown".
5. THE email viewer SHALL render repeated job-alert entries as compact sections (role, company, location, "View job") when the structure is reliably detected.
6. THE Smart_Inbox SHALL provide shared presentation primitives (empty, error, loading, metric, table, chart, heatmap, timeline, evidence link, confirmation preview, connector status, source drawer shell) reused across connectors.
7. THE GitHub connector SHALL read a server-only `GITHUB_TOKEN`, never expose it to the browser, use bounded GraphQL queries with cursor pagination, timeouts, retry with backoff on rate limits, and a short-lived cache.
8. THE GitHub views SHALL show contribution totals, a contribution heatmap, monthly activity, organization and repository breakdowns, merged PRs, and per-PR reviews, CodeRabbit comments, timeline, and commit graph from real API data with source URLs.
9. THE GitHub views SHALL group review feedback into themes deterministically and link each theme to its source comments.
10. THE GitHub views SHALL label a bounty award or payment as verified only from an accessible award or payment record and otherwise state that verification is unavailable, never inferring payouts from PRs or labels.
11. THE Smart_Inbox SHALL parse uploaded PDFs on the server with a maintained library, keep page numbers, report when a PDF has no extractable text, and parse CSVs in the browser with a maintained parser, validating file type and size.
12. THE Smart_Inbox SHALL keep uploaded documents in browser memory scoped to the conversation and not persist them.
13. THE document charts, tables, and KPIs SHALL compute every number deterministically from the parsed data; the model SHALL only choose columns, aggregation, and chart type.
14. THE document answers SHALL carry page or row references.
15. THE Calendar connector SHALL request `calendar.events` through incremental authorization on the same Google account, rejecting a different account without replacing the session.
16. WHEN the user describes a schedule, THE Smart_Inbox SHALL show an editable event preview with timezone, recurrence, assumed or missing values flagged, and conflicts from the real calendar, and SHALL create events only after one explicit confirmation.
17. THE Calendar writes SHALL use deterministic event IDs so retries cannot create duplicates, and SHALL report each event's real result and link, including partial failures.
18. THE Smart_Inbox SHALL NOT send GitHub data, Calendar data, or Gmail data to the AI_Service without the applicable consent, and SHALL NOT add background jobs.

### Requirement 16: Intelligent UI refinement, drafting and sending, GitHub App, multi-user

**User Story:** As a demo presenter, I want the assistant to pick the right existing UI, acknowledge requests naturally, draft and send real replies safely, and let each user connect their own accounts.

#### Acceptance Criteria

1. THE Smart_Inbox SHALL keep one component-selection policy, derived from the registered library, that maps request categories (person, movie or media, general knowledge, interactive, places, Gmail, GitHub, documents, schedules, actions) to existing components and a visual complexity level, and SHALL include it in the model rules.
2. WHEN a request is general knowledge or small talk, THE model SHALL answer in plain prose with no cards.
3. THE lead-in shown above a generated card SHALL be the model's own one-line acknowledgement of the specific request, or a deterministic acknowledgement built from the card's real props, and never a fixed sentence reused for every request.
4. THE Smart_Inbox SHALL remove invisible padding characters from Gmail snippets and summaries while keeping emoji joiners and script-required joiners.
5. THE Smart_Inbox SHALL bind every connector cookie to an encrypted per-browser app session, reject connector cookies that belong to another session, provide Logout, and protect mutations with Origin checks.
6. THE Gmail allowlist SHALL be enforced when `GMAIL_ALLOWED_ACCOUNTS` is set; WHERE `GMAIL_ALLOW_ANY_ACCOUNT=1`, any verified Google account permitted by the OAuth client may connect.
7. THE GitHub connector SHALL use a user GitHub App authorization (state, PKCE, encrypted session-bound cookie, refresh, disconnect), and SHALL NOT use a global developer token.
8. THE CalendarPlan SHALL default to a compact grouped view with suggested times labeled "Suggested", a reminder, an Edit details disclosure, and one "Add to Google Calendar" action followed by a final confirmation.
9. THE Calendar plan SHALL support weekly, daily, every-N-days, and one-time recurrence and SHALL default reminder events to 15 minutes.
10. WHEN the user chooses Draft reply, THE Smart_Inbox SHALL ask consent, generate the body through the existing Thesys gateway from the real email, and fill the existing EmailComposerCard with the real sender address and subject.
11. THE Smart_Inbox SHALL warn before drafting replies to automated, no-reply, or one-time-code messages.
12. THE conversation SHALL keep one active draft: a new draft replaces the previous one after confirming any unsaved edits, and "Send this email" uses the current edited draft.
13. THE Smart_Inbox SHALL send email only after incremental `gmail.send` authorization, a final preview, and explicit confirmation; it SHALL keep reply threading, block duplicate sends, and report success only from the Gmail API response.
14. THE Smart_Inbox SHALL export selected source-backed OpenUI results as a responsive HTML email with a text alternative, sent to the user's own address after preview and confirmation.
15. THE UI SHALL use restrained transitions, hover and focus states, and respect reduced motion.

### Requirement 17: Reliability and UX stabilization

**User Story:** As a demo presenter, I want drafting and sending, scoped GitHub questions, document charts, and follow-ups to work reliably, so that the demo never loses context or fakes results.

#### Acceptance Criteria

1. THE Smart_Inbox SHALL keep one host-managed active Gmail draft per conversation with draft ID, account, validated recipients, subject, body, tone, optional message and thread metadata, status, and idempotency key; model-generated email cards SHALL become sendable only after the host validates and adopts them.
2. WHEN replying to a Gmail message, THE Smart_Inbox SHALL take the recipient from the server-fetched Reply-To or From address, never from a display name.
3. WHEN the user asks to send a draft to themselves, THE Smart_Inbox SHALL fill the connected account's verified address.
4. WHEN the user says "send it" or an equivalent while an active draft exists, THE Smart_Inbox SHALL open the send confirmation for that draft and SHALL NOT create a new card or call the AI_Service.
5. THE Send control SHALL show the specific reason it is unavailable (disconnected, send permission missing, invalid recipient, empty body, unverified draft, sending, already sent, error) with a working next action.
6. THE Gmail draft cards SHALL NOT show a needs-reply status or Save PNG.
7. THE GitHub routes and components SHALL accept owner, repository, login, year, state, and PR filters, apply them in the data layer, and show an accurate empty or permission state when nothing matches.
8. THE GitHub views SHALL distinguish a public profile lookup from the connected account and SHALL NOT substitute the connected account for a requested username.
9. THE review-theme classifier SHALL exclude bot status and summary boilerplate, classify only on meaningful evidence, and show file path, line, and source link for each item.
10. THE uploaded document SHALL stay available to every chart in the same chat after streaming, remounts, and chat switches for the browser session, with explicit IDs, size limits, a remove control, and expiry.
11. WHEN a document is missing, THE chat turn SHALL show one recovery state, not one per chart.
12. THE Smart_Inbox SHALL keep a typed per-conversation context (Gmail message, active draft, selected results, GitHub filters and PR, document, calendar plan, pending action) and guard asynchronous results with the conversation and request they belong to.

### Requirement 18: Consistent chat, correct routing, clean sidebar, inbox awareness

**User Story:** As a demo presenter, I want every message to look consistent, one submission to produce one message, a clean sidebar, and My Assistant to notice new mail while the app is open.

#### Acceptance Criteria

1. THE Smart_Inbox SHALL render every user, assistant, local, streamed, and status message through one shared message shell with the same typography, spacing, radius, background tokens, header, and maximum width.
2. ONE user submission SHALL create exactly one user turn, and one streamed response SHALL keep one stable assistant turn identity from first token to completion.
3. ONE logical assistant turn SHALL render its acknowledgement and its OpenUI result in a single message group.
4. WHEN the user asks to find, rank, or prioritize emails, THE Smart_Inbox SHALL run Gmail retrieval with priority ranking and SHALL NOT open a draft composer.
5. THE sidebar SHALL show curated samples labeled "Sample" and genuine user chats, SHALL hide archived and known test clutter through a reversible filter, and SHALL NOT delete any chat.
6. WHILE Gmail is connected and the page is visible, THE Smart_Inbox SHALL poll for new inbox messages at a configurable interval (default 90 seconds, minimum 30), pause while hidden, check once on becoming visible, and back off on errors.
7. WHEN new messages arrive, THE My Assistant chat SHALL show one grouped "Received N new emails" activity event with the sources popover and drawer, deduplicated by message ID, metadata only unless the user has consented to AI summaries.
8. THE inbox activity SHALL NOT appear in another browser session, SHALL NOT interrupt pending confirmations, and SHALL NOT add messages when nothing new arrives.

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

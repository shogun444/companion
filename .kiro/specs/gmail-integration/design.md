# Design Document: Gmail Integration

## Overview

This design connects one allowlisted test Gmail account to the existing Smart Inbox demo through the shortest working vertical slice:

Connect Gmail → Google OAuth → fetch real threads → open a thread → populate the existing `EmailComposerCard`.

It adds no database, no app login, and no change to the OpenUI renderer, Gmail UI, SVG assets, or chat architecture. Everything new lives in:

- a `/connectors` page and one sidebar link,
- `/api/gmail/*` route handlers,
- server-only helpers under `src/lib/gmail/`,
- one client-safe `Draft_Builder` that emits an OpenUI Lang program rendered by the existing `<Renderer>` with existing library components (`ChannelFrame`, `EmailComposerCard`, `Card`, `Text`, `Caption`).

Real sending is deferred. The existing "Send via Gmail" button stays visible and disabled.

### Key decisions

| Decision | Choice | Reason |
| --- | --- | --- |
| Token storage | Two AES-256-GCM encrypted, HTTP-only cookies per browser: `si_gmail_session` (refresh token + identity) and `si_gmail_access` (access token + expiry) | No database or second storage system. Per-browser cookies isolate sessions with no shared global token. Splitting keeps each cookie under the 4 KB browser limit, since Google access tokens can reach 2,048 bytes. |
| OAuth flow | Authorization code + PKCE S256 + `state` + `nonce`, confidential client | Server-side flow with the existing Google client. |
| ID token verification | `google-auth-library` `OAuth2Client.verifyIdToken({ idToken, audience })` | Maintained by Google. Verifies the signature against Google's certificates and checks `aud`, `iss`, and `exp`. Nonce and `email_verified` are checked by our code afterwards. |
| Credential env names | `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, falling back to `ClientID` / `Clientsecret` | See "Environment variables". |
| HTML email | Never rendered. Prefer `text/plain`; otherwise convert HTML to plain text on the server | No HTML sanitizer dependency and no XSS path. |
| Mapping to UI | `Draft_Builder` produces OpenUI Lang for an assistant `ThreadTurn`, rendered by the existing `<Renderer>` | Reuses the existing card, tone switcher, Copy, and Save PNG with no visual changes and no model call. |
| Non-AI draft | Starter_Template only (greeting, blank body, sign-off), labeled "starter template" | Nothing is presented as AI output without a model invocation. |
| Gmail data persistence | In memory only; excluded from `localStorage` | Real email content is not written to browser storage. |
| Canonical origin | OAuth start redirects to the `GOOGLE_REDIRECT_URI` origin (`http://localhost:3000`) before setting cookies | Cookies are host-scoped, and `scripts/dev.mjs` binds `127.0.0.1`. A browser on `127.0.0.1` would not send the transaction cookie to the `localhost` callback. |
| Tests | Focused `node:test` security and integration tests; no property-testing framework | Buildathon priority. |

### Environment variables

A name-only scan of `.env` shows `THESYS_API_KEY`, `DEMO_USER_ID`, `APP_ID`, `ClientID`, `Clientsecret`, and `GOOGLE_REDIRECT_URI`. No file in the project references `GOOGLE_CLIENT_ID` or `GOOGLE_CLIENT_SECRET`; `.env.example` also uses `ClientID` / `Clientsecret`. The config loader therefore reads the documented names first and falls back to the existing names, so the demo works today and you can rename `.env` entries later. `.env.example` is updated to the documented names with a comment about the fallback.

| Name | Status | Use |
| --- | --- | --- |
| `GOOGLE_CLIENT_ID` (fallback `ClientID`) | existing value | Google OAuth client ID and ID-token audience |
| `GOOGLE_CLIENT_SECRET` (fallback `Clientsecret`) | existing value | Client secret, server only |
| `GOOGLE_REDIRECT_URI` | existing (`http://localhost:3000/api/gmail/callback`) | Exact redirect URI |
| `GMAIL_SESSION_SECRET` | new, required, ≥ 32 chars | HKDF input for the cookie key. You set it; the agent never writes its value. |
| `GMAIL_ALLOWED_ACCOUNTS` | new, required | Comma-separated allowlisted Gmail accounts |

The root `.gitignore` rule `.env*` also ignores `.env.example`. Changing that rule is left to you.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    SB[Sidebar + Connectors link]
    CP[/connectors page/]
    CC[cloud-chat.tsx<br/>Gmail_Items in memory]
    R[Existing Renderer<br/>ChannelFrame + EmailComposerCard]
  end
  subgraph Next.js server
    ST[GET /api/gmail/status]
    AS[GET /api/gmail/auth/start]
    CB[GET /api/gmail/callback]
    DC[POST /api/gmail/disconnect]
    TL[GET /api/gmail/threads]
    TD[GET /api/gmail/threads/:id]
    LIB[src/lib/gmail/*<br/>cookie crypto, oauth, mime, gmail-api]
  end
  G[(Google OAuth + Gmail API)]
  CP --> ST & AS & DC
  CC --> TL & TD
  CC -- Draft_Builder --> R
  AS & CB & DC & ST & TL & TD --> LIB --> G
```

### OAuth sequence

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as /api/gmail/auth/start
  participant G as Google
  participant C as /api/gmail/callback
  B->>S: GET
  S->>S: canonical-origin redirect if needed; config checks
  S->>S: state, nonce, PKCE verifier → si_gmail_tx (10 min)
  S-->>B: 302 accounts.google.com/o/oauth2/v2/auth
  B->>G: consent
  G-->>B: 302 GOOGLE_REDIRECT_URI?code&state
  B->>C: GET code, state + si_gmail_tx
  C->>C: redirect URI match, Google error check, state (timing-safe)
  C->>G: POST /token (code, secret, verifier, redirect_uri)
  C->>C: verifyIdToken (signature, aud, iss, exp) + nonce + email_verified
  C->>C: allowlist check (revoke on failure)
  C-->>B: Set si_gmail_session + si_gmail_access; delete si_gmail_tx; 302 /connectors?connected=1
```

## Components and Interfaces

### Server helpers (`src/lib/gmail/`)

Modules that touch secrets import `server-only`. Pure modules (`cookie-crypto.ts`, `oauth-checks.ts`, `mime.ts`, `addresses.ts`, `draft-builder.ts`) use relative imports only, so Node 24 runs their tests directly with native type stripping.

**`config.ts`**
```ts
export function loadGmailConfig(): GmailConfig | { error: "server_misconfigured" | "allowlist_unconfigured" };
// clientId = env.GOOGLE_CLIENT_ID ?? env.ClientID; clientSecret = env.GOOGLE_CLIENT_SECRET ?? env.Clientsecret
// redirectUri = new URL(env.GOOGLE_REDIRECT_URI); sessionSecret length ≥ 32; allowlist = parseList(env.GMAIL_ALLOWED_ACCOUNTS)
```

**`cookie-crypto.ts`**
```ts
export function deriveKey(secret: string): Buffer;               // HKDF-SHA256, info "smart-inbox-gmail-v1", 32 bytes
export function seal(data: unknown, key: Buffer): string;        // base64url(iv12 | ciphertext | tag16)
export function unseal<T>(token: string, key: Buffer): T | null; // null on any failure, never throws
```

**`oauth-checks.ts`**
```ts
export const READ_SCOPES: readonly string[]; // openid, userinfo.email, gmail.readonly
export function createTransaction(): OAuthTransaction;               // 32 random bytes each for state, nonce, verifier
export function pkceChallenge(verifier: string): string;             // base64url(sha256(verifier))
export function buildAuthUrl(tx: OAuthTransaction, cfg: GmailConfig): URL;
export function matchesRedirectUri(requestUrl: URL, redirectUri: URL): boolean; // origin + pathname equality
export function statesMatch(a: string, b: string): boolean;          // timingSafeEqual, false on length mismatch
export function checkIdentity(payload: TokenPayload, nonce: string): { sub: string; email: string } | null; // nonce + email_verified
export function parseList(raw: string | undefined): string[];        // split ",", trim, lowercase, drop empties
export function isAllowed(email: string, list: string[]): boolean;
export function needsRefresh(expiresAt: number, now: number): boolean; // expiresAt - now <= 60_000
export function isValidThreadId(id: string): boolean;                 // ^[A-Za-z0-9_-]{1,64}$
```

**`google.ts`** (server, network): `exchangeCode`, `refreshAccessToken` (returns `{ ok, accessToken, expiresAt } | { invalidGrant: true } | { error }`), `revokeToken`, `verifyIdToken` (wraps `new OAuth2Client(clientId).verifyIdToken`). All `fetch` calls use `cache: "no-store"` and `AbortSignal.timeout(10_000)`. Logs contain only Google `error` code strings.

**`session.ts`** (server): uses the Next.js 16 async `cookies()` API, confirmed in `node_modules/next/dist/docs/` before implementation.
```ts
export async function readStatus(cfg): Promise<PublicStatus>;
export async function writeSession(s: GmailSession, a: AccessState): Promise<void>;
export async function clearAll(): Promise<void>;
export async function getAccessToken(cfg): Promise<{ token: string } | { state: "disconnected" | "expired" }>;
export function sameOrigin(req: Request, appOrigin: string): boolean;
export function toPublicStatus(s: GmailSession | null, error?: ErrorCode): PublicStatus;
```
`getAccessToken` returns the Access_Cookie token when it is valid and not near expiry. Otherwise it refreshes, rewrites the Access_Cookie, and on `invalid_grant` sets `expired: true` in the Session_Cookie.

**`mime.ts`** (Body_Decoder)
```ts
export function decodeBase64Url(data: string): string;  // UTF-8 via TextDecoder, "" on failure
export function extractBody(payload: unknown): string;  // ≤ 20,000 chars + "\n[…truncated]"
export function htmlToText(html: string): string;       // drop script/style/head; <br>/<p>/<div> → newline; strip tags; decode entities
```

**`gmail-api.ts`** (server): `listThreads(token, pageToken?)` calls `threads.list?labelIds=INBOX&maxResults=10`, then `threads.get?format=metadata&metadataHeaders=From,To,Cc,Subject,Date` for each thread in parallel. `getThread(token, id)` calls `threads.get?format=full`. The pure mappers `toThreadSummary` and `toThreadDetail` sort messages by `internalDate` ascending.

**`addresses.ts`**: `parseAddressList(header)` returns `{ name, email }[]` and handles quoted names and commas inside quotes.

### Route handlers (`src/app/api/gmail/`)

All handlers use `runtime = "nodejs"`, `Cache-Control: no-store`, and JSON errors `{ error: { code, message } }` with messages from a fixed table.

| Route | Method | Behavior |
| --- | --- | --- |
| `status/route.ts` | GET | Returns `PublicStatus`. Echoes `?error=` only when it is a known `ErrorCode`. |
| `auth/start/route.ts` | GET | Canonical-origin redirect; config errors redirect to `/connectors?error=…`; sets `si_gmail_tx`; 302 to Google. |
| `callback/route.ts` | GET | Steps per the sequence diagram. Always deletes `si_gmail_tx`. Redirects to `/connectors?error=<code>` or `/connectors?connected=1`. |
| `disconnect/route.ts` | POST | Requires `sameOrigin`; revokes the refresh token (best effort); clears both cookies; returns `{ state: "disconnected" }`. |
| `threads/route.ts` | GET | 401 with state when not connected; validates `pageToken` against `^[A-Za-z0-9_-]{1,256}$`; returns `{ threads, nextPageToken? }`. |
| `threads/[threadId]/route.ts` | GET | Validates the ID before any network call; returns `ThreadDetail`. The Next 16 `params` Promise shape is confirmed in the docs. |

Mailbox GET endpoints also reject requests whose `Sec-Fetch-Site` is `cross-site`.

### Client

**Sidebar** (`cloud-chat.tsx`): one `<Link href="/connectors">` copied from the Gallery block (same class and inline styles), placed directly after it, with an inline plug icon in the same stroke style. Existing SVG files are untouched.

**`src/app/connectors/page.tsx`**: a client component that follows the Offloop reference in the Gallery page's styling (white cards on the existing canvas, `--oui-*` tokens, inline styles). It has a header row with the Gmail mark, a status pill, and a Connect / Reconnect / Disconnect button, plus three cards: "Account" (email, connected on), "Access" (Gmail read: Granted), and "Information" (status, website, privacy policy). `connecting` is local UI state set on click before `window.location.assign("/api/gmail/auth/start")`.

**`src/hooks/use-gmail.ts`** (Phase 3): fetches status and threads, holds Gmail_Items in memory, and exposes `loadThread(id)`, `loadMore()`, and `error`.

**`src/lib/gmail/draft-builder.ts`** (Phase 4, client-safe, pure):
```ts
export function buildReplyContext(detail: ThreadDetail, selfEmail: string): ReplyContext;
export function buildThreadProgram(detail: ThreadDetail, ctx: ReplyContext): string;
export function toOpenUIString(value: string): string;
```
Program shape (positional signatures confirmed from `src/generated/spec.json` during implementation):
```text
root = Col([thread, frame])
thread = Card([m0, m0b, m1, m1b])
m0 = Caption("Shadow <shadow@main.com> · Dec 16, 4:02 PM")
m0b = Text("…plain text body…")
frame = ChannelFrame("gmail", "Shadow", "shadow@main.com", "Dec 16, 4:02 PM", "Re: …", "needs_reply", [card])
card = EmailComposerCard(["shadow@main.com"], "Re: …", "Hi Shadow,\n\n\n\nBest,", "From", "Shadow", "Messages", "3", "Loaded from Gmail · starter template, not AI-generated", "Concise")
```
The program emits no `Markdown`, `HtmlView`, `Link`, or `Image` nodes. The `ThreadTurn.leadIn` is set explicitly to "Loaded this thread from Gmail. The reply below is a starter template." so the existing automatic "I pulled the thread details and drafted your email" lead-in does not apply.

**`InboxItem` extension** (`inbox-store.ts`, Phase 3): optional `source?: "gmail" | "demo"` and `gmail?: { threadId: string }`. Seeded fixtures show a "Demo" label and Gmail_Items show a "Gmail" label. The persistence writer filters out `source === "gmail"`.

**Composer and host changes** (Phase 4):
- `EmailComposerCard`: "Send via Gmail" and its menu "Send to N recipients" item get `disabled`, `aria-disabled`, `opacity: 0.55`, `cursor: not-allowed`, and `title="Sending is not enabled in this demo"`. Layout and colors are otherwise unchanged.
- `SendEmail` host case: stops calling `markItemSent` and the "Sent Gmail" toast. It only shows "Sending is not enabled. No email was sent."
- `CopyDraft`: the card dispatches `alreadyCopied: true` after its own clipboard write, and the host only shows the toast. This gives one write per click.
- AI share gate: when the active item is a Gmail_Item and the user submits a follow-up, a native `window.confirm` names the thread subject. `sendCommand` runs only on confirm. Consent is held per thread in memory.

## Data Models

```ts
interface GmailSession {        // si_gmail_session
  v: 1;
  sub: string;
  email: string;                // verified, lowercase
  refreshToken: string;
  scopes: string[];
  connectedAt: number;
  expired?: boolean;
}

interface AccessState {         // si_gmail_access
  v: 1;
  sub: string;                  // must match session.sub, else ignored
  accessToken: string;
  expiresAt: number;
}

interface OAuthTransaction { state: string; nonce: string; verifier: string; createdAt: number }

type ConnectionState = "disconnected" | "connecting" | "connected" | "expired" | "error";

interface PublicStatus {        // the only session-derived shape sent to the browser
  state: Exclude<ConnectionState, "connecting">;
  email?: string;
  connectedAt?: number;
  scopes?: string[];
  error?: ErrorCode;
}

type ErrorCode = "state_mismatch" | "redirect_mismatch" | "consent_denied" | "identity_invalid"
  | "account_not_allowed" | "allowlist_unconfigured" | "server_misconfigured" | "token_exchange_failed";

interface Address { name: string; email: string }
interface ThreadSummary { id: string; from: Address; to: Address[]; subject: string; date: string; snippet: string; messageCount: number }
interface ThreadMessage { id: string; from: Address; to: Address[]; cc: Address[]; subject: string; date: string; internalDate: number; body: string }
interface ThreadDetail { id: string; subject: string; messages: ThreadMessage[] }
interface ReplyContext { recipients: string[]; subject: string; draft: string }
```

### Cookies and size budget

| Cookie | Content | Attributes | Worst-case size |
| --- | --- | --- | --- |
| `si_gmail_tx` | `seal(OAuthTransaction)` | HttpOnly, SameSite=Lax, Path=/api/gmail, Max-Age=600 | about 300 B |
| `si_gmail_session` | `seal(GmailSession)` | HttpOnly, SameSite=Lax, Path=/, Max-Age=30 days | about 1.1 KB with a 512 B refresh token |
| `si_gmail_access` | `seal(AccessState)` | HttpOnly, SameSite=Lax, Path=/, Max-Age = token lifetime | about 2.9 KB with a 2,048 B access token |

`Secure` is added on HTTPS. `SameSite=Lax` is needed because Google's callback is a cross-site top-level GET. Base64url adds about 33%, and AES-GCM adds 28 bytes before encoding. A test serializes both cookies with worst-case tokens and asserts each full `Set-Cookie` string is ≤ 4,000 bytes. The ID token is never stored.

## Error Handling

| Situation | Server result | UI |
| --- | --- | --- |
| Missing Google credential or short `GMAIL_SESSION_SECRET` | `server_misconfigured` | `error` state with a setup hint naming the variable, never its value |
| Empty allowlist | `allowlist_unconfigured` | `error` state |
| State or redirect mismatch | `state_mismatch` / `redirect_mismatch` | `error` state, Reconnect |
| User cancels consent | `consent_denied` | `error` state, Reconnect |
| Token exchange fails | `token_exchange_failed` | `error` state, Reconnect |
| ID token rejected, nonce mismatch, unverified email | `identity_invalid` | `error` state |
| Non-allowlisted account | token revoked, `account_not_allowed` | `error` state naming the rule, not the account |
| Cookie tamper or decrypt failure | cookie deleted, treated as absent | `disconnected` |
| `invalid_grant` on refresh | `expired` | Reconnect; sidebar falls back to fixtures |
| Gmail 429/5xx | 502 `gmail_unavailable` | Non-blocking toast; fixtures remain |
| Gmail 401 after refresh | `expired` | Reconnect |
| Invalid thread ID or page token | 400 | Toast |

## Testing Strategy

The project's existing `node --test` runner is extended to `tests/gmail/*.test.ts`. Node 24 strips types natively and no new test framework is added.

**Focused security tests (Phase 2, required)**
- Cookie crypto: seal/unseal round trip; a flipped character, truncation, or a different secret returns `null` without throwing.
- Cookie size: worst-case `si_gmail_session` and `si_gmail_access` `Set-Cookie` strings are each ≤ 4,000 bytes.
- `statesMatch`: equal strings, different strings, and different lengths.
- `matchesRedirectUri`: exact match, different port, different host (`127.0.0.1` vs `localhost`), different path, and an extra query string (accepted).
- `buildAuthUrl`: exact scope set, `redirect_uri`, `access_type=offline`, `prompt=consent`, and an S256 challenge matching the verifier.
- `isAllowed` / `parseList`: case and whitespace variants, empty list allows nothing.
- `checkIdentity`: nonce mismatch and `email_verified: false` are rejected.
- `toPublicStatus`: the output JSON never contains token values.

**Callback integration tests (Phase 2, required)**: the callback handler with `fetch` and `verifyIdToken` stubbed covers state mismatch, redirect mismatch, consent denied, ID token rejection, a non-allowlisted account (revoke called, no session cookie), empty allowlist, short secret, and a successful connect that sets both cookies with HttpOnly and SameSite=Lax and deletes `si_gmail_tx`.

**Phase 3 tests**: `extractBody` on multipart/alternative, nested multipart/mixed with attachment, HTML-only with `<script>`, malformed base64, and over-length bodies; `toThreadDetail` ordering; thread ID validation; thread route 401 and 400 branches.

**Phase 4 tests**: `buildThreadProgram` output parsed with the `@openuidev/lang-core` parser for a thread containing quotes, backslashes, newlines, and Unicode, asserting `EmailComposerCard` props equal the built context; reply recipients dedupe and self-exclusion; the "Re:" prefix is not doubled.

**Manual checkpoints**: real connect, status, and disconnect with the allowlisted account and a rejection of a non-allowlisted account (Phase 2); real threads and decoding (Phase 3); card population, editing, tone, copy, Save PNG, disabled send, and the AI share confirm (Phase 4); session isolation in a second browser profile, a secret grep of `.next/static`, and existing chat streaming (final).

## Correctness Properties

At the user's direction, this buildathon scope adds no generative testing framework. Each invariant below is checked with the focused example-based `node:test` cases listed in the Testing Strategy.

### Property 1: Cookie sealing round trip and tamper rejection
For every tested session value, unsealing a sealed cookie returns the original value, and every tested tampered, truncated, or foreign-secret cookie returns `null` without throwing.
**Validates: Requirements 5.1, 5.8**

### Property 2: Cookie size budget
For worst-case tokens (2,048-byte access token, 512-byte refresh token), each full `Set-Cookie` string is at most 4,000 bytes.
**Validates: Requirements 5.4**

### Property 3: No secrets in public status
For every tested session, the serialized `PublicStatus` contains no access token, refresh token, or ID token value.
**Validates: Requirements 5.6**

### Property 4: OAuth checks reject mismatches
For every mismatching state, redirect URI, nonce, unverified email, or non-allowlisted email in the test tables, the corresponding check rejects the input.
**Validates: Requirements 3.6, 3.7, 4.2, 4.4, 4.5**

### Property 5: Draft program round trip
For every tested thread, parsing the Draft_Builder program yields `EmailComposerCard` props equal to the built recipients, subject, and draft.
**Validates: Requirements 9.6**

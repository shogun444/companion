// Shared Gmail integration types. Pure module: no `@/` imports and no runtime
// dependencies, so Node's native type stripping can load it in tests.

export type ConnectionState =
  | "disconnected"
  | "connecting"
  | "connected"
  | "expired"
  | "error";

export type ErrorCode =
  | "state_mismatch"
  | "redirect_mismatch"
  | "consent_denied"
  | "identity_invalid"
  | "account_not_allowed"
  | "allowlist_unconfigured"
  | "server_misconfigured"
  | "token_exchange_failed"
  | "calendar_requires_gmail"
  | "send_requires_gmail"
  | "send_not_granted"
  | "account_mismatch";

/** Authorization mode: Gmail read (default), incremental Calendar/send, or single-click all Google scopes. */
export type AuthMode = "read" | "calendar" | "send" | "all";

/** The only session-derived shape sent to the browser. Never holds tokens. */
export interface PublicStatus {
  state: Exclude<ConnectionState, "connecting">;
  email?: string;
  picture?: string;
  connectedAt?: number;
  scopes?: string[];
  /** True when the granted scopes include `calendar.events`. */
  calendar?: boolean;
  /** True when the granted scopes include `gmail.send`. */
  canSend?: boolean;
  error?: ErrorCode;
}

/** Contents of the encrypted `si_gmail_session` cookie. */
export interface GmailSession {
  v: 1;
  sub: string;
  /** Verified, lowercase. */
  email: string;
  picture?: string;
  refreshToken: string;
  scopes: string[];
  connectedAt: number;
  expired?: boolean;
}

/** Contents of the encrypted `si_gmail_access` cookie. */
export interface AccessState {
  v: 1;
  /** Must match `GmailSession.sub`, otherwise the access cookie is ignored. */
  sub: string;
  accessToken: string;
  expiresAt: number;
}

/** Contents of the encrypted `si_gmail_tx` cookie for one authorization attempt. */
export interface OAuthTransaction {
  state: string;
  nonce: string;
  verifier: string;
  createdAt: number;
  /** Absent means "read". */
  mode?: AuthMode;
}

/** Fixed user-facing messages. UI error text comes only from this table. */
export const ERROR_MESSAGES: Readonly<Record<ErrorCode, string>> = Object.freeze({
  state_mismatch:
    "The sign-in request didn't match. Please try connecting again.",
  redirect_mismatch:
    "Google returned to an unexpected address. Open the app at the configured redirect origin and reconnect.",
  consent_denied:
    "Google access was not granted. Reconnect to try again. Keep Gmail access selected when adding Calendar or sending.",
  identity_invalid:
    "Google couldn't confirm a verified account identity. Please try again.",
  account_not_allowed: "This Google account isn't on the demo allowlist.",
  allowlist_unconfigured:
    "No accounts are allowed to connect yet. Set GMAIL_ALLOWED_ACCOUNTS on the server, or set GMAIL_ALLOW_ANY_ACCOUNT=1 to allow any verified Google account.",
  server_misconfigured:
    "Gmail OAuth isn't configured on the server. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (or ClientID and Clientsecret), GOOGLE_REDIRECT_URI, and GMAIL_SESSION_SECRET (at least 32 characters).",
  token_exchange_failed:
    "Google sign-in couldn't be completed. Please reconnect.",
  calendar_requires_gmail: "Connect Gmail first, then add Calendar.",
  send_requires_gmail: "Connect Gmail first, then allow sending.",
  send_not_granted:
    "Sending wasn't allowed. Keep \"Send email on your behalf\" selected on the Google screen and try again.",
  account_mismatch:
    "That's a different Google account. Calendar and sending must use the connected Gmail account.",
});

export function isErrorCode(value: unknown): value is ErrorCode {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(ERROR_MESSAGES, value)
  );
}

// Phase 3 data shapes, shared by the server mappers and the client.

export interface Address {
  name: string;
  email: string;
}

export interface ThreadSummary {
  id: string;
  from: Address;
  to: Address[];
  subject: string;
  date: string;
  snippet: string;
  messageCount: number;
}

export interface ThreadMessage {
  id: string;
  from: Address;
  to: Address[];
  cc: Address[];
  subject: string;
  date: string;
  internalDate: number;
  body: string;
  /** Validated `Reply-To` address, when present. */
  replyTo?: string;
}

export interface ThreadDetail {
  id: string;
  subject: string;
  messages: ThreadMessage[];
}

// P0 message-level shapes.

export interface MessageSummary {
  id: string;
  threadId: string;
  from: Address;
  to: Address[];
  cc: Address[];
  subject: string;
  /** ISO 8601, or "" when unknown. */
  date: string;
  internalDate: number;
  snippet: string;
  /** System labels only (INBOX, UNREAD, IMPORTANT, STARRED, SENT, SPAM, TRASH, DRAFT, CATEGORY_*). */
  labelIds: string[];
  /** Raw `List-Unsubscribe` header, trimmed, at most 2,000 chars. Present in metadata and full fetches. */
  listUnsubscribe?: string;
  /** RFC 5322 `Message-ID` header (`<id@host>`), when present and well-formed. Used for reply threading. */
  rfcMessageId?: string;
  /** RFC 5322 `References` header: space-separated `<id@host>` values, when present and well-formed. */
  references?: string;
  /** First `Reply-To` address (bare, lowercase), only when it is a valid email. Replies go here before `from`. */
  replyTo?: string;
}

export interface MessageDetail extends MessageSummary {
  /** Plain text via `extractBody`. */
  body: string;
}

export interface ReplyContext {
  recipients: string[];
  subject: string;
  draft: string;
}

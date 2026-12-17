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
  | "token_exchange_failed";

/** The only session-derived shape sent to the browser. Never holds tokens. */
export interface PublicStatus {
  state: Exclude<ConnectionState, "connecting">;
  email?: string;
  connectedAt?: number;
  scopes?: string[];
  error?: ErrorCode;
}

/** Contents of the encrypted `si_gmail_session` cookie. */
export interface GmailSession {
  v: 1;
  sub: string;
  /** Verified, lowercase. */
  email: string;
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
}

/** Fixed user-facing messages. UI error text comes only from this table. */
export const ERROR_MESSAGES: Readonly<Record<ErrorCode, string>> = Object.freeze({
  state_mismatch:
    "The sign-in request didn't match. Please try connecting again.",
  redirect_mismatch:
    "Google returned to an unexpected address. Open the app at the configured redirect origin and reconnect.",
  consent_denied: "Google access was not granted. Reconnect to try again.",
  identity_invalid:
    "Google couldn't confirm a verified account identity. Please try again.",
  account_not_allowed: "This Google account isn't on the demo allowlist.",
  allowlist_unconfigured:
    "No accounts are allowed to connect yet. Set GMAIL_ALLOWED_ACCOUNTS on the server.",
  server_misconfigured:
    "Gmail OAuth isn't configured on the server. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (or ClientID and Clientsecret), GOOGLE_REDIRECT_URI, and GMAIL_SESSION_SECRET (at least 32 characters).",
  token_exchange_failed:
    "Google sign-in couldn't be completed. Please reconnect.",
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
}

export interface ThreadDetail {
  id: string;
  subject: string;
  messages: ThreadMessage[];
}

export interface ReplyContext {
  recipients: string[];
  subject: string;
  draft: string;
}

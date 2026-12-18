// Detects automated email that should not get a drafted reply without a
// warning (Requirement 16.11): no-reply senders, one-time codes, security
// alerts, and bulk mail. Pure and client-safe: no imports.

export type AutomatedReason = "no_reply" | "one_time_code" | "security_alert" | "bulk";

export interface AutomatedInput {
  /** A raw `From` value ("Name <a@b.c>" or "a@b.c") or a parsed address. */
  from: string | { name?: string; email?: string };
  subject: string;
  body: string;
  listUnsubscribe?: string;
}

export interface AutomatedResult {
  automated: boolean;
  reason?: AutomatedReason;
}

/** Only the start of the body is scanned. */
const BODY_SCAN_CHARS = 3_000;

const NO_REPLY_LOCAL_PARTS = new Set([
  "notification",
  "notifications",
  "mailerdaemon",
  "postmaster",
  "bounce",
  "bounces",
]);

const ONE_TIME_CODE = [
  /\b(?:verification|security|confirmation|login|log-in|sign[- ]?in|authentication|auth|access|passcode|2fa|otp)\s+code\b/i,
  /\bone[- ]time\s+(?:password|passcode|code|pin)\b/i,
  /\bOTP\b/,
  /\byour\s+(?:[a-z]+\s+){0,2}(?:code|pin|passcode)\s+is\s*:?\s*[A-Z0-9]{0,3}[- ]?\d{4,8}\b/i,
  /\b\d{4,8}\s+is\s+your\s+(?:[a-z]+\s+){0,2}(?:code|pin|passcode)\b/i,
];

const SECURITY_ALERT = [
  /\bsecurity\s+alert\b/i,
  /\bnew\s+sign[- ]?in\b/i,
  /\bsign[- ]?in\s+attempt\b/i,
  /\bsuspicious\s+(?:activity|sign[- ]?in|login)\b/i,
  /\bunusual\s+(?:sign[- ]?in\s+)?activity\b/i,
  /\byour\s+apple\s+(?:id|account)\s+was\s+used\b/i,
  /\bmicrosoft\s+account\s+(?:security|unusual)\b/i,
  /\b(?:password|passkey)\s+(?:was\s+)?(?:changed|reset)\b/i,
  /\b2-step\s+verification\s+(?:turned|is)\b/i,
];

function senderEmail(from: AutomatedInput["from"]): string {
  if (typeof from === "string") {
    const angle = /<([^<>]*)>/.exec(from);
    return (angle ? angle[1] : from).trim().toLowerCase();
  }
  return typeof from?.email === "string" ? from.email.trim().toLowerCase() : "";
}

function isNoReplySender(email: string): boolean {
  const at = email.lastIndexOf("@");
  if (at <= 0) return false;
  // "no-reply+tag" → "noreply"
  const local = email.slice(0, at).split("+")[0].replace(/[-_.]/g, "");
  return (
    local.includes("noreply") ||
    local.includes("donotreply") ||
    NO_REPLY_LOCAL_PARTS.has(local)
  );
}

export function isAutomatedMessage(input: AutomatedInput): AutomatedResult {
  const subject = typeof input.subject === "string" ? input.subject : "";
  const body = typeof input.body === "string" ? input.body.slice(0, BODY_SCAN_CHARS) : "";
  const text = `${subject}\n${body}`;

  if (ONE_TIME_CODE.some((re) => re.test(text))) return { automated: true, reason: "one_time_code" };
  if (SECURITY_ALERT.some((re) => re.test(subject))) return { automated: true, reason: "security_alert" };
  if (isNoReplySender(senderEmail(input.from))) return { automated: true, reason: "no_reply" };
  if (typeof input.listUnsubscribe === "string" && input.listUnsubscribe.trim() !== "") {
    return { automated: true, reason: "bulk" };
  }
  return { automated: false };
}

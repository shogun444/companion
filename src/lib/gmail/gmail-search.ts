/**
 * Gmail search helpers: pure, client-safe (Requirements 15.3, 15.4).
 *
 * `gmailSearchQuery` turns a specific natural-language request ("emails from
 * Stripe", "my invoices", "what arrived today", "emails about rent") into a
 * Gmail search query plus a human label. It is conservative: drafting or
 * sending requests, questions about Gmail itself, and generic "check my
 * gmail" requests (handled by the digest) return null.
 *
 * `extractInvoiceFacts` reads only verbatim matches from a message. It never
 * computes, converts, or guesses a value; a missing field is null.
 */

import { ABOUT_GMAIL, ACTION_VERB, MAIL_WORD, normalize } from "./gmail-intent.ts";

export interface GmailSearch {
  query: string;
  label: string;
}

const MAX_INPUT = 200;
const MAX_QUERY = 200;
const MAX_TOPIC_WORDS = 8;

/** Removes everything outside `[\p{L}\p{N}.@_-]` and leading/trailing punctuation. */
function sanitizeToken(raw: string): string {
  return raw.replace(/[^\p{L}\p{N}.@_-]/gu, "").replace(/^[.@_-]+|[.@_-]+$/g, "");
}

const NOT_A_SENDER = new Set([
  "a", "an", "the", "my", "me", "this", "that", "these", "those", "today", "yesterday",
  "tomorrow", "last", "past", "all", "any", "anyone", "someone", "everyone", "everybody",
  "anybody", "here", "there", "now", "inbox", "gmail", "email", "emails", "mail", "work",
]);

/** Words that can precede "invoice"/"receipt"/"bill" without naming a sender. */
const NOT_A_BILLER = new Set([
  ...NOT_A_SENDER,
  "latest", "recent", "new", "old", "unpaid", "paid", "overdue", "pending", "open",
  "outstanding", "previous", "upcoming", "due", "monthly", "yearly", "annual", "weekly",
  "show", "find", "list", "get", "check", "see", "search", "of", "for", "and", "or", "our",
  "your", "his", "her", "their", "every", "some", "one", "two", "any", "final", "first",
  "phone", "mobile", "electricity", "electric", "water", "gas", "internet", "utility",
  "utilities", "credit", "card", "rent", "tax", "medical", "hospital", "cable", "power",
  "energy", "hotel", "grocery", "shopping", "purchase", "order", "payment", "email", "mail",
]);

/** "stripe.com" → "stripe"; email addresses are kept whole. */
function senderToken(raw: string): string | null {
  const token = sanitizeToken(raw);
  if (!token || NOT_A_SENDER.has(token)) return null;
  if (token.includes("@")) return token;
  const parts = token.split(".").filter(Boolean);
  if (parts.length >= 2) return parts[parts.length - 2];
  return token;
}

function displayName(token: string): string {
  return token.includes("@") ? token : token.charAt(0).toUpperCase() + token.slice(1);
}

function localDate(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}/${m}/${d}`;
}

const SENDER = /\bfrom\s+(?:the\s+)?["']?([\p{L}\p{N}.@_-]+)/u;
const INVOICE_WORD = /\b(invoices?|receipts?|bills?|billing)\b/;
const BILLER_BEFORE = /([\p{L}\p{N}.@_-]+)\s+(?:invoices?|receipts?|bills?)\b/u;
const INVOICE_DEFINITION = /^(what|whats|what's)(\s+is|\s+are)?\s+(an?\s+)?(invoices?|receipts?|bills?)\b/;
const TODAY = /\btoday\b/;
const ARRIVAL = /\b(arrived|arrive|came\s+in|come\s+in|received|got)\b/;
/** Trailing "and rank/organize/sort them …" or "by/in priority …" clause. */
const RANKING_TAIL =
  /\s+(?:(?:and|then)\s+)+(?:rank|organi[sz]e|sort|prioriti[sz]e|list|order)\b.*$|\s+(?:by|in)\s+(?:priority|prority|priorty|order of importance|importance|priority order)\b.*$|\s+that\s+needs?\s+(?:priority|attention)\b.*$/;
const TOPIC =
  /\babout\s+(.+?)(?=\s+(?:from|today|since|in\s+my|this\s+week)\b|[?.!,;]*$)/;

export function gmailSearchQuery(text: string, now: Date = new Date()): GmailSearch | null {
  if (typeof text !== "string") return null;
  const t = normalize(text);
  if (!t || t.length > MAX_INPUT) return null;
  if (ACTION_VERB.test(t) || ABOUT_GMAIL.test(t)) return null;

  const hasMail = MAIL_WORD.test(t);
  const unread = /\bunread\b/.test(t);

  // Sender: "from X". Bare "from today" is a date, not a sender.
  const senderMatch = SENDER.exec(t);
  let sender = senderMatch ? senderToken(senderMatch[1]) : null;
  const withoutSender = senderMatch ? t.replace(senderMatch[0], " ") : t;

  // Invoices: an invoice word outside the "from X" phrase, and not a definition question.
  const invoice = INVOICE_WORD.test(withoutSender) && !INVOICE_DEFINITION.test(t);
  if (invoice && !sender) {
    const before = BILLER_BEFORE.exec(withoutSender);
    if (before) {
      const candidate = sanitizeToken(before[1]);
      if (candidate && !NOT_A_BILLER.has(candidate)) sender = senderToken(candidate);
    }
  }

  const today = TODAY.test(t) && (hasMail || ARRIVAL.test(t));

  let topic: string | null = null;
  // "unread" counts as mail context ("unread from Stripe").
  const mailContext = hasMail || invoice || unread;
  if (mailContext) {
    // "emails about rent and rank them by priority": the ranking clause is not part of the topic.
    const m = TOPIC.exec(t.replace(RANKING_TAIL, ""));
    if (m) {
      const words = m[1]
        .split(" ")
        .map(sanitizeToken)
        .filter(Boolean);
      while (words.length && /^(the|a|an|my)$/.test(words[0])) words.shift();
      if (words.length) topic = words.slice(0, MAX_TOPIC_WORDS).join(" ");
    }
  }

  // Sender and topic need mail context ("quotes from Einstein" is not a search).
  if (!mailContext) {
    sender = null;
    topic = null;
  }
  if (!sender && !invoice && !today && !topic) return null;

  const parts: string[] = [];
  if (unread) parts.push("is:unread");
  if (today) parts.push("in:inbox");
  if (sender) parts.push(`from:${sender}`);
  if (invoice) parts.push(sender ? "(invoice OR receipt)" : "(invoice OR receipt OR bill) newer_than:90d");
  if (today) parts.push(`after:${localDate(now)}`);
  if (topic) parts.push(`"${topic}"`);
  const query = parts.join(" ");
  if (query.length > MAX_QUERY) return null;

  let label: string;
  const who = sender ? displayName(sender) : null;
  if (invoice) {
    label = who ? `Invoices and receipts from ${who}` : "Invoices and receipts in the last 90 days";
    if (unread) label = `Unread ${label.charAt(0).toLowerCase()}${label.slice(1)}`;
  } else if (today) {
    label = unread ? "Unread inbox messages from today" : "Inbox messages from today";
    if (who) label += ` from ${who}`;
  } else {
    label = unread ? "Unread emails" : "Emails";
    if (who) label += ` from ${who}`;
  }
  if (topic) label += ` about "${topic}"`;
  return { query, label };
}

// ---------- invoice facts ----------

export type InvoiceFieldLabel = "Amount" | "Due date" | "Invoice number" | "Status" | "Period";

export interface InvoiceField {
  label: InvoiceFieldLabel;
  value: string | null;
  evidence?: string;
}

export interface InvoiceFacts {
  isInvoice: boolean;
  fields: InvoiceField[];
}

const MAX_SCAN = 20_000;
const MAX_EVIDENCE = 160;

const INVOICE_SIGNAL = /\b(invoices?|receipts?|payments?|bills?|billing)\b/i;

const CURRENCY_CODES = "USD|EUR|GBP|INR|JPY|CAD|AUD|CHF|SGD|NZD|CNY|HKD|SEK|NOK|DKK|AED|BRL|MXN|ZAR";
const NUMBER = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?`;
const MONEY = String.raw`(?:(?:[$€£₹¥]|\b(?:${CURRENCY_CODES})\b|\bRs\.?)\s?(?:${NUMBER})|(?:${NUMBER})\s?(?:€|\b(?:${CURRENCY_CODES})\b))`;
const AMOUNT = new RegExp(
  String.raw`\b(?:amount(?:\s+(?:due|paid|charged|payable))?|(?:grand\s+)?total(?:\s+(?:due|paid|amount|charged))?|balance\s+due|you\s+paid|charged|payment\s+of)\b\s*(?:\([A-Z]{3}\))?\s*[:=\-–]?\s*(?:of\s+|is\s+|was\s+)?(${MONEY})`,
  "iu",
);

const MONTH =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const DATE = String.raw`(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4}|(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+)?(?:(?:${MONTH})\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?|\d{1,2}(?:st|nd|rd|th)?\s+(?:${MONTH})\.?(?:,?\s+\d{4})?))`;
const DUE_DATE = new RegExp(String.raw`\bdue\s+(?:date|on|by)\b\s*[:\-–]?\s*(${DATE})`, "i");
const INVOICE_NUMBER = /\binvoice\s*(?:#|number|no\.?|num\.?)\s*[:#]?\s*([A-Z0-9][A-Z0-9_/-]{0,39})/i;
const PERIOD = /\b(?:billing\s+period|for\s+the\s+period)\b\s*(?:of\s+)?[:\-–]?\s*(.{3,80}?)\s*(?=\.\s|[.;]?$|;)/i;
const PERIOD_SHAPE = new RegExp(String.raw`\d|\b(?:${MONTH})\b`, "i");

const STATUS_PATTERNS = [
  /\bpayment\s+(?:was\s+|has\s+been\s+)?received\b/i,
  /\boverdue\b/i,
  /\bfailed\b/i,
  /\bpaid\b/i,
];
const PAYMENT_CONTEXT =
  /\b(payments?|invoices?|bills?|billing|amount|charges?|charged|receipts?|total|subscriptions?|renewal|balance|card)\b/i;

function evidenceOf(line: string, index: number): string {
  if (line.length <= MAX_EVIDENCE) return line;
  const start = Math.max(0, Math.min(index - 40, line.length - MAX_EVIDENCE));
  return line.slice(start, start + MAX_EVIDENCE);
}

function firstMatch(lines: string[], re: RegExp, accept: (v: string) => boolean = () => true) {
  for (const line of lines) {
    const m = re.exec(line);
    if (m && m[1] && accept(m[1].trim())) {
      return { value: m[1].trim(), evidence: evidenceOf(line, m.index) };
    }
  }
  return null;
}

function toField(label: InvoiceFieldLabel, found: { value: string; evidence: string } | null): InvoiceField {
  return found ? { label, value: found.value, evidence: found.evidence } : { label, value: null };
}

export function extractInvoiceFacts(input: { subject: string; from: string; body: string }): InvoiceFacts {
  const subject = typeof input?.subject === "string" ? input.subject : "";
  const body = typeof input?.body === "string" ? input.body.slice(0, MAX_SCAN) : "";
  const isInvoice = INVOICE_SIGNAL.test(subject) || INVOICE_SIGNAL.test(body);
  const labels: InvoiceFieldLabel[] = ["Amount", "Due date", "Invoice number", "Status", "Period"];
  if (!isInvoice) return { isInvoice, fields: labels.map((label) => ({ label, value: null })) };

  const lines = [subject, ...body.split(/\r?\n/)]
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const sentences = lines.flatMap((l) => l.split(/(?<=[.!?])\s+/)).filter(Boolean);

  let status: { value: string; evidence: string } | null = null;
  for (const re of STATUS_PATTERNS) {
    for (const s of sentences) {
      const m = re.exec(s);
      if (!m) continue;
      // The sentence must be about a payment beyond the status word itself.
      const rest = s.slice(0, m.index) + " " + s.slice(m.index + m[0].length);
      if (!PAYMENT_CONTEXT.test(rest) && !/^payment/i.test(m[0])) continue;
      status = { value: m[0], evidence: evidenceOf(s, m.index) };
      break;
    }
    if (status) break;
  }

  return {
    isInvoice,
    fields: [
      toField("Amount", firstMatch(lines, AMOUNT)),
      toField("Due date", firstMatch(lines, DUE_DATE)),
      toField("Invoice number", firstMatch(lines, INVOICE_NUMBER, (v) => /\d/.test(v))),
      toField("Status", status),
      toField("Period", firstMatch(lines, PERIOD, (v) => PERIOD_SHAPE.test(v))),
    ],
  };
}

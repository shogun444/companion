// Gmail sending (Requirement 16.13): RFC 2822 builder, POST /api/gmail/send
// core, and the incremental "send" authorization mode.
// Fake config, tokens, and addresses only. Network and ID tokens are stubbed.
import { test } from "node:test";

test("reviewed report carries the CSV in the Gmail MIME message", async () => {
  const stub = gmailStub();
  const { res } = await run(post(send({ html: "<p>Report</p>", reportCsv: { filename: "report.csv", data: "sales\r\n42" } })), stub.fetchImpl);
  assert.equal(res.status, 200);
  const mime = Buffer.from(stub.sends()[0].body!.raw, "base64url").toString();
  assert.match(mime, /text\/csv/);
  assert.ok(mime.includes(Buffer.from("sales\r\n42").toString("base64")));
});
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readInvitation, readRsvpRecord, recordRsvpResponse } from "../../src/lib/gmail/rsvp-store.ts";
import { verifyRsvpToken } from "../../src/lib/gmail/rsvp-token.ts";
import { buildDraftEmail, buildResultsEmail, extractEmailItems } from "../../src/lib/gmail/export-email.ts";
import { draftContextForTurn, earlierDraftResults } from "../../src/lib/gmail/send-flow.ts";
import { buildInvitationSeed } from "../../src/lib/gmail/invitation.ts";
import { deriveKey } from "../../src/lib/gmail/cookie-crypto.ts";
import { loadGmailConfig, type GmailConfig } from "../../src/lib/gmail/config.ts";
import { SEND_SCOPE } from "../../src/lib/gmail/oauth-checks.ts";
import { applyCookies, handleCallback, requestCookieJar, startAuth } from "../../src/lib/gmail/oauth-flow.ts";
import {
  readSession,
  toPublicStatus,
  writeAccess,
  writeSession,
  type CookieJar,
  type RefreshFn,
} from "../../src/lib/gmail/session-core.ts";
import { REVOKE_ENDPOINT, TOKEN_ENDPOINT } from "../../src/lib/gmail/google-core.ts";
import type { GmailSession } from "../../src/lib/gmail/types.ts";
import { ensureAppSession, readAppSession } from "../../src/lib/session/app-session.ts";
import {
  AddressError,
  buildMessage,
  buildRawMessage,
  HeaderInjectionError,
} from "../../src/lib/gmail/rfc2822.ts";
import { createIdempotencyStore, handleSend, type IdempotencyStore } from "../../src/lib/gmail/send-core.ts";

const ORIGIN = "http://localhost:3000";
const SECRET = "test-session-secret-0123456789-abcdefghij"; // fake
const KEY = deriveKey(SECRET);
const CLIENT_ID = "fake-client-id.apps.googleusercontent.com";
const ENV = {
  GOOGLE_CLIENT_ID: CLIENT_ID,
  GOOGLE_CLIENT_SECRET: "fake-client-secret",
  GOOGLE_REDIRECT_URI: `${ORIGIN}/api/gmail/callback`,
  GMAIL_SESSION_SECRET: SECRET,
  GMAIL_ALLOWED_ACCOUNTS: "me@example.com,other@example.com",
};
const cfg = loadGmailConfig(ENV) as GmailConfig;
const NOW = Date.UTC(2025, 0, 6, 18, 0);
const ACCESS_TOKEN = "ya29.fake-send-access-token";
const REFRESH_TOKEN = "1//fake-send-refresh-token";
const SUB = "sub-send-1";
const OPENID = "openid";
const EMAIL_SCOPE = "https://www.googleapis.com/auth/userinfo.email";
const READ = "https://www.googleapis.com/auth/gmail.readonly";

// ---------- rfc2822 ----------

const BASE = { from: "me@example.com", to: ["a@example.com"], subject: "Hello", body: "Line 1\nLine 2" };

function decodeB64Lines(block: string): string {
  return Buffer.from(block.replace(/\r\n/g, ""), "base64").toString("utf8");
}

function split(msg: string): { headers: string; body: string } {
  const i = msg.indexOf("\r\n\r\n");
  return { headers: msg.slice(0, i), body: msg.slice(i + 4) };
}

test("header injection via CR or LF is rejected in every header", () => {
  const bad = ["x\r\nBcc: evil@example.com", "x\nBcc: evil@example.com", "x\rBcc: e@example.com"];
  for (const v of bad) {
    assert.throws(() => buildRawMessage({ ...BASE, subject: v }), HeaderInjectionError);
    assert.throws(() => buildRawMessage({ ...BASE, to: [`a@example.com${v}`] }), HeaderInjectionError);
    assert.throws(() => buildRawMessage({ ...BASE, cc: [v] }), HeaderInjectionError);
    assert.throws(() => buildRawMessage({ ...BASE, from: `me@example.com${v}` }), HeaderInjectionError);
    assert.throws(() => buildRawMessage({ ...BASE, inReplyTo: `<a@b>${v}` }), HeaderInjectionError);
    assert.throws(() => buildRawMessage({ ...BASE, references: `<a@b>${v}` }), HeaderInjectionError);
  }
  assert.throws(() => buildRawMessage({ ...BASE, to: ["not-an-address"] }), AddressError);
  assert.throws(() => buildRawMessage({ ...BASE, to: [] }), AddressError);
  const many = Array.from({ length: 51 }, (_, i) => `u${i}@example.com`);
  assert.throws(() => buildRawMessage({ ...BASE, to: many }), (e) => e instanceof AddressError && e.code === "too_many_recipients");
});

test("message uses CRLF only, required MIME headers, base64 body in 76-char lines, no Date/Message-ID", () => {
  const body = "x".repeat(300) + "\nnext\r\nlast\rend";
  const msg = buildMessage({ ...BASE, body, cc: ["c@example.com"] });
  assert.equal(/(?<!\r)\n/.test(msg), false, "no bare LF");
  assert.equal(/\r(?!\n)/.test(msg), false, "no bare CR");
  const { headers, body: encoded } = split(msg);
  assert.match(headers, /^From: me@example\.com\r\nTo: a@example\.com\r\nCc: c@example\.com\r\nSubject: Hello\r\n/);
  assert.ok(headers.includes("MIME-Version: 1.0"));
  assert.ok(headers.includes("Content-Type: text/plain; charset=UTF-8"));
  assert.ok(headers.includes("Content-Transfer-Encoding: base64"));
  assert.equal(/^(Date|Message-ID):/im.test(headers), false);
  const lines = encoded.split("\r\n").filter(Boolean);
  assert.ok(lines.every((l) => l.length <= 76) && lines[0].length === 76);
  assert.equal(decodeB64Lines(encoded), "x".repeat(300) + "\r\nnext\r\nlast\r\nend");
  // raw is the base64url form of the same message.
  const raw = buildRawMessage({ ...BASE, body, cc: ["c@example.com"] });
  assert.match(raw, /^[A-Za-z0-9_-]+$/);
  assert.equal(Buffer.from(raw, "base64url").toString("utf8"), msg);
});

test("non-ASCII subject is RFC 2047 encoded in words of at most 75 chars", () => {
  const subject = "Re: Café meeting — 日本語のテスト ".repeat(4).trim();
  const { headers } = split(buildMessage({ ...BASE, subject }));
  const line = headers.split("\r\n").findIndex((l) => l.startsWith("Subject: "));
  const all = headers.split("\r\n");
  const folded = [all[line].slice("Subject: ".length)];
  for (let i = line + 1; i < all.length && all[i].startsWith(" "); i += 1) folded.push(all[i].slice(1));
  assert.ok(folded.length > 1, "long subject is folded");
  let decoded = "";
  for (const word of folded) {
    assert.ok(word.length <= 75);
    const m = /^=\?UTF-8\?B\?([A-Za-z0-9+/=]+)\?=$/.exec(word);
    assert.ok(m, `encoded word: ${word}`);
    decoded += Buffer.from(m[1], "base64").toString("utf8");
  }
  assert.equal(decoded, subject);
  assert.ok(/^[\x00-\x7f]*$/.test(headers), "headers are ASCII");
});

test("html alternative is a well-formed multipart/alternative with text and html parts", () => {
  const html = "<p>Hi <b>there</b> — ✓</p>\n<p>Two</p>";
  const msg = buildMessage({ ...BASE, html });
  assert.equal(/(?<!\r)\n/.test(msg), false);
  const { headers, body } = split(msg);
  const m = /Content-Type: multipart\/alternative; boundary="([^"]+)"/.exec(headers);
  assert.ok(m);
  const boundary = m[1];
  assert.ok(!body.slice(0, -(boundary.length + 6)).includes(`--${boundary}--`));
  assert.ok(body.endsWith(`--${boundary}--\r\n`));
  const parts = body.split(`--${boundary}`).slice(1, -1).map((p) => p.replace(/^\r\n/, "").replace(/\r\n$/, ""));
  assert.equal(parts.length, 2);
  const [text, htmlPart] = parts.map(split);
  assert.ok(text.headers.includes("Content-Type: text/plain; charset=UTF-8"));
  assert.ok(htmlPart.headers.includes("Content-Type: text/html; charset=UTF-8"));
  assert.ok(text.headers.includes("Content-Transfer-Encoding: base64"));
  assert.equal(decodeB64Lines(text.body), "Line 1\r\nLine 2");
  assert.equal(decodeB64Lines(htmlPart.body), html.replace(/\n/g, "\r\n"));
  // A fresh boundary per message.
  const other = /boundary="([^"]+)"/.exec(buildMessage({ ...BASE, html }))![1];
  assert.notEqual(other, boundary);
});

// ---------- send route core ----------

function cookies(scopes: string[] = [OPENID, EMAIL_SCOPE, READ, SEND_SCOPE]): string {
  const values = new Map<string, string>();
  const seed: CookieJar = {
    get: (n) => (values.has(n) ? { value: values.get(n)! } : undefined),
    set: (n: string, v: string) => void values.set(n, v),
    delete: ({ name }) => void values.delete(name),
  };
  const session: GmailSession = { v: 1, sub: SUB, email: "me@example.com", refreshToken: REFRESH_TOKEN, scopes, connectedAt: NOW - 1000 };
  const uid = ensureAppSession(seed, KEY, false, NOW);
  writeSession(seed, KEY, uid, session, false);
  writeAccess(seed, KEY, uid, { v: 1, sub: SUB, accessToken: ACCESS_TOKEN, expiresAt: NOW + 3600_000 }, false, NOW);
  return [...values].map(([n, v]) => `${n}=${v}`).join("; ");
}
const COOKIE = cookies();

const refresh: RefreshFn = async () => {
  throw new Error("refresh must not run in these tests");
};

type Call = { url: URL; method: string; body?: { raw: string; threadId?: string } };

function gmailStub(opts: { sendStatus?: number; sendBody?: unknown; delayMs?: number } = {}) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (method === "GET" && url.pathname.endsWith("/messages/orig1")) {
      return Response.json({
        id: "orig1",
        threadId: "thread9",
        payload: {
          headers: [
            { name: "From", value: "Ann <ann@example.com>" },
            { name: "Subject", value: "Plans" },
            { name: "Message-Id", value: "<orig-1@mail.example.com>" },
            { name: "References", value: "<root@mail.example.com>\r\n <mid@mail.example.com>" },
          ],
        },
      });
    }
    if (method === "POST" && url.pathname.endsWith("/messages/send")) {
      if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
      if (opts.sendStatus && opts.sendStatus !== 200) return new Response(`{"error":"${ACCESS_TOKEN}"}`, { status: opts.sendStatus });
      return Response.json(opts.sendBody ?? { id: `sent${calls.length}`, threadId: "thread9", labelIds: ["SENT"] });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  return { fetchImpl, calls, sends: () => calls.filter((c) => c.method === "POST") };
}

function post(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}/api/gmail/send`, {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json", cookie: COOKIE, ...headers },
    body: JSON.stringify(body),
  });
}

async function run(
  req: Request,
  fetchImpl: typeof fetch,
  extra: { env?: Record<string, string>; store?: IdempotencyStore } = {},
) {
  const jar = requestCookieJar(req);
  const res = applyCookies(
    await handleSend(req, jar, { cfg, refresh, fetchImpl, now: NOW, env: extra.env ?? {}, store: extra.store ?? createIdempotencyStore() }),
    jar,
  );
  const text = await res.text();
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.ok(!text.includes(ACCESS_TOKEN) && !text.includes(REFRESH_TOKEN), "no token in responses");
  return { res, body: JSON.parse(text) as Record<string, unknown> };
}

const send = (over: Record<string, unknown> = {}) => ({
  to: ["ann@example.com"],
  subject: "Re: Plans",
  body: "Sounds good.",
  idempotencyKey: crypto.randomUUID(),
  ...over,
});

const decodeRaw = (c: Call) => Buffer.from(c.body!.raw, "base64url").toString("utf8");

test("send succeeds only with Gmail's id, from the connected account", async () => {
  const stub = gmailStub();
  const { res, body } = await run(post(send({ cc: ["bob@example.com"] })), stub.fetchImpl);
  assert.equal(res.status, 200);
  assert.deepEqual(body, { ok: true, id: "sent1", threadId: "thread9" });
  const [call] = stub.sends();
  assert.equal(call.url.toString(), "https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
  const msg = decodeRaw(call);
  assert.match(msg, /^From: me@example\.com\r\nTo: ann@example\.com\r\nCc: bob@example\.com\r\n/);
  assert.equal(call.body!.threadId, undefined);
});

test("threading headers and threadId come from the server-fetched message", async () => {
  const stub = gmailStub();
  const { res } = await run(post(send({ inReplyToMessageId: "orig1", threadId: "clientThread" })), stub.fetchImpl);
  assert.equal(res.status, 200);
  const meta = stub.calls.find((c) => c.method === "GET")!;
  assert.deepEqual(meta.url.searchParams.getAll("metadataHeaders").slice(-2), ["Message-ID", "References"]);
  const [call] = stub.sends();
  assert.equal(call.body!.threadId, "thread9");
  const msg = decodeRaw(call);
  assert.ok(msg.includes("\r\nIn-Reply-To: <orig-1@mail.example.com>\r\n"));
  assert.ok(msg.includes("\r\nReferences: <root@mail.example.com>\r\n <mid@mail.example.com>\r\n <orig-1@mail.example.com>\r\n"));
});

test("send without gmail.send scope → 403 send_not_granted, no Gmail call", async () => {
  const stub = gmailStub();
  const req = post(send(), { cookie: cookies([OPENID, EMAIL_SCOPE, READ]) });
  const { res, body } = await run(req, stub.fetchImpl);
  assert.equal(res.status, 403);
  assert.equal((body.error as { code: string }).code, "send_not_granted");
  assert.equal(stub.calls.length, 0);
});

test("cross-origin or missing origin → 403, no Gmail call", async () => {
  const stub = gmailStub();
  for (const origin of ["https://evil.example", ""]) {
    const { res, body } = await run(post(send(), { origin }), stub.fetchImpl);
    assert.equal(res.status, 403);
    assert.equal((body.error as { code: string }).code, "forbidden_origin");
  }
  assert.equal(stub.calls.length, 0);
});

test("invalid body, recipient, and ids are rejected before any Gmail call", async () => {
  const stub = gmailStub();
  const cases: [Record<string, unknown>, string][] = [
    [{ to: [] }, "invalid_body"],
    [{ to: ["nope"] }, "invalid_recipient"],
    [{ idempotencyKey: "not-a-uuid" }, "invalid_body"],
    [{ subject: "x".repeat(301) }, "invalid_body"],
    [{ threadId: "../x" }, "invalid_thread_id"],
    [{ inReplyToMessageId: "a b" }, "invalid_message_id"],
    [{ subject: "Hi\r\nBcc: evil@example.com" }, "invalid_header"],
  ];
  for (const [over, code] of cases) {
    const { res, body } = await run(post(send(over)), stub.fetchImpl);
    assert.equal(res.status, 400, code);
    assert.equal((body.error as { code: string }).code, code);
  }
  assert.equal(stub.sends().length, 0);
});

test("a restaurant photo, source and title reach the HTML preview and the Gmail MIME", async () => {
  const spec = JSON.parse(readFileSync(new URL("../../src/generated/spec.json", import.meta.url), "utf8"));
  const { previewArtwork } = await import("../../src/lib/gmail/stationery.ts");
  const program = 'root = DecisionCard("Dhupguri", "Dhupguri", "Restaurants", [{rank: 1, name: "Cafe Yugen", overallScore: 4.5, qualityScore: 4, cleanlinessScore: 4, valueScore: 4, verdict: "Cafe fare", imageUrl: "https://images.example.com/yugen.jpg", reviews: [{author: "A", rating: "4.5", snippet: "Good cafe", sourceName: "Menu", sourceUrl: "https://example.com/yugen"}]}], null, "place")';
  const items = extractEmailItems(program, spec.schema);
  assert.equal(items[0]?.imageUrl, "https://images.example.com/yugen.jpg");
  const draft = buildResultsEmail(items, { title: "Dhupguri restaurants" });
  const preview = previewArtwork(draft.html);
  assert.match(preview, /src="\/mail\/mascot.png"/);
  assert.doesNotMatch(preview, /cid:companion-/);
  assert.match(preview, /src="https:\/\/images\.example\.com\/yugen.jpg"/);
  assert.match(draft.html, /Cafe Yugen/);
  assert.match(draft.html, /<img src="https:\/\/images\.example\.com\/yugen\.jpg"/);
  assert.match(draft.html, /href="https:\/\/example\.com\/yugen"/);
  const stub = gmailStub();
  const store = createIdempotencyStore();
  const approved = send({ subject: draft.subject, body: draft.text, html: draft.html });
  const [first, second] = await Promise.all([
    run(post(approved), stub.fetchImpl, { store }),
    run(post(approved), stub.fetchImpl, { store }),
  ]);
  assert.equal(first.res.status, 200);
  assert.equal(second.body.id, first.body.id);
  assert.equal(stub.sends().length, 1);
  const mime = Buffer.from(stub.sends()[0].body!.raw, "base64url").toString();
  for (const [kind, expected] of [["plain", draft.text], ["html", draft.html]]) {
    const encoded = mime.match(new RegExp(`Content-Type: text/${kind}[^\\r]*\\r\\nContent-Transfer-Encoding: base64\\r\\n\\r\\n([\\s\\S]+?)\\r\\n--`))?.[1];
    assert.ok(encoded);
    assert.equal(Buffer.from(encoded, "base64").toString().replace(/\r\n/g, "\n"), expected);
  }
});

const DINING_PHOTOS = [
  "https://img.restaurantguru.com/w550/h367/r293-Cafe-yugen-dishes-.jpg",
  "https://img4.restaurantguru.com/w550/h367/rad3-meraki-THE-MEZZE-design.jpg",
  "https://img.restaurantguru.com/w550/h367/rfcf-food-The-CHILI-Restaurant-2025-03.jpg",
  "https://img3.restaurantguru.com/w550/h367/r973-design-Barbe-Q-2025-08.jpg",
  "https://img4.restaurantguru.com/w550/h367/re7b-Gupi-Gayen-Bagha-Bayen-design.jpg",
];
const DINING_DRAFT = [
  "Hi,\n\nHere is our outing plan.",
  `1. Café Yugen\nLocation: Dhupguri\nBudget for 2: ₹700 – ₹1,100\nPhoto: ${DINING_PHOTOS[0]}\nVibe & Food: Coffee and pizza`,
  `2. Meraki\nPhoto: ${DINING_PHOTOS[1]}\nVibe & Food: Biryani`,
  `3. The Chili Restaurant\nPhoto: ${DINING_PHOTOS[2]}\nVibe & Food: Momos`,
  `4. Barbe-Q\nLocation: Near the station\nPhoto: ${DINING_PHOTOS[3]}`,
  `5. Gupi Gayen Bagha Bayen\nLocation: Jhumur\nPhoto: ${DINING_PHOTOS[4]}\n\nDESSERT STOP: Mio Amore`,
].join("\n\n");

test("inline draft preview shows five rounded photos and sends them in Gmail MIME", async () => {
  const html = buildDraftEmail(DINING_DRAFT).html;
  assert.equal((html.match(/<img src="https:/g) ?? []).length, 5);
  assert.equal((html.match(/<img [^>]+border-radius:14px/g) ?? []).length, 5);
  assert.match(html, /Gupi Gayen Bagha Bayen/);
  assert.match(buildDraftEmail("Plain reply").html, /Plain reply/);
  assert.doesNotMatch(buildDraftEmail("Photo: https://127.0.0.1/w550/h367/a.jpg").html, /<img src="https?:/);

  const stub = gmailStub();
  const requested: string[] = [];
  const fetchImpl: typeof fetch = async (input, options) => {
    const url = String(input);
    if (!DINING_PHOTOS.includes(url)) return stub.fetchImpl(input, options);
    requested.push(url);
    assert.equal(options?.redirect, "error");
    assert.equal(options?.headers, undefined);
    return new Response(Uint8Array.from([255, 216, 255, 224, 1, 2, 255, 217]), { headers: { "content-type": "image/jpeg" } });
  };
  const { res } = await run(post(send({ body: DINING_DRAFT, html })), fetchImpl);
  assert.equal(res.status, 200);
  assert.deepEqual(requested, DINING_PHOTOS);
  const mime = Buffer.from(stub.sends()[0].body!.raw, "base64url").toString();
  assert.match(mime, /multipart\/alternative/);
  assert.match(mime, /multipart\/related; type="text\/html"/);
  const htmlBase64 = mime.match(/Content-Type: text\/html[^\r]*\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]+?)\r\n--/)?.[1];
  assert.ok(htmlBase64);
  const emailHtml = Buffer.from(htmlBase64, "base64").toString();
  for (const name of ["holly", "pine", "mascot"]) {
    const id = `companion-${name}@openui.local`;
    assert.ok(mime.includes(`Content-ID: <${id}>`));
    assert.ok(emailHtml.includes(`src="cid:${id}"`));
  }
  assert.equal((emailHtml.match(/Sent from OpenUI Companion/g) ?? []).length, 1);
  assert.equal((mime.match(/Content-Type: image\/png/g) ?? []).length, 3);
  for (const [index, url] of DINING_PHOTOS.entries()) {
    const id = `restaurant-${index + 1}@openui.local`;
    assert.ok(mime.includes(`Content-ID: <${id}>`));
    assert.ok(emailHtml.includes(`src="cid:${id}"`));
    assert.ok(!emailHtml.includes(url));
  }
});

test("a mixed outing draft sends sibling booking, dining and calendar cards without photo lines in its prose", async () => {
  const spec = JSON.parse(readFileSync(new URL("../../src/generated/spec.json", import.meta.url), "utf8"));
  const body = "Hi,\n\nHere's the **New Year's Day plan**.\n\n1. Movie tickets\n- Confirm a showtime\n- Pick seats\n\n2. Dinner and an evening return";
  const program = `root = Col([booking, food, calendar, draft])
booking = Card([Title("Movie at City Centre", "md"), Text("Choose a showtime before paying"), Row([Button("Book a seat", @OpenUrl("https://example.com/tickets")), Link("Cinema listing", "https://example.com/cinema")]), Image("https://images.example.com/cinema.jpg", "Cinema exterior")])
food = DecisionCard("Healthy lunch", "Siliguri", "Restaurants", [{rank: 1, name: "The Basiil", overallScore: 4.8, qualityScore: 4.8, cleanlinessScore: 4.8, valueScore: 4.8, verdict: "Pure vegetarian food", imageUrl: "https://images.example.com/lunch.jpg", reviews: [{author: "A", rating: "5", snippet: "Good lunch", sourceName: "Menu", sourceUrl: "https://example.com/menu"}]}], null, "place")
calendar = CalendarPlan([{title: "Outing reminder", date: "2027-01-01", notes: "Pick a time first"}], "Asia/Kolkata")
draft = EmailComposerCard(["reader@example.com"], "Outing plan", ${JSON.stringify(body)})`;
  const content = buildDraftEmail(body, extractEmailItems(program, spec.schema));
  assert.match(content.html, /<strong>New Year&#39;s Day plan<\/strong>/i);
  assert.match(content.html, /<li>Confirm a showtime<\/li>/);
  for (const element of ["https://example.com/tickets", "https://example.com/menu", "The Basiil", "Outing reminder"]) {
    assert.ok(content.html.includes(element) && content.text.includes(element), element);
  }
  for (const image of ["cinema.jpg", "lunch.jpg"]) assert.match(content.html, new RegExp(`<img src="https://images\\.example\\.com/${image}"`));
  const stub = gmailStub();
  const result = await run(post(send({ body: content.text, html: content.html })), stub.fetchImpl);
  assert.equal(result.res.status, 200);
  const mime = Buffer.from(stub.sends()[0].body!.raw, "base64url").toString();
  const encoded = mime.match(/Content-Type: text\/html[^\r]*\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]+?)\r\n--/)?.[1];
  assert.ok(encoded);
  assert.equal(Buffer.from(encoded, "base64").toString().replace(/\r\n/g, "\n"), content.html.replace(/\r\n/g, "\n"));
});

test("a follow-up can reuse earlier cards while an unrelated or Gmail-thread reply keeps its own content", () => {
  const results = { id: "outcomes", role: "assistant", content: 'root = Card([Title("Trip")])' };
  const draft = { id: "draft", role: "assistant", content: 'root = EmailComposerCard(["reader@example.com"], "Plans", "Hi")' };
  const request = { id: "request", role: "user", content: "Email this plan to my sister" };
  assert.equal(earlierDraftResults([results, request, draft], 2), results);
  assert.equal(earlierDraftResults([results, { ...request, content: "Draft a new email about lunch" }, draft], 2), undefined);
  assert.equal(earlierDraftResults([results, request, { ...draft, gmailDraft: { draftId: "reply" } }], 2), undefined);
  const plain = buildDraftEmail("Hi, **thanks** for the update.\n\n[Schedule](https://example.com/schedule)\n<script>alert(1)</script>");
  assert.match(plain.html, /<strong>thanks<\/strong>/);
  assert.match(plain.html, /href="https:\/\/example.com\/schedule"/);
  assert.doesNotMatch(plain.html, /<script>/);
});

test("a failed photo download leaves the approved message unsent", async () => {
  const stub = gmailStub();
  const fetchImpl: typeof fetch = async (input, init) => DINING_PHOTOS.includes(String(input))
    ? new Response("unavailable", { status: 404 })
    : stub.fetchImpl(input, init);
  const { res, body } = await run(post(send({ body: DINING_DRAFT, html: buildDraftEmail(DINING_DRAFT).html })), fetchImpl);
  assert.equal(res.status, 422);
  assert.equal((body.error as { code: string }).code, "photo_unavailable");
  assert.equal(stub.sends().length, 0);
});

test("a saved outing draft carries the venue results and calendar into Gmail and the RSVP page", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "outing-rsvp-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = join(dir, "responses.json");
  const { schema } = JSON.parse(readFileSync(new URL("../../src/generated/spec.json", import.meta.url), "utf8"));
  const names = ["Café Yugen", "Tapri", "Smiling Juice", "Golpo"];
  const rankedItems = names.map((name, index) =>
    `{rank: ${index + 1}, name: ${JSON.stringify(name)}, overallScore: 4.8, qualityScore: 4.8, cleanlinessScore: 4.8, valueScore: 4.8, verdict: "Great atmosphere", imageUrl: "${DINING_PHOTOS[index]}", reviews: []}`,
  ).join(", ");
  const subject = "Dhupguri sibling outing";
  const body = [
    "Happy New Year! Here’s our **day out**.",
    "",
    "1. **10:00 AM** – Coffee",
    "",
    "Warm drinks to start.",
    "",
    "",
    "- 12:30 PM — Lunch",
    "- 15:00 – Juices",
    "- 4 PM: Catch up",
    "",
    "Travel details. ".repeat(60) + "See you at the station!",
  ].join("\n");
  const calendar = 'cal = CalendarPlan([{ title: "Dhupguri sibling outing", date: "2027-01-01", start: "10:00", end: "17:00", recurrence: "once" }], "Asia/Kolkata")';
  const turns = [
    { id: "places", role: "assistant", content: `root = ReviewRankCard("Top places", "Dhupguri", "Restaurants", [${rankedItems}])` },
    { id: "previous-event", role: "assistant", content: 'root = CalendarPlan([{ title: "Old event", date: "2026-12-21" }], "UTC")' },
    { id: "request", role: "user", content: "Draft an email using those 4 Dhupguri places, and create a CalendarPlan for the outing with RSVP buttons." },
    { id: "draft", role: "assistant", content: `root = Col([cal, draft])\n${calendar}\ndraft = EmailComposerCard(["ann@example.com"], "${subject}", ${JSON.stringify(body)})` },
  ];
  const context = draftContextForTurn(turns, 3, schema, (content) => content);
  assert.deepEqual(context?.emailItems.map((item) => item.name), names);
  assert.equal(context?.calendarEvent?.date, "2027-01-01");
  const invitation = {
    ...buildInvitationSeed({ subject, body, items: context.emailItems }),
    ...context.calendarEvent!,
    highlightItems: context.emailItems,
  };
  const preview = buildDraftEmail(body, context.emailItems, { subject, invitation, previewRsvp: true });
  const stub = gmailStub();
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url === DINING_PHOTOS[1]) return new Response(null, { status: 404 });
    if (!DINING_PHOTOS.includes(url)) return stub.fetchImpl(input, init);
    return new Response(Uint8Array.from([255, 216, 255, 224, 255, 217]), { headers: { "content-type": "image/jpeg" } });
  };
  const { res } = await run(post(send({ subject, body, html: preview.html, invitation })), fetchImpl, {
    env: { RSVP_STORE_PATH: store },
  });
  assert.equal(res.status, 200);
  const mime = decodeRaw(stub.sends()[0]);
  assert.match(mime, /Content-Type: multipart\/mixed/);
  assert.match(mime, /Content-Type: multipart\/related/);
  assert.match(mime, /Content-Type: text\/plain/);
  const imageIds = [...mime.matchAll(/^Content-ID: <([^>]+)>/gm)].map((match) => match[1]);
  assert.equal(imageIds.filter(id => id.startsWith("restaurant-")).length, 3);
  assert.equal(imageIds.filter(id => id.startsWith("companion-")).length, 3);
  const html = decodeB64Lines(mime.match(/Content-Type: text\/html[^\r]*\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]+?)\r\n--/)![1]);
  assert.equal((html.match(/>Itinerary</g) ?? []).length, 1);
  assert.match(html, /<strong>day out<\/strong>/);
  assert.match(html, /Warm drinks to start/);
  assert.doesNotMatch(html, /text-transform:uppercase|border:1px solid|>Plan</);
  assert.equal((html.match(/<img src="(?!cid:companion-)/g) ?? []).length, 5);
  assert.ok(html.includes(DINING_PHOTOS[1]));
  assert.match(html, /Add to Google Calendar/);
  assert.match(html, /dates=20270101T100000%2F20270101T170000/);
  for (const choice of ["yes", "no"]) {
    assert.match(html, new RegExp(`href="${ORIGIN}/rsvp/[^"?]+\\?choice=${choice}"`));
  }
  const token = html.match(/\/rsvp\/([^"?]+)\?choice=yes/)![1];
  const link = verifyRsvpToken(token, SECRET);
  assert.ok(link);
  assert.doesNotMatch(readFileSync(store, "utf8"), /See you at the station|restaurantguru/);
  const original = readInvitation(await readRsvpRecord(link.rsvpId, store), SECRET);
  assert.equal(original?.body, body);
  assert.deepEqual(original.items.map((item) => item.imageUrl), DINING_PHOTOS.slice(0, 4));
  await recordRsvpResponse({ rsvpId: link.rsvpId, uid: link.uid, response: "yes" }, store);
  assert.deepEqual(readInvitation(await readRsvpRecord(link.rsvpId, store), SECRET), original);
  const ics = decodeB64Lines(mime.match(/Content-Type: text\/calendar[^\r]*\r\nContent-Disposition: attachment[^\r]*\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]+?)\r\n--/)![1]);
  assert.match(ics, /DTSTART;TZID=Asia\/Kolkata:20270101T100000/);
  assert.match(ics, /DTEND;TZID=Asia\/Kolkata:20270101T170000/);
});

test("a standalone send wildcard allows any To and Cc but a mixed list stays restrictive", async () => {
  const stub = gmailStub();
  const body = { to: ["reader@example.org"], cc: ["copy@example.net"] };
  const allowed = await run(post(send(body)), stub.fetchImpl, { env: { GMAIL_SEND_ALLOWLIST: " * " } });
  assert.equal(allowed.res.status, 200);
  const blocked = await run(post(send(body)), stub.fetchImpl, { env: { GMAIL_SEND_ALLOWLIST: "reader@example.org,*" } });
  assert.equal(blocked.res.status, 403);
  assert.deepEqual(blocked.body.recipients, body.cc);
});

test("GMAIL_SEND_ALLOWLIST is enforced when set", async () => {
  const stub = gmailStub();
  const env = { GMAIL_SEND_ALLOWLIST: "ann@example.com, Me@Example.com" };
  const blocked = await run(post(send({ cc: ["Eve@Example.com"] })), stub.fetchImpl, { env });
  assert.equal(blocked.res.status, 403);
  assert.equal((blocked.body.error as { code: string }).code, "recipient_not_allowed");
  assert.deepEqual(blocked.body.recipients, ["Eve@Example.com"]);
  assert.equal(stub.calls.length, 0);
  const ok = await run(post(send({ to: ["ANN@example.com"] })), stub.fetchImpl, { env });
  assert.equal(ok.res.status, 200);
});

test("duplicate idempotency key → one Gmail send, same result (sequential and concurrent)", async () => {
  const stub = gmailStub({ delayMs: 20 });
  const store = createIdempotencyStore();
  const key = crypto.randomUUID();
  const [a, b] = await Promise.all([
    run(post(send({ idempotencyKey: key })), stub.fetchImpl, { store }),
    run(post(send({ idempotencyKey: key, body: "different" })), stub.fetchImpl, { store }),
  ]);
  const c = await run(post(send({ idempotencyKey: key })), stub.fetchImpl, { store });
  assert.equal(stub.sends().length, 1);
  assert.deepEqual(a.body, b.body);
  assert.deepEqual(a.body, c.body);
  assert.equal(a.body.ok, true);
  // A new key sends again.
  await run(post(send()), stub.fetchImpl, { store });
  assert.equal(stub.sends().length, 2);
});

test("Gmail error or missing id → 502 send_failed, never success; repeat does not resend", async () => {
  for (const opts of [{ sendStatus: 500 }, { sendStatus: 400 }, { sendBody: { labelIds: ["SENT"] } }]) {
    const stub = gmailStub(opts);
    const store = createIdempotencyStore();
    const key = crypto.randomUUID();
    const { res, body } = await run(post(send({ idempotencyKey: key })), stub.fetchImpl, { store });
    assert.equal(res.status, 502);
    assert.equal(body.ok, undefined);
    assert.equal((body.error as { code: string }).code, "send_failed");
    await run(post(send({ idempotencyKey: key })), stub.fetchImpl, { store });
    assert.equal(stub.sends().length, 1);
  }
});

// ---------- send auth mode ----------

const START = `${ORIGIN}/api/gmail/auth/start`;
const REDIRECT = `${ORIGIN}/api/gmail/callback`;
const OLD_REFRESH = "1//OLD-REFRESH-TOKEN";
const NEW_REFRESH = "1//NEW-REFRESH-TOKEN";
const CALENDAR = "https://www.googleapis.com/auth/calendar.events";

function sessionCookie(overrides: Partial<GmailSession> = {}): string {
  const jar = requestCookieJar(new Request(START));
  const uid = ensureAppSession(jar, KEY, false, Date.now());
  writeSession(
    jar,
    KEY,
    uid,
    { v: 1, sub: SUB, email: "me@example.com", refreshToken: OLD_REFRESH, scopes: [OPENID, EMAIL_SCOPE, READ, CALENDAR], connectedAt: 1_700_000_000_000, ...overrides },
    false,
  );
  return jar.ops.map((op) => (op.kind === "set" ? `${op.name}=${op.value}` : "")).join("; ");
}

const cookieNamed = (res: Response, name: string) => res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`));
const cookieValue = (sc: string) => sc.slice(sc.indexOf("=") + 1).split(";")[0];
const errorOf = (res: Response) => new URL(res.headers.get("location")!).searchParams.get("error");

function start(cookie?: string): Response {
  const req = new Request(`${START}?mode=send`, cookie ? { headers: { cookie } } : undefined);
  const jar = requestCookieJar(req);
  return applyCookies(startAuth(req, jar, { env: ENV }), jar);
}

async function flow(opts: { session: string; scope: string; sub?: string; email?: string }) {
  const s = start(opts.session);
  const tx = cookieNamed(s, "si_gmail_tx")!;
  assert.ok(tx);
  const loc = new URL(s.headers.get("location")!);
  const revokes: URLSearchParams[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === TOKEN_ENDPOINT) {
      return Response.json({ access_token: "ya29.NEW", refresh_token: NEW_REFRESH, id_token: "eyJ.FAKE", expires_in: 3599, scope: opts.scope, token_type: "Bearer" });
    }
    if (url === REVOKE_ENDPOINT) {
      revokes.push(new URLSearchParams(String(init?.body ?? "")));
      return new Response(null, { status: 200 });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  const req = new Request(`${REDIRECT}?state=${encodeURIComponent(loc.searchParams.get("state")!)}&code=fake`, {
    headers: { cookie: `si_gmail_tx=${cookieValue(tx)}; ${opts.session}` },
  });
  const jar = requestCookieJar(req);
  const res = applyCookies(
    await handleCallback(req, jar, {
      env: ENV,
      fetchImpl,
      verifyIdToken: async () => ({ sub: opts.sub ?? SUB, email: opts.email ?? "me@example.com", email_verified: true, nonce: loc.searchParams.get("nonce") }),
    }),
    jar,
  );
  return { res, revokes };
}

test("send start requires a connected Gmail session and requests openid, email, gmail.send", () => {
  assert.equal(errorOf(start()), "send_requires_gmail");
  assert.equal(errorOf(start(sessionCookie({ expired: true }))), "send_requires_gmail");
  const p = new URL(start(sessionCookie()).headers.get("location")!).searchParams;
  assert.deepEqual(p.get("scope")!.split(" ").sort(), [OPENID, EMAIL_SCOPE, SEND_SCOPE].sort());
  assert.equal(p.get("include_granted_scopes"), "true");
  assert.equal(p.get("login_hint"), "me@example.com");
});

test("send callback for the same account unions scopes into the session", async () => {
  const session = sessionCookie();
  const { res, revokes } = await flow({ session, scope: `${OPENID} ${EMAIL_SCOPE} ${READ} ${SEND_SCOPE}` });
  assert.equal(res.headers.get("location"), `${ORIGIN}/connectors?connected=1`);
  assert.equal(revokes.length, 0);
  const sc = cookieNamed(res, "si_gmail_session")!;
  const jar = requestCookieJar(new Request(REDIRECT, { headers: { cookie: `${session.split("; ")[0]}; si_gmail_session=${cookieValue(sc)}` } }));
  const appUid = readAppSession(jar, KEY);
  const s = readSession(jar, KEY, appUid)!;
  assert.deepEqual([...s.scopes].sort(), [OPENID, EMAIL_SCOPE, READ, CALENDAR, SEND_SCOPE].sort());
  assert.equal(s.connectedAt, 1_700_000_000_000);
  assert.equal(s.refreshToken, NEW_REFRESH);
  assert.equal(toPublicStatus(s).canSend, true);
});

test("send callback for a different account → account_mismatch, new grant revoked, session untouched", async () => {
  const { res, revokes } = await flow({ session: sessionCookie(), sub: "999", email: "other@example.com", scope: `${OPENID} ${EMAIL_SCOPE} ${READ} ${SEND_SCOPE}` });
  assert.equal(errorOf(res), "account_mismatch");
  assert.equal(revokes.length, 1);
  assert.equal(revokes[0].get("token"), NEW_REFRESH);
  assert.equal(cookieNamed(res, "si_gmail_session"), undefined);
});

test("send callback missing gmail.send or gmail.readonly → error without revoking", async () => {
  const noSend = await flow({ session: sessionCookie(), scope: `${OPENID} ${EMAIL_SCOPE} ${READ}` });
  assert.equal(errorOf(noSend.res), "send_not_granted");
  assert.equal(noSend.revokes.length, 0);
  assert.equal(cookieNamed(noSend.res, "si_gmail_session"), undefined);
  const noRead = await flow({ session: sessionCookie(), scope: `${OPENID} ${EMAIL_SCOPE} ${SEND_SCOPE}` });
  assert.equal(errorOf(noRead.res), "consent_denied");
  assert.equal(noRead.revokes.length, 0);
  assert.equal(cookieNamed(noRead.res, "si_gmail_session"), undefined);
});

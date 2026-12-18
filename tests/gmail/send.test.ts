// Gmail sending (Requirement 16.13): RFC 2822 builder, POST /api/gmail/send
// core, and the incremental "send" authorization mode.
// Fake config, tokens, and addresses only. Network and ID tokens are stubbed.
import { test } from "node:test";
import assert from "node:assert/strict";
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

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decodeBase64Url,
  extractBody,
  htmlToText,
  MAX_BODY_CHARS,
  TRUNCATION_MARKER,
} from "../../src/lib/gmail/mime.ts";
import {
  decodeEncodedWords,
  displayName,
  parseAddress,
  parseAddressList,
} from "../../src/lib/gmail/addresses.ts";
// Validates: Requirements 7.1, 7.2, 7.3, 7.4, 7.5, 7.6

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const part = (mimeType: string, text: string, filename = "") => ({
  mimeType,
  filename,
  body: { data: b64(text) },
});

test("decodeBase64Url handles base64url, padded base64, and UTF-8 multibyte", () => {
  const text = "Hello 👋 नमस्ते — café";
  assert.equal(decodeBase64Url(b64(text)), text);
  assert.equal(
    decodeBase64Url(Buffer.from(text, "utf8").toString("base64")),
    text,
  );
});

test("decodeBase64Url returns empty string for malformed or non-string input", () => {
  for (const bad of [null, undefined, 42, {}, [], "", "%%%not base64%%%", "<b>"]) {
    assert.equal(decodeBase64Url(bad), "");
  }
});

test("multipart/alternative picks text/plain over text/html", () => {
  const payload = {
    mimeType: "multipart/alternative",
    parts: [
      part("text/html", "<p>HTML version</p>"),
      part("text/plain; charset=UTF-8", "Plain version"),
    ],
  };
  assert.equal(extractBody(payload), "Plain version");
});

test("nested multipart/mixed skips a text/plain attachment and finds the inner body", () => {
  const payload = {
    mimeType: "multipart/mixed",
    parts: [
      part("text/plain", "ATTACHMENT CONTENT", "x.txt"),
      {
        mimeType: "multipart/alternative",
        parts: [
          part("TEXT/PLAIN", "Inner body\r\nline two"),
          part("text/html", "<p>Inner html</p>"),
        ],
      },
    ],
  };
  const body = extractBody(payload);
  assert.equal(body, "Inner body\nline two");
  assert.ok(!body.includes("ATTACHMENT"));
});

test("HTML-only body is converted to safe text", () => {
  const payload = part(
    "text/html",
    "<script>alert(1)</script><style>p{}</style><p>Hi &amp; bye</p>",
  );
  const body = extractBody(payload);
  assert.ok(body.includes("Hi & bye"));
  assert.ok(!body.includes("alert"));
  assert.ok(!body.includes("<p"));
  assert.ok(!body.includes("p{}"));
});

test("htmlToText drops head, comments, unterminated script and decodes entities after stripping", () => {
  assert.equal(
    htmlToText("<head><title>T</title></head><!-- hidden -->a<br>b</div>c<script>evil()"),
    "a\nb\nc",
  );
  assert.equal(htmlToText("&lt;script&gt; &#65;&#x42; &#xD800; &amp;lt;"), "<script> AB \uFFFD &lt;");
  assert.equal(htmlToText("ok <img src=x onerror=alert(1)"), "ok");
});

test("extractBody never throws on malformed input", () => {
  const cyclic: Record<string, unknown> = { mimeType: "multipart/mixed" };
  cyclic.parts = [cyclic, { mimeType: "text/plain", body: { data: "%%%" } }];
  for (const bad of [null, undefined, 7, "str", [], { parts: "nope" }, { body: 5 }, cyclic]) {
    assert.doesNotThrow(() => extractBody(bad));
    assert.equal(extractBody(bad), "");
  }
  let deep: Record<string, unknown> = part("text/plain", "too deep");
  for (let i = 0; i < 50; i += 1) deep = { mimeType: "multipart/mixed", parts: [deep] };
  assert.equal(extractBody(deep), "");
});

test("over-length bodies are truncated with a marker", () => {
  const body = extractBody(part("text/plain", "a".repeat(MAX_BODY_CHARS + 500)));
  assert.equal(body.length, MAX_BODY_CHARS + TRUNCATION_MARKER.length);
  assert.ok(body.endsWith(TRUNCATION_MARKER));
  assert.equal(extractBody(part("text/plain", "short")), "short");
});

test("extractBody collapses excess blank lines and trailing whitespace", () => {
  assert.equal(extractBody(part("text/plain", "a  \r\n\r\n\r\n\r\n\r\nb\n\n")), "a\n\n\nb");
});

test("parseAddressList handles quoted names with commas, bare emails, and garbage", () => {
  assert.deepEqual(
    parseAddressList(
      '"Doe, Jane" <Jane.Doe@Example.com>, bob@example.org, Al <al@example.net>, garbage, <x@example.com>, "Q \\"Z\\"" <q@example.com>',
    ),
    [
      { name: "Doe, Jane", email: "jane.doe@example.com" },
      { name: "", email: "bob@example.org" },
      { name: "Al", email: "al@example.net" },
      { name: "", email: "x@example.com" },
      { name: 'Q "Z"', email: "q@example.com" },
    ],
  );
  for (const bad of [null, 5, {}, "", "not an address", "<>", "a@b@c"]) {
    assert.deepEqual(parseAddressList(bad), []);
  }
});

test("parseAddressList decodes RFC 2047 encoded-word names", () => {
  const b = Buffer.from("Zoë 👋", "utf8").toString("base64");
  assert.deepEqual(parseAddressList(`=?UTF-8?B?${b}?= <zoe@example.com>`), [
    { name: "Zoë 👋", email: "zoe@example.com" },
  ]);
  assert.equal(decodeEncodedWords("=?iso-8859-1?Q?Caf=E9_Bar?="), "Café Bar");
  assert.equal(decodeEncodedWords("=?utf-8?q?a?= =?utf-8?q?b?= tail"), "ab tail");
  assert.equal(decodeEncodedWords("=?x-unknown?Q?raw?="), "=?x-unknown?Q?raw?=");
  assert.equal(decodeEncodedWords("Plain subject"), "Plain subject");
});

test("parseAddress and displayName", () => {
  assert.deepEqual(parseAddress("nobody"), { name: "", email: "" });
  assert.deepEqual(parseAddress("A <a@example.com>, b@example.com"), {
    name: "A",
    email: "a@example.com",
  });
  assert.equal(displayName({ name: "Ann", email: "ann@example.com" }), "Ann");
  assert.equal(displayName({ name: "", email: "ann@example.com" }), "ann");
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanInvisible, cleanSnippet } from "../../src/lib/gmail/text-clean.ts";
// Validates: Requirements 16.4

const FAMILY = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";
const HINDI = "\u0915\u094D\u200D\u0937"; // क्‍ष
const PERSIAN = "\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645"; // می‌خواهم

test("padded preheader collapses to its visible text", () => {
  assert.equal(cleanInvisible("Big sale" + "\u034F\u200C ".repeat(300)), "Big sale");
  assert.equal(
    cleanInvisible("\u200B\u2060\uFEFFHi\u3164\u2800\uFFA0\u115F\u1160\u17B4\u17B5\u180E there\u200D\u200D"),
    "Hi there",
  );
});

test("joiners inside emoji and real scripts are preserved", () => {
  assert.equal(cleanInvisible(`Family ${FAMILY}!`), `Family ${FAMILY}!`);
  assert.equal(cleanInvisible(HINDI), HINDI);
  assert.equal(cleanInvisible(PERSIAN), PERSIAN);
  assert.equal(cleanInvisible("\u2764\uFE0F\u200D\u{1F525}"), "\u2764\uFE0F\u200D\u{1F525}");
});

test("orphan variation selectors go; attached ones stay", () => {
  assert.equal(cleanInvisible("\uFE0FHello \uFE0E\uFE0Fworld"), "Hello world");
  assert.equal(cleanInvisible("ok \u2764\uFE0F"), "ok \u2764\uFE0F");
});

test("soft hyphen removed and NBSP / thin-space runs collapsed", () => {
  assert.equal(cleanInvisible("re\u00ADsume"), "resume");
  assert.equal(cleanInvisible("\u00A0\u00A0a\u00A0\u00A0\u00A0b\u2007\u202F\u2009c\u00A0"), "a b c");
});

test("normal letters, accents, and combining marks are untouched", () => {
  for (const s of ["Café naïve", "e\u0301clair", "日本語のテキスト", "Привет мир", "\u{1F44D}\u{1F3FD}"]) {
    assert.equal(cleanInvisible(s), s);
  }
});

test("cleanSnippet truncates without splitting emoji", () => {
  const text = "ab" + FAMILY.repeat(5);
  const out = cleanSnippet(text, 11);
  assert.ok(out.endsWith("…"));
  assert.ok(out.length <= 11);
  assert.equal(cleanSnippet(text, 10), "ab…");
  assert.equal(out, `ab${FAMILY}…`);
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(out), "no lone high surrogate");
  assert.equal(cleanSnippet("short", 10), "short");
  assert.equal(cleanSnippet("x".repeat(300)).length, 200);
});

test("cleanInvisible and cleanSnippet are idempotent", () => {
  const samples = [
    "Big sale" + "\u034F\u200C ".repeat(300),
    ` \uFE0F\u200D${FAMILY} ${HINDI} ${PERSIAN}\u00A0\u00A0end`,
    " \uFE0F\u200Db",
    "ab" + FAMILY.repeat(80),
  ];
  for (const s of samples) {
    const once = cleanInvisible(s);
    assert.equal(cleanInvisible(once), once);
    const snip = cleanSnippet(s, 50);
    assert.equal(cleanSnippet(snip, 50), snip);
  }
});

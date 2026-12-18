import { test } from "node:test";
import assert from "node:assert/strict";
import { reviewThemes, type ReviewCommentInput } from "../../src/lib/github/review-themes.ts";
import { bountyEvidence, verifyBounties, VERIFICATION_UNAVAILABLE } from "../../src/lib/github/bounties.ts";

const PR = "https://github.com/acme/api/pull/7";
const c = (author: string, body: string, n: number): ReviewCommentInput => ({
  author,
  body,
  url: `${PR}#c${n}`,
  prUrl: PR,
});

const comments = [
  c("alice", "Please add a test for this edge case", 1),
  c("bob", "nit: rename this variable", 2),
  c("alice", "Missing test coverage", 3),
  c("coderabbitai", "<!-- meta -->Handle the error from fetch", 4),
  c("dependabot[bot]", "Bump lodash to fix a bug", 5),
  c("carol", "Looks great!", 6),
];

test("reviewThemes groups deterministically, links sources, separates CodeRabbit", () => {
  const a = reviewThemes(comments);
  const b = reviewThemes([...comments]);
  assert.deepEqual(a, b);
  assert.deepEqual(
    a.human.map((t) => [t.theme, t.count]),
    [["Tests", 2], ["Naming", 1], ["Style/formatting", 1], ["Logic/bug", 1]],
  );
  assert.deepEqual(a.human[0].examples.map((e) => e.url), [`${PR}#c1`, `${PR}#c3`]);
  assert.deepEqual(a.coderabbit.map((t) => t.theme), ["Error handling"]);
  assert.equal(a.coderabbit[0].examples[0].excerpt, "Handle the error from fetch");
  const all = JSON.stringify(a);
  assert.ok(!all.includes("dependabot"));
});

test("reviewThemes caps examples and excerpt length; excludeAuthors works", () => {
  const many = Array.from({ length: 5 }, (_, i) => c("alice", `test ${"y".repeat(300)}`, i));
  const t = reviewThemes(many).human[0];
  assert.equal(t.count, 5);
  assert.equal(t.examples.length, 3);
  assert.ok(t.examples.every((e) => e.excerpt.length <= 160));
  assert.deepEqual(reviewThemes(many, { excludeAuthors: ["ALICE"] }).human, []);
});

test("bounty labels and bot comments never become awards", () => {
  const prs = [
    { url: `${PR}1`, merged: true },
    { url: `${PR}2`, merged: true },
    { url: `${PR}3`, merged: false },
    { url: `${PR}4`, merged: true },
  ];
  const ev = bountyEvidence(
    prs,
    { [`${PR}1`]: ["💎 Bounty"], [`${PR}3`]: ["reward"] },
    { [`${PR}4`]: [{ author: "algora-pbc[bot]", body: "💎 $500 bounty" }] },
  );
  assert.deepEqual(
    ev.map((e) => e.status),
    ["bounty_label_only", "contribution_verified", "bounty_label_only", "bounty_label_only"],
  );
  assert.ok(ev.every((e) => e.award === VERIFICATION_UNAVAILABLE));
  assert.ok(ev.every((e) => !("amount" in e)));
});

test("verifyBounties requires a record; payment requires txUrl or paidAt", () => {
  const prs = [{ url: "p1" }, { url: "p2" }, { url: "p3" }];
  const out = verifyBounties(
    [
      { source: "manual-export", org: "acme", amount: 100, currency: "USD", prUrl: "p1" },
      { source: "drips", org: "acme", amount: 50, currency: "USDC", prUrl: "p2", txUrl: "https://example.org/tx/1" },
      { source: "unknown", org: "acme", amount: 1, currency: "USD", prUrl: "p3", paidAt: "2025-01-01" },
    ],
    prs,
  );
  assert.deepEqual(out.map((o) => o.status), ["award_verified", "payment_verified", "verification_unavailable"]);
  assert.equal(out[0].record?.amount, 100);
  assert.equal(out[2].record, undefined);
  assert.deepEqual(verifyBounties([], prs).map((o) => o.status), Array(3).fill("verification_unavailable"));
});

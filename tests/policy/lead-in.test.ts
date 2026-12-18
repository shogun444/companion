import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createParser } from "@openuidev/lang-core";
import { deriveLeadIn, firstNameOf, splitLeadingProse } from "../../src/lib/lead-in.ts";

const spec = JSON.parse(
  fs.readFileSync(new URL("../../src/generated/spec.json", import.meta.url), "utf8"),
);
const parser = createParser(spec.schema, "root");

const OLD_SENTENCE = "I pulled the thread details and drafted your email below";

const EMAIL = `root = Col([frame])
frame = ChannelFrame("gmail", "Draft", "shadow@main.com", "Today", "Draft", null, [
  EmailComposerCard(["shadow@main.com", "Aman Koli <aman@koli.mail.com>"], "Project", "Hi Shadow and Aman,")
])`;

const DECISION = `root = Col([card, NextSteps(["More"])])
card = DecisionCard("Cafes in Siliguri", "Siliguri", "Cafes", [
  {rank: 1, name: "A", overallScore: 4.5, qualityScore: 4, cleanlinessScore: 4, valueScore: 4, verdict: "Good", reviews: []},
  {rank: 2, name: "B", overallScore: 4.2, qualityScore: 4, cleanlinessScore: 4, valueScore: 4, verdict: "Fine", reviews: []},
  {rank: 3, name: "C", overallScore: 4.0, qualityScore: 4, cleanlinessScore: 4, valueScore: 4, verdict: "Ok", reviews: []}
], [], "place")`;

const ENTITY = `root = Col([EntityDeepDiveCard("Sam Altman", "CEO of OpenAI", null, null, "Bio.")])`;

const cases: Array<[string, string, string]> = [
  ["EmailComposerCard", EMAIL, "Here's a draft to Shadow and Aman — edit anything before sending."],
  ["DecisionCard", DECISION, "Here are 3 options for Cafes in Siliguri."],
  ["EntityDeepDiveCard", ENTITY, "Here's an overview of Sam Altman."],
  ["GmailSearch", `root = Col([GmailSearch("from:stripe.com invoice", "Stripe")])`, "Here are the matching emails from your Gmail."],
  ["GithubContributions", `root = Col([GithubContributions(2026)])`, "Here are your GitHub contributions for 2026."],
  ["GithubPullRequests", `root = Col([GithubPullRequests(2025, "merged")])`, "Here are your GitHub pull requests for 2025."],
  ["DataKpi", `root = Col([DataKpi("f1", [{column: "amount", agg: "sum"}])])`, "Here are the key numbers from your file."],
  [
    "CalendarPlan",
    `root = Col([CalendarPlan([{title: "Gym", days: ["MO"], recurrence: "weekly"}, {title: "Run", days: ["TU"], recurrence: "weekly"}])])`,
    "Here's a preview of 2 events — nothing is added to your calendar until you confirm.",
  ],
];

for (const [name, program, expected] of cases) {
  test(`derives a props-based lead-in for ${name}`, () => {
    assert.equal(deriveLeadIn(program, parser), expected);
  });
}

test("uses the model's leading prose and strips it from the program", () => {
  const text = `👌 Got it — here's a quick overview of Sam Altman.\n${ENTITY}`;
  assert.equal(deriveLeadIn(text, parser), "👌 Got it — here's a quick overview of Sam Altman.");
  const split = splitLeadingProse(text);
  assert.equal(split.program, ENTITY);
  assert.ok(!split.program.includes("Got it"), "prose must not be rendered twice");
});

test("ignores a code fence line between prose and program", () => {
  const text = "Here you go.\n```openui\nroot = Col([GmailSearch(\"x\")])\n```";
  assert.equal(splitLeadingProse(text).prose, "Here you go.");
});

test("returns null for prose-only answers and unknown cards", () => {
  assert.equal(deriveLeadIn("GenUI means generative UI.", parser), null);
  assert.equal(deriveLeadIn(`root = Col([Title("Hi", "md")])`, parser), null);
  assert.equal(deriveLeadIn(`root = Col([HtmlView("<p>x</p>", 300, "App")])`, parser), null);
});

test("first names come from display names or address local parts", () => {
  assert.equal(firstNameOf("Aman Koli <aman@koli.mail.com>"), "Aman");
  assert.equal(firstNameOf("\"Ana\" <ana@x.com>"), "Ana");
  assert.equal(firstNameOf("shadow.k@main.com"), "Shadow");
});

test("the old fixed sentence never appears", () => {
  for (const [, program] of cases) {
    assert.ok(!(deriveLeadIn(program, parser) ?? "").includes(OLD_SENTENCE));
  }
  const source = fs.readFileSync(new URL("../../src/components/cloud-chat.tsx", import.meta.url), "utf8");
  assert.ok(!source.includes(OLD_SENTENCE));
});

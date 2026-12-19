/**
 * Component-selection policy (Requirement 16.1, 16.2).
 *
 * Maps request categories to components that already exist in the registered
 * library (`src/generated/spec.json`, checked by a test) and to a visual
 * complexity level. `policyRules()` turns it into prompt rules and
 * `classifyRequest()` is a deterministic heuristic for tests and local hints;
 * the model still makes the final choice.
 */

export type RequestCategory =
  | "smalltalk"
  | "knowledge"
  | "person"
  | "media"
  | "places"
  | "products"
  | "stocks"
  | "interactive"
  | "gmail"
  | "github"
  | "documents"
  | "schedule"
  | "action"
  | "mock";

/** 1 plain prose, 2 compact grounded card, 3 interactive, 4 action preview + confirmation. */
export type PolicyLevel = 1 | 2 | 3 | 4;

export type PolicyEntry = {
  category: RequestCategory;
  level: PolicyLevel;
  examples: string[];
  components: string[];
  guidance: string;
};

export const COMPONENT_POLICY: readonly PolicyEntry[] = [
  {
    category: "smalltalk",
    level: 1,
    examples: ["hey", "thanks", "good morning"],
    components: [],
    guidance: "Reply in one or two friendly sentences of plain prose. No cards, no NextSteps.",
  },
  {
    category: "knowledge",
    level: 1,
    examples: ["What is GenUI?", "Explain React Server Components", "How does OAuth work?"],
    components: [],
    guidance:
      "Answer in plain prose (short paragraphs or a list). No cards, no lookup. A short fenced code block is fine when code helps.",
  },
  {
    category: "person",
    level: 2,
    examples: ["Sam Altman", "Who is Jensen Huang?"],
    components: ["EntityDeepDiveCard", "NextSteps"],
    guidance:
      "Call universal_lookup first, then EntityDeepDiveCard: heroImageUrl = a real portrait from the lookup, subtitle = role, summary = short bio, stats = key facts, items = related people or milestones grouped by `group`, sources = lookup sources. Omit any field the lookup did not return.",
  },
  {
    category: "media",
    level: 2,
    examples: ["Interstellar", "Tell me about Oppenheimer", "Best sci-fi movies this year"],
    components: ["EntityDeepDiveCard", "DecisionCard", "NextSteps"],
    guidance:
      "One title (overview, cast, plot): universal_lookup then EntityDeepDiveCard. Comparing or finding showtimes for several titles: DecisionCard with domain \"movie\".",
  },
  {
    category: "places",
    level: 2,
    examples: ["Find restaurants in Siliguri", "Best cafes near Park Street", "Things to do in Lisbon"],
    components: ["DecisionCard", "ReviewRankCard", "NextSteps"],
    guidance:
      "For local businesses use universal_lookup then present_places. Otherwise call universal_lookup, then DecisionCard (domain \"place\" or \"trip\") or ReviewRankCard. Include lat/lng only when the lookup returned them and location matters.",
  },
  {
    category: "products",
    level: 2,
    examples: ["Best ceramide moisturizer", "Compare noise-cancelling headphones"],
    components: ["DecisionCard", "ReviewRankCard", "NextSteps"],
    guidance: "Call universal_lookup, then DecisionCard with domain \"product\" and no lat/lng.",
  },
  {
    category: "stocks",
    level: 2,
    examples: ["How are Apple, Nvidia and Meta doing today?", "Show me Tesla stock", "Compare AMD and NVIDIA over the last month"],
    components: ["StockMarket"],
    guidance:
      "Call get_stock_data FIRST, write ONE concise 1-3 sentence conversational summary using only the returned real prices/percentages/status, then immediately render StockMarket(symbols, range, asOf) using the exact resolved symbols, range, and asOf from the tool. Never add Market Snapshot headings, donut/pie charts, changePct tables, duplicate metric cards, or fabricated numbers.",
  },
  {
    category: "interactive",
    level: 3,
    examples: ["Create a button", "build a small calculator", "make a pomodoro timer"],
    components: ["Button", "Form", "Input", "Slider", "Checkbox", "Timer", "HtmlView"],
    guidance:
      "Everything you render must work. Use base components with real actions (@Set, @ToAssistant) or an HtmlView with working inline JS. A requested button must do something; if its purpose is unclear, make it show a click count or a short toast and offer to customize it.",
  },
  {
    category: "gmail",
    level: 2,
    examples: ["What are my latest emails?", "Find my Stripe invoice"],
    components: ["GmailSearch"],
    guidance: "Render GmailSearch(query, title?) and write no email content yourself.",
  },
  {
    category: "github",
    level: 2,
    examples: ["Show my GitHub contributions", "My contributions in thesysdev and the feedback I received", "What do reviewers flag?"],
    components: ["GithubContributions", "GithubPullRequests", "GithubReviewThemes", "GithubBounties"],
    guidance:
      "Render the matching Github* component for the year with any owner/repo/login scope the user named (same scope on every component, kept on follow-ups); state no GitHub numbers yourself.",
  },
  {
    category: "documents",
    level: 2,
    examples: ["Analyze this CSV", "Chart revenue by month from my file"],
    components: ["DataChart", "DataTable", "DataKpi"],
    guidance: "Use only the fileId and column names from the document context; never type numbers.",
  },
  {
    category: "schedule",
    level: 3,
    examples: ["Add my weekly routine", "Gym every Monday at 8"],
    components: ["CalendarPlan"],
    guidance: "Render CalendarPlan; never invent times and never say events were created.",
  },
  {
    category: "action",
    level: 4,
    examples: ["Send this email", "Reply to Shadow", "Draft an email to Aman"],
    components: ["ChannelFrame", "EmailComposerCard", "ChatMockCard"],
    guidance:
      "Only when the user explicitly asks to draft, write, compose, reply to, or send a message: show an editable preview the user confirms (EmailComposerCard inside ChannelFrame for email). Finding, listing, ranking, prioritizing, organizing, or summarizing emails is never a draft. Never claim it was sent or done until the app confirms it.",
  },
  {
    category: "mock",
    level: 3,
    examples: ["Mock a Telegram chat", "Show a Dynamic Island demo"],
    components: ["ChatMockCard", "ChannelFrame", "DynamicIslandCard"],
    guidance: "Only when the user asks for a mock, sample, or demo; label it as a sample with fictional data.",
  },
];

const LEVEL_NAMES: Record<PolicyLevel, string> = {
  1: "plain prose, no cards",
  2: "one compact grounded card",
  3: "one interactive component that works",
  4: "an editable preview plus explicit confirmation",
};

/** Compact prompt rules derived from COMPONENT_POLICY. */
export function policyRules(): string[] {
  const levels = ([1, 2, 3, 4] as PolicyLevel[]).map((level) => {
    const cats = COMPONENT_POLICY.filter((e) => e.level === level).map((e) => e.category);
    return `Level ${level} (${LEVEL_NAMES[level]}): ${cats.join(", ")}.`;
  });
  const entries = COMPONENT_POLICY.map((e) => {
    const uses = e.components.length ? ` Use ${e.components.join(" / ")}.` : "";
    return `${e.category} (e.g. "${e.examples[0]}"): ${e.guidance}${uses}`;
  });
  return [
    `COMPONENT POLICY: Pick from existing components only; never invent new layouts; one layout per answer; match the amount of UI to the question's complexity; omit fields you could not verify. ${levels.join(" ")}`,
    "Level 1 answers (general knowledge, explanations, small talk) are plain prose with no cards, no lookup, and no NextSteps.",
    `Component policy by request type: ${entries.join(" | ")}`,
  ];
}

type Matcher = { category: RequestCategory; test: RegExp };

// Order matters: connectors and explicit actions before generic knowledge.
const MATCHERS: Matcher[] = [
  { category: "smalltalk", test: /^\s*(?:hi|hey|hello|yo|thanks|thank you|thx|ok(?:ay)?|cool|nice|good (?:morning|afternoon|evening|night)|bye)\b[\s!.?👋🙏]*$/i },
  { category: "mock", test: /\b(?:mock|mockup|sample|demo)\b|\bdynamic island\b/i },
  // Reading verbs with "email(s)" as a noun are inbox reading, never a draft action.
  { category: "gmail", test: /^\s*(?:please\s+)?(?:(?:can|could|would) you\s+)?(?:find|list|show|rank|organi[sz]e|prioriti[sz]e|sort|summari[sz]e|check|scan|which|what|top)\b.*\b(?:e-?mails?|mails?|inbox|gmail)\b|\bmost important\b.*\b(?:e-?mails?|mails?)\b|\b(?:e-?mails?|mails?)\b.*\b(?:priority|prority|attention)\b/i },
  { category: "action", test: /\b(?:send|reply to|respond to|forward|draft|write|compose)\b.*\b(?:email|mail|message|reply|dm)\b|^\s*(?:send|reply|forward)\b/i },
  { category: "gmail", test: /\b(?:my|latest|recent|unread)\b.*\b(?:e-?mails?|inbox|gmail|invoices?|receipts?|bills?)\b|\bgmail\b|\binbox\b/i },
  { category: "github", test: /\bgithub\b|\bpull requests?\b|\b(?:my|merged|open) prs?\b|\bcoderabbit\b|\bbount(?:y|ies)\b|\bmy contributions\b|\b(?:review|reviewer) feedback\b|\bfeedback i (?:received|got)\b/i },
  { category: "documents", test: /\b(?:csv|pdf|spreadsheet|uploaded|this file|my file|dataset)\b/i },
  { category: "stocks", test: /\b(?:stocks?|shares?|tickers?|market close|doing today|performing (?:this week|today)|stock price)\b|\b(?:aapl|nvda|msft|tsla|meta|googl?|amzn|amd|intc|tcs|infy|reliance)\b/i },
  { category: "schedule", test: /\b(?:routine|schedule|calendar|remind me|every (?:mon|tue|wed|thu|fri|sat|sun|day|week))/i },
  { category: "interactive", test: /\b(?:create|build|make|give me)\b.*\b(?:button|calculator|timer|game|app|widget|form|counter|canvas|todo|to-do|quiz|stopwatch)\b/i },
  { category: "places", test: /\b(?:restaurants?|cafes?|hotels?|bars?|places?|things to do|near me|nearby|visit|trip|landmarks?)\b/i },
  { category: "products", test: /\b(?:best|compare|cheapest|buy)\b.*\b(?:moisturi[sz]ers?|cream|headphones?|phones?|laptops?|products?|gadgets?)\b/i },
  { category: "media", test: /\b(?:movies?|films?|shows?|series|showtimes?|cast|trailer|albums?|songs?)\b/i },
  { category: "knowledge", test: /^\s*(?:what|why|how|explain|define|describe|when|which)\b/i },
];

// Small known-title list for media heuristics. The model makes the real call.
const MEDIA_TITLES = /^(?:tell me about\s+)?(?:interstellar|oppenheimer|inception|dune|the matrix|avatar|barbie|titanic|avengers[\w :]*|breaking bad|game of thrones)\s*[?.!]*$/i;
const PERSON_QUESTION = /^\s*(?:[Ww]ho (?:is|was)|[Tt]ell me about)\s+([A-Z][\w.'-]*(?:\s+[A-Z][\w.'-]*)+)\s*[?.!]*$/;
const BARE_NAME = /^\s*[A-Z][a-z.'-]+(?:\s+[A-Z][a-z.'-]+){1,3}\s*[?.!]*$/;

/** Deterministic category guess for a user message. */
export function classifyRequest(text: string): RequestCategory {
  const t = (text ?? "").trim();
  if (!t) return "smalltalk";
  if (MEDIA_TITLES.test(t)) return "media";
  for (const m of MATCHERS.slice(0, 10)) {
    if (m.test.test(t)) return m.category;
  }
  if (PERSON_QUESTION.test(t)) return "person";
  for (const m of MATCHERS.slice(10)) {
    if (m.test.test(t)) return m.category;
  }
  if (BARE_NAME.test(t)) return "person";
  if (/^\s*tell me about\b/i.test(t)) return "media";
  return "knowledge";
}

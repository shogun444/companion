// Deterministic grouping of PR review feedback into themes. Pure module, no
// AI. Each comment is first cleaned: bot status and summary boilerplate
// (CodeRabbit walkthroughs, tips, collapsed <details>, HTML comments, CI bots)
// is removed, and only the actionable sentence (not quoted text, code, or
// links) is matched against fixed keyword rules. A comment can count toward
// several themes. CodeRabbit feedback is kept separate from human feedback;
// other bots are excluded.

export interface ReviewCommentInput {
  body: string;
  url: string;
  author: string;
  prUrl: string;
  prTitle?: string;
  /** Inline review-thread comments only. */
  path?: string;
  line?: number | null;
}

/** Only set when CodeRabbit labels the comment itself. */
export type FeedbackSeverity = "issue" | "refactor" | "nitpick";

export interface FeedbackItem {
  excerpt: string;
  url: string;
  author: string;
  isBot: boolean;
  path?: string;
  line?: number;
  prUrl: string;
  prTitle: string;
  severity?: FeedbackSeverity;
  /** CodeRabbit's own label, verbatim (e.g. "Potential issue"). */
  severityLabel?: string;
  themes: string[];
}

export type ThemeExample = FeedbackItem;

export interface ReviewTheme {
  theme: string;
  count: number;
  examples: ThemeExample[];
}

export interface ReviewThemes {
  human: ReviewTheme[];
  coderabbit: ReviewTheme[];
  /** Source-backed feedback items, inline comments first. */
  items: { human: FeedbackItem[]; coderabbit: FeedbackItem[] };
}

export const MAX_EXAMPLES = 3;
export const MAX_EXCERPT_CHARS = 160;
export const MAX_ITEMS = 20;
/** Inline comments shorter than this (after cleaning) are not actionable on their own. */
const MIN_INLINE_CHARS = 20;
const MAX_ACTIONABLE_CHARS = 300;

export const THEME_RULES: ReadonlyArray<{ theme: string; pattern: RegExp }> = [
  { theme: "Tests", pattern: /\btest|coverage|\bspec\b/i },
  { theme: "Naming", pattern: /naming|\brename|variable name/i },
  { theme: "Error handling", pattern: /\berrors?\b|exception|\bcatch\b|unhandled|\bthrows?\b|\breject/i },
  { theme: "Types", pattern: /\btyp(?:e|es|ed|ing)\b|\binterface\b|type-?safe/i },
  { theme: "Docs", pattern: /\bdocs?\b|\bdocument|\bjsdoc|readme|\bdocstring/i },
  { theme: "Performance", pattern: /\bperf|\bslow|optimi|n\+1|\bmemo/i },
  { theme: "Security", pattern: /secur|\bxss\b|inject|\bsecret|\btoken|\bsanitiz/i },
  { theme: "Style/formatting", pattern: /\bformat|\blint|\bstyle|indent|\bnit\b/i },
  { theme: "Duplication", pattern: /duplicat|\bdry\b|\breuse/i },
  { theme: "Logic/bug", pattern: /\bbug|incorrect|\bwrong\b|edge case|\bnull\b|\bundefined\b|race condition|off-by-one/i },
];

const CODERABBIT_RE = /^coderabbit/i;
const BOT_RE =
  /\[bot\]$|-bot$|^bot-|^(?:dependabot|renovate|github-actions|codecov|vercel|netlify|sonarcloud|sonarqubecloud|changeset-bot|socket-security|gitguardian|cla-assistant|allcontributors|mergify)\b/i;

/** Whole-comment boilerplate: CodeRabbit summaries/walkthroughs and status comments. */
const SKIP_BODY_RE =
  /summarize by coderabbit|summary by coderabbit|(?:^|\n)\s*(?:#{1,6}\s*)?(?:📝\s*)?walkthrough\b|thank you for using coderabbit|review (?:in progress|skipped)|auto-generated comment: (?:summarize|release notes|review in progress|skip review|rate limited)|rate limit exceeded/i;

/** Lines that are status/boilerplate inside an otherwise real comment. */
const DROP_LINE_RE =
  /^(?:actionable comments posted|review details|configuration used|review profile|files selected|files ignored|files that changed|additional comments|outside diff range|duplicate comments|tips$|finishing touches|thank you for using|prompt for ai agents|committable suggestion)/i;

const SEVERITY_RULES: ReadonlyArray<{ severity: FeedbackSeverity; pattern: RegExp }> = [
  { severity: "issue", pattern: /(?:⚠️\s*)?(Potential issue)/i },
  { severity: "refactor", pattern: /(?:🛠️\s*)?(Refactor suggestion)/i },
  { severity: "nitpick", pattern: /(?:🧹\s*)?(Nitpick(?: \(assertive\))?|nitpick comments?)/i },
];

export interface ThemeOptions {
  /** Extra author logins to exclude (case-insensitive). */
  excludeAuthors?: string[];
  /** Override the bot detector. CodeRabbit is never excluded by it. */
  isBot?: (login: string) => boolean;
}

function removeDetails(text: string): string {
  // Innermost first, so nested collapsed sections go too.
  let out = text;
  for (let i = 0; i < 10; i += 1) {
    const next = out.replace(/<details\b[^>]*>(?:(?!<details\b)[\s\S])*?<\/details>/gi, " ");
    if (next === out) break;
    out = next;
  }
  // An unclosed <details> (truncated body) drops everything after it.
  return out.replace(/<details\b[\s\S]*$/i, " ");
}

function cleanLine(line: string): string {
  return line
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    // Link text is not the reviewer's own sentence; keywords in it don't count.
    .replace(/\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/<[^>]{1,200}>/g, " ")
    .replace(/\*{1,3}|~~|(?<!\w)_{1,2}|_{1,2}(?!\w)/g, "")
    .replace(/^\s*#{1,6}\s*/, "")
    .replace(/^\s*[-+]\s+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** True for a line that is only an italic label such as `_⚠️ Potential issue_ | _🟠 Major_`. */
function isLabelLine(line: string): boolean {
  return /^\s*_[^_\n]{1,80}_(?:\s*\|\s*_[^_\n]{1,80}_)*\s*$/.test(line);
}

/**
 * The first meaningful paragraph of a comment with boilerplate, quotes,
 * code, links, and labels removed. Empty when nothing actionable remains.
 */
export function actionableText(body: string): string {
  if (typeof body !== "string" || body.trim() === "" || SKIP_BODY_RE.test(body)) return "";
  const stripped = removeDetails(body.replace(/<!--[\s\S]*?(?:-->|$)/g, " "))
    .replace(/```[\s\S]*?(?:```|$)/g, "\n\n")
    .replace(/~~~[\s\S]*?(?:~~~|$)/g, "\n\n");
  const paragraphs: string[] = [];
  let current: string[] = [];
  for (const raw of stripped.split(/\r?\n/)) {
    if (/^\s*>/.test(raw) || isLabelLine(raw)) continue;
    const line = cleanLine(raw);
    if (line === "" || /^[\s|:-]*$/.test(line)) {
      if (current.length) paragraphs.push(current.join(" "));
      current = [];
      continue;
    }
    if (DROP_LINE_RE.test(line.replace(/^[^\p{L}\p{N}]+/u, ""))) continue;
    current.push(line);
  }
  if (current.length) paragraphs.push(current.join(" "));
  const first = paragraphs.find((p) => /[\p{L}]{2,}/u.test(p)) ?? "";
  return first.length > MAX_ACTIONABLE_CHARS ? first.slice(0, MAX_ACTIONABLE_CHARS) : first;
}

/** CodeRabbit's own severity label, only when it is explicitly present near the top. */
export function coderabbitSeverity(body: string): { severity: FeedbackSeverity; label: string } | null {
  const head = body.replace(/<!--[\s\S]*?-->/g, " ").slice(0, 200);
  for (const rule of SEVERITY_RULES) {
    const m = rule.pattern.exec(head);
    if (m) return { severity: rule.severity, label: m[1] };
  }
  return null;
}

function excerpt(text: string): string {
  return text.length > MAX_EXCERPT_CHARS ? `${text.slice(0, MAX_EXCERPT_CHARS - 1)}…` : text;
}

function safeUrl(value: string): string {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "github.com" ? url.toString() : "";
  } catch {
    return "";
  }
}

const SEVERITY_ORDER: Record<FeedbackSeverity, number> = { issue: 0, refactor: 1, nitpick: 2 };

function toItem(c: ReviewCommentInput, isBot: boolean): FeedbackItem | null {
  const text = actionableText(c.body);
  if (text === "") return null;
  const themes = THEME_RULES.filter((rule) => rule.pattern.test(text)).map((rule) => rule.theme);
  const sev = isBot ? coderabbitSeverity(c.body) : null;
  const path = typeof c.path === "string" && c.path !== "" ? c.path.slice(0, 300) : undefined;
  const inlineActionable = path !== undefined && text.length >= MIN_INLINE_CHARS;
  if (themes.length === 0 && !sev && !inlineActionable) return null;
  const prUrl = safeUrl(c.prUrl);
  const item: FeedbackItem = {
    excerpt: excerpt(text),
    url: safeUrl(c.url) || prUrl,
    author: c.author,
    isBot,
    prUrl,
    prTitle: typeof c.prTitle === "string" ? c.prTitle.slice(0, 300) : "",
    themes,
  };
  if (path) item.path = path;
  if (path && typeof c.line === "number" && Number.isInteger(c.line) && c.line > 0) item.line = c.line;
  if (sev) {
    item.severity = sev.severity;
    item.severityLabel = sev.label;
  }
  return item;
}

function group(items: FeedbackItem[]): ReviewTheme[] {
  const buckets = THEME_RULES.map((rule) => ({ theme: rule.theme, count: 0, examples: [] as ThemeExample[] }));
  for (const item of items) {
    THEME_RULES.forEach((rule, i) => {
      if (!item.themes.includes(rule.theme)) return;
      const bucket = buckets[i];
      bucket.count += 1;
      if (bucket.examples.length < MAX_EXAMPLES) bucket.examples.push(item);
    });
  }
  // Array.prototype.sort is stable, so ties keep rule order.
  return buckets.filter((b) => b.count > 0).sort((a, b) => b.count - a.count);
}

function rankItems(items: FeedbackItem[]): FeedbackItem[] {
  const rank = (i: FeedbackItem) => (i.path ? 0 : 10) + (i.severity ? SEVERITY_ORDER[i.severity] : 3);
  return [...items].sort((a, b) => rank(a) - rank(b)).slice(0, MAX_ITEMS);
}

export function reviewThemes(comments: readonly ReviewCommentInput[], opts: ThemeOptions = {}): ReviewThemes {
  const excluded = new Set((opts.excludeAuthors ?? []).map((a) => a.toLowerCase()));
  const isBot = opts.isBot ?? ((login: string) => BOT_RE.test(login));
  const human: FeedbackItem[] = [];
  const coderabbit: FeedbackItem[] = [];
  const seen = new Set<string>();
  for (const c of comments) {
    if (!c || typeof c.body !== "string" || typeof c.author !== "string") continue;
    const author = c.author;
    if (excluded.has(author.toLowerCase())) continue;
    const rabbit = CODERABBIT_RE.test(author);
    if (!rabbit && isBot(author)) continue;
    const item = toItem(c, rabbit);
    if (!item) continue;
    const key = `${item.url}|${item.excerpt}`;
    if (seen.has(key)) continue;
    seen.add(key);
    (rabbit ? coderabbit : human).push(item);
  }
  return {
    human: group(human),
    coderabbit: group(coderabbit),
    items: { human: rankItems(human), coderabbit: rankItems(coderabbit) },
  };
}

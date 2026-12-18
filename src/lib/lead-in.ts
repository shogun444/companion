/**
 * Request-aware lead-in for generated cards (Requirement 16.3).
 *
 * The lead-in is either the model's own prose written before the OpenUI
 * program, or a short line built from the parsed props of the card. There
 * are no fixed per-component sentences.
 */
import type { Parser } from "@openuidev/lang-core";

/** A line that starts an OpenUI Lang statement or comment. */
const STATEMENT_START =
  /^\s*(?:\/\/|root\s*=|\$[a-zA-Z_][a-zA-Z0-9_]*\s*=|[a-zA-Z_][a-zA-Z0-9_]*\s*=\s*[A-Z][a-zA-Z0-9_]*\s*\()/;

const FENCE_LINE = /^\s*```[a-zA-Z-]*\s*$/;

/**
 * Splits text into the prose before the first OpenUI statement and the
 * program from that statement on. When no statement is found, `program` is
 * empty and `prose` is the whole text.
 */
export function splitLeadingProse(text: string): { prose: string; program: string } {
  const lines = (text ?? "").split(/\r?\n/);
  const start = lines.findIndex((line) => STATEMENT_START.test(line));
  if (start === -1) return { prose: (text ?? "").trim(), program: "" };
  const prose = lines
    .slice(0, start)
    .filter((line) => !FENCE_LINE.test(line))
    .join("\n")
    .trim();
  return { prose, program: lines.slice(start).join("\n") };
}

type ElementNode = { type: "element"; typeName: string; props: Record<string, unknown> };

function isElement(value: unknown): value is ElementNode {
  return (
    !!value &&
    typeof value === "object" &&
    (value as { type?: unknown }).type === "element" &&
    typeof (value as { typeName?: unknown }).typeName === "string"
  );
}

/** Depth-first search for the first element whose name has a lead-in builder. */
function findCard(value: unknown): ElementNode | null {
  if (Array.isArray(value)) {
    for (const v of value) {
      const found = findCard(v);
      if (found) return found;
    }
    return null;
  }
  if (!value || typeof value !== "object") return null;
  if (isElement(value) && value.typeName in BUILDERS) return value;
  const props = isElement(value) ? value.props : (value as Record<string, unknown>);
  for (const v of Object.values(props ?? {})) {
    const found = findCard(v);
    if (found) return found;
  }
  return null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function yearOf(props: Record<string, unknown>): string | null {
  return typeof props.year === "number" && Number.isFinite(props.year) ? String(props.year) : null;
}

function capitalize(word: string): string {
  return word ? word[0].toUpperCase() + word.slice(1) : word;
}

/** First name from "Aman Koli <aman@x.com>", "\"Aman\" <a@x.com>", or "shadow.k@x.com". */
export function firstNameOf(recipient: string): string | null {
  const raw = recipient.trim();
  if (!raw) return null;
  const angle = raw.indexOf("<");
  const display = (angle > 0 ? raw.slice(0, angle) : raw.includes("@") ? "" : raw)
    .replace(/["']/g, "")
    .trim();
  if (display) return display.split(/\s+/)[0];
  const address = angle >= 0 ? raw.slice(angle + 1).replace(/>.*$/, "") : raw;
  const local = address.split("@")[0]?.split(/[._+\-]/)[0]?.replace(/[^\p{L}\p{N}]/gu, "");
  return local ? capitalize(local) : null;
}

export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

type Builder = (props: Record<string, unknown>) => string | null;

function rankedOptions(props: Record<string, unknown>): string | null {
  const n = Array.isArray(props.items) ? props.items.length : 0;
  const title = str(props.title);
  if (!n) return title ? `Here's a comparison for ${title}.` : null;
  const count = n === 1 ? "one option" : `${n} options`;
  return title ? `Here ${n === 1 ? "is" : "are"} ${count} for ${title}.` : `Here ${n === 1 ? "is" : "are"} ${count}.`;
}

const BUILDERS: Record<string, Builder> = {
  EmailComposerCard: (props) => {
    const recipients = Array.isArray(props.recipients) ? props.recipients : [];
    const names = recipients
      .map((r) => (typeof r === "string" ? firstNameOf(r) : null))
      .filter((n): n is string => !!n);
    return names.length
      ? `Here's a draft to ${joinNames(names)} — edit anything before sending.`
      : "Here's a draft — add recipients and edit anything before sending.";
  },
  DecisionCard: rankedOptions,
  ReviewRankCard: rankedOptions,
  EntityDeepDiveCard: (props) => {
    const name = str(props.title);
    return name ? `Here's an overview of ${name}.` : null;
  },
  GmailSearch: () => "Here are the matching emails from your Gmail.",
  GithubContributions: (props) => {
    const year = yearOf(props);
    return year ? `Here are your GitHub contributions for ${year}.` : "Here are your GitHub contributions.";
  },
  GithubPullRequests: (props) => {
    const year = yearOf(props);
    return year ? `Here are your GitHub pull requests for ${year}.` : "Here are your GitHub pull requests.";
  },
  GithubReviewThemes: (props) => {
    const year = yearOf(props);
    return `Here are the most common review themes on your ${year ? `${year} ` : ""}pull requests.`;
  },
  GithubBounties: (props) => {
    const year = yearOf(props);
    return `Here's the bounty evidence on your ${year ? `${year} ` : ""}pull requests.`;
  },
  DataChart: (props) => {
    const title = str(props.title);
    return title ? `Here's a chart of ${title} from your file.` : "Here's a chart from your file.";
  },
  DataTable: () => "Here are the matching rows from your file.",
  DataKpi: () => "Here are the key numbers from your file.",
  CalendarPlan: (props) => {
    const n = Array.isArray(props.events) ? props.events.length : 0;
    const what = n === 1 ? "1 event" : `${n} events`;
    return `Here's a preview of ${what} — nothing is added to your calendar until you confirm.`;
  },
};

/**
 * Lead-in for an assistant reply. Returns the model's leading prose when the
 * reply has prose before an OpenUI program; otherwise a line built from the
 * first recognised card's props; otherwise null (no lead-in).
 */
export function deriveLeadIn(text: string, parser: Pick<Parser, "parse">): string | null {
  const { prose, program } = splitLeadingProse(text);
  if (!program) return null;
  if (prose) return prose;
  let root: unknown;
  try {
    root = parser.parse(program).root;
  } catch {
    return null;
  }
  const card = findCard(root);
  if (!card) return null;
  return BUILDERS[card.typeName](card.props ?? {});
}

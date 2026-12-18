// Bounty evidence for GitHub PRs. Pure module.
//
// Rules (Requirement 15.10):
// - A "bounty", "💎", or "reward" label, or a comment from a known bounty bot,
//   is only a signal. It yields `bounty_label_only`, never an award.
// - An award is verified only by an external record (`BountyRecord`). A payment
//   is verified only when that record has `txUrl` or `paidAt`.
// - Amounts come only from records. They are never inferred from PRs, labels,
//   or comments.
//
// Drips Wave and GrantFox have no integration here: no API is configured, so
// no records are fetched automatically. Records can only come from a manual
// export. Without a record the UI must say "verification unavailable".

export const VERIFICATION_UNAVAILABLE = "verification unavailable";

export type BountyEvidenceStatus = "contribution_verified" | "bounty_label_only" | "award_unverified";

export interface BountyPrInput {
  url: string;
  merged: boolean;
}

export interface BountyEvidence {
  prUrl: string;
  /**
   * - `bounty_label_only`: a bounty label or bot comment exists; no award is implied.
   * - `contribution_verified`: merged PR with no bounty signal; the contribution is real.
   * - `award_unverified`: not merged and no bounty signal.
   */
  status: BountyEvidenceStatus;
  merged: boolean;
  signals: string[];
  /** Always "verification unavailable" here; awards need `verifyBounties`. */
  award: typeof VERIFICATION_UNAVAILABLE;
}

const BOUNTY_LABEL_RE = /bounty|💎|reward/i;
const BOUNTY_BOT_RE = /^(?:algora-pbc|algora|opire|bountyhub|polar)(?:\[bot\])?$/i;
const BOUNTY_TEXT_RE = /bounty|💎|reward/i;

export function bountyEvidence(
  prs: readonly BountyPrInput[],
  labelsByPr: Readonly<Record<string, readonly string[]>>,
  commentsByPr: Readonly<Record<string, readonly { author: string; body: string }[]>> = {},
): BountyEvidence[] {
  const out: BountyEvidence[] = [];
  for (const pr of prs) {
    if (!pr || typeof pr.url !== "string") continue;
    const signals: string[] = [];
    for (const label of labelsByPr[pr.url] ?? []) {
      if (typeof label === "string" && BOUNTY_LABEL_RE.test(label)) signals.push(`label:${label.slice(0, 100)}`);
    }
    for (const c of commentsByPr[pr.url] ?? []) {
      if (c && typeof c.author === "string" && BOUNTY_BOT_RE.test(c.author) && typeof c.body === "string" && BOUNTY_TEXT_RE.test(c.body)) {
        signals.push(`bot:${c.author.slice(0, 100)}`);
      }
    }
    const merged = pr.merged === true;
    const status: BountyEvidenceStatus =
      signals.length > 0 ? "bounty_label_only" : merged ? "contribution_verified" : "award_unverified";
    out.push({ prUrl: pr.url, status, merged, signals: [...new Set(signals)], award: VERIFICATION_UNAVAILABLE });
  }
  return out;
}

export type BountyRecord = {
  source: "drips" | "grantfox" | "manual-export";
  org: string;
  amount: number;
  currency: string;
  prUrl?: string;
  paidAt?: string;
  txUrl?: string;
};

export type VerificationStatus = "payment_verified" | "award_verified" | "verification_unavailable";

export interface BountyVerification {
  prUrl: string;
  status: VerificationStatus;
  /** Present only when a record exists. Amounts come from the record, never inferred. */
  record?: BountyRecord;
}

const SOURCES = new Set(["drips", "grantfox", "manual-export"]);

function isValidRecord(r: unknown): r is BountyRecord {
  if (typeof r !== "object" || r === null) return false;
  const v = r as Record<string, unknown>;
  return (
    typeof v.source === "string" &&
    SOURCES.has(v.source) &&
    typeof v.org === "string" &&
    v.org.trim() !== "" &&
    typeof v.amount === "number" &&
    Number.isFinite(v.amount) &&
    v.amount >= 0 &&
    typeof v.currency === "string" &&
    /^[A-Za-z0-9$€£]{1,10}$/.test(v.currency) &&
    (v.prUrl === undefined || typeof v.prUrl === "string") &&
    (v.paidAt === undefined || typeof v.paidAt === "string") &&
    (v.txUrl === undefined || typeof v.txUrl === "string")
  );
}

function hasPayment(r: BountyRecord): boolean {
  const tx = typeof r.txUrl === "string" && /^https:\/\//.test(r.txUrl);
  const paid = typeof r.paidAt === "string" && !Number.isNaN(Date.parse(r.paidAt));
  return tx || paid;
}

/**
 * One entry per PR. `award_verified` requires a matching record;
 * `payment_verified` additionally requires `txUrl` or `paidAt`. PRs without a
 * record are `verification_unavailable`.
 */
export function verifyBounties(
  records: readonly unknown[],
  prs: readonly { url: string }[],
): BountyVerification[] {
  const byPr = new Map<string, BountyRecord>();
  for (const r of records) {
    if (!isValidRecord(r) || !r.prUrl) continue;
    const prev = byPr.get(r.prUrl);
    // Prefer a record that proves payment.
    if (!prev || (!hasPayment(prev) && hasPayment(r))) byPr.set(r.prUrl, r);
  }
  return prs.map((pr) => {
    const record = byPr.get(pr.url);
    if (!record) return { prUrl: pr.url, status: "verification_unavailable" as const };
    return { prUrl: pr.url, status: hasPayment(record) ? "payment_verified" : "award_verified", record };
  });
}

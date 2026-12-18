"use client";

// Renders the server-built, inert email view (see src/lib/gmail/email-blocks.ts)
// with React elements only. Email HTML never reaches the browser, and nothing
// here injects markup. Links are re-validated client-side; images stay hidden
// until the user opts in for this message.

import { useState, type CSSProperties, type ReactNode } from "react";
import type { EmailBlock, EmailViewPayload, Run } from "@/hooks/use-gmail";
import type { MessageDetail } from "@/lib/gmail/types";

export interface GmailEmailViewProps {
  view: EmailViewPayload;
  message: MessageDetail;
}

const SAFE_LINK_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

/** Defense in depth: only absolute http, https, and mailto URLs become links. */
export function clientSafeHref(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  try {
    const url = new URL(raw.trim());
    if (!SAFE_LINK_PROTOCOLS.has(url.protocol)) return null;
    if (url.protocol !== "mailto:" && url.hostname === "") return null;
    return raw.trim();
  } catch {
    return null;
  }
}

function isHttpsUrl(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && url.hostname !== "";
  } catch {
    return false;
  }
}

const mutedText: CSSProperties = { color: "#6b6b70" };

const bodyStyle: CSSProperties = {
  fontSize: 14,
  lineHeight: 1.58,
  color: "#27272a",
  overflowWrap: "anywhere",
  wordBreak: "break-word",
  maxWidth: "68ch",
  display: "grid",
  gap: 10,
};

const linkStyle: CSSProperties = {
  color: "#111111",
  fontWeight: 540,
  textDecoration: "underline",
  textDecorationColor: "rgba(17, 17, 17, 0.25)",
  textUnderlineOffset: 3,
};

const pillStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  background: "#f5f5f4",
  color: "#111111",
  border: "none",
  padding: "7px 13px",
  borderRadius: 9999,
  fontSize: 12.5,
  fontWeight: 560,
  cursor: "pointer",
  textDecoration: "none",
  whiteSpace: "nowrap",
  maxWidth: "100%",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

const textButton: CSSProperties = {
  border: "none",
  background: "transparent",
  padding: 0,
  color: "#111111",
  fontSize: 12.5,
  fontWeight: 600,
  cursor: "pointer",
  textDecoration: "underline",
  textUnderlineOffset: 2,
};

function withBreaks(text: string, keyPrefix: string): ReactNode[] {
  const parts = text.split("\n");
  const out: ReactNode[] = [];
  parts.forEach((part, i) => {
    if (i > 0) out.push(<br key={`${keyPrefix}-br-${i}`} />);
    if (part !== "") out.push(part);
  });
  return out;
}

const MAX_URL_TEXT = 48;

/** Link text that is itself a long raw URL is shown as "host/…"; the full URL stays in the title. */
export function shortenUrlText(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= MAX_URL_TEXT || !/^https?:\/\/\S+$/i.test(trimmed)) return text;
  try {
    const url = new URL(trimmed);
    return `${url.hostname.replace(/^www\./, "")}/…`;
  } catch {
    return text;
  }
}

function RunView({ run, k }: { run: Run; k: string }) {
  const text = typeof run.text === "string" ? run.text : "";
  const href = run.href ? clientSafeHref(run.href) : null;
  let node: ReactNode = withBreaks(href ? shortenUrlText(text) : text, k);
  if (href) {
    node = (
      <>
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer nofollow"
          title={run.title ?? href}
          style={linkStyle}
        >
          {node}
        </a>
        {run.warnHost && (
          <span style={{ ...mutedText, fontSize: 12 }}>{` → ${run.warnHost}`}</span>
        )}
      </>
    );
  }
  if (run.bold) return <strong style={{ fontWeight: 650 }}>{node}</strong>;
  return <>{node}</>;
}

function Runs({ runs, k }: { runs: Run[]; k: string }) {
  return (
    <>
      {(Array.isArray(runs) ? runs : []).map((run, i) => (
        <RunView key={`${k}-${i}`} run={run} k={`${k}-${i}`} />
      ))}
    </>
  );
}

const HEADING_SIZE: Record<1 | 2 | 3, number> = { 1: 19, 2: 17, 3: 15 };

function BlockImage({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (failed || !isHttpsUrl(src)) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- untrusted remote email images; no Next optimizer proxying
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      style={{ maxWidth: "100%", height: "auto", display: "block", borderRadius: 6 }}
    />
  );
}

/** Job-alert entries detected on the server (structural type until email-blocks.ts exports it). */
export interface JobItem {
  title: string;
  subtitle?: string;
  meta?: string;
  href: string;
  actionLabel: string;
}
export interface JobItemsBlock {
  t: "items";
  kind: "jobs";
  items: JobItem[];
}

export function isJobItemsBlock(block: unknown): block is JobItemsBlock {
  if (!block || typeof block !== "object") return false;
  const b = block as Record<string, unknown>;
  return b.t === "items" && b.kind === "jobs" && Array.isArray(b.items);
}

function hostLabel(href: string): string {
  try {
    return new URL(href).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function JobItemsView({ block, k }: { block: JobItemsBlock; k: string }) {
  const items = block.items.filter(
    (it): it is JobItem => !!it && typeof it === "object" && typeof it.title === "string" && it.title.trim() !== "",
  );
  if (items.length === 0) return null;
  return (
    <ul
      style={{
        listStyle: "none",
        margin: 0,
        padding: 10,
        display: "grid",
        gap: 4,
        background: "#f5f5f4",
        border: "none",
        borderRadius: 18,
      }}
    >
      {items.map((item, i) => {
        const href = isHttpsUrl(item.href) ? item.href : null;
        const host = href ? hostLabel(href) : "";
        const label = typeof item.actionLabel === "string" && item.actionLabel.trim() ? item.actionLabel : "View job";
        return (
          <li
            key={`${k}-job-${i}`}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 14,
              padding: "11px 14px",
              borderRadius: 12,
            }}
          >
            <div style={{ flex: 1, minWidth: 0, display: "grid", gap: 2 }}>
              <div style={{ fontWeight: 600, fontSize: 14, color: "#111111", lineHeight: 1.4 }}>{item.title}</div>
              {typeof item.subtitle === "string" && item.subtitle && (
                <div style={{ fontSize: 13, color: "#52525b", lineHeight: 1.4 }}>{item.subtitle}</div>
              )}
              {typeof item.meta === "string" && item.meta && (
                <div style={{ ...mutedText, fontSize: 12.5, lineHeight: 1.4 }}>{item.meta}</div>
              )}
            </div>
            {href && (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer nofollow"
                title={href}
                style={{ ...pillStyle, background: "#ffffff", padding: "6px 12px", fontSize: 12, flexShrink: 0 }}
              >
                <span>{label}</span>
                {host && <span style={{ ...mutedText, fontWeight: 500, fontSize: 11 }}>{host}</span>}
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function BlockView({ block, k, showImages }: { block: EmailBlock; k: string; showImages: boolean }) {
  const loose: unknown = block;
  if (isJobItemsBlock(loose)) return <JobItemsView block={loose} k={k} />;
  switch (block.t) {
    case "h": {
      const level = block.level === 1 || block.level === 2 || block.level === 3 ? block.level : 3;
      const style: CSSProperties = {
        margin: 0,
        fontSize: HEADING_SIZE[level],
        fontWeight: 650,
        lineHeight: 1.35,
        letterSpacing: "-0.01em",
        color: "#111111",
      };
      const content = <Runs runs={block.runs} k={k} />;
      if (level === 1) return <h3 style={style}>{content}</h3>;
      if (level === 2) return <h4 style={style}>{content}</h4>;
      return <h5 style={style}>{content}</h5>;
    }
    case "p":
      return (
        <p style={{ margin: 0 }}>
          <Runs runs={block.runs} k={k} />
        </p>
      );
    case "list": {
      const items = (Array.isArray(block.items) ? block.items : []).map((runs, i) => (
        <li key={`${k}-li-${i}`}>
          <Runs runs={runs} k={`${k}-li-${i}`} />
        </li>
      ));
      const style: CSSProperties = { margin: 0, paddingLeft: 22, display: "grid", gap: 4 };
      return block.ordered ? <ol style={style}>{items}</ol> : <ul style={style}>{items}</ul>;
    }
    case "hr":
      return (
        <hr
          style={{ border: "none", borderTop: "1px solid var(--oui-divider, #eaeae7)", margin: "4px 0" }}
        />
      );
    case "btn": {
      const href = clientSafeHref(block.href);
      const label = typeof block.text === "string" ? block.text : "";
      if (!href) return label ? <p style={{ margin: 0 }}>{label}</p> : null;
      const host = typeof block.host === "string" ? block.host : "";
      const showHost = host !== "" && !label.toLowerCase().includes(host.toLowerCase());
      return (
        <div>
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer nofollow"
            title={href}
            style={pillStyle}
          >
            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{label || host}</span>
            {showHost && <span style={{ ...mutedText, fontWeight: 500, fontSize: 11.5 }}>{host}</span>}
          </a>
        </div>
      );
    }
    case "img":
      if (!showImages) return null;
      return <BlockImage src={block.src} alt={typeof block.alt === "string" ? block.alt : ""} />;
    default:
      return null;
  }
}

function blockPlainText(block: EmailBlock): string {
  if (block.t === "p" || block.t === "h") {
    return (Array.isArray(block.runs) ? block.runs : [])
      .map((r) => (typeof r.text === "string" ? r.text : ""))
      .join("")
      .trim();
  }
  if (block.t === "btn") return typeof block.text === "string" ? block.text.trim() : "";
  return "";
}

function isNoiseCounter(text: string): boolean {
  return /^\d{1,5}$/.test(text.trim());
}

function isReadMeta(text: string): boolean {
  return /^\d+\s*min\s+read$/i.test(text.trim());
}

function isDealBadge(text: string): boolean {
  const t = text.trim();
  return /^(?:limited time deal|deal|-\d+%|[₹$€£][\d,.]+|-\d+%\s+[₹$€£][\d,.]+|limited time deal\s*[-–·]?\s*-\d+%\s*[₹$€£]?[\d,.]*)$/i.test(t);
}

/** Extracts combined single-line deal strings like "-31% ₹9,921.00 Zoom G1X Four Multi-effects..." */
function parseInlineDeal(text: string): { badges: string[]; title: string } | null {
  const m = /^(?:(limited time deal)\s*[-–·]?\s*)?(-\d+%)\s*([₹$€£][\d,.]+)\s+(.+)$/i.exec(text.trim());
  if (!m) return null;
  const badges = [m[1], m[2], m[3]].filter((x): x is string => Boolean(x && x.trim()));
  const title = m[4].trim();
  if (!title) return null;
  return { badges, title };
}

interface ParsedPlaceItem {
  number: number;
  title: string;
  fields: { label: string; value: string }[];
}

/** Parses numbered plain-text list emails like "1. Hong Kong Market\nLocation: ...\nHours: ..." */
function parseNumberedPlainBlock(text: string): { intro: string; items: ParsedPlaceItem[] } | null {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return null;
  const items: ParsedPlaceItem[] = [];
  const introLines: string[] = [];
  let current: ParsedPlaceItem | null = null;
  let sawField = false;

  for (const line of lines) {
    const numMatch = /^(\d+)\.\s+(.+)$/.exec(line);
    if (numMatch) {
      if (current) items.push(current);
      current = { number: Number(numMatch[1]), title: numMatch[2].trim(), fields: [] };
      continue;
    }
    if (current) {
      const kv = /^([A-Za-z][A-Za-z\s]{1,22}):\s+(.+)$/.exec(line);
      if (kv) {
        current.fields.push({ label: kv[1].trim(), value: kv[2].trim() });
        sawField = true;
      } else if (current.fields.length > 0) {
        current.fields[current.fields.length - 1].value += ` ${line}`;
      } else {
        current.fields.push({ label: "", value: line });
      }
    } else {
      introLines.push(line);
    }
  }
  if (current) items.push(current);
  if (items.length < 2 && !(items.length >= 1 && sawField)) return null;
  return { intro: introLines.join(" "), items };
}

interface SocialPostCard {
  kind: "social";
  activity?: string;
  author: string;
  subtitle?: string;
  avatarUrl?: string;
  body: string;
  mediaUrls: string[];
  engagement?: string;
  actionLabel: string;
  href: string;
  variant: "post" | "company" | "insight";
}

interface DigestCard {
  kind: "card";
  title: string;
  href?: string;
  meta: string[];
  badges?: string[];
  action?: { text: string; href: string; host?: string };
}

interface NumberedListCard {
  kind: "numbered";
  intro: string;
  items: ParsedPlaceItem[];
}

type StructuredEntry =
  | { kind: "block"; block: EmailBlock; idx: number }
  | DigestCard
  | NumberedListCard
  | SocialPostCard;

function isLinkedinIconImg(src: string, alt: string): boolean {
  const lowerSrc = src.toLowerCase();
  const cleanAlt = alt.trim();
  if (/aero-v1|static\.licdn\.com\/aero|sprite|spacer|\/16x16|\/12x12|reaction-icon/i.test(lowerSrc)) {
    return true;
  }
  return /^(?:like|celebrate|support|love|insightful|funny|reaction|reactions|badge|icon)$/i.test(cleanAlt);
}

function isLinkedinAvatarImg(src: string): boolean {
  return /profile-displayphoto|company-logo|shrink_100|shrink_200/i.test(src);
}

function extractFirstHref(block: EmailBlock): string | null {
  if (block.t === "btn") return clientSafeHref(block.href);
  if (block.t === "p" || block.t === "h") {
    const found = (Array.isArray(block.runs) ? block.runs : []).find((r) =>
      Boolean(r.href && clientSafeHref(r.href)),
    );
    return found?.href ? clientSafeHref(found.href) : null;
  }
  return null;
}

function parseLinkedinCard(text: string, href: string): Omit<SocialPostCard, "avatarUrl" | "mediaUrls"> | null {
  let clean = text.trim();
  if (!clean) return null;

  // Company hiring / trending row
  if (/linkedin\.com\/.*\/company\//i.test(href)) {
    const actionMatch = /\s+(View roles|Follow|View company|Learn more)$/i.exec(clean);
    const actionLabel = actionMatch ? actionMatch[1] : "View company";
    if (actionMatch) clean = clean.slice(0, actionMatch.index).trim();
    const metaStart = /\s+(\d[\d,.]*%?\s+(?:new hires?|followers?|employees?)|IT Services and IT Consulting|Software Development|Financial Services|Computer and Network Security|Information Technology)/i.exec(clean);
    const author = metaStart ? clean.slice(0, metaStart.index).trim() : clean;
    const body = metaStart ? clean.slice(metaStart.index).trim() : "";
    return { kind: "social", variant: "company", author, body, actionLabel, href };
  }

  // Career insights / role search trend row
  if (/linkedin\.com\/.*\/search\/results\//i.test(href)) {
    const actionMatch = /\s+(View people in this role|View jobs|View roles|See all)$/i.exec(clean);
    const actionLabel = actionMatch ? actionMatch[1].replace(" in this role", "") : "View";
    if (actionMatch) clean = clean.slice(0, actionMatch.index).trim();
    return { kind: "social", variant: "insight", author: clean, body: "", actionLabel, href };
  }

  // Feed post card
  if (/linkedin\.com\/.*\/feed\/update\//i.test(href)) {
    let activity: string | undefined;
    const actMatch = /^(Suggested for you|[A-Za-z][^.\n]{1,50}?\s+(?:loved|liked|reposted|commented on|celebrated)\s+this)\s+/i.exec(clean);
    if (actMatch) {
      activity = actMatch[1].trim();
      clean = clean.slice(actMatch[0].length).trim();
    }

    let actionLabel = "Read more";
    const readMatch = /\s+(Read more|View post|See post)$/i.exec(clean);
    if (readMatch) {
      actionLabel = readMatch[1];
      clean = clean.slice(0, readMatch.index).trim();
    }

    let engagement: string | undefined;
    const hadReadMore = Boolean(readMatch);
    const engMatch = hadReadMore
      ? /\s+(\d[\d,]*(?:\s*[·•]\s*\d[\d,]*\s*(?:Comments?|Reply|Replies|Reactions?))?|\d[\d,]*\s+\d[\d,]*\s+(?:Reply|Replies|Comments?))$/i.exec(clean)
      : /\s+(\d[\d,]*\s*[·•]\s*\d[\d,]*\s*(?:Comments?|Reply|Replies|Reactions?)|\d[\d,]*\s+\d[\d,]*\s+(?:Reply|Replies|Comments?))$/i.exec(clean);
    if (engMatch) {
      engagement = engMatch[1].replace(/\s+/g, " ").trim();
      clean = clean.slice(0, engMatch.index).trim();
    }

    clean = clean.replace(/\s*…?\s*see more$/i, "").trim();

    const followerMatch = /^(.+?)\s+(\d[\d,]*\s+followers)\s+([\s\S]+)$/i.exec(clean);
    if (followerMatch) {
      return {
        kind: "social",
        variant: "post",
        activity,
        author: followerMatch[1].trim(),
        subtitle: followerMatch[2].trim(),
        body: followerMatch[3].trim(),
        engagement,
        actionLabel,
        href,
      };
    }

    const followMatch = /^(.+?)\s+Follow\s+([\s\S]+)$/i.exec(clean);
    if (followMatch && followMatch[1].length <= 96) {
      const parts = followMatch[1].split(/\s+(?=Co-founder|Founder|CEO|CTO|Engineer|Designer|Acquisition|Lead|Manager|Head|Senior|Prev\.)/i);
      return {
        kind: "social",
        variant: "post",
        activity,
        author: parts[0].trim(),
        subtitle: parts.slice(1).join(" ").trim() || undefined,
        body: followMatch[2].trim(),
        engagement,
        actionLabel,
        href,
      };
    }

    return {
      kind: "social",
      variant: "post",
      activity,
      author: "LinkedIn",
      body: clean,
      engagement,
      actionLabel,
      href,
    };
  }

  return null;
}

/**
 * Turns noisy promotional/digest email sequences (Medium articles + clap counts,
 * LinkedIn posts + Comment pills, Amazon deals + discounts/prices) into sleek
 * borderless `#f5f5f4` cards while keeping every link safely validated.
 */
function structureEmailBlocks(blocks: EmailBlock[]): StructuredEntry[] {
  const out: StructuredEntry[] = [];
  let i = 0;

  while (i < blocks.length) {
    const b = blocks[i];
    const loose: unknown = b;
    if (isJobItemsBlock(loose) || b.t === "hr" || b.t === "img" || b.t === "list") {
      out.push({ kind: "block", block: b, idx: i });
      i += 1;
      continue;
    }

    const txt = blockPlainText(b);
    // Fold standalone numeric clap/comment counters into the preceding digest card only (never drop OTPs/codes)
    if (b.t === "p" && isNoiseCounter(txt)) {
      const prev = out[out.length - 1];
      if (prev && prev.kind === "card") {
        prev.meta.push(txt);
        i += 1;
        continue;
      }
    }

    // Parse multi-line numbered structured emails ("1. Place\nLocation: ...\nHours: ...")
    // and merge consecutive numbered blocks into one unified list card preserving real numbers.
    if (b.t === "p" && txt.includes("\n")) {
      const parsed = parseNumberedPlainBlock(txt);
      if (parsed) {
        const prev = out[out.length - 1];
        if (prev && prev.kind === "numbered" && !parsed.intro) {
          prev.items.push(...parsed.items);
        } else {
          out.push({ kind: "numbered", intro: parsed.intro, items: parsed.items });
        }
        i += 1;
        continue;
      }
    }

    // Parse LinkedIn social post, company hiring, and career insight cards — attaching adjacent real images/avatars.
    if (b.t === "p" || b.t === "h" || b.t === "btn") {
      const href = extractFirstHref(b);
      if (href && /linkedin\.com/i.test(href)) {
        const social = parseLinkedinCard(txt, href);
        if (social) {
          // Pull immediately preceding avatar/media img blocks into this card
          let avatarUrl: string | undefined;
          const mediaUrls: string[] = [];
          while (out.length > 0) {
            const last = out[out.length - 1];
            if (last.kind === "block" && last.block.t === "img") {
              const src = last.block.src;
              const alt = last.block.alt ?? "";
              if (isHttpsUrl(src) && !isLinkedinIconImg(src, alt)) {
                if (!avatarUrl && isLinkedinAvatarImg(src)) {
                  avatarUrl = src;
                } else {
                  mediaUrls.unshift(src);
                }
              }
              out.pop();
            } else {
              break;
            }
          }
          // Consume immediately following media/avatar img blocks belonging to this post
          let j = i + 1;
          while (j < blocks.length && blocks[j].t === "img") {
            const imgBlock = blocks[j];
            if (imgBlock.t === "img" && isHttpsUrl(imgBlock.src) && !isLinkedinIconImg(imgBlock.src, imgBlock.alt ?? "")) {
              if (!avatarUrl && isLinkedinAvatarImg(imgBlock.src)) {
                avatarUrl = imgBlock.src;
              } else {
                mediaUrls.push(imgBlock.src);
              }
            }
            j += 1;
          }
          // If there's only one non-icon image and no explicit avatar match on a company/post row, treat it as avatar
          if (!avatarUrl && mediaUrls.length === 1 && social.variant === "company") {
            avatarUrl = mediaUrls.shift();
          }
          out.push({ ...social, avatarUrl, mediaUrls });
          i = j;
          continue;
        }
      }
    }

    // Group combined single-line deal rows: "-31% ₹9,921.00 Zoom G1X Four Multi-effects..."
    if (b.t === "p") {
      const inlineDeal = parseInlineDeal(txt);
      if (inlineDeal) {
        const firstLink = (Array.isArray(b.runs) ? b.runs : []).find((r) => Boolean(r.href && clientSafeHref(r.href)));
        out.push({
          kind: "card",
          title: inlineDeal.title,
          href: firstLink?.href ? clientSafeHref(firstLink.href) ?? undefined : undefined,
          meta: [],
          badges: inlineDeal.badges,
        });
        i += 1;
        continue;
      }
    }

    // Group multi-line deal rows: "Limited time deal" / "-30% ₹17,574.00" + product title
    if (b.t === "p" && isDealBadge(txt)) {
      const badges: string[] = [];
      let title = "";
      let href: string | undefined;
      while (i < blocks.length && blocks[i].t === "p" && isDealBadge(blockPlainText(blocks[i]))) {
        const rawBadge = blockPlainText(blocks[i]);
        // Split combined "-31% ₹9,921.00" into clean individual chips
        const splitMatch = /^(-\d+%)\s+([₹$€£][\d,.]+)$/i.exec(rawBadge);
        if (splitMatch) {
          badges.push(splitMatch[1], splitMatch[2]);
        } else {
          badges.push(rawBadge);
        }
        i += 1;
      }
      if (i < blocks.length && (blocks[i].t === "p" || blocks[i].t === "h")) {
        const nextBlock = blocks[i];
        const nextTxt = blockPlainText(nextBlock);
        if (nextTxt && !isNoiseCounter(nextTxt)) {
          title = nextTxt;
          const firstLink =
            nextBlock.t === "p" || nextBlock.t === "h"
              ? (Array.isArray(nextBlock.runs) ? nextBlock.runs : []).find((r) => Boolean(r.href && clientSafeHref(r.href)))
              : undefined;
          href = firstLink?.href ? clientSafeHref(firstLink.href) ?? undefined : undefined;
          i += 1;
        }
      }
      if (title) {
        out.push({ kind: "card", title, href, meta: [], badges });
        continue;
      }
      if (badges.length > 0) {
        out.push({ kind: "card", title: badges[0], meta: [], badges: badges.slice(1) });
        continue;
      }
    }

    // Group paragraph + optional read-time/counter meta + optional CTA button ("Comment", "View")
    const next = blocks[i + 1];
    if (b.t === "p" && txt !== "" && next && next.t === "btn") {
      const firstLink = (Array.isArray(b.runs) ? b.runs : []).find((r) => Boolean(r.href && clientSafeHref(r.href)));
      const btnHref = clientSafeHref(next.href);
      out.push({
        kind: "card",
        title: txt,
        href: firstLink?.href ? clientSafeHref(firstLink.href) ?? undefined : undefined,
        meta: [],
        action: btnHref
          ? {
              text: (next.text || next.host || "Open").trim(),
              href: btnHref,
              host: typeof next.host === "string" ? next.host : undefined,
            }
          : undefined,
      });
      i += 2;
      continue;
    }

    if (b.t === "p" && next && next.t === "p" && isReadMeta(blockPlainText(next))) {
      const meta: string[] = [blockPlainText(next)];
      let j = i + 2;
      while (j < blocks.length && blocks[j].t === "p" && isNoiseCounter(blockPlainText(blocks[j]))) {
        meta.push(blockPlainText(blocks[j]));
        j += 1;
      }
      const firstLink = (Array.isArray(b.runs) ? b.runs : []).find((r) => Boolean(r.href && clientSafeHref(r.href)));
      out.push({
        kind: "card",
        title: txt,
        href: firstLink?.href ? clientSafeHref(firstLink.href) ?? undefined : undefined,
        meta,
      });
      i = j;
      continue;
    }

    // Group bare "read time" line into previous card cleanly
    if (b.t === "p" && isReadMeta(txt)) {
      const prev = out[out.length - 1];
      if (prev && prev.kind === "card") {
        prev.meta.push(txt);
        i += 1;
        continue;
      }
    }

    out.push({ kind: "block", block: b, idx: i });
    i += 1;
  }

  return out;
}

function DigestCardView({ card }: { card: DigestCard }) {
  const safeHref = card.href ? clientSafeHref(card.href) : null;
  const metaLine = card.meta.filter(Boolean).join(" · ");
  const badges = card.badges?.filter(Boolean) ?? [];
  return (
    <div
      style={{
        background: "#f5f5f4",
        border: "none",
        borderRadius: 16,
        padding: "13px 16px",
        display: "grid",
        gap: 6,
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
        <div style={{ display: "grid", gap: 5, minWidth: 0, flex: 1 }}>
          {badges.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
              {badges.map((badge, bi) => {
                const isDiscount = /^-\d+%$/.test(badge);
                const isPrice = /^[₹$€£][\d,.]+$/.test(badge);
                return (
                  <span
                    key={`${badge}-${bi}`}
                    style={{
                      fontSize: 11.5,
                      fontWeight: isDiscount || isPrice ? 620 : 520,
                      padding: "2px 8px",
                      borderRadius: 9999,
                      background: isDiscount ? "#fee2e2" : isPrice ? "#18181b" : "#ffffff",
                      color: isDiscount ? "#b91c1c" : isPrice ? "#ffffff" : "#52525b",
                      fontVariantNumeric: isPrice || isDiscount ? "tabular-nums" : undefined,
                    }}
                  >
                    {badge}
                  </span>
                );
              })}
            </div>
          )}
          {safeHref ? (
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer nofollow"
              style={{
                fontSize: 14,
                fontWeight: 560,
                lineHeight: 1.42,
                color: "#111111",
                textDecoration: "none",
                overflowWrap: "anywhere",
              }}
            >
              {card.title}
            </a>
          ) : (
            <span style={{ fontSize: 14, fontWeight: 560, lineHeight: 1.42, color: "#111111" }}>
              {card.title}
            </span>
          )}
          {metaLine && (
            <span style={{ fontSize: 12, fontWeight: 500, color: "#6b6b70" }}>{metaLine}</span>
          )}
        </div>
        {card.action && (
          <a
            href={card.action.href}
            target="_blank"
            rel="noopener noreferrer nofollow"
            title={card.action.href}
            style={{
              ...pillStyle,
              background: "#ffffff",
              padding: "5px 11px",
              fontSize: 12,
              flexShrink: 0,
            }}
          >
            {card.action.text}
          </a>
        )}
      </div>
    </div>
  );
}

function NumberedListCardView({ entry }: { entry: NumberedListCard }) {
  return (
    <div style={{ display: "grid", gap: 8 }}>
      {entry.intro && (
        <p style={{ margin: 0, fontSize: 13.5, fontWeight: 540, color: "#52525b" }}>
          {entry.intro}
        </p>
      )}
      <div
        style={{
          background: "#f5f5f4",
          border: "none",
          borderRadius: 18,
          padding: "10px 14px",
          display: "grid",
          gap: 10,
        }}
      >
        {entry.items.map((item, idx) => (
          <div
            key={`${item.title}-${idx}`}
            style={{
              padding: "8px 6px",
              display: "grid",
              gap: 4,
            }}
          >
            <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 650,
                  color: "#6b6b70",
                  minWidth: 20,
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {item.number}.
              </span>
              <span style={{ fontSize: 14.5, fontWeight: 600, color: "#111111", letterSpacing: "-0.014em" }}>
                {item.title}
              </span>
            </div>
            {item.fields.length > 0 && (
              <div style={{ paddingLeft: 26, display: "grid", gap: 2 }}>
                {item.fields.map((f, fi) => (
                  <div key={`${f.label}-${fi}`} style={{ fontSize: 13, lineHeight: 1.48, color: "#52525b" }}>
                    {f.label ? (
                      <>
                        <span style={{ fontWeight: 560, color: "#3f3f46" }}>{f.label}: </span>
                        <span>{f.value}</span>
                      </>
                    ) : (
                      <span>{f.value}</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function AvatarOrInitial({
  src,
  name,
  square = false,
  size = 40,
  showImages,
}: {
  src?: string;
  name: string;
  square?: boolean;
  size?: number;
  showImages: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const initial = (name.trim().charAt(0) || "L").toUpperCase();
  const radius = square ? 10 : 9999;

  if (showImages && src && isHttpsUrl(src) && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- untrusted remote email avatar; no proxy
      <img
        src={src}
        alt=""
        referrerPolicy="no-referrer"
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        style={{
          width: size,
          height: size,
          borderRadius: radius,
          objectFit: "cover",
          flexShrink: 0,
          background: "#e7e5e4",
          display: "block",
        }}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        background: "#18181b",
        color: "#ffffff",
        fontSize: Math.round(size * 0.4),
        fontWeight: 650,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      {initial}
    </span>
  );
}

function SocialPostCardView({ card, showImages }: { card: SocialPostCard; showImages: boolean }) {
  const safeHref = clientSafeHref(card.href);
  const isCompany = card.variant === "company";
  const isInsight = card.variant === "insight";

  return (
    <div
      style={{
        background: "#f5f5f4",
        border: "none",
        borderRadius: 18,
        padding: isCompany || isInsight ? "13px 16px" : "15px 17px",
        display: "grid",
        gap: isCompany || isInsight ? 8 : 11,
      }}
    >
      {card.activity && (
        <div style={{ fontSize: 12, fontWeight: 520, color: "#6b6b70", lineHeight: 1.3 }}>
          {card.activity}
        </div>
      )}

      <div style={{ display: "flex", alignItems: isCompany || isInsight ? "center" : "flex-start", gap: 12, minWidth: 0 }}>
        {!isInsight && (
          <AvatarOrInitial
            src={card.avatarUrl}
            name={card.author}
            square={isCompany || Boolean(card.subtitle && /followers/i.test(card.subtitle))}
            size={isCompany ? 38 : 42}
            showImages={showImages}
          />
        )}

        <div style={{ display: "grid", gap: 2, flex: 1, minWidth: 0 }}>
          <span
            style={{
              fontSize: 14,
              fontWeight: 620,
              color: "#111111",
              letterSpacing: "-0.014em",
              lineHeight: 1.35,
              overflowWrap: "anywhere",
            }}
          >
            {card.author}
          </span>
          {card.subtitle && (
            <span style={{ fontSize: 12, color: "#6b6b70", lineHeight: 1.35 }}>
              {card.subtitle}
            </span>
          )}
          {(isCompany || isInsight) && card.body && (
            <span style={{ fontSize: 12.5, color: "#52525b", lineHeight: 1.4 }}>
              {card.body}
            </span>
          )}
        </div>

        {safeHref && (
          <a
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer nofollow"
            title={safeHref}
            style={{
              ...pillStyle,
              background: "#ffffff",
              padding: "6px 12px",
              fontSize: 12,
              flexShrink: 0,
            }}
          >
            {card.actionLabel}
          </a>
        )}
      </div>

      {!isCompany && !isInsight && card.body && (
        <div
          style={{
            fontSize: 13.5,
            lineHeight: 1.54,
            color: "#27272a",
            overflowWrap: "anywhere",
          }}
        >
          {card.body}
        </div>
      )}

      {showImages && card.mediaUrls.length > 0 && (
        <div style={{ display: "grid", gap: 8 }}>
          {card.mediaUrls.slice(0, 2).map((src, idx) => (
            <div
              key={`${src}-${idx}`}
              style={{
                borderRadius: 12,
                overflow: "hidden",
                background: "#e7e5e4",
              }}
            >
              <BlockImage src={src} alt={card.author} />
            </div>
          ))}
        </div>
      )}

      {card.engagement && (
        <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "#6b6b70", fontWeight: 500 }}>
          <span aria-hidden="true" style={{ fontSize: 12 }}>👍</span>
          <span>{card.engagement}</span>
        </div>
      )}
    </div>
  );
}

function StructuredBlocksView({
  blocks,
  keyPrefix,
  showImages,
}: {
  blocks: EmailBlock[];
  keyPrefix: string;
  showImages: boolean;
}) {
  const entries = structureEmailBlocks(blocks);
  return (
    <>
      {entries.map((entry, idx) =>
        entry.kind === "social" ? (
          <SocialPostCardView key={`${keyPrefix}-soc-${idx}`} card={entry} showImages={showImages} />
        ) : entry.kind === "card" ? (
          <DigestCardView key={`${keyPrefix}-card-${idx}`} card={entry} />
        ) : entry.kind === "numbered" ? (
          <NumberedListCardView key={`${keyPrefix}-num-${idx}`} entry={entry} />
        ) : (
          <BlockView
            key={`${keyPrefix}-${entry.idx}`}
            block={entry.block}
            k={`${keyPrefix}-${entry.idx}`}
            showImages={showImages}
          />
        ),
      )}
    </>
  );
}

export function GmailEmailView({ view, message }: GmailEmailViewProps) {
  const [showImages, setShowImages] = useState(true);
  const [showFooter, setShowFooter] = useState(false);
  const [plain, setPlain] = useState(false);

  const blocks = Array.isArray(view?.blocks) ? view.blocks : [];
  const footerStart =
    typeof view?.footerStart === "number" && view.footerStart > 0 && view.footerStart < blocks.length
      ? view.footerStart
      : null;
  const main = footerStart === null ? blocks : blocks.slice(0, footerStart);
  const footer = footerStart === null ? [] : blocks.slice(footerStart);
  const imageCount = typeof view?.imageCount === "number" ? view.imageCount : 0;
  const plainText = typeof view?.plainText === "string" && view.plainText !== "" ? view.plainText : message?.body ?? "";

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", fontSize: 12 }}>
        {!plain && imageCount > 0 && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              flexWrap: "wrap",
              background: "rgba(17, 17, 17, 0.04)",
              borderRadius: 10,
              padding: "6px 10px",
              flex: "1 1 auto",
            }}
          >
            {showImages ? (
              <>
                <span style={mutedText}>
                  Showing {imageCount} {imageCount === 1 ? "image" : "images"} ·
                </span>
                <button type="button" onClick={() => setShowImages(false)} style={textButton}>
                  Hide images
                </button>
              </>
            ) : (
              <>
                <span style={mutedText}>
                  {imageCount} {imageCount === 1 ? "image" : "images"} hidden ·
                </span>
                <button type="button" onClick={() => setShowImages(true)} style={textButton}>
                  Show images
                </button>
                <span style={{ ...mutedText, fontSize: 11.5, flexBasis: "100%" }}>
                  Loading images can tell the sender you opened this email.
                </span>
              </>
            )}
          </div>
        )}
        <button
          type="button"
          aria-pressed={plain}
          onClick={() => setPlain((v) => !v)}
          style={{ ...textButton, marginLeft: "auto" }}
        >
          {plain ? "Formatted" : "Plain text"}
        </button>
      </div>

      {plain ? (
        <div
          style={{
            background: "#f5f5f4",
            border: "none",
            borderRadius: 16,
            padding: "16px 20px",
            fontSize: 13.5,
            lineHeight: 1.62,
            color: "#27272a",
            whiteSpace: "pre-wrap",
            overflowWrap: "anywhere",
            wordBreak: "break-word",
            maxWidth: "68ch",
          }}
        >
          {plainText || "(no text content)"}
        </div>
      ) : (
        <div style={bodyStyle}>
          {main.length === 0 && footer.length === 0 && <p style={{ margin: 0, ...mutedText }}>(no text content)</p>}
          <StructuredBlocksView blocks={main} keyPrefix="b" showImages={showImages} />
          {footer.length > 0 && (
            <div style={{ display: "grid", gap: 12 }}>
              <button
                type="button"
                aria-expanded={showFooter}
                onClick={() => setShowFooter((v) => !v)}
                style={{ ...textButton, justifySelf: "start", color: "#6b6b70" }}
              >
                {showFooter ? "Hide details" : "More details"}
              </button>
              {showFooter && (
                <div style={{ display: "grid", gap: 12, fontSize: 12.5, color: "#6b6b70" }}>
                  <StructuredBlocksView blocks={footer} keyPrefix="f" showImages={showImages} />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {view?.truncated && (
        <div style={{ ...mutedText, fontSize: 12 }}>
          Long email shortened — open in Gmail to see everything.
        </div>
      )}
    </div>
  );
}

export default GmailEmailView;

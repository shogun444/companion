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
  lineHeight: 1.6,
  color: "#27272a",
  overflowWrap: "anywhere",
  wordBreak: "break-word",
  maxWidth: "68ch",
  display: "grid",
  gap: 12,
};

const linkStyle: CSSProperties = {
  color: "#1d4ed8",
  textDecoration: "underline",
  textUnderlineOffset: 2,
};

const pillStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  background: "#ffffff",
  color: "#111111",
  border: "1px solid var(--oui-divider, #eaeae7)",
  padding: "7px 14px",
  borderRadius: 9999,
  fontSize: 12.5,
  fontWeight: 600,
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
        padding: 0,
        display: "grid",
        border: "1px solid var(--oui-divider, #eaeae7)",
        borderRadius: 12,
        overflow: "hidden",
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
              gap: 12,
              padding: "10px 12px",
              borderTop: i === 0 ? "none" : "1px solid var(--oui-divider, #eaeae7)",
            }}
          >
            <div style={{ flex: 1, minWidth: 0, display: "grid", gap: 2 }}>
              <div style={{ fontWeight: 650, fontSize: 13.5, color: "#111111", lineHeight: 1.4 }}>{item.title}</div>
              {typeof item.subtitle === "string" && item.subtitle && (
                <div style={{ fontSize: 13, color: "#27272a", lineHeight: 1.4 }}>{item.subtitle}</div>
              )}
              {typeof item.meta === "string" && item.meta && (
                <div style={{ ...mutedText, fontSize: 12, lineHeight: 1.4 }}>{item.meta}</div>
              )}
            </div>
            {href && (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer nofollow"
                title={href}
                style={{ ...pillStyle, padding: "5px 11px", fontSize: 12, flexShrink: 0 }}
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

export function GmailEmailView({ view, message }: GmailEmailViewProps) {
  const [showImages, setShowImages] = useState(false);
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
              <span style={mutedText}>
                Showing {imageCount} {imageCount === 1 ? "image" : "images"}
              </span>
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
        <div style={{ ...bodyStyle, display: "block", whiteSpace: "pre-wrap" }}>
          {plainText || "(no text content)"}
        </div>
      ) : (
        <div style={bodyStyle}>
          {main.length === 0 && footer.length === 0 && <p style={{ margin: 0, ...mutedText }}>(no text content)</p>}
          {main.map((block, i) => (
            <BlockView key={`b-${i}`} block={block} k={`b-${i}`} showImages={showImages} />
          ))}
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
                  {footer.map((block, i) => (
                    <BlockView
                      key={`f-${i}`}
                      block={block}
                      k={`f-${i}`}
                      showImages={showImages}
                    />
                  ))}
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

import React from "react";

function renderInlineMarkdownNodes(text: string, keyPrefix: string): React.ReactNode[] {
  const tokenRegex =
    /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))/g;
  const parts = text.replace(/\\\*\\\*([^*\n]+)\\\*\\\*/g, "**$1**").split(tokenRegex);
  return parts.map((part, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={key}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return <em key={key}>{part.slice(1, -1)}</em>;
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return <code key={key}>{part.slice(1, -1)}</code>;
    }
    const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part);
    if (linkMatch) {
      return (
        <a
          key={key}
          href={linkMatch[2]}
          target="_blank"
          rel="noopener noreferrer"
        >
          {linkMatch[1]}
        </a>
      );
    }
    return <React.Fragment key={key}>{part}</React.Fragment>;
  });
}

export function FormattedProseMarkdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let listBuffer: { ordered: boolean; items: string[] } | null = null;
  let paraBuffer: string[] = [];

  const flushPara = (key: string) => {
    if (!paraBuffer.length) return;
    const joined = paraBuffer.join(" ").trim();
    if (joined) {
      blocks.push(<p key={key}>{renderInlineMarkdownNodes(joined, key)}</p>);
    }
    paraBuffer = [];
  };

  const flushList = (key: string) => {
    if (!listBuffer || !listBuffer.items.length) return;
    const Tag = listBuffer.ordered ? "ol" : "ul";
    blocks.push(
      <Tag key={key}>
        {listBuffer.items.map((item, idx) => (
          <li key={`${key}-${idx}`}>
            {renderInlineMarkdownNodes(item, `${key}-${idx}`)}
          </li>
        ))}
      </Tag>,
    );
    listBuffer = null;
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushPara(`p-${idx}`);
      flushList(`l-${idx}`);
      return;
    }
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(line);
    if (headingMatch) {
      flushPara(`p-${idx}`);
      flushList(`l-${idx}`);
      const level = headingMatch[1].length;
      blocks.push(
        <p
          key={`h-${idx}`}
          className="oui-prose-heading"
          style={{
            fontWeight: 650,
            fontSize: level === 1 ? 17 : 15.5,
            color: "#111111",
            marginTop: idx > 0 ? 12 : 0,
            marginBottom: 6,
          }}
        >
          {renderInlineMarkdownNodes(headingMatch[2], `h-${idx}`)}
        </p>,
      );
      return;
    }
    const bulletMatch = /^[-*•]\s+(.+)$/.exec(line);
    if (bulletMatch) {
      flushPara(`p-${idx}`);
      if (!listBuffer || listBuffer.ordered) {
        flushList(`l-${idx}`);
        listBuffer = { ordered: false, items: [] };
      }
      listBuffer.items.push(bulletMatch[1]);
      return;
    }
    const orderedMatch = /^\d+\.\s+(.+)$/.exec(line);
    if (orderedMatch) {
      flushPara(`p-${idx}`);
      if (!listBuffer || !listBuffer.ordered) {
        flushList(`l-${idx}`);
        listBuffer = { ordered: true, items: [] };
      }
      listBuffer.items.push(orderedMatch[1]);
      return;
    }
    flushList(`l-${idx}`);
    paraBuffer.push(line);
  });

  flushPara("p-end");
  flushList("l-end");

  return (
    <div className="oui-prose-markdown">
      {blocks}
    </div>
  );
}

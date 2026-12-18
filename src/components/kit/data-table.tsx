"use client";

import { useState, type CSSProperties } from "react";
import { color, safeHttpUrl } from "./tokens";

export interface DataTableColumn {
  key: string;
  label: string;
  align?: "left" | "right" | "center";
  format?: (value: unknown, row: Record<string, unknown>) => string;
  /** Optional link for the cell. Only absolute http(s) URLs become links. */
  href?: (row: Record<string, unknown>) => string | null | undefined;
}

export interface DataTableProps {
  columns: DataTableColumn[];
  rows: Record<string, unknown>[];
  maxRows?: number;
  caption?: string;
  /** Optional row reference (for example "p. 3" or "row 12"), shown in a leading column. */
  rowRef?: (row: Record<string, unknown>, index: number) => string;
}

function display(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? value.toLocaleString() : "";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toLocaleDateString();
  if (typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return "";
    }
  }
  return String(value);
}

const cell: CSSProperties = {
  padding: "8px 12px",
  borderBottom: `1px solid ${color.divider}`,
  whiteSpace: "nowrap",
  maxWidth: 320,
  overflow: "hidden",
  textOverflow: "ellipsis",
};

export function DataTable({ columns, rows, maxRows = 10, caption, rowRef }: DataTableProps) {
  const [expanded, setExpanded] = useState(false);
  const cols = Array.isArray(columns) ? columns : [];
  const all = Array.isArray(rows) ? rows : [];
  const limit = Math.max(1, Math.floor(maxRows));
  const shown = expanded ? all : all.slice(0, limit);

  // Columns whose non-empty values are all numbers align right by default.
  const numeric = new Set(
    cols
      .filter((c) => {
        const values = all.map((r) => r?.[c.key]).filter((v) => v !== null && v !== undefined && v !== "");
        return values.length > 0 && values.every((v) => typeof v === "number");
      })
      .map((c) => c.key),
  );
  const alignOf = (c: DataTableColumn) => c.align ?? (numeric.has(c.key) ? "right" : "left");

  return (
    <div style={{ display: "grid", gap: 8, minWidth: 0 }}>
      <div
        style={{
          overflow: "auto",
          maxHeight: expanded ? 520 : undefined,
          border: `1px solid ${color.divider}`,
          borderRadius: 12,
          background: color.card,
        }}
      >
        <table style={{ borderCollapse: "separate", borderSpacing: 0, width: "100%", fontSize: 13, color: color.text }}>
          {caption && (
            <caption style={{ textAlign: "left", padding: "10px 12px 4px", fontSize: 12.5, color: color.muted, captionSide: "top" }}>
              {caption}
            </caption>
          )}
          <thead>
            <tr>
              {rowRef && (
                <th scope="col" style={{ ...cell, ...headStyle, textAlign: "left" }}>
                  Ref
                </th>
              )}
              {cols.map((c) => (
                <th key={c.key} scope="col" style={{ ...cell, ...headStyle, textAlign: alignOf(c) }}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr>
                <td colSpan={cols.length + (rowRef ? 1 : 0)} style={{ ...cell, color: color.muted }}>
                  No rows
                </td>
              </tr>
            )}
            {shown.map((row, i) => (
              <tr key={i} className="oui-row">
                {rowRef && <td style={{ ...cell, color: color.muted, fontSize: 12 }}>{rowRef(row, i)}</td>}
                {cols.map((c) => {
                  const text = c.format ? c.format(row?.[c.key], row) : display(row?.[c.key]);
                  const link = c.href ? safeHttpUrl(c.href(row)) : null;
                  return (
                    <td
                      key={c.key}
                      title={text.length > 40 ? text : undefined}
                      style={{
                        ...cell,
                        textAlign: alignOf(c),
                        fontVariantNumeric: numeric.has(c.key) ? "tabular-nums" : undefined,
                      }}
                    >
                      {link ? (
                        <a
                          href={link}
                          target="_blank"
                          rel="noopener noreferrer nofollow"
                          title={link}
                          style={{ color: color.link, textDecoration: "underline", textUnderlineOffset: 2 }}
                        >
                          {text}
                        </a>
                      ) : (
                        text
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {all.length > limit && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="oui-press"
          style={{
            justifySelf: "start",
            border: "none",
            background: "transparent",
            padding: 0,
            fontSize: 12.5,
            fontWeight: 600,
            color: color.text,
            cursor: "pointer",
            textDecoration: "underline",
            textUnderlineOffset: 2,
          }}
        >
          {expanded ? `Show first ${limit} rows` : `Show all ${all.length.toLocaleString()} rows`}
        </button>
      )}
    </div>
  );
}

const headStyle: CSSProperties = {
  position: "sticky",
  top: 0,
  zIndex: 1,
  background: "#fafaf9",
  fontSize: 12,
  fontWeight: 600,
  color: color.muted,
};

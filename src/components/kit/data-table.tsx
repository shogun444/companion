"use client";

import { columnLabel, fieldNames } from "./column-label";
import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { color, safeHttpUrl } from "./tokens";

export interface DataTableColumn {
  key: string;
  label: string;
  align?: "left" | "right" | "center";
  /** Optional proportional bar behind an exact value. */
  fraction?: (value: unknown) => number;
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

function fieldKey(c: DataTableColumn) {
  return c.key.toLowerCase().replace(/[^a-z]/g, "");
}

function fieldLabel(c: DataTableColumn) {
  return fieldNames[fieldKey(c)] ?? columnLabel(c.label);
}

function fieldText(c: DataTableColumn, row: Record<string, unknown>) {
  const value = row[c.key];
  if (c.format) return c.format(value, row);
  if (typeof value === "number" && /^(ordernumber|year|yearid|orderid|id|customerid|productid)$/.test(fieldKey(c))) {
    return String(value);
  }
  return display(value);
}

const personField = /^(customername|customer|fullname|contactname|employee|client|clientname)$/;
const statusField = /^(status|orderstatus|paymentstatus|stateoforder)$/;

function CellValue({ column, text }: { column: DataTableColumn; text: string }) {
  const field = fieldKey(column);
  if (text && statusField.test(field)) {
    return <span className="oui-row-state" data-dark={/^(shipped|return requested)$|pending|failed|cancelled|on hold/i.test(text.trim())}>{text}</span>;
  }
  if (text && personField.test(field)) {
    const initials = text.trim().split(/\s+/).slice(0,2).map(word => word[0]).join("").toUpperCase();
    return <><span aria-hidden="true" className="oui-row-initials">{initials}</span>{text}</>;
  }
  return <>{text}</>;
}

const paths = {
  calendar: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4m10-4v4M3 10h18M7 14h2m4 0h3m-9 3h2",
  box: "m12 2 9 5v10l-9 5-9-5V7l9-5Zm-9 5 9 5 9-5m-9 5v10M7.5 4.5l9 5",
  receipt: "M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21V3Zm4 5h6m-6 4h6",
  check: "m5 12 4 4L19 6",
  chart: "M3 4v16h18M6 15l5-5 4 3 6-7",
  close: "m5 5 14 14M19 5 5 19",
  tag: "M3 3h9l9 9-9 9-9-9V3Zm5 5h.01",
};

function RecordIcon({ name }: { name: keyof typeof paths }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

function RecordCard({ columns, record, titleId, reference, close }: {
  columns: DataTableColumn[]; record: Record<string, unknown>; titleId: string; reference: string; close: () => void;
}) {
  const fields = columns.map(column => ({ column, key: fieldKey(column), text: fieldText(column, record) }));
  const find = (pattern: RegExp) => fields.find(f => f.text && pattern.test(f.key));
  const customer = find(personField);
  const order = find(/^(ordernumber|orderid)$/);
  const amount = find(/^(sales|total|revenue|amount|ordertotal|netsales)$/);
  const status = find(statusField);
  const total = amount?.text.replace(/^(-?\d+)(\.\d+)?$/, (_, integer: string, decimal = "") => integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + decimal);
  const other = fields.filter(f => f !== customer && f !== order && f !== amount && f !== status);
  return (
    <section className="oui-row-detail">
      <header>
        <RecordIcon name="receipt" />
        <strong id={titleId}>{order ? "Order #" + order.text.replace(/^#/, "") : "Details"}</strong>
        <span className="oui-detail-tag">{reference}</span>
        <button type="button" className="oui-row-open" aria-label="Close details" onClick={close}><RecordIcon name="close" /></button>
      </header>
      {customer && <div className="oui-detail-customer"><CellValue column={customer.column} text={customer.text} /></div>}
      {(status || amount) && <div className="oui-detail-summary">
        {amount && <div><span><RecordIcon name="chart" />{fieldLabel(amount.column)}</span>
          <strong>{total}</strong>
        </div>}
        {status && <CellValue column={status.column} text={status.text} />}
      </div>}
      <dl>{other.map(({ column, key, text }) => (
        <div key={column.key}>
          <dt><RecordIcon name={/date|year|time/.test(key) ? "calendar" : /product|item|quantity/.test(key) ? "box" : "tag"} />{fieldLabel(column)}</dt>
          <dd>{text || "—"}</dd>
        </div>
      ))}</dl>
    </section>
  );
}

const cell: CSSProperties = {
  padding: "12px 14px",
  borderBottom: `1px solid ${color.divider}`,
  whiteSpace: "nowrap",
  maxWidth: 320,
  overflow: "hidden",
  textOverflow: "ellipsis",
};

export function DataTable({ columns, rows, maxRows = 10, caption, rowRef }: DataTableProps) {
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const activeRow = useRef<HTMLTableRowElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const detailId = useId();

  function inspect(index: number) {
    setSelected(index);
  }
  function changePage(next: number) {
    setSelected(null);
    setPage(next);
    scroller.current?.scrollTo(0, 0);
  }
  const cols = Array.isArray(columns) ? columns : [];
  const all = Array.isArray(rows) ? rows : [];
  const limit = Math.max(1, Math.floor(maxRows));
  const pages = Math.max(1, Math.ceil(all.length / limit));
  const current = Math.min(page, pages - 1);
  const start = current * limit;
  const shown = all.slice(start, start + limit);
  const record = selected === null ? undefined : all[selected];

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

  // The browser's modal layer sits above the composer and outside scroll clipping.
  // Match the highlighted copy to the original cell widths, even after horizontal scrolling.
  useLayoutEffect(() => {
    const row = activeRow.current;
    const viewport = scroller.current;
    const modal = dialog.current;
    if (!row || !viewport || !modal) return;
    if (!modal.open) {
      modal.showModal();
      modal.querySelector("button")?.focus({ preventScroll: true });
    }
    const align = () => {
      const rect = row.getBoundingClientRect();
      const box = viewport.getBoundingClientRect();
      const left = Math.max(0, box.left);
      const right = Math.min(window.innerWidth, box.left + viewport.clientWidth);
      const compact = window.innerWidth < 760;
      const width = Math.min(360, window.innerWidth - 28);
      const cardLeft = compact ? (window.innerWidth - width) / 2
        : Math.min(window.innerWidth - width - 16, right + 8);
      const center = rect.top + rect.height / 2;
      const px = (key: string, n: number) => modal.style.setProperty(key, n + "px");
      px("--card-left", cardLeft);
      px("--card-width", width);
      px("--row-center", center);
      px("--row-half", rect.height / 2);
      px("--row-left", left);
      px("--row-width", Math.max(0, Math.min(right, compact ? right : cardLeft) - left));
      px("--row-offset", rect.left - left);
      modal.dataset.above = String(center > window.innerHeight / 2);
      modal.style.setProperty("--cell-widths", Array.from(row.cells, c => c.getBoundingClientRect().width + "px").join(" "));
    };
    const observer = new ResizeObserver(align);
    observer.observe(viewport);
    observer.observe(row);
    window.addEventListener("resize", align);
    window.addEventListener("scroll", align, true);
    align();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", align);
      window.removeEventListener("scroll", align, true);
    };
  }, [selected, record]);

  return (
    <div className="oui-table-shell">
      <div ref={scroller} className="oui-table-scroll">
        <table className="oui-analytics-table" style={{ borderCollapse: "separate", borderSpacing: 0, width: "100%", fontSize: 13, color: color.text }}>
          {caption && (
            <caption style={{ textAlign: "left", padding: "10px 12px 4px", fontSize: 12.5, color: color.muted, captionSide: "top" }}>
              {caption}
            </caption>
          )}
          <thead>
            <tr>
              <th scope="col" style={{ ...cell, ...headStyle, width: 30 }} aria-label="Details" />
              {rowRef && (
                <th scope="col" style={{ ...cell, ...headStyle, textAlign: "left" }}>
                  Ref
                </th>
              )}
              {cols.map((c) => (
                <th key={c.key} scope="col" style={{ ...cell, ...headStyle, textAlign: alignOf(c) }}>
                  {fieldLabel(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr>
                <td colSpan={1 + cols.length + (rowRef ? 1 : 0)} style={{ ...cell, color: color.muted }}>
                  No rows
                </td>
              </tr>
            )}
            {shown.map((row, i) => (
              <tr key={start+i} ref={selected === start+i ? activeRow : undefined} className="oui-row" data-selected={selected === start+i}
                onClick={event => {
                  if ((event.target as Element).closest("button,a") || window.getSelection()?.toString()) return;
                  event.currentTarget.querySelector("button")?.focus({ preventScroll: true });
                  inspect(start+i);
                }}>
                <td style={{ ...cell, padding: "4px 0 4px 6px" }}>
                  <button className="oui-row-open" type="button" aria-haspopup="dialog"
                    aria-controls={selected === start+i ? detailId : undefined} aria-label={"View details for " + (rowRef?.(row,start+i) ?? "row " + (start+i+1))}
                    onClick={() => inspect(start+i)}>
                    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg>
                  </button>
                </td>
                {rowRef && <td style={{ ...cell, color: color.muted, fontSize: 12 }}>{rowRef(row, start+i)}</td>}
                {cols.map((c) => {
                  const text = fieldText(c, row);
                  const fraction = c.fraction?.(row[c.key]);
                  const link = c.href ? safeHttpUrl(c.href(row)) : null;
                  return (
                    <td
                      key={c.key}
                      title={text.length > 40 ? text : undefined}
                      style={{
                        ...cell,
                        textAlign: alignOf(c),
                        fontVariantNumeric: alignOf(c) === "right" ? "tabular-nums" : undefined,
                        backgroundImage: fraction ? "linear-gradient(#e4edff, #e4edff)" : undefined,
                        backgroundSize: fraction ? Math.min(100, Math.max(0, fraction * 100)) + "% 65%" : undefined,
                        backgroundRepeat: "no-repeat",
                        backgroundPosition: "left center",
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
                      ) : <CellValue column={c} text={text} />}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {record && selected != null && (
        <dialog ref={dialog} id={detailId} className="oui-record-overlay" aria-labelledby={detailId + "-title"}
          onClose={() => setSelected(null)}
          onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
          <div className="oui-row-spotlight" aria-hidden="true">
            <div>
              <span><RecordIcon name="check" /></span>
              {rowRef && <span>{rowRef(record, selected)}</span>}
              {cols.map(c => (
                <span key={c.key} style={{ textAlign: alignOf(c) }}>
                  <CellValue column={c} text={fieldText(c, record)} />
                </span>
              ))}
            </div>
          </div>
          <RecordCard columns={cols} record={record} titleId={detailId + "-title"}
            reference={rowRef?.(record, selected) ?? "Row " + (selected + 1)}
            close={() => dialog.current?.close()} />
        </dialog>
      )}
      {pages > 1 && <div className="oui-pager">
        <button type="button" disabled={current === 0} onClick={() => changePage(current-1)}>Previous</button>
        <span aria-live="polite">{start + 1}–{start + shown.length} of {all.length.toLocaleString()}</span>
        <button type="button" disabled={current + 1 >= pages} onClick={() => changePage(current+1)}>Next</button>
      </div>}
    </div>
  );
}

const headStyle: CSSProperties = {
  position: "sticky",
  top: 0,
  zIndex: 1,
  background: "#f4f4f6",
  fontSize: 12,
  fontWeight: 600,
  color: "#515157",
};

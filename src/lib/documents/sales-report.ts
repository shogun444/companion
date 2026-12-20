import type { StoredDoc } from "./doc-store.ts";
import type { Filter } from "./analysis.ts";

// Handle simple quarter requests locally so every panel uses the exact same scope.
export function salesReport(doc: StoredDoc | undefined, request: string) {
  if (!doc?.csv || doc.csv.truncated || !/\b(sales|revenue)\b/i.test(request))
    return;
  const match =
    /\b(?:q([1-4])|(first|second|third|fourth|1st|2nd|3rd|4th)\s+qua(?:r)?ter)\b/i.exec(
      request,
    );
  if (
    !match ||
    /\b(?:compare|vs|versus|excluding|between|only|previous|last|this year)\b/i.test(
      request,
    )
  )
    return;
  // Leave comparisons and additional constraints to the general analysis flow.
  const remainder = request
    .replace(match[0], "")
    .replace(/\b(?:19|20)\d{2}\b/g, "");
  if (
    remainder
      .replace(
        /\b(?:hi|hey|please|can|could|you|show|me|give|tell|what|was|were|are|the|our|all|total|sales|revenue|made|on|in|during|for|of|across|years|report|overview|summary|data|by|product|line|month|monthly|and|chart|graph|table)\b/gi,
        "",
      )
      .match(/[\p{L}\d]/u)
  )
    return;
  const quarter = Number(
    match[1] ||
      parseInt(match[2]) ||
      ["first", "second", "third", "fourth"].indexOf(match[2].toLowerCase()) +
        1,
  );
  const { columns, info } = doc.csv;
  const find = (pattern: RegExp) =>
    columns.find((c) => pattern.test(c.replace(/[\s_-]/g, "")));
  const q = find(/^(qtr|quarter)(id|number)?$/i);
  const measure = find(/^(sales|revenue|salesamount|totalsales)$/i);
  if (!q || !measure || info.find((c) => c.name === measure)?.type !== "number")
    return;
  const values = doc.csv.rows
    .map((row) => row[q])
    .find((value) => value?.trim().toLowerCase() === "q" + quarter);
  const filter: Filter[] = [{ column: q, op: "eq", value: values ?? quarter }];
  const year = request.match(/\b(?:19|20)\d{2}\b/g);
  if (year) {
    const y = find(/^year(id)?$/i);
    if (!y || year.length !== 1) return;
    filter.push({ column: y, op: "eq", value: Number(year[0]) });
  }
  const title = "Q" + quarter + (year ? " " + year[0] : "") + " sales";
  const category = find(/^(productline|category|productcategory|product)$/i);
  const date = info.find(
    (c) =>
      c.type === "date" &&
      /^(order|sales?|transaction)?[\s_-]*date$/i.test(c.name),
  )?.name;
  const detail = [
    find(/^(ordernumber|orderid)$/i),
    date,
    category,
    find(/^(territory|region)$/i),
    find(/^status$/i),
    measure,
  ].filter(Boolean);
  const metrics = ["sum", "avg", "count"].map((agg, i) => ({
    column: measure,
    agg,
    label: [title, "Average line item", "Line items"][i],
  }));
  const panels = [
    ["DataKpi", doc.id, metrics, filter],
    ...(category
      ? [
          [
            "DataChart",
            doc.id,
            "flow",
            category,
            measure,
            "sum",
            null,
            filter,
            "value_desc",
            null,
            title +
              " by " +
              (/^productline$/i.test(category) ? "product line" : category),
          ],
        ]
      : []),
    ...(date
      ? [
          [
            "DataChart",
            doc.id,
            "line",
            date,
            measure,
            "sum",
            "month",
            filter,
            "label_asc",
            null,
            title + " by month",
          ],
        ]
      : []),
    [
      "DataTable",
      doc.id,
      detail,
      filter,
      { column: measure, dir: "desc" },
      15,
      "rows",
      null,
      "Top " + title + " line items",
    ],
  ];
  const names = panels.map((_, i) => "panel" + i);
  const lines = panels.map(
    ([component, ...args], i) =>
      names[i] +
      " = " +
      component +
      "(" +
      args.map((a) => JSON.stringify(a)).join(", ") +
      ")",
  );
  return {
    title,
    filter,
    program: ["root = Col([" + names.join(", ") + "])", ...lines].join("\n"),
  };
}

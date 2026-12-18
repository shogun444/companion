import { test } from "node:test";
import assert from "node:assert/strict";
import {
  compactUrl,
  htmlToBlocks,
  linkLabel,
  MAX_BLOCKS,
  safeHref,
  textToBlocks,
  type EmailBlock,
  type EmailView,
  type Run,
} from "../../src/lib/gmail/email-blocks.ts";

function allRuns(view: EmailView): Run[] {
  const runs: Run[] = [];
  for (const block of view.blocks) {
    if (block.t === "p" || block.t === "h") runs.push(...block.runs);
    if (block.t === "list") for (const item of block.items) runs.push(...item);
  }
  return runs;
}

function allText(view: EmailView): string {
  return view.blocks
    .map((block: EmailBlock) => {
      if (block.t === "p" || block.t === "h") return block.runs.map((r) => r.text).join("");
      if (block.t === "list") return block.items.map((i) => i.map((r) => r.text).join("")).join("\n");
      if (block.t === "btn") return block.text;
      if (block.t === "img") return block.alt;
      return "";
    })
    .join("\n");
}

test("drops script, style, iframe, form, and head content", () => {
  const view = htmlToBlocks(
    `<html><head><title>T-SECRET</title><style>.x{color:red}STYLE-SECRET</style></head>
     <body><p>Hello</p><script>alert("SCRIPT-SECRET")</script>
     <iframe src="https://evil.example">IFRAME-SECRET</iframe>
     <form><input value="FORM-SECRET">FORM-TEXT</form><p>World</p></body></html>`,
  );
  const text = allText(view);
  assert.match(text, /Hello/);
  assert.match(text, /World/);
  for (const secret of ["T-SECRET", "STYLE-SECRET", "SCRIPT-SECRET", "IFRAME-SECRET", "FORM-SECRET", "FORM-TEXT"]) {
    assert.ok(!text.includes(secret), secret);
  }
});

test("javascript: and data: links become plain text", () => {
  const view = htmlToBlocks(
    `<p>Click <a href="javascript:alert(1)">here</a> or <a href="data:text/html,x">there</a> or <a href=" JaVaScRiPt:alert(1)">x</a>.</p>`,
  );
  const runs = allRuns(view);
  assert.ok(runs.every((r) => r.href === undefined));
  assert.equal(allText(view), "Click here or there or x.");
  assert.equal(safeHref("vbscript:x"), null);
  assert.equal(safeHref("file:///etc/passwd"), null);
  assert.equal(safeHref("/relative/path"), null);
  assert.equal(safeHref("//cdn.example.com/a"), "https://cdn.example.com/a");
  assert.equal(safeHref("mailto:a@b.com"), "mailto:a@b.com");
});

test("long tracking URL with empty or URL anchor text gets a compact label and keeps the exact href", () => {
  const href = `https://click.track.example.com/ls/click?upn=${"aB3_-".repeat(56)}`;
  assert.ok(href.length >= 300);
  for (const text of ["", href, "https://click.track.example.com"]) {
    const view = htmlToBlocks(`<p>Intro text then <a href="${href}">${text}</a> and more words here.</p>`);
    const link = allRuns(view).find((r) => r.href);
    assert.ok(link, `link for text "${text}"`);
    assert.equal(link.href, href);
    assert.equal(link.title, href);
    assert.ok(Array.from(link.text).length <= 40, link.text);
    assert.ok(link.text.endsWith("…"), link.text);
    assert.ok(link.text.startsWith("click.track.example.com"), link.text);
  }
});

test("descriptive anchor text is kept as the label", () => {
  const href = "https://framer.com/awards?utm=1";
  const view = htmlToBlocks(`<p>See the winners: <a href="${href}">View Framer Awards</a> today.</p>`);
  const link = allRuns(view).find((r) => r.href);
  assert.ok(link);
  assert.equal(link.text, "View Framer Awards");
  assert.equal(link.href, href);
  assert.equal(link.warnHost, undefined);
});

test("anchor text naming a different domain sets warnHost", () => {
  const view = htmlToBlocks(`<p>Log in at <a href="https://evil.example/login">paypal.com</a> now.</p>`);
  const link = allRuns(view).find((r) => r.href);
  assert.ok(link);
  assert.equal(link.warnHost, "evil.example");
  assert.equal(linkLabel("www.example.com", "https://mail.example.com/x").warnHost, undefined);
});

test("images: tracking pixels and cid dropped, https image kept with alt", () => {
  const view = htmlToBlocks(
    `<p>Top</p>
     <img src="https://t.example.com/open.gif" width="1" height="1">
     <img src="https://t.example.com/a.gif" style="width:1px;height:1px">
     <img src="cid:logo123" alt="cid">
     <img src="http://insecure.example.com/a.png" alt="insecure">
     <img src="https://cdn.example.com/hero.png" width="600" alt="Hero banner">
     <p>Bottom</p>`,
  );
  const images = view.blocks.filter((b) => b.t === "img");
  assert.equal(images.length, 1);
  assert.deepEqual(images[0], { t: "img", src: "https://cdn.example.com/hero.png", alt: "Hero banner" });
  assert.equal(view.imageCount, 1);
});

test("styled CTA anchor becomes a button block", () => {
  const view = htmlToBlocks(
    `<table><tr><td><p>Your order shipped. Track it below to see delivery details.</p></td></tr>
     <tr><td><a href="https://shop.example.com/track/1" style="background-color:#000;color:#fff">Track order</a></td></tr></table>`,
  );
  const btn = view.blocks.find((b) => b.t === "btn");
  assert.deepEqual(btn, { t: "btn", text: "Track order", href: "https://shop.example.com/track/1", host: "shop.example.com" });
});

test("hidden preheader is dropped and zero-width characters are removed", () => {
  const view = htmlToBlocks(
    `<div style="display:none;max-height:0">PREHEADER-TEXT</div>
     <span hidden>HIDDEN-ATTR</span>
     <p>Hel\u200Blo&zwnj; wor\uFEFFld\u034F</p>`,
  );
  const text = allText(view);
  assert.ok(!text.includes("PREHEADER-TEXT"));
  assert.ok(!text.includes("HIDDEN-ATTR"));
  assert.equal(text, "Hello world");
});

test("headings, lists, bold, br, and hr map to blocks", () => {
  const view = htmlToBlocks(
    `<h1>Title</h1><p>Line one<br>Line <b>two</b></p><hr><ul><li>A</li><li>B <a href="https://x.example.com/b">link</a></li></ul><h5>Small</h5>`,
  );
  assert.deepEqual(view.blocks[0], { t: "h", level: 1, runs: [{ text: "Title" }] });
  assert.deepEqual(view.blocks[1], { t: "p", runs: [{ text: "Line one\nLine " }, { text: "two", bold: true }] });
  assert.deepEqual(view.blocks[2], { t: "hr" });
  const list = view.blocks[3];
  assert.equal(list.t, "list");
  if (list.t === "list") {
    assert.equal(list.items.length, 2);
    assert.equal(list.items[1][1].href, "https://x.example.com/b");
  }
  assert.deepEqual(view.blocks[4], { t: "p", runs: [{ text: "Small", bold: true }] });
});

test("footer detection marks the first footer block in the last 40%", () => {
  const body = Array.from({ length: 8 }, (_, i) => `<p>Paragraph ${i} unsubscribe-free</p>`).join("");
  const view = htmlToBlocks(
    `<p>Do not unsubscribe early mention</p>${body.replaceAll("unsubscribe-free", "content")}<p>You received this because you signed up.</p><p>© 2025 Example Inc.</p>`,
  );
  assert.equal(view.footerStart, view.blocks.length - 2);
  assert.equal(htmlToBlocks("<p>Just one</p><p>Two</p>").footerStart, null);
});

test("caps blocks and sets truncated", () => {
  const html = Array.from({ length: MAX_BLOCKS + 50 }, (_, i) => `<p>Block ${i}</p>`).join("");
  const view = htmlToBlocks(html);
  assert.equal(view.blocks.length, MAX_BLOCKS);
  assert.equal(view.truncated, true);
  const big = htmlToBlocks(`<p>${"x".repeat(70_000)}</p>`);
  assert.equal(big.truncated, true);
  assert.ok(allText(big).length <= 60_001);
  assert.equal(htmlToBlocks("<p>small</p>").truncated, false);
});

test("malformed HTML does not throw", () => {
  for (const input of ["<p><b>unclosed <a href='https://x.example.com'>link", "<div><<<>>></p></td>", "<", "", "<!-- open comment"]) {
    const view = htmlToBlocks(input);
    assert.ok(Array.isArray(view.blocks));
  }
  assert.match(allText(htmlToBlocks("<p><b>unclosed <i>text")), /unclosed text/);
});

test("textToBlocks autolinks URLs and groups list lines", () => {
  const view = textToBlocks(
    "Hi there,\nSee https://example.com/docs/page?x=1.\n\n- first item\n- second <https://example.org/a>\n\nThanks",
  );
  assert.equal(view.blocks.length, 3);
  const first = view.blocks[0];
  assert.equal(first.t, "p");
  if (first.t === "p") {
    const link = first.runs.find((r) => r.href);
    assert.ok(link);
    assert.equal(link.href, "https://example.com/docs/page?x=1");
    assert.equal(link.text, "example.com/docs…");
    assert.equal(first.runs[first.runs.length - 1].text, ".");
  }
  const list = view.blocks[1];
  assert.equal(list.t, "list");
  if (list.t === "list") {
    assert.equal(list.items.length, 2);
    assert.equal(list.items[1][1].href, "https://example.org/a");
  }
  assert.equal(view.imageCount, 0);
});

test("mailto links get the address as a compact label", () => {
  assert.equal(compactUrl("mailto:help@example.com?subject=Hi"), "help@example.com");
  const view = htmlToBlocks(`<p>Write to <a href="mailto:help@example.com?subject=Hi"></a> anytime.</p>`);
  const link = allRuns(view).find((r) => r.href);
  assert.ok(link);
  assert.equal(link.text, "help@example.com");
  assert.equal(link.href, "mailto:help@example.com?subject=Hi");
});

// ------------------------------------------------------------ job alerts ----

const JOB_URLS = [1234567890, 2234567890, 3234567890].map(
  (id) =>
    `https://www.linkedin.com/comm/jobs/view/${id}/?trackingId=abc%3D%3D&refId=xyz&lipi=urn%3Ali%3Apage&midToken=AQH_${id}`,
);

function itemsBlocks(view: EmailView) {
  return view.blocks.filter((b): b is Extract<EmailBlock, { t: "items" }> => b.t === "items");
}

test("plain-text LinkedIn job alert becomes one items block", () => {
  const rule = "-".repeat(57);
  const text = [
    "Your job alert for software engineer",
    "",
    `Software Engineer\nAccenture in India\nBengaluru, Karnataka, India\nView job: ${JOB_URLS[0]}`,
    rule,
    `Frontend Developer\nInfosys\nPune, Maharashtra, India\nRemote\nView job: ${JOB_URLS[1]}`,
    rule,
    `Backend Engineer\nTCS\n${JOB_URLS[2]}`,
    rule,
    "Thanks for using job alerts.",
  ].join("\n");
  const view = textToBlocks(text);
  const lists = itemsBlocks(view);
  assert.equal(lists.length, 1);
  const { items, kind } = lists[0];
  assert.equal(kind, "jobs");
  assert.deepEqual(items.map((i) => i.href), JOB_URLS);
  assert.deepEqual(items[0], {
    title: "Software Engineer",
    subtitle: "Accenture in India",
    meta: "Bengaluru, Karnataka, India",
    href: JOB_URLS[0],
    actionLabel: "View job",
  });
  assert.equal(items[1].meta, "Pune, Maharashtra, India · Remote");
  assert.equal(items[2].subtitle, "TCS");
  assert.equal(items[2].meta, undefined);
  for (const run of allRuns(view)) {
    assert.ok(!/https?:\/\/|trackingId|-{5}/.test(run.text), run.text);
  }
  assert.match(allText(view), /Your job alert/);
  assert.match(allText(view), /Thanks for using job alerts\./);
});

test("a single job mention does not form an items block", () => {
  const view = textToBlocks(`Software Engineer\nAccenture\nBengaluru\nView job: ${JOB_URLS[0]}\n\nBye`);
  assert.equal(itemsBlocks(view).length, 0);
  assert.ok(allRuns(view).some((r) => r.href === JOB_URLS[0]));
  const html = htmlToBlocks(
    `<div><a href="${JOB_URLS[0]}">Software Engineer</a></div><p>Accenture</p><p>Bengaluru</p><p>Other text</p>`,
  );
  assert.equal(itemsBlocks(html).length, 0);
});

test("non-job dashed sections render as paragraphs and drop the rules", () => {
  const view = textToBlocks("Order summary\nItem A\nItem B\n-----\nShipping\nArrives Monday\nhttps://shop.example.com/track/1\n-----\nThanks");
  assert.equal(itemsBlocks(view).length, 0);
  assert.equal(view.blocks.length, 3);
  assert.ok(!allText(view).includes("---"));
  assert.ok(allRuns(view).some((r) => r.href === "https://shop.example.com/track/1"));
});

test("HTML job cards collapse into one items block without duplicates or logos", () => {
  const card = (url: string, title: string, company: string, place: string) => `
    <table><tr>
      <td><a href="${url}"><img src="https://media.licdn.com/logo/${title.length}.png" width="48" height="48" alt="${company} logo"></a></td>
      <td>
        <div><a href="${url}" style="color:#0a66c2">${title}</a></div>
        <div>${company}</div>
        <div>${place}</div>
      </td>
    </tr></table>`;
  const html = `<h2>Jobs for you</h2>
    ${card(JOB_URLS[0], "Software Engineer", "Accenture in India", "Bengaluru, India")}
    ${card(JOB_URLS[1], "Frontend Developer", "Infosys", "Pune, India")}
    ${card(JOB_URLS[2], "Backend Engineer", "TCS", "Chennai, India")}
    <p>See all jobs on LinkedIn.</p>`;
  const view = htmlToBlocks(html);
  const lists = itemsBlocks(view);
  assert.equal(lists.length, 1);
  assert.deepEqual(lists[0].items.map((i) => i.href), JOB_URLS);
  assert.deepEqual(lists[0].items[1], {
    title: "Frontend Developer",
    subtitle: "Infosys",
    meta: "Pune, India",
    href: JOB_URLS[1],
    actionLabel: "View job",
  });
  assert.equal(view.blocks.filter((b) => b.t === "img").length, 0);
  assert.equal(view.imageCount, 0);
  assert.equal(view.blocks[0].t, "h");
  assert.match(allText(view), /See all jobs/);
});

// Builds the safe `view` for GET /api/gmail/messages/[messageId].
// Pure module: relative imports only, no `server-only`, so `node --test` can
// load it. The raw HTML input is untrusted and never copied into the output.

import { htmlToBlocks, safeHref, textToBlocks, type EmailBlock } from "./email-blocks.ts";

export interface MessageView {
  blocks: EmailBlock[];
  footerStart: number | null;
  imageCount: number;
  truncated: boolean;
  plainText: string;
  unsubscribeUrl: string | null;
}

/** Above this serialized size the HTML view is replaced by the plain-text view. */
export const MAX_VIEW_JSON_CHARS = 400_000;

/**
 * Returns the first `<…>` entry of a List-Unsubscribe header that is a safe
 * https URL. mailto, http, and anything else are ignored. Never fetched.
 */
export function parseListUnsubscribe(header?: string | null): string | null {
  if (typeof header !== "string" || header === "") return null;
  const entries = header.matchAll(/<([^<>]*)>/g);
  for (const [, raw] of entries) {
    const href = safeHref(raw);
    if (!href) continue;
    try {
      if (new URL(href).protocol === "https:") return href;
    } catch {
      // safeHref already parsed it; ignore.
    }
  }
  return null;
}

/** HTML present → HTML blocks (falling back to text when oversized); else text blocks. */
export function buildMessageView(
  html: string | undefined,
  message: { body: string; listUnsubscribe?: string },
): MessageView {
  const plainText = typeof message.body === "string" ? message.body : "";
  let built = typeof html === "string" && html.trim() !== "" ? htmlToBlocks(html) : null;
  if (built && JSON.stringify(built.blocks).length > MAX_VIEW_JSON_CHARS) built = null;
  if (!built) built = textToBlocks(plainText);
  return {
    blocks: built.blocks,
    footerStart: built.footerStart,
    imageCount: built.imageCount,
    truncated: built.truncated,
    plainText,
    unsubscribeUrl: parseListUnsubscribe(message.listUnsubscribe),
  };
}

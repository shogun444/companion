"use client";

import { AttachmentStrip, AssistantReaction } from "./message-previews";
import { useRouter } from "next/navigation";
import React, {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { usePersistedModel } from "@/hooks/use-persisted-model";
import { useGmail } from "@/hooks/use-gmail";
import { useAssistantName } from "@/hooks/use-assistant-name";
import {
  assistantIdentityLine,
  confirmText,
  greetingText,
  parseNameIntent,
  resetText,
} from "@/lib/assistant/assistant-name";
import { BrandMark, MailFilledGlyph } from "@/components/brand-mark";
import { GmailShareDialog } from "@/components/gmail-share-dialog";
import { GmailSourcesPopover, formatShortReceived, splitSender } from "@/components/gmail-sources-popover";
import { GmailEmailDrawer, type DrawerDraftNotice } from "@/components/gmail-email-drawer";
import { GmailSendModal, type GmailSendPreview } from "@/components/gmail-send-modal";
import { ActionStatus } from "@/components/kit/display";
import { isAutomatedMessage, type AutomatedReason } from "@/lib/gmail/automated";
import { detectActionIntent, type ActionIntent } from "@/lib/gmail/action-intent";
import {
  activeDraft,
  activeDraftId,
  adoptGeneratedDraft,
  applyDraftEdit,
  createChatGuard,
  draftForTurn,
  emptyDraftSession,
  markDraftSent,
  needsReplaceConfirm,
  registerDraft,
  removeDraft,
  sendToSelf,
  setActiveDraft,
  setDraftAccount,
  setDraftStatus,
  type DraftFields,
  type DraftSessionState,
  type SendBlock,
} from "@/lib/gmail/draft-session";
import {
  draftContextForTurn,
  findComposerProps,
  hasComposer,
  hasResultsTurn,
  lastComposerTurnId,
  NO_DRAFT_TEXT,
  routeSendIntent,
  sendOpenDecision,
  type DraftPresentation,
} from "@/lib/gmail/send-flow";
import { buildDraftEmail } from "@/lib/gmail/export-email";
import {
  DraftTurnContext,
  markDraftSentInStore,
  publishTurnDraft,
  setDraftStatusInStore,
} from "@/lib/gmail/status-store";
import { GithubPrDrawer, type GithubPrTarget } from "@/components/github/github-pr-drawer";
import { buildDraftProgram, buildReplyContext } from "@/lib/gmail/draft-builder";
import { detectGmailIntent, digestRequestFor } from "@/lib/gmail/gmail-intent";
import { gmailSearchQuery } from "@/lib/gmail/gmail-search";
import { buildGmailSearchProgram } from "@/lib/gmail/gmail-search-program";
import { createSubmitGuard } from "@/lib/submit-guard";
import type { DigestRequest, DigestResult } from "@/hooks/use-gmail";
import {
  buildDigestContext,
  messageSources,
  type GmailSource,
} from "@/lib/gmail/summary-context";
import type { MessageDetail, MessageSummary, ThreadDetail } from "@/lib/gmail/types";
import { cleanSnippet } from "@/lib/gmail/text-clean";
import type { ChannelType } from "@/lib/components/channel-frame";
import {
  PlaceMapPanel,
  type MapPlacePin,
} from "@/lib/components/place-map-panel";
import {
  addInboxItem,
  appendThreadTurn,
  ASSISTANT_ITEM_ID,
  GUITAR_ITEM_ID,
  loadInboxItems,
  markItemArchived,
  markItemUnarchived,
  itemSource,
  saveInboxItems,
  markDraftTurnSent,
  markItemSent,
  markTurnDraftSent,
  replaceDraftTurn,
  SEEDED_INBOX_ITEMS,
  toggleTurnReaction,
  toggleTurnStar,
  type InboxItem,
  type ThreadAttachment,
  type ThreadTurn,
} from "@/lib/inbox-store";
import {
  CURATED_SAMPLE_IDS,
  runSidebarCleanupOnce,
  SIDEBAR_CLEANUP_TITLES,
} from "@/lib/sidebar-cleanup";
import { FormattedProseMarkdown } from "@/components/formatted-prose-markdown";
import { AgentActivity } from "./agent-activity";
import { stockEmailItems,placeEmailItems,selectItems } from "@/lib/gmail/send-flow";
import { collectResults } from "@/lib/turn-results";
import { PlaceCards } from "@/lib/components/inline-map";
import { StockMarket } from "@/lib/components/stock-market";
import { ChatMessage } from "@/components/chat-message";
import { messageBodyMaxWidth, messageLayout } from "@/lib/message-layout";
import { DemoShowcaseGallery } from "@/components/demo-showcase-gallery";
import { InlineComposer } from "@/components/inline-composer";
import { LiquidBackground } from "@/components/liquid-background";
import { OpenUISantaLogo } from "@/components/openui-santa-logo";
import { Toaster, toast } from "sonner";
import { SearchWorkspaceModal } from "@/components/search-workspace-modal";
import {
  useSidebarOpen,
  WorkspaceSidebar,
  type SidebarFilter,
} from "@/components/workspace-sidebar";
import { library } from "@/lib/library";
import { salesReport } from "@/lib/documents/sales-report";
import { reportCsv } from "@/lib/documents/report-csv";
import { documentContextFor, pickDoc, type PendingDoc } from "@/lib/documents/chat-context";
import { addDoc, listDocs, docsReady, getDoc, getVersion as getDocsVersion, isHydrated as isDocsHydrated, removeChat, subscribe as subscribeDocs } from "@/lib/documents/doc-store";
import { Eraser } from "lucide-react";
import { ScoreMailContext, emailScores, type ScoreMail } from "@/components/guitar/share";
import { createRichDraft, editRichDraft, richDraftPreview, type RichDraft } from "@/lib/gmail/rich-draft";
import { openScores, controlScore } from "@/lib/guitar/session";
import { DocTurnScope } from "@/components/documents";
import {
  CONTEXT_EVENT,
  contextLine,
  conversationContext,
  createStaleGuard,
  isResultsProgram,
  parseGithubContextDetail,
  resultsKindOf,
} from "@/lib/conversation-context";
import { buildPlacesCalendarProgram, routeFollowUpText } from "@/lib/follow-up-routing";
import { createParser, parseMessage, type Parser } from "@openuidev/lang-core";
import { deriveLeadIn, splitLeadingProse } from "@/lib/lead-in";
import { ThemeProvider as IntelligentThemeProvider } from "@openuidev/intelligent-ui-library";
import { Renderer, type ActionEvent } from "@openuidev/react-lang";
import {
  ChatProvider,
  fetchLLM,
  ThemeProvider as UiThemeProvider,
  useOpenuiCloudStorage,
  useThread,
  useThreadList,
  vercelAIAdapter,
  vercelAIMessageFormat,
} from "@openuidev/react-ui";

/** Metadata attached to the assistant turn of one run. Never holds email bodies. */
interface AssistantTurnMeta {
  gmailSources?: GmailSource[];
  gmailBatch?: ThreadTurn["gmailBatch"];
}

/** One consent-gated digest batch, held in memory only while the dialog is open. */
type PendingDigest = Extract<DigestResult, { ok: true }> & {
  sources: GmailSource[];
  displayText: string;
  req: DigestRequest;
};

const GMAIL_NOT_CONNECTED_TEXT =
  "Gmail isn't connected. Connect it in Connectors (sidebar), then ask again.";
const GMAIL_EXPIRED_TEXT =
  "Your Gmail connection expired. Reconnect it in Connectors, then ask again.";

const AI_DRAFT_HELPER_TEXT = "Drafted by AI from the selected email — review before sending.";
const SAMPLE_DRAFT_TEXT =
  "This is a sample draft — sending works for drafts created from your Gmail.";
const NO_EXPORT_RESULTS_TEXT = "I couldn't find place results in this chat to export.";
const NO_DRAFT_TO_SEND_TEXT = NO_DRAFT_TEXT;
const NO_EMAIL_TO_REPLY_TEXT =
  "Open the email you want to reply to (from \u201cReceived N emails\u201d), then ask again.";

const AUTOMATED_LABEL: Record<AutomatedReason, string> = {
  no_reply: "no-reply sender",
  one_time_code: "one-time code",
  security_alert: "security alert",
  bulk: "bulk mail",
};

/** Pending Gmail send, held in memory only while the send modal is open. */
type PendingSend = {
  richDraft?: RichDraft;
  preview: GmailSendPreview;
  idempotencyKey: string;
  draft?: { draftId: string; turnId: string; origin: "host" | "generated"; threadId?: string; messageId?: string };
  invitation?: DraftPresentation["invitation"];
  chatId: string | null;
  /** Reason sending is unavailable, shown in the modal. */
  block?: SendBlock | null;
};

/** Keeps a not-yet-ready streaming result mounted (so it can parse) but out of view. */
const HIDDEN_HOST_STYLE: React.CSSProperties = {
  position: "absolute",
  width: 0,
  height: 0,
  overflow: "hidden",
  opacity: 0,
  pointerEvents: "none",
};

function newUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function draftFieldsFrom(params: Record<string, unknown>): DraftFields | null {
  const to = Array.isArray(params.to) ? params.to.filter((a): a is string => typeof a === "string") : null;
  if (!to || typeof params.subject !== "string" || typeof params.body !== "string") return null;
  return {
    to,
    subject: params.subject,
    body: params.body,
    ...(typeof params.tone === "string" ? { tone: params.tone } : {}),
  };
}

/** Finds a chat turn by ID. */
function findTurn(items: InboxItem[], turnId: string): { chatId: string; turn: ThreadTurn } | null {
  for (const item of items) {
    for (const m of item.messages) if (m.id === turnId) return { chatId: item.id, turn: m };
  }
  return null;
}

function draftProgramOf(content: string): string {
  const clean = cleanOpenUIResponse(splitLookupAnnouncement(content).content || content, false);
  return splitLeadingProse(clean).program || clean;
}

function readDraftPresentation(value: unknown): DraftPresentation | undefined {
  if (!value || typeof value !== "object" || !("html" in value) || typeof value.html !== "string") return undefined;
  return value as DraftPresentation;
}

let composerParser: Parser | null = null;

/** Props of the EmailComposerCard in a saved turn's own program (host data, not card events). */
function composerPropsOf(content: string): Record<string, unknown> | null {
  if (!hasComposer(content)) return null;
  const program = draftProgramOf(content);
  try {
    composerParser ??= createParser(library.toJSONSchema(), "root");
    return findComposerProps(composerParser.parse(program).root);
  } catch {
    return null;
  }
}

function senderFirstName(from: { name?: string; email?: string } | undefined): string {
  const name = (from?.name ?? "").trim();
  if (name) return name.split(/\s+/)[0];
  const local = (from?.email ?? "").split("@")[0] ?? "";
  return local || "them";
}

function fromLine(from: { name?: string; email?: string } | undefined): string {
  const name = (from?.name ?? "").trim();
  const email = (from?.email ?? "").trim();
  return name && email ? `${name} <${email}>` : name || email;
}

/** First string argument of the latest DecisionCard/ReviewRankCard call (its title). */
function exportTitle(program: string): string | null {
  const m = /\b(?:DecisionCard|ReviewRankCard)\s*\(\s*("(?:[^"\\]|\\.)*")/.exec(program);
  if (!m) return null;
  try {
    const v = JSON.parse(m[1]) as unknown;
    return typeof v === "string" && v.trim() ? v.trim() : null;
  } catch {
    return null;
  }
}

function noNewMessagesText(lastCheckedAt?: number): string {
  const when =
    typeof lastCheckedAt === "number" && lastCheckedAt > 0
      ? formatShortReceived(new Date(lastCheckedAt).toISOString())
      : "";
  return `No new messages since your last check${when ? ` at ${when}` : ""}.`;
}

const QUICK_EMOJIS = ["👍", "❤️", "😂", "🎉", "🙏", "👀", "🔥", "✅"];
const MORE_EMOJIS = [
  "✨",
  "🚀",
  "💡",
  "👏",
  "🙌",
  "🤯",
  "💯",
  "⭐",
  "🫶",
  "🫡",
  "☕",
  "🍜",
  "🎨",
  "📌",
  "⚡",
  "💙",
];

const OPENUI_LIGHT_THEME_OVERRIDES = {
  intelligentFont:
    '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif',
  intelligentCanvas: "#ffffff",
  intelligentSurface: "#f7f7f5",
  intelligentSurfaceStrong: "#efefec",
  intelligentBorder: "transparent",
  intelligentBorderStrong: "rgba(17, 17, 17, 0.06)",
  intelligentInk: "#111111",
  intelligentMuted: "#6b6b70",
  intelligentRadiusXl: "22px",
  intelligentRadiusLg: "18px",
  intelligentRadiusMd: "14px",
  intelligentRadiusSm: "10px",
};

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class RendererErrorBoundary extends Component<
  { children: React.ReactNode; onReset?: () => void; fallback?:string },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || "Failed to render OpenUI component tree.",
    };
  }

  componentDidUpdate(prevProps: { children: React.ReactNode }) {
    if (prevProps.children !== this.props.children && this.state.hasError) {
      this.setState({ hasError: false, message: "" });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            background: "#f7f7f5",
            borderRadius: 18,
            padding: 16,
            display: "grid",
            gap: 8,
          }}
        >
          <div style={{ fontSize: 14, fontWeight: 600, color: "#991b1b" }}>
            Recovered from malformed stream output
          </div>
          <div style={{ fontSize: 12.5, color: "#6b6b70" }}>
            {this.props.fallback || this.state.message}
          </div>
          <div>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: "" });
                this.props.onReset?.();
              }}
              style={{
                border: "none",
                background: "#111111",
                color: "#ffffff",
                borderRadius: 9999,
                padding: "6px 12px",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Reset View
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}



function channelDisplayName(channel: ChannelType): string {
  if (channel === "imessage") return "Messages";
  if (channel === "whatsapp") return "WhatsApp";
  if (channel === "gmail") return "Gmail";
  if (channel === "telegram") return "Telegram";
  if (channel === "discord") return "Discord";
  return "Slack";
}

function extractTextContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (
          part &&
          typeof part === "object" &&
          "text" in part &&
          typeof (part as { text?: unknown }).text === "string"
        ) {
          return (part as { text: string }).text;
        }
        return "";
      })
      .join("");
  }
  return "";
}

/** Re-exported for compatibility; canonical definition lives in inbox-store. */
export { ASSISTANT_ITEM_ID };

function formatNowTime(): string {
  return new Date().toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

let localTurnSeq = 0;

/**
 * Plain-text assistant reply built without a model call. The content is prose
 * (not OpenUI Lang), so the turn renders through FormattedProseMarkdown with no
 * auto lead-in, and `localOnly` keeps it out of later model context.
 */
function localAssistantTurn(text: string): ThreadTurn {
  localTurnSeq += 1;
  return {
    id: `turn-local-${Date.now()}-${localTurnSeq}`,
    role: "assistant",
    content: text,
    timestamp: formatNowTime(),
    localOnly: true,
  };
}

/**
 * Local assistant turn whose content is an OpenUI Lang program, rendered by
 * the Renderer. The explicit `leadIn` replaces the derived narrative.
 */
function localProgramTurn(program: string, leadIn: string): ThreadTurn {
  return { ...localAssistantTurn(program), leadIn };
}

function localUserTurn(text: string): ThreadTurn {
  localTurnSeq += 1;
  return {
    id: `turn-u-${Date.now()}-${localTurnSeq}`,
    role: "user",
    content: text,
    timestamp: formatNowTime(),
  };
}

/** A new chat item titled from its first prompt (used by sendCommand and local replies). */
function createChatItem(trimmed: string, now: string, messages: ThreadTurn[]): InboxItem {
  const slugBase = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 24);
  return {
    id: `ch-${Date.now()}`,
    slug: slugBase || "new-thread",
    channel: "gmail",
    sender: "OpenUI",
    handleOrEmail: "workspace",
    subject: trimmed.slice(0, 64),
    timestamp: now,
    status: "needs_reply",
    messages,
  };
}

const studioGreeting = "Hi! I'm openUI's Guitar Studio agent. What would you like to call me?";

function ensureStudio(items: InboxItem[]) {
  const item = items.find(i => i.id === GUITAR_ITEM_ID);
  if (item?.messages.length) return items;
  const greeting = localAssistantTurn(studioGreeting);
  if (item) return appendThreadTurn(items, item.id, greeting);
  return addInboxItem(items, {
    id: GUITAR_ITEM_ID, slug: GUITAR_ITEM_ID, channel: "gmail",
    sender: "OpenUI", handleOrEmail: GUITAR_ITEM_ID, subject: "Guitar Studio",
    timestamp: formatNowTime(), status: "needs_reply", messages: [greeting],
  });
}

/** Adds the reserved assistant conversation once; optional first turns. */
function ensureAssistantItem(prev: InboxItem[], firstTurns: ThreadTurn[] = []): InboxItem[] {
  if (prev.some((item) => item.id === ASSISTANT_ITEM_ID)) return prev;
  return addInboxItem(prev, {
    id: ASSISTANT_ITEM_ID,
    slug: "my-assistant",
    channel: "gmail",
    sender: "My Assistant",
    handleOrEmail: "assistant",
    subject: "My Assistant",
    timestamp: formatNowTime(),
    status: "needs_reply",
    messages: firstTurns,
  });
}

/** True when the last turn of the assistant chat asks the user for a name. */
function isAwaitingNameTurn(turn: ThreadTurn | undefined): boolean {
  return Boolean(
    turn &&
    turn.role === "assistant" &&
    turn.localOnly === true &&
    (turn.content === greetingText(null) || turn.content === resetText()),
  );
}

function summarizeActionFormState(
  formState: unknown,
  contextParam: unknown,
): { summaryLine: string; detailBlock: string } {
  const pairs: string[] = [];

  const pushEntry = (key: string, rawVal: unknown) => {
    const cleanKey = key.replace(/^\$/, "").trim();
    const val =
      rawVal &&
        typeof rawVal === "object" &&
        !Array.isArray(rawVal) &&
        "value" in (rawVal as Record<string, unknown>)
        ? (rawVal as { value: unknown }).value
        : rawVal;
    if (
      val === undefined ||
      val === null ||
      (typeof val === "string" && val.trim() === "")
    ) {
      return;
    }
    const formatted =
      typeof val === "string" || typeof val === "number" || typeof val === "boolean"
        ? String(val).trim()
        : JSON.stringify(val);
    if (formatted) {
      pairs.push(`${cleanKey}: ${formatted}`);
    }
  };

  if (formState && typeof formState === "object" && !Array.isArray(formState)) {
    for (const [k, v] of Object.entries(formState as Record<string, unknown>)) {
      if (
        v &&
        typeof v === "object" &&
        !Array.isArray(v) &&
        !("value" in (v as Record<string, unknown>))
      ) {
        for (const [fk, fv] of Object.entries(v as Record<string, unknown>)) {
          pushEntry(fk, fv);
        }
      } else {
        pushEntry(k, v);
      }
    }
  }

  if (contextParam !== undefined && contextParam !== null && contextParam !== "") {
    const ctxText =
      typeof contextParam === "string" ? contextParam : JSON.stringify(contextParam);
    if (ctxText) pairs.push(`context: ${ctxText}`);
  }

  const summaryLine = pairs.slice(0, 6).join(" · ");
  const detailBlock =
    pairs.length > 0 ? `User form & context values:\n${pairs.join("\n")}` : "";
  return { summaryLine, detailBlock };
}

function cleanOpenUIResponse(raw: string, isStreaming: boolean): string {
  let text = raw ?? "";
  if (!text) return "";
  try {
    const parsed = parseMessage(text, { streaming: isStreaming });
    if (typeof parsed?.content === "string") {
      text = parsed.content;
    }
  } catch {
    // Keep partial buffer cleanly while markers stream in
  }
  text = text
    .replace(/^\s*\]\]>openui:[^\r\n]*(?:\r?\n)?/gim, "")
    .replace(/\]\]>openui:[^\s\r\n]*/gi, "")
    .replace(/^\s*openui:content\?[^\r\n]*(?:\r?\n)?/gim, "")
    .trimStart();
  if (isStreaming && /^\s*\]{1,2}>?(?:openui[^\r\n]*)?$/i.test(text)) {
    return "";
  }
  return text;
}

function isOpenUILangProgram(text: string): boolean {
  return /^\s*(?:root\s*=|\$[a-zA-Z_][a-zA-Z0-9_]*\s*=|[a-zA-Z_][a-zA-Z0-9_]*\s*=\s*[A-Z][a-zA-Z0-9_]*\s*\()/m.test(
    text,
  );
}

function isPotentialOpenUIPrefix(text: string): boolean {
  if (!text) return true;
  if (isOpenUILangProgram(text)) return true;
  return /^\s*(?:\/\/|\$|root\b|[a-zA-Z_][a-zA-Z0-9_]*\s*(?:=|$))/m.test(text);
}

const lookupAnnouncement = /^(?:let me |i(?:['’]ll| will) )(?:look|search|check|gather|find|fetch|retrieve)\b|^looking up\b/i;

function splitLookupAnnouncement(text: string) {
  const clean = text.trimStart();
  const lineEnd = clean.indexOf("\n");
  const firstLine = lineEnd === -1 ? clean : clean.slice(0, lineEnd);
  if (!lookupAnnouncement.test(firstLine)) return { announcement: "", content: text };
  const sentenceEnd = /[.!?](?:\s|$)/.exec(firstLine);
  const end = sentenceEnd ? sentenceEnd.index + 1 : firstLine.length;
  return { announcement: clean.slice(0, end), content: clean.slice(end).trimStart() };
}

let leadInParser: Parser | null = null;

/**
 * Lead-in above a generated card (Requirement 16.3): the model's leading
 * prose, else a line built from the card's parsed props, else none.
 */
function deriveLeadInNarrative(content: string): string | null {
  const clean = cleanOpenUIResponse(content, false);
  if (!isOpenUILangProgram(clean)) return null;
  leadInParser ??= createParser(library.toJSONSchema(), "root");
  return deriveLeadIn(clean, leadInParser);
}

/** Footer row of a Gmail digest turn: the sources popover and its continuation control. */
function GmailSourcesFooter({
  turn,
  isLatestDigest,
  disabled,
  onOpen,
  onNext,
}: {
  turn: ThreadTurn;
  isLatestDigest: boolean;
  disabled: boolean;
  onOpen: (target: { sources: GmailSource[]; index: number }) => void;
  onNext: (req: DigestRequest, displayText: string) => unknown;
}) {
  const sources = turn.gmailSources ?? [];
  if (sources.length === 0) return null;
  const n = sources.length;
  const batch = turn.gmailBatch;
  const label = batch?.kind === "new" ? `${n} new ${n === 1 ? "message" : "messages"}` : undefined;
  let next: { text: string; req: DigestRequest; display: string } | null = null;
  if (batch && isLatestDigest) {
    if (batch.kind === "new" && batch.remaining > 0) {
      next = { text: `Next 5 · ${batch.remaining} remaining`, req: { mode: "continue" }, display: "Show the next emails" };
    } else if ((batch.kind === "latest" || batch.kind === "older") && batch.nextPageToken) {
      next = { text: "Load 5 older", req: { mode: "older", pageToken: batch.nextPageToken }, display: "Show older emails" };
    } else if (batch.kind === "unread" && batch.nextPageToken) {
      next = { text: "Next 5 unread", req: { mode: "unread", pageToken: batch.nextPageToken }, display: "Show more unread emails" };
    }
  }
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
      <GmailSourcesPopover
        sources={sources}
        onOpen={(_source, index) => {
          if (index >= 0 && index < sources.length) onOpen({ sources, index });
        }}
        label={label}
      />
      {next && (
        <button
          type="button"
          disabled={disabled}
          aria-disabled={disabled}
          onClick={() => {
            if (next) void onNext(next.req, next.display);
          }}
          style={{
            display: "inline-flex",
            alignItems: "center",
            border: "none",
            background: "transparent",
            color: "var(--oui-muted)",
            fontSize: 12.5,
            fontWeight: 550,
            padding: "4px 8px",
            borderRadius: 9999,
            lineHeight: 1.3,
            cursor: disabled ? "not-allowed" : "pointer",
            opacity: disabled ? 0.55 : 1,
          }}
        >
          {next.text}
        </button>
      )}
    </div>
  );
}

function OpenUIResponseBody({
  response,
  isStreaming,
  onAction,
  onReset,
  onVisualReadyChange,
}: {
  response: string;
  isStreaming: boolean;
  onAction: (ev: ActionEvent) => void;
  onReset?: () => void;
  onVisualReadyChange?: (ready: boolean) => void;
}) {
  const [hasParsedRoot, setHasParsedRoot] = useState(false);

  const cleanText = useMemo(
    () => cleanOpenUIResponse(response, isStreaming),
    [response, isStreaming],
  );

  const looksLikeOpenUILang = useMemo(
    () => isOpenUILangProgram(cleanText),
    [cleanText],
  );

  // Leading prose is shown once, as the lead-in bubble, not inside the card.
  const rendererText = useMemo(
    () => (looksLikeOpenUILang ? splitLeadingProse(cleanText).program : cleanText),
    [looksLikeOpenUILang, cleanText],
  );

  const inOpenUIMode = useMemo(() => {
    if (looksLikeOpenUILang) return true;
    if (isStreaming && isPotentialOpenUIPrefix(cleanText)) return true;
    return false;
  }, [looksLikeOpenUILang, isStreaming, cleanText]);

  const isProseReady = !inOpenUIMode && (cleanText.length >= 16 || !isStreaming);
  const isVisualReady = inOpenUIMode
    ? hasParsedRoot || (!isStreaming && !looksLikeOpenUILang && cleanText.length > 0)
    : isProseReady;

  useEffect(() => {
    onVisualReadyChange?.(isVisualReady);
  }, [isVisualReady, onVisualReadyChange]);

  useEffect(() => {
    if (!response) {
      setHasParsedRoot(false);
    }
  }, [response]);

  if (!inOpenUIMode) {
    if (!cleanText) return null;
    return <FormattedProseMarkdown text={cleanText} />;
  }

  return (
    <IntelligentThemeProvider
      mode="light"
      lightTheme={OPENUI_LIGHT_THEME_OVERRIDES}
    >
      <RendererErrorBoundary onReset={onReset} fallback={rendererText}>
        <Renderer
          library={library}
          response={rendererText || response}
          isStreaming={isStreaming}
          onAction={onAction}
          onParseResult={(result) => {
            setHasParsedRoot(Boolean(result?.root));
          }}
        />
      </RendererErrorBoundary>
    </IntelligentThemeProvider>
  );
}

function OpenUIWorkspace({
  selectedModel,
  onModelChange,
  initialChat,
  initialSearch = false,
}: {
  selectedModel: string;
  onModelChange: (model: string) => void;
  initialChat?: string;
  initialSearch?: boolean;
}) {
  const router = useRouter();
  const {
    messages,
    isRunning,
    threadError,
    processMessage,
    cancelMessage,
  } = useThread();
  const { switchToNewThread } = useThreadList();
  // Assistant name saved in this browser (Requirement 14.7).
  const assistant = useAssistantName();
  const assistantName = assistant.name;
  const setAssistantName = assistant.setName;
  const resetAssistantName = assistant.resetName;
  const assistantLabel = assistantName ?? "My Assistant";

  const [items, setItems] = useState<InboxItem[]>(SEEDED_INBOX_ITEMS);
  const [selectedId, setSelectedId] = useState<string | null>(initialChat ?? null);
  const [resolvingInitialChat, setResolvingInitialChat] = useState<boolean>(Boolean(initialChat));
  const [sidebarFilter, setSidebarFilter] = useState<SidebarFilter>("all");
  const [showArchived, setShowArchived] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useSidebarOpen();
  const [searchOpen, setSearchOpen] = useState(false);
  const [commandInput, setCommandInput] = useState("");

  const [liveTargetId, setLiveTargetId] = useState<string | null>(null);
  const [showScrollBtn, setShowScrollBtn] = useState(false);

  const [openPickerTurnId, setOpenPickerTurnId] = useState<string | null>(null);
  const [emojiSearch, setEmojiSearch] = useState("");
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);
  const [mapState, setMapState] = useState<{
    open: boolean;
    location: string;
    places: MapPlacePin[];
    activePlaceName: string | null;
  }>({
    open: false,
    location: "",
    places: [],
    activePlaceName: null,
  });

  const commandInputRef = useRef<HTMLTextAreaElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const autoFollowRef = useRef(true);
  const wasRunningRef = useRef(false);
  const liveAssistantSnapRef = useRef("");
  const [run,setRun]=useState({request:"",start:0,previous:""});
  const [streamingCardReady, setStreamingCardReady] = useState(false);

  const showToast = useCallback((msg: string) => {
    toast(msg);
  }, []);

  // Gmail data is held in the hook's memory only (never in `items` or
  // localStorage). Live threads are not listed in the sidebar; Gmail is used
  // contextually from conversations (Requirement 13).
  const gmail = useGmail();
  const checkDigest = gmail.checkDigest;
  const gmailState = gmail.status?.state ?? null;
  const gmailAccountEmail =
    gmail.status?.state === "connected" && typeof gmail.status.email === "string" ? gmail.status.email : "";
  const gmailCanSend = gmail.status?.state === "connected" && gmail.status.canSend === true;
  const [digestBusy, setDigestBusy] = useState(false);
  const digestBusyRef = useRef(false);
  // Message bodies live here only while the share dialog is open (memory only).
  const [shareRequest, setShareRequest] = useState<PendingDigest | null>(null);
  // Source email opened from a "Received N emails" popover (metadata only).
  const [drawer, setDrawer] = useState<{ sources: GmailSource[]; index: number } | null>(null);
  // Pull request opened from a GitHub component (display only, never sent to the AI).
  const [githubPr, setGithubPr] = useState<GithubPrTarget | null>(null);
  // Metadata to attach to the assistant turn produced by the current run.
  const pendingTurnMetaRef = useRef<{ targetId: string; meta: AssistantTurnMeta } | null>(null);
  // One submission per user action (Requirement 18.2): rejects a second
  // identical submit that arrives before state (input, isRunning) catches up.
  const submitGuardRef = useRef(createSubmitGuard());
  // True from the moment sendCommand starts until processMessage returns;
  // isRunning lags behind by a render and docsReady() can await first.
  const sendingRef = useRef(false);
  // The assistant turn id for the current run, fixed when the run starts so
  // the streamed reply keeps one identity from first token to saved turn.
  const liveTurnIdRef = useRef<string | null>(null);
  // Same id for render: the streaming turn and the saved turn share one React key.
  const [liveTurnId, setLiveTurnId] = useState<string | null>(null);

  // Draft / send / export state (Requirements 16.10–16.14). Memory only: the
  // original email is never stored; only the draft card program is persisted.
  const draftSessionRef = useRef<DraftSessionState>(emptyDraftSession());
  const draftPresentationRef = useRef(new Map<string, DraftPresentation>());
  const [draftGuard] = useState(createChatGuard);
  // Chat the user is looking at; async draft results for another chat are dropped.
  const activeChatIdRef = useRef<string | null>(null);
  // One stale-result guard per async writer (Requirement 17.12): a result is
  // applied only in the chat it started in and only if no newer request of
  // the same kind started.
  // Callers pass `activeChatIdRef.current` to the returned `stale` check.
  const [guards] = useState(() => ({
    digest: createStaleGuard(),
    reply: createStaleGuard(),
    exportBuild: createStaleGuard(),
    calendar: createStaleGuard(),
    chat: createStaleGuard(),
  }));
  const [draftNotice, setDraftNotice] = useState<DrawerDraftNotice | null>(null);
  const pendingConfirmRef = useRef<((ok: boolean) => void) | null>(null);
  const [draftConsent, setDraftConsent] = useState<GmailSource | null>(null);
  const pendingConsentRef = useRef<((ok: boolean) => void) | null>(null);
  const [pendingSend, setPendingSend] = useState<PendingSend | null>(null);
  const [sendBusy, setSendBusy] = useState(false);
  const sendBusyRef = useRef(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const itemsRef = useRef<InboxItem[]>(items);
  const drawerOpenRef = useRef(false);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  useEffect(() => {
    drawerOpenRef.current = drawer !== null;
  }, [drawer]);
  const GMAIL_SEEN_STORAGE_KEY = "smart-inbox:gmail-seen-ids:v1";

  const readSeenGmailIds = useCallback((account: string): Set<string> | null => {
    try {
      const raw = window.localStorage.getItem(GMAIL_SEEN_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Record<string, string[]>;
      const list = parsed?.[account];
      return Array.isArray(list) ? new Set(list) : null;
    } catch {
      return null;
    }
  }, []);

  const writeSeenGmailIds = useCallback((account: string, ids: Set<string>) => {
    try {
      const raw = window.localStorage.getItem(GMAIL_SEEN_STORAGE_KEY);
      const parsed = raw ? (JSON.parse(raw) as Record<string, string[]>) : {};
      parsed[account] = Array.from(ids).slice(-100);
      window.localStorage.setItem(GMAIL_SEEN_STORAGE_KEY, JSON.stringify(parsed));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const appendEmailEventTurn = useCallback(
    (event: NonNullable<ThreadTurn["emailEvent"]>) => {
      const turn: ThreadTurn = {
        id: `turn-mail-${event.messageId}`,
        role: "assistant",
        content: event.subject,
        timestamp: formatNowTime(),
        localOnly: true,
        emailEvent: event,
        gmailSources: [
          {
            threadId: event.threadId,
            messageId: event.messageId,
            from: event.fromName || event.fromEmail,
            subject: event.subject,
            date: event.receivedAt,
          },
        ],
      };
      setItems((prev) => {
        const withAssistant = ensureAssistantItem(prev);
        return appendThreadTurn(withAssistant, ASSISTANT_ITEM_ID, turn);
      });
    },
    [],
  );

  // Poll Gmail for newly arrived inbox messages and show inline receipts in My Assistant.
  useEffect(() => {
    if (gmailState !== "connected" || !gmailAccountEmail) return;
    let cancelled = false;
    let checking = false;

    const checkInbox = async () => {
      if (cancelled || checking || document.visibilityState === "hidden") return;
      checking = true;
      try {
        const res = await fetch("/api/gmail/messages?q=in:inbox&limit=10", { cache: "no-store" });
        if (!res.ok || cancelled) return;
        const body = (await res.json().catch(() => null)) as { messages?: unknown } | null;
        const messages = Array.isArray(body?.messages) ? (body.messages as MessageSummary[]) : [];
        if (messages.length === 0) return;

        const existingSeen = readSeenGmailIds(gmailAccountEmail);
        if (existingSeen === null) {
          // Baseline seed silently on first run so old emails never flood the chat.
          const seeded = new Set(messages.map((m) => m.id).filter(Boolean));
          writeSeenGmailIds(gmailAccountEmail, seeded);
          return;
        }

        const fresh = messages.filter((m) => m.id && !existingSeen.has(m.id)).reverse();
        if (fresh.length === 0) return;

        for (const m of fresh) existingSeen.add(m.id);
        writeSeenGmailIds(gmailAccountEmail, existingSeen);

        fresh.forEach((m, idx) => {
          const when = m.date ? formatShortReceived(m.date) : formatNowTime();
          appendEmailEventTurn({
            kind: "received",
            messageId: m.id,
            threadId: m.threadId || m.id,
            subject: m.subject || "(no subject)",
            fromName: m.from?.name?.trim() || "",
            fromEmail: m.from?.email?.trim() || "",
            snippet: cleanSnippet(m.snippet ?? ""),
            receivedAt: m.date || new Date().toISOString(),
            showDivider: idx === 0,
          });
          if (idx === fresh.length - 1) {
            showToast(`New email: ${m.subject || m.from?.name || "Inbox"} (${when})`);
          }
        });
      } catch {
        // Ignore transient network errors
      } finally {
        checking = false;
      }
    };

    const initialTimer = window.setTimeout(() => void checkInbox(), 2500);
    const interval = window.setInterval(() => void checkInbox(), 45000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void checkInbox();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [gmailState, gmailAccountEmail, readSeenGmailIds, writeSeenGmailIds, appendEmailEventTurn, showToast]);

  // Sent drafts restored from storage keep their Send locked.
  useEffect(() => {
    for (const item of items) {
      for (const m of item.messages) if (m.gmailDraft?.sent) markDraftSentInStore(m.gmailDraft.draftId);
    }
  }, [items]);



  const didApplyInitialRouteRef = useRef(false);
  const assistantNameRef = useRef(assistantName);
  useEffect(() => {
    assistantNameRef.current = assistantName;
  }, [assistantName]);

  useEffect(() => {
    const loaded = loadInboxItems();
    // One-time, reversible sidebar cleanup: archives (never deletes) clutter.
    let nextItems = loaded;
    try {
      const result = runSidebarCleanupOnce(loaded, window.localStorage, {
        titles: SIDEBAR_CLEANUP_TITLES,
        curatedIds: CURATED_SAMPLE_IDS,
      });
      nextItems = result.changed ? saveInboxItems(result.items) : result.items;
    } catch {
      // Storage unavailable: show items as stored, retry on the next load.
      nextItems = loaded;
    }

    // One-time clear of stale My Assistant turns requested by the user.
    try {
      const clearKey = "smart-inbox:assistant-cleared:v1";
      if (!window.localStorage.getItem(clearKey)) {
        const hasAssistant = nextItems.some((i) => i.id === ASSISTANT_ITEM_ID);
        if (hasAssistant) {
          nextItems = saveInboxItems(
            nextItems.map((item) =>
              item.id === ASSISTANT_ITEM_ID ? { ...item, messages: [] } : item,
            ),
          );
        }
        window.localStorage.setItem(clearKey, "1");
      }
    } catch {
      // Ignore storage errors
    }

    if (!didApplyInitialRouteRef.current) {
      const params = new URLSearchParams(window.location.search);
      const chatParam = initialChat ?? params.get("chat")?.trim() ?? "";
      const searchParam =
        initialSearch || params.get("search") === "1" || params.get("search") === "true";
      const waitingForAssistant = chatParam === ASSISTANT_ITEM_ID && !assistant.ready;

      if (!waitingForAssistant) {
        didApplyInitialRouteRef.current = true;
        if (chatParam) {
          if (chatParam === GUITAR_ITEM_ID) {
            nextItems = ensureStudio(nextItems);
            setSelectedId(GUITAR_ITEM_ID);
          } else if (chatParam === ASSISTANT_ITEM_ID) {
            const existing = nextItems.find((i) => i.id === ASSISTANT_ITEM_ID);
            if (!assistantNameRef.current && (!existing || existing.messages.length === 0)) {
              const greeting = localAssistantTurn(greetingText(null));
              if (!existing) {
                nextItems = ensureAssistantItem(nextItems, [greeting]);
              } else {
                nextItems = appendThreadTurn(nextItems, ASSISTANT_ITEM_ID, greeting);
              }
            } else if (!existing) {
              nextItems = ensureAssistantItem(nextItems);
            }
            setSelectedId(ASSISTANT_ITEM_ID);
          } else if (nextItems.some((i) => i.id === chatParam)) {
            setSelectedId(chatParam);
          } else {
            setSelectedId(null);
          }
        }

        if (searchParam) {
          setSearchOpen(true);
        }

        if (params.has("chat") || params.has("search")) {
          params.delete("chat");
          params.delete("search");
          const qs = params.toString();
          window.history.replaceState(
            null,
            "",
            window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash,
          );
        }
        setResolvingInitialChat(false);
      }
    }

    setItems(nextItems);
  }, [initialChat, initialSearch, assistant.ready]);

  useEffect(() => {
    const onOpenMap = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          location?: string;
          places?: MapPlacePin[];
          focusName?: string | null;
          autoOpen?: boolean;
          forceOpen?: boolean;
        }>
      ).detail;
      const incomingPlaces = detail?.places ?? [];
      if (!incomingPlaces.length) {
        setMapState({
          open: false,
          location: "",
          places: [],
          activePlaceName: null,
        });
        return;
      }

      const hasCoordinates = incomingPlaces.some(
        (p) =>
          typeof p.lat === "number" &&
          Number.isFinite(p.lat) &&
          typeof p.lng === "number" &&
          Number.isFinite(p.lng),
      );

      if (!hasCoordinates && !detail?.forceOpen) {
        setMapState({
          open: false,
          location: "",
          places: [],
          activePlaceName: null,
        });
        return;
      }

      setMapState((prev) => ({
        open: Boolean(detail?.forceOpen),
        location: detail.location ?? prev.location,
        places: incomingPlaces,
        activePlaceName: detail.focusName ?? prev.activePlaceName,
      }));
    };

    const onCloseMap = () => {
      setMapState({
        open: false,
        location: "",
        places: [],
        activePlaceName: null,
      });
    };

    window.addEventListener("smart-inbox:open-map", onOpenMap);
    window.addEventListener("smart-inbox:close-map", onCloseMap);
    return () => {
      window.removeEventListener("smart-inbox:open-map", onOpenMap);
      window.removeEventListener("smart-inbox:close-map", onCloseMap);
    };
  }, []);

  // Rendered components (e.g. GmailSearch rows) open a source email in the drawer.
  useEffect(() => {
    const onOpenSource = (event: Event) => {
      const detail = (event as CustomEvent<{ kind?: string; sources?: unknown; index?: unknown }>).detail;
      if (!detail || detail.kind !== "gmail" || !Array.isArray(detail.sources)) return;
      const sources = detail.sources.filter(
        (s): s is GmailSource =>
          Boolean(s) &&
          typeof (s as GmailSource).threadId === "string" &&
          typeof (s as GmailSource).from === "string" &&
          typeof (s as GmailSource).subject === "string" &&
          typeof (s as GmailSource).date === "string",
      );
      const index = typeof detail.index === "number" ? detail.index : -1;
      if (sources.length !== detail.sources.length) return;
      if (Number.isInteger(index) && index >= 0 && index < sources.length) setDrawer({ sources, index });
    };
    window.addEventListener("smart-inbox:open-source", onOpenSource);
    return () => window.removeEventListener("smart-inbox:open-source", onOpenSource);
  }, []);

  // GitHub components (e.g. GithubPullRequests rows) open a PR in its own drawer.
  useEffect(() => {
    const onOpenPr = (event: Event) => {
      const detail = (event as CustomEvent<{ kind?: string; owner?: unknown; repo?: unknown; number?: unknown }>).detail;
      if (!detail || detail.kind !== "github-pr") return;
      const { owner, repo, number } = detail;
      const part = /^[A-Za-z0-9_.-]{1,100}$/;
      if (typeof owner !== "string" || typeof repo !== "string" || !part.test(owner) || !part.test(repo)) return;
      if (typeof number !== "number" || !Number.isInteger(number) || number < 1) return;
      setGithubPr({ owner, repo, number });
      conversationContext.dispatch(activeChatIdRef.current, { type: "githubPr", pr: { owner, repo, number } });
    };
    window.addEventListener("smart-inbox:open-source", onOpenPr);
    return () => window.removeEventListener("smart-inbox:open-source", onOpenPr);
  }, []);

  // GitHub components report their resolved filters as conversation context.
  // The turn index keeps a remounted older turn from overwriting newer filters.
  useEffect(() => {
    const onContext = (event: Event) => {
      const detail = parseGithubContextDetail((event as CustomEvent<unknown>).detail);
      if (!detail) return;
      const item = itemsRef.current.find((i) => i.id === detail.chatId);
      const turnIndex = item ? item.messages.findIndex((m) => m.id === detail.turnId) : -1;
      if (turnIndex < 0) return;
      conversationContext.dispatch(detail.chatId, {
        type: "github",
        filters: detail.filters,
        turnIndex,
        onlyPr: detail.onlyPr ?? null,
      });
    };
    window.addEventListener(CONTEXT_EVENT, onContext);
    return () => window.removeEventListener(CONTEXT_EVENT, onContext);
  }, []);

  useEffect(() => {
    if (!openPickerTurnId) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest("[data-emoji-popover-root='true']")) {
        setOpenPickerTurnId(null);
        setEmojiSearch("");
      }
    };
    window.addEventListener("mousedown", onDocClick);
    return () => window.removeEventListener("mousedown", onDocClick);
  }, [openPickerTurnId]);

  // The assistant conversation stays in `items` (persisted, selectable) but is
  // opened from its own sidebar entry, so it is not listed with normal chats.
  const sidebarItems = useMemo(
    () => items.filter((item) => item.id !== ASSISTANT_ITEM_ID && item.id !== GUITAR_ITEM_ID),
    [items],
  );

  // Archived chats are hidden by default (reversible; nothing is deleted).
  const visibleSidebarItems = useMemo(
    () => sidebarItems.filter((item) => item.status !== "archived"),
    [sidebarItems],
  );

  const filteredItems = useMemo(() => {
    const base = showArchived ? sidebarItems : visibleSidebarItems;
    if (sidebarFilter === "starred") {
      return base.filter((item) => item.messages.some((m) => m.starred));
    }
    return base;
  }, [sidebarItems, visibleSidebarItems, showArchived, sidebarFilter]);

  const activeItem = useMemo(() => {
    if (!selectedId) return null;
    return items.find((i) => i.id === selectedId) ?? null;
  }, [items, selectedId]);
  const activeChatId = activeItem?.id ?? null;
  useEffect(() => {
    activeChatIdRef.current = activeChatId;
  }, [activeChatId]);

  // Opening an email in the drawer selects it (IDs and subject only).
  const drawerSource = drawer ? drawer.sources[drawer.index] : null;
  useEffect(() => {
    if (!drawerSource) return;
    conversationContext.dispatch(activeChatIdRef.current, {
      type: "gmail",
      messageId: drawerSource.messageId,
      threadId: drawerSource.threadId,
      subject: drawerSource.subject,
    });
  }, [drawerSource]);

  // The chat's latest DecisionCard/ReviewRankCard turn is its selected
  // results; its latest CalendarPlan turn is its calendar plan.
  useEffect(() => {
    if (!activeItem) return;
    let results: { turnId: string; kind: ReturnType<typeof resultsKindOf> } | null = null;
    let calendarTurnId: string | null = null;
    for (let i = activeItem.messages.length - 1; i >= 0 && (!results || !calendarTurnId); i--) {
      const t = activeItem.messages[i];
      if (t.role !== "assistant") continue;
      if (!results && t.places?.length) results={turnId:t.id,kind:"places"};
      if (!results && isResultsProgram(t.content)) results = { turnId: t.id, kind: resultsKindOf(t.content) };
      if (!calendarTurnId && /\bCalendarPlan\s*\(/.test(t.content)) calendarTurnId = t.id;
    }
    if (results) conversationContext.dispatch(activeItem.id, { type: "results", ...results });
    if (calendarTurnId) conversationContext.dispatch(activeItem.id, { type: "calendar", turnId: calendarTurnId });
  }, [activeItem]);

  /**
   * Read ONLY the assistant output generated AFTER the latest user message for the
   * active run. Kept active until liveTargetId is cleared after appendThreadTurn so
   * streaming text never flickers away on completion.
   */
  const turnMessages = useMemo(()=>{
    const latest = messages.findLast(m=>m.role==="user");
    return liveTargetId && latest && latest.id!==run.previous ? messages : [];
  },[messages,liveTargetId,run.previous]);
  const results = useMemo(()=>collectResults(turnMessages,run.request),[turnMessages,run.request]);
  const streamingAssistantText = useMemo(() => {
    const messages=turnMessages;
    if (!liveTargetId) return "";
    let lastUserIdx = -1;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "user") {
        lastUserIdx = i;
        break;
      }
    }
    const tail = lastUserIdx >= 0 ? messages.slice(lastUserIdx + 1) : [];
    for (let i = tail.length - 1; i >= 0; i--) {
      if (tail[i].role === "assistant") {
        const text = extractTextContent(tail[i].content).trim();
        if (text) return text;
      }
    }
    return "";
  }, [turnMessages, liveTargetId]);

  const structured = results.stocks || results.places;
  const liveResponse = splitLookupAnnouncement(cleanOpenUIResponse(streamingAssistantText,true)).content;
  const isStreamingActiveItem = Boolean(
    liveTargetId && activeItem && liveTargetId === activeItem.id && liveTurnId,
  );
  const streamingLeadIn = useMemo(
    () => (streamingCardReady ? deriveLeadInNarrative(streamingAssistantText) : null),
    [streamingCardReady, streamingAssistantText],
  );

  useEffect(() => {
    if (!liveTargetId || !liveResponse) return;
    // Keep the last complete program if a later assistant step contains only prose.
    if (isOpenUILangProgram(liveResponse)) {
      leadInParser ??= createParser(library.toJSONSchema(),"root");
      try {
        if (leadInParser.parse(splitLeadingProse(liveResponse).program).root) liveAssistantSnapRef.current=liveResponse;
      } catch { /* incomplete stream */ }
    } else if (!isOpenUILangProgram(liveAssistantSnapRef.current)) liveAssistantSnapRef.current=liveResponse;
  },[liveTargetId,liveResponse]);

  useEffect(() => {
    const justFinished = wasRunningRef.current && !isRunning;
    wasRunningRef.current = isRunning;
    if (justFinished && liveTargetId) {
      const rawFinalText = liveAssistantSnapRef.current || streamingAssistantText;
      const cleaned = cleanOpenUIResponse(rawFinalText, false) || rawFinalText;
      const {content: answer} = splitLookupAnnouncement(cleaned);
      const finalText = structured && !hasComposer(answer)
        ? splitLeadingProse(answer).prose.split(/^\s*\|/m)[0].trim()
        : answer;
      const activity = results.steps.length ? {steps:results.steps,elapsed:Date.now()-run.start} : undefined;
      // Consume this run's metadata whether or not the run produced output.
      const pending = pendingTurnMetaRef.current;
      pendingTurnMetaRef.current = null;
      const meta = pending && pending.targetId === liveTargetId ? pending.meta : undefined;
      // The id fixed when this run started; appendThreadTurn is idempotent by id,
      // so a re-run of this effect can't save the reply twice.
      const id = liveTurnIdRef.current ?? `turn-a-${newUuid()}`;
      liveTurnIdRef.current = null;
      if (finalText || structured || activity) {
        setItems((prev) =>
          appendThreadTurn(prev, liveTargetId, {
            id,
            role: "assistant",
            content: finalText,
            timestamp: formatNowTime(),
            activity, stocks:results.stocks, places:results.places,
            ...(meta?.gmailSources?.length ? { gmailSources: meta.gmailSources } : {}),
            ...(meta?.gmailSources?.length && meta.gmailBatch ? { gmailBatch: meta.gmailBatch } : {}),
          }),
        );
      }
      liveAssistantSnapRef.current = "";
      setStreamingCardReady(false);
      setLiveTargetId(null);
      setLiveTurnId(null);
    }
  }, [isRunning, liveTargetId, results, structured, run.start, streamingAssistantText]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (!activeItem) {
      el.scrollTop = 0;
      autoFollowRef.current = true;
      setShowScrollBtn(false);
      return;
    }
    if (!autoFollowRef.current) return;
    const raf = window.requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeItem, activeItem?.messages.length, streamingAssistantText, streamingCardReady, isRunning]);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    autoFollowRef.current = distanceFromBottom < 90;
    setShowScrollBtn(distanceFromBottom > 120);
  }, []);

  const resetThreadContext = useCallback(() => {
    if (isRunning) cancelMessage();
    liveAssistantSnapRef.current = "";
    pendingTurnMetaRef.current = null;
    liveTurnIdRef.current = null;
    setLiveTurnId(null);
    setDrawer(null);
    setGithubPr(null);
    setLiveTargetId(null);
    setMapState({
      open: false,
      location: "",
      places: [],
      activePlaceName: null,
    });
    switchToNewThread();
  }, [isRunning, cancelMessage, switchToNewThread]);

  // Opens the reserved assistant conversation, creating it once on first use.
  // Both paths start a fresh OpenUI Cloud thread via resetThreadContext, the
  // same as selecting a sidebar row or creating a new chat.
  // With no saved name and no turns, it shows one local greeting (no AI call).
  // The greeting is added here, in the click handler, rather than in an effect;
  // the updaters check for existing turns so a double invoke adds it once.
  const openAssistant = useCallback(() => {
    const existing = items.find((item) => item.id === ASSISTANT_ITEM_ID);
    if (!existing || selectedId !== ASSISTANT_ITEM_ID) {
      resetThreadContext();
    }
    if (!assistantName) {
      const greeting = localAssistantTurn(greetingText(null));
      setItems((prev) => {
        const item = prev.find((i) => i.id === ASSISTANT_ITEM_ID);
        if (!item) return ensureAssistantItem(prev, [greeting]);
        if (item.messages.length > 0) return prev;
        return appendThreadTurn(prev, ASSISTANT_ITEM_ID, greeting);
      });
    } else if (!existing) {
      setItems((prev) => ensureAssistantItem(prev));
    }
    setSelectedId(ASSISTANT_ITEM_ID);
  }, [items, selectedId, resetThreadContext, assistantName]);

  // Handles "rename yourself to X" / "reset your name" (and a bare name reply
  // to the greeting) locally. Returns true when the message was consumed.
  const handleNameIntent = useCallback(
    (text: string): boolean => {
      if (activeItem?.id === GUITAR_ITEM_ID) {
        const last = activeItem.messages.at(-1);
        const intent = parseNameIntent(text, {awaitingName: last?.localOnly === true && last.content === studioGreeting});
        if (!intent) return false;
        const sender = intent.kind === "set" ? intent.name : "OpenUI";
        const reply = intent.kind === "set"
          ? "Call me " + sender + ". Upload a tab PDF or paste a screenshot to start playing."
          : studioGreeting;
        const turns = [localUserTurn(text),localAssistantTurn(reply)];
        setItems(prev => turns.reduce((items,turn) => appendThreadTurn(items,GUITAR_ITEM_ID,turn),
          prev.map(i => i.id === GUITAR_ITEM_ID ? {...i,sender} : i)));
        setCommandInput("");
        return true;
      }
      const inAssistant = activeItem?.id === ASSISTANT_ITEM_ID;
      const awaitingName =
        inAssistant && !assistantName && isAwaitingNameTurn(activeItem?.messages.at(-1));
      const intent = parseNameIntent(text, { awaitingName });
      if (!intent) return false;

      const reply =
        intent.kind === "set" ? confirmText(intent.name) : resetText();
      if (intent.kind === "set") setAssistantName(intent.name);
      else resetAssistantName();

      const turns = [localUserTurn(text.trim()), localAssistantTurn(reply)];
      autoFollowRef.current = true;
      if (activeItem) {
        setItems((prev) =>
          turns.reduce((acc, turn) => appendThreadTurn(acc, activeItem.id, turn), prev),
        );
      } else {
        // From the home composer, the exchange goes into the assistant chat.
        resetThreadContext();
        setItems((prev) => {
          const withItem = ensureAssistantItem(prev);
          return turns.reduce(
            (acc, turn) => appendThreadTurn(acc, ASSISTANT_ITEM_ID, turn),
            withItem,
          );
        });
        setSelectedId(ASSISTANT_ITEM_ID);
      }
      setCommandInput("");
      return true;
    },
    [activeItem, assistantName, setAssistantName, resetAssistantName, resetThreadContext],
  );

  const selectNextInList = useCallback(
    (direction: 1 | -1) => {
      if (filteredItems.length === 0) return;
      const idx = filteredItems.findIndex((i) => i.id === activeItem?.id);
      const nextIdx =
        idx === -1
          ? 0
          : (idx + direction + filteredItems.length) % filteredItems.length;
      resetThreadContext();
      setSelectedId(filteredItems[nextIdx].id);
    },
    [filteredItems, activeItem, resetThreadContext],
  );

  const handleArchiveActive = useCallback(() => {
    if (!activeItem) return;
    // Live Gmail data is never archived locally and never shows an archive toast.
    if (itemSource(activeItem) === "gmail") return;
    const remaining = filteredItems.filter((i) => i.id !== activeItem.id);
    setItems((prev) => markItemArchived(prev, activeItem.id));
    // Uploaded documents live only as long as their chat.
    removeChat(activeItem.id);
    conversationContext.clear(activeItem.id);
    resetThreadContext();
    setSelectedId(remaining.length > 0 ? remaining[0].id : null);
    showToast(`Archived chat #${activeItem.slug}`);
  }, [activeItem, filteredItems, resetThreadContext, showToast]);

  const handleUnarchive = useCallback(
    (item: InboxItem) => {
      setItems((prev) => markItemUnarchived(prev, item.id));
      showToast(`Unarchived chat #${item.slug}`);
    },
    [showToast],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && searchOpen) {
        e.preventDefault();
        setSearchOpen(false);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((v) => !v);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        commandInputRef.current?.focus();
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase();
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        searchOpen ||
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        tag === "BUTTON" ||
        tag === "IFRAME" ||
        target?.isContentEditable ||
        Boolean(target?.closest(".oui-renderer-host, [role='dialog']"))
      ) {
        return;
      }
      if (e.key.toLowerCase() === "j") {
        e.preventDefault();
        selectNextInList(1);
      } else if (e.key.toLowerCase() === "k") {
        e.preventDefault();
        selectNextInList(-1);
      } else if (e.key.toLowerCase() === "e") {
        e.preventDefault();
        handleArchiveActive();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectNextInList, handleArchiveActive, searchOpen]);

  const sendCommand = useCallback(
    async (
      promptText: string,
      forceNewChannel = false,
      extraModelContext?: string,
      attachments?: ThreadAttachment[],
      turnMeta?: AssistantTurnMeta,
      documents?: PendingDoc[],
    ) => {
      const trimmed = promptText.trim();
      // sendingRef covers the gap before isRunning flips (and the docsReady() wait).
      if (!trimmed || isRunning || sendingRef.current) return;
      sendingRef.current = true;
      try {
        // Clear the composer now so a second Enter has nothing to send.
        setCommandInput("");
        const userTurnId = `turn-u-${newUuid()}`;

        const now = formatNowTime();
        liveAssistantSnapRef.current = "";
        autoFollowRef.current = true;
        setStreamingCardReady(false);
        let targetId = activeItem?.id ?? null;
        let outboundPrompt = extraModelContext
          ? `${trimmed}\n\n${extraModelContext}`
          : trimmed;

        if (forceNewChannel || !activeItem) {
          switchToNewThread();
          const created = createChatItem(trimmed, now, [
            {
              id: userTurnId,
              role: "user",
              content: trimmed,
              timestamp: now,
              attachments,
            },
          ]);
          setItems((prev) => addInboxItem(prev, created));
          setSelectedId(created.id);
          targetId = created.id;
          // The new chat is active now; the ref effect would only catch up after render.
          activeChatIdRef.current = created.id;
        } else {
          targetId = activeItem.id;
          // Locally built turns (e.g. Gmail draft cards) never enter model context.
          const lastAssistant = [...activeItem.messages]
            .reverse()
            .find((m) => m.role === "assistant" && m.localOnly !== true);

          setItems((prev) =>
            appendThreadTurn(prev, activeItem.id, {
              id: userTurnId,
              role: "user",
              content: trimmed,
              timestamp: now,
              attachments,
            }),
          );

          const isFreshUiRequest =
            /^\s*(create|make|build|show|open|generate)\b.*\b(mock\s*ui|telegram|whatsapp|messages?|imessage|discord|slack|signal|canvas|game|restaurants?|places?)\b/i.test(
              trimmed,
            );
          const prior = activeItem.messages.findLast(m=>m.places?.length && !m.localOnly);
          if (prior?.places && !isFreshUiRequest && /\b(top|first|second|third|these|those|them|email|draft|recommendations)\b/i.test(trimmed)){
            outboundPrompt = "Previous recommendations in order: "+JSON.stringify(prior.places.map(({name,address,description,rating})=>({name,address,description,rating})))+"\nFollow-up request: "+outboundPrompt;
          } else if (lastAssistant && !isFreshUiRequest) {
            outboundPrompt = `Context for #${activeItem.slug} (${channelDisplayName(activeItem.channel)} with ${activeItem.sender}):\nPrevious OpenUI output:\n${lastAssistant.content}\n\nFollow-up request: ${trimmed}${extraModelContext ? `\n\n${extraModelContext}` : ""}`;
          }
        }

        // Uploaded documents are kept for this browser session under their
        // upload-time fileId. Their context goes into the outbound prompt only
        // (never saved in turns or localStorage).
        if (targetId) {
          for (const doc of documents ?? []) {
            addDoc({ ...doc, chatId: targetId });
            conversationContext.dispatch(targetId, { type: "doc", docId: doc.id });
          }
          const programs = attachments?.length ? await openScores(trimmed, attachments, documents ?? [], targetId === GUITAR_ITEM_ID) : [];
          const guitar = !attachments?.length && activeItem?.id === targetId
            ? controlScore(activeItem.messages, trimmed) : undefined;
          const reply = guitar?.reply;
          if (programs.length || reply) {
            const turns = reply ? [localAssistantTurn(reply)] : programs.map(program =>
              localProgramTurn(program, "Guitar Studio"));
            const chat = targetId;
            setItems(prev => turns.reduce((items, turn) => appendThreadTurn(items, chat, turn), prev));
            return;
          }
          if (!isDocsHydrated()) {
            const stale = guards.chat.begin(targetId);
            await docsReady();
            // The user switched chats while documents loaded: don't send this
            // chat's prompt into another chat's thread.
            if (stale(activeChatIdRef.current)) {
              showToast("You switched chats before the message went out. Nothing was sent.");
              return;
            }
          }
          const sales = salesReport(pickDoc(listDocs(targetId),trimmed),trimmed);
          if (sales && !/\b(?:mail|email|send|draft)\b/i.test(trimmed)) {
            const turn = localProgramTurn(sales.program,sales.title);
            const chat = targetId;
            setItems(prev => appendThreadTurn(prev,chat,turn));
            return;
          }
          const docContext = guitar?.context ?? documentContextFor(targetId, trimmed);
          if (docContext) outboundPrompt = `${outboundPrompt}\n\n${docContext}`;
          // IDs, filters, and subjects only (Requirement 17.12).
          const line = contextLine(conversationContext.get(targetId), {
            hasActiveDraft: activeDraftId(draftSessionRef.current, targetId) !== null,
          });
          if (line) outboundPrompt = `${outboundPrompt}\n\n${line}`;
        }

        // Outbound prompt only; the saved user turn above keeps the typed text.
        if (activeItem?.id === GUITAR_ITEM_ID) {
          outboundPrompt += "\n\nYou are the Guitar Studio practice assistant. " + assistantIdentityLine(activeItem.sender);
        } else if (assistantName) {
          outboundPrompt = `${outboundPrompt}\n\n${assistantIdentityLine(assistantName)}`;
        }
        // The connected address only (no other account data), so drafts "to me"
        // get a real recipient and the model knows the app can send.
        if (gmailAccountEmail) {
          outboundPrompt = `${outboundPrompt}\n\nConnected Gmail account: ${gmailAccountEmail}; ${gmailCanSend
            ? "sending is available after the user confirms in the app's send preview."
            : "the user can allow sending in Connectors, then confirm each send in the app's preview."
            }`;
        }

        pendingTurnMetaRef.current = turnMeta && targetId ? { targetId, meta: turnMeta } : null;
        liveTurnIdRef.current = `turn-a-${newUuid()}`;
        setLiveTurnId(liveTurnIdRef.current);
        setRun({request:trimmed,start:Date.now(),previous:messages.findLast(m=>m.role==="user")?.id??""});
        setLiveTargetId(targetId);
        await processMessage({ role: "user", content: outboundPrompt });
      } finally {
        sendingRef.current = false;
      }
    },
    [activeItem, messages, isRunning, processMessage, switchToNewThread, assistantName, gmailAccountEmail, gmailCanSend, guards, showToast],
  );

  // Appends a typed user turn plus a local (non-AI) assistant reply. With no
  // active chat, it creates one the same way sendCommand does.
  const appendLocalExchange = useCallback(
    (userText: string, reply: string | ThreadTurn, clearInput: boolean) => {
      const trimmed = userText.trim();
      if (!trimmed) return;
      const turns = [
        localUserTurn(trimmed),
        typeof reply === "string" ? localAssistantTurn(reply) : reply,
      ];
      autoFollowRef.current = true;
      if (activeItem) {
        setItems((prev) =>
          turns.reduce((acc, turn) => appendThreadTurn(acc, activeItem.id, turn), prev),
        );
      } else {
        switchToNewThread();
        const created = createChatItem(trimmed, formatNowTime(), turns);
        setItems((prev) => addInboxItem(prev, created));
        setSelectedId(created.id);
      }
      if (clearInput) setCommandInput("");
    },
    [activeItem, switchToNewThread],
  );

  /**
   * Loads one digest batch and opens the consent dialog. Nothing reaches the
   * AI service and digest state is unchanged until the user confirms.
   * `onNotConnected` (when set) replaces the local "not connected" reply.
   */
  const runDigest = useCallback(
    async (
      req: DigestRequest,
      displayText: string,
      options: { clearInput?: boolean; onNotConnected?: () => void } = {},
    ) => {
      if (digestBusyRef.current || isRunning) return;
      digestBusyRef.current = true;
      setDigestBusy(true);
      // A Gmail check answers in the chat it started in; if the user switched
      // chats meanwhile, the result is dropped (it would land in the wrong chat).
      const stale = guards.digest.begin(activeChatIdRef.current);
      try {
        const result = await checkDigest(req);
        if (stale(activeChatIdRef.current)) return;
        if (result.ok) {
          setShareRequest({
            ...result,
            sources: messageSources(result.messages),
            displayText,
            req,
          });
          return;
        }
        const clearInput = options.clearInput ?? false;
        if (result.reason === "failed") {
          showToast("Couldn't load your emails. Try again.");
        } else if (result.reason === "empty") {
          const reply =
            req.mode === "unread"
              ? "No unread messages to show."
              : req.mode === "older"
                ? "No older messages to show."
                : req.mode === "latest"
                  ? "Your inbox has no messages to show."
                  : noNewMessagesText(result.lastCheckedAt);
          appendLocalExchange(displayText, reply, clearInput);
        } else if (options.onNotConnected) {
          options.onNotConnected();
        } else {
          appendLocalExchange(
            displayText,
            result.reason === "expired" ? GMAIL_EXPIRED_TEXT : GMAIL_NOT_CONNECTED_TEXT,
            clearInput,
          );
        }
      } finally {
        digestBusyRef.current = false;
        setDigestBusy(false);
      }
    },
    [appendLocalExchange, checkDigest, guards, isRunning, showToast],
  );

  // ---------- AI draft reply, single active draft, send, export ----------

  /** Inline confirm in the drawer footer; resolves false when dismissed or superseded. */
  const askInline = useCallback((text: string, confirmLabel: string) => {
    pendingConfirmRef.current?.(false);
    return new Promise<boolean>((resolve) => {
      const settle = (ok: boolean) => {
        if (pendingConfirmRef.current !== settle) return;
        pendingConfirmRef.current = null;
        setDraftNotice(null);
        resolve(ok);
      };
      pendingConfirmRef.current = settle;
      setDraftNotice({
        kind: "confirm",
        text,
        confirmLabel,
        onConfirm: () => settle(true),
        onCancel: () => settle(false),
      });
    });
  }, []);

  const askDraftConsent = useCallback((source: GmailSource) => {
    pendingConsentRef.current?.(false);
    return new Promise<boolean>((resolve) => {
      const settle = (ok: boolean) => {
        if (pendingConsentRef.current !== settle) return;
        pendingConsentRef.current = null;
        setDraftConsent(null);
        resolve(ok);
      };
      pendingConsentRef.current = settle;
      setDraftConsent(source);
    });
  }, []);

  const cancelPendingPrompts = useCallback(() => {
    pendingConfirmRef.current?.(false);
    pendingConsentRef.current?.(false);
  }, []);

  /** Error in the drawer when it is open, otherwise a toast. */
  const showDraftError = useCallback(
    (text: string, blank?: () => void) => {
      if (!drawerOpenRef.current) {
        showToast(text);
        setDraftNotice(null);
        return;
      }
      setDraftNotice({
        kind: "error",
        text,
        ...(blank ? { actionLabel: "Use a blank draft", onAction: blank } : {}),
        onDismiss: () => setDraftNotice(null),
      });
    },
    [showToast],
  );

  /** Replaces the chat's draft with a new composer card (no AI call, no /api/chat). */
  const insertDraftTurn = useCallback(
    (chatId: string, msg: MessageDetail, aiBody: string | null) => {
      // Metadata only: the original body never enters the program or storage.
      const detail: ThreadDetail = {
        id: msg.threadId,
        subject: msg.subject,
        messages: [
          {
            id: msg.id,
            from: msg.from,
            to: msg.to ?? [],
            cc: msg.cc ?? [],
            subject: msg.subject,
            date: msg.date,
            internalDate: msg.internalDate,
            body: "",
            // Server-validated Reply-To wins over From (Requirement 17.2).
            ...(msg.replyTo ? { replyTo: msg.replyTo } : {}),
          },
        ],
      };
      const ctx = buildReplyContext(detail, gmailAccountEmail);
      localTurnSeq += 1;
      const draftId = `turn-gmail-draft-${Date.now()}-${localTurnSeq}`;
      const body = aiBody ?? ctx.draft;
      const received = msg.date ? formatShortReceived(msg.date) : "";
      const program = buildDraftProgram(detail, { ...ctx, draft: body }, {
        draftId,
        timestampLabel: received || msg.date,
        ...(aiBody ? { helperText: AI_DRAFT_HELPER_TEXT } : {}),
        ...(received ? { summaryRight: { label: "Received", value: received } } : {}),
      });
      const first = senderFirstName(msg.from);
      const leadIn = aiBody
        ? `\u270d\ufe0f Here's a reply to ${first} — edit anything before sending.`
        : `\u270d\ufe0f Here's a blank reply to ${first} — write your message, then send.`;

      let session = draftSessionRef.current;
      for (const item of itemsRef.current) {
        if (item.id !== chatId) continue;
        for (const m of item.messages) if (m.gmailDraft && !m.gmailDraft.sent) session = removeDraft(session, m.gmailDraft.draftId);
      }
      const previous = activeDraftId(session, chatId);
      if (previous) session = removeDraft(session, previous);
      session = registerDraft(
        session,
        {
          draftId,
          chatId,
          turnId: draftId,
          account: gmailAccountEmail,
          origin: "host",
          fields: { to: ctx.recipients, subject: ctx.subject, body },
          messageId: msg.id,
          threadId: msg.threadId,
        },
        newUuid,
      );
      draftSessionRef.current = session;
      conversationContext.dispatch(chatId, { type: "gmail", messageId: msg.id, threadId: msg.threadId, subject: msg.subject });
      conversationContext.dispatch(chatId, { type: "draft", draftId });

      autoFollowRef.current = true;
      setItems((prev) =>
        replaceDraftTurn(prev, chatId, {
          id: draftId,
          role: "assistant",
          content: program,
          leadIn,
          timestamp: formatNowTime(),
          localOnly: true,
          gmailDraft: { draftId, threadId: msg.threadId, messageId: msg.id },
        }),
      );
      setDraftNotice(null);
      setDrawer(null);
    },
    [gmailAccountEmail],
  );

  /**
   * AI draft reply for one message: replace-confirm → automated warning →
   * consent → /api/assist/draft-reply → composer card. Each call takes a
   * token; results of superseded calls are ignored.
   */
  const startDraftReply = useCallback(
    async (target: { messageId: string; threadId: string }, opts: { instruction?: string; explicit?: boolean } = {}) => {
      const chatId = activeItem?.id;
      if (!chatId || !target.messageId) return;
      // Results apply only to the latest request, in the chat it started in.
      const ticket = draftGuard.begin(chatId);
      const stale = () => !draftGuard.isCurrent(ticket, activeChatIdRef.current);

      if (needsReplaceConfirm(draftSessionRef.current, chatId)) {
        const ok = await askInline("You've edited the current draft. Replace your edited draft?", "Replace draft");
        if (!ok || stale()) return;
      }

      setDraftNotice({ kind: "working", label: "Loading email…" });
      const loaded = await gmail.loadMessage(target.messageId);
      if (stale()) return;
      if (!loaded) {
        showDraftError("Couldn't load this email from Gmail.");
        return;
      }
      const msg = loaded.message;

      let force = false;
      const automated = isAutomatedMessage({
        from: msg.from,
        subject: msg.subject,
        body: msg.body,
        listUnsubscribe: msg.listUnsubscribe,
      });
      if (automated.automated) {
        if (opts.explicit) {
          force = true;
        } else {
          const reason = AUTOMATED_LABEL[automated.reason ?? "no_reply"];
          const ok = await askInline(`This looks like an automated message (${reason}). Draft anyway?`, "Draft anyway");
          if (!ok || stale()) return;
          force = true;
        }
      }

      setDraftNotice(null);
      const consented = await askDraftConsent({
        threadId: msg.threadId || target.threadId,
        messageId: msg.id,
        from: fromLine(msg.from),
        subject: msg.subject,
        date: msg.date,
      });
      if (stale()) return;
      if (!consented) {
        showToast("Nothing was shared.");
        return;
      }

      const blank = () => {
        if (!stale()) insertDraftTurn(chatId, msg, null);
      };
      const request = async (withForce: boolean) => {
        const res = await fetch("/api/assist/draft-reply", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          body: JSON.stringify({
            messageId: msg.id,
            ...(opts.instruction ? { instruction: opts.instruction } : {}),
            model: selectedModel,
            ...(withForce ? { force: true } : {}),
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          body?: unknown;
          error?: { code?: string; message?: string; reason?: AutomatedReason };
        } | null;
        return { res, data };
      };

      setDraftNotice({ kind: "working", label: "Drafting reply…" });
      try {
        let { res, data } = await request(force);
        if (stale()) return;
        if (res.status === 409 && data?.error?.code === "automated_message" && !force) {
          const reason = AUTOMATED_LABEL[data.error.reason ?? "no_reply"] ?? "automated";
          const ok = await askInline(`This looks like an automated message (${reason}). Draft anyway?`, "Draft anyway");
          if (!ok || stale()) return;
          setDraftNotice({ kind: "working", label: "Drafting reply…" });
          ({ res, data } = await request(true));
          if (stale()) return;
        }
        const body = typeof data?.body === "string" ? data.body.trim() : "";
        if (res.ok && body) {
          insertDraftTurn(chatId, msg, body);
          return;
        }
        showDraftError(data?.error?.message || "Could not draft a reply. Try again.", blank);
      } catch {
        if (!stale()) showDraftError("Could not draft a reply. Try again.", blank);
      }
    },
    [activeItem, askDraftConsent, askInline, draftGuard, gmail, insertDraftTurn, selectedModel, showDraftError, showToast],
  );

  /**
   * Registers the draft a saved turn renders, from the turn's own data: host
   * drafts from `gmailDraft` + their program, model cards by adoption with a
   * host-assigned ID. Idempotent per turn. Returns the draft ID, or null.
   */
  const ensureTurnDraft = useCallback(
    (chatId: string, turn: ThreadTurn): string | null => {
      const session = draftSessionRef.current;
      const known = draftForTurn(session, turn.id);
      if (known) {
        // Registered before the Gmail status loaded: resolve "me" now.
        if (!known.account && gmailAccountEmail) {
          draftSessionRef.current = setDraftAccount(session, known.draftId, gmailAccountEmail, newUuid);
          const updated = draftSessionRef.current.drafts[known.draftId];
          publishTurnDraft(turn.id, known.draftId, updated.to, updated.to !== known.to);
        } else {
          publishTurnDraft(turn.id, known.draftId, known.to);
        }
        return known.draftId;
      }
      if (turn.role !== "assistant") return null;
      const props = composerPropsOf(turn.content);
      if (turn.gmailDraft) {
        const host = turn.gmailDraft;
        const existing = session.drafts[host.draftId];
        if (existing) return host.draftId;
        draftSessionRef.current = registerDraft(
          session,
          {
            draftId: host.draftId,
            chatId,
            turnId: turn.id,
            account: gmailAccountEmail,
            origin: "host",
            fields: {
              to: Array.isArray(props?.recipients) ? (props.recipients as unknown[]).filter((r): r is string => typeof r === "string") : [],
              subject: typeof props?.subject === "string" ? props.subject : "",
              body: typeof props?.draft === "string" ? props.draft : "",
            },
            messageId: host.messageId,
            threadId: host.threadId,
            ...(host.sent ? { status: "sent" as const } : {}),
          },
          newUuid,
        );
        if (host.sent) markDraftSentInStore(host.draftId);
        return host.draftId;
      }
      if (!props) return null;
      const adopted = adoptGeneratedDraft(
        session,
        props,
        { account: gmailAccountEmail, chatId, turnId: turn.id, sent: turn.draftSent === true },
        newUuid,
        () => `gen-draft-${newUuid()}`,
      );
      draftSessionRef.current = adopted.state;
      if (adopted.draft.status === "sent") markDraftSentInStore(adopted.draft.draftId);
      publishTurnDraft(turn.id, adopted.draft.draftId, adopted.draft.to);
      return adopted.draft.draftId;
    },
    [gmailAccountEmail],
  );

  const docsVersion = useSyncExternalStore(subscribeDocs, getDocsVersion, () => 0);
  const draftSchema = useMemo(() => library.toJSONSchema(), []);
  const draftContextByTurn = useMemo(() => {
    const contexts = new Map<string, NonNullable<ReturnType<typeof draftContextForTurn>>>();
    if (!activeItem) return contexts;
    const turns = activeItem.messages;
    for (const [index, turn] of turns.entries()) {
      const context = draftContextForTurn(turns, index, draftSchema, draftProgramOf, (id) => {
        const doc = getDoc(id);
        return doc?.chatId === activeItem.id ? doc : undefined;
      });
      if (context) contexts.set(turn.id, context);
    }
    return contexts;
    // A scoped document may hydrate without the saved turns changing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeItem, draftSchema, docsVersion]);

  const liveDraftContext = useMemo(() => {
    if (!activeItem || !isStreamingActiveItem || !hasComposer(liveResponse)) return undefined;
    const turns = [
      ...activeItem.messages,
      { id: "live-draft", role: "assistant", content: liveResponse },
    ];
    return draftContextForTurn(turns, turns.length - 1, draftSchema, draftProgramOf, (id) => {
      const doc = getDoc(id);
      return doc?.chatId === activeItem.id ? doc : undefined;
    });
  }, [activeItem, draftSchema, isStreamingActiveItem, liveResponse]);

  // Registers every draft card in the open chat (cards restored from storage,
  // and cards whose mount event fired before the host listener existed). The
  // latest card becomes the chat's active draft.
  useEffect(() => {
    if (!activeItem) return;
    for (const turn of activeItem.messages) {
      if (turn.role === "assistant" && (turn.gmailDraft || hasComposer(turn.content))) ensureTurnDraft(activeItem.id, turn);
    }
  }, [activeItem, ensureTurnDraft]);

  /** Status the send decisions read. */
  const sendStatusInput = useMemo(
    () => ({ state: gmail.status?.state ?? null, canSend: gmailCanSend }),
    [gmail.status?.state, gmailCanSend],
  );

  /**
   * Send request for one host-registered draft, with the card's latest fields
   * when given. Opens the confirmation modal, or answers with the reason the
   * draft can't be sent. Returns the reason text when nothing opened.
   */
  const openSendForDraft = useCallback(
    (
      draftId: string,
      fields: DraftFields | null,
      opts: { toSelf?: boolean; presentation?: DraftPresentation } = {},
    ): string | null => {
      let session = draftSessionRef.current;
      if (fields) session = applyDraftEdit(session, draftId, fields, newUuid);
      if (opts.toSelf) {
        const before = session.drafts[draftId];
        session = sendToSelf(session, draftId, newUuid);
        const after = session.drafts[draftId];
        if (before && after && after.to !== before.to) publishTurnDraft(after.turnId, draftId, after.to, true);
      }
      const entry = session.drafts[draftId];
      if (!entry) {
        draftSessionRef.current = session;
        return SAMPLE_DRAFT_TEXT;
      }
      if (entry.chatId !== activeChatId || (entry.account && gmailAccountEmail && entry.account !== gmailAccountEmail.toLowerCase())) {
        return "Open the draft in its original chat and Gmail account.";
      }
      draftSessionRef.current = setActiveDraft(session, entry.chatId, draftId);
      if (opts.toSelf && !entry.account) {
        return gmailState === "expired" ? GMAIL_EXPIRED_TEXT : GMAIL_NOT_CONNECTED_TEXT;
      }
      const decision = sendOpenDecision(entry, sendStatusInput);
      if (decision.kind === "reply") return decision.block.label;
      const presentation = opts.presentation ?? draftPresentationRef.current.get(draftId);
      if (presentation?.block) return presentation.block;
      if (!presentation && entry.origin === "generated" && !decision.block) {
        return "The email preview is still loading. Try again when the draft is visible.";
      }
      const html = presentation?.html || buildDraftEmail(entry.body, [], { subject: entry.subject }).html;
      setSendError(null);
      setPendingSend({
        preview: {
          mode: "reply",
          from: entry.account || gmailAccountEmail,
          to: entry.to,
          ...(entry.cc.length ? { cc: entry.cc } : {}),
          subject: entry.subject,
          body: entry.body,
          html,
        },
        idempotencyKey: entry.idempotencyKey,
        draft: {
          draftId,
          turnId: entry.turnId,
          origin: entry.origin,
          ...(entry.threadId ? { threadId: entry.threadId } : {}),
          ...(entry.messageId ? { messageId: entry.messageId } : {}),
        },
        chatId: entry.chatId,
        invitation: presentation?.invitation,
        block: decision.block,
      });
      conversationContext.dispatch(entry.chatId, { type: "draft", draftId });
      conversationContext.dispatch(entry.chatId, { type: "pending", pending: { kind: "send", turnId: entry.turnId } });
      return null;
    },
    [activeChatId, gmailAccountEmail, gmailState, sendStatusInput],
  );

  /** "Email me these places": exports the latest place results to the user's own address. */
  const startExport = useCallback(
    async (typed: string, resultsTurnId?: string) => {
      const reply = (text: string) => appendLocalExchange(typed, text, true);
      const turns = activeItem?.messages ?? [];
      let program: string | null = null;
      let sourceTurnId: string | null = null;
      let places:ThreadTurn["places"];
      let stocks:ThreadTurn["stocks"];
      for (let i = turns.length - 1; i >= 0; i--) {
        const t = turns[i];
        if (t.role !== "assistant") continue;
        // The selected results turn from conversation context, when given.
        if (resultsTurnId && t.id !== resultsTurnId) continue;
        if(t.stocks?.length){stocks=t.stocks;sourceTurnId=t.id;program="";break;}
        if(t.places?.length){places=t.places;sourceTurnId=t.id;program="";break;}
        const content = splitLookupAnnouncement(t.content).content || t.content;
        if (/\b(?:DecisionCard|ReviewRankCard|EntityDeepDiveCard|(?:Data)?Chart|(?:Data)?Table|DataKpi)\s*\(/.test(content)) {
          program = splitLeadingProse(cleanOpenUIResponse(content, false)).program;
          sourceTurnId = t.id;
          break;
        }
      }
      if (program===null) return reply(NO_EXPORT_RESULTS_TEXT);
      const self = gmail.status?.state === "connected" ? gmail.status.email ?? "" : "";
      if (!self) {
        return reply(gmailState === "expired" ? GMAIL_EXPIRED_TEXT : GMAIL_NOT_CONNECTED_TEXT);
      }
      const stale = guards.exportBuild.begin(activeItem?.id ?? null);
      // Loaded on demand to keep the schema and export builder out of the main chunk.
      const [{ extractEmailItems, buildResultsEmail }, spec, {emailVisuals}] = await Promise.all([
        import("@/lib/gmail/export-email"), import("@/generated/spec.json"), import("@/lib/gmail/email-visuals")
      ]);
      if (stale(activeChatIdRef.current)) return;
      const schema = (spec as unknown as { schema: Parameters<typeof extractEmailItems>[1] }).schema;
      const items: ReturnType<typeof extractEmailItems> = stocks?stockEmailItems(stocks):places?placeEmailItems(places):extractEmailItems(program,schema,{skipCalendar:true,getDocument:id=>{
        const doc=getDoc(id);
        return doc?.chatId===activeItem?.id?doc:undefined;
      }});
      const panels = items.filter(item => item.dataset);
      const wantsCsv = /\bcsv\b/i.test(typed);
      if (wantsCsv && !panels.length) return reply("Reopen the report with its source CSV before attaching it.");
      const selected = panels.length && (wantsCsv || /\b(?:graphs?|charts?|tables?|sales|revenue)\b/i.test(typed))
        ? panels : selectItems(items, typed);
      let attachment;
      if (wantsCsv && panels.length) {
        const scope = panels[0].dataset!;
        if (panels.some(item => item.dataset?.id !== scope.id ||
            JSON.stringify(item.dataset.filter ?? []) !== JSON.stringify(scope.filter ?? []))) {
          return reply("These panels use different data or filters. Select a single report before attaching the CSV.");
        }
        const doc = getDoc(scope.id);
        if (!doc || doc.chatId !== activeItem?.id) return reply("Reattach this report's CSV first.");
        try { attachment = reportCsv(doc, scope.filter); }
        catch (error) { return reply(error instanceof Error ? error.message : "Could not prepare the CSV."); }
      }
      if (!selected.length) return reply(NO_EXPORT_RESULTS_TEXT);
      const visualItems=await emailVisuals(selected,sourceTurnId??undefined,AbortSignal.timeout(18000));
      if(stale(activeChatIdRef.current))return;
      const title = exportTitle(program) ?? (panels.length ? activeItem?.messages.find(t=>t.id===sourceTurnId)?.leadIn || panels[0].name : "Your results");
      const richDraft = panels.length && activeItem && sourceTurnId ? createRichDraft({
        id:newUuid(), chatId:activeItem.id, account:self, title, items:visualItems, sourceTurnIds:[sourceTurnId],
      }) : undefined;
      const email = richDraft?.content ?? buildResultsEmail(visualItems, { title });
      if (activeItem) setItems((prev) => appendThreadTurn(prev, activeItem.id, localUserTurn(typed)));
      setCommandInput("");
      setSendError(null);
      setPendingSend({
        chatId: activeItem?.id ?? null,
        richDraft,
        preview: { mode: "export", reportCsv: attachment, from: self, to: [self], subject: email.subject, body: email.text, html: email.html },
        idempotencyKey: newUuid(),
      });
      if (activeItem && sourceTurnId) {
        conversationContext.dispatch(activeItem.id, { type: "pending", pending: { kind: "export", turnId: sourceTurnId } });
      }
    },
    [activeItem, appendLocalExchange, gmail.status, gmailState, guards],
  );

  /**
   * "Add these places to my calendar": a local CalendarPlan turn with one
   * one-time event per place from the selected results. No times are set,
   * so the card asks for them; nothing is created until the user confirms.
   */
  const startCalendarFromResults = useCallback(
    async (typed: string, resultsTurnId: string) => {
      const chatId = activeItem?.id ?? null;
      const turn = activeItem?.messages.find((t) => t.id === resultsTurnId && t.role === "assistant");
      if (!chatId || !turn) return appendLocalExchange(typed, NO_EXPORT_RESULTS_TEXT, true);
      const content = splitLookupAnnouncement(turn.content).content || turn.content;
      const program = splitLeadingProse(cleanOpenUIResponse(content, false)).program;
      const stale = guards.calendar.begin(chatId);
      const [{ extractExportItems }, spec] = await Promise.all([
        import("@/lib/gmail/export-email"),
        import("@/generated/spec.json"),
      ]);
      if (stale(activeChatIdRef.current)) return;
      const schema = (spec as unknown as { schema: Parameters<typeof extractExportItems>[1] }).schema;
      const places = (turn.places?placeEmailItems(turn.places):extractExportItems(program, schema)).map((item) => ({
        name: item.name,
        ...(item.address ? { address: item.address } : {}),
        ...(item.sourceUrls[0]?.url || item.mapsUrl ? { sourceUrl: item.sourceUrls[0]?.url ?? item.mapsUrl } : {}),
      }));
      const plan = buildPlacesCalendarProgram(places, Intl.DateTimeFormat().resolvedOptions().timeZone);
      if (!plan) return appendLocalExchange(typed, NO_EXPORT_RESULTS_TEXT, true);
      const planTurn = localProgramTurn(plan, "\ud83d\udcc5 Here are those places as calendar events \u2014 add a date and time for each, then confirm.");
      appendLocalExchange(typed, planTurn, true);
      conversationContext.dispatch(chatId, { type: "pending", pending: { kind: "calendar", turnId: planTurn.id } });
    },
    [activeItem, appendLocalExchange, guards],
  );

  function previewScore({title,item,pdf}: ScoreMail) {
    if (!activeItem || activeChatIdRef.current !== activeItem.id || sendBusyRef.current) return;
    const draft = createRichDraft({
      id: newUuid(), chatId: activeItem.id, account: gmailAccountEmail,
      title, sourceTurnIds: [], items: [item],
    });
    const richDraft = editRichDraft(draft, {subject: title.slice(0,120) + " | Guitar score"});
    setSendError(null);
    setPendingSend({
      chatId: activeItem.id, richDraft, idempotencyKey: newUuid(),
      preview: {...richDraftPreview(richDraft), scorePdf: pdf},
    });
  }

  const cancelSend = useCallback(() => {
    if (sendBusyRef.current) return;
    setPendingSend(null);
    setSendError(null);
    conversationContext.dispatch(activeChatIdRef.current, { type: "pending", pending: null });
  }, []);

  const confirmSend = useCallback(async () => {
    const p = pendingSend;
    if (!p || sendBusyRef.current) return;
    if (p.chatId !== activeChatIdRef.current || p.preview.from.toLowerCase() !== gmailAccountEmail.toLowerCase()) {
      setSendError("Open the draft in its original chat and Gmail account.");
      return;
    }
    if (p.draft && draftSessionRef.current.drafts[p.draft.draftId]?.status === "sent") {
      setPendingSend(null);
      showToast("This draft was already sent.");
      return;
    }
    sendBusyRef.current = true;
    setSendBusy(true);
    setSendError(null);
    const setStatus = (status: "sending" | "error" | "editing") => {
      if (!p.draft) return;
      draftSessionRef.current = setDraftStatus(draftSessionRef.current, p.draft.draftId, status);
      setDraftStatusInStore(p.draft.draftId, status);
    };
    setStatus("sending");
    let sent = false;
    const payload =
      p.preview.mode === "export"
        ? { to: p.preview.to, subject: p.preview.subject, body: p.preview.body, html: p.preview.html, scorePdf: p.preview.scorePdf, reportCsv:p.preview.reportCsv, idempotencyKey: p.idempotencyKey }
        : {
          to: p.preview.to,
          ...(p.preview.cc?.length ? { cc: p.preview.cc } : {}),
          subject: p.preview.subject,
          body: p.preview.body,
          ...(p.preview.html && !p.invitation ? { html: p.preview.html } : {}),
          ...(p.invitation ? { invitation: p.invitation } : {}),
          ...(p.draft?.threadId ? { threadId: p.draft.threadId } : {}),
          ...(p.draft?.messageId ? { inReplyToMessageId: p.draft.messageId } : {}),
          idempotencyKey: p.idempotencyKey,
        };
    try {
      const res = await fetch("/api/gmail/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: unknown;
        id?: unknown;
        error?: { message?: string };
        recipients?: unknown;
      } | null;
      // Success only from Gmail's response: ok plus the new message ID.
      if (res.ok && data?.ok === true && typeof data.id === "string" && data.id) {
        setPendingSend(null);
        showToast(`\u2705 Sent to ${p.preview.to.join(", ")}`);
        sent = true;
        conversationContext.dispatch(activeChatIdRef.current, { type: "pending", pending: null });
        if (p.draft) {
          const { draftId: id, turnId, origin } = p.draft;
          draftSessionRef.current = markDraftSent(draftSessionRef.current, id);
          markDraftSentInStore(id);
          draftPresentationRef.current.delete(id);
          setItems((prev) => (origin === "host" ? markDraftTurnSent(prev, id) : markTurnDraftSent(prev, turnId)));
        }
        // Record self-shared emails immediately as an inline receipt in My Assistant.
        const selfEmail = gmailAccountEmail.trim().toLowerCase();
        const sentToSelf =
          Boolean(selfEmail) &&
          p.preview.to.some((addr) => addr.trim().toLowerCase() === selfEmail);
        if (sentToSelf) {
          const seen = readSeenGmailIds(gmailAccountEmail) ?? new Set<string>();
          seen.add(data.id);
          writeSeenGmailIds(gmailAccountEmail, seen);
          const snippetPreview = cleanSnippet(p.preview.body.replace(/\s+/g, " ").slice(0, 220));
          appendEmailEventTurn({
            kind: "sent_to_self",
            messageId: data.id,
            threadId: p.draft?.threadId || data.id,
            subject: p.preview.subject || "(no subject)",
            fromName: assistantLabel,
            fromEmail: gmailAccountEmail,
            snippet: snippetPreview,
            receivedAt: new Date().toISOString(),
            showDivider: true,
          });
        }
        return;
      }
      let message = data?.error?.message || "Gmail didn't send the email. Nothing was sent.";
      if (Array.isArray(data?.recipients) && data.recipients.length > 0) {
        message = `${message} (${data.recipients.filter((r) => typeof r === "string").join(", ")})`;
      }
      if (res.status === 401) message = GMAIL_EXPIRED_TEXT;
      setSendError(message);
    } catch {
      setSendError("Couldn't confirm the send. Check your Gmail Sent folder before trying again.");
    } finally {
      // A failure keeps the same idempotency key, so "Try again" can't send twice.
      if (!sent) setStatus("error");
      sendBusyRef.current = false;
      setSendBusy(false);
    }
  }, [pendingSend, showToast, gmailAccountEmail, assistantLabel, readSeenGmailIds, writeSeenGmailIds, appendEmailEventTurn]);

  /** Resolves the email a typed "reply to this email" refers to. */
  const resolveReplyTarget = useCallback(async (): Promise<{ messageId: string; threadId: string } | null> => {
    const current = drawer ? drawer.sources[drawer.index] : null;
    if (current) {
      if (current.messageId) return { messageId: current.messageId, threadId: current.threadId };
      const detail = await gmail.loadThread(current.threadId);
      const latest = detail?.messages?.[detail.messages.length - 1];
      return latest ? { messageId: latest.id, threadId: detail!.id || current.threadId } : null;
    }
    const turns = activeItem?.messages ?? [];
    for (let i = turns.length - 1; i >= 0; i--) {
      const t = turns[i];
      if (t.gmailDraft) {
        const source: GmailSource = { threadId: t.gmailDraft.threadId, messageId: t.gmailDraft.messageId, from: "", subject: "", date: "" };
        setDrawer({ sources: [source], index: 0 });
        return { messageId: t.gmailDraft.messageId, threadId: t.gmailDraft.threadId };
      }
      if (t.gmailSources && t.gmailSources.length === 1 && t.gmailSources[0].messageId) {
        setDrawer({ sources: t.gmailSources, index: 0 });
        return { messageId: t.gmailSources[0].messageId, threadId: t.gmailSources[0].threadId };
      }
      if (t.gmailSources && t.gmailSources.length > 1) return null;
    }
    return null;
  }, [activeItem, drawer, gmail]);

  /** Typed send / export / reply requests. Never calls /api/chat or creates a second card. */
  const handleTypedAction = useCallback(
    (
      intent: ActionIntent,
      typed: string,
      /** The chat's selected Gmail message (conversation context), used when no drawer is open. */
      selected?: { messageId: string; threadId: string; subject?: string },
    ) => {
      if (intent.kind === "export") {
        void startExport(typed);
        return;
      }
      if (intent.kind === "send") {
        // "send it": the chat's active draft, else its latest composer card
        // (adopted now), else a local "no draft yet" reply. Never /api/chat.
        const turns = activeItem?.messages ?? [];
        const route = routeSendIntent({
          active: activeItem ? activeDraft(draftSessionRef.current, activeItem.id) : null,
          composerTurnId: lastComposerTurnId(turns),
          toSelf: intent.toSelf === true,
          hasResults: hasResultsTurn(turns),
        });
        if (route.kind === "export") {
          void startExport(typed);
          return;
        }
        let draftId: string | null = null;
        if (route.kind === "active") draftId = route.draftId;
        else if (route.kind === "adopt" && activeItem) {
          const turn = turns.find((t) => t.id === route.turnId);
          draftId = turn ? ensureTurnDraft(activeItem.id, turn) : null;
        }
        if (!draftId || !activeItem) {
          appendLocalExchange(typed, route.kind === "reply" ? route.text : NO_DRAFT_TO_SEND_TEXT, true);
          return;
        }
        const chatId = activeItem.id;
        setItems((prev) => appendThreadTurn(prev, chatId, localUserTurn(typed)));
        setCommandInput("");
        const reason = openSendForDraft(draftId, null, { toSelf: intent.toSelf === true });
        if (reason) setItems((prev) => appendThreadTurn(prev, chatId, localAssistantTurn(reason)));
        return;
      }
      // reply
      if (gmailState !== null && gmailState !== "connected") {
        appendLocalExchange(typed, gmailState === "expired" ? GMAIL_EXPIRED_TEXT : GMAIL_NOT_CONNECTED_TEXT, true);
        return;
      }
      if (!activeItem) {
        appendLocalExchange(typed, NO_EMAIL_TO_REPLY_TEXT, true);
        return;
      }
      const chatId = activeItem.id;
      setItems((prev) => appendThreadTurn(prev, chatId, localUserTurn(typed)));
      setCommandInput("");
      // The reply must land in this chat: drop the result if the user switched.
      const stale = guards.reply.begin(chatId);
      // An open drawer wins; otherwise the selected message from context
      // (opened in the drawer so draft notices have a place to show).
      let resolved: Promise<{ messageId: string; threadId: string } | null>;
      if (selected && !drawerOpenRef.current) {
        const source: GmailSource = { threadId: selected.threadId, messageId: selected.messageId, from: "", subject: selected.subject ?? "", date: "" };
        setDrawer({ sources: [source], index: 0 });
        resolved = Promise.resolve({ messageId: selected.messageId, threadId: selected.threadId });
      } else {
        resolved = resolveReplyTarget();
      }
      void resolved.then((target) => {
        if (stale(activeChatIdRef.current)) return;
        if (!target) {
          setItems((prev) => appendThreadTurn(prev, chatId, localAssistantTurn(NO_EMAIL_TO_REPLY_TEXT)));
          return;
        }
        void startDraftReply(target, { instruction: intent.instruction, explicit: intent.explicit });
      });
    },
    [activeItem, appendLocalExchange, ensureTurnDraft, gmailState, guards, openSendForDraft, resolveReplyTarget, startDraftReply, startExport],
  );

  // Routing for one accepted submission. Precedence (Requirement 18.4):
  // 1) send/confirm for an existing draft, 2) naming and pending follow-ups,
  // 3) connector retrieval (Gmail search, digest, priority), 4) normal chat.
  // Drafting happens only when the user explicitly asks the model to write.
  // Naming intents ignore attachments, search, and canvas options; Gmail
  // intents never run with attachments. Async branches return their promise
  // so the submit guard knows when the submission settles.
  const dispatchSubmit = useCallback(
    (
      text: string,
      forceNewChannel: boolean,
      extraModelContext?: string,
      attachments?: ThreadAttachment[],
      documents?: PendingDoc[],
    ): Promise<unknown> | void => {
      if (isRunning) return;
      const typed = commandInput.trim();
      // Send / export / reply-to-email requests run locally (no /api/chat).
      // "send it" is checked first, before naming, Gmail search, and digests.
      const action = typed && !(attachments && attachments.length > 0) ? detectActionIntent(typed) : null;
      if (!forceNewChannel && activeItem && !attachments?.length &&
          /\b(?:e-?mail|gmail|send|mail|draft|attach)\b/i.test(typed) &&
          /\b(?:csv|sales|revenue|graphs?|charts?|tables?)\b/i.test(typed)) {
        const report = activeItem.messages.findLast(turn => turn.role==="assistant" && /\bData(?:Chart|Table|Kpi)\s*\(/.test(turn.content));
        if (report) return startExport(typed,report.id);
      }
      if (!forceNewChannel && activeItem && !attachments?.length &&
          (/\b(?:email|send|mail)\b.*\b(?:score|tab|tablature|guitar|pdf)\b/i.test(typed) || action?.kind==="export")) {
        const turn = activeItem.messages.findLast(t=>t.role==="assistant" &&
          (t.places?.length || t.stocks?.length || /\b(?:GuitarStudio|DecisionCard|ReviewRankCard|EntityDeepDiveCard|(?:Data)?Chart|(?:Data)?Table|DataKpi)\s*\(/.test(t.content)));
        const id = turn?.localOnly && /^root = GuitarStudio\("([a-f0-9-]+)"\)/.exec(turn.content)?.[1];
        const email = id && emailScores.get(id);
        if (email) {
          setCommandInput("");
          email();
          return;
        }
      }
      if (action?.kind === "send") {
        handleTypedAction(action, typed);
        return;
      }
      if (typed && !attachments?.length && handleNameIntent(typed)) return;

      const order=/^(?:please )?(?:show(?: me)?|open|tell me about) (?:the )?(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)(?: one| place| restaurant)?[.!?]*$/i.exec(typed);
      const previous=activeItem?.messages.findLast(m=>m.role==="assistant" && !m.localOnly);
      if(order && previous?.places && !forceNewChannel && !attachments?.length){
        const [place]=selectItems(previous.places,typed);
        if(place){
          appendLocalExchange(typed,{...localAssistantTurn(place.description),places:[place]},true);
          return;
        }
      }
      // Clear follow-ups resolved from this chat's conversation context, locally.
      const followUp = typed && !(attachments && attachments.length > 0)
        ? routeFollowUpText(typed, conversationContext.get(activeItem?.id))
        : null;
      if (followUp) {
        switch (followUp.kind) {
          case "open-pr": {
            const { owner, repo, number } = followUp.pr;
            setGithubPr({ owner, repo, number });
            appendLocalExchange(typed, `Opened ${owner}/${repo}#${number}.`, true);
            return;
          }
          case "reply": {
            const ctx = conversationContext.get(activeItem?.id);
            const reply = { kind: "reply" as const, instruction: followUp.instruction, explicit: followUp.explicit };
            handleTypedAction(
              reply,
              typed,
              followUp.threadId
                ? { messageId: followUp.messageId, threadId: followUp.threadId, ...(ctx.gmail?.subject ? { subject: ctx.gmail.subject } : {}) }
                : undefined,
            );
            return;
          }
          case "reply-fallback":
            handleTypedAction({ kind: "reply", instruction: followUp.instruction, explicit: followUp.explicit }, typed);
            return;
          case "export":
            void startExport(typed, followUp.turnId);
            return;
          case "calendar":
            void startCalendarFromResults(typed, followUp.turnId);
            return;
          case "ask":
            appendLocalExchange(typed, followUp.text, true);
            return;
        }
      }

      if (action) {
        handleTypedAction(action, typed);
        return;
      }

      // Specific Gmail searches render live results locally (no AI call).
      const search = typed && !(attachments && attachments.length > 0)
        ? gmailSearchQuery(typed)
        : null;
      if (search) {
        appendLocalExchange(
          typed,
          localProgramTurn(
            buildGmailSearchProgram(search.query, search.label),
            "Here are the matching emails from your Gmail.",
          ),
          true,
        );
        return;
      }

      const intent = typed && !(attachments && attachments.length > 0)
        ? detectGmailIntent(typed)
        : null;
      if (intent) {
        if (digestBusyRef.current) return;
        const chat = () => void sendCommand(text, forceNewChannel, extraModelContext, attachments);
        // "What needs my attention?" is also a normal chat question.
        const onNotConnected = intent.kind === "attention" ? chat : undefined;
        if (gmailState !== null && gmailState !== "connected") {
          if (onNotConnected) onNotConnected();
          else
            appendLocalExchange(
              typed,
              gmailState === "expired" ? GMAIL_EXPIRED_TEXT : GMAIL_NOT_CONNECTED_TEXT,
              true,
            );
          return;
        }
        // Connected, or status not loaded yet: checkDigest re-reads the status.
        return runDigest(digestRequestFor(intent), typed, {
          clearInput: true,
          onNotConnected,
        });
      }

      return sendCommand(text, forceNewChannel, extraModelContext, attachments, undefined, documents);
    },
    [
      activeItem,
      appendLocalExchange,
      commandInput,
      gmailState,
      handleNameIntent,
      handleTypedAction,
      isRunning,
      runDigest,
      sendCommand,
      startCalendarFromResults,
      startExport,
    ],
  );

  // Single entry point for both composers. One user action is one submission
  // (Requirement 18.2): a second identical submit that arrives while the first
  // is still in flight (Enter + click, key repeat, stale render) is dropped.
  const routeSubmit = useCallback(
    (
      text: string,
      forceNewChannel: boolean,
      extraModelContext?: string,
      attachments?: ThreadAttachment[],
      documents?: PendingDoc[],
    ) => {
      if (isRunning || sendingRef.current) return;
      const id = newUuid();
      const guard = submitGuardRef.current;
      const attachmentKey = (attachments ?? []).map((a) => a.name).join("|");
      if (!guard.accept({ id, text: `${commandInput.trim() || text}\u0000${attachmentKey}` })) return;
      let pending: Promise<unknown> | void;
      try {
        pending = dispatchSubmit(text, forceNewChannel, extraModelContext, attachments, documents);
      } catch (err) {
        guard.settle(id);
        throw err;
      }
      if (pending) void pending.finally(() => guard.settle(id));
      else guard.settle(id);
    },
    [commandInput, dispatchSubmit, isRunning],
  );

  const handleShareCancel = useCallback(() => {
    // Drop the fetched messages from memory; nothing is sent or committed.
    const request = shareRequest;
    setShareRequest(null);
    if (request?.req.priority) {
      // Metadata-only alternative: the newest inbox messages, no AI ranking.
      appendLocalExchange(
        request.displayText,
        localProgramTurn(
          buildGmailSearchProgram("in:inbox", "Latest inbox emails"),
          "Nothing was shared with AI, so these aren't ranked by priority. Here are your latest inbox emails, newest first.",
        ),
        false,
      );
      return;
    }
    showToast("Nothing was shared.");
  }, [appendLocalExchange, shareRequest, showToast]);

  const handleShareConfirm = useCallback(() => {
    const request = shareRequest;
    setShareRequest(null);
    if (!request) return;
    if (isRunning) {
      showToast("Nothing was shared.");
      return;
    }
    // Consent given: record the batch as seen before the model call.
    request.commit();
    // Email bodies go only into the outbound model context (3rd argument);
    // the saved user turn holds the display text alone.
    void sendCommand(
      request.displayText,
      !activeItem,
      buildDigestContext(request.messages, request.meta),
      undefined,
      {
        gmailSources: request.sources,
        gmailBatch: {
          kind: request.meta.kind,
          remaining: request.meta.remaining,
          ...(request.nextPageToken ? { nextPageToken: request.nextPageToken } : {}),
          filter: request.req.mode === "unread" ? "unread" : "inbox",
        },
      },
    );
  }, [activeItem, isRunning, sendCommand, shareRequest, showToast]);

  // Only the latest digest turn in the active chat offers a continuation.
  const latestDigestTurnId = useMemo(() => {
    const turns = activeItem?.messages ?? [];
    for (let i = turns.length - 1; i >= 0; i--) {
      const t = turns[i];
      if (t.role === "assistant" && t.gmailSources?.length && t.gmailBatch) return t.id;
    }
    return null;
  }, [activeItem]);

  // Drawer open/close/navigate is local UI state only: no AI calls, no scrolling.
  // Pending draft confirmations are declined; a draft already in flight continues.
  const closeDrawer = useCallback(() => {
    cancelPendingPrompts();
    setDrawer(null);
    setDraftNotice((n) => (n?.kind === "working" ? n : null));
  }, [cancelPendingPrompts]);
  const closeGithubPr = useCallback(() => setGithubPr(null), []);
  const navigateDrawer = useCallback(
    (index: number) => {
      pendingConfirmRef.current?.(false);
      setDraftNotice((n) => (n?.kind === "working" ? n : null));
      setDrawer((d) => (d && index >= 0 && index < d.sources.length ? { ...d, index } : d));
    },
    [],
  );

  // Drawer "Draft reply": consent-gated AI draft (no /api/chat).
  const handleDraftReply = useCallback(
    (target: { messageId: string; threadId: string }) => void startDraftReply(target),
    [startDraftReply],
  );

  const handleAction = useCallback(
    async (rawEvent: ActionEvent) => {
      const event = rawEvent as unknown as {
        type: string;
        params?: Record<string, unknown>;
        humanFriendlyMessage?: string;
      };
      const params = event.params ?? {};

      switch (event.type) {
        case "SendEmail": {
          // Opens the final preview; only Gmail's response can mark it sent.
          // The ID must be one the host registered (cards get it from the host).
          const draftId = typeof params.draftId === "string" ? params.draftId : "";
          if (!draftId || !draftSessionRef.current.drafts[draftId]) {
            showToast(SAMPLE_DRAFT_TEXT);
            break;
          }
          const reason = openSendForDraft(draftId, draftFieldsFrom(params), {
            presentation: readDraftPresentation(params.presentation),
          });
          if (reason) showToast(reason);
          break;
        }
        case "DraftGenerated": {
          // A model card in a saved turn: adopt it from the turn's own program.
          const turnId = typeof params.turnId === "string" ? params.turnId : "";
          const found = turnId ? findTurn(itemsRef.current, turnId) : null;
          if (found) ensureTurnDraft(found.chatId, found.turn);
          break;
        }
        case "DraftEdited": {
          const draftId = typeof params.draftId === "string" ? params.draftId : "";
          const fields = draftFieldsFrom(params);
          // Only drafts the host registered are tracked.
          const entry = draftId ? draftSessionRef.current.drafts[draftId] : undefined;
          if (!entry || !fields) break;
          if (entry.status === "sent" || entry.status === "sending") break;
          const presentation = readDraftPresentation(params.presentation);
          if (presentation) draftPresentationRef.current.set(draftId, presentation);
          let session = applyDraftEdit(draftSessionRef.current, draftId, fields, newUuid);
          if (!activeDraftId(session, entry.chatId)) {
            session = setActiveDraft(session, entry.chatId, draftId);
          }
          draftSessionRef.current = session;
          break;
        }
        case "SendDmReply": {
          if (activeItem) setItems((prev) => markItemSent(prev, activeItem.id));
          const ch =
            typeof params.channel === "string"
              ? channelDisplayName(params.channel as ChannelType)
              : "channel";
          const recipient =
            typeof params.recipient === "string" ? params.recipient : "thread";
          showToast(`Sent ${ch} reply to ${recipient}`);
          break;
        }
        case "CopyDraft": {
          if (params.alreadyCopied === true) {
            showToast("Copied draft to clipboard");
            break;
          }
          const text = typeof params.text === "string" ? params.text : "";
          if (text && navigator.clipboard) {
            try {
              await navigator.clipboard.writeText(text);
              showToast("Copied draft to clipboard");
            } catch {
              showToast("Couldn't copy");
            }
          }
          break;
        }
        case "SaveSnap": {
          const snapBtn = document.querySelector<HTMLButtonElement>(
            "[data-snap-button='true']",
          );
          if (snapBtn) {
            snapBtn.click();
            showToast("Saved PNG snapshot");
          }
          break;
        }
        case "ArchiveItem": {
          handleArchiveActive();
          break;
        }
        case "open_url": {
          const rawUrl =
            typeof params.url === "string"
              ? params.url
              : typeof params.href === "string"
                ? params.href
                : "";
          try {
            const parsed = new URL(rawUrl);
            if (parsed.protocol === "http:" || parsed.protocol === "https:") {
              window.open(parsed.toString(), "_blank", "noopener,noreferrer");
            }
          } catch {
            // Ignore malformed URLs safely.
          }
          break;
        }
        case "continue_conversation": {
          const baseMsg =
            event.humanFriendlyMessage ||
            (typeof params.message === "string" ? params.message : "");
          const formState = (event as { formState?: unknown }).formState;
          const { summaryLine, detailBlock } = summarizeActionFormState(
            formState,
            params.context,
          );
          const displayMsg = summaryLine
            ? `${baseMsg || "Submitted details"} (${summaryLine})`
            : baseMsg;
          if (displayMsg) {
            await sendCommand(displayMsg, false, detailBlock || undefined);
          }
          break;
        }
        default:
          break;
      }
    },
    [activeItem, ensureTurnDraft, handleArchiveActive, openSendForDraft, sendCommand, showToast],
  );

  useEffect(() => {
    const onHostEvent = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          type: string;
          humanFriendlyMessage?: string;
          params?: Record<string, unknown>;
        }>
      ).detail;
      if (!detail?.type) return;
      void handleAction({
        type: detail.type,
        humanFriendlyMessage: detail.humanFriendlyMessage,
        params: detail.params ?? {},
      } as unknown as ActionEvent);
    };
    window.addEventListener("smart-inbox:host-action", onHostEvent);
    return () =>
      window.removeEventListener("smart-inbox:host-action", onHostEvent);
  }, [handleAction]);

  const handleCopyTurn = async (turnId: string, content: string) => {
    if (!navigator.clipboard) return;
    await navigator.clipboard.writeText(content);
    setCopiedTurnId(turnId);
    showToast("Copied message");
    window.setTimeout(() => {
      setCopiedTurnId((cur) => (cur === turnId ? null : cur));
    }, 1500);
  };

  // The streaming reply joins the saved turns as one more entry, keyed by the
  // run's stable id, so completion swaps nothing (Requirement 18.2).
  const streamingTurnId =
    isStreamingActiveItem && liveTurnId && !activeItem?.messages.some((m) => m.id === liveTurnId)
      ? liveTurnId
      : null;
  const feedTurns: ThreadTurn[] = activeItem
    ? streamingTurnId
      ? [...activeItem.messages, { id: streamingTurnId, role: "assistant", content: streamingAssistantText, timestamp: "" }]
      : activeItem.messages
    : [];

  const isMapSplitOpen = Boolean(
    mapState.open && activeItem && mapState.places.length > 0,
  );

  const emojiGrid = useMemo(() => {
    const q = emojiSearch.trim().toLowerCase();
    const all = [...QUICK_EMOJIS, ...MORE_EMOJIS];
    if (!q) return MORE_EMOJIS;
    return all;
  }, [emojiSearch]);

  const sidebarAccount = useMemo(
    () => ({
      name: gmailAccountEmail ? gmailAccountEmail.split("@")[0] : undefined,
      email: gmailAccountEmail || undefined,
      picture: gmailState === "connected" ? gmail.status?.picture : undefined,
      connected: gmailState === "connected",
    }),
    [gmailAccountEmail, gmailState, gmail.status?.picture],
  );

  const refreshGmail = gmail.refresh;
  const handleSidebarLogout = useCallback(async () => {
    try {
      await fetch("/api/session/logout", { method: "POST" });
    } catch {
      // Refetch below reflects the real connection state.
    }
    await refreshGmail();
    showToast("Signed out of connected accounts");
  }, [refreshGmail, showToast]);

  return (
    <div className="oui-app-shell">
      <Toaster position="bottom-center" duration={2600} closeButton />
      <WorkspaceSidebar
        sidebarOpen={sidebarOpen}
        onSetSidebarOpen={setSidebarOpen}
        activeRoute="workspace"
        items={items}
        selectedId={selectedId}
        searchOpen={searchOpen}
        sidebarFilter={sidebarFilter}
        onSidebarFilterChange={setSidebarFilter}
        showArchived={showArchived}
        onToggleShowArchived={() => setShowArchived((v) => !v)}
        assistantLabel={assistantLabel}
        account={sidebarAccount}
        onLogout={handleSidebarLogout}
        onSelectHome={() => {
          resetThreadContext();
          setSelectedId(null);
        }}
        onNewChat={() => {
          resetThreadContext();
          setSelectedId(null);
          window.requestAnimationFrame(() => commandInputRef.current?.focus());
        }}
        onOpenSearch={() => setSearchOpen(true)}
        onSelectThreadsNav={() => {
          if (!sidebarOpen) {
            setSidebarOpen(true);
          } else if (
            (!activeItem || activeItem.id === ASSISTANT_ITEM_ID) &&
            visibleSidebarItems.length > 0
          ) {
            if (activeItem) resetThreadContext();
            setSelectedId(visibleSidebarItems[0].id);
          }
        }}
        onSelectGuitar={() => {
          if (selectedId !== GUITAR_ITEM_ID) resetThreadContext();
          setItems(ensureStudio);
          setSelectedId(GUITAR_ITEM_ID);
        }}
        onSelectAssistant={openAssistant}
        onSelectThread={(id) => {
          if (id !== selectedId) {
            resetThreadContext();
          }
          setSelectedId(id);
        }}
        onUnarchive={handleUnarchive}
      />

      {/* Main Rounded Workspace Stage (flat #fafafc on threads & My Assistant; liquid background on Home) */}
      <main
        className="oui-app-main"
        style={{
          backgroundColor: !activeItem && !resolvingInitialChat ? "#e7edf5" : "#fafafc",
          backgroundImage: "none",
        }}
      >
        {!activeItem && !resolvingInitialChat && <LiquidBackground />}

        {/* Clean Minimal Top Header (overlays Home liquid background so top has zero gap) */}
        <header
          style={{
            height: 46,
            flexShrink: 0,
            padding: "0 20px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            background: "transparent",
            gap: 12,
            position: !activeItem && !resolvingInitialChat ? "absolute" : "relative",
            top: !activeItem && !resolvingInitialChat ? 0 : undefined,
            left: !activeItem && !resolvingInitialChat ? 0 : undefined,
            right: !activeItem && !resolvingInitialChat ? 0 : undefined,
            zIndex: 10,
            pointerEvents: "none",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, pointerEvents: "auto" }}>
            <span className="oui-workspace-header-label">OpenUI</span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 10, pointerEvents: "auto" }}>
            {(activeItem?.id === ASSISTANT_ITEM_ID || activeItem?.id === GUITAR_ITEM_ID) && activeItem.messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  resetThreadContext();
                  setItems((prev) =>
                    saveInboxItems(
                      prev.map((item) =>
                        item.id === activeItem.id
                          ? { ...item, messages: [] }
                          : item,
                      ),
                    ),
                  );
                  showToast(activeItem.id === GUITAR_ITEM_ID ? "Cleared Guitar Studio chat" : "Cleared My Assistant chat");
                }}
                className="oui-clear-chat"
              >
                <Eraser size={14} aria-hidden/> Clear chat
              </button>
            )}

            {mapState.places.length > 0 && activeItem && (
              <button
                type="button"
                onClick={() =>
                  setMapState((prev) => ({ ...prev, open: !prev.open }))
                }
                style={{
                  border: "1px solid rgba(228, 228, 231, 0.85)",
                  borderRadius: 9999,
                  padding: "6px 12px",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer",
                  background: mapState.open ? "#18181b" : "#ffffff",
                  color: mapState.open ? "#ffffff" : "#18181b",
                  boxShadow: "0 1px 3px rgba(0, 0, 0, 0.05)",
                }}
              >
                {mapState.open ? "Hide Map" : "Show Map"}
              </button>
            )}
          </div>
        </header>

        {/* Split Body: Left Scrollable Chat Column + Optional Right Interactive Map */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: "flex",
            gap: isMapSplitOpen ? 16 : 0,
            padding: isMapSplitOpen ? "16px 20px" : 0,
            position: "relative",
            zIndex: 1,
            overflow: "hidden",
            transition:
              "gap 280ms cubic-bezier(0.22, 1, 0.36, 1), padding 280ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        >
          <div
            style={{
              flex: isMapSplitOpen ? "1 1 56%" : "1 1 100%",
              minWidth: 0,
              display: "flex",
              flexDirection: "column",
              position: "relative",
              transition: "flex-basis 280ms cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          >
            {/* Scrollable Content */}
            <div
              ref={scrollContainerRef}
              onScroll={handleScroll}
              style={{
                flex: 1,
                overflowY: "auto",
                overflowAnchor: "none",
                padding: !activeItem
                  ? 0
                  : isMapSplitOpen
                    ? "0 0 132px"
                    : "24px 28px 132px",
                transition: "padding 280ms cubic-bezier(0.22, 1, 0.36, 1)",
              }}
            >
              {resolvingInitialChat && !activeItem ? (
                <div style={{ minHeight: "100%", background: "#fafafc" }} />
              ) : !activeItem ? (
                /* Vertically Centered Welcome Hero over the right-panel LiquidBackground */
                <div
                  key="welcome-stage"
                  className="oui-winter-home"
                >
                  {/* Center-Aligned Heading + Single-Row Pill Composer + Immediate Demo Filters */}
                  <div className="oui-winter-content">
                    <div
                      className="oui-winter-hero"
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "flex-start",
                        minHeight: "clamp(460px, 68dvh, 720px)",
                        paddingTop: "clamp(104px, 18svh, 196px)",
                        paddingBottom: 32,
                      }}
                    >
                      <div
                        className="oui-winter-hero-center"
                        style={{
                          flex: "0 0 auto",
                          paddingBottom: 0,
                          marginBottom: 42,
                        }}
                      >
                        <h2 className="oui-home-heading-enter">What can I help with?</h2>
                      </div>

                      <div
                        style={{
                          width: "100%",
                          maxWidth: 870,
                          marginInline: "auto",
                        }}
                      >
                        <InlineComposer
                          variant="home"
                          value={commandInput}
                          onChange={setCommandInput}
                          textareaRef={commandInputRef}
                          isRunning={isRunning}
                          selectedModel={selectedModel}
                          onModelChange={onModelChange}
                          onCancel={cancelMessage}
                          onNotify={showToast}
                          placeholder="Ask Anything"
                          popoverPlacement="down"
                          onSubmit={({
                            searchMode,
                            canvasMode,
                            attachmentContext,
                            attachmentNames,
                            attachments,
                            documents,
                          }) => {
                            const basePrompt =
                              commandInput.trim() ||
                              (attachmentNames?.length
                                ? `Scan and summarize the attached files (${attachmentNames.join(", ")}) with clear insights.`
                                : "");
                            const hints: string[] = [];
                            if (searchMode) {
                              hints.push(
                                "Use web search to ground answers with verified facts, prices, and real images.",
                              );
                            }
                            if (canvasMode) {
                              hints.push("Render an interactive HtmlView canvas.");
                            }
                            if (attachmentContext) {
                              hints.push(attachmentContext);
                            }
                            routeSubmit(
                              basePrompt,
                              true,
                              hints.length > 0 ? hints.join("\n\n") : undefined,
                              attachments,
                              documents,
                            );
                          }}
                        />
                      </div>
                    </div>

                    {/* Demos Section Directly Below Prompt Bar */}
                    <DemoShowcaseGallery />
                  </div>
                </div>
              ) : (
                /* Persistent Multi-Turn Conversation Feed */
                <div
                  key={activeItem.id}
                  className="slide-stage-enter"
                  style={{
                    width: "100%",
                    maxWidth: isMapSplitOpen ? 1400 : 1020,
                    margin: "0 auto",
                    display: "grid",
                    gap: 20,
                    transition: "max-width 300ms cubic-bezier(0.22, 1, 0.36, 1)",
                  }}
                >
                  {feedTurns.map((turn, index) => {
                    if (turn.emailEvent) {
                      // Group consecutive incoming email events into ONE compact activity summary
                      // and deduplicate by messageId so the same email can never narrate twice.
                      if (!turn.emailEvent.showDivider && feedTurns[index - 1]?.emailEvent) {
                        return null;
                      }
                      const seenIds = new Set<string>();
                      const batch: Array<NonNullable<ThreadTurn["emailEvent"]>> = [];
                      for (let next = index; next < feedTurns.length; next++) {
                        const entry = feedTurns[next].emailEvent;
                        if (!entry) break;
                        if (next > index && entry.showDivider) break;
                        const key = entry.messageId || feedTurns[next].id;
                        if (seenIds.has(key)) continue;
                        seenIds.add(key);
                        batch.push(entry);
                      }
                      if (batch.length === 0) return null;
                      // Skip any emailEvent whose messageId already rendered in an earlier batch.
                      const priorIds = new Set<string>();
                      for (let prev = 0; prev < index; prev++) {
                        const pe = feedTurns[prev].emailEvent;
                        if (pe?.messageId) priorIds.add(pe.messageId);
                      }
                      const uniqueBatch = batch.filter((entry) => !entry.messageId || !priorIds.has(entry.messageId));
                      if (uniqueBatch.length === 0) return null;
                      const sources: GmailSource[] = uniqueBatch.map((entry) => ({
                        threadId: entry.threadId,
                        messageId: entry.messageId,
                        from: entry.fromName || entry.fromEmail,
                        subject: entry.subject,
                        date: entry.receivedAt,
                      }));
                      const isBatch = uniqueBatch.length > 1;
                      const hasDivider = batch[0].showDivider;
                      return (
                        <div key={turn.id} className="oui-activity-group">
                          {hasDivider && (
                            <div className="oui-activity-divider">
                              <span />
                              <span>New messages</span>
                              <span />
                            </div>
                          )}

                          {isBatch && (
                            <div className="oui-activity-group-header">
                              <MailFilledGlyph size={14} />
                              <span>New emails · {uniqueBatch.length}</span>
                            </div>
                          )}

                          {uniqueBatch.map((ev, sourceIndex) => {
                            const senderLabel = ev.fromName || ev.fromEmail || "Gmail";
                            const shortTime = formatShortReceived(ev.receivedAt) || turn.timestamp;
                            const fallbackIcon = (
                              <span style={{ color: "#71717a", display: "inline-flex" }}>
                                <MailFilledGlyph size={14} />
                              </span>
                            );
                            return (
                              <button
                                key={ev.messageId || `${turn.id}-${sourceIndex}`}
                                type="button"
                                className="oui-email-receipt"
                                onClick={() => setDrawer({ sources, index: sourceIndex })}
                              >
                                <span className="oui-email-receipt-tooltip" aria-hidden="true">
                                  <span style={{ fontWeight: 600, color: "#ffffff" }}>{senderLabel}</span>
                                  <span style={{ color: "#e4e4e7" }}>{ev.subject}</span>
                                  {shortTime && <span style={{ color: "#a1a1aa", fontSize: 11 }}>{shortTime}</span>}
                                </span>
                                <BrandMark
                                  url={(() => {
                                    const addr = splitSender(ev.fromEmail ?? "").email;
                                    const host = addr.includes("@") ? addr.split("@").pop()?.trim() : "";
                                    return host ? `https://${host}` : undefined;
                                  })()}
                                  hint={senderLabel}
                                  size={15}
                                  fallback={fallbackIcon}
                                />
                                <span style={{ fontWeight: 580, color: "#18181b", flexShrink: 0 }}>
                                  {senderLabel}
                                </span>
                                <span style={{ color: "#a1a1aa" }} aria-hidden="true">·</span>
                                <span
                                  style={{
                                    color: "#52525b",
                                    minWidth: 0,
                                    flex: 1,
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {ev.subject}
                                </span>
                                {shortTime && (
                                  <span style={{ color: "#8e8e93", fontSize: 12, fontVariantNumeric: "tabular-nums", flexShrink: 0 }}>
                                    {shortTime}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      );
                    }

                    if (turn.role === "user") {
                      return (
                        <ChatMessage
                          key={turn.id}
                          role={messageLayout(turn).role}
                          footer={feedTurns[index + 1]?.role === "assistant" && !feedTurns[index + 1]?.emailEvent
                            ? <AssistantReaction message={turn.content} recent={index === feedTurns.length - 2} />
                            : undefined}
                          attachments={<AttachmentStrip attachments={turn.attachments} />}
                        >
                          {turn.content}
                        </ChatMessage>
                      );
                    }

                    // The streaming turn uses the run's stable id, so it is the same
                    // keyed ChatMessage before and after it is saved (Requirement 18.2).
                    const isLiveTurn = turn.id === streamingTurnId;
                    const reactions = isLiveTurn ? [] : Object.entries(turn.reactions ?? {});
                    const isPickerOpen = openPickerTurnId === turn.id;
                    const isCopied = copiedTurnId === turn.id;
                    const savedReply = splitLookupAnnouncement(turn.content);
                    if (!isLiveTurn && savedReply.announcement && !savedReply.content && feedTurns[index + 1]?.role === "assistant") {
                      return null;
                    }
                    const bodyContent = isLiveTurn
                      ? structured && !hasComposer(liveResponse) ? splitLeadingProse(liveResponse).prose.split(/^\s*\|/m)[0] : liveResponse
                      : savedReply.content || turn.content;
                    const leadInNarrative = isLiveTurn
                      ? streamingLeadIn
                      : turn.leadIn ?? deriveLeadInNarrative(bodyContent);
                    const hostHidden = isLiveTurn && !streamingCardReady;
                    const stocks=isLiveTurn?results.stocks:turn.stocks;
                    const places=isLiveTurn?results.places:turn.places;
                    const layout = messageLayout({ role: "assistant", streaming: isLiveTurn }, activeItem.id === GUITAR_ITEM_ID ? activeItem.sender : assistantName);
                    const hasGmailSources = Boolean(turn.gmailSources && turn.gmailSources.length > 0);
                    const hasFooter = !isLiveTurn && (reactions.length > 0 || Boolean(turn.gmailDraft?.sent) || hasGmailSources);

                    return (
                      <ChatMessage
                        key={turn.id}
                        role={layout.role}
                        author={layout.author}
                        avatar={activeItem.id === GUITAR_ITEM_ID ? (
                          <OpenUISantaLogo variant="guitar" size={48} />
                        ) : undefined}
                        timestamp={isLiveTurn ? undefined : turn.timestamp}
                        streaming={isLiveTurn}
                        toolbarOpen={isPickerOpen}
                        maxWidth={messageBodyMaxWidth(isLiveTurn ? streamingAssistantText : turn.content, isMapSplitOpen)}
                        headerExtra={turn.starred && !isLiveTurn ? (
                          <span title="Starred" style={{ fontSize: 12, color: "#f59e0b" }}>★</span>
                        ) : undefined}
                        footer={hasFooter ? (
                          <>
                            {reactions.length > 0 && (
                              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                                {reactions.map(([emoji, count]) => (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={() =>
                                      setItems((prev) =>
                                        toggleTurnReaction(
                                          prev,
                                          activeItem.id,
                                          turn.id,
                                          emoji,
                                        ),
                                      )
                                    }
                                    style={{
                                      border: "none",
                                      background: "#ffffff",
                                      borderRadius: 9999,
                                      padding: "2px 9px",
                                      fontSize: 12,
                                      cursor: "pointer",
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 4,
                                      boxShadow: "0 1px 3px rgba(0, 0, 0, 0.04)",
                                    }}
                                  >
                                    <span>{emoji}</span>
                                    <span style={{ color: "#6b6b70", fontWeight: 600 }}>
                                      {count}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            )}

                            {turn.gmailDraft?.sent && <ActionStatus state="success" label="Sent" />}

                            {hasGmailSources && (
                              <GmailSourcesFooter
                                turn={turn}
                                isLatestDigest={turn.id === latestDigestTurnId}
                                disabled={digestBusy || isRunning}
                                onOpen={setDrawer}
                                onNext={runDigest}
                              />
                            )}
                          </>
                        ) : undefined}
                      >
                        {isLiveTurn ? <AgentActivity start={run.start} steps={results.steps} thinking={isRunning} answering={!!liveResponse}/>
                          : turn.activity ? <AgentActivity {...turn.activity}/> : null}
                        {leadInNarrative && !stocks && !places ? <FormattedProseMarkdown text={leadInNarrative} /> : null}

                        <div
                          className="oui-renderer-host" data-email-turn={turn.id}
                          aria-hidden={hostHidden || undefined}
                          style={hostHidden ? HIDDEN_HOST_STYLE : undefined}
                        >
                          <DraftTurnContext.Provider
                            value={{
                              chatId: activeItem.id,
                              turnId: turn.id,
                              ...(turn.gmailDraft ? { hostDraftId: turn.gmailDraft.draftId } : {}),
                              ...(isLiveTurn ? liveDraftContext : draftContextByTurn.get(turn.id)),
                            }}
                          >
                            <ScoreMailContext.Provider value={previewScore}>
                            <DocTurnScope chatId={activeItem.id}>
                              {bodyContent && (!(stocks || places) || hasComposer(bodyContent) || (!isOpenUILangProgram(bodyContent) && !/^\s*\|/m.test(bodyContent))) ? (
                                <OpenUIResponseBody
                                  response={bodyContent}
                                  isStreaming={isLiveTurn ? isRunning : false}
                                  onReset={isLiveTurn ? () => setLiveTargetId(null) : undefined}
                                  onVisualReadyChange={isLiveTurn ? setStreamingCardReady : undefined}
                                  onAction={(ev) => {
                                    void handleAction(ev);
                                  }}
                                />
                              ) : null}
                            </DocTurnScope>
                            </ScoreMailContext.Provider>
                          </DraftTurnContext.Provider>
                        </div>

                        <div style={{display:"contents"}} data-email-turn={turn.id}>
                        {stocks?.map(batch=><RendererErrorBoundary key={batch.range+batch.items.map(i=>i.symbol).join(",")}
                          fallback={batch.items.map(i=>i.symbol+" "+(i.ok?i.currentPrice+" "+i.currency:i.error)).join(" · ")}>
                          <StockMarket saved={batch} range={batch.range} symbols={batch.items.map(i=>i.symbol)}/>
                        </RendererErrorBoundary>)}
                        {places?.length ? <RendererErrorBoundary fallback={places.map(p=>p.name+" "+p.address).join(" · ")}>
                          <PlaceCards places={places}/>
                        </RendererErrorBoundary>:null}
                        </div>
                        {/* Floating 3-Action Hover Pill: React, Copy, Star */}
                        {!isLiveTurn && (
                          <div
                            className="oui-hover-pill"
                            data-emoji-popover-root="true"
                            style={{
                              position: "absolute",
                              right: 14,
                              bottom: -18,
                              zIndex: 30,
                              display: "flex",
                              alignItems: "center",
                              gap: 2,
                              background: "#ffffff",
                              border: "1px solid rgba(17, 17, 17, 0.08)",
                              borderRadius: 14,
                              padding: "4px 6px",
                              boxShadow: "0 6px 20px rgba(0, 0, 0, 0.09)",
                            }}
                          >
                            <button
                              type="button"
                              title="Add reaction"
                              aria-label="React"
                              onClick={() => {
                                setOpenPickerTurnId(isPickerOpen ? null : turn.id);
                                setEmojiSearch("");
                              }}
                              style={{
                                width: 26,
                                height: 24,
                                borderRadius: 8,
                                border: "none",
                                background: isPickerOpen ? "#f2f2f0" : "transparent",
                                color: "#52525b",
                                cursor: "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                                <circle cx="12" cy="12" r="10" />
                                <path d="M8 14s1.5 2 4 2 4-2 4-2" />
                                <line x1="9" y1="9" x2="9.01" y2="9" />
                                <line x1="15" y1="9" x2="15.01" y2="9" />
                              </svg>
                            </button>

                            <button
                              type="button"
                              title="Copy message"
                              aria-label="Copy"
                              onClick={() => void handleCopyTurn(turn.id, turn.content)}
                              style={{
                                width: 26,
                                height: 24,
                                borderRadius: 8,
                                border: "none",
                                background: "transparent",
                                color: isCopied ? "#16a34a" : "#52525b",
                                cursor: "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              {isCopied ? (
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                  <polyline points="20 6 9 17 4 12" />
                                </svg>
                              ) : (
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                                  <rect x="9" y="9" width="13" height="13" rx="3" />
                                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                                </svg>
                              )}
                            </button>

                            <button
                              type="button"
                              title={turn.starred ? "Remove star" : "Star message"}
                              aria-label="Star"
                              onClick={() => {
                                setItems((prev) =>
                                  toggleTurnStar(prev, activeItem.id, turn.id),
                                );
                              }}
                              style={{
                                width: 26,
                                height: 24,
                                borderRadius: 8,
                                border: "none",
                                background: "transparent",
                                color: turn.starred ? "#f59e0b" : "#52525b",
                                cursor: "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              <svg
                                width="15"
                                height="15"
                                viewBox="0 0 24 24"
                                fill={turn.starred ? "#f59e0b" : "none"}
                                stroke="currentColor"
                                strokeWidth="1.9"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                              </svg>
                            </button>

                            {isPickerOpen && (
                              <div
                                style={{
                                  position: "absolute",
                                  right: 0,
                                  bottom: 32,
                                  width: 256,
                                  background: "#ffffff",
                                  border: "1px solid rgba(17, 17, 17, 0.08)",
                                  borderRadius: 16,
                                  padding: 10,
                                  boxShadow: "0 14px 36px rgba(0, 0, 0, 0.14)",
                                  display: "grid",
                                  gap: 8,
                                  zIndex: 50,
                                }}
                              >
                                <input
                                  type="text"
                                  value={emojiSearch}
                                  onChange={(e) => setEmojiSearch(e.target.value)}
                                  placeholder="Filter emoji..."
                                  style={{
                                    width: "100%",
                                    border: "none",
                                    background: "#f4f4f2",
                                    borderRadius: 10,
                                    padding: "6px 10px",
                                    fontSize: 12.5,
                                    outline: "none",
                                    color: "#111111",
                                  }}
                                />

                                <div
                                  style={{
                                    display: "flex",
                                    justifyContent: "space-between",
                                    gap: 2,
                                  }}
                                >
                                  {QUICK_EMOJIS.map((em) => (
                                    <button
                                      key={em}
                                      type="button"
                                      onClick={() => {
                                        setItems((prev) =>
                                          toggleTurnReaction(
                                            prev,
                                            activeItem.id,
                                            turn.id,
                                            em,
                                          ),
                                        );
                                        setOpenPickerTurnId(null);
                                      }}
                                      style={{
                                        border: "none",
                                        background: "transparent",
                                        fontSize: 16,
                                        padding: 3,
                                        borderRadius: 6,
                                        cursor: "pointer",
                                      }}
                                    >
                                      {em}
                                    </button>
                                  ))}
                                </div>

                                <div
                                  style={{
                                    borderTop: "1px solid #efefed",
                                    paddingTop: 6,
                                    display: "grid",
                                    gridTemplateColumns: "repeat(8, 1fr)",
                                    gap: 2,
                                  }}
                                >
                                  {emojiGrid.map((em) => (
                                    <button
                                      key={em}
                                      type="button"
                                      onClick={() => {
                                        setItems((prev) =>
                                          toggleTurnReaction(
                                            prev,
                                            activeItem.id,
                                            turn.id,
                                            em,
                                          ),
                                        );
                                        setOpenPickerTurnId(null);
                                      }}
                                      style={{
                                        border: "none",
                                        background: "transparent",
                                        fontSize: 15,
                                        padding: 3,
                                        borderRadius: 6,
                                        cursor: "pointer",
                                      }}
                                    >
                                      {em}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </ChatMessage>
                    );
                  })}

                  {threadError && (
                    <ChatMessage role={messageLayout({ role: "status" }).role} tone="error">
                      {threadError.message}
                    </ChatMessage>
                  )}
                </div>
              )}
            </div>

            {/* Scroll-to-Bottom Pill */}
            {showScrollBtn && (
              <button
                type="button"
                onClick={() => {
                  autoFollowRef.current = true;
                  scrollContainerRef.current?.scrollTo({
                    top: scrollContainerRef.current.scrollHeight,
                    behavior: "smooth",
                  });
                }}
                style={{
                  position: "absolute",
                  left: "50%",
                  bottom: 122,
                  zIndex: 20,
                  transform: "translateX(-50%)",
                  width: 34,
                  height: 34,
                  borderRadius: 9999,
                  border: "none",
                  background: "#ffffff",
                  color: "#111111",
                  boxShadow: "0 4px 12px rgba(0, 0, 0, 0.08)",
                  cursor: "pointer",
                  fontSize: 15,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
                title="Scroll to bottom"
              >
                ↓
              </button>
            )}

            {/* Bottom Floating Two-Tier Composer (active thread view only) */}
            {activeItem && (
              <div
                style={{
                  position: "absolute",
                  left: 0,
                  right: 0,
                  bottom: 16,
                  padding: "0 24px",
                  display: "flex",
                  justifyContent: "center",
                  pointerEvents: "none",
                }}
              >
                <InlineComposer
                  compact
                  popoverPlacement="up"
                  value={commandInput}
                  onChange={setCommandInput}
                  textareaRef={commandInputRef}
                  isRunning={isRunning}
                  selectedModel={selectedModel}
                  onModelChange={onModelChange}
                  onCancel={cancelMessage}
                  onNotify={showToast}
                  placeholder="Ask Anything"
                  onSubmit={({
                    searchMode,
                    canvasMode,
                    attachmentContext,
                    attachmentNames,
                    attachments,
                    documents,
                  }) => {
                    const basePrompt =
                      commandInput.trim() ||
                      (attachmentNames?.length
                        ? `Scan and analyze the attached files (${attachmentNames.join(", ")}).`
                        : "");
                    const hints: string[] = [];
                    if (searchMode) {
                      hints.push(
                        "Use web search to ground answers with verified facts and real images.",
                      );
                    }
                    if (canvasMode) {
                      hints.push("Render an interactive HtmlView canvas.");
                    }
                    if (attachmentContext) {
                      hints.push(attachmentContext);
                    }
                    routeSubmit(
                      basePrompt,
                      false,
                      hints.length > 0 ? hints.join("\n\n") : undefined,
                      attachments,
                      documents,
                    );
                  }}
                />
              </div>
            )}
          </div>

          {activeItem && mapState.places.length > 0 && (
            <div
              aria-hidden={!isMapSplitOpen}
              style={{
                width: isMapSplitOpen ? "44%" : 0,
                minWidth: isMapSplitOpen ? 460 : 0,
                maxWidth: isMapSplitOpen ? 640 : 0,
                height: "100%",
                flexShrink: 0,
                overflow: "hidden",
                opacity: isMapSplitOpen ? 1 : 0,
                transform: isMapSplitOpen ? "translateX(0)" : "translateX(18px)",
                pointerEvents: isMapSplitOpen ? "auto" : "none",
                transition:
                  "width 280ms cubic-bezier(0.22, 1, 0.36, 1), min-width 280ms cubic-bezier(0.22, 1, 0.36, 1), max-width 280ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease, transform 280ms cubic-bezier(0.22, 1, 0.36, 1)",
              }}
            >
              <PlaceMapPanel
                location={mapState.location}
                places={mapState.places}
                activePlaceName={mapState.activePlaceName}
                onSelectPlace={(name) => {
                  setMapState((prev) => ({ ...prev, activePlaceName: name }));
                  showToast(`Focused ${name}`);
                }}
                onSearchArea={(loc) => {
                  void sendCommand(
                    `Find top places in ${loc} and rank them out of 5 with photos, People love this chips, clickable review sources, and cultural context inside ReviewRankCard.`,
                    false,
                  );
                }}
                onClose={() =>
                  setMapState((prev) => ({ ...prev, open: false }))
                }
              />
            </div>
          )}
        </div>
      </main>

      <GmailShareDialog
        open={shareRequest !== null}
        sources={shareRequest?.sources ?? []}
        accountEmail={shareRequest?.meta.account}
        onConfirm={handleShareConfirm}
        onCancel={handleShareCancel}
      />

      <GmailShareDialog
        open={draftConsent !== null}
        sources={draftConsent ? [draftConsent] : []}
        accountEmail={gmail.status?.email}
        purpose="draft-reply"
        onConfirm={() => pendingConsentRef.current?.(true)}
        onCancel={() => pendingConsentRef.current?.(false)}
      />

      <GmailSendModal
        preview={pendingSend?.preview ?? null}
        richDraft={pendingSend?.richDraft}
        onEditRichDraft={edit => {
          if (!pendingSend?.richDraft || sendBusyRef.current) return;
          const richDraft = editRichDraft(pendingSend.richDraft,edit);
          setPendingSend({...pendingSend, richDraft, idempotencyKey:newUuid(),
            preview:{...richDraftPreview(richDraft),scorePdf:pendingSend.preview.scorePdf,reportCsv:pendingSend.preview.reportCsv}});
        }}
        canSend={gmailCanSend}
        busy={sendBusy}
        error={sendError}
        block={pendingSend?.block ?? null}
        onConfirm={() => void confirmSend()}
        onCancel={cancelSend}
      />

      <GmailEmailDrawer
        sources={drawer?.sources ?? []}
        index={drawer?.index ?? null}
        account={gmail.status?.email}
        loadMessage={gmail.loadMessage}
        loadThread={gmail.loadThread}
        onClose={closeDrawer}
        onNavigate={navigateDrawer}
        onDraftReply={handleDraftReply}
        draftNotice={draftNotice}
      />

      <GithubPrDrawer target={githubPr} onClose={closeGithubPr} />

      <SearchWorkspaceModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        items={items}
        assistantLabel={assistantLabel}
        onSelectAssistant={openAssistant}
        onSelectConnectors={(app) => {
          router.push(app ? `/connectors?app=${app}` : "/connectors");
        }}
        onSelectThread={(id) => {
          if (id !== selectedId) resetThreadContext();
          setSelectedId(id);
        }}
      />
    </div>
  );
}

export default function CloudChat({
  initialChat,
  initialSearch = false,
}: {
  initialChat?: string;
  initialSearch?: boolean;
}) {
  const [selectedModel, setSelectedModel] = usePersistedModel();

  const llm = useMemo(
    () =>
      fetchLLM({
        url: "/api/chat",
        streamAdapter: vercelAIAdapter(),
        messageFormat: vercelAIMessageFormat,
        body: { model: selectedModel },
      }),
    [selectedModel],
  );

  const storage = useOpenuiCloudStorage({
    token: "/api/frontend-token",
    apiBaseUrl: "https://api.thesys.dev",
    features: { artifact: false },
  });

  return (
    <UiThemeProvider mode="light">
      <ChatProvider llm={llm} storage={storage}>
        <OpenUIWorkspace
          selectedModel={selectedModel}
          onModelChange={setSelectedModel}
          initialChat={initialChat}
          initialSearch={initialSearch}
        />
      </ChatProvider>
    </UiThemeProvider>
  );
}

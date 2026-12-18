"use client";

import Link from "next/link";
import React, {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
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
import { GmailShareDialog } from "@/components/gmail-share-dialog";
import { GmailSourcesPopover, formatShortReceived } from "@/components/gmail-sources-popover";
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
  findComposerProps,
  hasComposer,
  hasResultsTurn,
  lastComposerTurnId,
  NO_DRAFT_TEXT,
  routeSendIntent,
  sendOpenDecision,
} from "@/lib/gmail/send-flow";
import {
  DraftTurnContext,
  markDraftSentInStore,
  publishTurnDraft,
  setDraftStatusInStore,
} from "@/lib/gmail/status-store";
import { GithubPrDrawer, type GithubPrTarget } from "@/components/github/github-pr-drawer";
import { buildDraftProgram, buildReplyContext } from "@/lib/gmail/draft-builder";
import { detectGmailIntent } from "@/lib/gmail/gmail-intent";
import { gmailSearchQuery } from "@/lib/gmail/gmail-search";
import { buildGmailSearchProgram } from "@/lib/gmail/gmail-search-program";
import type { DigestRequest, DigestResult } from "@/hooks/use-gmail";
import {
  buildDigestContext,
  messageSources,
  type GmailSource,
} from "@/lib/gmail/summary-context";
import type { MessageDetail, ThreadDetail } from "@/lib/gmail/types";
import type { ChannelType } from "@/lib/components/channel-frame";
import {
  PlaceMapPanel,
  type MapPlacePin,
} from "@/lib/components/place-map-panel";
import {
  addInboxItem,
  appendThreadTurn,
  loadInboxItems,
  markItemArchived,
  itemSource,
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
import { FormattedProseMarkdown } from "@/components/formatted-prose-markdown";
import { LookupStatus } from "@/components/lookup-status";
import { DemoShowcaseGallery } from "@/components/demo-showcase-gallery";
import { HalftoneWinterDither } from "@/components/halftone-winter-dither";
import { HeroMascot } from "@/components/hero-mascot";
import { InlineComposer } from "@/components/inline-composer";
import { OpenUISantaLogo } from "@/components/openui-santa-logo";
import { library } from "@/lib/library";
import { documentContextFor, type PendingDoc } from "@/lib/documents/chat-context";
import { addDoc, docsReady, isHydrated as isDocsHydrated, removeChat } from "@/lib/documents/doc-store";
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

type SidebarFilter = "all" | "starred";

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
  preview: GmailSendPreview;
  idempotencyKey: string;
  draft?: { draftId: string; turnId: string; origin: "host" | "generated"; threadId?: string; messageId?: string };
  /** Reason sending is unavailable, shown in the modal. */
  block?: SendBlock | null;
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

let composerParser: Parser | null = null;

/** Props of the EmailComposerCard in a saved turn's own program (host data, not card events). */
function composerPropsOf(content: string): Record<string, unknown> | null {
  if (!hasComposer(content)) return null;
  const clean = cleanOpenUIResponse(splitLookupAnnouncement(content).content || content, false);
  const program = splitLeadingProse(clean).program || clean;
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

const SIDEBAR_FILTERS: { id: SidebarFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "starred", label: "Starred" },
];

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
  { children: React.ReactNode; onReset?: () => void },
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
            {this.state.message}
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

/** Reserved conversation opened by the sidebar Personal Assistant entry. */
export const ASSISTANT_ITEM_ID = "assistant-home";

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

const lookupTools = new Set(["universal_lookup", "search_reviews", "search_entity_images", "web_search", "image_search", "lookup_booking_options"]);
const lookupCompleteMessage = "Here’s what I found.";
const lookupAnnouncement = /^(?:let me (?:look up|search for|check)|i(?:['’]ll| will) (?:look up|search for|check)|looking up)\b/i;

function splitLookupAnnouncement(text: string) {
  const clean = text.trimStart();
  const lineEnd = clean.indexOf("\n");
  const firstLine = lineEnd === -1 ? clean : clean.slice(0, lineEnd);
  if (!lookupAnnouncement.test(firstLine)) return { announcement: "", content: text };
  const sentenceEnd = /[.!?](?:\s|$)/.exec(firstLine);
  const end = sentenceEnd ? sentenceEnd.index + 1 : firstLine.length;
  return { announcement: clean.slice(0, end), content: clean.slice(end).trimStart() };
}

function describeLookup(args: string) {
  try {
    const query: unknown = JSON.parse(args)?.query;
    if (typeof query === "string" && query.trim()) {
      return `Looking up information for: ${query.trim().slice(0, 140)}`;
    }
  } catch {
    // Streaming tool arguments may not be complete yet.
  }
  return "Let me look up the latest information and relevant images.";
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
      <RendererErrorBoundary onReset={onReset}>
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
}: {
  selectedModel: string;
  onModelChange: (model: string) => void;
}) {
  const {
    messages,
    isRunning,
    executingToolCallIds,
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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sidebarFilter, setSidebarFilter] = useState<SidebarFilter>("all");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  useEffect(() => {
    const narrow = matchMedia("(max-width: 720px)");
    const resize = () => setSidebarOpen(!narrow.matches);
    const frame = requestAnimationFrame(resize);
    narrow.addEventListener("change", resize);
    return () => {
      cancelAnimationFrame(frame);
      narrow.removeEventListener("change", resize);
    };
  }, []);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchActiveIdx, setSearchActiveIdx] = useState(0);
  const [commandInput, setCommandInput] = useState("");
  const [toast, setToast] = useState<string | null>(null);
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
  const searchModalInputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const autoFollowRef = useRef(true);
  const wasRunningRef = useRef(false);
  const liveAssistantSnapRef = useRef("");
  const lookupDismissedRef = useRef(false);
  const [lookupExitTurnId, setLookupExitTurnId] = useState<string | null>(null);
  const [streamingCardReady, setStreamingCardReady] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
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

  // Draft / send / export state (Requirements 16.10–16.14). Memory only: the
  // original email is never stored; only the draft card program is persisted.
  const draftSessionRef = useRef<DraftSessionState>(emptyDraftSession());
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
  // Sent drafts restored from storage keep their Send locked.
  useEffect(() => {
    for (const item of items) {
      for (const m of item.messages) if (m.gmailDraft?.sent) markDraftSentInStore(m.gmailDraft.draftId);
    }
  }, [items]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    setItems(loadInboxItems());
  }, []);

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
        open: detail?.forceOpen
          ? true
          : hasCoordinates && detail?.autoOpen !== false
            ? true
            : prev.open,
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
    () => items.filter((item) => item.id !== ASSISTANT_ITEM_ID),
    [items],
  );

  const filteredItems = useMemo(() => {
    if (sidebarFilter === "starred") {
      return sidebarItems.filter((item) => item.messages.some((m) => m.starred));
    }
    return sidebarItems;
  }, [sidebarItems, sidebarFilter]);

  const searchFilteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sidebarItems;
    return sidebarItems.filter(
      (item) =>
        (item.subject ?? "").toLowerCase().includes(q) ||
        item.sender.toLowerCase().includes(q) ||
        item.slug.toLowerCase().includes(q) ||
        item.messages.some((m) => m.content.toLowerCase().includes(q)),
    );
  }, [sidebarItems, searchQuery]);

  useEffect(() => {
    if (!searchOpen) return;
    setSearchActiveIdx(0);
    const id = window.setTimeout(() => searchModalInputRef.current?.focus(), 20);
    return () => window.clearTimeout(id);
  }, [searchOpen]);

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
  const streamingAssistantText = useMemo(() => {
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
  }, [messages, liveTargetId]);

  const lookupCall = useMemo(() => {
    if (!liveTargetId) return undefined;
    const lastUser = messages.findLastIndex(({ role }) => role === "user");
    if (lastUser < 0) return undefined;
    return messages.slice(lastUser + 1).flatMap((message) =>
      message.role === "assistant" ? message.toolCalls ?? [] : [],
    ).filter((call) => lookupTools.has(call.function.name)).at(-1);
  }, [messages, liveTargetId]);

  const { announcement, content: lookupResult } = splitLookupAnnouncement(cleanOpenUIResponse(streamingAssistantText, true));
  const isLookupReply = Boolean(lookupCall || announcement);
  const lookupPending = isLookupReply && (
    !lookupResult || !streamingCardReady || Boolean(lookupCall && executingToolCallIds.has(lookupCall.id))
  );
  const lookupMessage = isLookupReply ? (
    lookupPending ? announcement || (lookupCall ? describeLookup(lookupCall.function.arguments) : "") : lookupCompleteMessage
  ) : null;
  const liveResponse = isLookupReply ? lookupResult : streamingAssistantText;
  const streamingLeadIn = useMemo(
    () => (streamingCardReady ? deriveLeadInNarrative(streamingAssistantText) : null),
    [streamingCardReady, streamingAssistantText],
  );

  useEffect(() => {
    if (liveTargetId && streamingAssistantText) {
      liveAssistantSnapRef.current = streamingAssistantText;
    }
  }, [liveTargetId, streamingAssistantText]);

  useEffect(() => {
    const justFinished = wasRunningRef.current && !isRunning;
    wasRunningRef.current = isRunning;
    if (justFinished && liveTargetId) {
      const rawFinalText = liveAssistantSnapRef.current;
      const cleaned = cleanOpenUIResponse(rawFinalText, false) || rawFinalText;
      const { announcement: finalAnnouncement, content: finalText } = splitLookupAnnouncement(cleaned);
      // Consume this run's metadata whether or not the run produced output.
      const pending = pendingTurnMetaRef.current;
      pendingTurnMetaRef.current = null;
      const meta = pending && pending.targetId === liveTargetId ? pending.meta : undefined;
      if (finalText) {
        const id = `turn-a-${Date.now()}`;
        if ((lookupCall || finalAnnouncement) && !lookupDismissedRef.current) {
          setLookupExitTurnId(id);
        }
        setItems((prev) =>
          appendThreadTurn(prev, liveTargetId, {
            id,
            role: "assistant",
            content: finalText,
            timestamp: formatNowTime(),
            lookupStatus: lookupCall || finalAnnouncement ? lookupCompleteMessage : undefined,
            ...(meta?.gmailSources?.length ? { gmailSources: meta.gmailSources } : {}),
            ...(meta?.gmailSources?.length && meta.gmailBatch ? { gmailBatch: meta.gmailBatch } : {}),
          }),
        );
      }
      liveAssistantSnapRef.current = "";
      lookupDismissedRef.current = false;
      setStreamingCardReady(false);
      setLiveTargetId(null);
    }
  }, [isRunning, liveTargetId, lookupCall]);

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
    lookupDismissedRef.current = false;
    pendingTurnMetaRef.current = null;
    setDrawer(null);
    setGithubPr(null);
    setLookupExitTurnId(null);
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
      if (!trimmed || isRunning) return;

      const now = formatNowTime();
      liveAssistantSnapRef.current = "";
      lookupDismissedRef.current = false;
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
            id: `turn-u-${Date.now()}`,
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
            id: `turn-u-${Date.now()}`,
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
        if (lastAssistant && !isFreshUiRequest) {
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
        const docContext = documentContextFor(targetId, trimmed);
        if (docContext) outboundPrompt = `${outboundPrompt}\n\n${docContext}`;
        // IDs, filters, and subjects only (Requirement 17.12).
        const line = contextLine(conversationContext.get(targetId), {
          hasActiveDraft: activeDraftId(draftSessionRef.current, targetId) !== null,
        });
        if (line) outboundPrompt = `${outboundPrompt}\n\n${line}`;
      }

      // Outbound prompt only; the saved user turn above keeps the typed text.
      if (assistantName) {
        outboundPrompt = `${outboundPrompt}\n\n${assistantIdentityLine(assistantName)}`;
      }
      // The connected address only (no other account data), so drafts "to me"
      // get a real recipient and the model knows the app can send.
      if (gmailAccountEmail) {
        outboundPrompt = `${outboundPrompt}\n\nConnected Gmail account: ${gmailAccountEmail}; ${
          gmailCanSend
            ? "sending is available after the user confirms in the app's send preview."
            : "the user can allow sending in Connectors, then confirm each send in the app's preview."
        }`;
      }

      pendingTurnMetaRef.current = turnMeta && targetId ? { targetId, meta: turnMeta } : null;
      setLiveTargetId(targetId);
      setCommandInput("");
      await processMessage({ role: "user", content: outboundPrompt });
    },
    [activeItem, isRunning, processMessage, switchToNewThread, assistantName, gmailAccountEmail, gmailCanSend, guards, showToast],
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
    (draftId: string, fields: DraftFields | null, opts: { toSelf?: boolean } = {}): string | null => {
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
      draftSessionRef.current = setActiveDraft(session, entry.chatId, draftId);
      if (opts.toSelf && !entry.account) {
        return gmailState === "expired" ? GMAIL_EXPIRED_TEXT : GMAIL_NOT_CONNECTED_TEXT;
      }
      const decision = sendOpenDecision(entry, sendStatusInput);
      if (decision.kind === "reply") return decision.block.label;
      setSendError(null);
      setPendingSend({
        preview: {
          mode: "reply",
          from: entry.account || gmailAccountEmail,
          to: entry.to,
          ...(entry.cc.length ? { cc: entry.cc } : {}),
          subject: entry.subject,
          body: entry.body,
        },
        idempotencyKey: entry.idempotencyKey,
        draft: {
          draftId,
          turnId: entry.turnId,
          origin: entry.origin,
          ...(entry.threadId ? { threadId: entry.threadId } : {}),
          ...(entry.messageId ? { messageId: entry.messageId } : {}),
        },
        block: decision.block,
      });
      conversationContext.dispatch(entry.chatId, { type: "draft", draftId });
      conversationContext.dispatch(entry.chatId, { type: "pending", pending: { kind: "send", turnId: entry.turnId } });
      return null;
    },
    [gmailAccountEmail, gmailState, sendStatusInput],
  );

  /** "Email me these places": exports the latest place results to the user's own address. */
  const startExport = useCallback(
    async (typed: string, resultsTurnId?: string) => {
      const reply = (text: string) => appendLocalExchange(typed, text, true);
      const turns = activeItem?.messages ?? [];
      let program: string | null = null;
      let sourceTurnId: string | null = null;
      for (let i = turns.length - 1; i >= 0; i--) {
        const t = turns[i];
        if (t.role !== "assistant") continue;
        // The selected results turn from conversation context, when given.
        if (resultsTurnId && t.id !== resultsTurnId) continue;
        const content = splitLookupAnnouncement(t.content).content || t.content;
        if (/\b(?:DecisionCard|ReviewRankCard)\s*\(/.test(content)) {
          program = splitLeadingProse(cleanOpenUIResponse(content, false)).program;
          sourceTurnId = t.id;
          break;
        }
      }
      if (!program) return reply(NO_EXPORT_RESULTS_TEXT);
      const self = gmail.status?.state === "connected" ? gmail.status.email ?? "" : "";
      if (!self) {
        return reply(gmailState === "expired" ? GMAIL_EXPIRED_TEXT : GMAIL_NOT_CONNECTED_TEXT);
      }
      const stale = guards.exportBuild.begin(activeItem?.id ?? null);
      // Loaded on demand to keep the schema and export builder out of the main chunk.
      const [{ extractExportItems, buildResultsEmail }, spec] = await Promise.all([
        import("@/lib/gmail/export-email"),
        import("@/generated/spec.json"),
      ]);
      if (stale(activeChatIdRef.current)) return;
      const schema = (spec as unknown as { schema: Parameters<typeof extractExportItems>[1] }).schema;
      const exportItems = extractExportItems(program, schema);
      if (exportItems.length === 0) return reply(NO_EXPORT_RESULTS_TEXT);
      const email = buildResultsEmail(exportItems, { title: exportTitle(program) ?? "Your results" });
      if (activeItem) setItems((prev) => appendThreadTurn(prev, activeItem.id, localUserTurn(typed)));
      setCommandInput("");
      setSendError(null);
      setPendingSend({
        preview: { mode: "export", from: self, to: [self], subject: email.subject, body: email.text, html: email.html },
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
      const places = extractExportItems(program, schema).map((item) => ({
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

  const cancelSend = useCallback(() => {
    if (sendBusyRef.current) return;
    setPendingSend(null);
    setSendError(null);
    conversationContext.dispatch(activeChatIdRef.current, { type: "pending", pending: null });
  }, []);

  const confirmSend = useCallback(async () => {
    const p = pendingSend;
    if (!p || sendBusyRef.current) return;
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
        ? { to: p.preview.to, subject: p.preview.subject, body: p.preview.body, html: p.preview.html, idempotencyKey: p.idempotencyKey }
        : {
            to: p.preview.to,
            ...(p.preview.cc?.length ? { cc: p.preview.cc } : {}),
            subject: p.preview.subject,
            body: p.preview.body,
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
          setItems((prev) => (origin === "host" ? markDraftTurnSent(prev, id) : markTurnDraftSent(prev, turnId)));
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
  }, [pendingSend, showToast]);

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

  // Single entry point for both composers: local naming intents first, then
  // Gmail intents, then normal chat. Naming intents ignore attachments,
  // search, and canvas options; Gmail intents never run with attachments.
  const routeSubmit = useCallback(
    (
      text: string,
      forceNewChannel: boolean,
      extraModelContext?: string,
      attachments?: ThreadAttachment[],
      documents?: PendingDoc[],
    ) => {
      if (isRunning) return;
      const typed = commandInput.trim();
      // Send / export / reply-to-email requests run locally (no /api/chat).
      // "send it" is checked first, before naming, Gmail search, and digests.
      const action = typed && !(attachments && attachments.length > 0) ? detectActionIntent(typed) : null;
      if (action?.kind === "send") {
        handleTypedAction(action, typed);
        return;
      }
      if (typed && handleNameIntent(typed)) return;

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
        void runDigest({ mode: intent.kind === "unread" ? "unread" : "new" }, typed, {
          clearInput: true,
          onNotConnected,
        });
        return;
      }

      void sendCommand(text, forceNewChannel, extraModelContext, attachments, undefined, documents);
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

  const handleShareCancel = useCallback(() => {
    // Drop the fetched messages from memory; nothing is sent or committed.
    setShareRequest(null);
    showToast("Nothing was shared.");
  }, [showToast]);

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
          const reason = openSendForDraft(draftId, draftFieldsFrom(params));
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
          let session = applyDraftEdit(draftSessionRef.current, draftId, fields, newUuid);
          if (entry.status !== "sent" && !activeDraftId(session, entry.chatId)) {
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

  const isStreamingActiveItem = Boolean(
    liveTargetId && activeItem && liveTargetId === activeItem.id && (isRunning || streamingAssistantText),
  );

  const isMapSplitOpen = Boolean(
    mapState.open && activeItem && mapState.places.length > 0,
  );

  const activeCount = useMemo(
    () => sidebarItems.filter((i) => i.status === "needs_reply").length,
    [sidebarItems],
  );

  const emojiGrid = useMemo(() => {
    const q = emojiSearch.trim().toLowerCase();
    const all = [...QUICK_EMOJIS, ...MORE_EMOJIS];
    if (!q) return MORE_EMOJIS;
    return all;
  }, [emojiSearch]);

  return (
    <div
      style={{
        height: "100vh",
        width: "100%",
        display: "flex",
        background: "#f7f7f8",
        color: "#18181b",
        overflow: "hidden",
      }}
    >
      {/* Single Unified Extending Sidebar (Anchored 60px rail extends smoothly to 256px) */}
      <aside
        aria-label="Workspace Navigation"
        className="oui-workspace-sidebar"
        data-expanded={sidebarOpen}
        style={{
          width: sidebarOpen ? 256 : 60,
          flexShrink: 0,
          background: "#f7f7f8",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          minHeight: 0,
          overflow: sidebarOpen ? "hidden" : "visible",
          position: "relative",
          zIndex: 30,
          transition: "width 240ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      >
        <div
          style={{
            width: "100%",
            display: "flex",
            flexDirection: "column",
            minHeight: 0,
            flex: 1,
          }}
        >
          {/* Top Logo + Seamless Collapse/Open Control */}
          <div
            style={{
              height: 52,
              padding: "0 12px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              flexShrink: 0,
            }}
          >
            <button
              type="button"
              className="oui-sidebar-logo-btn"
              aria-label={sidebarOpen ? "Home" : "Open sidebar"}
              onClick={() => {
                if (!sidebarOpen) {
                  setSidebarOpen(true);
                } else {
                  resetThreadContext();
                  setSelectedId(null);
                }
              }}
              style={{
                height: 36,
                minWidth: 36,
                borderRadius: 10,
                border: "none",
                background: "transparent",
                color: "#18181b",
                cursor: "pointer",
                padding: 0,
                display: "flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <span
                style={{
                  width: 36,
                  height: 36,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <OpenUISantaLogo size={27} />
              </span>

              {!sidebarOpen && (
                <span className="oui-logo-tooltip">Open sidebar</span>
              )}

              <span
                style={{
                  fontSize: 17,
                  fontWeight: 650,
                  color: "#111111",
                  letterSpacing: "-0.03em",
                  fontFamily:
                    'Inter, -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif',
                  whiteSpace: "nowrap",
                  opacity: sidebarOpen ? 1 : 0,
                  width: sidebarOpen ? "auto" : 0,
                  overflow: "hidden",
                  transition: "opacity 160ms ease",
                }}
              >
                OpenUI
              </span>
            </button>

            <button
              type="button"
              className="oui-sidebar-btn"
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
              onClick={() => setSidebarOpen(false)}
              style={{
                width: 28,
                height: 28,
                borderRadius: 8,
                border: "none",
                background: "transparent",
                color: "#52525b",
                cursor: "pointer",
                display: sidebarOpen ? "inline-flex" : "none",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="4" />
                <path d="M9 3v18" />
                <path d="m16 9-3 3 3 3" />
              </svg>
            </button>
          </div>

          {/* Seamless Anchored Navigation (Z.ai Home + Search + Threads + Personal Assistant + Connectors) */}
          <div style={{ padding: "2px 12px 8px", display: "grid", gap: 3, flexShrink: 0 }}>
            <button
              type="button"
              className="oui-sidebar-btn"
              title="Home"
              onClick={() => {
                resetThreadContext();
                setSelectedId(null);
              }}
              style={{
                width: "100%",
                height: 36,
                border: "none",
                background: !selectedId ? "rgba(15, 23, 42, 0.06)" : "transparent",
                color: "#18181b",
                padding: 0,
                borderRadius: 10,
                fontSize: 13,
                fontWeight: 550,
                letterSpacing: "-0.014em",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                overflow: "hidden",
              }}
            >
              <span
                style={{
                  width: 36,
                  height: 36,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                {/* Z.ai-style seamless Home icon */}
                <svg width="16.5" height="16.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3.5 10.5 12 3.5l8.5 7v9a1.5 1.5 0 0 1-1.5 1.5h-4v-5.5a3 3 0 0 0-6 0V21H5a1.5 1.5 0 0 1-1.5-1.5v-9Z" />
                </svg>
              </span>
              <span
                style={{
                  whiteSpace: "nowrap",
                  opacity: sidebarOpen ? 1 : 0,
                  transition: "opacity 160ms ease",
                }}
              >
                Home
              </span>
            </button>

            <button
              type="button"
              className="oui-sidebar-btn"
              title="Search chats (Ctrl+Shift+K)"
              onClick={() => setSearchOpen(true)}
              style={{
                width: "100%",
                height: 36,
                border: "none",
                background: searchOpen ? "rgba(15, 23, 42, 0.06)" : "transparent",
                color: "#3f3f46",
                padding: 0,
                borderRadius: 10,
                fontSize: 13,
                fontWeight: 500,
                letterSpacing: "-0.012em",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                overflow: "hidden",
              }}
            >
              <span
                style={{
                  width: 36,
                  height: 36,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="11" cy="11" r="7.5" />
                  <path d="m20.5 20.5-3.8-3.8" />
                </svg>
              </span>
              <span
                style={{
                  whiteSpace: "nowrap",
                  opacity: sidebarOpen ? 1 : 0,
                  transition: "opacity 160ms ease",
                }}
              >
                Search chats
              </span>
            </button>

            <button
              type="button"
              className="oui-sidebar-btn"
              title="Threads"
              onClick={() => {
                if (!sidebarOpen) {
                  setSidebarOpen(true);
                } else if (
                  (!activeItem || activeItem.id === ASSISTANT_ITEM_ID) &&
                  sidebarItems.length > 0
                ) {
                  if (activeItem) resetThreadContext();
                  setSelectedId(sidebarItems[0].id);
                }
              }}
              style={{
                width: "100%",
                height: 36,
                border: "none",
                background:
                  activeItem && activeItem.id !== ASSISTANT_ITEM_ID
                    ? "rgba(15, 23, 42, 0.06)"
                    : "transparent",
                color: "#3f3f46",
                padding: 0,
                borderRadius: 10,
                fontSize: 13,
                fontWeight: 500,
                letterSpacing: "-0.012em",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                overflow: "hidden",
              }}
            >
              <span
                style={{
                  position: "relative",
                  width: 36,
                  height: 36,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
                {activeCount > 0 && (
                  <span
                    style={{
                      position: "absolute",
                      top: 3,
                      right: 3,
                      width: 7,
                      height: 7,
                      borderRadius: 9999,
                      background: "#22c55e",
                      border: "1.5px solid #f7f7f8",
                    }}
                  />
                )}
              </span>
              <span
                style={{
                  whiteSpace: "nowrap",
                  opacity: sidebarOpen ? 1 : 0,
                  transition: "opacity 160ms ease",
                }}
              >
                Threads
              </span>
            </button>

            <button
              type="button"
              className="oui-sidebar-btn"
              title={assistantLabel}
              aria-current={selectedId === ASSISTANT_ITEM_ID ? "page" : undefined}
              onClick={openAssistant}
              style={{
                width: "100%",
                height: 36,
                border: "none",
                background:
                  selectedId === ASSISTANT_ITEM_ID ? "rgba(15, 23, 42, 0.06)" : "transparent",
                color: "#3f3f46",
                padding: 0,
                borderRadius: 10,
                fontSize: 13,
                fontWeight: 500,
                letterSpacing: "-0.012em",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                overflow: "hidden",
              }}
            >
              <span
                style={{
                  width: 36,
                  height: 36,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 3.5l1.9 4.6 4.6 1.9-4.6 1.9-1.9 4.6-1.9-4.6-4.6-1.9 4.6-1.9z" />
                  <path d="M19 15.5l.8 1.7 1.7.8-1.7.8-.8 1.7-.8-1.7-1.7-.8 1.7-.8z" />
                </svg>
              </span>
              <span
                style={{
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  opacity: sidebarOpen ? 1 : 0,
                  transition: "opacity 160ms ease",
                }}
              >
                {assistantLabel}
              </span>
            </button>

            <Link
              href="/connectors"
              className="oui-sidebar-btn"
              title="Connectors"
              style={{
                width: "100%",
                height: 36,
                border: "none",
                background: "transparent",
                color: "#3f3f46",
                padding: 0,
                borderRadius: 10,
                fontSize: 13,
                fontWeight: 500,
                letterSpacing: "-0.012em",
                textDecoration: "none",
                display: "flex",
                alignItems: "center",
                overflow: "hidden",
              }}
            >
              <span
                style={{
                  width: 36,
                  height: 36,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 2v5" />
                  <path d="M15 2v5" />
                  <path d="M6 7h12v4a6 6 0 0 1-12 0V7z" />
                  <path d="M12 17v5" />
                </svg>
              </span>
              <span
                style={{
                  whiteSpace: "nowrap",
                  opacity: sidebarOpen ? 1 : 0,
                  transition: "opacity 160ms ease",
                }}
              >
                Connectors
              </span>
            </Link>
          </div>

          {/* Smoothly Revealed Thread Filters & List when Sidebar Extends */}
          <div
            aria-hidden={!sidebarOpen}
            style={{
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              opacity: sidebarOpen ? 1 : 0,
              pointerEvents: sidebarOpen ? "auto" : "none",
              overflow: "hidden",
              transition: "opacity 160ms ease",
            }}
          >
            <div style={{ width: 256, display: "flex", flexDirection: "column", minHeight: 0, flex: 1 }}>
              <div style={{ display: "flex", gap: 6, padding: "4px 12px 4px" }}>
                {SIDEBAR_FILTERS.map((f) => {
                  const active = sidebarFilter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setSidebarFilter(f.id)}
                      style={{
                        border: active ? "1px solid #18181b" : "1px solid transparent",
                        borderRadius: 9999,
                        padding: "3.5px 11px",
                        fontSize: 11.5,
                        fontWeight: 600,
                        letterSpacing: "-0.01em",
                        cursor: "pointer",
                        background: active ? "#18181b" : "transparent",
                        color: active ? "#ffffff" : "#71717a",
                      }}
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>

              <div
                style={{
                  padding: "6px 14px 4px",
                  fontSize: 11,
                  fontWeight: 600,
                  color: "#8e8e93",
                  letterSpacing: "-0.01em",
                }}
              >
                All
              </div>

              <div style={{ flex: 1, overflowY: "auto", padding: "2px 10px 12px" }}>
                {filteredItems.map((item) => {
                  const selected = activeItem?.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className="oui-sidebar-btn"
                      onClick={() => {
                        if (item.id !== selectedId) {
                          resetThreadContext();
                        }
                        setSelectedId(item.id);
                      }}
                      style={{
                        width: "100%",
                        textAlign: "left",
                        border: "none",
                        background: selected ? "rgba(15, 23, 42, 0.06)" : "transparent",
                        color: selected ? "#18181b" : "#3f3f46",
                        borderRadius: 9,
                        padding: "6.5px 10px",
                        marginBottom: 2,
                        fontSize: 12.75,
                        fontWeight: selected ? 600 : 470,
                        letterSpacing: "-0.012em",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                      }}
                    >
                      <span
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          minWidth: 0,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="#8e8e93" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                        </svg>
                        <span
                          style={{
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {item.subject || item.slug}
                        </span>
                        {SEEDED_INBOX_ITEMS.some((seed) => seed.id === item.id) && (
                          <span
                            title="Sample conversation, not real account data"
                            style={{ flexShrink: 0, fontSize: 10, color: "#8e8e93", border: "1px solid #e5e5ea", borderRadius: 999, padding: "0 6px", lineHeight: "16px" }}
                          >
                            Sample
                          </span>
                        )}
                      </span>

                      {item.messages.some((m) => m.starred) && (
                        <span style={{ fontSize: 11, color: "#f59e0b", flexShrink: 0 }}>★</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Canvas Stage (100% Full Height & Width with Seamless Top-to-Bottom Gradient) */}
      <main
        style={{
          flex: 1,
          minWidth: 0,
          height: "100%",
          borderLeft: "1px solid rgba(15, 23, 42, 0.06)",
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
          position: "relative",
          backgroundColor: !activeItem ? "#FAF9F7" : "#FAFAFC",
          backgroundImage: !activeItem
            ? "none"
            : "radial-gradient(120% 85% at 50% 0%, #E3EEF9 0%, #F3F5F8 46%, #ECEEF3 100%)",
        }}
      >
        {/* Clean Minimal Top Header (Zero Top-Right Model Dropdown) */}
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
            position: "relative",
            zIndex: 10,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            {activeItem ? (
              <button
                type="button"
                className="oui-workspace-header-label"
                title="Open chat search"
                onClick={() => setSearchOpen(true)}
              >
                {activeItem.id === ASSISTANT_ITEM_ID
                  ? assistantLabel
                  : activeItem.subject || activeItem.slug}
              </button>
            ) : (
              <span className="oui-workspace-header-label">OpenUI</span>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {toast && (
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  background: "#18181b",
                  color: "#ffffff",
                  padding: "4px 11px",
                  borderRadius: 9999,
                }}
              >
                {toast}
              </span>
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
          {!activeItem ? (
            /* Vertically Centered Welcome Hero w/ Christmas Village Halftone Ordered-Dither Matrix */
            <div
              key="welcome-stage"
              className="oui-winter-home"
            >
              {/* Atmospheric 8x8 Bayer Ordered-Dithered Winter Scenery Layer */}
              <HalftoneWinterDither />

              {/* Center-Aligned Mascot + Heading + Prompt Bar + Immediate Demo Filters */}
              <div className="oui-winter-content">
                <div className="oui-winter-hero">
                  <HeroMascot />
                  <h2>What can I help with?</h2>

                  <InlineComposer
                    value={commandInput}
                    onChange={setCommandInput}
                    textareaRef={commandInputRef}
                    isRunning={isRunning}
                    selectedModel={selectedModel}
                    onModelChange={onModelChange}
                    onCancel={cancelMessage}
                    onNotify={showToast}
                    placeholder="Describe an interface, dashboard, or experience..."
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
              {activeItem.messages.map((turn, index) => {
                if (turn.role === "user") {
                  const hasAttachments = Boolean(turn.attachments && turn.attachments.length > 0);
                  return (
                    <div
                      key={turn.id}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "flex-end",
                        gap: 8,
                      }}
                    >
                      {hasAttachments && (
                        <div
                          style={{
                            display: "flex",
                            flexWrap: "wrap",
                            justifyContent: "flex-end",
                            gap: 8,
                            maxWidth: "min(100%, 42rem)",
                          }}
                        >
                          {turn.attachments!.map((att, idx) =>
                            att.kind === "image" && att.previewUrl ? (
                              <img
                                key={`${att.name}-${idx}`}
                                src={att.previewUrl}
                                alt={att.name}
                                title={att.name}
                                style={{
                                  maxWidth: 210,
                                  maxHeight: 150,
                                  borderRadius: 14,
                                  objectFit: "cover",
                                  border: "1px solid rgba(15, 23, 42, 0.08)",
                                  boxShadow: "0 4px 14px rgba(15, 23, 42, 0.08)",
                                  display: "block",
                                }}
                              />
                            ) : (
                              <span
                                key={`${att.name}-${idx}`}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 6,
                                  padding: "5px 10px",
                                  borderRadius: 10,
                                  background: "rgba(255, 255, 255, 0.92)",
                                  border: "1px solid rgba(228, 228, 231, 0.9)",
                                  fontSize: 12,
                                  fontWeight: 550,
                                  color: "#18181b",
                                }}
                              >
                                <span>{att.name}</span>
                                <span style={{ fontSize: 11, color: "#71717a" }}>· {att.summary}</span>
                              </span>
                            ),
                          )}
                        </div>
                      )}

                      <div className="oui-chat-bubble oui-user-chat-bubble">
                        {turn.content}
                      </div>
                    </div>
                  );
                }

                const reactions = Object.entries(turn.reactions ?? {});
                const isPickerOpen = openPickerTurnId === turn.id;
                const isCopied = copiedTurnId === turn.id;
                const isWideStageTurn = /\b(?:HtmlView|ChannelFrame|ChatMockCard|DynamicIslandCard|DecisionCard|ReviewRankCard|EntityDeepDiveCard|NextSteps)\s*\(/.test(turn.content);
                const hasSelfFramedCard = /\b(?:HtmlView|ChannelFrame|ChatMockCard|DynamicIslandCard)\s*\(/.test(turn.content);
                const savedReply = splitLookupAnnouncement(turn.content);
                if (savedReply.announcement && !savedReply.content && activeItem.messages[index + 1]?.role === "assistant") {
                  return null;
                }
                const leadInNarrative = turn.leadIn ?? deriveLeadInNarrative(savedReply.content || turn.content);

                return (
                  <div
                    key={turn.id}
                    className="oui-msg-row"
                    data-toolbar-open={isPickerOpen ? "true" : "false"}
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: 12,
                    }}
                  >
                    <OpenUISantaLogo size={28} />

                    <div
                      style={{
                        flex: 1,
                        minWidth: 0,
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "flex-start",
                        gap: 5,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          paddingLeft: 2,
                        }}
                      >
                        <span
                          style={{
                            fontSize: 12,
                            fontWeight: 550,
                            color: "#111111",
                          }}
                        >
                          {assistantName ?? "OpenUI"}
                        </span>
                        <span style={{ fontSize: 11.5, color: "#98989e" }}>
                          {turn.timestamp}
                        </span>
                        {turn.starred && (
                          <span
                            title="Starred"
                            style={{ fontSize: 11.5, color: "#f59e0b" }}
                          >
                            ★
                          </span>
                        )}
                      </div>

                      {/* Muse Narrative Lead-In Bubble + Interactive Card Surface */}
                      {lookupExitTurnId === turn.id ? (
                        <LookupStatus message={lookupCompleteMessage} onDismiss={() => setLookupExitTurnId(null)} />
                      ) : leadInNarrative && (
                        <div
                          style={{
                            maxWidth: "min(100%, 42rem)",
                            background: "#EAECEF",
                            color: "#111111",
                            borderRadius: "18px 18px 18px 4px",
                            padding: "10px 15px",
                            marginBottom: 4,
                          }}
                        >
                          <FormattedProseMarkdown text={leadInNarrative} />
                        </div>
                      )}

                      <div
                        style={{
                          position: "relative",
                          maxWidth: isMapSplitOpen
                            ? 1400
                            : isWideStageTurn
                              ? 960
                              : 736,
                          width: "100%",
                          transition: "max-width 300ms cubic-bezier(0.22, 1, 0.36, 1)",
                        }}
                      >
                        <div
                          className="oui-renderer-host"
                          style={{
                            background: hasSelfFramedCard ? "transparent" : "#FFFFFF",
                            borderRadius: 22,
                            padding: hasSelfFramedCard ? 0 : "18px 22px",
                            border: hasSelfFramedCard ? "none" : "1px solid rgba(15, 23, 42, 0.06)",
                            boxShadow: hasSelfFramedCard
                              ? "none"
                              : "0 10px 30px rgba(15, 23, 42, 0.05)",
                            fontSize: 15.5,
                            fontWeight: 500,
                            lineHeight: 1.58,
                            letterSpacing: "-0.014em",
                            color: "#111111",
                            WebkitFontSmoothing: "antialiased",
                          }}
                        >
                          <DraftTurnContext.Provider
                            value={{
                              chatId: activeItem.id,
                              turnId: turn.id,
                              ...(turn.gmailDraft ? { hostDraftId: turn.gmailDraft.draftId } : {}),
                            }}
                          >
                            <DocTurnScope chatId={activeItem.id}>
                              <OpenUIResponseBody
                                response={savedReply.content || turn.content}
                                isStreaming={false}
                                onAction={(ev) => {
                                  void handleAction(ev);
                                }}
                              />
                            </DocTurnScope>
                          </DraftTurnContext.Provider>
                        </div>

                        {/* Floating 3-Action Hover Pill: React, Copy, Star */}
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
                      </div>

                      {reactions.length > 0 && (
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", paddingTop: 2 }}>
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

                      {turn.gmailDraft?.sent && (
                        <div style={{ paddingTop: reactions.length > 0 ? 0 : 2 }}>
                          <ActionStatus state="success" label="Sent" />
                        </div>
                      )}

                      {turn.gmailSources && turn.gmailSources.length > 0 && (() => {
                        const n = turn.gmailSources.length;
                        const batch = turn.gmailBatch;
                        const label =
                          batch?.kind === "new"
                            ? `${n} new ${n === 1 ? "message" : "messages"}`
                            : undefined;
                        let next: { text: string; req: DigestRequest; display: string } | null = null;
                        if (batch && turn.id === latestDigestTurnId) {
                          if (batch.kind === "new" && batch.remaining > 0) {
                            next = {
                              text: `Next 5 · ${batch.remaining} remaining`,
                              req: { mode: "continue" },
                              display: "Show the next emails",
                            };
                          } else if (
                            (batch.kind === "latest" || batch.kind === "older") &&
                            batch.nextPageToken
                          ) {
                            next = {
                              text: "Load 5 older",
                              req: { mode: "older", pageToken: batch.nextPageToken },
                              display: "Show older emails",
                            };
                          } else if (batch.kind === "unread" && batch.nextPageToken) {
                            next = {
                              text: "Next 5 unread",
                              req: { mode: "unread", pageToken: batch.nextPageToken },
                              display: "Show more unread emails",
                            };
                          }
                        }
                        const nextDisabled = digestBusy || isRunning;
                        return (
                          <div
                            style={{
                              paddingTop: reactions.length > 0 ? 0 : 2,
                              display: "flex",
                              alignItems: "center",
                              gap: 4,
                              flexWrap: "wrap",
                            }}
                          >
                            <GmailSourcesPopover
                              sources={turn.gmailSources}
                              onOpen={(_source, index) => {
                                const sources = turn.gmailSources ?? [];
                                if (index >= 0 && index < sources.length) setDrawer({ sources, index });
                              }}
                              label={label}
                            />
                            {next && (
                              <button
                                type="button"
                                disabled={nextDisabled}
                                aria-disabled={nextDisabled}
                                onClick={() => {
                                  if (next) void runDigest(next.req, next.display);
                                }}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  border: "none",
                                  background: "transparent",
                                  color: "#6b6b70",
                                  fontSize: 12.5,
                                  fontWeight: 550,
                                  padding: "4px 8px",
                                  borderRadius: 9999,
                                  lineHeight: 1.3,
                                  cursor: nextDisabled ? "not-allowed" : "pointer",
                                  opacity: nextDisabled ? 0.55 : 1,
                                }}
                              >
                                {next.text}
                              </button>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                );
              })}

              {/* Original OpenUI "Working" Shimmer OR Streaming OpenUI Surface */}
              {isStreamingActiveItem && (
                <>
                  {!lookupMessage && (!streamingAssistantText || !streamingCardReady) && (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "flex-end",
                        gap: 10,
                        padding: "4px 0",
                      }}
                    >
                      <OpenUISantaLogo size={28} />
                      <span className="oui-working-shimmer">
                        {executingToolCallIds.size > 0
                          ? "Searching..."
                          : "Working"}
                      </span>
                    </div>
                  )}

                  {(liveResponse || lookupMessage) && (
                    <div
                      style={
                        streamingCardReady || lookupMessage
                          ? {
                              display: "flex",
                              alignItems: "flex-start",
                              gap: 12,
                            }
                          : {
                              position: "absolute",
                              width: 0,
                              height: 0,
                              overflow: "hidden",
                              opacity: 0,
                              pointerEvents: "none",
                            }
                      }
                      aria-hidden={!streamingCardReady && !lookupMessage}
                    >
                      <OpenUISantaLogo size={28} />

                      <div
                        style={{
                          flex: 1,
                          minWidth: 0,
                          display: "flex",
                          flexDirection: "column",
                          alignItems: "flex-start",
                          gap: 5,
                        }}
                      >
                        <div style={{ paddingLeft: 2 }}>
                          <span
                            style={{
                              fontSize: 12,
                              fontWeight: 550,
                              color: "#111111",
                            }}
                          >
                            {assistantName ?? "OpenUI"}
                          </span>
                        </div>

                        {lookupMessage ? <LookupStatus message={lookupMessage} pending={lookupPending} live onDismiss={() => { lookupDismissedRef.current = true; }} /> : streamingLeadIn && (
                          <div
                            style={{
                              maxWidth: "min(100%, 42rem)",
                              background: "#EAECEF",
                              color: "#111111",
                              borderRadius: "18px 18px 18px 4px",
                              padding: "10px 15px",
                              marginBottom: 4,
                            }}
                          >
                            <FormattedProseMarkdown text={streamingLeadIn ?? ""} />
                          </div>
                        )}

                        <div
                          className="oui-renderer-host"
                          aria-hidden={!streamingCardReady || lookupPending}
                          style={{
                            ...(lookupMessage && lookupPending ? { position: "absolute", visibility: "hidden", pointerEvents: "none" } : {}),
                            maxWidth: isMapSplitOpen
                              ? 1400
                              : /\b(?:HtmlView|ChannelFrame|ChatMockCard|DynamicIslandCard|DecisionCard|ReviewRankCard|EntityDeepDiveCard|NextSteps)\s*\(/.test(streamingAssistantText)
                                ? 960
                                : 736,
                            width: "100%",
                            transition: "max-width 300ms cubic-bezier(0.22, 1, 0.36, 1)",
                            background: /\b(?:HtmlView|ChannelFrame|ChatMockCard|DynamicIslandCard)\s*\(/.test(streamingAssistantText)
                              ? "transparent"
                              : "#FFFFFF",
                            borderRadius: 22,
                            padding: /\b(?:HtmlView|ChannelFrame|ChatMockCard|DynamicIslandCard)\s*\(/.test(streamingAssistantText)
                              ? 0
                              : "18px 22px",
                            border: /\b(?:HtmlView|ChannelFrame|ChatMockCard|DynamicIslandCard)\s*\(/.test(streamingAssistantText)
                              ? "none"
                              : "1px solid rgba(15, 23, 42, 0.06)",
                            boxShadow: /\b(?:HtmlView|ChannelFrame|ChatMockCard|DynamicIslandCard)\s*\(/.test(streamingAssistantText)
                              ? "none"
                              : "0 10px 30px rgba(15, 23, 42, 0.05)",
                            fontSize: 15.5,
                            fontWeight: 500,
                            lineHeight: 1.58,
                            letterSpacing: "-0.014em",
                            color: "#111111",
                            WebkitFontSmoothing: "antialiased",
                          }}
                        >
                          {liveResponse && <DocTurnScope chatId={liveTargetId ?? undefined}><OpenUIResponseBody
                            response={liveResponse}
                            isStreaming={isRunning}
                            onReset={() => setLiveTargetId(null)}
                            onVisualReadyChange={setStreamingCardReady}
                            onAction={(ev) => {
                              void handleAction(ev);
                            }}
                          /></DocTurnScope>}
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}

              {threadError && (
                <div
                  style={{
                    background: "#fef2f2",
                    color: "#991b1b",
                    borderRadius: 18,
                    padding: "10px 14px",
                    fontSize: 13,
                  }}
                >
                  {threadError.message}
                </div>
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
              placeholder="Ask a follow-up or type @ for connectors..."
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

      {/* Image 1 Floating Search Chats Modal */}
      {searchOpen && (
        <div
          role="dialog"
          aria-label="Search chats"
          className="oui-fade-in"
          onClick={() => setSearchOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 80,
            background: "rgba(244, 244, 243, 0.56)",
            backdropFilter: "blur(8px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
          }}
        >
          <div
            className="oui-modal-pop"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "min(92vw, 540px)",
              maxHeight: "min(76vh, 560px)",
              background: "#ffffff",
              borderRadius: 22,
              border: "1px solid rgba(17, 17, 17, 0.06)",
              boxShadow: "0 24px 64px rgba(0, 0, 0, 0.14)",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >
            {/* Search Input Header */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "14px 18px",
                borderBottom: "1px solid #f0f0ef",
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6b6b70" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="7.5" />
                <path d="m20.5 20.5-3.8-3.8" />
              </svg>
              <input
                ref={searchModalInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchActiveIdx(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setSearchActiveIdx((i) =>
                      searchFilteredItems.length > 0 ? (i + 1) % searchFilteredItems.length : 0,
                    );
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setSearchActiveIdx((i) =>
                      searchFilteredItems.length > 0
                        ? (i - 1 + searchFilteredItems.length) % searchFilteredItems.length
                        : 0,
                    );
                  } else if (e.key === "Enter" && searchFilteredItems[searchActiveIdx]) {
                    e.preventDefault();
                    const picked = searchFilteredItems[searchActiveIdx];
                    if (picked.id !== selectedId) resetThreadContext();
                    setSelectedId(picked.id);
                    setSearchOpen(false);
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    setSearchOpen(false);
                  }
                }}
                placeholder="Search chats"
                style={{
                  flex: 1,
                  border: "none",
                  outline: "none",
                  background: "transparent",
                  fontSize: 14.5,
                  fontWeight: 500,
                  color: "#111111",
                }}
              />
              <button
                type="button"
                aria-label="Close search"
                onClick={() => setSearchOpen(false)}
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 9999,
                  border: "none",
                  background: "transparent",
                  color: "#52525b",
                  cursor: "pointer",
                  fontSize: 16,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                ×
              </button>
            </div>

            {/* Recent Section */}
            <div style={{ padding: "10px 12px 14px", overflowY: "auto", flex: 1 }}>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 500,
                  color: "#8e8e93",
                  padding: "2px 10px 8px",
                }}
              >
                {searchQuery.trim() ? "Matches" : "Recent"}
              </div>

              {searchFilteredItems.length === 0 ? (
                <div style={{ padding: "24px 12px", textAlign: "center", fontSize: 13, color: "#8e8e93" }}>
                  No matching chats
                </div>
              ) : (
                <div style={{ display: "grid", gap: 2 }}>
                  {searchFilteredItems.map((item, idx) => {
                    const highlighted = idx === searchActiveIdx;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onMouseEnter={() => setSearchActiveIdx(idx)}
                        onClick={() => {
                          if (item.id !== selectedId) resetThreadContext();
                          setSelectedId(item.id);
                          setSearchOpen(false);
                        }}
                        style={{
                          width: "100%",
                          border: "none",
                          background: highlighted ? "#f0f0f2" : "transparent",
                          borderRadius: 9999,
                          padding: "9px 14px",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 12,
                          cursor: "pointer",
                          textAlign: "left",
                        }}
                      >
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 11,
                            minWidth: 0,
                          }}
                        >
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#6b6b70" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                          </svg>
                          <span
                            style={{
                              fontSize: 13.5,
                              fontWeight: 500,
                              color: "#111111",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {item.subject || item.slug}
                          </span>
                          {SEEDED_INBOX_ITEMS.some((seed) => seed.id === item.id) && (
                            <span
                              title="Sample conversation, not real account data"
                              style={{ flexShrink: 0, fontSize: 10, color: "#8e8e93", border: "1px solid #e5e5ea", borderRadius: 999, padding: "0 6px", lineHeight: "16px" }}
                            >
                              Sample
                            </span>
                          )}
                        </span>
                        <span style={{ fontSize: 12, color: "#8e8e93", flexShrink: 0 }}>
                          {item.timestamp}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CloudChat() {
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
        />
      </ChatProvider>
    </UiThemeProvider>
  );
}

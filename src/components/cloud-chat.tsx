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
  markItemSent,
  SEEDED_INBOX_ITEMS,
  toggleTurnReaction,
  toggleTurnStar,
  type InboxItem,
  type ThreadAttachment,
} from "@/lib/inbox-store";
import { DemoShowcaseGallery } from "@/components/demo-showcase-gallery";
import { HalftoneWinterDither } from "@/components/halftone-winter-dither";
import { InlineComposer } from "@/components/inline-composer";
import { OpenUISantaLogo } from "@/components/openui-santa-logo";
import { WinterScene } from "@/components/winter-scene";
import { library } from "@/lib/library";
import { parseMessage } from "@openuidev/lang-core";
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

function formatNowTime(): string {
  return new Date().toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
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

function deriveLeadInNarrative(content: string): string | null {
  const clean = cleanOpenUIResponse(content, false);
  if (!isOpenUILangProgram(clean)) return null;
  if (/\bEntityDeepDiveCard\s*\(/.test(clean)) {
    return null;
  }
  if (/\bEmailComposerCard\s*\(/.test(clean)) {
    return "I pulled the thread details and drafted your email below—edit recipients or tone anytime.";
  }
  if (/\b(?:ReviewRankCard|DecisionCard)\s*\(/.test(clean)) {
    const hasSpatialPins =
      /\b(?:lat\s*:|nearbyVenues\s*:)/.test(clean) &&
      !/"product"\s*(?:\)|,)/.test(clean);
    return hasSpatialPins
      ? "I pulled verified reviews and mapped the locations—click any thumbnail, title, or Pin on map to inspect."
      : null;
  }
  if (/\bChatMockCard\s*\(/.test(clean)) {
    return "Here's your interactive conversation mockup—click any message to react, reply, edit, or simulate a response.";
  }
  if (/\bDynamicIslandCard\s*\(/.test(clean)) {
    return "Loaded the interactive iOS Dynamic Island—tap any activity pill on the right to preview transitions.";
  }
  if (/\bHtmlView\s*\(/.test(clean)) {
    return "Built a live interactive canvas below—click Fullscreen anytime to expand edge-to-edge.";
  }
  if (/\bChannelFrame\s*\(/.test(clean)) {
    return "Staged the message summary and suggested actions below.";
  }
  return null;
}

function renderInlineMarkdownNodes(text: string, keyPrefix: string): React.ReactNode[] {
  const tokenRegex =
    /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))/g;
  const parts = text.split(tokenRegex);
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

function FormattedProseMarkdown({ text }: { text: string }) {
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
    <div
      className="oui-prose-markdown"
      style={{
        fontSize: 15.5,
        fontWeight: 500,
        lineHeight: 1.58,
        letterSpacing: "-0.014em",
        color: "#111111",
        WebkitFontSmoothing: "antialiased",
      }}
    >
      {blocks}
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
          response={cleanText || response}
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

  const [items, setItems] = useState<InboxItem[]>(SEEDED_INBOX_ITEMS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sidebarFilter, setSidebarFilter] = useState<SidebarFilter>("all");
  const [sidebarOpen, setSidebarOpen] = useState(true);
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
  const [streamingCardReady, setStreamingCardReady] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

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

  const filteredItems = useMemo(() => {
    if (sidebarFilter === "starred") {
      return items.filter((item) => item.messages.some((m) => m.starred));
    }
    return items;
  }, [items, sidebarFilter]);

  const searchFilteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        (item.subject ?? "").toLowerCase().includes(q) ||
        item.sender.toLowerCase().includes(q) ||
        item.slug.toLowerCase().includes(q) ||
        item.messages.some((m) => m.content.toLowerCase().includes(q)),
    );
  }, [items, searchQuery]);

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
      const finalText = cleanOpenUIResponse(rawFinalText, false) || rawFinalText;
      if (finalText) {
        setItems((prev) =>
          appendThreadTurn(prev, liveTargetId, {
            id: `turn-a-${Date.now()}`,
            role: "assistant",
            content: finalText,
            timestamp: formatNowTime(),
          }),
        );
      }
      liveAssistantSnapRef.current = "";
      setStreamingCardReady(false);
      setLiveTargetId(null);
    }
  }, [isRunning, liveTargetId]);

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
    setLiveTargetId(null);
    setMapState({
      open: false,
      location: "",
      places: [],
      activePlaceName: null,
    });
    switchToNewThread();
  }, [isRunning, cancelMessage, switchToNewThread]);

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
    const remaining = filteredItems.filter((i) => i.id !== activeItem.id);
    setItems((prev) => markItemArchived(prev, activeItem.id));
    resetThreadContext();
    setSelectedId(remaining.length > 0 ? remaining[0].id : null);
    showToast(`Archived #${activeItem.slug}`);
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
    ) => {
      const trimmed = promptText.trim();
      if (!trimmed || isRunning) return;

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
        const slugBase = trimmed
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
          .slice(0, 24);
        const created: InboxItem = {
          id: `ch-${Date.now()}`,
          slug: slugBase || "new-thread",
          channel: "gmail",
          sender: "OpenUI",
          handleOrEmail: "workspace",
          subject: trimmed.slice(0, 64),
          timestamp: now,
          status: "needs_reply",
          messages: [
            {
              id: `turn-u-${Date.now()}`,
              role: "user",
              content: trimmed,
              timestamp: now,
              attachments,
            },
          ],
        };
        setItems((prev) => addInboxItem(prev, created));
        setSelectedId(created.id);
        targetId = created.id;
      } else {
        targetId = activeItem.id;
        const lastAssistant = [...activeItem.messages]
          .reverse()
          .find((m) => m.role === "assistant");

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

      setLiveTargetId(targetId);
      setCommandInput("");
      await processMessage({ role: "user", content: outboundPrompt });
    },
    [activeItem, isRunning, processMessage, switchToNewThread],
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
          if (activeItem) setItems((prev) => markItemSent(prev, activeItem.id));
          const to = typeof params.to === "string" ? params.to : "recipient";
          showToast(`Sent Gmail to ${to}`);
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
          const text = typeof params.text === "string" ? params.text : "";
          if (text && navigator.clipboard) {
            await navigator.clipboard.writeText(text);
            showToast("Copied draft to clipboard");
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
    [activeItem, handleArchiveActive, sendCommand, showToast],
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
    () => items.filter((i) => i.status === "needs_reply").length,
    [items],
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
                <OpenUISantaLogo size={25} />
              </span>

              {!sidebarOpen && (
                <span className="oui-logo-tooltip">Open sidebar</span>
              )}

              <span
                style={{
                  fontSize: 13.5,
                  fontWeight: 600,
                  color: "#18181b",
                  letterSpacing: "-0.02em",
                  whiteSpace: "nowrap",
                  opacity: sidebarOpen ? 1 : 0,
                  width: sidebarOpen ? "auto" : 0,
                  overflow: "hidden",
                  transition: "opacity 160ms ease",
                }}
              >
                companion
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

          {/* Seamless Anchored Navigation (Z.ai Home + Search + Threads + Gallery) */}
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
                } else if (!activeItem && items.length > 0) {
                  setSelectedId(items[0].id);
                }
              }}
              style={{
                width: "100%",
                height: 36,
                border: "none",
                background: activeItem ? "rgba(15, 23, 42, 0.06)" : "transparent",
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

            <Link
              href="/gallery"
              className="oui-sidebar-btn"
              title="Component Gallery"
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
                  <rect x="3" y="3" width="7" height="7" rx="2" />
                  <rect x="14" y="3" width="7" height="7" rx="2" />
                  <rect x="3" y="14" width="7" height="7" rx="2" />
                  <rect x="14" y="14" width="7" height="7" rx="2" />
                </svg>
              </span>
              <span
                style={{
                  whiteSpace: "nowrap",
                  opacity: sidebarOpen ? 1 : 0,
                  transition: "opacity 160ms ease",
                }}
              >
                Gallery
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
          backgroundColor: "#FAFAFC",
          backgroundImage: !activeItem
            ? [
                "linear-gradient(180deg, #FAFAFC 0%, rgba(250, 250, 252, 0.94) 22%, rgba(250, 250, 252, 0) 48%)",
                "radial-gradient(54% 40% at 54% 44%, rgba(226, 232, 240, 0.34) 0%, transparent 74%)",
              ].join(", ")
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
            borderBottom: activeItem ? "1px solid rgba(15, 23, 42, 0.06)" : "none",
            background: activeItem ? "rgba(255, 255, 255, 0.56)" : "transparent",
            backdropFilter: activeItem ? "blur(8px)" : "none",
            gap: 12,
            position: "relative",
            zIndex: 10,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            <span
              style={{
                fontSize: 13.5,
                fontWeight: 600,
                letterSpacing: "-0.018em",
                color: "#18181b",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {activeItem ? activeItem.subject || activeItem.slug : "companion"}
            </span>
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
              className="slide-stage-enter"
              style={{
                position: "relative",
                minHeight: "100%",
                width: "100%",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
              }}
            >
              <WinterScene />

              {/* Expansive Hero Halftone Ordered-Dithering Backdrop */}
              <div
                aria-hidden="true"
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  right: 0,
                  height: "min(620px, 76vh)",
                  overflow: "hidden",
                  pointerEvents: "none",
                  zIndex: 1,
                  maskImage:
                    "linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.42) 18%, rgba(0,0,0,1) 42%, rgba(0,0,0,1) 70%, rgba(0,0,0,0) 100%)",
                  WebkitMaskImage:
                    "linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.42) 18%, rgba(0,0,0,1) 42%, rgba(0,0,0,1) 70%, rgba(0,0,0,0) 100%)",
                }}
              >
                <HalftoneWinterDither />
              </div>

              {/* Center-Aligned Mascot + Heading + Prompt Bar + Immediate Demo Filters */}
              <div
                style={{
                  position: "relative",
                  zIndex: 2,
                  width: "100%",
                  paddingTop: "clamp(110px, 21vh, 215px)",
                  paddingBottom: 72,
                  paddingLeft: 24,
                  paddingRight: 24,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  textAlign: "center",
                  overflowX: "hidden",
                }}
              >
                <div
                  style={{
                    position: "relative",
                    zIndex: 2,
                    width: "100%",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    textAlign: "center",
                  }}
                >
                  <div style={{ marginBottom: 14 }}>
                    <OpenUISantaLogo size={78} alt="OpenUI Santa Mascot" />
                  </div>

                  <h2
                    style={{
                      margin: "0 0 22px",
                      fontSize: 25,
                      fontWeight: 600,
                      letterSpacing: "-0.025em",
                      color: "#18181b",
                      fontFamily:
                        'Inter, -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif',
                    }}
                  >
                    What can I help with?
                  </h2>

                  <InlineComposer
                    value={commandInput}
                    onChange={setCommandInput}
                    textareaRef={commandInputRef}
                    isRunning={isRunning}
                    selectedModel={selectedModel}
                    onModelChange={onModelChange}
                    onCancel={cancelMessage}
                    onNotify={showToast}
                    popoverPlacement="down"
                    onSubmit={({
                      searchMode,
                      canvasMode,
                      attachmentContext,
                      attachmentNames,
                      attachments,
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
                      void sendCommand(
                        basePrompt,
                        true,
                        hints.length > 0 ? hints.join("\n\n") : undefined,
                        attachments,
                      );
                    }}
                  />
                </div>

                {/* Demos Section Directly Below Prompt Bar */}
                <div
                  style={{
                    position: "relative",
                    zIndex: 2,
                    width: "100%",
                  }}
                >
                  <DemoShowcaseGallery />
                </div>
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
              {activeItem.messages.map((turn) => {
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

                      <div
                        style={{
                          maxWidth: "min(100%, 42rem)",
                          background: "#CBE4FF",
                          color: "#0B2545",
                          border: "1px solid rgba(10, 132, 255, 0.18)",
                          borderRadius: "18px 18px 4px 18px",
                          padding: "10px 15px",
                          fontSize: 13.5,
                          fontWeight: 500,
                          lineHeight: 1.48,
                          letterSpacing: "-0.012em",
                          WebkitFontSmoothing: "antialiased",
                        }}
                      >
                        {turn.content}
                      </div>
                    </div>
                  );
                }

                const reactions = Object.entries(turn.reactions ?? {});
                const isPickerOpen = openPickerTurnId === turn.id;
                const isCopied = copiedTurnId === turn.id;
                const isWideStageTurn = /\b(?:HtmlView|ChannelFrame|ChatMockCard|DynamicIslandCard|DecisionCard|ReviewRankCard|EntityDeepDiveCard|NextSteps)\s*\(/.test(turn.content);
                const hasSelfFramedCard = /\b(?:HtmlView|ChannelFrame|ChatMockCard|DynamicIslandCard|EntityDeepDiveCard)\s*\(/.test(turn.content);
                const leadInNarrative = turn.leadIn ?? deriveLeadInNarrative(turn.content);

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
                          OpenUI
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
                      {leadInNarrative && (
                        <div
                          style={{
                            maxWidth: "min(100%, 42rem)",
                            background: "#EAECEF",
                            color: "#111111",
                            borderRadius: "18px 18px 18px 4px",
                            padding: "10px 15px",
                            fontSize: 14,
                            fontWeight: 480,
                            lineHeight: 1.5,
                            letterSpacing: "-0.012em",
                            marginBottom: 4,
                          }}
                        >
                          {leadInNarrative}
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
                          <OpenUIResponseBody
                            response={turn.content}
                            isStreaming={false}
                            onAction={(ev) => {
                              void handleAction(ev);
                            }}
                          />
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
                    </div>
                  </div>
                );
              })}

              {/* Original OpenUI "Working" Shimmer OR Streaming OpenUI Surface */}
              {isStreamingActiveItem && (
                <>
                  {(!streamingAssistantText || !streamingCardReady) && (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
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

                  {streamingAssistantText && (
                    <div
                      style={
                        streamingCardReady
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
                      aria-hidden={!streamingCardReady}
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
                            OpenUI
                          </span>
                        </div>

                        {streamingCardReady && deriveLeadInNarrative(streamingAssistantText) && (
                          <div
                            style={{
                              maxWidth: "min(100%, 42rem)",
                              background: "#EAECEF",
                              color: "#111111",
                              borderRadius: "18px 18px 18px 4px",
                              padding: "10px 15px",
                              fontSize: 14,
                              fontWeight: 480,
                              lineHeight: 1.5,
                              letterSpacing: "-0.012em",
                              marginBottom: 4,
                            }}
                          >
                            {deriveLeadInNarrative(streamingAssistantText)}
                          </div>
                        )}

                        <div
                          className="oui-renderer-host"
                          style={{
                            maxWidth: isMapSplitOpen
                              ? 1400
                              : /\b(?:HtmlView|ChannelFrame|ChatMockCard|DynamicIslandCard|DecisionCard|ReviewRankCard|EntityDeepDiveCard|NextSteps)\s*\(/.test(streamingAssistantText)
                                ? 960
                                : 736,
                            width: "100%",
                            transition: "max-width 300ms cubic-bezier(0.22, 1, 0.36, 1)",
                            background: /\b(?:HtmlView|ChannelFrame|ChatMockCard|DynamicIslandCard|EntityDeepDiveCard)\s*\(/.test(streamingAssistantText)
                              ? "transparent"
                              : "#FFFFFF",
                            borderRadius: 22,
                            padding: /\b(?:HtmlView|ChannelFrame|ChatMockCard|DynamicIslandCard|EntityDeepDiveCard)\s*\(/.test(streamingAssistantText)
                              ? 0
                              : "18px 22px",
                            border: /\b(?:HtmlView|ChannelFrame|ChatMockCard|DynamicIslandCard|EntityDeepDiveCard)\s*\(/.test(streamingAssistantText)
                              ? "none"
                              : "1px solid rgba(15, 23, 42, 0.06)",
                            boxShadow: /\b(?:HtmlView|ChannelFrame|ChatMockCard|DynamicIslandCard|EntityDeepDiveCard)\s*\(/.test(streamingAssistantText)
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
                          <OpenUIResponseBody
                            response={streamingAssistantText}
                            isStreaming={isRunning}
                            onReset={() => setLiveTargetId(null)}
                            onVisualReadyChange={setStreamingCardReady}
                            onAction={(ev) => {
                              void handleAction(ev);
                            }}
                          />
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
                void sendCommand(
                  basePrompt,
                  false,
                  hints.length > 0 ? hints.join("\n\n") : undefined,
                  attachments,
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

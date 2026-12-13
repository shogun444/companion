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
  resetInboxDemo,
  SEEDED_INBOX_ITEMS,
  toggleTurnReaction,
  toggleTurnStar,
  type InboxItem,
} from "@/lib/inbox-store";
import { library } from "@/lib/library";
import { MODEL_OPTIONS } from "@/lib/models";
import {
  copyPngDataUrlToClipboard,
  deleteSnap,
  downloadPngDataUrl,
  loadSavedSnaps,
  type SavedSnap,
} from "@/lib/saved-snaps";
import { OPENUI_LOGO } from "@/lib/starters";
import { parseMessage } from "@openuidev/lang-core";
import { ThemeProvider as IntelligentThemeProvider } from "@openuidev/intelligent-ui-library";
import { Renderer, type ActionEvent } from "@openuidev/react-lang";
import {
  ChatProvider,
  fetchLLM,
  ModelSwitcher,
  ThemeProvider as UiThemeProvider,
  useOpenuiCloudStorage,
  useThread,
  useThreadList,
  vercelAIAdapter,
  vercelAIMessageFormat,
} from "@openuidev/react-ui";

type MainView = "channel" | "snaps";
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

function OpenUIMascot({ size = 28 }: { size?: number }) {
  return (
    <img
      src={OPENUI_LOGO}
      alt="OpenUI"
      style={{
        width: size,
        height: size,
        objectFit: "contain",
        display: "block",
        flexShrink: 0,
      }}
    />
  );
}

/**
 * Custom SVG illustrations for the 3 entry cards on the initial screen.
 */
function EntryCardIllustration({ kind }: { kind: "triage" | "reviews" | "canvas" }) {
  if (kind === "triage") {
    return (
      <svg width="160" height="92" viewBox="0 0 160 92" fill="none" aria-hidden="true">
        <rect x="28" y="8" width="104" height="24" rx="10" fill="#f7f7f6" />
        <rect x="22" y="18" width="116" height="28" rx="12" fill="#fbfbfa" />
        <g filter="url(#triage-shadow)">
          <rect x="14" y="28" width="132" height="44" rx="16" fill="#ffffff" />
        </g>
        <path
          d="M32 54C56 54 78 51 102 47"
          stroke="url(#triage-stroke)"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <path
          d="M112 46L117.5 52.5L131 31"
          stroke="url(#triage-check)"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <defs>
          <linearGradient id="triage-stroke" x1="32" y1="54" x2="102" y2="47" gradientUnits="userSpaceOnUse">
            <stop stopColor="#f59e0b" />
            <stop offset="55%" stopColor="#60a5fa" />
            <stop offset="100%" stopColor="#3b82f6" />
          </linearGradient>
          <linearGradient id="triage-check" x1="112" y1="52" x2="131" y2="31" gradientUnits="userSpaceOnUse">
            <stop stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#38bdf8" />
          </linearGradient>
          <filter id="triage-shadow" x="6" y="24" width="148" height="60" filterUnits="userSpaceOnUse">
            <feDropShadow dx="0" dy="6" stdDeviation="5" floodOpacity="0.06" />
          </filter>
        </defs>
      </svg>
    );
  }

  if (kind === "reviews") {
    return (
      <svg width="168" height="92" viewBox="0 0 168 92" fill="none" aria-hidden="true">
        <defs>
          <radialGradient id="orb-coral" cx="35%" cy="30%" r="70%">
            <stop offset="0%" stopColor="#fde2e8" />
            <stop offset="45%" stopColor="#f472b6" />
            <stop offset="100%" stopColor="#ec4899" />
          </radialGradient>
          <radialGradient id="orb-amber" cx="35%" cy="30%" r="70%">
            <stop offset="0%" stopColor="#fff3d6" />
            <stop offset="50%" stopColor="#fdba74" />
            <stop offset="100%" stopColor="#f97316" />
          </radialGradient>
          <radialGradient id="orb-blue" cx="35%" cy="30%" r="70%">
            <stop offset="0%" stopColor="#dbeafe" />
            <stop offset="48%" stopColor="#3b82f6" />
            <stop offset="100%" stopColor="#1e3a8a" />
          </radialGradient>
          <filter id="orb-badge-shadow" x="102" y="20" width="52" height="52" filterUnits="userSpaceOnUse">
            <feDropShadow dx="0" dy="4" stdDeviation="4" floodOpacity="0.08" />
          </filter>
        </defs>
        <circle cx="42" cy="46" r="22" fill="url(#orb-coral)" stroke="#ffffff" strokeWidth="2.5" />
        <circle cx="72" cy="46" r="22" fill="url(#orb-amber)" stroke="#ffffff" strokeWidth="2.5" />
        <circle cx="102" cy="46" r="22" fill="url(#orb-blue)" stroke="#ffffff" strokeWidth="2.5" />
        <g filter="url(#orb-badge-shadow)">
          <circle cx="128" cy="46" r="20" fill="#ffffff" />
        </g>
        <text
          x="128"
          y="51"
          textAnchor="middle"
          fill="#111111"
          fontSize="13.5"
          fontWeight="650"
          fontFamily="Inter, -apple-system, sans-serif"
        >
          +5
        </text>
      </svg>
    );
  }

  return (
    <svg width="160" height="92" viewBox="0 0 160 92" fill="none" aria-hidden="true">
      <defs>
        <pattern id="dot-canvas" x="0" y="0" width="12" height="12" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1" fill="#e2e2df" />
        </pattern>
        <filter id="pill-shadow" x="28" y="20" width="104" height="58" filterUnits="userSpaceOnUse">
          <feDropShadow dx="0" dy="8" stdDeviation="7" floodOpacity="0.18" />
        </filter>
      </defs>
      <rect x="16" y="10" width="128" height="72" rx="18" fill="url(#dot-canvas)" />
      <g filter="url(#pill-shadow)">
        <rect x="38" y="27" width="84" height="36" rx="18" fill="#18181b" />
      </g>
      <text
        x="80"
        y="49.5"
        textAnchor="middle"
        fill="#ffffff"
        fontSize="13.5"
        fontWeight="600"
        fontFamily="Inter, -apple-system, sans-serif"
      >
        Launch
      </text>
    </svg>
  );
}

const STARTER_CARDS: {
  kind: "triage" | "reviews" | "canvas";
  title: string;
  subtitle: string;
  prompt: string;
}[] = [
  {
    kind: "triage",
    title: "Triage Inbox",
    subtitle: "Compose & send Gmail, Slack, WhatsApp drafts",
    prompt:
      "Draft an email to shadow@main.com and aman@koli.mail.com for a 6-month landing page partnership ($10,000 budget) with a Google Meet link today at 4:00 PM inside ChannelFrame.",
  },
  {
    kind: "reviews",
    title: "Explore Reviews",
    subtitle: "Compare places, products, or animals with photos",
    prompt:
      "Find the top restaurants in Thane and rank them by online reviews out of 5 with People love this, Most Loved / Popular tags, clickable source quotes, and 1 real photo per place inside ReviewRankCard.",
  },
  {
    kind: "canvas",
    title: "Open Canvas",
    subtitle: "Sketch shapes & expand interactive apps fullscreen",
    prompt:
      "Create an interactive Excalidraw-style SketchBoard drawing canvas inside HtmlView with pen, rectangle, circle, line, eraser, undo, and clear tools.",
  },
];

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
    return (
      <div
        style={{
          whiteSpace: "pre-wrap",
          fontSize: 15.5,
          fontWeight: 500,
          lineHeight: 1.58,
          letterSpacing: "-0.014em",
          color: "#111111",
          WebkitFontSmoothing: "antialiased",
        }}
      >
        {cleanText}
      </div>
    );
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
  const [mainView, setMainView] = useState<MainView>("channel");
  const [snaps, setSnaps] = useState<SavedSnap[]>([]);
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

  const commandInputRef = useRef<HTMLInputElement>(null);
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
    const syncSnaps = () => setSnaps(loadSavedSnaps());
    syncSnaps();
    window.addEventListener("smart-inbox:snaps-updated", syncSnaps);
    return () =>
      window.removeEventListener("smart-inbox:snaps-updated", syncSnaps);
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
    if (!el || !autoFollowRef.current) return;
    const raf = window.requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeItem?.messages.length, streamingAssistantText, streamingCardReady, isRunning]);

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
      setMainView("channel");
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
            },
          ],
        };
        setItems((prev) => addInboxItem(prev, created));
        setSelectedId(created.id);
        setMainView("channel");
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
    mapState.open && mainView === "channel" && activeItem && mapState.places.length > 0,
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
        background: "#f4f4f3",
        color: "#111111",
        overflow: "hidden",
      }}
    >
      {/* Far-Left App Rail */}
      <nav
        aria-label="Workspace Navigation"
        style={{
          width: 54,
          flexShrink: 0,
          background: "#f0f0ee",
          borderRight: "1px solid #e7e7e4",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "14px 0",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
          <button
            type="button"
            title="New OpenUI Channel"
            onClick={() => {
              resetThreadContext();
              setSelectedId(null);
              setMainView("channel");
            }}
            style={{
              border: "none",
              background: "transparent",
              cursor: "pointer",
              padding: 2,
              borderRadius: 10,
            }}
          >
            <OpenUIMascot size={28} />
          </button>

          <button
            type="button"
            title="Search chats (Ctrl+Shift+K)"
            onClick={() => setSearchOpen(true)}
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              border: "none",
              background: searchOpen ? "#e5e5e2" : "transparent",
              color: "#111111",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <svg width="16.5" height="16.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="7.5" />
              <path d="m20.5 20.5-3.8-3.8" />
            </svg>
          </button>

          <button
            type="button"
            title="Channels"
            onClick={() => setMainView("channel")}
            style={{
              position: "relative",
              width: 34,
              height: 34,
              borderRadius: 10,
              border: "none",
              background: mainView === "channel" ? "#e5e5e2" : "transparent",
              color: "#111111",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
            {activeCount > 0 && (
              <span
                style={{
                  position: "absolute",
                  top: -2,
                  right: -3,
                  minWidth: 15,
                  height: 15,
                  borderRadius: 9999,
                  background: "#a3e635",
                  color: "#111111",
                  fontSize: 10,
                  fontWeight: 700,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "0 4px",
                }}
              >
                {activeCount}
              </span>
            )}
          </button>

          <button
            type="button"
            title="Saved PNG Snaps"
            onClick={() => setMainView("snaps")}
            style={{
              position: "relative",
              width: 34,
              height: 34,
              borderRadius: 10,
              border: "none",
              background: mainView === "snaps" ? "#e5e5e2" : "transparent",
              color: "#111111",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="4" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <path d="m21 15-5-5L5 21" />
            </svg>
            {snaps.length > 0 && (
              <span
                style={{
                  position: "absolute",
                  top: -2,
                  right: -3,
                  minWidth: 15,
                  height: 15,
                  borderRadius: 9999,
                  background: "#111111",
                  color: "#ffffff",
                  fontSize: 10,
                  fontWeight: 700,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "0 4px",
                }}
              >
                {snaps.length}
              </span>
            )}
          </button>

          <Link
            href="/gallery"
            title="Component Gallery"
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              color: "#52525b",
              textDecoration: "none",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="7" height="7" rx="1.5" />
              <rect x="14" y="3" width="7" height="7" rx="1.5" />
              <rect x="3" y="14" width="7" height="7" rx="1.5" />
              <rect x="14" y="14" width="7" height="7" rx="1.5" />
            </svg>
          </Link>
        </div>

        <div
          title="Personal Workspace"
          style={{
            width: 28,
            height: 28,
            borderRadius: 9999,
            background: "#5c4a38",
            color: "#ffffff",
            fontSize: 12,
            fontWeight: 700,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          S
        </div>
      </nav>

      {/* Collapsible iOS-Style Sidebar (All & Starred filters) with Smooth Slide */}
      <aside
        aria-hidden={!sidebarOpen}
        style={{
          width: sidebarOpen ? 248 : 0,
          flexShrink: 0,
          background: "#f7f7f6",
          borderRight: sidebarOpen ? "1px solid #e7e7e4" : "0px solid transparent",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          minHeight: 0,
          overflow: "hidden",
          opacity: sidebarOpen ? 1 : 0,
          transform: sidebarOpen ? "translateX(0)" : "translateX(-12px)",
          pointerEvents: sidebarOpen ? "auto" : "none",
          transition:
            "width 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease, transform 240ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      >
        <div style={{ width: 248, display: "flex", flexDirection: "column", minHeight: 0, flex: 1 }}>
          {/* Sidebar Header + Top SF Controls */}
          <div style={{ padding: "12px 12px 6px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
            <span style={{ fontSize: 13.5, fontWeight: 700, color: "#111111", letterSpacing: "-0.02em", paddingLeft: 4 }}>
              Workspace
            </span>
            <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
              <button
                type="button"
                title="Search chats"
                onClick={() => setSearchOpen(true)}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 8,
                  border: "none",
                  background: "transparent",
                  color: "#52525b",
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="11" cy="11" r="7.5" />
                  <path d="m20.5 20.5-3.8-3.8" />
                </svg>
              </button>
              <button
                type="button"
                title="Collapse sidebar"
                onClick={() => setSidebarOpen(false)}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 8,
                  border: "none",
                  background: "transparent",
                  color: "#52525b",
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="18" height="18" rx="4" />
                  <path d="M9 3v18" />
                </svg>
              </button>
            </div>
          </div>

          {/* iOS SF-Style Navigation List */}
          <div style={{ padding: "2px 10px 8px", display: "grid", gap: 2 }}>
            <button
              type="button"
              onClick={() => {
                resetThreadContext();
                setSelectedId(null);
                setMainView("channel");
              }}
              style={{
                width: "100%",
                textAlign: "left",
                border: "none",
                background: !selectedId && mainView === "channel" ? "#eaeae7" : "transparent",
                color: "#111111",
                padding: "7px 9px",
                borderRadius: 10,
                fontSize: 13,
                fontWeight: 550,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: 9,
              }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
              <span>New chat</span>
            </button>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              style={{
                width: "100%",
                textAlign: "left",
                border: "none",
                background: "transparent",
                color: "#3f3f46",
                padding: "7px 9px",
                borderRadius: 10,
                fontSize: 13,
                fontWeight: 500,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: 9,
              }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="7.5" />
                <path d="m20.5 20.5-3.8-3.8" />
              </svg>
              <span>Search chats</span>
            </button>

            <button
              type="button"
              onClick={() => setMainView("snaps")}
              style={{
                width: "100%",
                textAlign: "left",
                border: "none",
                background: mainView === "snaps" ? "#eaeae7" : "transparent",
                color: "#3f3f46",
                padding: "7px 9px",
                borderRadius: 10,
                fontSize: 13,
                fontWeight: 500,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 9,
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="18" height="18" rx="4" />
                  <circle cx="8.5" cy="8.5" r="1.5" />
                  <path d="m21 15-5-5L5 21" />
                </svg>
                <span>Saved snaps</span>
              </span>
              {snaps.length > 0 && (
                <span style={{ fontSize: 11, color: "#8e8e93", fontWeight: 600 }}>{snaps.length}</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                resetThreadContext();
                setSelectedId("ios-dynamic-island");
                setMainView("channel");
              }}
              style={{
                width: "100%",
                textAlign: "left",
                border: "none",
                background: activeItem?.id === "ios-dynamic-island" && mainView === "channel" ? "#eaeae7" : "transparent",
                color: "#3f3f46",
                padding: "7px 9px",
                borderRadius: 10,
                fontSize: 13,
                fontWeight: 500,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: 9,
              }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="8" width="18" height="8" rx="4" />
                <circle cx="8.5" cy="12" r="1.2" fill="currentColor" />
              </svg>
              <span>iOS Dynamic Island</span>
            </button>

            <div style={{ display: "flex", gap: 6, padding: "6px 2px 2px" }}>
              {SIDEBAR_FILTERS.map((f) => {
                const active = sidebarFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setSidebarFilter(f.id)}
                    style={{
                      border: "none",
                      borderRadius: 9999,
                      padding: "4px 11px",
                      fontSize: 11.5,
                      fontWeight: 600,
                      cursor: "pointer",
                      background: active ? "#111111" : "transparent",
                      color: active ? "#ffffff" : "#6b6b70",
                    }}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            style={{
              padding: "4px 14px 4px",
              fontSize: 11.5,
              fontWeight: 600,
              color: "#98989e",
            }}
          >
            All
          </div>

          <div style={{ flex: 1, overflowY: "auto", padding: "2px 8px 12px" }}>
            {filteredItems.map((item) => {
              const selected = mainView === "channel" && activeItem?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id !== selectedId) {
                      resetThreadContext();
                    }
                    setSelectedId(item.id);
                    setMainView("channel");
                  }}
                  style={{
                    width: "100%",
                    textAlign: "left",
                    border: "none",
                    background: selected ? "#eaeae7" : "transparent",
                    color: selected ? "#111111" : "#3f3f46",
                    borderRadius: 10,
                    padding: "7px 10px",
                    marginBottom: 2,
                    fontSize: 13,
                    fontWeight: selected ? 600 : 480,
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
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8e8e93" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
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

        <div
          style={{
            width: 248,
            borderTop: "1px solid #e7e7e4",
            padding: "10px 12px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: 11.5,
            color: "#98989e",
          }}
        >
          <span>J/K · E · ⌘K</span>
          <button
            type="button"
            onClick={() => {
              resetThreadContext();
              const reset = resetInboxDemo();
              setItems(reset);
              setSelectedId(null);
              setSidebarFilter("all");
              setMainView("channel");
              showToast("Reset workspace");
            }}
            style={{
              border: "none",
              background: "transparent",
              color: "#6b6b70",
              fontSize: 11.5,
              fontWeight: 600,
              cursor: "pointer",
              padding: "2px 6px",
            }}
          >
            Reset
          </button>
        </div>
      </aside>

      {/* Main Canvas Stage (Muse Soft Sky-to-Alabaster Gradient) */}
      <main
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          position: "relative",
          background:
            "radial-gradient(120% 85% at 50% 0%, #E3EEF9 0%, #F3F5F8 46%, #ECEEF3 100%)",
        }}
      >
        {/* Top Header with Channel Slug, ModelSwitcher & Channel/Snaps Pill */}
        <header
          style={{
            height: 50,
            flexShrink: 0,
            padding: "0 22px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderBottom: "1px solid rgba(15, 23, 42, 0.06)",
            background: "transparent",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            {!sidebarOpen && (
              <button
                type="button"
                title="Show sidebar"
                onClick={() => setSidebarOpen(true)}
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 10,
                  border: "none",
                  background: "#ffffff",
                  boxShadow: "0 2px 8px rgba(0,0,0,0.06)",
                  color: "#52525b",
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="18" height="18" rx="4" />
                  <path d="M9 3v18" />
                </svg>
              </button>
            )}
            <span
              style={{
                fontSize: 13.5,
                fontWeight: 600,
                color: "#111111",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {mainView === "snaps"
                ? "saved-snaps"
                : activeItem
                  ? activeItem.slug
                  : "new-channel"}
            </span>
            {activeItem && mainView === "channel" && (
              <span style={{ fontSize: 12, color: "#98989e", whiteSpace: "nowrap" }}>
                · {channelDisplayName(activeItem.channel)}
              </span>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {toast && (
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  background: "#111111",
                  color: "#ffffff",
                  padding: "4px 11px",
                  borderRadius: 9999,
                }}
              >
                {toast}
              </span>
            )}

            <ModelSwitcher
              models={MODEL_OPTIONS}
              value={selectedModel}
              onValueChange={onModelChange}
            />

            {mapState.places.length > 0 && mainView === "channel" && activeItem && (
              <button
                type="button"
                onClick={() =>
                  setMapState((prev) => ({ ...prev, open: !prev.open }))
                }
                style={{
                  border: "none",
                  borderRadius: 9999,
                  padding: "6px 12px",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer",
                  background: mapState.open ? "#111111" : "#ffffff",
                  color: mapState.open ? "#ffffff" : "#111111",
                  boxShadow: "0 1px 3px rgba(0, 0, 0, 0.06)",
                }}
              >
                {mapState.open ? "Hide Map" : "Show Map"}
              </button>
            )}

            <div
              style={{
                display: "inline-flex",
                background: "#eaeae7",
                padding: 3,
                borderRadius: 9999,
                gap: 2,
              }}
            >
              <button
                type="button"
                onClick={() => setMainView("channel")}
                style={{
                  border: "none",
                  borderRadius: 9999,
                  padding: "4px 12px",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer",
                  background: mainView === "channel" ? "#ffffff" : "transparent",
                  color: mainView === "channel" ? "#111111" : "#6b6b70",
                  boxShadow:
                    mainView === "channel"
                      ? "0 1px 3px rgba(0,0,0,0.06)"
                      : "none",
                }}
              >
                Channel
              </button>
              <button
                type="button"
                onClick={() => setMainView("snaps")}
                style={{
                  border: "none",
                  borderRadius: 9999,
                  padding: "4px 12px",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer",
                  background: mainView === "snaps" ? "#ffffff" : "transparent",
                  color: mainView === "snaps" ? "#111111" : "#6b6b70",
                  boxShadow:
                    mainView === "snaps"
                      ? "0 1px 3px rgba(0,0,0,0.06)"
                      : "none",
                }}
              >
                Snaps ({snaps.length})
              </button>
            </div>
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
          }}
        >
          <div
            style={{
              flex: isMapSplitOpen ? "1 1 56%" : "1 1 100%",
              minWidth: 0,
              display: "flex",
              flexDirection: "column",
              position: "relative",
            }}
          >
            {/* Scrollable Content */}
            <div
              ref={scrollContainerRef}
              onScroll={handleScroll}
              style={{
                flex: 1,
                overflowY: "auto",
                padding: isMapSplitOpen ? "0 0 114px" : "24px 28px 114px",
              }}
            >
          {mainView === "snaps" ? (
            <div className="slide-panel-right" style={{ maxWidth: 860, margin: "0 auto", display: "grid", gap: 16 }}>
              <h2
                className="oui-serif"
                style={{ margin: 0, fontSize: 32, fontWeight: 400, color: "#111111" }}
              >
                Saved Card Snapshots
              </h2>
              {snaps.length === 0 ? (
                <div
                  style={{
                    background: "#ffffff",
                    borderRadius: 24,
                    padding: 28,
                    color: "#6b6b70",
                    fontSize: 14,
                  }}
                >
                  Click <strong>Save PNG</strong> on any ChannelFrame card to
                  save a reusable 2x image here.
                </div>
              ) : (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))",
                    gap: 14,
                  }}
                >
                  {snaps.map((snap) => (
                    <div
                      key={snap.id}
                      style={{
                        background: "#ffffff",
                        borderRadius: 22,
                        padding: 12,
                        display: "grid",
                        gap: 10,
                        boxShadow: "0 2px 12px rgba(0, 0, 0, 0.03)",
                      }}
                    >
                      <img
                        src={snap.dataUrl}
                        alt={`${snap.channel} card from ${snap.sender}`}
                        style={{
                          width: "100%",
                          height: 150,
                          objectFit: "cover",
                          borderRadius: 14,
                        }}
                      />
                      <div>
                        <div style={{ fontSize: 13.5, fontWeight: 600 }}>
                          {snap.sender}
                        </div>
                        <div style={{ fontSize: 12, color: "#98989e" }}>
                          {channelDisplayName(snap.channel)}
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await copyPngDataUrlToClipboard(snap.dataUrl);
                            showToast(ok ? "Copied PNG" : "Use Save");
                          }}
                          style={{
                            flex: 1,
                            border: "none",
                            background: "#f2f2f0",
                            color: "#111111",
                            borderRadius: 9999,
                            padding: "6px 10px",
                            fontSize: 12,
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          Copy
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadPngDataUrl(
                              snap.dataUrl,
                              `${snap.channel}-${snap.id.slice(0, 6)}.png`,
                            )
                          }
                          style={{
                            border: "none",
                            background: "#f7f7f5",
                            color: "#111111",
                            borderRadius: 9999,
                            padding: "6px 10px",
                            fontSize: 12,
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSnaps(deleteSnap(snap.id));
                            showToast("Deleted PNG");
                          }}
                          style={{
                            border: "none",
                            background: "#fff1f2",
                            color: "#b91c1c",
                            borderRadius: 9999,
                            padding: "6px 10px",
                            fontSize: 12,
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          Del
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : !activeItem ? (
            /* Polished Entry Screen ("Start OpenUI from here") */
            <div
              key="welcome-stage"
              className="slide-stage-enter"
              style={{
                maxWidth: 740,
                margin: "60px auto 0",
                display: "grid",
                gap: 28,
                textAlign: "center",
              }}
            >
              <h2
                className="oui-serif"
                style={{
                  margin: 0,
                  fontSize: 44,
                  fontWeight: 400,
                  color: "#c5c5c0",
                }}
              >
                Start OpenUI from here
              </h2>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
                  gap: 16,
                }}
              >
                {STARTER_CARDS.map((card) => (
                  <button
                    key={card.title}
                    type="button"
                    className="oui-entry-card"
                    disabled={isRunning}
                    onClick={() => void sendCommand(card.prompt, true)}
                    style={{
                      border: "none",
                      background: "#ffffff",
                      borderRadius: 26,
                      padding: "24px 20px 22px",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "flex-start",
                      gap: 14,
                      cursor: isRunning ? "not-allowed" : "pointer",
                      boxShadow: "0 2px 14px rgba(0, 0, 0, 0.03)",
                      textAlign: "left",
                    }}
                  >
                    <div
                      style={{
                        width: "100%",
                        display: "flex",
                        justifyContent: "center",
                        paddingTop: 2,
                      }}
                    >
                      <EntryCardIllustration kind={card.kind} />
                    </div>
                    <div style={{ display: "grid", gap: 4 }}>
                      <div
                        style={{
                          fontSize: 15.5,
                          fontWeight: 650,
                          color: "#111111",
                        }}
                      >
                        {card.title}
                      </div>
                      <div
                        style={{
                          fontSize: 12.5,
                          lineHeight: 1.45,
                          color: "#8e8e93",
                        }}
                      >
                        {card.subtitle}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            /* Persistent Multi-Turn Conversation Feed */
            <div
              key={activeItem.id}
              className="slide-stage-enter"
              style={{
                width: "100%",
                maxWidth: isMapSplitOpen ? "none" : 1020,
                margin: isMapSplitOpen ? 0 : "0 auto",
                display: "grid",
                gap: 20,
              }}
            >
              {activeItem.messages.map((turn) => {
                if (turn.role === "user") {
                  return (
                    <div
                      key={turn.id}
                      style={{
                        display: "flex",
                        justifyContent: "flex-end",
                        alignItems: "flex-start",
                        gap: 10,
                      }}
                    >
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
                      <div
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: 9999,
                          background: "#5c4a38",
                          color: "#ffffff",
                          fontSize: 12,
                          fontWeight: 700,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                          marginTop: 3,
                        }}
                      >
                        S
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
                    <OpenUIMascot size={28} />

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
                            ? "none"
                            : isWideStageTurn
                              ? "min(100%, 960px)"
                              : "min(100%, 46rem)",
                          width: "100%",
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
                      <OpenUIMascot size={28} />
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
                      <OpenUIMascot size={28} />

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
                              ? "none"
                              : /\b(?:HtmlView|ChannelFrame|ChatMockCard|DynamicIslandCard|DecisionCard|ReviewRankCard|EntityDeepDiveCard|NextSteps)\s*\(/.test(streamingAssistantText)
                                ? "min(100%, 960px)"
                                : "min(100%, 46rem)",
                            width: "100%",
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
              bottom: 78,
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

        {/* Bottom Floating Pill Composer */}
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 18,
            padding: "0 24px",
            display: "flex",
            justifyContent: "center",
            pointerEvents: "none",
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendCommand(commandInput, false);
            }}
            style={{
              width: "100%",
              maxWidth: 720,
              background: "#ffffff",
              border: "none",
              borderRadius: 9999,
              padding: "7px 8px 7px 14px",
              boxShadow: "0 8px 26px rgba(0, 0, 0, 0.07)",
              display: "flex",
              alignItems: "center",
              gap: 10,
              pointerEvents: "auto",
            }}
          >
            <button
              type="button"
              title="Start a new channel from this prompt"
              disabled={!commandInput.trim() || isRunning}
              onClick={() => void sendCommand(commandInput, true)}
              style={{
                width: 30,
                height: 30,
                borderRadius: 9999,
                border: "none",
                background: "#f2f2f0",
                color: "#111111",
                fontSize: 17,
                cursor:
                  !commandInput.trim() || isRunning
                    ? "not-allowed"
                    : "pointer",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              +
            </button>

            <input
              ref={commandInputRef}
              type="text"
              value={commandInput}
              onChange={(e) => setCommandInput(e.target.value)}
              placeholder="What would you like to accomplish today?"
              style={{
                flex: 1,
                border: "none",
                outline: "none",
                background: "transparent",
                fontSize: 14,
                color: "#111111",
                minWidth: 0,
              }}
            />

            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                color: "#98989e",
                background: "#f4f4f2",
                borderRadius: 8,
                padding: "3px 7px",
                flexShrink: 0,
              }}
            >
              ⌘K
            </span>

            {isRunning ? (
              <button
                type="button"
                onClick={() => cancelMessage()}
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 9999,
                  border: "none",
                  background: "#111111",
                  color: "#ffffff",
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: "pointer",
                  flexShrink: 0,
                }}
                title="Stop"
              >
                ■
              </button>
            ) : (
              <button
                type="submit"
                disabled={!commandInput.trim()}
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 9999,
                  border: "none",
                  background: commandInput.trim() ? "#111111" : "#e5e5e3",
                  color: "#ffffff",
                  fontSize: 14,
                  fontWeight: 700,
                  cursor: commandInput.trim() ? "pointer" : "default",
                  flexShrink: 0,
                }}
                title="Send"
              >
                ↑
              </button>
            )}
          </form>
        </div>
          </div>

          {isMapSplitOpen && (
            <div
              className="slide-panel-right"
              style={{
                flex: "0 0 44%",
                minWidth: 460,
                maxWidth: 640,
                height: "100%",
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
                    setMainView("channel");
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
                          setMainView("channel");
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

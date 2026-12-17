"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  downloadPngDataUrl,
  saveSnap,
  snapElementToPng,
  type SnapChannel,
} from "@/lib/saved-snaps";

export type ChatMockPlatform = string;

type NormalizedPlatform =
  | "telegram"
  | "whatsapp"
  | "imessage"
  | "discord"
  | "slack"
  | "generic";

function normalizePlatform(raw?: string): NormalizedPlatform {
  const val = (raw ?? "telegram").toLowerCase().trim();
  if (val.includes("whats") || val === "wa") return "whatsapp";
  if (val.includes("imessage") || val.includes("apple") || val === "messages" || val === "sms") {
    return "imessage";
  }
  if (val.includes("discord")) return "discord";
  if (val.includes("slack")) return "slack";
  if (val.includes("telegram") || val === "tg") return "telegram";
  if (!val) return "telegram";
  return "generic";
}

export interface ChatMockMessageInput {
  id?: string;
  type?: "message" | "date";
  sender?: "me" | "them";
  senderName?: string;
  text?: string;
  label?: string;
  time?: string;
  read?: boolean;
  edited?: boolean;
  reaction?: string;
  replyToAuthor?: string;
  replyToText?: string;
}

export interface ChatMockSidebarChatInput {
  id: string;
  name: string;
  avatarText?: string;
  status?: string;
  folder?: string;
  unreadCount?: number;
  lastTime?: string;
  lastMessage?: string;
  isLastFromMe?: boolean;
  pinned?: boolean;
}

export interface ChatMockCardProps {
  platform: ChatMockPlatform;
  contactName: string;
  statusText: string;
  avatarText?: string;
  messages: ChatMockMessageInput[];
  simulatedReplies?: string[];
  sidebarChats?: ChatMockSidebarChatInput[];
  themeMode?: "dark" | "light";
  composerPrefill?: string;
}

interface NormalizedMsg {
  id: string;
  type: "message" | "date";
  sender: "me" | "them";
  senderName?: string;
  text: string;
  label: string;
  time: string;
  read: boolean;
  edited: boolean;
  reaction: string | null;
  replyTo: { author: string; text: string } | null;
}

interface NormalizedConvo {
  id: string;
  name: string;
  avatarText: string;
  avatarGradient: string;
  status: string;
  folder: string;
  unreadCount: number;
  lastTime: string;
  lastMessage: string;
  isLastFromMe: boolean;
  pinned: boolean;
  messages: NormalizedMsg[];
}

const AVATAR_GRADIENTS = [
  "linear-gradient(135deg, #f43f5e, #ec4899, #f59e0b)",
  "linear-gradient(135deg, #6366f1, #9333ea)",
  "linear-gradient(135deg, #10b981, #0d9488)",
  "linear-gradient(135deg, #0ea5e9, #2563eb)",
  "linear-gradient(135deg, #f59e0b, #ea580c)",
];

const TG_WALLPAPER_DARK =
  "url(\"data:image/svg+xml,%3Csvg width='120' height='120' viewBox='0 0 120 120' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' stroke='%231e2c3a' stroke-width='1.2' stroke-linecap='round' stroke-linejoin='round' opacity='0.55'%3E%3Cpath d='M18 22l12-5-4 13-3-5-5-3z'/%3E%3Ccircle cx='78' cy='24' r='6'/%3E%3Cpath d='M75 24h6M78 21v6'/%3E%3Cpath d='M25 78c4-6 12-6 16 0-4 6-12 6-16 0z'/%3E%3Ccircle cx='33' cy='78' r='2'/%3E%3Cpath d='M82 72l8 4v8l-8 4-8-4v-8l8-4z'/%3E%3Cpath d='M52 46c3-3 8-3 11 0s3 8 0 11l-5.5 5.5L52 57c-3-3-3-8 0-11z'/%3E%3Cpath d='M16 104h14M20 99v10M26 99v10'/%3E%3Cpath d='M94 102c3-4 9-4 12 0'/%3E%3Ccircle cx='97' cy='97' r='1'/%3E%3Ccircle cx='103' cy='97' r='1'/%3E%3C/g%3E%3C/svg%3E\")";

const TG_WALLPAPER_LIGHT =
  "linear-gradient(135deg, rgba(213, 230, 211, 0.92), rgba(196, 219, 224, 0.92)), url(\"data:image/svg+xml,%3Csvg width='120' height='120' viewBox='0 0 120 120' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' stroke='%2388a68e' stroke-width='1.2' stroke-linecap='round' stroke-linejoin='round' opacity='0.35'%3E%3Cpath d='M18 22l12-5-4 13-3-5-5-3z'/%3E%3Ccircle cx='78' cy='24' r='6'/%3E%3Cpath d='M75 24h6M78 21v6'/%3E%3Cpath d='M25 78c4-6 12-6 16 0-4 6-12 6-16 0z'/%3E%3Ccircle cx='33' cy='78' r='2'/%3E%3Cpath d='M82 72l8 4v8l-8 4-8-4v-8l8-4z'/%3E%3Cpath d='M52 46c3-3 8-3 11 0s3 8 0 11l-5.5 5.5L52 57c-3-3-3-8 0-11z'/%3E%3C/g%3E%3C/svg%3E\")";

const WA_WALLPAPER_DARK =
  "url(\"data:image/svg+xml,%3Csvg width='96' height='96' viewBox='0 0 96 96' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' stroke='%231c2830' stroke-width='1.1' opacity='0.5'%3E%3Ccircle cx='20' cy='22' r='5'/%3E%3Cpath d='M62 18l8 5-4 8-8-5z'/%3E%3Cpath d='M18 68c4-4 10-4 14 0'/%3E%3Cpath d='M68 62v12M62 68h12'/%3E%3C/g%3E%3C/svg%3E\")";

const WA_WALLPAPER_LIGHT =
  "url(\"data:image/svg+xml,%3Csvg width='96' height='96' viewBox='0 0 96 96' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' stroke='%23d4ccc0' stroke-width='1.1' opacity='0.55'%3E%3Ccircle cx='20' cy='22' r='5'/%3E%3Cpath d='M62 18l8 5-4 8-8-5z'/%3E%3Cpath d='M18 68c4-4 10-4 14 0'/%3E%3Cpath d='M68 62v12M62 68h12'/%3E%3C/g%3E%3C/svg%3E\")";

const QUICK_EMOJIS = ["🥺", "😔", "💔", "🙏", "❤️", "😞", "💬", "🫂", "✨", "🤍", "👍", "😂", "🔥", "📞"];

const IMESSAGE_TAPBACKS = ["❤️", "👍", "👎", "HAHA", "!!", "?"];
const DEFAULT_REACTIONS = ["❤️", "🥺", "💔", "🙏", "👍"];

function currentTimeStr(): string {
  return new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function normalizeMessages(raw: ChatMockMessageInput[] | undefined): NormalizedMsg[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((m, idx) => {
    const isDate = m?.type === "date" || (!m?.text && Boolean(m?.label));
    return {
      id: m?.id || `msg-${idx}`,
      type: isDate ? "date" : "message",
      sender: m?.sender === "me" ? "me" : "them",
      senderName: m?.senderName,
      text: m?.text ?? "",
      label: m?.label ?? "Today",
      time: m?.time ?? "1:42 PM",
      read: m?.read ?? true,
      edited: Boolean(m?.edited),
      reaction: m?.reaction ?? null,
      replyTo:
        m?.replyToText && m?.replyToAuthor
          ? { author: m.replyToAuthor, text: m.replyToText }
          : null,
    };
  });
}

function buildFallbackSidebar(
  platform: ChatMockPlatform,
  primary: NormalizedConvo,
): NormalizedConvo[] {
  const mk = (
    id: string,
    name: string,
    status: string,
    folder: string,
    lastTime: string,
    lastMessage: string,
    unreadCount: number,
    isLastFromMe: boolean,
    gradIdx: number,
    extraMsgs: ChatMockMessageInput[],
  ): NormalizedConvo => ({
    id,
    name,
    avatarText: initialsOf(name),
    avatarGradient: AVATAR_GRADIENTS[gradIdx % AVATAR_GRADIENTS.length],
    status,
    folder,
    unreadCount,
    lastTime,
    lastMessage,
    isLastFromMe,
    pinned: false,
    messages: normalizeMessages(extraMsgs),
  });

  if (platform === "discord") {
    return [
      primary,
      mk(
        "design-squad",
        "design-systems",
        "12 online",
        "work",
        "12:50 PM",
        "Updated dark contrast tokens.",
        2,
        false,
        1,
        [
          { type: "date", label: "Today" },
          { sender: "them", senderName: "Maya", text: "Updated dark contrast tokens in Figma.", time: "12:48 PM" },
          { sender: "them", senderName: "Liam", text: "Clean! Reviewing breakpoints now.", time: "12:50 PM" },
        ],
      ),
      mk(
        "alex-dm",
        "Alex Chen",
        "online",
        "personal",
        "11:15 AM",
        "Hope everything cools down soon.",
        0,
        true,
        2,
        [
          { type: "date", label: "Today" },
          { sender: "them", text: "Did you talk to her yet?", time: "11:12 AM" },
          { sender: "me", text: "Just messaged asking to talk whenever she's ready.", time: "11:15 AM", read: true },
        ],
      ),
      mk(
        "ship-alerts",
        "release-bot",
        "APP · verified",
        "work",
        "10:04 AM",
        "v2.14.8 deployed in 38s",
        1,
        false,
        4,
        [
          { type: "date", label: "Today" },
          { sender: "them", text: "Production deploy v2.14.8 succeeded (0 errors).", time: "10:04 AM" },
        ],
      ),
    ];
  }

  return [
    primary,
    mk(
      "design-team",
      "Design Team",
      "8 members, 5 online",
      "work",
      "12:50 PM",
      "Updated dark mode tokens.",
      2,
      false,
      1,
      [
        { type: "date", label: "Today" },
        { sender: "them", senderName: "Maya", text: "Updated dark mode contrast tokens.", time: "12:48 PM" },
        { sender: "them", senderName: "Liam", text: "Looks super clean! Checking mobile now.", time: "12:50 PM" },
      ],
    ),
    mk(
      "alex",
      "Alex",
      "online",
      "personal",
      "11:15 AM",
      "Just messaged her, hoping she replies.",
      0,
      true,
      2,
      [
        { type: "date", label: "Today" },
        { sender: "them", text: "Did you end up talking yet?", time: "11:12 AM" },
        { sender: "me", text: "Just messaged asking if we can talk when she's ready.", time: "11:15 AM", read: true },
      ],
    ),
    mk(
      "devops",
      "DevOps Alerts",
      "bot",
      "work",
      "10:04 AM",
      "Deploy v2.14.8 finished in 42s.",
      1,
      false,
      4,
      [
        { type: "date", label: "Today" },
        { sender: "them", text: "Production deployment v2.14.8 completed in 42s.", time: "10:04 AM" },
      ],
    ),
  ];
}

function DoubleCheckSvg({ color }: { color: string }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" style={{ flexShrink: 0 }}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M2 13l4 4L15 8M9 17l4 4L22 12" />
    </svg>
  );
}

function SingleCheckSvg({ color }: { color: string }) {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" style={{ flexShrink: 0 }}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
    </svg>
  );
}

export function ChatMockCard({
  platform: rawPlatform,
  contactName,
  statusText,
  avatarText,
  messages: rawMessages,
  simulatedReplies,
  sidebarChats,
  themeMode,
  composerPrefill = "",
}: ChatMockCardProps) {
  const platform = normalizePlatform(rawPlatform);
  const snapChannel: SnapChannel =
    platform === "generic" ? "telegram" : platform;

  const rootRef = useRef<HTMLDivElement>(null);
  const messagesScrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const defaultDark = platform === "imessage" ? false : true;
  const [isDark, setIsDark] = useState<boolean>(
    themeMode ? themeMode === "dark" : defaultDark,
  );
  // Single-pane focused chat by default so mockups stream & render fast without redundant inner sidebars.
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(false);
  const [activeChatId, setActiveChatId] = useState<string>("primary");
  const [activeFolder, setActiveFolder] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatSearchQuery, setInChatSearchQuery] = useState("");
  const [draft, setDraft] = useState(composerPrefill);
  const [isTyping, setIsTyping] = useState(false);
  const [replyIdx, setReplyIdx] = useState(0);
  const [replyTarget, setReplyTarget] = useState<NormalizedMsg | null>(null);
  const [editTarget, setEditTarget] = useState<NormalizedMsg | null>(null);
  const [menuTarget, setMenuTarget] = useState<{ msg: NormalizedMsg; x: number; y: number } | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [snapBusy, setSnapBusy] = useState(false);
  const [snapDone, setSnapDone] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [localConvos, setLocalConvos] = useState<Record<string, NormalizedConvo>>({});

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2100);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isFullscreen]);

  const primaryConvo = useMemo<NormalizedConvo>(() => {
    const msgs = normalizeMessages(rawMessages);
    const lastMsg = [...msgs].reverse().find((m) => m.type === "message");
    return {
      id: "primary",
      name: contactName || "Sarah",
      avatarText: avatarText || initialsOf(contactName || "Sarah"),
      avatarGradient: AVATAR_GRADIENTS[0],
      status: statusText || "last seen recently",
      folder: "personal",
      unreadCount: 0,
      lastTime: lastMsg?.time || "1:42 PM",
      lastMessage: lastMsg?.text || "",
      isLastFromMe: lastMsg?.sender === "me",
      pinned: true,
      messages: msgs,
    };
  }, [contactName, avatarText, statusText, rawMessages]);

  const baseConvoList = useMemo<NormalizedConvo[]>(() => {
    if (Array.isArray(sidebarChats) && sidebarChats.length > 0) {
      const extras: NormalizedConvo[] = sidebarChats.map((c, idx) => ({
        id: c.id || `side-${idx}`,
        name: c.name,
        avatarText: c.avatarText || initialsOf(c.name),
        avatarGradient: AVATAR_GRADIENTS[(idx + 1) % AVATAR_GRADIENTS.length],
        status: c.status || "online",
        folder: c.folder || "work",
        unreadCount: c.unreadCount ?? 0,
        lastTime: c.lastTime || "12:15 PM",
        lastMessage: c.lastMessage || "Hey!",
        isLastFromMe: Boolean(c.isLastFromMe),
        pinned: Boolean(c.pinned),
        messages: [
          {
            id: `side-d-${idx}`,
            type: "date",
            sender: "them",
            text: "",
            label: "Today",
            time: "",
            read: true,
            edited: false,
            reaction: null,
            replyTo: null,
          },
          {
            id: `side-m-${idx}`,
            type: "message",
            sender: c.isLastFromMe ? "me" : "them",
            text: c.lastMessage || "Catch up soon!",
            label: "",
            time: c.lastTime || "12:15 PM",
            read: true,
            edited: false,
            reaction: null,
            replyTo: null,
          },
        ],
      }));
      return [primaryConvo, ...extras];
    }
    return buildFallbackSidebar(platform, primaryConvo);
  }, [platform, primaryConvo, sidebarChats]);

  const convoList = useMemo<NormalizedConvo[]>(
    () =>
      baseConvoList.map((c) => {
        const override = localConvos[c.id];
        if (!override) return c;
        // Preserve newly streamed messages on primary until user modifies primary
        return override;
      }),
    [baseConvoList, localConvos],
  );

  const activeConvo = useMemo(
    () => convoList.find((c) => c.id === activeChatId) ?? convoList[0],
    [convoList, activeChatId],
  );

  const visibleSidebarConvos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return convoList.filter((c) => {
      const folderOk = activeFolder === "all" || c.folder.toLowerCase() === activeFolder;
      if (!folderOk) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.lastMessage.toLowerCase().includes(q)
      );
    });
  }, [convoList, activeFolder, searchQuery]);

  const mutateActiveConvo = (updater: (c: NormalizedConvo) => NormalizedConvo) => {
    const target = activeConvo;
    setLocalConvos((prev) => {
      const current = prev[target.id] ?? target;
      return { ...prev, [target.id]: updater(current) };
    });
  };

  useEffect(() => {
    const el = messagesScrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [activeConvo.id, activeConvo.messages.length, isTyping]);

  const handleSavePng = async () => {
    if (!rootRef.current || snapBusy) return;
    setSnapBusy(true);
    try {
      const dataUrl = await snapElementToPng(rootRef.current, {
        channel: snapChannel,
        sender: activeConvo.name,
        handleOrEmail: activeConvo.status,
        snippet: activeConvo.lastMessage,
      });
      if (dataUrl) {
        saveSnap({
          channel: snapChannel,
          sender: activeConvo.name,
          handleOrEmail: activeConvo.status,
          dataUrl,
        });
        downloadPngDataUrl(dataUrl, `${rawPlatform || platform}-${activeConvo.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`);
        setSnapDone(true);
        setToast("Saved PNG to Saved Snaps");
        window.setTimeout(() => setSnapDone(false), 1800);
      }
    } catch (error) {
      setToast(error instanceof Error ? error.message : "The snapshot could not be saved.");
    } finally {
      setSnapBusy(false);
    }
  };

  const handleSend = () => {
    const text = draft.trim();
    if (!text) return;
    const now = currentTimeStr();

    if (editTarget) {
      const targetId = editTarget.id;
      mutateActiveConvo((c) => ({
        ...c,
        messages: c.messages.map((m) =>
          m.id === targetId ? { ...m, text, edited: true } : m,
        ),
      }));
      setEditTarget(null);
    } else {
      const newId = `u-${Date.now()}`;
      const rTarget = replyTarget;
      mutateActiveConvo((c) => {
        const hasToday = c.messages.some((m) => m.type === "date" && m.label === "Today");
        const nextMsgs = [...c.messages];
        if (!hasToday) {
          nextMsgs.push({
            id: `d-${Date.now()}`,
            type: "date",
            sender: "them",
            text: "",
            label: "Today",
            time: "",
            read: true,
            edited: false,
            reaction: null,
            replyTo: null,
          });
        }
        nextMsgs.push({
          id: newId,
          type: "message",
          sender: "me",
          text,
          label: "",
          time: now,
          read: false,
          edited: false,
          reaction: null,
          replyTo: rTarget
            ? { author: rTarget.sender === "me" ? "You" : activeConvo.name, text: rTarget.text }
            : null,
        });
        return {
          ...c,
          lastTime: now,
          lastMessage: text,
          isLastFromMe: true,
          messages: nextMsgs,
        };
      });
      setReplyTarget(null);

      window.setTimeout(() => {
        const currentId = activeConvo.id;
        setLocalConvos((prev) => {
          const cur = prev[currentId];
          if (!cur) return prev;
          return {
            ...prev,
            [currentId]: {
              ...cur,
              messages: cur.messages.map((m) =>
                m.id === newId ? { ...m, read: true } : m,
              ),
            },
          };
        });
      }, 950);
    }

    setDraft("");
    setEmojiOpen(false);
  };

  const handleSimulateReply = () => {
    if (isTyping) return;
    const fallbackPool = [
      `I read your message. I'm still processing everything from yesterday, honestly.`,
      `I appreciate you not brushing it off though. Can we talk properly later tonight?`,
    ];
    const pool =
      Array.isArray(simulatedReplies) && simulatedReplies.length > 0
        ? simulatedReplies
        : fallbackPool;
    const replyText = pool[replyIdx % pool.length];
    setReplyIdx((n) => n + 1);
    setIsTyping(true);

    window.setTimeout(() => {
      setIsTyping(false);
      const now = currentTimeStr();
      mutateActiveConvo((c) => ({
        ...c,
        status: "online",
        lastTime: now,
        lastMessage: replyText,
        isLastFromMe: false,
        messages: [
          ...c.messages,
          {
            id: `sim-${Date.now()}`,
            type: "message",
            sender: "them",
            text: replyText,
            label: "",
            time: now,
            read: true,
            edited: false,
            reaction: null,
            replyTo: null,
          },
        ],
      }));
    }, 1250);
  };

  const colors = useMemo(() => {
    if (platform === "telegram") {
      return isDark
        ? {
            shellBg: "#0e1621",
            sidebarBg: "#17212b",
            headerBg: "#17212b",
            hoverBg: "#202b36",
            activeBg: "#2b5278",
            inputBg: "#242f3d",
            border: "rgba(255,255,255,0.06)",
            wallpaper: TG_WALLPAPER_DARK,
            wallpaperColor: "#0e1621",
            inBubble: "#182533",
            outBubble: "#2b5278",
            inText: "#f5f5f5",
            outText: "#f5f5f5",
            accent: "#6ab2f2",
            accentSolid: "#5288c1",
            muted: "#708499",
            subtext: "#8e9fad",
            timeIn: "#6c7f93",
            timeOut: "#86aed3",
            checkRead: "#6ab2f2",
            dateBg: "rgba(24, 37, 51, 0.85)",
            dateText: "#8e9fad",
          }
        : {
            shellBg: "#d6e2d3",
            sidebarBg: "#ffffff",
            headerBg: "#ffffff",
            hoverBg: "#f3f4f6",
            activeBg: "#3390ec",
            inputBg: "#f4f4f5",
            border: "rgba(0,0,0,0.08)",
            wallpaper: TG_WALLPAPER_LIGHT,
            wallpaperColor: "#d6e2d3",
            inBubble: "#ffffff",
            outBubble: "#eeffde",
            inText: "#111111",
            outText: "#111111",
            accent: "#3390ec",
            accentSolid: "#3390ec",
            muted: "#707579",
            subtext: "#707579",
            timeIn: "#8e9297",
            timeOut: "#4fae4e",
            checkRead: "#4fae4e",
            dateBg: "rgba(0, 0, 0, 0.24)",
            dateText: "#ffffff",
          };
    }

    if (platform === "whatsapp") {
      return isDark
        ? {
            shellBg: "#0b141a",
            sidebarBg: "#111b21",
            headerBg: "#202c33",
            hoverBg: "#202c33",
            activeBg: "#2a3942",
            inputBg: "#2a3942",
            border: "rgba(255,255,255,0.07)",
            wallpaper: WA_WALLPAPER_DARK,
            wallpaperColor: "#0b141a",
            inBubble: "#202c33",
            outBubble: "#005c4b",
            inText: "#e9edef",
            outText: "#e9edef",
            accent: "#00a884",
            accentSolid: "#00a884",
            muted: "#8696a0",
            subtext: "#8696a0",
            timeIn: "#8696a0",
            timeOut: "#99beb7",
            checkRead: "#53bdeb",
            dateBg: "#182229",
            dateText: "#8696a0",
          }
        : {
            shellBg: "#efeae2",
            sidebarBg: "#ffffff",
            headerBg: "#f0f2f5",
            hoverBg: "#f5f6f6",
            activeBg: "#f0f2f5",
            inputBg: "#ffffff",
            border: "rgba(0,0,0,0.08)",
            wallpaper: WA_WALLPAPER_LIGHT,
            wallpaperColor: "#efeae2",
            inBubble: "#ffffff",
            outBubble: "#d9fdd3",
            inText: "#111b21",
            outText: "#111b21",
            accent: "#00a884",
            accentSolid: "#00a884",
            muted: "#667781",
            subtext: "#667781",
            timeIn: "#667781",
            timeOut: "#667781",
            checkRead: "#53bdeb",
            dateBg: "#ffffff",
            dateText: "#54656f",
          };
    }

    if (platform === "discord") {
      return isDark
        ? {
            shellBg: "#313338",
            sidebarBg: "#2b2d31",
            headerBg: "#313338",
            hoverBg: "#35373c",
            activeBg: "#404249",
            inputBg: "#383a40",
            border: "rgba(255,255,255,0.06)",
            wallpaper: "none",
            wallpaperColor: "#313338",
            inBubble: "#2e3035",
            outBubble: "#5865f2",
            inText: "#dbdee1",
            outText: "#ffffff",
            accent: "#5865f2",
            accentSolid: "#5865f2",
            muted: "#949ba4",
            subtext: "#b5bac1",
            timeIn: "#949ba4",
            timeOut: "#949ba4",
            checkRead: "#23a55a",
            dateBg: "#313338",
            dateText: "#949ba4",
          }
        : {
            shellBg: "#ffffff",
            sidebarBg: "#f2f3f5",
            headerBg: "#ffffff",
            hoverBg: "#e9eaed",
            activeBg: "#e0e1e5",
            inputBg: "#ebedef",
            border: "rgba(0,0,0,0.08)",
            wallpaper: "none",
            wallpaperColor: "#ffffff",
            inBubble: "#f2f3f5",
            outBubble: "#5865f2",
            inText: "#2e3338",
            outText: "#ffffff",
            accent: "#5865f2",
            accentSolid: "#5865f2",
            muted: "#5c6066",
            subtext: "#4e5058",
            timeIn: "#747f8d",
            timeOut: "#747f8d",
            checkRead: "#23a55a",
            dateBg: "#ffffff",
            dateText: "#5c6066",
          };
    }

    if (platform === "slack") {
      return isDark
        ? {
            shellBg: "#1a1d21",
            sidebarBg: "#19171d",
            headerBg: "#1a1d21",
            hoverBg: "#222529",
            activeBg: "#1164a3",
            inputBg: "#222529",
            border: "rgba(255,255,255,0.08)",
            wallpaper: "none",
            wallpaperColor: "#1a1d21",
            inBubble: "#222529",
            outBubble: "#1264a3",
            inText: "#d1d2d3",
            outText: "#ffffff",
            accent: "#36c5f0",
            accentSolid: "#1264a3",
            muted: "#9a9b9e",
            subtext: "#ababad",
            timeIn: "#9a9b9e",
            timeOut: "#9a9b9e",
            checkRead: "#2eb67d",
            dateBg: "#222529",
            dateText: "#d1d2d3",
          }
        : {
            shellBg: "#ffffff",
            sidebarBg: "#3f0e40",
            headerBg: "#ffffff",
            hoverBg: "#f8f8f8",
            activeBg: "#1264a3",
            inputBg: "#f4f4f6",
            border: "rgba(0,0,0,0.09)",
            wallpaper: "none",
            wallpaperColor: "#ffffff",
            inBubble: "#f4f4f6",
            outBubble: "#1264a3",
            inText: "#1d1c1d",
            outText: "#ffffff",
            accent: "#1264a3",
            accentSolid: "#1264a3",
            muted: "#616061",
            subtext: "#616061",
            timeIn: "#616061",
            timeOut: "#616061",
            checkRead: "#2eb67d",
            dateBg: "#ffffff",
            dateText: "#1d1c1d",
          };
    }

    if (platform === "generic") {
      return isDark
        ? {
            shellBg: "#121316",
            sidebarBg: "#181a1f",
            headerBg: "#181a1f",
            hoverBg: "#22252b",
            activeBg: "#2563eb",
            inputBg: "#22252b",
            border: "rgba(255,255,255,0.07)",
            wallpaper: "none",
            wallpaperColor: "#121316",
            inBubble: "#20232a",
            outBubble: "#2563eb",
            inText: "#f4f4f5",
            outText: "#ffffff",
            accent: "#60a5fa",
            accentSolid: "#2563eb",
            muted: "#9ca3af",
            subtext: "#a1a1aa",
            timeIn: "#9ca3af",
            timeOut: "#bfdbfe",
            checkRead: "#60a5fa",
            dateBg: "rgba(255,255,255,0.08)",
            dateText: "#d4d4d8",
          }
        : {
            shellBg: "#ffffff",
            sidebarBg: "#f5f5f7",
            headerBg: "#ffffff",
            hoverBg: "#ededf0",
            activeBg: "#2563eb",
            inputBg: "#f3f4f6",
            border: "rgba(0,0,0,0.08)",
            wallpaper: "none",
            wallpaperColor: "#ffffff",
            inBubble: "#f1f2f4",
            outBubble: "#2563eb",
            inText: "#111111",
            outText: "#ffffff",
            accent: "#2563eb",
            accentSolid: "#2563eb",
            muted: "#6b7280",
            subtext: "#6b7280",
            timeIn: "#6b7280",
            timeOut: "#dbeafe",
            checkRead: "#2563eb",
            dateBg: "#f1f2f4",
            dateText: "#52525b",
          };
    }

    // imessage (Apple Messages)
    return isDark
      ? {
          shellBg: "#000000",
          sidebarBg: "#1c1c1e",
          headerBg: "rgba(28, 28, 30, 0.92)",
          hoverBg: "#2c2c2e",
          activeBg: "#0a84ff",
          inputBg: "#1c1c1e",
          border: "rgba(255,255,255,0.1)",
          wallpaper: "none",
          wallpaperColor: "#000000",
          inBubble: "#262629",
          outBubble: "#0a84ff",
          inText: "#ffffff",
          outText: "#ffffff",
          accent: "#0a84ff",
          accentSolid: "#0a84ff",
          muted: "#8e8e93",
          subtext: "#aeaeb2",
          timeIn: "#8e8e93",
          timeOut: "#8e8e93",
          checkRead: "#0a84ff",
          dateBg: "transparent",
          dateText: "#8e8e93",
        }
      : {
          shellBg: "#ffffff",
          sidebarBg: "#f6f6f8",
          headerBg: "rgba(248, 248, 250, 0.92)",
          hoverBg: "#ececee",
          activeBg: "#007aff",
          inputBg: "#ffffff",
          border: "rgba(0,0,0,0.08)",
          wallpaper: "none",
          wallpaperColor: "#ffffff",
          inBubble: "#e9e9eb",
          outBubble: "#007aff",
          inText: "#111111",
          outText: "#ffffff",
          accent: "#007aff",
          accentSolid: "#007aff",
          muted: "#8e8e93",
          subtext: "#6c6c70",
          timeIn: "#8e8e93",
          timeOut: "#8e8e93",
          checkRead: "#007aff",
          dateBg: "transparent",
          dateText: "#8e8e93",
        };
  }, [platform, isDark]);

  const filteredMessages = useMemo(() => {
    const q = inChatSearchQuery.trim().toLowerCase();
    if (!q) return activeConvo.messages;
    return activeConvo.messages.filter(
      (m) => m.type === "message" && m.text.toLowerCase().includes(q),
    );
  }, [activeConvo.messages, inChatSearchQuery]);

  const lastOutgoingIdx = useMemo(() => {
    for (let i = filteredMessages.length - 1; i >= 0; i--) {
      if (filteredMessages[i].type === "message" && filteredMessages[i].sender === "me") {
        return i;
      }
    }
    return -1;
  }, [filteredMessages]);

  const folderCounts = useMemo(() => {
    const counts = { all: convoList.length, personal: 0, work: 0 };
    convoList.forEach((c) => {
      if (c.folder === "personal") counts.personal += 1;
      else counts.work += 1;
    });
    return counts;
  }, [convoList]);

  const platformBadgeLabel =
    platform === "imessage"
      ? "Messages"
      : platform === "whatsapp"
        ? "WhatsApp"
        : platform === "discord"
          ? "Discord"
          : platform === "slack"
            ? "Slack"
            : platform === "telegram"
              ? "Telegram"
              : rawPlatform || "Chat";

  return (
    <div
      ref={rootRef}
      style={
        isFullscreen
          ? {
              position: "fixed",
              inset: 0,
              zIndex: 60,
              display: "flex",
              flexDirection: "column",
              background: colors.shellBg,
              fontFamily:
                "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Inter', sans-serif",
            }
          : {
              position: "relative",
              width: "100%",
              height: 540,
              borderRadius: 18,
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
              background: colors.shellBg,
              border: `1px solid ${colors.border}`,
              boxShadow: "0 10px 30px rgba(0,0,0,0.12)",
              fontFamily:
                "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Inter', sans-serif",
            }
      }
      onClick={() => {
        if (menuTarget) setMenuTarget(null);
      }}
    >
      {/* Main Split Shell */}
      <div style={{ display: "flex", flex: 1, minHeight: 0, minWidth: 0, position: "relative" }}>
        {/* LEFT SIDEBAR */}
        {sidebarOpen && (
          <aside
            style={{
              width: isFullscreen ? 295 : 228,
              flexShrink: 0,
              display: "flex",
              flexDirection: "column",
              background: colors.sidebarBg,
              borderRight: `1px solid ${colors.border}`,
              zIndex: 5,
            }}
          >
            {/* Sidebar Search & Header */}
            <div style={{ padding: "10px 10px 6px", display: "flex", alignItems: "center", gap: 6 }}>
              <button
                type="button"
                title="Collapse sidebar"
                onClick={() => setSidebarOpen(false)}
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 9999,
                  border: "none",
                  background: "transparent",
                  color: colors.muted,
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" d="M4 6h16M4 12h16M4 18h16" />
                </svg>
              </button>

              <div
                style={{
                  flex: 1,
                  display: "flex",
                  alignItems: "center",
                  background: colors.inputBg,
                  borderRadius: platform === "discord" ? 6 : 9999,
                  padding: "5px 10px",
                  gap: 6,
                }}
              >
                <svg width="13" height="13" fill="none" stroke={colors.muted} strokeWidth="2" viewBox="0 0 24 24">
                  <circle cx="11" cy="11" r="7" />
                  <path strokeLinecap="round" d="M20 20l-3.5-3.5" />
                </svg>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={platform === "discord" ? "Find conversation" : "Search"}
                  style={{
                    width: "100%",
                    border: "none",
                    outline: "none",
                    background: "transparent",
                    fontSize: 12.5,
                    color: colors.inText,
                  }}
                />
              </div>
            </div>

            {/* Telegram Folder Tabs */}
            {platform === "telegram" && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                  padding: "0 10px",
                  borderBottom: `1px solid ${colors.border}`,
                }}
              >
                {(
                  [
                    ["all", "All", folderCounts.all],
                    ["personal", "Personal", folderCounts.personal],
                    ["work", "Work", folderCounts.work],
                  ] as const
                ).map(([key, label, count]) => {
                  const active = activeFolder === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setActiveFolder(key)}
                      style={{
                        position: "relative",
                        border: "none",
                        background: "transparent",
                        cursor: "pointer",
                        padding: "7px 8px",
                        fontSize: 12,
                        fontWeight: 600,
                        color: active ? colors.accent : colors.muted,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                      }}
                    >
                      <span>{label}</span>
                      <span
                        style={{
                          fontSize: 10.5,
                          padding: "0 5px",
                          borderRadius: 9999,
                          background: active ? "rgba(82, 136, 193, 0.25)" : colors.inputBg,
                          color: active ? colors.accent : colors.subtext,
                        }}
                      >
                        {count}
                      </span>
                      {active && (
                        <span
                          style={{
                            position: "absolute",
                            left: 6,
                            right: 6,
                            bottom: 0,
                            height: 2.5,
                            borderRadius: "2px 2px 0 0",
                            background: colors.accent,
                          }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {platform === "discord" && (
              <div
                style={{
                  padding: "6px 12px 4px",
                  fontSize: 10.5,
                  fontWeight: 700,
                  letterSpacing: "0.04em",
                  color: colors.muted,
                  textTransform: "uppercase",
                }}
              >
                Direct Messages
              </div>
            )}

            {/* Chat List Rows */}
            <div style={{ flex: 1, overflowY: "auto", padding: "4px 6px", display: "flex", flexDirection: "column", gap: 2 }}>
              {visibleSidebarConvos.map((chat) => {
                const isActive = chat.id === activeConvo.id;
                const activeRowText =
                  platform === "whatsapp" ? colors.inText : "#ffffff";
                return (
                  <button
                    key={chat.id}
                    type="button"
                    onClick={() => {
                      setActiveChatId(chat.id);
                      setLocalConvos((prev) => ({
                        ...prev,
                        [chat.id]: { ...(prev[chat.id] ?? chat), unreadCount: 0 },
                      }));
                      setReplyTarget(null);
                      setEditTarget(null);
                    }}
                    style={{
                      width: "100%",
                      border: "none",
                      borderRadius: platform === "discord" ? 6 : 10,
                      padding: "7px 8px",
                      display: "flex",
                      alignItems: "center",
                      gap: 9,
                      textAlign: "left",
                      cursor: "pointer",
                      background: isActive ? colors.activeBg : "transparent",
                    }}
                  >
                    <div
                      style={{
                        position: "relative",
                        width: platform === "discord" ? 32 : 38,
                        height: platform === "discord" ? 32 : 38,
                        borderRadius: 9999,
                        background: chat.avatarGradient,
                        color: "#ffffff",
                        fontSize: 13,
                        fontWeight: 600,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      {chat.avatarText}
                      {(chat.status === "online" || platform === "discord") && (
                        <span
                          style={{
                            position: "absolute",
                            right: -1,
                            bottom: -1,
                            width: 10,
                            height: 10,
                            borderRadius: 9999,
                            background: chat.status.includes("last seen") ? "#f0b232" : "#23a55a",
                            border: `2px solid ${colors.sidebarBg}`,
                          }}
                        />
                      )}
                    </div>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                        <span
                          style={{
                            fontSize: 13,
                            fontWeight: 600,
                            color: isActive ? activeRowText : colors.inText,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {chat.name}
                        </span>
                        <span
                          style={{
                            fontSize: 10.5,
                            color: isActive
                              ? platform === "whatsapp"
                                ? colors.muted
                                : "rgba(255,255,255,0.78)"
                              : colors.muted,
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 2,
                            flexShrink: 0,
                          }}
                        >
                          {chat.isLastFromMe && platform !== "discord" && (
                            <DoubleCheckSvg color={isActive && platform === "telegram" ? "#ffffff" : colors.checkRead} />
                          )}
                          {chat.lastTime}
                        </span>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginTop: 1 }}>
                        <span
                          style={{
                            fontSize: 12,
                            color: isActive
                              ? platform === "whatsapp"
                                ? colors.subtext
                                : "rgba(255,255,255,0.82)"
                              : colors.subtext,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {chat.isLastFromMe && !isActive ? "You: " : ""}
                          {chat.lastMessage}
                        </span>
                        {chat.unreadCount > 0 && !isActive && (
                          <span
                            style={{
                              minWidth: 17,
                              height: 17,
                              padding: "0 5px",
                              borderRadius: 9999,
                              background: platform === "whatsapp" ? "#25d366" : colors.accentSolid,
                              color: platform === "whatsapp" ? "#111b21" : "#ffffff",
                              fontSize: 10.5,
                              fontWeight: 700,
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              flexShrink: 0,
                            }}
                          >
                            {chat.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>
        )}

        {/* MAIN CONVERSATION PANE */}
        <section
          style={{
            flex: 1,
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            position: "relative",
            backgroundColor: colors.wallpaperColor,
            backgroundImage: colors.wallpaper,
          }}
        >
          {/* TOP HEADER */}
          {platform === "imessage" ? (
            <header
              style={{
                background: colors.headerBg,
                backdropFilter: "blur(16px)",
                borderBottom: `1px solid ${colors.border}`,
                padding: "8px 12px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                flexShrink: 0,
                zIndex: 4,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <button
                  type="button"
                  title="Toggle Conversations Sidebar"
                  onClick={() => setSidebarOpen((v) => !v)}
                  style={{
                    border: "none",
                    background: isDark ? "rgba(255,255,255,0.12)" : "#f2f2f7",
                    color: colors.accent,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "5px 10px",
                    borderRadius: 9999,
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                  </svg>
                  <span
                    style={{
                      minWidth: 16,
                      height: 16,
                      borderRadius: 9999,
                      background: colors.accent,
                      color: "#ffffff",
                      fontSize: 10.5,
                      fontWeight: 700,
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      padding: "0 4px",
                    }}
                  >
                    {convoList.length}
                  </span>
                </button>
              </div>

              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", minWidth: 0 }}>
                <div
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 9999,
                    background: activeConvo.avatarGradient,
                    color: "#ffffff",
                    fontSize: 13,
                    fontWeight: 700,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    boxShadow: "0 2px 8px rgba(0, 0, 0, 0.12)",
                  }}
                >
                  {activeConvo.avatarText}
                </div>
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 3,
                    marginTop: 3,
                    background: isDark ? "rgba(255,255,255,0.08)" : "#f2f2f7",
                    padding: "2px 8px",
                    borderRadius: 9999,
                  }}
                >
                  <span style={{ fontSize: 12, fontWeight: 600, color: colors.inText }}>
                    {activeConvo.name}
                  </span>
                  <span style={{ fontSize: 11, color: colors.muted }}>›</span>
                </div>
                {isTyping && (
                  <span style={{ fontSize: 10.5, color: colors.accent, fontWeight: 500, marginTop: 1 }}>typing...</span>
                )}
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <button
                  type="button"
                  onClick={handleSimulateReply}
                  title="Simulate Reply"
                  style={{
                    border: `1px solid ${colors.border}`,
                    background: isDark ? "#2c2c2e" : "#ffffff",
                    color: colors.subtext,
                    borderRadius: 9999,
                    padding: "4px 9px",
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Reply
                </button>
                <button
                  type="button"
                  title="FaceTime Video"
                  onClick={handleSimulateReply}
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 9999,
                    border: "none",
                    background: isDark ? "rgba(255,255,255,0.08)" : "#f2f2f7",
                    color: colors.accent,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <rect x="2" y="6" width="14" height="12" rx="3" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M16 10l6-3v10l-6-3v-4z" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => setIsDark((d) => !d)}
                  title="Toggle Dark / Light"
                  style={{
                    border: "none",
                    background: "transparent",
                    color: colors.accent,
                    cursor: "pointer",
                    padding: 5,
                  }}
                >
                  {isDark ? "☀️" : "🌙"}
                </button>
                <button
                  type="button"
                  onClick={handleSavePng}
                  title="Save PNG"
                  data-snap-hide="true"
                  style={{
                    border: "none",
                    background: "transparent",
                    color: colors.accent,
                    cursor: "pointer",
                    fontSize: 11.5,
                    fontWeight: 600,
                    padding: "4px 5px",
                  }}
                >
                  {snapDone ? "Saved" : "PNG"}
                </button>
                <button
                  type="button"
                  onClick={() => setIsFullscreen((f) => !f)}
                  title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
                  data-snap-hide="true"
                  style={{
                    border: "none",
                    background: "transparent",
                    color: colors.accent,
                    cursor: "pointer",
                    padding: 5,
                  }}
                >
                  <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 3H5a2 2 0 00-2 2v3m18 0V5a2 2 0 00-2-2h-3m0 18h3a2 2 0 002-2v-3M3 16v3a2 2 0 002 2h3" />
                  </svg>
                </button>
              </div>
            </header>
          ) : (
            <header
              style={{
                height: 50,
                padding: "0 12px",
                background: colors.headerBg,
                borderBottom: `1px solid ${colors.border}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                flexShrink: 0,
                zIndex: 4,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0 }}>
                {!sidebarOpen && (
                  <button
                    type="button"
                    title="Show chats"
                    onClick={() => setSidebarOpen(true)}
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 9999,
                      border: "none",
                      background: "transparent",
                      color: colors.muted,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                      <path strokeLinecap="round" d="M4 6h16M4 12h16M4 18h16" />
                    </svg>
                  </button>
                )}

                {platform === "discord" ? (
                  <span style={{ fontSize: 17, fontWeight: 700, color: colors.muted }}>@</span>
                ) : (
                  <div
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 9999,
                      background: activeConvo.avatarGradient,
                      color: "#ffffff",
                      fontSize: 13.5,
                      fontWeight: 600,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    {activeConvo.avatarText}
                  </div>
                )}

                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span
                      style={{
                        fontSize: 14,
                        fontWeight: 600,
                        color: colors.inText,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {activeConvo.name}
                    </span>
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 600,
                        padding: "1px 6px",
                        borderRadius: 9999,
                        background: "rgba(255,255,255,0.06)",
                        color: colors.muted,
                      }}
                    >
                      {platformBadgeLabel}
                    </span>
                  </div>
                  <div
                    style={{
                      fontSize: 11.5,
                      color: isTyping || activeConvo.status === "online" ? colors.accent : colors.muted,
                      lineHeight: 1.2,
                    }}
                  >
                    {isTyping ? "typing..." : activeConvo.status}
                  </div>
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={handleSimulateReply}
                  title="Simulate contact reading & replying"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                    padding: "4px 9px",
                    borderRadius: 9999,
                    border: `1px solid ${colors.border}`,
                    background: colors.inputBg,
                    color: colors.subtext,
                    fontSize: 11.5,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  <span style={{ width: 6, height: 6, borderRadius: 9999, background: "#f59e0b" }} />
                  <span>Simulate Reply</span>
                </button>

                <button
                  type="button"
                  onClick={() => setInChatSearchOpen((v) => !v)}
                  title="Search messages"
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 9999,
                    border: "none",
                    background: "transparent",
                    color: colors.muted,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <circle cx="11" cy="11" r="7" />
                    <path strokeLinecap="round" d="M20 20l-3.5-3.5" />
                  </svg>
                </button>

                <button
                  type="button"
                  onClick={() => setIsDark((d) => !d)}
                  title="Toggle Dark / Light theme"
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 9999,
                    border: "none",
                    background: "transparent",
                    color: colors.muted,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 13,
                  }}
                >
                  {isDark ? "☀️" : "🌙"}
                </button>

                <button
                  type="button"
                  data-snap-hide="true"
                  onClick={handleSavePng}
                  disabled={snapBusy}
                  style={{
                    border: `1px solid ${colors.border}`,
                    background: snapDone ? "#16a34a" : colors.inputBg,
                    color: snapDone ? "#ffffff" : colors.subtext,
                    borderRadius: 9999,
                    padding: "4px 8px",
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  {snapBusy ? "..." : snapDone ? "Saved" : "PNG"}
                </button>

                <button
                  type="button"
                  data-snap-hide="true"
                  onClick={() => setIsFullscreen((f) => !f)}
                  title={isFullscreen ? "Exit Fullscreen (Esc)" : "Fullscreen"}
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 9999,
                    border: "none",
                    background: "transparent",
                    color: colors.muted,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 3H5a2 2 0 00-2 2v3m18 0V5a2 2 0 00-2-2h-3m0 18h3a2 2 0 002-2v-3M3 16v3a2 2 0 002 2h3" />
                  </svg>
                </button>
              </div>
            </header>
          )}

          {/* In-chat Search Drawer */}
          {inChatSearchOpen && (
            <div
              style={{
                padding: "6px 12px",
                background: colors.headerBg,
                borderBottom: `1px solid ${colors.border}`,
                display: "flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <input
                type="text"
                value={inChatSearchQuery}
                onChange={(e) => setInChatSearchQuery(e.target.value)}
                placeholder="Search in conversation..."
                style={{
                  flex: 1,
                  border: "none",
                  outline: "none",
                  background: colors.inputBg,
                  color: colors.inText,
                  borderRadius: 8,
                  padding: "5px 10px",
                  fontSize: 12.5,
                }}
              />
              <button
                type="button"
                onClick={() => {
                  setInChatSearchQuery("");
                  setInChatSearchOpen(false);
                }}
                style={{
                  border: "none",
                  background: "transparent",
                  color: colors.muted,
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                Close
              </button>
            </div>
          )}

          {/* MESSAGES FEED */}
          <div
            ref={messagesScrollRef}
            style={{
              flex: 1,
              overflowY: "auto",
              padding: "10px 14px",
              display: "flex",
              flexDirection: "column",
              ["--imsg-in" as string]: colors.inBubble,
              ["--imsg-out" as string]: colors.outBubble,
              ["--imsg-bg" as string]: colors.shellBg,
            }}
          >
            <div
              style={{
                width: "100%",
                maxWidth: 740,
                margin: "auto auto 0",
                display: "flex",
                flexDirection: "column",
              }}
            >
              {filteredMessages.map((msg, idx) => {
                if (msg.type === "date") {
                  if (platform === "discord") {
                    return (
                      <div
                        key={msg.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          margin: "10px 0 6px",
                        }}
                      >
                        <div style={{ flex: 1, height: 1, background: colors.border }} />
                        <span style={{ fontSize: 11, fontWeight: 600, color: colors.muted }}>
                          {msg.label}
                        </span>
                        <div style={{ flex: 1, height: 1, background: colors.border }} />
                      </div>
                    );
                  }
                  return (
                    <div
                      key={msg.id}
                      style={{
                        display: "flex",
                        justifyContent: "center",
                        margin: "8px 0 6px",
                      }}
                    >
                      <span
                        style={{
                          padding: platform === "imessage" ? "2px 8px" : "2px 10px",
                          borderRadius: 9999,
                          fontSize: 11,
                          fontWeight: 600,
                          background: colors.dateBg,
                          color: colors.dateText,
                        }}
                      >
                        {platform === "whatsapp" ? msg.label.toUpperCase() : msg.label}
                      </span>
                    </div>
                  );
                }

                const prev = filteredMessages[idx - 1];
                const next = filteredMessages[idx + 1];
                const isFirstInGroup =
                  !prev || prev.type === "date" || prev.sender !== msg.sender;
                const isLastInGroup =
                  !next || next.type === "date" || next.sender !== msg.sender;
                const isMe = msg.sender === "me";

                // DISCORD / SLACK STACKED LAYOUT (non-bubble)
                if (platform === "discord" || platform === "slack") {
                  const displayName = isMe ? "You" : msg.senderName || activeConvo.name;
                  return (
                    <div
                      key={msg.id}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setMenuTarget({ msg, x: e.clientX, y: e.clientY });
                      }}
                      onClick={(e) => {
                        setMenuTarget({ msg, x: e.clientX, y: e.clientY });
                      }}
                      style={{
                        position: "relative",
                        marginTop: isFirstInGroup ? 10 : 2,
                        padding: "2px 6px",
                        borderRadius: 6,
                        cursor: "pointer",
                      }}
                    >
                      {msg.replyTo && (
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 6,
                            paddingLeft: 18,
                            marginBottom: 2,
                            fontSize: 11.5,
                            color: colors.muted,
                          }}
                        >
                          <span style={{ color: colors.accent }}>┌─</span>
                          <span style={{ fontWeight: 600, color: colors.subtext }}>
                            @{msg.replyTo.author}
                          </span>
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {msg.replyTo.text}
                          </span>
                        </div>
                      )}

                      <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                        {isFirstInGroup ? (
                          <div
                            style={{
                              width: 32,
                              height: 32,
                              borderRadius: 9999,
                              background: isMe ? "#5865f2" : activeConvo.avatarGradient,
                              color: "#ffffff",
                              fontSize: 12,
                              fontWeight: 700,
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              flexShrink: 0,
                              marginTop: 1,
                            }}
                          >
                            {isMe ? "Y" : activeConvo.avatarText}
                          </div>
                        ) : (
                          <div
                            style={{
                              width: 32,
                              flexShrink: 0,
                              fontSize: 9.5,
                              color: colors.muted,
                              textAlign: "right",
                              paddingTop: 3,
                              opacity: 0.72,
                            }}
                          >
                            {msg.time.replace(/\s?[AP]M/i, "")}
                          </div>
                        )}

                        <div style={{ flex: 1, minWidth: 0 }}>
                          {isFirstInGroup && (
                            <div style={{ display: "flex", alignItems: "baseline", gap: 6, marginBottom: 1 }}>
                              <span
                                style={{
                                  fontSize: 13.5,
                                  fontWeight: 600,
                                  color: isMe ? "#a5b4fc" : isDark ? "#f472b6" : "#db2777",
                                }}
                              >
                                {displayName}
                              </span>
                              <span style={{ fontSize: 10.5, color: colors.muted }}>
                                {msg.time}
                              </span>
                            </div>
                          )}

                          <div
                            style={{
                              fontSize: 13.5,
                              lineHeight: 1.38,
                              color: colors.inText,
                              whiteSpace: "pre-wrap",
                              wordBreak: "break-word",
                            }}
                          >
                            {msg.text}
                            {msg.edited && (
                              <span style={{ fontSize: 10, color: colors.muted, marginLeft: 5 }}>
                                (edited)
                              </span>
                            )}
                          </div>

                          {msg.reaction && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                mutateActiveConvo((c) => ({
                                  ...c,
                                  messages: c.messages.map((x) =>
                                    x.id === msg.id ? { ...x, reaction: null } : x,
                                  ),
                                }));
                              }}
                              style={{
                                marginTop: 3,
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                padding: "1px 6px",
                                borderRadius: 6,
                                border: "1px solid rgba(88, 101, 242, 0.5)",
                                background: "rgba(88, 101, 242, 0.16)",
                                color: colors.inText,
                                fontSize: 11.5,
                                cursor: "pointer",
                              }}
                            >
                              <span>{msg.reaction}</span>
                              <span style={{ fontSize: 10.5, fontWeight: 600 }}>1</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                }

                // COMPACT BUBBLE PLATFORMS (Telegram / WhatsApp / Apple Messages)
                const isIMessage = platform === "imessage";
                const isWhatsApp = platform === "whatsapp";

                const bubbleRadius = isIMessage
                  ? isLastInGroup
                    ? isMe
                      ? "18px 18px 5px 18px"
                      : "18px 18px 18px 5px"
                    : "18px"
                  : isWhatsApp
                    ? isFirstInGroup
                      ? isMe
                        ? "8px 2px 8px 8px"
                        : "2px 8px 8px 8px"
                      : "8px"
                    : isLastInGroup
                      ? isMe
                        ? "11px 11px 3px 11px"
                        : "11px 11px 11px 3px"
                      : "11px";

                const bubbleBg = isMe ? colors.outBubble : colors.inBubble;
                const bubbleTextColor = isMe ? colors.outText : colors.inText;

                return (
                  <div
                    key={msg.id}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: isMe ? "flex-end" : "flex-start",
                      marginBottom: isLastInGroup ? 7 : 2,
                    }}
                  >
                    {isIMessage && !isMe && msg.senderName && isFirstInGroup && (
                      <span
                        style={{
                          fontSize: 10.5,
                          color: colors.muted,
                          marginLeft: 10,
                          marginBottom: 2,
                        }}
                      >
                        {msg.senderName}
                      </span>
                    )}

                    <div
                      className={
                        isIMessage && isLastInGroup
                          ? isMe
                            ? "imsg-tail-out"
                            : "imsg-tail-in"
                          : undefined
                      }
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setMenuTarget({ msg, x: e.clientX, y: e.clientY });
                      }}
                      onClick={(e) => {
                        setMenuTarget({ msg, x: e.clientX, y: e.clientY });
                      }}
                      style={{
                        position: "relative",
                        width: "fit-content",
                        maxWidth: "74%",
                        padding: isIMessage ? "7px 12px" : "5px 9px 6px 10px",
                        borderRadius: bubbleRadius,
                        background: bubbleBg,
                        color: bubbleTextColor,
                        boxShadow:
                          platform === "telegram" && !isDark
                            ? "0 1px 2px rgba(0,0,0,0.08)"
                            : platform === "whatsapp"
                              ? "0 1px 1px rgba(0,0,0,0.12)"
                              : undefined,
                        cursor: "pointer",
                      }}
                    >
                      <div style={{ position: "relative", zIndex: 2 }}>
                      {/* iMessage Tapback badge */}
                      {isIMessage && msg.reaction && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            mutateActiveConvo((c) => ({
                              ...c,
                              messages: c.messages.map((x) =>
                                x.id === msg.id ? { ...x, reaction: null } : x,
                              ),
                            }));
                          }}
                          style={{
                            position: "absolute",
                            top: -15,
                            [isMe ? "left" : "right"]: -14,
                            zIndex: 5,
                            border: `1.5px solid ${colors.shellBg}`,
                            background: isDark ? "#3a3a3c" : "#e9e9eb",
                            color: isDark ? "#ffffff" : "#111111",
                            borderRadius: 9999,
                            padding: "1px 6px",
                            fontSize: 10.5,
                            fontWeight: 700,
                            cursor: "pointer",
                            boxShadow: "0 2px 6px rgba(0,0,0,0.16)",
                          }}
                        >
                          {msg.reaction}
                        </button>
                      )}

                      {!isMe && msg.senderName && !isIMessage && (
                        <div style={{ fontSize: 11.5, fontWeight: 600, color: colors.accent, marginBottom: 1 }}>
                          {msg.senderName}
                        </div>
                      )}

                      {msg.replyTo && (
                        <div
                          style={{
                            marginBottom: 4,
                            padding: "3px 7px",
                            borderLeft: `2px solid ${isWhatsApp ? "#06cf9c" : colors.accent}`,
                            background: isDark ? "rgba(0,0,0,0.18)" : "rgba(0,0,0,0.05)",
                            borderRadius: "4px 6px 6px 4px",
                            fontSize: 11.5,
                          }}
                        >
                          <div style={{ fontWeight: 600, color: isWhatsApp ? "#06cf9c" : colors.accent }}>
                            {msg.replyTo.author}
                          </div>
                          <div
                            style={{
                              opacity: 0.85,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                              maxWidth: 260,
                            }}
                          >
                            {msg.replyTo.text}
                          </div>
                        </div>
                      )}

                      <div
                        style={{
                          fontSize: 13.5,
                          lineHeight: 1.35,
                          whiteSpace: "pre-wrap",
                          wordBreak: "break-word",
                        }}
                      >
                        <span>{msg.text}</span>
                        {!isIMessage && (
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 3,
                              float: "right",
                              marginLeft: 8,
                              marginTop: 4,
                              fontSize: 10.5,
                              color: isMe ? colors.timeOut : colors.timeIn,
                              userSelect: "none",
                            }}
                          >
                            {msg.edited && <span style={{ fontStyle: "italic" }}>edited</span>}
                            <span>{msg.time}</span>
                            {isMe &&
                              (msg.read ? (
                                <DoubleCheckSvg color={colors.checkRead} />
                              ) : (
                                <SingleCheckSvg color={colors.timeOut} />
                              ))}
                          </span>
                        )}
                      </div>

                      {!isIMessage && msg.reaction && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            mutateActiveConvo((c) => ({
                              ...c,
                              messages: c.messages.map((x) =>
                                x.id === msg.id ? { ...x, reaction: null } : x,
                              ),
                            }));
                          }}
                          style={{
                            marginTop: 4,
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 3,
                            padding: "1px 6px",
                            borderRadius: 9999,
                            border: "none",
                            background: isDark ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.08)",
                            color: bubbleTextColor,
                            fontSize: 11,
                            cursor: "pointer",
                          }}
                        >
                          <span>{msg.reaction}</span>
                          <span style={{ fontSize: 10, opacity: 0.85 }}>1</span>
                        </button>
                      )}
                      </div>
                    </div>

                    {isIMessage && isMe && idx === lastOutgoingIdx && (
                      <span
                        style={{
                          fontSize: 10.5,
                          color: colors.muted,
                          marginTop: 2,
                          marginRight: 4,
                        }}
                      >
                        {msg.read ? `Read ${msg.time}` : "Delivered"}
                      </span>
                    )}
                  </div>
                );
              })}

              {/* Typing Indicator */}
              {isTyping && (
                <div style={{ display: "flex", justifyContent: "flex-start", marginTop: 4, marginBottom: 4 }}>
                  <div
                    style={{
                      padding: "9px 13px",
                      borderRadius: 16,
                      background: colors.inBubble,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4.5,
                    }}
                  >
                    <span className="imsg-dot-1" style={{ width: 6, height: 6, borderRadius: 9999, background: colors.muted }} />
                    <span className="imsg-dot-2" style={{ width: 6, height: 6, borderRadius: 9999, background: colors.muted }} />
                    <span className="imsg-dot-3" style={{ width: 6, height: 6, borderRadius: 9999, background: colors.muted }} />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Reply / Edit Banner */}
          {(replyTarget || editTarget) && (
            <div
              style={{
                background: colors.headerBg,
                borderTop: `1px solid ${colors.border}`,
                padding: "6px 12px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <div
                style={{
                  borderLeft: `2px solid ${colors.accent}`,
                  paddingLeft: 8,
                  minWidth: 0,
                  flex: 1,
                }}
              >
                <div style={{ fontSize: 11.5, fontWeight: 600, color: colors.accent }}>
                  {editTarget
                    ? "Edit message"
                    : `Reply to ${replyTarget?.sender === "me" ? "yourself" : activeConvo.name}`}
                </div>
                <div
                  style={{
                    fontSize: 11.5,
                    color: colors.subtext,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {(editTarget ?? replyTarget)?.text}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setReplyTarget(null);
                  setEditTarget(null);
                }}
                style={{
                  border: "none",
                  background: "transparent",
                  color: colors.muted,
                  fontSize: 14,
                  cursor: "pointer",
                }}
              >
                ×
              </button>
            </div>
          )}

          {/* Emoji Picker */}
          {emojiOpen && (
            <div
              style={{
                position: "absolute",
                left: 12,
                bottom: 58,
                width: 236,
                background: colors.sidebarBg,
                border: `1px solid ${colors.border}`,
                borderRadius: 14,
                padding: 8,
                boxShadow: "0 12px 30px rgba(0,0,0,0.28)",
                zIndex: 20,
                display: "grid",
                gridTemplateColumns: "repeat(7, 1fr)",
                gap: 4,
              }}
            >
              {QUICK_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => {
                    setDraft((d) => d + em);
                    inputRef.current?.focus();
                  }}
                  style={{
                    border: "none",
                    background: "transparent",
                    fontSize: 17,
                    padding: 4,
                    borderRadius: 6,
                    cursor: "pointer",
                  }}
                >
                  {em}
                </button>
              ))}
            </div>
          )}

          {/* BOTTOM COMPOSER */}
          <footer
            style={{
              background: platform === "imessage" ? colors.shellBg : colors.headerBg,
              borderTop: platform === "imessage" ? "none" : `1px solid ${colors.border}`,
              padding: platform === "imessage" ? "6px 12px 10px" : "7px 12px",
              display: "flex",
              alignItems: "center",
              gap: 8,
              flexShrink: 0,
              zIndex: 4,
            }}
          >
            {platform === "imessage" ? (
              <>
                <button
                  type="button"
                  onClick={() => setEmojiOpen((v) => !v)}
                  title="Apps & Emojis"
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 9999,
                    border: "none",
                    background: isDark ? "#2c2c2e" : "#e9e9eb",
                    color: colors.muted,
                    fontSize: 17,
                    fontWeight: 500,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  +
                </button>
                <div
                  style={{
                    flex: 1,
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    background: colors.inputBg,
                    border: `1px solid ${isDark ? "rgba(255,255,255,0.16)" : "#d1d1d6"}`,
                    borderRadius: 9999,
                    padding: "5px 6px 5px 12px",
                  }}
                >
                  <textarea
                    ref={inputRef}
                    rows={1}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleSend();
                      }
                    }}
                    placeholder="iMessage"
                    style={{
                      flex: 1,
                      border: "none",
                      outline: "none",
                      background: "transparent",
                      color: colors.inText,
                      fontSize: 13.5,
                      resize: "none",
                      lineHeight: 1.35,
                      fontFamily: "inherit",
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleSend}
                    title="Send iMessage"
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 9999,
                      border: "none",
                      background: draft.trim() ? colors.accent : "transparent",
                      color: draft.trim() ? "#ffffff" : colors.muted,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    {draft.trim() ? (
                      <svg width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.6" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 19V5m-6 6l6-6 6 6" />
                      </svg>
                    ) : (
                      <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 2a3 3 0 00-3 3v6a3 3 0 006 0V5a3 3 0 00-3-3z" />
                        <path strokeLinecap="round" d="M19 10v1a7 7 0 01-14 0v-1M12 18v4" />
                      </svg>
                    )}
                  </button>
                </div>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setEmojiOpen((v) => !v)}
                  title="Emojis"
                  style={{
                    border: "none",
                    background: "transparent",
                    color: colors.muted,
                    cursor: "pointer",
                    padding: 4,
                    fontSize: 17,
                    lineHeight: 1,
                  }}
                >
                  😊
                </button>

                <div
                  style={{
                    flex: 1,
                    background: colors.inputBg,
                    borderRadius: platform === "discord" ? 8 : 18,
                    padding: "6px 12px",
                    display: "flex",
                    alignItems: "center",
                  }}
                >
                  <textarea
                    ref={inputRef}
                    rows={1}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleSend();
                      }
                    }}
                    placeholder={
                      platform === "discord"
                        ? `Message @${activeConvo.name}`
                        : platform === "whatsapp"
                          ? "Type a message"
                          : "Write a message..."
                    }
                    style={{
                      width: "100%",
                      border: "none",
                      outline: "none",
                      background: "transparent",
                      color: colors.inText,
                      fontSize: 13.5,
                      resize: "none",
                      lineHeight: 1.35,
                      fontFamily: "inherit",
                    }}
                  />
                </div>

                <button
                  type="button"
                  onClick={handleSend}
                  title="Send message"
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 9999,
                    border: "none",
                    background:
                      platform === "whatsapp" && draft.trim()
                        ? "#00a884"
                        : "transparent",
                    color:
                      platform === "whatsapp" && draft.trim()
                        ? "#ffffff"
                        : draft.trim()
                          ? colors.accent
                          : colors.muted,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  <svg width="17" height="17" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
                  </svg>
                </button>
              </>
            )}
          </footer>
        </section>
      </div>

      {/* MESSAGE CONTEXT POPOVER */}
      {menuTarget && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: "fixed",
            left: Math.min(menuTarget.x, (typeof window !== "undefined" ? window.innerWidth : 900) - 190),
            top: Math.min(menuTarget.y, (typeof window !== "undefined" ? window.innerHeight : 700) - 190),
            width: 180,
            background: colors.sidebarBg,
            border: `1px solid ${colors.border}`,
            borderRadius: 12,
            boxShadow: "0 12px 32px rgba(0,0,0,0.35)",
            padding: "5px 0",
            zIndex: 80,
            fontSize: 12.5,
            color: colors.inText,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "4px 10px 6px",
              borderBottom: `1px solid ${colors.border}`,
              marginBottom: 4,
            }}
          >
            {(platform === "imessage" ? IMESSAGE_TAPBACKS : DEFAULT_REACTIONS).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => {
                  const tid = menuTarget.msg.id;
                  mutateActiveConvo((c) => ({
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === tid ? { ...m, reaction: m.reaction === r ? null : r } : m,
                    ),
                  }));
                  setMenuTarget(null);
                }}
                style={{
                  border: "none",
                  background: "transparent",
                  cursor: "pointer",
                  fontSize: r.length > 2 ? 10 : 14,
                  fontWeight: 700,
                  color: colors.inText,
                  padding: 2,
                }}
              >
                {r}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              setEditTarget(null);
              setReplyTarget(menuTarget.msg);
              setMenuTarget(null);
              inputRef.current?.focus();
            }}
            style={{
              width: "100%",
              border: "none",
              background: "transparent",
              color: colors.inText,
              textAlign: "left",
              padding: "6px 12px",
              cursor: "pointer",
              fontSize: 12.5,
            }}
          >
            ↩ Reply
          </button>

          <button
            type="button"
            onClick={() => {
              if (typeof navigator !== "undefined" && navigator.clipboard) {
                void navigator.clipboard.writeText(menuTarget.msg.text);
              }
              setToast("Copied message");
              setMenuTarget(null);
            }}
            style={{
              width: "100%",
              border: "none",
              background: "transparent",
              color: colors.inText,
              textAlign: "left",
              padding: "6px 12px",
              cursor: "pointer",
              fontSize: 12.5,
            }}
          >
            📋 Copy Text
          </button>

          {menuTarget.msg.sender === "me" && (
            <button
              type="button"
              onClick={() => {
                setReplyTarget(null);
                setEditTarget(menuTarget.msg);
                setDraft(menuTarget.msg.text);
                setMenuTarget(null);
                inputRef.current?.focus();
              }}
              style={{
                width: "100%",
                border: "none",
                background: "transparent",
                color: colors.inText,
                textAlign: "left",
                padding: "6px 12px",
                cursor: "pointer",
                fontSize: 12.5,
              }}
            >
              ✏️ Edit
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              const tid = menuTarget.msg.id;
              mutateActiveConvo((c) => ({
                ...c,
                messages: c.messages.filter((m) => m.id !== tid),
              }));
              setToast("Message deleted");
              setMenuTarget(null);
            }}
            style={{
              width: "100%",
              border: "none",
              background: "transparent",
              color: "#f87171",
              textAlign: "left",
              padding: "6px 12px",
              cursor: "pointer",
              fontSize: 12.5,
            }}
          >
            🗑️ Delete
          </button>
        </div>
      )}

      {/* TOAST */}
      {toast && (
        <div
          style={{
            position: "absolute",
            top: 56,
            left: "50%",
            transform: "translateX(-50%)",
            background: "rgba(17, 24, 39, 0.9)",
            color: "#ffffff",
            fontSize: 12,
            fontWeight: 500,
            padding: "5px 12px",
            borderRadius: 9999,
            zIndex: 90,
            pointerEvents: "none",
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}

/** Entry point for `openui generate src/lib/library.ts --spec`, which writes both exports to `src/generated/spec.json`. */
import {
  library as baseLibrary,
  promptOptions as basePromptOptions,
} from "@openuidev/intelligent-ui-library";
import {
  defineAction,
  defineComponent,
  tagSchemaId,
  type PromptOptions,
} from "@openuidev/react-lang";
import React from "react";
import { z } from "zod/v4";
import { ChannelFrame } from "@/lib/components/channel-frame";
import { ChatMockCard } from "@/lib/components/chat-mock-card";
import { DynamicIslandCard } from "@/lib/components/dynamic-island-card";
import { EmailComposerCard } from "@/lib/components/email-composer-card";
import { EntityDeepDiveCard } from "@/lib/components/entity-deep-dive-card";
import { FullscreenHtmlView } from "@/lib/components/fullscreen-html-view";
import { NextSteps } from "@/lib/components/next-steps";
import {
  DecisionCard,
  ReviewRankCard,
} from "@/lib/components/review-rank-card";
import {
  smartInboxAdditionalRules,
  smartInboxExamples,
} from "@/lib/prompt-options";

const nodeSchema = z.any();
tagSchemaId(nodeSchema, "Node");
const childrenSchema = z.array(nodeSchema);

const ChannelEnum = z.enum([
  "gmail",
  "imessage",
  "whatsapp",
  "telegram",
  "discord",
  "slack",
]);

const ChannelStatusEnum = z.enum(["needs_reply", "sent", "archived"]);

const ChannelMetricTileSchema = z.object({
  label: z.string(),
  value: z.string(),
  sublabel: z.string().optional(),
  tone: z.enum(["default", "green", "blue"]).optional(),
});

const ChannelFrameComponent = defineComponent({
  name: "ChannelFrame",
  description:
    "Platform-native inbox card chrome for Gmail, Messages (imessage), WhatsApp, Telegram, Discord, and Slack with built-in PNG Save Image export and optional royal-blue gradient metrics header.",
  props: z.object({
    channel: ChannelEnum,
    sender: z.string(),
    handleOrEmail: z.string(),
    timestamp: z.string(),
    subject: z.string().nullish(),
    status: ChannelStatusEnum.nullish(),
    children: childrenSchema.nullish(),
    variant: z.enum(["default", "gradient"]).nullish(),
    summaryHeadline: z.string().nullish(),
    metrics: z.array(ChannelMetricTileSchema).nullish(),
  }),
  component: ({ props, renderNode }) =>
    React.createElement(
      ChannelFrame,
      {
        channel: props.channel,
        sender: props.sender,
        handleOrEmail: props.handleOrEmail,
        timestamp: props.timestamp,
        subject: props.subject ?? undefined,
        status: props.status ?? undefined,
        variant: props.variant ?? undefined,
        summaryHeadline: props.summaryHeadline ?? undefined,
        metrics: props.metrics ?? undefined,
      },
      renderNode(props.children) as React.ReactNode,
    ),
});

const ReviewQuoteSchema = z.object({
  author: z.string(),
  rating: z.string(),
  snippet: z.string(),
  sourceName: z.string(),
  sourceUrl: z.string(),
});

const BookingLinkSchema = z.object({
  label: z.string(),
  url: z.string(),
});

const NearbyVenueSchema = z.object({
  name: z.string(),
  address: z.string().optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  formats: z.string().optional(),
});

const DecisionDomainEnum = z.enum([
  "movie",
  "place",
  "product",
  "trip",
  "general",
]);

const RankedPlaceSchema = z.object({
  rank: z.number(),
  name: z.string(),
  overallScore: z.number().describe("Rating out of 5, e.g. 4.7"),
  priceRange: z.string().optional(),
  ticketPriceRange: z
    .string()
    .optional()
    .describe("Ticket or entry price range, e.g. '₹180 – ₹400' or '₹500 – ₹1,400'"),
  address: z.string().optional(),
  lat: z.number().optional().describe("Latitude for spatial map pins"),
  lng: z.number().optional().describe("Longitude for spatial map pins"),
  qualityScore: z.number().describe("Love / quality score out of 5, e.g. 4.8"),
  cleanlinessScore: z.number().describe("Popularity / safety / demand score out of 5, e.g. 4.6"),
  valueScore: z.number().describe("Value score out of 5, e.g. 4.5"),
  verdict: z.string(),
  imageUrl: z.string().optional(),
  cuisineOrCategory: z.string().optional(),
  hoursNote: z.string().optional(),
  highlights: z.array(z.string()).optional(),
  highlightTag: z.string().optional().describe("e.g. 'Most Loved', 'Popular', 'Best Value'"),
  reviewCount: z.string().optional().describe("e.g. '1,240 reviews'"),
  peopleLove: z.array(z.string()).optional(),
  mapUrl: z.string().optional(),
  bookingLinks: z.array(BookingLinkSchema).optional(),
  culturalNote: z
    .string()
    .optional()
    .describe("Historical or cultural meaning of a landmark/place so visitors connect."),
  releaseInfo: z
    .string()
    .optional()
    .describe("Movie release date, runtime, and languages, e.g. 'Dec 17, 2026 · 2h 40m · English & Hindi'"),
  synopsis: z
    .string()
    .optional()
    .describe("Clear 2-sentence newcomer synopsis explaining what the movie/product is and why pick it."),
  ticketTiers: z
    .array(z.string())
    .optional()
    .describe("Movie seat/price tiers, e.g. ['Classic: ₹160–₹220', 'Prime: ₹240–₹280', 'Recliner: ₹380–₹450']"),
  nearbyVenues: z
    .array(NearbyVenueSchema)
    .optional()
    .describe("For movies/events: nearby cinemas/venues with lat/lng coordinates for the map"),
  bestFor: z
    .string()
    .optional()
    .describe("For products/trips: concise 'Best For' label, e.g. 'Dry & sensitive skin'"),
  specs: z
    .array(z.string())
    .optional()
    .describe("For skincare/products/electronics: key active ingredients or hardware specs"),
  buzzLabel: z
    .string()
    .optional()
    .describe("Short buzz/popularity pill, e.g. '94% Must-Watch' or 'Dermatologist Favorite'"),
  reviews: z.array(ReviewQuoteSchema),
});

const OtherRecommendationSchema = z.object({
  name: z.string(),
  tag: z.string(),
  note: z.string(),
  rating: z.number().optional(),
});

const DecisionCardPropsSchema = z.object({
  title: z.string(),
  location: z.string(),
  category: z.string().optional(),
  items: z.array(RankedPlaceSchema),
  otherRecommendations: z.array(OtherRecommendationSchema).optional(),
  domain: DecisionDomainEnum.optional(),
});

const ReviewRankCardComponent = defineComponent({
  name: "ReviewRankCard",
  description:
    "Universal polymorphic comparison & decision card adapting cleanly across movies (posters, newcomer synopsis, ticket tiers, nearby cinemas), products (specs, Best For, score bars, Amazon/Nykaa/Reddit quotes), places, and trips.",
  props: DecisionCardPropsSchema,
  component: ({ props }) =>
    React.createElement(ReviewRankCard, {
      title: props.title,
      location: props.location,
      category: props.category,
      items: props.items,
      otherRecommendations: props.otherRecommendations,
      domain: props.domain,
    }),
});

const DecisionCardComponent = defineComponent({
  name: "DecisionCard",
  description:
    "Universal polymorphic decision & comparison card for movies, cinemas, restaurants, public places, trips, skincare, electronics, and products.",
  props: DecisionCardPropsSchema,
  component: ({ props }) =>
    React.createElement(DecisionCard, {
      title: props.title,
      location: props.location,
      category: props.category,
      items: props.items,
      otherRecommendations: props.otherRecommendations,
      domain: props.domain,
    }),
});

const NextStepsComponent = defineComponent({
  name: "NextSteps",
  description:
    "Muse-style interactive follow-up question cards rendered below a decision or deep-dive so the user can click any next prompt to continue immediately.",
  props: z.object({
    suggestions: z.array(z.string()),
    title: z.string().optional(),
  }),
  component: ({ props }) =>
    React.createElement(NextSteps, {
      suggestions: props.suggestions,
      title: props.title,
    }),
});

const DeepDiveStatSchema = z.object({
  label: z.string(),
  value: z.string(),
  sublabel: z.string().optional(),
});

const DeepDiveHighlightSchema = z.object({
  title: z.string(),
  caption: z.string(),
  imageUrl: z.string().optional(),
});

const DeepDiveItemSchema = z.object({
  name: z.string(),
  roleOrSubtitle: z.string(),
  group: z.string(),
  imageUrl: z.string().optional(),
  badge: z.string().optional(),
});

const DeepDiveSourceSchema = z.object({
  title: z.string(),
  domain: z.string(),
  url: z.string(),
});

const EntityDeepDiveCardComponent = defineComponent({
  name: "EntityDeepDiveCard",
  description:
    "Multi-image visual deep-dive board for unscoped queries ('tell me about X', 'full cast of X', 'explain X') featuring a hero poster banner, summary, 4 stat tiles, 3-4 visual highlight cards with images, interactive client-side group filter tabs over visual cards, callout card, and clickable web sources.",
  props: z.object({
    title: z.string(),
    subtitle: z.string().optional(),
    badge: z.string().optional(),
    heroImageUrl: z.string().optional(),
    summary: z.string(),
    stats: z.array(DeepDiveStatSchema).optional(),
    visualHighlights: z.array(DeepDiveHighlightSchema).optional(),
    tabsLabel: z.string().optional(),
    items: z.array(DeepDiveItemSchema).optional(),
    calloutTitle: z.string().optional(),
    calloutBody: z.string().optional(),
    sources: z.array(DeepDiveSourceSchema).optional(),
  }),
  component: ({ props }) =>
    React.createElement(EntityDeepDiveCard, {
      title: props.title,
      subtitle: props.subtitle,
      badge: props.badge,
      heroImageUrl: props.heroImageUrl,
      summary: props.summary,
      stats: props.stats,
      visualHighlights: props.visualHighlights,
      tabsLabel: props.tabsLabel,
      items: props.items,
      calloutTitle: props.calloutTitle,
      calloutBody: props.calloutBody,
      sources: props.sources,
    }),
});

const EmailComposerCardComponent = defineComponent({
  name: "EmailComposerCard",
  description:
    "Structured Gmail composer with a light-neutral two-column summary strip, rounded removable recipient pills, subject input, Concise/Warm/Formal/Casual tone selector, email draft textarea, Copy Draft, and Send via Gmail CTA.",
  props: z.object({
    recipients: z.array(z.string()),
    subject: z.string(),
    draft: z.string(),
    summaryLeftLabel: z.string().optional(),
    summaryLeftValue: z.string().optional(),
    summaryRightLabel: z.string().optional(),
    summaryRightValue: z.string().optional(),
    helperText: z.string().optional(),
    defaultTone: z.enum(["Concise", "Warm", "Formal", "Casual"]).optional(),
  }),
  component: ({ props }) =>
    React.createElement(EmailComposerCard, {
      recipients: props.recipients,
      subject: props.subject,
      draft: props.draft,
      summaryLeftLabel: props.summaryLeftLabel,
      summaryLeftValue: props.summaryLeftValue,
      summaryRightLabel: props.summaryRightLabel,
      summaryRightValue: props.summaryRightValue,
      helperText: props.helperText,
      defaultTone: props.defaultTone,
    }),
});

const BaseHtmlView = baseLibrary.components.HtmlView;

const FullscreenHtmlViewComponent = defineComponent({
  name: "HtmlView",
  description:
    BaseHtmlView?.description ??
    "Interactive HTML/CSS/JS micro-app, game, or canvas rendered inside a Fullscreen-capable toolbar.",
  props: z.object({
    html: z.string(),
    height: z.number().optional(),
    title: z.string().optional(),
  }),
  component: (renderProps) => {
    const resolvedHeight = Math.max(renderProps.props.height ?? 540, 540);
    const normalizedRenderProps = {
      ...renderProps,
      props: { ...renderProps.props, height: resolvedHeight },
    };
    const baseNode = BaseHtmlView
      ? BaseHtmlView.component(normalizedRenderProps)
      : React.createElement("iframe", {
          title: renderProps.props.title ?? "Interactive App",
          srcDoc: renderProps.props.html,
          sandbox: "",
          referrerPolicy: "no-referrer",
          style: {
            width: "100%",
            height: resolvedHeight,
            border: "none",
          },
        });

    return React.createElement(
      FullscreenHtmlView,
      {
        title: renderProps.props.title ?? "Interactive App",
        height: resolvedHeight,
      },
      baseNode as React.ReactNode,
    );
  },
});

export const SendEmailAction = defineAction({
  name: "SendEmail",
  description: "Send the composed Gmail message and mark the inbox item as Sent.",
  params: z.object({
    to: z.string(),
    subject: z.string(),
    body: z.string(),
  }),
});

export const SendDmReplyAction = defineAction({
  name: "SendDmReply",
  description:
    "Send a reply on Messages (imessage), WhatsApp, Telegram, Discord, or Slack and mark the item Sent.",
  params: z.object({
    channel: ChannelEnum,
    recipient: z.string(),
    body: z.string(),
  }),
});

export const CopyDraftAction = defineAction({
  name: "CopyDraft",
  description: "Copy the draft reply text to the user clipboard.",
  params: z.object({
    text: z.string(),
  }),
});

export const SaveSnapAction = defineAction({
  name: "SaveSnap",
  description: "Save a 2x PNG snapshot of the active channel card to Saved Snaps.",
  params: z.object({}),
});

export const ArchiveItemAction = defineAction({
  name: "ArchiveItem",
  description: "Archive the current inbox item and advance to the next pending item.",
  params: z.object({
    reason: z.string().optional(),
  }),
});

const ChatMockPlatformSchema = z
  .string()
  .describe(
    "Messaging platform name: 'telegram', 'imessage', 'whatsapp', 'discord', 'slack', 'signal', or any custom messaging app.",
  );

const ChatMockMessageSchema = z.object({
  id: z.string().optional(),
  type: z.enum(["message", "date"]).optional(),
  sender: z.enum(["me", "them"]).optional(),
  senderName: z.string().optional(),
  text: z.string().optional(),
  label: z
    .string()
    .optional()
    .describe("Date separator label when type is 'date', e.g. 'Yesterday' or 'Today'"),
  time: z.string().optional(),
  read: z.boolean().optional(),
  edited: z.boolean().optional(),
  reaction: z.string().optional(),
  replyToAuthor: z.string().optional(),
  replyToText: z.string().optional(),
});

const ChatMockSidebarChatSchema = z.object({
  id: z.string(),
  name: z.string(),
  avatarText: z.string().optional(),
  status: z.string().optional(),
  folder: z.string().optional(),
  unreadCount: z.number().optional(),
  lastTime: z.string().optional(),
  lastMessage: z.string().optional(),
  isLastFromMe: z.boolean().optional(),
  pinned: z.boolean().optional(),
});

const ChatMockCardComponent = defineComponent({
  name: "ChatMockCard",
  description:
    "Focused single-pane interactive DM & chat mockup UI for Telegram, Apple Messages (imessage), WhatsApp, Discord, Slack, or any custom messaging app with authentic bubble tails/dark-light theme/tapbacks, live composer, Simulate Reply, Fullscreen, and PNG export.",
  props: z.object({
    platform: ChatMockPlatformSchema,
    contactName: z.string(),
    statusText: z.string(),
    avatarText: z.string().nullish(),
    messages: z.array(ChatMockMessageSchema),
    simulatedReplies: z.array(z.string()).nullish(),
    sidebarChats: z.array(ChatMockSidebarChatSchema).nullish(),
    themeMode: z.enum(["dark", "light"]).nullish(),
    composerPrefill: z.string().nullish(),
  }),
  component: ({ props }) =>
    React.createElement(ChatMockCard, {
      platform: props.platform,
      contactName: props.contactName,
      statusText: props.statusText,
      avatarText: props.avatarText ?? undefined,
      messages: props.messages,
      simulatedReplies: props.simulatedReplies ?? undefined,
      sidebarChats: props.sidebarChats ?? undefined,
      themeMode: props.themeMode ?? undefined,
      composerPrefill: props.composerPrefill ?? undefined,
    }),
});

const DynamicIslandCardComponent = defineComponent({
  name: "DynamicIslandCard",
  description:
    "Interactive Apple iOS Dynamic Island & Live Activity widget with clickable Options pills (idle, ring, timer, record, music, airdrop, airdropMini, lowBattery, phone, findmy, screenRecord) and Fullscreen toggle.",
  props: z.object({
    initialMode: z
      .enum([
        "idle",
        "ring",
        "timer",
        "record",
        "music",
        "airdrop",
        "airdropMini",
        "lowBattery",
        "phone",
        "findmy",
        "screenRecord",
      ])
      .nullish(),
    title: z.string().nullish(),
  }),
  component: ({ props }) =>
    React.createElement(DynamicIslandCard, {
      initialMode: props.initialMode ?? undefined,
      title: props.title ?? undefined,
    }),
});

export const library = baseLibrary.extend!({
  components: {
    add: [
      ChannelFrameComponent,
      ChatMockCardComponent,
      DecisionCardComponent,
      DynamicIslandCardComponent,
      EmailComposerCardComponent,
      EntityDeepDiveCardComponent,
      NextStepsComponent,
      ReviewRankCardComponent,
    ],
    override: [FullscreenHtmlViewComponent],
  },
  actions: {
    add: [
      SendEmailAction,
      SendDmReplyAction,
      CopyDraftAction,
      SaveSnapAction,
      ArchiveItemAction,
    ],
  },
});

export const promptOptions: PromptOptions = {
  ...basePromptOptions,
  bindings: true,
  additionalRules: [
    ...(basePromptOptions.additionalRules ?? []),
    ...smartInboxAdditionalRules,
  ],
  examples: [
    ...smartInboxExamples,
    ...(basePromptOptions.examples ?? []),
  ],
};

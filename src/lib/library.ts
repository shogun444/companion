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
import { GuitarStudio } from "@/components/guitar/studio";
import { FullscreenHtmlView } from "@/lib/components/fullscreen-html-view";
import { CalendarPlan } from "@/components/calendar/calendar-plan";
import { DataChart, DataKpi, DocDataTable } from "@/components/documents";
import { ChartRenderer } from "@/components/kit";
import { GmailSearchResults } from "@/components/gmail-search-results";
import { GithubBounties } from "@/components/github/github-bounties";
import { GithubContributions } from "@/components/github/github-contributions";
import { GithubPullRequests } from "@/components/github/github-pull-requests";
import { GithubReviewThemes } from "@/components/github/github-review-themes";
import { NextSteps } from "@/lib/components/next-steps";
import { StockMarket } from "@/lib/components/stock-market";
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
  // A distinct schema object so DecisionCard gets its own JSON Schema $def;
  // sharing ReviewRankCard's object made parsers drop DecisionCard.
  props: z.object({ ...DecisionCardPropsSchema.shape }),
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
    "Multi-image visual deep-dive board for a single person, movie, show, or other named entity ('tell me about X', 'who is X', 'full cast of X'; not general-knowledge explanations) featuring a hero poster banner, summary, 4 stat tiles, 3-4 visual highlight cards with images, interactive client-side group filter tabs over visual cards, callout card, and clickable web sources.",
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
    draftId: z
      .string()
      .optional()
      .describe("Host-assigned draft ID. Set only by the app for drafts built from Gmail; never invent one."),
  }),
  component: ({ props }) =>
    React.createElement(EmailComposerCard, {
      draftId: props.draftId,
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

const GmailSearchComponent = defineComponent({
  name: "GmailSearch",
  description:
    "Shows the user's REAL Gmail messages matching a Gmail search query (fetched live; never invent results). Use for any request to find/show the user's own emails, invoices or receipts.",
  props: z.object({
    query: z.string(),
    title: z.string().optional(),
  }),
  component: ({ props }) =>
    React.createElement(GmailSearchResults, {
      query: props.query,
      title: props.title,
    }),
});

// GitHub components fetch REAL data from /api/github/* in the browser for
// display only. Nothing they fetch is sent to the model (Requirement 15.18).
const GITHUB_GROUNDING =
  "Fetches REAL data live from the user's GitHub (read-only token) and renders it itself; the data is shown to the user only and never sent to you. Do NOT state any numbers, names, or facts about it yourself. Pass the current year when the user does not name one.";

// Scope props shared by every Github* component. The server applies them to
// the GitHub search and shows a compact view when owner or repo is set.
const GITHUB_SCOPE =
  'Scope (optional, pass null to skip): owner = an org or user login for "in <org>" (e.g. "thesysdev"); repo = "owner/name" for "in <owner/name>"; login = another GitHub username for "<username>\'s" or "for user X" (omit for the user\'s own account; the view labels public profiles and never swaps in the connected account).';
const GithubScopeShape = {
  owner: z.string().nullish(),
  repo: z.string().nullish(),
  login: z.string().nullish(),
};
const GithubStateEnum = z.enum(["all", "merged", "open", "closed"]);
const scopeProps = (p: { owner?: string | null; repo?: string | null; login?: string | null }) => ({
  owner: p.owner ?? undefined,
  repo: p.repo ?? undefined,
  login: p.login ?? undefined,
});

const GithubContributionsComponent = defineComponent({
  name: "GithubContributions",
  description: `Shows GitHub contributions for a year: total, commits/PRs/reviews/issues, heatmap, monthly chart, organizations and repositories. With owner or repo it shows only contributions in that org/repo (commits and PRs there, merged/open/closed) in a compact view. Use for contribution counts, activity, orgs, or repos. ${GITHUB_SCOPE} ${GITHUB_GROUNDING}`,
  props: z.object({
    year: z.number().int(),
    ...GithubScopeShape,
  }),
  component: ({ props }) => React.createElement(GithubContributions, { year: props.year, ...scopeProps(props) }),
});

const GithubPullRequestsComponent = defineComponent({
  name: "GithubPullRequests",
  description: `Shows authored GitHub pull requests for a year with merged/open/closed counts, merge conflicts, changes requested, state filter chips, and a clickable PR list (opens PR details with reviews, CodeRabbit comments, timeline, and commit graph). With owner or repo it lists only PRs there. Use for merged PRs, conflicts, or changes requested. ${GITHUB_SCOPE} ${GITHUB_GROUNDING}`,
  props: z.object({
    year: z.number().int(),
    state: GithubStateEnum.nullish(),
    ...GithubScopeShape,
  }),
  component: ({ props }) =>
    React.createElement(GithubPullRequests, { year: props.year, state: props.state ?? undefined, ...scopeProps(props) }),
});

const GithubReviewThemesComponent = defineComponent({
  name: "GithubReviewThemes",
  description: `Shows review feedback received on GitHub PRs for a year: actionable comments with excerpt, file:line, and a link to each comment, grouped by fixed keyword rules (not AI), with CodeRabbit kept separate and bot summaries ignored. With owner or repo it analyzes only PRs there. Use for reviewer feedback, "feedback I received", repeated mistakes, or CodeRabbit comments; pair it with GithubContributions or GithubPullRequests using the SAME scope when the user asks for both. state limits which PRs are analyzed. ${GITHUB_SCOPE} ${GITHUB_GROUNDING}`,
  props: z.object({
    year: z.number().int(),
    ...GithubScopeShape,
    state: GithubStateEnum.nullish(),
  }),
  component: ({ props }) =>
    React.createElement(GithubReviewThemes, { year: props.year, state: props.state ?? undefined, ...scopeProps(props) }),
});

const GithubBountiesComponent = defineComponent({
  name: "GithubBounties",
  description: `Shows bounty evidence (bounty labels or bounty-bot comments) on recent GitHub PRs for a year. It never shows awards, payouts, or amounts because no award record is connected. Use for any bounty question. ${GITHUB_SCOPE} ${GITHUB_GROUNDING}`,
  props: z.object({
    year: z.number().int(),
    ...GithubScopeShape,
  }),
  component: ({ props }) => React.createElement(GithubBounties, { year: props.year, ...scopeProps(props) }),
});

// Document components read the uploaded file from the browser doc store and
// compute every number themselves (Requirement 15.13).
const DOC_GROUNDING =
  "Numbers are computed deterministically from the uploaded file; never type numbers yourself. Use the fileId and exact column names from the <document> context.";

const DocAggEnum = z.enum(["count", "sum", "avg", "min", "max", "median"]);
const DocFilterSchema = z.object({
  column: z.string(),
  op: z.enum(["eq", "neq", "gt", "gte", "lt", "lte", "contains"]),
  value: z.union([z.string(), z.number()]),
});

const DataChartComponent = defineComponent({
  name: "DataChart",
  description: `Chart of an uploaded CSV. x is the group-by column (the x column for scatter), y the measure column; agg defaults to sum with y, count without. Date x columns are bucketed by month unless bucket is set. Use flow for categories, line for time, heatmap for a matrix. Optional final seriesBy is a second column with a few categories, for example region for a monthly trend or a heatmap. Use scatter with seriesBy for colored points. ${DOC_GROUNDING}`,
  props: z.object({
    fileId: z.string(),
    chart: z.enum(["flow", "heatmap", "bar", "line", "pie", "donut", "scatter"]),
    x: z.string(),
    y: z.string().optional(),
    agg: DocAggEnum.optional(),
    bucket: z.enum(["day", "month", "year"]).optional(),
    filter: z.array(DocFilterSchema).optional(),
    sort: z.enum(["value_desc", "value_asc", "label_asc"]).optional(),
    limit: z.number().int().optional(),
    title: z.string().optional(),
    seriesBy: z.string().optional(),
  }),
  component: ({ props }) =>
    React.createElement(DataChart, {
      fileId: props.fileId,
      chart: props.chart,
      seriesBy: props.seriesBy,
      x: props.x,
      y: props.y,
      agg: props.agg,
      bucket: props.bucket,
      filter: props.filter,
      sort: props.sort,
      limit: props.limit,
      title: props.title,
    }),
});

const DataTableComponent = defineComponent({
  name: "DataTable",
  description: `Rows of an uploaded CSV with a Row column of 1-based source row numbers. mode "outliers" lists IQR outliers of the numeric column given in column. ${DOC_GROUNDING}`,
  props: z.object({
    fileId: z.string(),
    columns: z.array(z.string()).optional(),
    filter: z.array(DocFilterSchema).optional(),
    sort: z.object({ column: z.string(), dir: z.enum(["asc", "desc"]).optional() }).optional(),
    limit: z.number().int().optional(),
    mode: z.enum(["rows", "outliers"]).optional(),
    column: z.string().optional(),
    title: z.string().optional(),
  }),
  component: ({ props }) =>
    React.createElement(DocDataTable, {
      fileId: props.fileId,
      columns: props.columns,
      filter: props.filter,
      sort: props.sort,
      limit: props.limit,
      mode: props.mode,
      column: props.column,
      title: props.title,
    }),
});

const DataKpiComponent = defineComponent({
  name: "DataKpi",
  description: `KPI tiles for an uploaded CSV. Each metric requires column and agg. Pass the same filter as the charts and table as the third argument. ${DOC_GROUNDING}`,
  props: z.object({
    fileId: z.string(),
    metrics: z.array(
      z.object({
        column: z.string(),
        agg: DocAggEnum,
        label: z.string().optional(),
      }),
    ),
    filter: z.array(DocFilterSchema).optional(),
  }),
  component: ({ props }) => React.createElement(DataKpi, props),
});

const GuitarStudioComponent = defineComponent({
  name: "GuitarStudio",
  description: "Local editable guitar score. Only render an existing session ID supplied by Companion. Never invent an ID.",
  props: z.object({ sessionId: z.string() }),
  component: ({ props }) => React.createElement(GuitarStudio, { sessionId: props.sessionId }),
});

// Calendar plan: the component validates, previews, and creates events only
// after the user's explicit confirmation (Requirements 15.16, 15.17).
const CalendarPlanComponent = defineComponent({
  name: "CalendarPlan",
  description:
    "Compact, editable preview of calendar events parsed from the user's own words; creates nothing until the user confirms. Never set a time the user didn't give, except the suggested defaults (workout 08:00, cooking/meals 13:00, coding/study 14:00): leave start empty and the card fills and labels them, or set that exact default with suggested {start: true}. Otherwise leave start empty (shown as Time needed). kind: block holds time, reminder is a 15-min nudge, info is a display-only row (rest day) never created. recurrence: weekly (days), daily, interval (intervalDays 2-30 from startDate), once (date). Put targets like protein goals in notes and your interpretation in assumption.",
  props: z.object({
    events: z.array(
      z.object({
        title: z.string(),
        days: z.array(z.enum(["MO", "TU", "WE", "TH", "FR", "SA", "SU"])).optional(),
        date: z.string().optional(),
        start: z.string().optional(),
        end: z.string().optional(),
        notes: z.string().optional(),
        reminderMinutes: z.number().optional(),
        recurrence: z.enum(["weekly", "daily", "interval", "once"]).optional(),
        intervalDays: z.number().optional(),
        startDate: z.string().optional(),
        kind: z.enum(["block", "reminder", "info"]).optional(),
        assumption: z.string().optional(),
        suggested: z.object({ start: z.boolean().optional() }).optional(),
        until: z.string().optional(),
      }),
    ),
    timezone: z.string().optional(),
  }),
  component: ({ props }) =>
    React.createElement(CalendarPlan, { events: props.events, timezone: props.timezone }),
});

const BaseHtmlView = baseLibrary.components.HtmlView;

const BaseChart = baseLibrary.components.Chart;
const AnalyticsChartComponent = defineComponent({
  name: "Chart",
  description: "Use flow for category comparisons, line for trends with one or more numeric series, heatmap for a matrix, and donut for shares. x names the label column, series lists numeric columns.",
  props: z.object({
    type: z.enum(["flow", "heatmap", "bar", "line", "area", "pie", "donut", "scatter"]),
    data: z.array(z.record(z.string(), z.union([z.string(), z.number()]))),
    x: z.string().optional(),
    series: z.array(z.string()).optional(),
    format: z.enum(["number", "percent"]).optional(),
    stacked: z.boolean().optional(),
    height: z.number().optional(),
  }),
  component: (renderProps) => {
    const { type, data, x, series, height } = renderProps.props;
    const first = data[0] ?? {};
    const category = x ?? Object.keys(first).find(key => typeof first[key] === "string") ?? Object.keys(first)[0];
    const keys = series?.length ? series : Object.keys(first).filter(key => key !== category && typeof first[key] === "number");
    if (type === "line" || type === "flow" || type === "bar" || type === "heatmap") {
      if (!keys.length) return null;
      return React.createElement(ChartRenderer, {
        type: type === "bar" ? "flow" : type,
        axes: { x: category, y: keys.length === 1 ? keys[0] : "Value" },
        straight: type === "line" && keys.length > 1,
        title: keys.length === 1 ? keys[0] : keys.join(" · "),
        data: data.map(row => ({ label: String(row[category] ?? ""), value: Number(row[keys[0]]) })),
        series: keys.length === 1 ? undefined : keys.map(key => ({
          name: key, values: data.map(row => typeof row[key] === "number" ? row[key] : null),
        })),
        height,
      });
    }
    if (type === "area" || keys.length !== 1) {
      return React.createElement("div", { className: "oui-analytics-card oui-chart-panel" }, React.createElement(BaseChart.component, renderProps));
    }
    const key = keys[0];
    const rows = data.filter(row => typeof row[key] === "number");
    return React.createElement(ChartRenderer, {
      type,
      title: key,
      axes: { x: category, y: key },
      height,
      data: type === "scatter"
        ? rows.filter(row => Number.isFinite(Number(row[category]))).map(row => ({ x: Number(row[category]), y: Number(row[key]) }))
        : rows.map(row => ({ label: String(row[category] ?? ""), value: Number(row[key]) })),
    });
  },
});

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

const StockMarketComponent = defineComponent({
  name: "StockMarket",
  description:
    "Interactive stock quote cards with real edge-to-edge area sparklines, authentic monochrome logos, hover scrubbing (card morphs into historical date/price/% with subtle focus blur), and discreet source/as-of caption. Fetches REAL quote + historical data from /api/stocks and caches it by asOf. Call get_stock_data FIRST, write a concise 1-3 sentence conversational summary from the tool result, and pass the resolved ticker symbols, range ('1d'|'5d'|'1mo'|'6mo'|'1y'|'5y'), and exact asOf ISO timestamp returned by get_stock_data. Never render donut/pie charts, Market Snapshot headings, changePct tables, or duplicate metric cards for stock queries.",
  props: z.object({
    symbols: z.array(z.string()).min(1).max(12),
    range: z.enum(["1d", "5d", "1mo", "6mo", "1y", "5y"]).nullish(),
    asOf: z.string().nullish(),
  }),
  component: ({ props }) =>
    React.createElement(StockMarket, {
      symbols: props.symbols,
      range: props.range ?? undefined,
      asOf: props.asOf ?? undefined,
    }),
});

export const library = baseLibrary.extend!({
  components: {
    add: [
      CalendarPlanComponent,
      GuitarStudioComponent,
      ChannelFrameComponent,
      ChatMockCardComponent,
      DataChartComponent,
      DataKpiComponent,
      DataTableComponent,
      DecisionCardComponent,
      DynamicIslandCardComponent,
      EmailComposerCardComponent,
      EntityDeepDiveCardComponent,
      GmailSearchComponent,
      GithubBountiesComponent,
      GithubContributionsComponent,
      GithubPullRequestsComponent,
      GithubReviewThemesComponent,
      NextStepsComponent,
      ReviewRankCardComponent,
      StockMarketComponent,
    ],
    override: [FullscreenHtmlViewComponent, AnalyticsChartComponent],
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

// Pure routing decisions for typed "send it" requests and composer cards
// (Requirements 17.1, 17.4, 17.5). Client-safe; relative imports only.
import { directions, type Results, type Place } from "../turn-results.ts";
import { sendBlockReason, type ActiveDraft, type SendBlock, type SendStatusInput } from "./draft-session.ts";
import { extractCalendarInvite, extractEmailItems } from "./export-email.ts";
import type { InvitationSendDetails } from "./invitation.ts";

export const NO_DRAFT_TEXT = "There's no draft in this chat yet \u2014 ask me to draft an email first.";

/** Minimal turn shape the router reads. */
export interface FlowTurn {
  id: string;
  role: string;
  content: string;
  localOnly?:boolean;
  places?:Place[];
  stocks?:Results["stocks"];
  gmailDraft?: { draftId: string; sent?: boolean };
}

export type DraftPresentation = {
  html: string;
  invitation?: InvitationSendDetails;
  block?: string;
};

const COMPOSER_RE = /\bEmailComposerCard\s*\(/;
export const EMAIL_RESULTS_RE = /\b(?:Card|Image|DecisionCard|ReviewRankCard|EntityDeepDiveCard|CalendarPlan|(?:Data)?Table|(?:Data)?Chart|DataKpi|GithubPullRequests)\s*\(/;
const CALENDAR_RE = /\bCalendarPlan\s*\(/;
const NON_CALENDAR_RESULTS_RE = /\b(?:Card|Image|DecisionCard|ReviewRankCard|EntityDeepDiveCard|(?:Data)?Table|(?:Data)?Chart|DataKpi|GithubPullRequests)\s*\(/;

/** Earlier turns are eligible only when this chat explicitly refers back to them. */
export function earlierDraftResults(turns: readonly FlowTurn[], draftIndex: number): FlowTurn | undefined {
  if (draftIndex <= 0 || turns[draftIndex]?.gmailDraft) return undefined;
  const preceding = turns.slice(0, draftIndex);
  const request = preceding.findLast((turn) => turn.role === "user")?.content ?? "";
  const refersBack = /\b(?:top|first)\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b|\b(?:these|those|this|the) (?:hotels?|products?|destinations?|trip itinerary|recommendations?)\b/i.test(request) ||
    /\b(?:this|that|these|those|same|previous|above|earlier)\s+(?:results?|draft|email|plan|report|recommendations?|itinerary|cards?|charts?|places?|photos?|list|picks?|options?|spots?|cafes?|restaurants?|movies?|as\s+a\s+draft|to\s+my\s+email)\b/i.test(request) ||
    /\b(?:send|draft|defat|email|mail)\s+(?:this|that|these|those|it)\b/i.test(request) ||
    /\b(?:draft|defat|compose|write|prepare)\b[\s\S]{0,160}\b(?:e-?mail|gmail)\b[\s\S]{0,160}\b(?:places?|spots?|outing|plan|restaurants?|cafes?|above|best|photos?|images?|beautiful)\b/i.test(request);
  if (/\b(?:stocks?|equities|tickers?|quotes?|market prices?)\b/i.test(request))
    return preceding.findLast(t=>t.role==="assistant" && !!t.stocks?.length && !t.gmailDraft);
  if (/\b(?:charts?|graphs?|tables?)\b/i.test(request))
    return preceding.findLast(t=>t.role==="assistant" && !t.gmailDraft && /\b(?:Data)?(?:Chart|Table|Kpi)\s*\(/.test(t.content));
  if (!refersBack) return undefined;
  const last = preceding.findLast(turn => turn.role === "assistant" && !turn.gmailDraft &&
    (turn.stocks?.length || turn.places?.length || EMAIL_RESULTS_RE.test(turn.content)));
  // A map click narrows the view, but a ranked request needs the original list.
  const selected = last?.places;
  if (last?.localOnly && selected?.length && /\b(?:top|first)\s+/i.test(request)) {
    return preceding.findLast(t => !t.localOnly && t.role === "assistant" && !t.gmailDraft &&
      selected.every(p => t.places?.some(place => place.id === p.id && place.name === p.name))) ?? last;
  }
  return last;
}

export function hasComposer(content: string): boolean {
  return typeof content === "string" && COMPOSER_RE.test(content);
}

export function stockEmailItems(batches:NonNullable<Results["stocks"]>):import("./export-email.ts").ExportItem[]{
  return batches.flatMap(batch=>batch.items.map(q=>{
    if(!q.ok)return {name:q.symbol,summary:q.error,sourceUrls:[]};
    const price=new Intl.NumberFormat("en-US",{style:"currency",currency:/^[A-Z]{3}$/.test(q.currency)?q.currency:"USD"}).format(q.currentPrice);
    return {kind:"stock",name:q.symbol,subtitle:q.companyName,priceRange:price,
      rating:(q.changePercent>0?"+":"")+q.changePercent.toFixed(2)+"%",
      series:q.history.map(p=>p.price),summary:[q.range,q.asOf].join(" · "),
      imageUrl:q.logoUrl || undefined,sourceUrls:[{label:q.source,url:q.sourceUrl}]};
  }));
}

export function placeEmailItems(places:Place[]){
  return places.map(p=>({
    kind:"place",city:p.city,priceRange:p.price,details:p.highlights,review:p.feedback?.[0],name:p.name,subtitle:p.category,address:p.address,summary:p.description,rating:p.rating?String(p.rating)+"/5":undefined,
    mapsUrl:directions(p),imageUrl:p.photos[0]?.imageUrl,
    sourceUrls:[{label:p.website?"Website":"Source",url:p.website||p.source}]
  }));
}

export function selectItems<T extends {name:string}>(items:T[],request:string){
  const count=/\b(?:top|first|these|those)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/i.exec(request)?.[1]?.toLowerCase();
  if(count)return items.slice(0,Number(count)||"zero one two three four five six seven eight nine ten".split(" ").indexOf(count));
  const index=["first","second","third","fourth","fifth","sixth","seventh","eighth","ninth","tenth"].findIndex(word=>new RegExp("\\b"+word+"\\b","i").test(request));
  if(index>=0)return items.slice(index,index+1);
  const named=items.filter(i=>i.name.length>2 && request.toLowerCase().includes(i.name.toLowerCase()));
  return named.length?named:items;
}

export function draftContextForTurn(
  turns: readonly FlowTurn[],
  index: number,
  schema: Parameters<typeof extractEmailItems>[1],
  programOf: (content: string) => string,
  getDocument?: NonNullable<Parameters<typeof extractEmailItems>[2]>["getDocument"],
) {
  const turn = turns[index];
  if (!turn || turn.role !== "assistant" || turn.gmailDraft || !hasComposer(turn.content)) return undefined;
  const earlier = earlierDraftResults(turns,index);
  const preceding = turns.slice(0, index);
  const request = preceding.findLast((item) => item.role === "user")?.content ?? "";
  const program = programOf(turn.content);
  const readItems = (value: string) => extractEmailItems(value, schema, { skipCalendar: true, getDocument });
  let emailItems = readItems(program);
  const batches=turn.stocks?.length?turn.stocks:!emailItems.length && !turn.places?.length?earlier?.stocks:undefined;
  if(batches?.length)emailItems=stockEmailItems(batches);
  else if(turn.places?.length)emailItems=placeEmailItems(turn.places);
  else if (!emailItems.length && earlier?.places?.length) emailItems=placeEmailItems(earlier.places);
  else if (!emailItems.length && earlier) {
    const source = NON_CALENDAR_RESULTS_RE.test(earlier.content) ? earlier : preceding.findLast(item=>item.role==="assistant" && NON_CALENDAR_RESULTS_RE.test(item.content));
    if (source) emailItems = readItems(programOf(source.content));
  }
  let sourceTurnId=turn.stocks?.length || turn.places?.length || NON_CALENDAR_RESULTS_RE.test(program)?turn.id:earlier?.id;
  if(!emailItems.length && !earlier){
    const body=turn.content.toLowerCase();
    for(const candidate of preceding.toReversed()){
      if(candidate.role!=="assistant" || candidate.gmailDraft || !candidate.places?.length)continue;
      const mentioned=candidate.places.filter(p=>p.name.length>3 && body.includes(p.name.toLowerCase()));
      if(!mentioned.length)continue;
      sourceTurnId=candidate.id;
      emailItems=placeEmailItems(mentioned);
      break;
    }
  }
  emailItems=selectItems(emailItems,request);
  let calendarEvent = extractCalendarInvite(program, schema) ?? undefined;
  if (!calendarEvent && earlier && CALENDAR_RE.test(earlier.content) &&
      /\b(?:this|that|the|same|previous|above|earlier)\s+(?:calendar(?:\s+plan)?|outing|event|itinerary|plan)\b/i.test(request) &&
      preceding.findLast((item) => item.role === "assistant") === earlier) {
    calendarEvent = extractCalendarInvite(programOf(earlier.content), schema) ?? undefined;
  }
  return { request, emailItems, calendarEvent, sourceTurnId };
}

/** The latest assistant turn that renders an EmailComposerCard, or null. */
export function lastComposerTurnId(turns: readonly FlowTurn[]): string | null {
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i];
    if (t.role === "assistant" && (t.gmailDraft || hasComposer(t.content))) return t.id;
  }
  return null;
}

export function hasResultsTurn(turns: readonly FlowTurn[]): boolean {
  return turns.some((t) => t.role === "assistant" && (t.stocks?.length || t.places?.length || EMAIL_RESULTS_RE.test(t.content)));
}

type ElementNode = { type: "element"; typeName: string; props: Record<string, unknown> };

function isElement(value: unknown): value is ElementNode {
  return (
    !!value &&
    typeof value === "object" &&
    (value as { type?: unknown }).type === "element" &&
    typeof (value as { typeName?: unknown }).typeName === "string"
  );
}

/** Depth-first search of a parsed program for the first EmailComposerCard's props. */
export function findComposerProps(root: unknown, depth = 0): Record<string, unknown> | null {
  if (depth > 40 || !root || typeof root !== "object") return null;
  if (Array.isArray(root)) {
    for (const v of root) {
      const found = findComposerProps(v, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (isElement(root) && root.typeName === "EmailComposerCard") return root.props ?? {};
  const values = isElement(root) ? Object.values(root.props ?? {}) : Object.values(root as Record<string, unknown>);
  for (const v of values) {
    const found = findComposerProps(v, depth + 1);
    if (found) return found;
  }
  return null;
}

export type SendRoute =
  /** Use the chat's active draft. */
  | { kind: "active"; draftId: string }
  /** Adopt the card in this turn first, then use it. */
  | { kind: "adopt"; turnId: string }
  /** "Send this to me" with no draft but place results: export them to self. */
  | { kind: "export" }
  | { kind: "reply"; text: string };

/**
 * Typed "send it": the active draft wins; otherwise the latest composer card
 * in the chat is adopted; otherwise a local "no draft yet" reply. Never a
 * model call.
 */
export function routeSendIntent(input: {
  active: Pick<ActiveDraft, "draftId"> | null;
  composerTurnId: string | null;
  toSelf: boolean;
  hasResults: boolean;
}): SendRoute {
  if (input.active) return { kind: "active", draftId: input.active.draftId };
  if (input.composerTurnId) return { kind: "adopt", turnId: input.composerTurnId };
  if (input.toSelf && input.hasResults) return { kind: "export" };
  return { kind: "reply", text: NO_DRAFT_TEXT };
}

export type SendOpen =
  /** Open the confirmation modal; `block` (connection/permission/error) is shown in it. */
  | { kind: "modal"; block: SendBlock | null }
  /** Don't open the modal; answer locally with the reason. */
  | { kind: "reply"; block: SendBlock };

const MODAL_BLOCKS = new Set<SendBlock["code"]>(["disconnected", "send_permission_missing", "error"]);

/** Whether a send request for this draft opens the modal or gets a local reason. */
export function sendOpenDecision(
  draft: Pick<ActiveDraft, "to" | "body" | "status" | "verified"> & { cc?: string[] } | null,
  status: SendStatusInput | null,
): SendOpen {
  const block = sendBlockReason(draft, status);
  if (!block) return { kind: "modal", block: null };
  if (MODAL_BLOCKS.has(block.code) && !(block.code === "disconnected" && !block.action)) {
    return { kind: "modal", block };
  }
  return { kind: "reply", block };
}

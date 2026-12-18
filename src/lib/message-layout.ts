/**
 * Layout decisions for the shared chat message shell (Requirement 18.1).
 * Pure so every kind of turn (saved, local, streamed, status) maps through
 * one place and gets the same role, author and variant.
 */

export type MessageRole = "user" | "assistant" | "status";

/** "bubble" = compact right-aligned user bubble; "plain" = header + transparent body; "inline" = muted status line. */
export type MessageVariant = "bubble" | "plain" | "inline";

export interface MessageLayout {
  role: MessageRole;
  variant: MessageVariant;
  align: "start" | "end";
  /** Header name for assistant turns; undefined for user and status. */
  author?: string;
  /** Show the avatar + name + timestamp header row. */
  header: boolean;
}

export interface LayoutTurn {
  role: "user" | "assistant" | "status";
  content?: string;
  leadIn?: string;
  localOnly?: boolean;
  streaming?: boolean;
}

export const DEFAULT_ASSISTANT_NAME = "OpenUI";

export function messageLayout(turn: LayoutTurn, assistantName?: string | null): MessageLayout {
  if (turn.role === "user") return { role: "user", variant: "bubble", align: "end", header: false };
  if (turn.role === "status") return { role: "status", variant: "inline", align: "start", header: false };
  // Greeting, local prose, local programs, model programs and the streaming
  // turn are all the same assistant message: one header, one plain body.
  const name = assistantName?.trim();
  return {
    role: "assistant",
    variant: "plain",
    align: "start",
    author: name || DEFAULT_ASSISTANT_NAME,
    header: true,
  };
}

const WIDE_STAGE = /\b(?:HtmlView|ChannelFrame|ChatMockCard|DynamicIslandCard|DecisionCard|ReviewRankCard|EntityDeepDiveCard|NextSteps)\s*\(/;

/** Content width of an assistant body: 760 by default, wider for stage cards and the map split. */
export function messageBodyMaxWidth(content: string, mapSplitOpen = false): number {
  if (mapSplitOpen) return 1400;
  return WIDE_STAGE.test(content) ? 960 : 760;
}

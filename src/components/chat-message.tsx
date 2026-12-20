import type { ReactNode } from "react";
import { OpenUISantaLogo } from "@/components/openui-santa-logo";
import { DEFAULT_ASSISTANT_NAME, type MessageRole } from "@/lib/message-layout";

/**
 * One shell for every chat message (Requirement 18.1): user bubbles, assistant
 * turns (saved, local, streamed) and status lines share typography, spacing
 * and width rules from the `.oui-message*` classes in globals.css.
 */
export function ChatMessage({
  role,
  author,
  avatar,
  timestamp,
  headerExtra,
  attachments,
  children,
  footer,
  streaming = false,
  maxWidth,
  toolbarOpen,
  tone = "muted",
  icon,
}: {
  role: MessageRole;
  author?: string;
  avatar?: ReactNode;
  timestamp?: string;
  /** Small marks after the timestamp (e.g. the star). */
  headerExtra?: ReactNode;
  /** User attachments shown above the bubble. */
  attachments?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  streaming?: boolean;
  /** Assistant body max width in px (default 760). */
  maxWidth?: number;
  /** Keeps the hover toolbar visible while its picker is open. */
  toolbarOpen?: boolean;
  /** Status lines only. */
  tone?: "muted" | "error";
  icon?: ReactNode;
}) {
  if (role === "user") {
    return (
      <div className="oui-message oui-message--user">
        {attachments}
        <div className="oui-message-bubble">{children}</div>
        {footer}
      </div>
    );
  }

  if (role === "status") {
    return (
      <div className="oui-message oui-message--status" data-tone={tone} role="status">
        {icon && <span className="oui-message-status-icon" aria-hidden="true">{icon}</span>}
        <span>{children}</span>
      </div>
    );
  }

  return (
    <div
      className="oui-message oui-message--assistant oui-msg-row"
      data-toolbar-open={toolbarOpen ? "true" : "false"}
      data-streaming={streaming ? "true" : undefined}
      aria-busy={streaming || undefined}
    >
      <div className="oui-message-avatar">{avatar ?? <OpenUISantaLogo size={28} />}</div>
      <div className="oui-message-header">
        <span className="oui-message-author">{author || DEFAULT_ASSISTANT_NAME}</span>
        {timestamp && <span className="oui-message-time">{timestamp}</span>}
        {headerExtra}
      </div>
      <div className="oui-message-body" style={maxWidth ? { maxWidth: `min(100%, ${maxWidth}px)` } : undefined}>
        {children}
      </div>
      {footer && <div className="oui-message-footer">{footer}</div>}
    </div>
  );
}

/** The single typing indicator shown in an empty streaming body. */
export function TypingIndicator({ label = "Working" }: { label?: string }) {
  return <span className="oui-working-shimmer oui-message-typing">{label}</span>;
}

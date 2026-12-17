import { useState } from "react";
import { FormattedProseMarkdown } from "@/components/formatted-prose-markdown";

export function LookupStatus({ message, pending = false, live = false, onDismiss }: {
  message: string;
  pending?: boolean;
  live?: boolean;
  onDismiss?: () => void;
}) {
  const [dismissed, setDismissed] = useState(false);
  const [previous, setPrevious] = useState({ message, pending, outgoing: "" });
  if (previous.message !== message || previous.pending !== pending) {
    setPrevious({
      message,
      pending,
      outgoing: previous.pending && !pending && previous.message !== message ? previous.message : "",
    });
  }

  if (dismissed && !pending) return null;

  return (
    <div className="oui-chat-bubble oui-lookup-status" role={live ? "status" : undefined}>
      <div className="oui-lookup-status-text" data-swap={Boolean(previous.outgoing) || undefined}>
        <div
          className={pending ? undefined : "oui-lookup-status-complete"}
          onAnimationEnd={(event) => {
            if (event.animationName !== "oui-lookup-dissolve") return;
            setDismissed(true);
            onDismiss?.();
          }}
        >
          <FormattedProseMarkdown text={message} />
        </div>
        {previous.outgoing && (
          <div className="oui-lookup-status-outgoing" aria-hidden="true">
            <FormattedProseMarkdown text={previous.outgoing} />
          </div>
        )}
      </div>
    </div>
  );
}

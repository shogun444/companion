import { useState } from "react";
import { pillButton, mutedText } from "@/components/kit/tokens";
import { EvidenceLink } from "@/components/kit";
type Quote = {
  query: string;
  provider: string;
  endpoint: string;
  price: { amount: number };
};
export function Lessons({ notes }: { notes: string }) {
  const [quote, set] = useState<Quote>();
  const [message, status] = useState("");
  const [busy, wait] = useState(false);
  const [links, results] = useState<{ title: string; url: string }[]>([]);
  async function search() {
    wait(true);
    status("");
    results([]);
    try {
      const response = await fetch("/api/guitar/lessons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: quote ? "run" : "preview",
          chord: notes,
          ...quote,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error?.message ?? data.error);
      if (quote) {
        results(data.links);
        if (!data.links.length) status("No lesson links returned.");
        set(undefined);
      } else set(data);
    } catch (e) {
      set(undefined);
      status(e instanceof Error ? e.message : "Lesson search unavailable.");
    } finally {
      wait(false);
    }
  }
  return (
    <div style={mutedText}>
      {quote && (
        <p>
          {quote.query} · {quote.provider} {quote.endpoint}
        </p>
      )}
      <button
        disabled={busy || !notes}
        style={pillButton(false)}
        onClick={search}
      >
        {busy
          ? "Checking Monid…"
          : quote
            ? "Run search for $" + quote.price.amount
            : "Preview lesson search with Monid"}
      </button>
      {message}
      {links.map((l) => (
        <EvidenceLink key={l.url} href={l.url} label={l.title} />
      ))}
    </div>
  );
}

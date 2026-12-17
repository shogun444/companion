"use client";

import React from "react";

export interface NextStepsProps {
  suggestions: string[];
  title?: string;
  onSelect?: (prompt: string) => void;
}

/**
 * Muse-style interactive follow-up suggestion cards ("Next steps") rendered
 * below decisions, comparisons, and lookups so users can explore seamlessly.
 */
export function NextSteps({
  suggestions,
  title = "Next steps",
  onSelect,
}: NextStepsProps) {
  const cleanSuggestions = Array.isArray(suggestions)
    ? suggestions.map((s) => (typeof s === "string" ? s.trim() : "")).filter(Boolean).slice(0, 4)
    : [];

  if (cleanSuggestions.length === 0) return null;

  const handleSelect = (prompt: string) => {
    if (onSelect) {
      onSelect(prompt);
      return;
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("smart-inbox:host-action", {
          detail: {
            type: "continue_conversation",
            humanFriendlyMessage: prompt,
            params: { message: prompt },
          },
        }),
      );
    }
  };

  return (
    <section
      aria-label={title}
      className="oui-next-steps"
      style={{
        width: "100%",
        display: "grid",
        gap: 10,
      }}
    >
      <h3 className="oui-response-section-title">
        {title}
      </h3>

      <div className="oui-next-steps-grid">
        {cleanSuggestions.slice(0, 4).map((prompt, idx) => (
          <button
            key={`${prompt}-${idx}`}
            type="button"
            className="oui-next-step-card"
            onClick={() => handleSelect(prompt)}
          >
            <svg
              width="13.5"
              height="13.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#71717a"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polyline points="15 10 20 15 15 20" />
              <path d="M4 4v7a4 4 0 0 0 4 4h12" />
            </svg>
            <span className="oui-response-row-title">{prompt}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

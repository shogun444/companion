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
      style={{
        width: "100%",
        display: "grid",
        gap: 10,
        marginTop: 6,
      }}
    >
      <div
        style={{
          fontSize: 14,
          fontWeight: 650,
          letterSpacing: "-0.018em",
          color: "#111111",
          paddingLeft: 2,
        }}
      >
        {title}
      </div>

      <div className="oui-next-steps-grid">
        {cleanSuggestions.slice(0, 4).map((prompt, idx) => (
          <button
            key={`${prompt}-${idx}`}
            type="button"
            className="oui-next-step-card"
            onClick={() => handleSelect(prompt)}
            style={{
              textAlign: "left",
              background: "#f5f5f4",
              border: "none",
              outline: "none",
              borderRadius: 18,
              padding: "16px 20px",
              boxShadow: "none",
              cursor: "pointer",
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              alignItems: "flex-start",
              gap: 10,
              color: "#111111",
              minHeight: 84,
            }}
          >
            <span
              style={{
                fontSize: 13.5,
                fontWeight: 600,
                lineHeight: 1.45,
                letterSpacing: "-0.014em",
                color: "#111111",
              }}
            >
              {prompt}
            </span>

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
          </button>
        ))}
      </div>
    </section>
  );
}

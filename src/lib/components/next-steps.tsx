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
          fontSize: 15,
          fontWeight: 700,
          letterSpacing: "-0.018em",
          color: "#111111",
          paddingLeft: 2,
        }}
      >
        {title}
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          gap: 10,
        }}
      >
        {cleanSuggestions.map((prompt, idx) => (
          <button
            key={`${prompt}-${idx}`}
            type="button"
            className="oui-next-step-card"
            onClick={() => handleSelect(prompt)}
            style={{
              textAlign: "left",
              background: "#FFFFFF",
              border: "1px solid #ECECEE",
              borderRadius: 16,
              padding: "14px 16px",
              boxShadow: "0 4px 14px rgba(15, 23, 42, 0.04)",
              cursor: "pointer",
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              alignItems: "flex-start",
              gap: 10,
              color: "#111111",
              minHeight: 74,
            }}
          >
            <span
              style={{
                fontSize: 13.5,
                fontWeight: 550,
                lineHeight: 1.42,
                letterSpacing: "-0.012em",
                color: "#111111",
              }}
            >
              {prompt}
            </span>

            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#6b6b70"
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

"use client";

import React, { useState } from "react";

/**
 * Reusable filled monochrome UI glyphs (matching the Patreon / Image 5 sidebar weight)
 * and verified provider brand marks with safe text-only fallback on error.
 */

export function MailFilledGlyph({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M4.5 5A2.5 2.5 0 0 0 2 7.5v.37l9.22 5.76a1.5 1.5 0 0 0 1.56 0L22 7.87V7.5A2.5 2.5 0 0 0 19.5 5h-15Zm17.5 4.64-8.43 5.27a3 3 0 0 1-3.14 0L2 9.64V16.5A2.5 2.5 0 0 0 4.5 19h15a2.5 2.5 0 0 0 2.5-2.5V9.64Z" />
    </svg>
  );
}

export function CalendarFilledGlyph({ size = 17 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M7.5 2.5a1.25 1.25 0 0 1 1.25 1.25V5h6.5V3.75a1.25 1.25 0 0 1 2.5 0V5h1A3 3 0 0 1 21.75 8v1.25H2.25V8a3 3 0 0 1 3-3h1V3.75A1.25 1.25 0 0 1 7.5 2.5Z" />
      <path d="M2.25 11.25h19.5V18a3.25 3.25 0 0 1-3.25 3.25h-13A3.25 3.25 0 0 1 2.25 18v-6.75Z" />
    </svg>
  );
}

export function PinFilledGlyph({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2.25c-4.42 0-8 3.4-8 7.6 0 5.38 6.8 11.15 7.48 11.71a.82.82 0 0 0 1.04 0C13.2 21 20 15.23 20 9.85c0-4.2-3.58-7.6-8-7.6Zm0 10.35a2.75 2.75 0 1 1 0-5.5 2.75 2.75 0 0 1 0 5.5Z"
      />
    </svg>
  );
}

function isPublicDomain(host: string): boolean {
  return (
    /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host) &&
    !/(?:^|\.)(?:localhost|local|internal|lan|home|test|example)$/i.test(host)
  );
}

function domainFromUrlOrHint(url?: string, hint?: string): string | null {
  if (url) {
    try {
      const u = new URL(url);
      if (u.protocol === "https:" || u.protocol === "http:") {
        const host = u.hostname.replace(/^www\./i, "").toLowerCase();
        if (isPublicDomain(host)) return host;
      }
    } catch {
      // fall through to hint
    }
  }
  const h = (hint ?? "").toLowerCase();
  if (/\bbookmyshow\b/.test(h)) return "in.bookmyshow.com";
  if (/\bdistrict\b/.test(h)) return "district.in";
  if (/\bzomato\b/.test(h)) return "zomato.com";
  if (/\bswiggy\b/.test(h)) return "swiggy.com";
  if (/\blinkedin\b/.test(h)) return "linkedin.com";
  if (/\bgithub\b/.test(h)) return "github.com";
  if (/\bopenai\b/.test(h)) return "openai.com";
  if (/\b(?:thesys|openui)\b/.test(h)) return "thesys.dev";
  if (/\bneon\b/.test(h)) return "neon.tech";
  if (/\bpatreon\b/.test(h)) return "patreon.com";
  if (/\bamazon\b/.test(h)) return "amazon.in";
  if (/\bnykaa\b/.test(h)) return "nykaa.com";
  if (/\btripadvisor\b/.test(h)) return "tripadvisor.com";
  if (/\b(?:google|gmail)\b/.test(h)) return "google.com";
  return null;
}

/**
 * Renders an official first-party inline mark when already bundled in the repo,
 * otherwise fetches the domain's real favicon via Google S2 Favicons.
 * On any failure, renders nothing (clean text-only fallback) — never fabricates logos.
 */
export function BrandMark({
  url,
  hint,
  size = 14,
  alt = "",
  fallback = null,
}: {
  url?: string;
  hint?: string;
  size?: number;
  alt?: string;
  fallback?: React.ReactNode;
}) {
  const [failedDomain, setFailedDomain] = useState<string | null>(null);
  const domain = domainFromUrlOrHint(url, hint);
  const hintLower = (hint ?? "").toLowerCase();
  const urlLower = (url ?? "").toLowerCase();

  if (domain === "github.com") {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" style={{ flexShrink: 0 }}>
        <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
      </svg>
    );
  }

  if (domain === "maps.google.com" || urlLower.includes("google.com/maps") || hintLower.includes("google maps")) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
        <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z" fill="#EA4335" />
        <path d="M12 2c-3.87 0-7 3.13-7 7 0 2.02.86 3.84 2.23 5.12L12 9V2z" fill="#4285F4" />
        <path d="M12 15.5c2.25 0 4.2-1.22 5.24-3.04L12 9l-4.77 5.12C8.4 15 10.12 15.5 12 15.5z" fill="#34A853" />
        <path d="M12 2v7l5.24 3.46C18.35 11.4 19 10.27 19 9c0-3.87-3.13-7-7-7z" fill="#FBBC05" />
        <circle cx="12" cy="9" r="2.7" fill="#FFFFFF" />
      </svg>
    );
  }

  if (domain === "mail.google.com" || /\bgmail\b/.test(hintLower)) {
    return (
      <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" style={{ flexShrink: 0 }}>
        <path fill="#4caf50" d="M45 16.2l-5 2.75-5 4.75V40h7a3 3 0 0 0 3-3V16.2z" />
        <path fill="#1e88e5" d="M3 16.2l3.61 1.71L13 23.7V40H6a3 3 0 0 1-3-3V16.2z" />
        <polygon fill="#e53935" points="35,11.2 24,19.45 13,11.2 12,17 13,23.7 24,31.95 35,23.7 36,17" />
        <path fill="#c62828" d="M3 12.3v3.9l10 7.5V11.2L9.88 8.86A4.03 4.03 0 0 0 3 12.3z" />
        <path fill="#fbc02d" d="M45 12.3v3.9l-10 7.5V11.2l3.12-2.34A4.03 4.03 0 0 1 45 12.3z" />
      </svg>
    );
  }

  if (!domain || failedDomain === domain) return <>{fallback}</>;

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`}
      alt={alt}
      width={size}
      height={size}
      referrerPolicy="no-referrer"
      onError={() => setFailedDomain(domain)}
      style={{
        width: size,
        height: size,
        borderRadius: 4,
        objectFit: "contain",
        display: "block",
        flexShrink: 0,
      }}
    />
  );
}

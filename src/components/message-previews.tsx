"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { ThreadAttachment } from "@/lib/inbox-store";
import { CheckMark } from "./check-mark";

function dismissPreviews() {
  window.dispatchEvent(new Event("oui-preview-dismiss"));
}

// The floating composer and the chat scroller each create clipping boundaries.
function WithTooltip({ children, tip, className }: { children: ReactNode; tip: ReactNode; className: string }) {
  const id = useId();
  const trigger = useRef<HTMLSpanElement>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const open = () => {
    dismissPreviews();
    setAnchor(trigger.current?.getBoundingClientRect() ?? null);
  };
  const close = () => setAnchor(null);
  useEffect(() => {
    if (!anchor) return;
    window.addEventListener("oui-preview-dismiss", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("oui-preview-dismiss", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [anchor]);

  return (
    <span ref={trigger} className={className} tabIndex={0} aria-describedby={anchor ? id : undefined}
      onMouseEnter={open} onMouseLeave={close} onFocus={open} onBlur={close}
      onKeyDown={(event) => { if (event.key === "Escape") close(); }}>
      {children}
      {anchor && createPortal(
        <span id={id} role="tooltip" className="oui-sidebar-tooltip oui-preview-tooltip" style={{
          left: "clamp(min(143px, 46vw), " + (anchor.left + anchor.width / 2) + "px, 100vw - min(143px, 46vw))",
          ...(anchor.top > 130 ? { bottom: window.innerHeight - anchor.top + 8 } : { top: anchor.bottom + 8 }),
        }}>{tip}</span>, document.body)}
    </span>
  );
}

export function AssistantReaction({ message, recent }: { message: string; recent: boolean }) {
  const emoji = /\b(command|run)\b/i.test(message) ? "✅" : /\b(great|awesome|perfect|love)\b/i.test(message) ? "🔥" : "👍";
  return (
    <WithTooltip className={recent ? "oui-user-reaction is-new" : "oui-user-reaction"} tip={"Assistant reacted with " + emoji}>
      {emoji === "✅" ? <CheckMark size={15} /> : emoji} <span>1</span>
    </WithTooltip>
  );
}

type Preview = ThreadAttachment & { id?: string; scanning?: boolean; error?: string; doc?: unknown };

function FileArtwork({ kind }: Pick<Preview, "kind">) {
  const sheet = kind === "excel";
  const accent = sheet ? "#107844" : kind === "pdf" ? "#ce3632" : "#2767ce";
  return (
    <svg width="82" height="76" viewBox="0 0 82 76" fill="none" aria-hidden="true">
      <path d="M20 3h39l15 15v42a8 8 0 0 1-8 8H20a8 8 0 0 1-8-8V11a8 8 0 0 1 8-8Z" fill="white" stroke="#d4d5da"/>
      <path d="M59 3v10q0 5 5 5h10" fill="#eef0f3" stroke="#d4d5da"/>
      {sheet ? <g stroke={accent} strokeWidth="1.6">
        <rect x="26" y="23" width="36" height="29" rx="3"/>
        <path d="M26 32h36M26 42h36M38 23v29M50 23v29"/>
        <path d="M27 25h34v6H27z" fill={accent}/>
      </g> : <path d="M25 25h35M25 33h35M25 41h23" stroke={accent} strokeWidth="3" strokeLinecap="round"/>}
      <rect x="3" y="39" width="35" height="34" rx="8" fill={accent}/>
      {sheet ? <path d="m14 48 13 16m0-16L14 64" stroke="white" strokeWidth="4" strokeLinecap="round"/>
        : <text x="20" y="60" fill="white" fontSize="11" fontWeight="700" textAnchor="middle">{kind === "pdf" ? "PDF" : kind === "image" ? "IMG" : "DOC"}</text>}
    </svg>
  );
}

export function AttachmentStrip<T extends Preview>({ attachments, onRemove, consentNote }: {
  attachments?: T[]; onRemove?: (file: T) => void; consentNote?: string;
}) {
  if (!attachments?.length) return null;
  return (
    <div className="oui-files" data-editable={!!onRemove}>
      {attachments.map((file, index) => (
        <WithTooltip key={file.id ?? file.name + index} className="oui-file"
          tip={<><strong>{file.name}</strong><span>{file.error || file.summary}</span>{file.doc && consentNote ? <span>{consentNote}</span> : null}</>}>
          <span className="oui-file-art">
            {file.kind === "image" && file.previewUrl
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={file.previewUrl} alt="" />
              : <FileArtwork kind={file.kind} />}
          </span>
          <span className="oui-file-name">{file.name}</span>
          {(file.scanning || file.error) && <span role="status" className="oui-file-status" data-error={!!file.error}>{file.summary}</span>}
          {onRemove && <button type="button" className="oui-file-remove" aria-label={"Remove " + file.name} onClick={() => {
            dismissPreviews();
            onRemove(file);
          }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" aria-hidden="true">
              <path d="M5 5l14 14M19 5 5 19"/>
            </svg>
          </button>}
        </WithTooltip>
      ))}
    </div>
  );
}

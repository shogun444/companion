"use client";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { ExitFullscreen } from "@/lib/components/fullscreen-html-view";
import { Download, Mail, Share, LoaderCircle } from "lucide-react";
import type { Score } from "@/lib/guitar/music";
import type { ExportItem } from "@/lib/gmail/export-email";
export type ScoreMail = {
  title: string;
  item: ExportItem;
  pdf: { filename: string; data: string };
};
export const ScoreMailContext = createContext<
  ((mail: ScoreMail) => void) | null
>(null);
export const emailScores = new Map<string, () => void>();
export function ScoreShare({
  s,
  id,
  actual,
  fail,
}: {
  s: Score;
  id: string;
  actual: boolean;
  fail: (message: string) => void;
}) {
  const exit = useContext(ExitFullscreen);
  const open = useContext(ScoreMailContext);
  const [busy, set] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const [snapshot, ready] = useState<{
    file: File;
    score: Score;
    actual: boolean;
  }>();
  const prepared =
    snapshot?.score === s && snapshot.actual === actual
      ? snapshot.file
      : undefined;
  async function run(mode: "download" | "email" | "share") {
    if (busy) return;
    set(true);
    fail("");
    try {
      const { renderScore } = await import("./pdf");
      const { file, firstImage, meta } = await renderScore(s, actual);
      if (!button.current?.isConnected) return;
      if (mode === "email" && open) {
        if (file.size > 12 * 1024 * 1024)
          throw Error(
            "This score exceeds the 12 MB email limit. Download the PDF instead.",
          );
        const data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",")[1]);
          reader.onerror = () =>
            reject(Error("Could not prepare the attachment."));
          reader.readAsDataURL(file);
        });
        if (!(await exit()) || !button.current?.isConnected) return;
        open({
          title: s.title,
          item: {
            kind: "score",
            name: s.title,
            graphic: firstImage,
            subtitle: meta,
            summary:
              s.bars + " measures · Standard notation, frets and note names",
            sourceUrls: [],
          },
          pdf: { filename: file.name, data },
        });
      } else if (mode === "share") {
        if (!navigator.canShare?.({ files: [file] }))
          throw Error("File sharing is unavailable here. Use PDF or Email.");
        ready({ file, score: s, actual });
      } else {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(file);
        link.download = file.name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      }
    } catch (e) {
      fail(e instanceof Error ? e.message : "Could not export the score.");
    } finally {
      set(false);
    }
  }
  useEffect(() => {
    emailScores.set(id, () => void run("email"));
    return () => {
      emailScores.delete(id);
    };
  });
  return (
    <>
      <button
        ref={button}
        type="button"
        disabled={busy}
        title="Download PDF with frets and note names"
        aria-label="Download PDF"
        onClick={() => run("download")}
      >
        {busy ? (
          <LoaderCircle size={16} className="g-spin" />
        ) : (
          <Download size={16} />
        )}
        <span>PDF</span>
      </button>
      {open && (
        <button
          type="button"
          disabled={busy}
          title="Email score as PDF"
          aria-label="Email score as PDF"
          onClick={() => run("email")}
        >
          <Mail size={16} />
          <span>Email</span>
        </button>
      )}
      {typeof navigator !== "undefined" &&
        typeof navigator.share === "function" && (
          <button
            type="button"
            disabled={busy}
            title="Share PDF"
            aria-label="Share PDF"
            onClick={() => {
              if (!prepared) return void run("share");
              navigator
                .share({ files: [prepared], title: s.title })
                .catch((e) => {
                  if (e.name !== "AbortError")
                    fail("Sharing failed. Try downloading the PDF.");
                })
                .finally(() => ready(undefined));
            }}
          >
            <Share size={16} />
            <span>{prepared ? "Share now" : "Share"}</span>
          </button>
        )}
    </>
  );
}

"use client";

export type SnapChannel = "gmail" | "imessage" | "whatsapp" | "telegram" | "discord" | "slack";

export interface SavedSnap {
  id: string;
  channel: SnapChannel;
  sender: string;
  handleOrEmail: string;
  subject?: string;
  dataUrl: string;
  createdAt: string;
}

const STORAGE_KEY = "smart-inbox:saved-snaps:v1";
const MAX_SNAPS = 24;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function renderFallbackCanvasPng(meta: {
  channel: SnapChannel;
  sender: string;
  handleOrEmail: string;
  subject?: string;
  snippet?: string;
}): string {
  const scale = 2;
  const width = 640;
  const height = 280;
  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  ctx.scale(scale, scale);

  ctx.fillStyle = "#f6f6f7";
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = "#ffffff";
  drawRoundedRect(ctx, 20, 20, width - 40, height - 40, 20);
  ctx.fill();
  ctx.strokeStyle = "#ececee";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = "#111111";
  ctx.font = "700 18px -apple-system, BlinkMacSystemFont, Inter, sans-serif";
  ctx.fillText(`${meta.channel.toUpperCase()} · ${meta.sender}`, 44, 68);

  ctx.fillStyle = "#6e6e73";
  ctx.font = "500 13px -apple-system, BlinkMacSystemFont, Inter, sans-serif";
  ctx.fillText(meta.handleOrEmail, 44, 94);

  if (meta.subject) {
    ctx.fillStyle = "#111111";
    ctx.font = "600 15px -apple-system, BlinkMacSystemFont, Inter, sans-serif";
    ctx.fillText(meta.subject.slice(0, 68), 44, 134);
  }

  if (meta.snippet) {
    ctx.fillStyle = "#6e6e73";
    ctx.font = "400 13px -apple-system, BlinkMacSystemFont, Inter, sans-serif";
    ctx.fillText(meta.snippet.slice(0, 82), 44, 168);
  }

  ctx.fillStyle = "#9a9aa1";
  ctx.font = "500 11px -apple-system, BlinkMacSystemFont, Inter, sans-serif";
  ctx.fillText("Saved from Smart Inbox", 44, height - 44);

  return canvas.toDataURL("image/png");
}

/**
 * Captures a DOM element as a 2x PNG data URL using an inline-styled SVG
 * foreignObject serialized onto a 2x Canvas (zero external package required),
 * with a clean canvas fallback if a child node taints SVG serialization.
 */
export async function snapElementToPng(
  element: HTMLElement,
  meta: {
    channel: SnapChannel;
    sender: string;
    handleOrEmail: string;
    subject?: string;
    snippet?: string;
  },
): Promise<string> {
  const rect = element.getBoundingClientRect();
  const width = Math.max(320, Math.round(rect.width || 640));
  const height = Math.max(180, Math.round(rect.height || 320));
  const scale = 2;

  try {
    const clone = element.cloneNode(true) as HTMLElement;
    clone.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
    // Strip interactive capture buttons from the snapshot so the PNG is clean.
    clone.querySelectorAll("[data-snap-hide='true']").forEach((el) => el.remove());
    clone.style.margin = "0";
    clone.style.width = `${width}px`;

    const serialized = new XMLSerializer().serializeToString(clone);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width * scale}" height="${height * scale}" viewBox="0 0 ${width} ${height}"><foreignObject width="100%" height="100%">${serialized}</foreignObject></svg>`;
    const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    const img = await loadImage(svgDataUrl);

    const canvas = document.createElement("canvas");
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas context unavailable");
    ctx.fillStyle = "#f6f6f7";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  } catch {
    return renderFallbackCanvasPng(meta);
  }
}

export function downloadPngDataUrl(dataUrl: string, filename: string): void {
  if (typeof document === "undefined" || !dataUrl) return;
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export function loadSavedSnaps(): SavedSnap[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedSnap[]) : [];
  } catch {
    return [];
  }
}

export function saveSnap(
  input: Omit<SavedSnap, "id" | "createdAt">,
): SavedSnap[] {
  const next: SavedSnap = {
    ...input,
    id:
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `snap_${Date.now()}`,
    createdAt: new Date().toISOString(),
  };
  const updated = [next, ...loadSavedSnaps()].slice(0, MAX_SNAPS);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent("smart-inbox:snaps-updated"));
    } catch {
      throw new Error("The browser could not save this snapshot.");
    }
  }
  return updated;
}

export function deleteSnap(id: string): SavedSnap[] {
  const updated = loadSavedSnaps().filter((s) => s.id !== id);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent("smart-inbox:snaps-updated"));
    } catch {}
  }
  return updated;
}

export async function copyPngDataUrlToClipboard(dataUrl: string): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.clipboard) return false;
  try {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    if (typeof ClipboardItem !== "undefined") {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      return true;
    }
    await navigator.clipboard.writeText(dataUrl);
    return true;
  } catch {
    try {
      await navigator.clipboard.writeText(dataUrl);
      return true;
    } catch {
      return false;
    }
  }
}

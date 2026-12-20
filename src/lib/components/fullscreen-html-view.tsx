"use client";
import {
  createContext,
  useEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import { Maximize2, Minimize2 } from "lucide-react";

export const ExitFullscreen = createContext<() => Promise<boolean>>(
  async () => true,
);

export interface FullscreenHtmlViewProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  "title"
> {
  title?: string;
  height?: number;
  children?: ReactNode;
  actions?: ReactNode;
  onExpand?: () => void;
  beforeExit?: () => Promise<"save" | "discard" | "cancel">;
}

export function FullscreenHtmlView({
  title = "Interactive canvas",
  height = 540,
  actions,
  onExpand,
  beforeExit,
  children,
  style,
  className,
  ...rest
}: FullscreenHtmlViewProps) {
  const surface = useRef<HTMLDialogElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const [expanded, set] = useState(false);
  useEffect(() => {
    if (!expanded) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onEscape = (event: KeyboardEvent) => {
      const dialog = surface.current;
      if (event.key !== "Escape" || !dialog?.matches(":modal") || event.repeat)
        return;
      if (dialog.querySelector('[aria-expanded="true"], [aria-modal="true"]'))
        return;
      event.preventDefault();
      event.stopPropagation();
      dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    };
    window.addEventListener("keydown", onEscape, true);
    return () => {
      window.removeEventListener("keydown", onEscape, true);
      document.body.style.overflow = previous;
    };
  }, [expanded]);
  const closing = useRef(false);
  async function exit() {
    if (!surface.current?.matches(":modal")) return true;
    if (closing.current) return false;
    closing.current = true;
    try {
      const choice = await beforeExit?.();
      if (choice === "cancel" || !surface.current) return false;
      await resize(false);
      return choice !== "discard";
    } finally {
      closing.current = false;
    }
  }
  async function resize(next: boolean) {
    const dialog = surface.current!;
    const card = dialog.parentElement!;
    const small = card.getBoundingClientRect();
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    function finish() {
      dialog.close();
      if (next) {
        dialog.showModal();
        onExpand?.();
      } else dialog.show();
      set(next);
      toggle.current?.focus({ preventScroll: true });
    }
    if (next) finish();
    const full = dialog.getBoundingClientRect();
    const transform =
      "translate(" +
      (small.left - full.left) +
      "px," +
      (small.top - full.top) +
      "px) scale(" +
      small.width / full.width +
      "," +
      small.height / full.height +
      ")";
    const anim = dialog.animate(
      [
        { transformOrigin: "0 0", transform },
        { transformOrigin: "0 0", transform: "none" },
      ],
      {
        direction: next ? "normal" : "reverse",
        duration: reduced ? 0 : next ? 350 : 230,
        easing: next ? "cubic-bezier(.2,.84,.23,1)" : "ease-in-out",
      },
    );
    if (!next) {
      await anim.finished.catch(() => {});
      if (dialog.isConnected) finish();
    }
  }
  const bodyHeight = Math.max(height, 540);
  return (
    <div
      {...rest}
      className={"oui-artifact " + (className ?? "")}
      style={{ minHeight: bodyHeight + 56, ...style }}
    >
      <dialog
        ref={surface}
        open
        aria-label={title}
        data-fullscreen={expanded}
        onCancel={(e) => {
          e.preventDefault();
          void exit();
        }}
      >
        <header className="oui-artifact-head">
          <strong title={title}>{title}</strong>
          <ExitFullscreen.Provider value={exit}>
            {actions}
          </ExitFullscreen.Provider>
          <button
            ref={toggle}
            type="button"
            className="icon-only"
            aria-label={expanded ? "Exit fullscreen" : "Fullscreen"}
            title={expanded ? "Exit fullscreen (Esc)" : "Fullscreen"}
            onClick={() => (expanded ? exit() : resize(true))}
          >
            {expanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
          </button>
        </header>
        <div
          className={expanded ? "oui-fullscreen-body" : "oui-artifact-content"}
          style={expanded ? undefined : { minHeight: bodyHeight }}
        >
          {children}
        </div>
      </dialog>
    </div>
  );
}

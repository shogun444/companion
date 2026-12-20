"use client";

// Shared helpers for the document components. Data comes only from the doc
// store (memory cache backed by this browser session's IndexedDB records).

import {
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useIsStreaming } from "@openuidev/react-lang";
import { EmptyState, ErrorState, LoadingSkeleton } from "@/components/kit";
import { color, mutedText } from "@/components/kit/tokens";
import { AnalysisError } from "@/lib/documents/analysis";
import { createClaimRegistry, missingDocNotice, type ClaimRegistry } from "@/lib/documents/claim-registry";
import {
  getVersion,
  hydrateDocs,
  removeDoc,
  resolveDoc,
  subscribe,
  type DocResolution,
} from "@/lib/documents/doc-store";

interface DocScope {
  chatId?: string;
  registry: ClaimRegistry;
}

// Outside a DocTurnScope, notices are deduped across the page.
const DocScopeContext = createContext<DocScope>({ registry: createClaimRegistry() });

/** Wraps one chat turn: near-miss ids resolve only to this chat's file, and each notice shows once per turn. */
export function DocTurnScope({ chatId, children }: { chatId?: string; children: ReactNode }) {
  const [registry] = useState(createClaimRegistry);
  const value = useMemo(() => ({ chatId, registry }), [chatId, registry]);
  return <DocScopeContext.Provider value={value}>{children}</DocScopeContext.Provider>;
}

const serverVersion = () => 0;

/** True one tick after mount, so a state-bound fileId has time to resolve before "missing" shows. */
function useSettled(): boolean {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSettled(true), 50);
    return () => clearTimeout(t);
  }, []);
  return settled;
}

/** The stored document for fileId: loading while hydrating or streaming, then ready or missing. */
export function useDocumentChatId() { return useContext(DocScopeContext).chatId; }

export function useDoc(fileId: unknown): DocResolution {
  const { chatId } = useContext(DocScopeContext);
  const version = useSyncExternalStore(subscribe, getVersion, serverVersion);
  const streaming = useIsStreaming();
  const settled = useSettled();
  useEffect(() => {
    void hydrateDocs();
  }, []);
  // Subscribing to `version` re-renders on every store change; resolution is a cheap lookup
  // that returns the same doc object while the file is stored.
  void version;
  const res = resolveDoc(fileId, chatId);
  if (res.status === "missing" && (streaming || !settled)) return { status: "loading" };
  return res;
}

/** Claims `key` in this turn; returns whether this component owns it. */
function useTurnClaim(key: string | null): boolean {
  const { registry } = useContext(DocScopeContext);
  const token = useId();
  useSyncExternalStore(registry.subscribe, registry.getVersion, registry.getVersion);
  useEffect(() => {
    if (!key) return;
    registry.claim(key, token);
    return () => registry.release(key, token);
  }, [key, registry, token]);
  return key !== null && registry.owner(key) === token;
}

/** Renders the doc-dependent view, a skeleton while loading, or the turn's single missing notice. */
export function DocGate({
  fileId,
  state,
  children,
}: {
  fileId: unknown;
  state: DocResolution;
  children: ReactNode;
}) {
  const missingKey = state.status === "missing" ? `missing:${typeof fileId === "string" ? fileId.trim() : "?"}` : null;
  const ownsNotice = useTurnClaim(missingKey);
  if (state.status === "loading") return <LoadingSkeleton lines={4} label="Loading file" minHeight={120} />;
  if (state.status === "missing") {
    return ownsNotice ? (
      <EmptyState
        title={missingDocNotice(state.name)}
        description="Uploaded files stay in this browser tab for up to 24 hours."
      />
    ) : null;
  }
  return <>{children}</>;
}

/** "Remove file" control, shown once per file per turn. */
export function RemoveFileLink({ fileId, name }: { fileId: string; name: string }) {
  const owns = useTurnClaim(`remove:${fileId}`);
  if (!owns) return null;
  return (
    <ToggleLink open={false} onClick={() => removeDoc(fileId)} ariaLabel={`Remove ${name} from this browser session`}>
      Remove file
    </ToggleLink>
  );
}

export function AnalysisFailure({ error, fileName }: { error: unknown; fileName?: string }) {
  if (error instanceof AnalysisError) {
    if (error.code === "unknown_column") {
      const col = /"([^"]+)"/.exec(error.message)?.[1];
      return (
        <EmptyState
          title={`${col ? `"${col}"` : "This field"} is unavailable${fileName ? ` in ${fileName}` : ""}.`}
          description={error.available.length ? `Available columns: ${error.available.join(", ")}` : undefined}
        />
      );
    }
    return <ErrorState title="Can't compute this view" message={error.message} />;
  }
  return <ErrorState message="This view couldn't be computed from the file." />;
}

export function Caption({ children }: { children: ReactNode }) {
  return <div style={{ ...mutedText, fontSize: 12, color: color.subtle }}>{children}</div>;
}

export function ToggleLink({
  open,
  onClick,
  children,
  ariaLabel,
}: {
  open: boolean;
  onClick: () => void;
  children: ReactNode;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      aria-expanded={ariaLabel ? undefined : open}
      aria-label={ariaLabel}
      onClick={onClick}
      style={{
        justifySelf: "start",
        border: "none",
        background: "#f3f3f5",
        borderRadius: 9,
        padding: "7px 11px",
        fontSize: 12.5,
        fontWeight: 600,
        color: color.text,
        cursor: "pointer",

      }}
    >
      {children}
    </button>
  );
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`;
}

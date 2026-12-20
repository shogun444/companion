"use client";
import { lazy, Suspense, useEffect, useState } from "react";
import { ErrorState, LoadingSkeleton } from "@/components/kit";
import { useDocumentChatId } from "@/components/documents/shared";
import { load, type Session } from "@/lib/guitar/session";
const Workspace = lazy(() => import("./workspace"));
export function GuitarStudio({ sessionId }: { sessionId: string }) {
  const chat = useDocumentChatId();
  const [session, set] = useState<Session>();
  const [error, fail] = useState("");
  const [retry, again] = useState(0);
  useEffect(() => {
    if (!chat || !sessionId) return;
    let current = true;
    load(chat, sessionId).then(
      (s) => {
        if (current) set(s);
      },
      (e) => {
        if (current) fail(e.message);
      },
    );
    return () => {
      current = false;
    };
  }, [chat, sessionId, retry]);
  const loading = (
    <LoadingSkeleton lines={8} label="Reading tablature and timing" />
  );
  if (error)
    return (
      <ErrorState
        title="Couldn’t open the score"
        message={error}
        onRetry={() => {
          fail("");
          again((n) => n + 1);
        }}
      />
    );
  return session && chat ? (
    <Suspense fallback={loading}>
      <Workspace initial={session} id={sessionId} chat={chat} />
    </Suspense>
  ) : (
    loading
  );
}

"use client";

import { useCallback, useSyncExternalStore } from "react";

import { sanitizeAssistantName } from "@/lib/assistant/assistant-name";

// Assistant name, scoped to this browser and origin.
export const ASSISTANT_STORAGE_KEY = "smart-inbox:assistant:v1";

interface StoredAssistant {
  v: 1;
  name: string | null;
  updatedAt: number;
}

const listeners = new Set<() => void>();
// Used only when localStorage is unavailable (private mode, disabled storage).
let memoryRaw: string | null = null;
let cachedRaw: string | null | undefined;
let cachedName: string | null = null;

function readRaw(): string | null {
  if (memoryRaw !== null) return memoryRaw;
  try {
    return window.localStorage.getItem(ASSISTANT_STORAGE_KEY);
  } catch {
    return memoryRaw;
  }
}

function parseName(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Partial<StoredAssistant> | null;
    if (!data || typeof data !== "object" || data.v !== 1) return null;
    return sanitizeAssistantName(data.name);
  } catch {
    return null;
  }
}

function getSnapshot(): string | null {
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedName = parseName(raw);
  }
  return cachedName;
}

function getServerSnapshot(): string | null {
  return null;
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === ASSISTANT_STORAGE_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

function write(name: string | null): void {
  const record: StoredAssistant = { v: 1, name, updatedAt: Date.now() };
  const raw = JSON.stringify(record);
  try {
    window.localStorage.setItem(ASSISTANT_STORAGE_KEY, raw);
    memoryRaw = null;
  } catch {
    memoryRaw = raw;
  }
  for (const listener of listeners) listener();
}

const noopSubscribe = () => () => {};

export function useAssistantName(): {
  name: string | null;
  setName: (name: string) => void;
  resetName: () => void;
  ready: boolean;
} {
  const name = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  // False during SSR and hydration, true once rendered on the client.
  const ready = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );

  const setName = useCallback((next: string) => {
    const clean = sanitizeAssistantName(next);
    if (clean) write(clean);
  }, []);

  const resetName = useCallback(() => write(null), []);

  return { name, setName, resetName, ready };
}

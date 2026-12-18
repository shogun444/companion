"use client";

// Fetches one /api/github/* route for display. Data stays in the browser
// component: nothing here is sent to /api/chat or the AI (Requirement 15.18).

import { useEffect, useState } from "react";
import { useDraftTurn } from "@/lib/gmail/status-store";
import { CONTEXT_EVENT, type GithubContextDetail, type GithubFilters, type PrRef } from "@/lib/conversation-context";

export type GithubLoad<T> =
  | { kind: "loading" }
  | { kind: "unconfigured" }
  | { kind: "not_connected"; expired: boolean }
  | { kind: "rate_limited"; message: string; resetAt: string | null }
  | { kind: "error"; message: string }
  | { kind: "owner_not_found"; owner: string }
  | { kind: "login_not_found"; login: string }
  | { kind: "ok"; data: T };

type ErrorBody = { error?: { code?: unknown; message?: unknown; owner?: unknown; login?: unknown }; resetAt?: unknown };

/** Scope props shared by every Github* component. */
export interface GithubScopeProps {
  owner?: string;
  repo?: string;
  login?: string;
}

const OWNER_RE = /^[A-Za-z0-9-]{1,39}$/;
const REPO_RE = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/;
const LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

/** Cleans model-provided scope props: strips "@", "https://github.com/", and drops invalid values. */
export function normalizeScope(props: GithubScopeProps): GithubScopeProps {
  const clean = (v: unknown) =>
    typeof v === "string" ? v.trim().replace(/^https?:\/\/github\.com\//i, "").replace(/^@/, "").replace(/\/+$/, "") : "";
  const out: GithubScopeProps = {};
  const repo = clean(props.repo);
  const owner = clean(props.owner);
  const login = clean(props.login);
  if (REPO_RE.test(repo)) out.repo = repo;
  else if (REPO_RE.test(owner)) out.repo = owner;
  else if (OWNER_RE.test(owner)) out.owner = owner;
  if (LOGIN_RE.test(login)) out.login = login;
  return out;
}

/** `/api/github/<route>?…` with only the set params. */
export function githubPath(route: string, params: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") q.set(k, String(v));
  return `/api/github/${route}?${q.toString()}`;
}

const FALLBACK_MESSAGE = "The GitHub request failed.";

function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

async function load<T>(path: string, signal: AbortSignal): Promise<GithubLoad<T>> {
  const res = await fetch(path, { cache: "no-store", signal });
  const body = (await res.json().catch(() => null)) as unknown;
  if (res.ok) {
    return body && typeof body === "object" ? { kind: "ok", data: body as T } : { kind: "error", message: FALLBACK_MESSAGE };
  }
  const err = (body ?? {}) as ErrorBody;
  const message = typeof err.error?.message === "string" ? err.error.message : FALLBACK_MESSAGE;
  if (res.status === 503 && err.error?.code === "github_unconfigured") return { kind: "unconfigured" };
  if (res.status === 404 && err.error?.code === "owner_not_found") {
    return { kind: "owner_not_found", owner: typeof err.error.owner === "string" ? err.error.owner : "" };
  }
  if (res.status === 404 && err.error?.code === "login_not_found") {
    return { kind: "login_not_found", login: typeof err.error.login === "string" ? err.error.login : "" };
  }
  // 401: no per-user GitHub authorization on this browser, or it expired / was revoked.
  if (res.status === 401) return { kind: "not_connected", expired: err.error?.code !== "github_not_connected" };
  if (res.status === 429) {
    return { kind: "rate_limited", message, resetAt: typeof err.resetAt === "string" ? err.resetAt : null };
  }
  return { kind: "error", message };
}

/** `path` null means "do not fetch" (for example a closed drawer). */
export function useGithub<T>(path: string | null): { state: GithubLoad<T>; retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const key = path ? `${attempt}|${path}` : "";
  const [result, setResult] = useState<{ key: string; value: GithubLoad<T> } | null>(null);

  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    load<T>(path, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setResult({ key, value });
      })
      .catch((err) => {
        if (!isAbort(err) && !controller.signal.aborted) {
          setResult({ key, value: { kind: "error", message: FALLBACK_MESSAGE } });
        }
      });
    return () => controller.abort();
  }, [path, key]);

  const state: GithubLoad<T> = result && result.key === key ? result.value : { kind: "loading" };
  return { state, retry: () => setAttempt((a) => a + 1) };
}

/** Current UTC year, used when a year prop is missing or invalid. */
export function normalizeYear(year: unknown): number {
  const now = new Date().getUTCFullYear();
  return typeof year === "number" && Number.isInteger(year) && year >= 2008 && year <= now ? year : now;
}

/**
 * Reports this component's resolved filters (and its only PR, when it shows
 * exactly one) to the chat shell as conversation context (Requirement 17.12).
 * Only saved turns report; a streaming render has no turn yet.
 */
export function useGithubContext(filters: GithubFilters, onlyPr?: PrRef | null): void {
  const turn = useDraftTurn();
  const chatId = turn?.chatId ?? "";
  const turnId = turn?.turnId ?? "";
  const { owner, repo, login, year, state } = filters;
  const prOwner = onlyPr?.owner;
  const prRepo = onlyPr?.repo;
  const prNumber = onlyPr?.number;
  useEffect(() => {
    if (!chatId || !turnId) return;
    const detail: GithubContextDetail = {
      kind: "github",
      chatId,
      turnId,
      filters: {
        ...(owner ? { owner } : {}),
        ...(repo ? { repo } : {}),
        ...(login ? { login } : {}),
        ...(year !== undefined ? { year } : {}),
        ...(state ? { state } : {}),
      },
      ...(prOwner && prRepo && prNumber ? { onlyPr: { owner: prOwner, repo: prRepo, number: prNumber } } : {}),
    };
    window.dispatchEvent(new CustomEvent(CONTEXT_EVENT, { detail }));
  }, [chatId, turnId, owner, repo, login, year, state, prOwner, prRepo, prNumber]);
}

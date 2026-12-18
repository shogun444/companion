// Per-turn dedupe for document UI. Several components in one turn can point at
// the same file; only the first one that claims a key (for example the missing
// notice for a fileId) renders it, the rest render nothing. Pure, no React.

export interface ClaimRegistry {
  /** Registers `token` for `key`; the earliest registered token owns the key. */
  claim(key: string, token: string): void;
  release(key: string, token: string): void;
  owner(key: string): string | undefined;
  subscribe(listener: () => void): () => void;
  getVersion(): number;
}

export function createClaimRegistry(): ClaimRegistry {
  const claims = new Map<string, string[]>();
  const listeners = new Set<() => void>();
  let version = 0;
  const emit = () => {
    version++;
    for (const l of [...listeners]) l();
  };
  return {
    claim(key, token) {
      const list = claims.get(key) ?? [];
      if (list.includes(token)) return;
      list.push(token);
      claims.set(key, list);
      if (list.length === 1) emit();
    },
    release(key, token) {
      const list = claims.get(key);
      if (!list) return;
      const i = list.indexOf(token);
      if (i === -1) return;
      list.splice(i, 1);
      if (list.length === 0) claims.delete(key);
      if (i === 0) emit();
    },
    owner(key) {
      return claims.get(key)?.[0];
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getVersion: () => version,
  };
}

/** Recovery notice for a document that is no longer in this browser session. */
export function missingDocNotice(name?: string): string {
  const file = name?.trim() ? name.trim() : "This file";
  return `${file} isn't loaded in this browser session anymore — upload it again to refresh these charts.`;
}

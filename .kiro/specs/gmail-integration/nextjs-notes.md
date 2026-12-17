# Next.js 16 API notes for the Gmail integration

Sources: `node_modules/next/dist/docs/app/api-reference/file-conventions/route.md`, `.../functions/cookies.md`, `.../functions/next-response.md`, `.../getting-started/route-handlers.md`, `.../getting-started/server-and-client-components.md`, and the installed type files `next/dist/server/web/spec-extension/response.d.ts` and `next/dist/compiled/@edge-runtime/cookies/index.d.ts`. Installed: `next` ^16.3.0, Node v24.18.0.

## Route handlers

- File: `src/app/api/gmail/<name>/route.ts`. Export named `GET` / `POST` functions taking a `Request` or `NextRequest` (from `next/server`).
- A `route.ts` cannot share a segment with a `page.tsx`. `/connectors` (page) and `/api/gmail/*` (routes) do not conflict.
- Route Handlers are **not cached by default** (GET became dynamic in v15). Still set `Cache-Control: no-store` on responses as the design requires.
- Segment config: `export const runtime = "nodejs";` is supported (Cache Components is not enabled in `next.config.ts`, so this export is allowed).
- Link to route handlers with a plain `<a>` or `window.location.assign`, not `<Link>`.

### Dynamic `params` is a Promise

```ts
// src/app/api/gmail/threads/[threadId]/route.ts
export async function GET(
  request: Request,
  { params }: { params: Promise<{ threadId: string }> },
) {
  const { threadId } = await params;
}
```

Alternative: the global `RouteContext<'/api/gmail/threads/[threadId]'>` helper, whose types exist only after `next dev`, `next build`, or `next typegen` runs. Use the explicit `Promise<{ threadId: string }>` type so `npm run typecheck` works on a clean checkout.

## `cookies()` from `next/headers`

```ts
import { cookies } from "next/headers";
const store = await cookies();          // async; must be awaited
store.get(name)?.value;                 // { name, value } | undefined
store.has(name);
store.set(name, value, { httpOnly: true, sameSite: "lax", path: "/", secure, maxAge /* seconds */ });
store.set({ name, value, ...options }); // object form
store.delete(name);                     // or store.delete({ name, path })
```

- `set` / `delete` work only in Route Handlers and Server Functions (not during Server Component render, not after streaming starts).
- Options: `expires` (Date), `maxAge` (seconds), `domain`, `path` (only option with a default, `'/'`), `secure`, `httpOnly`, `sameSite` (`true | false | 'lax' | 'strict' | 'none'`), `priority`, `partitioned`.
- **Deleting a cookie with a non-default path** (`si_gmail_tx`, `Path=/api/gmail`) must pass the path: `store.delete({ name: "si_gmail_tx", path: "/api/gmail" })`. `delete(name)` alone targets `Path=/` and would leave the transaction cookie in place. Equivalent fallback: `set(name, "", { path: "/api/gmail", maxAge: 0 })`.
- Deletion must use the same domain and protocol as the original `set`.
- Synchronous `cookies()` access is deprecated (v15 compatibility only). Always `await`.

## Responses, redirects, and cookies on a response

```ts
import { NextResponse } from "next/server";
NextResponse.json(body, { status, headers });
NextResponse.redirect(url: string | URL, init?: number | ResponseInit);
```

- **`NextResponse.redirect` defaults to 307.** The design calls for 302, so pass it explicitly: `NextResponse.redirect(url, 302)`. Allowed codes: 301, 302, 303, 307, 308; others throw `RangeError`.
- Response cookies: `res.cookies.set(name, value, options)` (same `ResponseCookie` options as above), `res.cookies.delete(name | { name, path, ... })`, `get`, `getAll`, `has`.
- Cookies set via `await cookies()` in a route handler are merged into the returned response, including a `NextResponse.redirect`. Setting them on `res.cookies` directly is the more explicit choice for the start/callback redirects and makes the `Set-Cookie` headers easy to assert in tests (`res.headers.getSetCookie()`).
- `redirect()` from `next/navigation` also works in route handlers, but it throws a control-flow error and always uses 307. Prefer `NextResponse.redirect(url, 302)`.
- `request.nextUrl` (NextRequest) or `new URL(request.url)` give the parsed URL; `request.cookies.get(name)` reads request cookies without `next/headers`.

## `server-only`

- Usage: `import "server-only";` at the top of modules that touch secrets (`config.ts`, `google.ts`, `session.ts`, `gmail-api.ts`). Next.js turns a client import of such a module into a build error.
- Next.js handles the import internally and ships its own types. The npm package is optional; it was installed (`server-only@0.0.1`) because it did not resolve before.
- **Testing caveat:** under plain `node`, `import "server-only"` throws ("This module cannot be imported from a Client Component module"). Its `exports` map only resolves to the empty module under the `react-server` condition. Tests that import a server-only module (for example the callback integration test in 2.10) must run with `node --conditions=react-server --test ...`, or should test pure modules only. Pure modules (`cookie-crypto.ts`, `oauth-checks.ts`, `mime.ts`, `addresses.ts`, `draft-builder.ts`) must not import `server-only`.
- Route handler modules also import `next/headers` and `@/` path aliases. Node's type stripping does not resolve `@/`, so code under test should use relative imports.

## Test runner

- `npm test` runs `node --test tests/local-demo.test.mjs "tests/gmail/*.test.ts"`. Node 24 expands the glob itself, which works on Windows (npm runs the script through cmd, and the escaped quotes keep the shell from touching the pattern). An empty `tests/gmail/` passes.
- Node 24 strips TypeScript types natively. Supported: type annotations, `import type`. Not supported without `--experimental-transform-types`: `enum`, `namespace`, parameter properties. Relative imports must include the `.ts` extension (`import { seal } from "../../src/lib/gmail/cookie-crypto.ts"`). `tsconfig.json` includes `**/*.ts`, so `npm run typecheck` also checks `tests/gmail/*.test.ts`, and it does **not** set `allowImportingTsExtensions`. A `.ts`-extension import in a test will therefore fail typecheck (TS5097) unless a later task adds `"allowImportingTsExtensions": true` (valid here because `noEmit` is true) or excludes `tests/` from `tsconfig.json`. Modules under `src/lib/gmail/` that import each other face the same constraint if tests load them through Node.
- Running a `.ts` test with ESM `import` syntax prints a `MODULE_TYPELESS_PACKAGE_JSON` warning because `package.json` has no `"type"`. The warning is harmless. Do not add `"type": "module"` without checking the rest of the app.

## Deprecation notices seen

- Synchronous `cookies()` / `headers()` access (deprecated; use `await`).
- `preferredRegion` segment config is deprecated (not used here).
- With Cache Components enabled, `dynamic`, `revalidate`, `fetchCache`, and `runtime` exports are unsupported. Cache Components is **not** enabled in this project, so `runtime = "nodejs"` is fine.

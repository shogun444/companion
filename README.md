# OpenUI Companion

Companion turns chat requests into interactive tools for guitar practice, trip planning, email, scheduling and document analysis.

## Architecture

- **Interface** - Next.js and React host the composer and sidebar. OpenUI renders streamed programs using the components in `src/lib/library.ts`.
- **Services** - Route handlers in `src/app/api` connect the model, search, Gmail and Calendar. Developer credentials stay on the server.
- **Files** - The browser previews images and parses CSVs. Server routes extract PDF text and spreadsheet previews. Guitar Studio uses the same Python tab reader locally and on Vercel, then edits and plays scores in the browser.

## Run locally

Use Node.js 22.18+ and Python 3.12. Configure the services you need in `.env.local` using `.env.example`. Enable `OPENUI_LOCAL_DEMO=1` only for local developer-key access.

```sh
npm ci
python -m pip install -r requirements.txt
npm run dev
```

Open http://localhost:3000. Run `npm run typecheck`, `npm test`, `npm run lint` and `npm run build` before publishing.

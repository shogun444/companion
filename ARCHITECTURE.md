# ARCHITECTURE.md — `smart-inbox` (OpenUI Workspace)

> **Status:** All source files for the OpenUI multi-channel workspace, persistent conversation threads, 6 lightweight `ChannelFrame` skins, upgraded `ReviewRankCard` with quote columns & source links, `FullscreenHtmlView`, and `search_reviews` tool are implemented in `C:\Users\sayan\smart-inbox`.

---

## 1. Verified Codebase Ground Truth (`C:\Users\sayan\smart-inbox`)

* **Framework:** Next.js App Router (`vercel-ai-sdk` OpenUI Cloud starter).
* **Styling:** Tailwind CSS is **not** installed; styling uses `--oui-*` tokens in `src/app/globals.css` and typed inline `React.CSSProperties`.
* **Workspace Aesthetic:** Airy light workspace (`#fafaf9` canvas, `#f8f8f7` channel sidebar, `#f4f4f3` app rail, `#ffffff` elevated cards, `#dff0ff` user bubbles, single-user `S` badge, serif display onboarding).
* **Persistent Multi-Turn Threads:** Each channel stores an ordered `messages: ThreadTurn[]` list in `localStorage` (`smart-inbox:threads:v2`), so user prompts and rendered `<Renderer>` OpenUI cards stay in the scrollable thread and update cumulatively across follow-ups.

---

## 2. Architecture Overview

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                  OPENUI WORKSPACE (src/components/cloud-chat.tsx)       │
│                                                                         │
│  ┌────┬──────────────────┐   selects    ┌────────────────────────────┐  │
│  │App │ Channels Sidebar │ ───────────▶ │ Persistent Chat + <Renderer>│  │
│  │Rail│ • # gmail        │              │ • User bubbles (stay in    │  │
│  │    │ • # reviews      │ ◀── appends ─│   thread)                  │  │
│  │ 💬 │ • # messages     │   turns &    │ • ChannelFrame (6 skins)   │  │
│  │ 🖼️ │ • # whatsapp     │   actions    │ • ReviewRankCard (quotes)  │  │
│  │    │ • # sketchboard  │              │ • Fullscreen HtmlView      │  │
│  └────┴──────────────────┘              └─────────────┬──────────────┘  │
│                                                       │                 │
│  ┌────────────────────────────────────────────────┐   │ streams OpenUI  │
│  │  Floating Bottom Pill ("What would you like...")│───┼─────────────────┤
│  └────────────────────────────────────────────────┘   │                 │
└───────────────────────────────────────────────────────┼─────────────────┘
                                                        ▼
                                        ┌───────────────────────────────┐
                                        │  /api/chat (Next.js Route)    │
                                        │  • generateSystemPrompt()     │
                                        │  • smartInboxPromptOptions    │
                                        │  • search_reviews (web + img) │
                                        │  • OpenUI Cloud Thread Auth   │
                                        └───────────────────────────────┘
```

---

## 3. Pending CLI Verification (Run in `C:\Users\sayan\smart-inbox`)

```powershell
cd C:\Users\sayan\smart-inbox
npm run generate
npx tsc --noEmit
npm run build
npm run dev
```

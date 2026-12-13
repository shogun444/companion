# Implementation Plan: Smart Inbox Task 2

## Overview

Task 2 upgrades the completed ChannelFrame baseline and extends the OpenUI component library without implementing or verifying the source in this review.

## Tasks

- [-] 2. Upgrade ChannelFrame, Extend Component Library & Register Host Actions
  - **Dependencies:** Task 1 is complete. Read `src/lib/components/channel-frame.tsx`, `src/lib/components/fullscreen-html-view.tsx`, `src/lib/library.ts`, and the installed OpenUI declarations before editing.
  - **Acceptance criteria:**
    1. Upgrade `ChannelFrame` to exactly `gmail`, `whatsapp`, `telegram`, `messages`, `discord`, and `slack`; use typed inline styles and inline SVG logos; provide platform-specific message/compose surfaces, Copy and branded Send controls, and optional typed `onSend`, `onCopy`, and `onRefine` callbacks with safe no-op behavior when absent.
    2. Extend `intelligentUiLibrary` once at module scope and export the extended library while preserving `promptOptions`.
    3. Register `ChannelFrame` with positional `z.object` keys in this exact order: `channel`, `sender`, `handleOrEmail`, `subject`, `timestamp`, `status`, `children`.
    4. Override `HtmlView` with `FullscreenHtmlView` while preserving the installed positional schema key order `html`, `height`, `title`.
    5. Register `SendEmail(to, subject, body)`, `SendDmReply(channel, recipient, body)`, `CopyDraft(text)`, and `ArchiveItem(reason)` with `defineAction` in the listed parameter order.
    6. Do not add Tailwind classes, new logo assets, or callback props to the OpenUI schema.
  - **Verification commands:**
    ```powershell
    npm run generate
    npx tsc --noEmit
    ```
  - **Completion rule:** Only after both verification commands exit successfully, mark Task 2 `[x] DONE` in `ARCHITECTURE.md` and record the six supported channels in the Completed Log.

## Notes

- This task is intentionally unchecked because the requested review must not modify source code or run implementation tests.
- Tasks 3–6 remain governed by `ARCHITECTURE.md` and are not represented here.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["2"] }
  ]
}
```

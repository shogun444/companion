<p align="center">
  <img src="public/openui-guitar.svg" width="148" alt="OpenUI mascot playing guitar">
</p>
<h1 align="center">OpenUI Companion</h1>
<p align="center"><strong>I taught OpenUI how to play guitar.</strong><br>
Drop in a tab. Hear the riff. See every note on the fretboard.</p>
<p align="center">
  <a href="https://openui-inbox.shogun444.tech/">Open Companion</a> ·
  <a href="#live-demo">Live demo</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="GUITAR-STUDIO.md">Practice controls</a> ·
  <a href="#quickstart">Quickstart</a>
</p>

https://github.com/user-attachments/assets/6a6c7e8d-b88b-4c8c-8241-2eea74417e71

<p align="center"><a href="https://openui-inbox.shogun444.tech/demo/companion.mp4">Watch in 1080p</a> · 1 min 45 sec · <a href="public/demo/companion.srt">English captions</a></p>

## Live demo

https://github.com/user-attachments/assets/b635c5df-46d0-406b-9d33-e5f772d97e77

**Playing along at 138 BPM.** Watch the cursor on the left and my fretting hand on the right. I synced the two recordings at the mouse click and muted the screen recording. Everything you hear comes from the guitar camera.

**One line of OpenUI Lang opens the studio.** The same component can load a six-bar screenshot or an eleven-page arrangement. The program carries a session ID, so its size stays independent of the number of notes.

| One local run · *Another Love* | Pages read | Measures | Musical events | Python reader time |
| --- | ---: | ---: | ---: | ---: |
| Full tab PDF | 11 | 104 | 1,292 | **0.25 s** |

## Try it in a minute

1. Open [Companion](https://openui-inbox.shogun444.tech/) → **Examples → Guitar Studio · Fingerstyle practice**. The first time you open it, the reader processes [the original screenshot](public/examples/guitar-tab.png). The example prompt sets 138 BPM.
2. Press **Play**. Watch the first two notes on the fretboard. The open D string and the fifth fret on the A string produce the same pitch. Switch between **Frets** and **Notes** to see it.
3. In the same chat, ask **“Loop measures 2–4 at 50% speed and show me the notes.”** Click a fret, type a correction and listen on the next pass. Export the edited score with **PDF**.

The hosted guitar example and supported practice commands work without a model key. The [developer-key chat route](src/lib/local-demo.ts) and OpenUI Cloud storage are limited to local development. Use the [quickstart](#quickstart) to exercise model-backed chat.

## Architecture

Companion extends OpenUI’s Intelligent UI Library with components for music, dashboards, email and scheduling. **Two paths produce OpenUI Lang. Both use the same parser, React renderer and library of 71 components.**

### 1. Who writes the OpenUI program?

```mermaid
flowchart TD
    chat([Companion composer])
    chat -->|Tab import| session[Bind file to session ID]
    chat -->|Model request| gateway[OpenUI Gateway]
    session --> local[Write OpenUI Lang locally]
    gateway --> stream[Stream OpenUI Lang]
    local --> parser[OpenUI Lang parser]
    stream --> parser
    parser --> renderer[OpenUI React renderer]
    renderer --> studio["GuitarStudio(sessionId)"]
    renderer --> cards[Email, calendar and data components]

    classDef runtime fill:#15355b,stroke:#599bea,color:#ffffff
    class parser,renderer runtime
```

| | Guitar import | Model-backed UI request |
| --- | --- | --- |
| Input | Screenshot or PDF plus a practice request | A chat request and relevant context |
| Program author | [Companion’s session router](src/lib/guitar/session.ts#L33) | A model through [OpenUI Gateway](src/app/api/chat/route.ts#L104) |
| How it works | Bind the attachment to an ID and emit a component call | Generate a system prompt from the [library spec](src/generated/spec.json) and stream the response |
| Execution | The [composer returns early](src/components/cloud-chat.tsx#L1731) before model inference | The [chat provider](src/components/cloud-chat.tsx#L4111) streams the response to the browser |

Here is the entire OpenUI Lang program for the [fingerstyle example](src/lib/examples.ts#L26).

```text
root = GuitarStudio("99e92f854c65")
```

Companion [registers the component](src/lib/library.ts#L512) with `defineComponent` from `@openuidev/react-lang`. Its contract is a single typed property. The [library extension](src/lib/library.ts#L797) makes that contract available to the renderer.

```tsx
const GuitarStudioComponent = defineComponent({
  name: "GuitarStudio",
  description: "Local editable guitar score. Only render an existing session ID supplied by Companion. Never invent an ID.",
  props: z.object({ sessionId: z.string() }),
  component: ({ props }) => React.createElement(GuitarStudio, { sessionId: props.sessionId }),
})
```

The [OpenUI React renderer](src/components/cloud-chat.tsx#L801) resolves the component and passes the ID to the [studio](src/components/guitar/studio.tsx#L7). The [session loader](src/lib/guitar/session.ts#L115) looks up the chat and session in IndexedDB. A saved score opens with its edits and practice settings. A new score goes to the Python reader through [Next.js locally](src/app/api/guitar/route.ts) or [a Vercel function](api/score.py).

<details>
<summary><strong>Verify the OpenUI integration with the installed parser</strong></summary>

After `npm ci`, run this from the repository root. It parses the example against the same generated schema used by Companion.

```sh
node -e "const s=require('./src/generated/spec.json'); const p=require('@openuidev/lang-core').createParser(s.schema,'root'); const r=p.parse('root = GuitarStudio('+JSON.stringify('99e92f854c65')+')'); console.log(Object.keys(s.components).length,r.root.typeName,r.root.props,r.meta.errors)"
```

Expected output for this revision

```text
71 GuitarStudio { sessionId: '99e92f854c65' } []
```

The empty array means the parser reported zero errors. To inspect the integration in a browser, open the example on a fresh device and watch the Network panel. The first import calls `/api/score` on Vercel or `/api/guitar` locally. Changing loop speed on the loaded score needs neither another import nor a chat completion.

</details>

### 2. The parser reads space as musical time

```mermaid
flowchart TD
    studio([Guitar Studio]) --> saved{Saved session?}
    saved -->|Yes| db[(IndexedDB)]
    saved -->|No| reader[Python reader finds strings and bars]
    reader --> textLayer{Positioned fret text?}
    textLayer -->|Yes| glyphs[Align glyphs to strings]
    textLayer -->|No| pixels[Recognize digits from pixels]
    glyphs --> timing[Group notes and reconstruct rhythm]
    pixels --> timing
    timing --> score[TypeScript score and timeline]
    db --> score
    score --> view[Notation and fretboard]
    score --> audio[Web Audio playback]
    score --> share[PDF and Gmail]

    classDef engine fill:#12483f,stroke:#49af99,color:#ffffff
    class timing,score engine
```

OpenUI parses the interface program. Companion’s separate [Python parser](scripts/guitar/reader.py) finds groups of six evenly spaced lines on each page. The vertical position of a digit identifies its string. Bar lines divide the horizontal axis into measures.

- **Text PDFs** provide fret characters and their coordinates. The reader aligns those characters with the strings.
- **Screenshots and scans** need optical recognition. The reader removes staff lines, matches glyphs and joins adjacent digits into frets such as `12`.
- **Both paths** group vertically aligned notes into one onset. The reader estimates durations from horizontal spacing. For irregular spacing, dynamic programming fits the onsets to a sixteenth-note grid while keeping the measure the right length.

### 3. One score drives every view

The screenshot yields **6 measures and 48 events**. Its first two events share an onset. Keeping both matters when a guitarist wants to practice the bass and melody independently.

| Bar | Tick | String | Fret | Sounding pitch in standard tuning |
| --- | --- | --- | --- | --- |
| 1 | 0 | 4 · D | 0 | D3 · MIDI 50 |
| 1 | 0 | 5 · A | 5 | D3 · MIDI 45 + 5 = 50 |

Both strings sound **D3**. The [music engine](src/lib/guitar/music.ts) computes sounding pitch from the open string, fret and capo. It keeps each string and voice on the event so the player can isolate either part. VexFlow draws the score, the fretboard shows the fingerings and [Web Audio](src/lib/guitar/audio.ts) schedules guitar samples from the same timeline.

**What happens at half speed?** At 138 BPM, a sixteenth note lasts about 109 ms. At 50% playback speed it lasts 217 ms. The [command parser](src/lib/guitar/music.ts#L257) extracts the range, speed and display mode. The [active workspace](src/components/guitar/workspace.tsx#L312) applies those settings to the existing score. The original tempo and pitches stay intact.

## Reader benchmarks

| Local reader run | Pages | Bars | Events | Bars flagged for review | Reader time |
| --- | ---: | ---: | ---: | ---: | ---: |
| Another Love | 11 | 104 | 1,292 | 0 | 0.25 s |
| Astronomia | 7 | 71 | 849 | 1 | 0.23 s |
| Carol of the Bells | 5 | 42 | 489 | 6 | 0.15 s |
| Air OST · Natsukage | 4 | 54 | 737 | 54 | 2.08 s |

These timings start with the file in memory and exclude upload, startup and rendering. Review flags identify uncertain passages. Even an unflagged measure can need a timing correction. The reader expects six-string tablature.

## Beyond Guitar Studio

Companion uses the same component library for tasks that need different controls. The [demo](https://openui-inbox.shogun444.tech/demo/companion.mp4) follows a score into a Gmail draft, puts practice time on a calendar and turns a day out into an RSVP invitation.

| Workflow | How the interface is built |
| --- | --- |
| Gmail and Calendar | Registered `EmailComposerCard` and `CalendarPlan` components let users review drafts and events before acting. |
| Document analysis | `DataKpi`, `DataChart` and `DataTable` display computed results from uploaded data. |
| Travel and markets | The [chat host](src/components/cloud-chat.tsx#L3648) can render structured place and stock results directly in React alongside OpenUI responses. |

## Quickstart

Use Node.js 22.18+ and Python 3.12. Configure optional services in `.env.local` using [`.env.example`](.env.example).

```sh
npm ci
python -m pip install -r requirements.txt
npm run dev
```

Open [localhost:3000](http://localhost:3000) and choose **Examples → Guitar Studio · Fingerstyle practice**. For model-backed chat, set `OPENUI_LOCAL_DEMO=1` and configure `THESYS_API_KEY` in your local server’s `.env.local`, then restart the dev server. Keep developer-key access local.

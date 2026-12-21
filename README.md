<p align="center">
  <img src="public/openui-guitar.svg" width="148" alt="OpenUI mascot playing guitar">
</p>
<h1 align="center">OpenUI Companion</h1>
<p align="center"><strong>I taught OpenUI how to play guitar.</strong><br>
Drop in a tab. Hear the riff. See every note on the fretboard.</p>
<p align="center">
  <a href="https://openui-inbox.shogun444.tech/">Open Companion</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="GUITAR-STUDIO.md">Practice controls</a> ·
  <a href="#quickstart">Quickstart</a>
</p>

https://github.com/user-attachments/assets/6a6c7e8d-b88b-4c8c-8241-2eea74417e71

<p align="center"><a href="https://openui-inbox.shogun444.tech/demo/companion.mp4">Watch in 1080p</a> · 1 min 45 sec · <a href="public/demo/companion.srt">English captions</a></p>

Writing a full arrangement in notation software can take days. When the tab already exists, Guitar Studio can turn the whole PDF into an editable score in seconds. In one local run, the reader processed **11 pages of *Another Love* in 0.25 seconds**, reconstructing 104 bars and 1,292 events.

## Architecture

**OpenUI Lang describes the workspace. The guitar parser describes the music.** The two meet at a session ID. That lets a single line of OpenUI Lang open a thousand-event score without asking a model to generate or repeat a single fret.

![From a PDF or screenshot through the OpenUI renderer, text or optical recognition, rhythm reconstruction and the shared score to playback, editing and export](docs/guitar-architecture.svg)

### 1. One line opens the studio

For ordinary chat, the model streams OpenUI Lang and the browser renders it against Companion’s [component library](src/lib/library.ts). For a recognized tab request, the [composer](src/components/cloud-chat.tsx) takes a shorter path. It [binds the attachment and prompt to a session](src/lib/guitar/session.ts) and writes the program directly. The bundled example uses this exact call.

```text
root = GuitarStudio("99e92f854c65")
```

The standard OpenUI renderer passes that ID to the [React studio](src/components/guitar/studio.tsx). The studio checks IndexedDB first. On a new import, [Next.js locally](src/app/api/guitar/route.ts) or [a Python function on Vercel](api/score.py) runs the same reader. Transcription needs no model call.

### 2. The parser reads space as musical time

The [Python parser](scripts/guitar/reader.py) finds groups of six evenly spaced lines on each page. The vertical position of a digit identifies its string. Bar lines divide the horizontal axis into measures.

- **Text PDFs** provide fret characters and their coordinates. The reader aligns those characters with the strings.
- **Screenshots and scans** need optical recognition. The reader removes staff lines, matches glyphs and joins adjacent digits into frets such as `12`.
- **Both paths** group vertically aligned notes into one onset. The reader estimates durations from horizontal spacing. For irregular spacing, dynamic programming fits the onsets to a sixteenth-note grid while keeping the measure the right length.

### 3. One score drives every view

Open **Examples → Guitar Studio · Fingerstyle practice**. It reads [this six-bar screenshot](public/examples/guitar-tab.png) at 138 BPM. The first beat shows why a tab needs both a physical position and a musical pitch.

| Bar | Tick | String | Fret | Sounding pitch in standard tuning |
| --- | --- | --- | --- | --- |
| 1 | 0 | 4 · D | 0 | D3 · MIDI 50 |
| 1 | 0 | 5 · A | 5 | D3 · MIDI 45 + 5 = 50 |

Both strings sound **D3**. The [music engine](src/lib/guitar/music.ts) keeps their fingerings separate, adds the capo offset and builds a timeline shared by the notation, fretboard and [sampled guitar player](src/lib/guitar/audio.ts). Try a follow-up in the same chat.

> Loop measures 2–4 at 50% speed and show me the notes.

The command updates the active session without rereading the file. Click a fret and type a correction. Hear it on the next loop, then export the edited score as a PDF or attach it to a Gmail draft.

## Where to check the transcription

| Local reader run | Pages | Bars | Events | Bars flagged for review | Reader time |
| --- | ---: | ---: | ---: | ---: | ---: |
| Another Love | 11 | 104 | 1,292 | 0 | 0.25 s |
| Astronomia | 7 | 71 | 849 | 1 | 0.23 s |
| Carol of the Bells | 5 | 42 | 489 | 6 | 0.15 s |
| Air OST · Natsukage | 4 | 54 | 737 | 54 | 2.08 s |

These timings start with the file in memory and exclude upload, startup and rendering. Review flags identify uncertain passages. Even an unflagged measure can need a timing correction. The reader expects six-string tablature.

## Beyond Guitar Studio

The same OpenUI library renders an editable Gmail draft, a Calendar event for practice and a map for planning a trip. The demo follows the score into Gmail, then shows how a day out becomes an invitation with RSVP buttons. You review the details before sending or scheduling.

## Quickstart

Use Node.js 22.18+ and Python 3.12. Configure optional services in `.env.local` using [`.env.example`](.env.example).

```sh
npm ci
python -m pip install -r requirements.txt
npm run dev
```

Open [localhost:3000](http://localhost:3000) and choose **Examples → Guitar Studio · Fingerstyle practice**. Keep `OPENUI_LOCAL_DEMO=1` limited to local development.

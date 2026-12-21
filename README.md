# OpenUI Companion

[![I taught OpenUI how to play guitar. Watch the 1 minute 45 second demo.](public/demo/cover.jpg)](https://openui-inbox.shogun444.tech/demo/companion.mp4)

**[Watch the demo](https://openui-inbox.shogun444.tech/demo/companion.mp4)** · [Open Companion](https://openui-inbox.shogun444.tech/) · [English captions](public/demo/companion.srt)

I could play the riff from memory. Ask me what note I was playing and I'd have to stop. On a guitar, **0 on the D string and 5 on the A string are the same pitch**. A tab tells you where to put your fingers. I wanted to hear those two notes, see them on the neck and understand why they sound alike.

Writing out a whole arrangement in notation software can take days. If I already have the tab as a PDF, why spend my practice time entering it again?

## From eleven pages to a playable song

On my machine, Guitar Studio read all **11 pages** of the *Another Love* tab in **0.25 seconds**. It found **104 bars and 1,292 tab events**. That's the Python reader's time with the file in memory. Upload, startup and rendering take additional time.

Open **Examples → Guitar Studio · Fingerstyle practice** to play [the six-bar screenshot](public/examples/guitar-tab.png) from the demo. The reader processes the image on first open and saves the editable score on your device. You can also drop your own six-string tab PDF or screenshot into the composer.

> Open this in Guitar Studio at 138 BPM. Loop measures 4–8 at 50% speed and show me the notes.

Follow the cursor across the score and watch the fretboard light up. Isolate the bass, play the melody on your guitar, then bring both parts back. Click a fret and type a correction. The next loop plays your edit. Save the session, download the annotated PDF or share it through Gmail.

## How the screenshot becomes an instrument

1. **Find the music.** The [Python reader](scripts/guitar/reader.py) looks for six evenly spaced lines, groups them into systems and uses bar lines to split each page. It reads positioned PDF text when available and recognizes fret shapes from pixels when the page is an image.
2. **Build one score.** The [music engine](src/lib/guitar/music.ts) maps each event to a bar, time, string and fret. Tuning and capo determine the sounding pitch. Notes at the same time play together. Ties extend a note instead of striking it again.
3. **Put a working instrument in the chat.** [Companion](src/lib/guitar/session.ts) creates a session ID. The [OpenUI library](src/lib/library.ts) renders `GuitarStudio(sessionId)` inline. The score, fretboard and [Web Audio player](src/lib/guitar/audio.ts) use the same musical timeline. A request to slow down or loop a passage changes practice settings without another transcription or model call. IndexedDB keeps the edited score on this device.
4. **Take it beyond practice.** In the film, the score becomes a PDF in Gmail at **0:52** and a practice block in Google Calendar at **1:06**. At **1:20**, the same chat opens an interactive travel map and turns a day out into an RSVP invitation. You review the draft or event before sending or scheduling.

**Where to check the result.** This reads existing guitar tabs. It doesn't transcribe a recording by ear. Across four test PDFs, the reader processed 27 pages in runs of 0.15–2.08 seconds per file. Dense scans and ambiguous timing can need correction. In one file, all 54 bars were flagged for review. [Practice controls and shortcuts](GUITAR-STUDIO.md)

## Run locally

Use Node.js 22.18+ and Python 3.12. Configure optional services in `.env.local` using `.env.example`.

```sh
npm ci
python -m pip install -r requirements.txt
npm run dev
```

Open [localhost:3000](http://localhost:3000). Next.js starts the reader locally. On Vercel, [a Python function](api/score.py) runs the same reader. Developer-key access stays local.

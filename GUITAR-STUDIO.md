# Guitar Studio

Run Companion locally with Node 24 and Python 3.11 or later. From the repo root run these commands.

```powershell
npm ci
python -m pip install --target .data/guitar-deps -r scripts/guitar/requirements.txt
npm run dev
```

The existing development launcher sets OPENUI_LOCAL_DEMO. The import and lesson routes use the app's loopback guard. A production build can compile these routes but cannot serve new imports or lesson searches under this policy. Set GUITAR_PYTHON to an interpreter path if Python is unavailable as `python`. The optional MONID_API_KEY belongs on the server in .env.local. Existing chat configuration handles broader practice questions.

## Practice

Open Guitar Studio in the sidebar to start a dedicated chat. Its optional agent name is separate from My Assistant.

Select a tab number or staff note, then type a fret from 0 to 24 with the number row or keypad. Enter two digits within 850 milliseconds to undo them together. Arrow keys move through notes, X marks a slap, Delete or Backspace removes a note, and Enter opens note tools. Space toggles playback while the score has focus. Use Ctrl+Z to undo and Ctrl+Shift+Z or Ctrl+Y to redo. Command also works on Mac.

Inline edits save locally. In fullscreen, Ctrl+S saves the current score. Minimizing with unsaved edits asks whether to keep them. Yes saves, No restores the last saved score and undo history, and Escape inside the prompt returns to editing. Practice settings persist separately.

Attach a six-string tab PDF, or paste a PNG, JPEG or WebP image into the composer and send “Help me learn this song.” Use one complete, upright system or page per screenshot. Files are limited to 15 MB, PDFs to 150 pages and screenshots to 12 megapixels.

Click a bar to start there. Play continues to the end by default. Set From and To for a passage, then enable Loop to repeat it. For a single bar, select it and enable Loop. Select a fret or notehead to edit. The 16th control uses one-based positions and Length counts sixteenths. Saving in an occupied string and time slot replaces that note. A blank length lets the string ring until a new attack or bar boundary. Slap produces a short percussive sound. Practice settings include MIDI tuning for each open string from highest string number 1 to lowest string number 6. Sounding pitch includes the capo.

Reopen the chat in the same browser and origin to resume. IndexedDB retains the score and settings, including the selected range, until browser storage is cleared. The undo stack and current audio position are temporary. Browser storage is local and is not a backup.

The harmony panel estimates the key from the whole score and suggests a chord for each bar. During playback it also shows the sounding notes and any identifiable chord. Click a nearby bar to jump there. Pitch mode changes the analysis and exported labels. Passing notes and incomplete chords can make estimates ambiguous.

Rename a song under Practice settings. PDF exports always include both fret numbers and note names alongside the staff, regardless of display mode or solo settings. The PDF contains high-resolution images of each system. Email opens a reviewable draft with the opening system inline and the complete PDF attached (up to 12 MB). Sending requires a connected Gmail account with sending permission. Supported browsers also offer system sharing after the file is prepared.

## Implementation

- The composer passes original files by weak reference. Cloud chat registers a local GuitarStudio OpenUI turn. The library and generated spec reference only a session ID. The score is stored under the chat and session IDs. The full PDF follows the existing document flow.
- The local route calls the adapted prototype reader with file bytes on stdin. PyMuPDF reads vector geometry and text, NumPy matches raster glyphs, Pillow decodes screenshots and Tesseract.js reads outlined headers with the bundled English data. The imported draft contains bar and page references, suggested metadata and review markers.
- The React workspace uses FullscreenHtmlView, Calendar pickers, kit buttons, errors and skeletons. VexFlow renders visible staves, with interactive tab aligned to the engraved note positions. Tonal supplies note spelling and chord detection. Web Audio schedules the prototype's TimGM6mb guitar samples under public/guitar. Confirm sample and PyMuPDF licensing before redistribution.
- Practice commands update the most recent score in the chat. Other guitar learning questions can include the selected measure in the existing chat request. Monid searches use only the pitch names in the selected measure and a lesson query. The preview discovers and inspects search tools. A second click confirms the quoted provider and price before execution.

## Accuracy and checks

The reader estimates timing from spacing on a sixteenth grid. It assumes 4/4 unless it recognizes a supported 3/4 signature. Verify tuning octaves, tempo, capo, voice membership, rests, ties, harmonics and dense runs against the original. It does not reconstruct independent engraved voices, repeats, tuplets, grace notes, changing meters, or separate percussion staves. Amber bar numbers flag optical or ambiguous measures. Unmarked measures can still contain errors.

```powershell
$env:PYTHONPATH=".data/guitar-deps"
python -B scripts/guitar/test_reader.py
node --test tests/guitar/music.test.ts
npm run typecheck
npm run lint
npm test
npm run build
```

No songs or converted arrangements are bundled. The synthetic reader tests generate their own documents in memory.

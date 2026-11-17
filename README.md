# Kineticap

Animated caption styles for After Effects. Pick a style, and Kineticap animates
any text layer word by word: captions you typed, captions from Capset, or a
whole SRT or VTT file you import.

**Status:** early build. The engine and all twelve styles are written and
unit-tested; nothing has been run inside After Effects yet.

## What it does

- **Styles:** Word Pop, Active Word, Highlight Box, Karaoke Fill, Bounce Up, Slam, Flash, Blur Reveal, Rise, Glow Pulse, Typewriter and Clean Cut.
- **Any text:** animate selected text layers, every caption in the comp, or import a subtitle file and animate it in one step.
- **Tweak and save:** speed, intensity, bounce and accent colour. Save a tweaked style as your own, export it to share, import someone else's.
- **Speech timing:** one layer marker per word gives exact sync. Without markers, word timing is estimated from the caption's length.
- **Clean removal:** Kineticap only touches animators it named itself (`Kineticap__…`), and reapplying replaces them.

## How it works

Each animator holds a fixed pose with no keyframes. An Expression Selector
works out, per word and per frame, how much of that pose applies, from start
times baked into the expression. That lets every word move at its own spoken
time, which a keyframed Range Selector can't do. Details are in
`panel/js/lib/expression.js`.

The panel plans everything (`panel/js/lib/`), and the host script
(`panel/jsx/kineticap.jsx`) only builds what it's handed.

## Adding a style

A style is one JSON file. Add it to `panel/presets/builtin/`, list it in
`index.json`, and run the tests. The schema is documented at the top of
`panel/js/lib/library.js`.

## Developing

Requires After Effects 2026 (26.0) or later.

1. Turn on unsigned extensions: set `PlayerDebugMode` to `1` under
   `HKEY_CURRENT_USER\Software\Adobe\CSXS.12` (Windows) or
   `defaults write com.adobe.CSXS.12 PlayerDebugMode 1` (Mac).
2. Link or copy `panel/` into the CEP extensions folder as `design.hazrd.kineticap`:
   `%APPDATA%\Adobe\CEP\extensions\` (Windows) or
   `~/Library/Application Support/Adobe/CEP/extensions/` (Mac).
3. Restart After Effects and open **Window > Extensions > Kineticap**.
4. DevTools attach at `http://localhost:8099`.

See `docs/2026-11-17-claude-code-handoff.md` for status and next steps.

Tests run under Node 18 or later:

```
cd panel
npm test
```

## Licence

All rights reserved. Commercial product by Hazrd Design.

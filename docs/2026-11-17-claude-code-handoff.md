# Kineticap handoff to Claude Code (2026-11-17)

Everything a new session needs to pick up Kineticap. Read `CLAUDE.md` first
for the rules, then this file for where things stand.

## What Kineticap is

An After Effects CEP panel that animates caption text word by word from
JSON styles. It works on any text layer, and it can import SRT or VTT files
to build the layers. It is a separate product from Capset (Joe's caption
builder), but Capset's text layers are the main input.

Joe's requirements, in his words: works on any text and on imported SRT,
12 styles to start, easy to add more, users can tweak a style and save it as
a starting point, and an auto-preview window (not built yet).

## Status

| Part | State |
| --- | --- |
| Engine (`panel/js/lib/`), SRT/VTT import | Done, tested under node |
| Panel UI and bridge (`panel/js/main.js`, `index.html`) | Done; load bug fixed 2026-11-17 |
| Host script (`panel/jsx/kineticap.jsx`) | Written; **never confirmed in AE** |
| 12 built-in styles | Written; none confirmed in AE |
| Save, export, import, delete user styles | Written |
| Preview grid | Not started |
| Capset word markers | Planned, needs a Capset PR |
| Licence keys, signed ZXP | Not started |

Tests: `cd panel && npm test` (75 pass, Node 18+).

## The bug Joe hit on 2026-11-17

Joe installed the panel, ran Capset, and saw Kineticap open with **no styles
listed** and **no button doing anything**.

Cause: `arg()` in `panel/js/main.js` escapes U+2028 and U+2029 for
ExtendScript. The two regex literals held the raw characters instead of the
escape sequence. U+2028 is a line terminator in JavaScript, so the browser
threw "Invalid regular expression: missing /" and the whole of `main.js`
never ran. No styles loaded and no click handlers were wired.

Fixed in the 2026-11-17 commit:

- The regex literals now use the escape sequence.
- `panel/tests/panel.test.js` fails if any panel script fails to parse or
  holds a raw U+2028/U+2029.
- `extensionPath()` and `userPresetDir()` now strip a leftover `file://`
  prefix themselves, in case CSInterface doesn't recognise the OS.
- Apply with no style selected now says so instead of throwing.

Note for future edits: some tools turn a typed escape into the raw
character when writing a file. After touching anything with those
escapes, run the tests.

## Install for testing (Windows, Joe's PC)

1. Set `PlayerDebugMode` (string) to `1` under
   `HKEY_CURRENT_USER\Software\Adobe\CSXS.12`.
2. Copy or symlink `panel/` to
   `%APPDATA%\Adobe\CEP\extensions\design.hazrd.kineticap`.
   A symlink means a `git pull` updates the panel without copying:
   `mklink /D "%APPDATA%\Adobe\CEP\extensions\design.hazrd.kineticap" "<repo>\panel"`
   (Command Prompt as admin).
3. Restart After Effects, open Window > Extensions > Kineticap.
4. DevTools: open `http://localhost:8099` in Chrome while the panel is open.
   The console shows load errors; this is where the 2026-11-17 bug would
   have shown.

## Checking the panel without After Effects

`tools/panel-sim/` loads `panel/index.html` and the scripts in jsdom with
stubbed CEP calls, then prints how many styles listed and what Apply did.

```
cd tools/panel-sim
npm install
SIM_PLATFORM=Win32 node run.js ../../panel
```

Expected: `styles listed: 12`, then an `kineticapApply` call and
"Animated 1 layer with Word Pop."

It catches load and wiring errors only. It does not run ExtendScript.

## First thing to do: confirm the host script in AE

These are the unverified parts, most likely to break first:

1. **Expression Selector match names.** `kineticapAddAnimator` adds
   `ADBE Text Expressible Selector` and sets `ADBE Text Expressible Amount`
   and `ADBE Text Range Type2` (Based On). Each lookup falls back to the
   display name, but check what AE 2026 actually exposes.
2. **Anchor Point Grouping** and Grouping Alignment `[0, -50]` via
   `kineticapSetGrouping`.
3. **Stroke prep** for Highlight Box and Glow Pulse: Source Text gets
   stroke on, width 0, `strokeOverFill` false. Confirm the animator's
   Stroke Width draws behind the fill.
4. **Batches**: layers go in batches of 20 with a 5-minute timeout.
   Try a comp with 100+ Capset layers.

Test order: one Capset layer with Word Pop, then each style, then Apply to
all, then Remove, then reapply (it should replace, not stack).

Report the result in AE terms: which style, what the layer did, and any
error in the panel status line or DevTools console.

## How the engine works (short)

- Each animator holds a static pose. Its Expression Selector's Amount
  expression bakes per-unit start times `S[]` and end times `E[]` and picks
  a curve: enter (power ease or damped-cosine spring), active, after, cut,
  exit.
- Timing: if the layer has exactly one marker per word, those are the word
  starts. Otherwise words are spread by length over 88% of the layer.
  Characters inherit their word's timing at 0.035 s steps.
- Tweaks: speed divides durations, intensity scales the pose away from the
  natural look, overshoot drives springs, accent fills `$accent`.
  `$textColor` is resolved by the host.
- Animators are named `Kineticap__<presetId>__<name>`. Kineticap only
  removes its own; reapplying replaces them.

## Styles

Order in `panel/presets/builtin/index.json`: Word Pop, Active Word,
Highlight Box, Karaoke Fill, Bounce Up, Slam, Flash, Blur Reveal, Rise,
Glow Pulse, Typewriter, Clean Cut.

Known limit: **Highlight Box** is a thick accent stroke behind each word,
so it reads as a rounded blob around the letters, not a crisp rectangle.
A true box needs a shape layer per line, driven by `sourceRectAtTime`.
Ask Joe before building that.

To add a style: add a JSON file in `panel/presets/builtin/`, list it in
`index.json`, run the tests. `library.js` validates the schema; if a style
needs something the schema lacks, extend the schema there, not the host.

User styles save to `USER_DATA/Kineticap/presets/`. Name clashes get
`-2`, `-3`; files are never overwritten.

## Next steps, in order

1. **AE test** of the host script (above) and fixes from it.
2. **Preview grid**: looping preview clips per style rendered from AE,
   plus "Try on my text" with one undo. Joe asked for this.
3. **Capset word markers** (a Capset PR, after Capset PR 59 merges;
   PR 59 is branch `claude/capset-combined-fixes`):
   - Capset's `main.js` strips `caption.words` before calling
     `capsetBuildCaptions`. Send each word's start time in the payload.
   - In `capsetBuildCaptions`, add one layer marker per word, only when
     that count equals the text's whitespace word count. Otherwise add
     none, and Kineticap estimates.
   - Test that rule. Text without spaces (Chinese, Japanese) stays
     estimated.
4. **Licence keys and signed ZXP.**

## Open questions for Joe (defaults in use)

- Price: $24 one-time on Gumroad with a licence key.
- Style names: neutral (Word Pop, Slam, and so on).
- Minimum version: After Effects 2026.

## Where things are

- Repo: https://github.com/HazrdDesign/Kineticap (branch `main`)
- Plan: `docs/2026-11-13-kineticap-plan.md`
- Rules: `CLAUDE.md`
- Capset repo holds the SRT parser this one copied (`panel/js/lib/srt.js`).

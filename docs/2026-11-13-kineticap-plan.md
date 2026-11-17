# Kineticap plan

The full plan, with Joe's notes, is the Claude Doc "Kineticap build plan".
This file is the short version that travels with the code.

## Decisions

- CEP panel and ExtendScript, like Capset. UXP for After Effects is still beta.
- Works on any text layer, not only Capset's. SRT and VTT import builds the layers.
- Static poses plus an Expression Selector per animator, timed per word.
- Styles are JSON. Users tweak speed, intensity, bounce and accent, then save,
  export and import their own.
- Signed ZXP, no installer. $24 one-time on Gumroad with a licence key
  (defaults until Joe says otherwise).
- After Effects 2026 and later. Tested on Windows first.

## Build order

1. Engine, SRT import, tests. **Done.**
2. Panel and the first four styles (Word Pop, Active Word, Karaoke Fill,
   Flash). **Written. A load bug (no styles, buttons dead) was fixed
   2026-11-17; still needs a first full run in After Effects.**
3. The other eight styles: Highlight Box, Slam, Bounce Up, Typewriter,
   Blur Reveal, Glow Pulse, Rise, Clean Cut. **Written.** Highlight Box is a
   thick accent stroke behind the word, so it hugs the letters rather than
   drawing a crisp rectangle; a true box would need a shape layer.
4. Preview grid: looping clips rendered in After Effects, plus "Try on my
   text" with one undo.
5. Marker sync from Capset (optional Capset update to write word markers).
6. Licence keys and the signed ZXP.

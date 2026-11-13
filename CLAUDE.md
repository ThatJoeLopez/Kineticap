# Kineticap: notes for Claude

After Effects CEP panel that animates text layers word by word from presets.

## Layout

- `panel/js/lib/` pure logic, ES5, runs in the panel and under node:
  - `timing.js` per-unit start and end times (markers or estimate)
  - `expression.js` the Expression Selector "Amount" expressions
  - `library.js` preset schema, validation, tweaks, plan(), derive(), merge()
  - `srt.js` SRT/VTT parsing (from Capset)
- `panel/jsx/kineticap.jsx` host script. ExtendScript is ES3: `var` only, no
  forEach/map/filter, no JSON without json2. It builds what the panel plans
  and decides nothing.
- `panel/js/main.js` UI and the evalScript bridge.
- `panel/presets/builtin/*.json` styles, listed in order in `index.json`.

## Rules

- Never keyframe animator properties. Poses are static; the expression
  drives the amount. That is what keeps per-word speech timing possible.
- Kineticap owns only animators named `Kineticap__<presetId>__<name>`.
  Never touch any other animator on a layer.
- Generated expressions must stay ES3 so they run on both expression engines.
- A new style is data, not code. If a style needs code, extend the schema in
  `library.js` and validate it there.
- Saved user styles must never be overwritten silently; clashes get `-2`.
- Run `cd panel && npm test` before every commit.

## Not yet verified in After Effects

The Expression Selector match names (`ADBE Text Expressible Selector`,
`ADBE Text Expressible Amount`, `ADBE Text Range Type2`) and Anchor Point
Grouping are looked up with display-name fallbacks. Test these first.

Stroke styles (Highlight Box, Glow Pulse) turn stroke on in the layer's
Source Text at width 0, behind the fill, so the animator's stroke shows.
Confirm the animator's Stroke Width draws on top of that in AE.

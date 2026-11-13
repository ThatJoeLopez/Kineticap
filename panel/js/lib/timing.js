/**
 * Word and character timing for a caption layer.
 *
 * Every Kineticap animation is driven per unit (word, character or line) by
 * an Expression Selector, and the expression needs to know when each unit
 * starts and ends, in seconds from the layer's in point. This module works
 * that out in the panel, where it is unit-tested, and the host script only
 * writes the result into the expression.
 *
 * Where the times come from, best first:
 *   1. Word markers on the layer, one per word (Capset can write these, and
 *      anyone can add them by hand). Used only when the count matches the
 *      words, because a stray marker would shift every word after it.
 *   2. An estimate: the caption's duration shared out by word length. An SRT
 *      only times whole lines, so this is what imported subtitles get.
 *
 * Pure and dependency-free: runs in the CEP panel and under node for tests.
 */
(function (root) {
  "use strict";

  // Share of the layer's duration the words are spread across. The last word
  // needs time on screen too; spreading across 100% would start it at the
  // very end of the layer, where it would flash and vanish.
  var SPEECH_SPAN = 0.88;

  // Characters per second for typewriter-style reveals inside one word. Fast
  // enough that a word finishes typing well before the next one starts.
  var CHAR_INTERVAL = 0.035;

  /**
   * Split text into words the way After Effects counts them for an animator
   * based on Words: runs of non-whitespace. Line breaks count as whitespace.
   */
  function splitWords(text) {
    var words = String(text || "").split(/\s+/);
    var out = [];
    for (var i = 0; i < words.length; i++) {
      if (words[i].length) out.push(words[i]);
    }
    return out;
  }

  /** Round to the millisecond, so expressions stay short and readable. */
  function ms(value) {
    return Math.round(value * 1000) / 1000;
  }

  /**
   * Start times for each word, in seconds from the layer's in point.
   *
   * @param {string[]} words
   * @param {number} duration layer length in seconds
   * @param {number[]} [markers] marker times, already relative to the in point
   * @returns {{starts: number[], source: "markers"|"estimate"}}
   */
  function wordStarts(words, duration, markers) {
    var n = words.length;
    if (!n) return { starts: [], source: "estimate" };

    if (markers && markers.length === n) {
      var sorted = markers.slice().sort(function (a, b) { return a - b; });
      var fromMarkers = [];
      for (var m = 0; m < n; m++) {
        var t = sorted[m];
        if (t < 0) t = 0;
        if (t > duration) t = duration;
        fromMarkers.push(ms(t));
      }
      return { starts: fromMarkers, source: "markers" };
    }

    // Longer words take longer to say. One extra unit per word stands in for
    // the gap between words, so a run of short words does not bunch up.
    var weights = [];
    var total = 0;
    for (var i = 0; i < n; i++) {
      var w = words[i].replace(/[^\wÀ-￿]/g, "").length + 1;
      if (w < 2) w = 2;
      weights.push(w);
      total += w;
    }
    var span = duration * SPEECH_SPAN;
    var starts = [];
    var cumulative = 0;
    for (var j = 0; j < n; j++) {
      starts.push(ms(span * cumulative / total));
      cumulative += weights[j];
    }
    return { starts: starts, source: "estimate" };
  }

  /**
   * Each word ends when the next begins, and the last when the layer ends.
   * Ending at the next word's start, rather than at the end of the speech,
   * keeps an active-word highlight on screen through the pause between words.
   */
  function wordEnds(starts, duration) {
    var ends = [];
    for (var i = 0; i < starts.length; i++) {
      ends.push(i + 1 < starts.length ? starts[i + 1] : ms(duration));
    }
    return ends;
  }

  /**
   * Timing per animation unit.
   *
   * @param {object} layer {text, duration, markers?}
   * @param {"words"|"characters"|"lines"} unit
   * @param {"speech"|"together"|"cascade"} mode
   *        speech:   each unit at its spoken time
   *        together: every unit at the layer's start
   *        cascade:  a fixed stagger from the start, ignoring speech
   * @param {number} [stagger] seconds between units for cascade
   * @returns {{starts: number[], ends: number[], source: string}}
   */
  function unitTimes(layer, unit, mode, stagger) {
    var duration = Math.max(0, Number(layer.duration) || 0);
    var words = splitWords(layer.text);
    var count;

    if (unit === "lines") {
      count = String(layer.text || "").split(/\r\n|\r|\n/).length;
    } else if (unit === "characters") {
      count = words.join("").length;
    } else {
      count = words.length;
    }

    var starts = [];
    var ends = [];
    var k;

    if (mode === "together" || unit === "lines" && mode !== "cascade") {
      for (k = 0; k < count; k++) { starts.push(0); ends.push(ms(duration)); }
      return { starts: starts, ends: ends, source: "together" };
    }

    if (mode === "cascade") {
      var step = stagger > 0 ? stagger : 0.05;
      for (k = 0; k < count; k++) {
        starts.push(ms(Math.min(k * step, duration)));
        ends.push(ms(duration));
      }
      return { starts: starts, ends: ends, source: "cascade" };
    }

    var timed = wordStarts(words, duration, layer.markers);
    var wEnds = wordEnds(timed.starts, duration);

    if (unit !== "characters") {
      return { starts: timed.starts, ends: wEnds, source: timed.source };
    }

    // Characters inherit their word's time, typed out across the word.
    for (var w = 0; w < words.length; w++) {
      var len = words[w].length;
      var room = wEnds[w] - timed.starts[w];
      var interval = Math.min(CHAR_INTERVAL, len > 0 ? room / len : 0);
      for (var c = 0; c < len; c++) {
        starts.push(ms(timed.starts[w] + c * interval));
        ends.push(wEnds[w]);
      }
    }
    return { starts: starts, ends: ends, source: timed.source };
  }

  var api = {
    splitWords: splitWords,
    wordStarts: wordStarts,
    wordEnds: wordEnds,
    unitTimes: unitTimes,
    SPEECH_SPAN: SPEECH_SPAN
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.KineticapTiming = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);

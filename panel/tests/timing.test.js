const test = require("node:test");
const assert = require("node:assert");
const timing = require("../js/lib/timing.js");

test("splits words on any whitespace, line breaks included", () => {
  assert.deepStrictEqual(timing.splitWords("  one two\rthree\nfour  "), ["one", "two", "three", "four"]);
  assert.deepStrictEqual(timing.splitWords(""), []);
});

test("uses markers when there is exactly one per word", () => {
  const r = timing.wordStarts(["a", "b", "c"], 3, [2.0, 0.5, 1.1]);
  assert.strictEqual(r.source, "markers");
  assert.deepStrictEqual(r.starts, [0.5, 1.1, 2.0]);
});

test("ignores markers when the count doesn't match the words", () => {
  const r = timing.wordStarts(["a", "b", "c"], 3, [0.5, 1.1]);
  assert.strictEqual(r.source, "estimate");
});

test("estimates start at zero, rise, and stay inside the speech span", () => {
  const words = timing.splitWords("this is a fairly long caption to test");
  const r = timing.wordStarts(words, 4, []);
  assert.strictEqual(r.starts[0], 0);
  for (let i = 1; i < r.starts.length; i++) assert.ok(r.starts[i] > r.starts[i - 1]);
  assert.ok(r.starts[r.starts.length - 1] < 4 * timing.SPEECH_SPAN);
});

test("longer words get more time", () => {
  const r = timing.wordStarts(["a", "extraordinarily", "b"], 3, []);
  const gap1 = r.starts[1] - r.starts[0];
  const gap2 = r.starts[2] - r.starts[1];
  assert.ok(gap2 > gap1);
});

test("each word ends where the next begins, the last at the layer end", () => {
  assert.deepStrictEqual(timing.wordEnds([0, 0.4, 0.9], 2), [0.4, 0.9, 2]);
});

test("together puts every unit at the start", () => {
  const r = timing.unitTimes({ text: "one two three", duration: 2 }, "words", "together");
  assert.deepStrictEqual(r.starts, [0, 0, 0]);
  assert.deepStrictEqual(r.ends, [2, 2, 2]);
});

test("lines default to together, and count line breaks", () => {
  const r = timing.unitTimes({ text: "line one\rline two", duration: 2 }, "lines", "speech");
  assert.strictEqual(r.source, "together");
  assert.strictEqual(r.starts.length, 2);
});

test("cascade steps by the stagger", () => {
  const r = timing.unitTimes({ text: "a b c d", duration: 2 }, "words", "cascade", 0.1);
  assert.deepStrictEqual(r.starts, [0, 0.1, 0.2, 0.3]);
});

test("characters count non-whitespace only and follow their word", () => {
  const layer = { text: "hi there", duration: 2, markers: [0, 1] };
  const r = timing.unitTimes(layer, "characters", "speech");
  assert.strictEqual(r.starts.length, 7);
  assert.strictEqual(r.starts[0], 0);
  assert.strictEqual(r.starts[2], 1); // "t" starts with "there"
  assert.ok(r.starts[3] > r.starts[2]);
  assert.ok(r.starts[6] < 2);
});

test("a zero-length layer doesn't break", () => {
  const r = timing.unitTimes({ text: "one two", duration: 0 }, "words", "speech");
  assert.deepStrictEqual(r.starts, [0, 0]);
});

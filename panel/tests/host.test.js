// The host script only runs inside After Effects, so this checks what can be
// checked outside it: that it parses, and that it keeps to ES3.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "..", "jsx", "kineticap.jsx"), "utf8");
const code = source.replace(/^#include.*$/m, "");

test("the host script parses", () => {
  assert.doesNotThrow(() => new Function(code));
});

test("the host script keeps to ExtendScript's ES3", () => {
  const noComments = code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(noComments, /\b(let|const|class)\s/);
  assert.doesNotMatch(noComments, /=>/);
  assert.doesNotMatch(noComments, /`/);
  assert.doesNotMatch(noComments, /\.(forEach|map|filter|reduce|indexOf\(\s*\w+\s*,)|Object\.keys/);
});

test("the panel calls only functions the host defines", () => {
  const main = fs.readFileSync(path.join(__dirname, "..", "js", "main.js"), "utf8");
  const called = [...main.matchAll(/host\("(\w+)"/g)].map((m) => m[1]);
  assert.ok(called.length >= 4);
  for (const fn of called) assert.match(code, new RegExp("function " + fn + "\\("), fn);
});

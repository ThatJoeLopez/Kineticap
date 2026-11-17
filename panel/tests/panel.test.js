// Every panel script must parse, and none may hold a raw U+2028/U+2029.
// A raw line separator inside a regex literal broke main.js once: the panel
// opened with no styles listed and the buttons did nothing.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const scripts = [];
(function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walk(full);
    else if (/\.(js|jsx)$/.test(name)) scripts.push(full);
  }
})(path.join(root, "js"));
scripts.push(path.join(root, "jsx", "kineticap.jsx"));

for (const file of scripts) {
  const rel = path.relative(root, file);
  test(rel + " has no raw line or paragraph separators", () => {
    const src = fs.readFileSync(file, "utf8");
    assert.ok(!/[\u2028\u2029]/.test(src), "write them as \\u2028 / \\u2029 escapes");
  });
  if (file.endsWith(".js")) {
    test(rel + " parses", () => {
      assert.doesNotThrow(() => new Function(fs.readFileSync(file, "utf8")));
    });
  }
}

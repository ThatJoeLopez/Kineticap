const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const L = require("../js/lib/library.js");
const X = require("../js/lib/expression.js");

const dir = path.join(__dirname, "..", "presets", "builtin");
const index = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8"));
const builtins = index.files.map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));
const byId = Object.fromEntries(builtins.map((p) => [p.id, p]));

test("the index lists every preset file and nothing else", () => {
  const onDisk = fs.readdirSync(dir).filter((f) => f.endsWith(".json") && f !== "index.json").sort();
  assert.deepStrictEqual([...index.files].sort(), onDisk);
});

test("every built-in validates, with an id matching its file name", () => {
  index.files.forEach((file, i) => {
    assert.deepStrictEqual(L.validate(builtins[i]), [], file);
    assert.strictEqual(builtins[i].id + ".json", file);
  });
});

test("built-in ids are unique", () => {
  assert.strictEqual(new Set(builtins.map((p) => p.id)).size, builtins.length);
});

test("validate catches the usual mistakes", () => {
  const broken = JSON.parse(JSON.stringify(byId["word-pop"]));
  broken.id = "Bad Id";
  broken.animators[0].unit = "paragraphs";
  broken.animators[1].properties[0] = { type: "opacity", value: "zero" };
  broken.params.speed = 9;
  const errors = L.validate(broken).join(" | ");
  assert.match(errors, /id must/);
  assert.match(errors, /unknown unit/);
  assert.match(errors, /opacity needs a number/);
  assert.match(errors, /speed must be between/);
  assert.deepStrictEqual(L.validate(null), ["Not a preset."]);
});

const layer = { text: "the quick brown fox", duration: 2, markers: [] };

test("plan names animators with the prefix and the preset id", () => {
  const p = L.plan(byId["word-pop"], layer);
  assert.deepStrictEqual(p.animators.map((a) => a.name), ["Kineticap__word-pop__pop", "Kineticap__word-pop__fade"]);
  assert.strictEqual(p.timingSource, "estimate");
  assert.strictEqual(p.grouping, "words");
});

test("intensity scales a pose toward the natural look", () => {
  const half = L.plan(byId["word-pop"], layer, { intensity: 0.5 });
  assert.deepStrictEqual(half.animators[0].properties[0].value, [62.5, 62.5]);
  const none = L.plan(byId["word-pop"], layer, { intensity: 0 });
  assert.deepStrictEqual(none.animators[0].properties[0].value, [100, 100]);
});

test("accent colours resolve to RGBA, text colour is left to the host", () => {
  const p = L.plan(byId["active-word"], layer, { accent: "#FF0000" });
  const fill = p.animators[1].properties.find((q) => q.type === "fillColor");
  assert.deepStrictEqual(fill.value, [1, 0, 0, 1]);
  const custom = JSON.parse(JSON.stringify(byId["active-word"]));
  custom.animators[1].properties[0].value = "$textColor";
  const p2 = L.plan(custom, layer);
  assert.strictEqual(p2.animators[1].properties[0].value, "$textColor");
});

test("speed shortens the curve", () => {
  const ctx = (expr, t) => X.evaluate(expr, { textIndex: 1, textTotal: 4, time: t, thisLayer: { inPoint: 0, outPoint: 2 } });
  const slow = L.plan(byId["word-pop"], layer, { speed: 1 }).animators[1].expression;
  const fast = L.plan(byId["word-pop"], layer, { speed: 2 }).animators[1].expression;
  assert.ok(ctx(fast, 0.04) < ctx(slow, 0.04));
});

test("markers drive timing when there is one per word", () => {
  const p = L.plan(byId["word-pop"], { text: "a b c", duration: 2, markers: [0, 0.5, 1] });
  assert.strictEqual(p.timingSource, "markers");
  assert.match(p.animators[0].expression, /var S=\[0,0.5,1\];/);
});

test("every built-in plans and evaluates to finite numbers across the layer", () => {
  for (const preset of builtins) {
    const p = L.plan(preset, layer);
    for (const an of p.animators) {
      for (let t = 0; t <= 2; t += 0.1) {
        for (let i = 1; i <= 4; i++) {
          const v = X.evaluate(an.expression, { textIndex: i, textTotal: 4, time: t, thisLayer: { inPoint: 0, outPoint: 2 } });
          assert.ok(Number.isFinite(v), preset.id + " " + an.name + " gave " + v);
        }
      }
    }
  }
});

test("derive bakes tweaks into a new, valid user preset", () => {
  const mine = L.derive(byId["word-pop"], { speed: 1.5, overshoot: 0.4 }, "My Pop!");
  assert.strictEqual(mine.id, "my-pop");
  assert.strictEqual(mine.basedOn, "word-pop");
  assert.strictEqual(mine.user, true);
  assert.strictEqual(mine.params.speed, 1.5);
  assert.strictEqual(mine.params.overshoot, 0.4);
  assert.deepStrictEqual(L.validate(mine), []);
  assert.strictEqual(byId["word-pop"].params.speed, 1, "the original is untouched");
});

test("tweaks are clamped to their limits", () => {
  const p = L.resolveParams(byId["word-pop"], { speed: 50, intensity: -3, accent: "red" });
  assert.strictEqual(p.speed, 3);
  assert.strictEqual(p.intensity, 0);
  assert.strictEqual(p.accent, "#FFD43B");
});

test("a user preset never replaces a built-in", () => {
  const clash = L.derive(byId["word-pop"], {}, "Word Pop");
  const merged = L.merge(builtins, [clash, { schema: 1, id: "broken" }]);
  assert.strictEqual(merged.filter((p) => p.id === "word-pop").length, 1);
  assert.ok(merged.find((p) => p.id === "word-pop-2" && p.user));
  assert.ok(!merged.find((p) => p.id === "broken"));
});

test("slug always makes a valid id", () => {
  assert.strictEqual(L.slug("  Hello, World! "), "hello-world");
  assert.match(L.slug("!!!"), /^[a-z0-9][a-z0-9-]*$/);
  assert.ok(L.slug("x".repeat(80)).length <= 48);
});

test("twelve built-in styles ship", () => {
  assert.strictEqual(builtins.length, 12);
});

test("the panel only offers tweaks that do something", () => {
  assert.deepStrictEqual(L.usedParams(byId["typewriter"]), { speed: false, intensity: false, overshoot: false, accent: false });
  assert.deepStrictEqual(L.usedParams(byId["clean-cut"]), { speed: false, intensity: false, overshoot: false, accent: false });
  assert.deepStrictEqual(L.usedParams(byId["word-pop"]), { speed: true, intensity: true, overshoot: true, accent: false });
  assert.strictEqual(L.usedParams(byId["highlight-box"]).accent, true);
  assert.strictEqual(L.usedParams(byId["bounce-up"]).overshoot, true);
});

test("stroke styles ask the host to turn stroke on", () => {
  assert.strictEqual(L.plan(byId["highlight-box"], layer).needsStroke, true);
  assert.strictEqual(L.plan(byId["glow-pulse"], layer).needsStroke, true);
  assert.strictEqual(L.plan(byId["word-pop"], layer).needsStroke, false);
});

test("speech-timed styles move later words later", () => {
  const ctx = (expr, i, t) => X.evaluate(expr, { textIndex: i, textTotal: 4, time: t, thisLayer: { inPoint: 0, outPoint: 2 } });
  const timed = { text: "one two three four", duration: 2, markers: [0, 0.5, 1, 1.5] };
  for (const preset of builtins) {
    const p = L.plan(preset, timed);
    const spoken = preset.animators.findIndex((an) => (an.timing || preset.timing || "speech") === "speech" && an.unit === "words");
    if (spoken < 0) continue;
    const expr = p.animators[spoken].expression;
    // At 0.75s word 2 has been spoken and word 4 hasn't: their amounts differ.
    assert.notStrictEqual(ctx(expr, 2, 0.75), ctx(expr, 4, 0.75), preset.id);
  }
});

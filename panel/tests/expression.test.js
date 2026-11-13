const test = require("node:test");
const assert = require("node:assert");
const X = require("../js/lib/expression.js");

const layer = { inPoint: 10, outPoint: 13 };

function at(expr, index, t) {
  return X.evaluate(expr, { textIndex: index, textTotal: 3, time: layer.inPoint + t, thisLayer: layer });
}

const times = { starts: [0, 1, 2], ends: [1, 2, 3] };

test("an eased enter holds the pose until spoken, then lands on zero", () => {
  const e = X.amountExpression({ type: "enter", duration: 0.3 }, times);
  assert.strictEqual(at(e, 2, 0.5), 100);   // word 2 not yet spoken
  assert.ok(at(e, 2, 1.1) < 100 && at(e, 2, 1.1) > 0);
  assert.strictEqual(at(e, 2, 1.3), 0);
  assert.strictEqual(at(e, 2, 2.5), 0);
});

test("a spring overshoots by roughly the asked amount, then settles", () => {
  const e = X.amountExpression({ type: "enter", duration: 0.5, bounces: 2, overshoot: 0.2 }, times);
  let min = 0;
  for (let t = 0; t <= 0.5; t += 0.005) min = Math.min(min, at(e, 1, t));
  assert.ok(min < -15 && min > -25, "first swing was " + min);
  // The constants are rounded to 4 places, so "zero" is within a hair.
  assert.ok(Math.abs(at(e, 1, 0.5)) < 0.01);
  assert.ok(Math.abs(at(e, 1, 0.8)) < 0.01);
});

test("delay pushes the move later", () => {
  const e = X.amountExpression({ type: "enter", duration: 0.2, delay: 0.1 }, times);
  assert.strictEqual(at(e, 1, 0.05), 100);
  assert.strictEqual(at(e, 1, 0.31), 0);
});

test("active is on only while the unit is spoken", () => {
  const e = X.amountExpression({ type: "active", ramp: 0.05 }, times);
  assert.strictEqual(at(e, 2, 0.5), 0);
  assert.strictEqual(at(e, 2, 1.5), 100);
  assert.strictEqual(at(e, 2, 2.5), 0);
});

test("after stays on once spoken", () => {
  const e = X.amountExpression({ type: "after", ramp: 0.05 }, times);
  assert.strictEqual(at(e, 3, 1), 0);
  assert.strictEqual(at(e, 3, 2.9), 100);
});

test("cut switches on the frame", () => {
  const e = X.amountExpression({ type: "cut" }, times);
  assert.strictEqual(at(e, 2, 0.99), 100);
  assert.strictEqual(at(e, 2, 1), 0);
});

test("exit returns to the pose at the end of the layer", () => {
  const e = X.amountExpression({ type: "exit", duration: 0.2 }, times);
  assert.strictEqual(at(e, 1, 2), 0);
  assert.strictEqual(at(e, 1, 3), 100);
});

test("text indexes past the array clamp to the last entry", () => {
  const e = X.amountExpression({ type: "cut" }, times);
  assert.strictEqual(at(e, 9, 2.5), 0);
  assert.strictEqual(at(e, 0, -1), 100);
});

test("expressions use nothing outside ES3", () => {
  const e = X.amountExpression({ type: "enter", duration: 0.3, bounces: 2, overshoot: 0.2 }, times, "Test");
  assert.doesNotMatch(e, /\b(let|const)\b|=>|`/);
  assert.match(e, /^\/\/ Test/);
});

test("unknown curves are refused", () => {
  assert.throws(() => X.curveBody({ type: "wiggle" }), /Unknown curve/);
});

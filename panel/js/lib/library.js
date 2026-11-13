/**
 * The preset library: validating definitions, applying a user's tweaks, and
 * turning a preset plus a caption layer into the exact animators to build.
 *
 * A preset is data, one small JSON file. Built-ins ship in presets/builtin/;
 * presets a user tweaks and saves live in their user data folder in the same
 * format. Adding a preset never means changing code.
 *
 * Shape of a preset (schema 1):
 *
 *   id, name, description, tags[]
 *   timing      "speech" | "together" | "cascade"   (default "speech")
 *   stagger     seconds between units, for "cascade"
 *   params      which tweaks the panel offers, with their values:
 *                 speed      0.25..3, 1 = as designed (higher is faster)
 *                 intensity  0..1.5, 1 = as designed (how far the pose is
 *                            from the natural look)
 *                 overshoot  0..0.6, the spring's first swing past the
 *                            natural look, as a share of the travel
 *                 accent     "#RRGGBB", used wherever a value says "$accent"
 *   animators[] each:
 *     name        short id, unique in the preset
 *     unit        "words" | "characters" | "lines"
 *     curve       see expression.js: enter | active | after | cut | exit.
 *                 "spring": true lets the overshoot tweak drive it.
 *     properties  [{type, value}] the pose. type is one of PROPERTY_TYPES.
 *                 Colours are "#RRGGBB", "$accent" or "$textColor".
 *
 * Pure and dependency-free: runs in the CEP panel and under node for tests.
 */
(function (root) {
  "use strict";

  var Timing = root.KineticapTiming ||
    (typeof require === "function" ? require("./timing.js") : null);
  var Expression = root.KineticapExpression ||
    (typeof require === "function" ? require("./expression.js") : null);

  var SCHEMA = 1;
  var PREFIX = "Kineticap__";

  // The value each property has when the text is untouched. Intensity scales
  // the pose's distance from these.
  var NATURAL = {
    scale: [100, 100],
    position: [0, 0],
    rotation: 0,
    opacity: 100,
    blur: [0, 0],
    tracking: 0,
    skew: 0,
    fillColor: null,
    strokeColor: null,
    strokeWidth: 0
  };

  var PROPERTY_TYPES = [];
  for (var key in NATURAL) {
    if (Object.prototype.hasOwnProperty.call(NATURAL, key)) PROPERTY_TYPES.push(key);
  }

  var UNITS = { words: true, characters: true, lines: true };
  var TIMINGS = { speech: true, together: true, cascade: true };
  var CURVES = { enter: true, active: true, after: true, cut: true, exit: true };

  var PARAM_LIMITS = {
    speed: [0.25, 3],
    intensity: [0, 1.5],
    overshoot: [0, 0.6]
  };

  function isColour(value) {
    return value === "$accent" || value === "$textColor" ||
      (typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value));
  }

  function isColourType(type) {
    return type === "fillColor" || type === "strokeColor";
  }

  /**
   * Check a definition. Returns a list of problems; empty means usable.
   * Saved and imported presets go through this, so a hand-edited or
   * half-written file is refused with a reason instead of half applying.
   */
  function validate(preset) {
    var errors = [];
    if (!preset || typeof preset !== "object") return ["Not a preset."];
    if (preset.schema !== SCHEMA) errors.push("Unsupported schema: " + preset.schema);
    if (!preset.id || !/^[a-z0-9][a-z0-9-]{0,47}$/.test(preset.id)) {
      errors.push("id must be lower-case letters, digits and dashes.");
    }
    if (!preset.name || typeof preset.name !== "string") errors.push("name is required.");
    if (preset.timing && !TIMINGS[preset.timing]) errors.push("Unknown timing: " + preset.timing);

    var params = preset.params || {};
    for (var p in PARAM_LIMITS) {
      if (params[p] === undefined) continue;
      var v = Number(params[p]);
      if (!isFinite(v) || v < PARAM_LIMITS[p][0] || v > PARAM_LIMITS[p][1]) {
        errors.push(p + " must be between " + PARAM_LIMITS[p][0] + " and " + PARAM_LIMITS[p][1] + ".");
      }
    }
    if (params.accent !== undefined && !/^#[0-9a-fA-F]{6}$/.test(params.accent)) {
      errors.push("accent must be a colour like #FFD43B.");
    }

    var animators = preset.animators;
    if (!animators || !animators.length) {
      errors.push("At least one animator is required.");
      return errors;
    }
    var seen = {};
    for (var a = 0; a < animators.length; a++) {
      var an = animators[a];
      var where = "animator " + (a + 1);
      if (!an.name || !/^[a-z0-9-]+$/.test(an.name)) errors.push(where + ": name must be lower-case letters, digits and dashes.");
      if (seen[an.name]) errors.push(where + ": duplicate name " + an.name);
      seen[an.name] = true;
      if (!UNITS[an.unit]) errors.push(where + ": unknown unit " + an.unit);
      if (!an.curve || !CURVES[an.curve.type]) errors.push(where + ": unknown curve.");
      if (!an.properties || !an.properties.length) {
        errors.push(where + ": needs at least one property.");
        continue;
      }
      for (var q = 0; q < an.properties.length; q++) {
        var prop = an.properties[q];
        if (PROPERTY_TYPES.indexOf(prop.type) < 0) {
          errors.push(where + ": unknown property " + prop.type);
        } else if (isColourType(prop.type)) {
          if (!isColour(prop.value)) errors.push(where + ": " + prop.type + " needs a colour.");
        } else if (!isNumeric(prop.value)) {
          errors.push(where + ": " + prop.type + " needs a number or [x, y].");
        }
      }
    }
    return errors;
  }

  function isNumeric(value) {
    if (typeof value === "number") return isFinite(value);
    if (value instanceof Array) {
      for (var i = 0; i < value.length; i++) {
        if (typeof value[i] !== "number" || !isFinite(value[i])) return false;
      }
      return value.length >= 1 && value.length <= 3;
    }
    return false;
  }

  function clamp(value, limits) {
    return Math.max(limits[0], Math.min(limits[1], value));
  }

  /** The preset's params with defaults filled and overrides applied. */
  function resolveParams(preset, overrides) {
    var base = preset.params || {};
    var out = {
      speed: base.speed !== undefined ? Number(base.speed) : 1,
      intensity: base.intensity !== undefined ? Number(base.intensity) : 1,
      overshoot: base.overshoot !== undefined ? Number(base.overshoot) : 0,
      accent: base.accent || "#FFD43B"
    };
    overrides = overrides || {};
    for (var p in PARAM_LIMITS) {
      if (overrides[p] !== undefined && isFinite(Number(overrides[p]))) {
        out[p] = clamp(Number(overrides[p]), PARAM_LIMITS[p]);
      }
    }
    if (overrides.accent && /^#[0-9a-fA-F]{6}$/.test(overrides.accent)) {
      out.accent = overrides.accent;
    }
    return out;
  }

  function hexToRgba(hex) {
    var h = hex.replace("#", "");
    return [
      parseInt(h.substr(0, 2), 16) / 255,
      parseInt(h.substr(2, 2), 16) / 255,
      parseInt(h.substr(4, 2), 16) / 255,
      1
    ];
  }

  /** Scale a pose's distance from the natural look by `intensity`. */
  function intensify(type, value, intensity) {
    var natural = NATURAL[type];
    if (natural === null || natural === undefined || intensity === 1) return value;
    if (value instanceof Array) {
      var out = [];
      for (var i = 0; i < value.length; i++) {
        var n = natural instanceof Array ? (natural[i] !== undefined ? natural[i] : natural[0]) : natural;
        out.push(n + (value[i] - n) * intensity);
      }
      return out;
    }
    var nn = natural instanceof Array ? natural[0] : natural;
    return nn + (value - nn) * intensity;
  }

  function resolveValue(prop, params) {
    if (isColourType(prop.type)) {
      if (prop.value === "$textColor") return "$textColor";   // host resolves
      if (prop.value === "$accent") return hexToRgba(params.accent);
      return hexToRgba(prop.value);
    }
    return intensify(prop.type, prop.value, params.intensity);
  }

  function resolveCurve(curve, params) {
    var out = {};
    for (var c in curve) {
      if (Object.prototype.hasOwnProperty.call(curve, c)) out[c] = curve[c];
    }
    var speed = params.speed > 0 ? params.speed : 1;
    if (out.duration !== undefined) out.duration = Number(out.duration) / speed;
    if (out.ramp !== undefined) out.ramp = Number(out.ramp) / speed;
    if (out.delay !== undefined) out.delay = Number(out.delay) / speed;
    if (curve.spring) {
      out.overshoot = params.overshoot;
      if (!(out.bounces > 0)) out.bounces = 2;
    }
    return out;
  }

  /**
   * Everything the host needs to animate one layer with one preset.
   *
   * @param {object} preset
   * @param {object} layer {text, duration, markers?} with markers relative
   *                       to the in point
   * @param {object} [overrides] the panel's tweaks: speed, intensity, ...
   * @returns {{animators: Array, timingSource: string}}
   */
  function plan(preset, layer, overrides) {
    var problems = validate(preset);
    if (problems.length) throw new Error(preset.name + ": " + problems[0]);

    var params = resolveParams(preset, overrides);
    var timing = preset.timing || "speech";
    var stagger = preset.stagger !== undefined ? Number(preset.stagger) / params.speed : 0.05;
    var animators = [];
    var source = "together";

    for (var a = 0; a < preset.animators.length; a++) {
      var an = preset.animators[a];
      var times = Timing.unitTimes(layer, an.unit, an.timing || timing, stagger);
      if (times.source === "markers" || times.source === "estimate") source = times.source;
      var properties = [];
      for (var q = 0; q < an.properties.length; q++) {
        properties.push({
          type: an.properties[q].type,
          value: resolveValue(an.properties[q], params)
        });
      }
      animators.push({
        name: PREFIX + preset.id + "__" + an.name,
        unit: an.unit,
        properties: properties,
        expression: Expression.amountExpression(
          resolveCurve(an.curve, params), times, preset.name + " / " + an.name
        )
      });
    }
    return {
      animators: animators,
      timingSource: source,
      grouping: grouping(preset),
      needsStroke: needsStroke(preset)
    };
  }

  // Properties whose distance from the natural look `intensity` scales.
  // Opacity is left out on purpose: half-visible words before they are
  // spoken read as a mistake, not a softer style.
  var SHAPED = { scale: true, position: true, rotation: true, blur: true,
    tracking: true, skew: true, strokeWidth: true };

  /**
   * Which tweaks mean anything for this preset, so the panel only offers
   * those. A Typewriter has no curve to speed up and no pose to soften.
   */
  function usedParams(preset) {
    var used = { speed: preset.timing === "cascade", intensity: false, overshoot: false, accent: false };
    for (var a = 0; a < preset.animators.length; a++) {
      var an = preset.animators[a];
      var c = an.curve || {};
      if (c.type !== "cut") used.speed = true;
      if (c.spring) used.overshoot = true;
      if (an.timing === "cascade") used.speed = true;
      for (var q = 0; q < an.properties.length; q++) {
        var prop = an.properties[q];
        if (prop.value === "$accent") used.accent = true;
        if (SHAPED[prop.type]) used.intensity = true;
      }
    }
    return used;
  }

  /**
   * Whether the preset animates a stroke. A text animator's stroke only
   * shows on text that has stroke turned on, so the host turns it on (at
   * width 0, behind the fill) before building the animators.
   */
  function needsStroke(preset) {
    for (var a = 0; a < preset.animators.length; a++) {
      var props = preset.animators[a].properties;
      for (var q = 0; q < props.length; q++) {
        if (props[q].type === "strokeColor" || props[q].type === "strokeWidth") return true;
      }
    }
    return false;
  }

  /**
   * Which unit scale and rotation pivot around (the layer's Anchor Point
   * Grouping): the unit of the first animator that scales or rotates, so a
   * word pop grows from each word's centre rather than from each letter.
   */
  function grouping(preset) {
    for (var a = 0; a < preset.animators.length; a++) {
      var props = preset.animators[a].properties;
      for (var q = 0; q < props.length; q++) {
        if (props[q].type === "scale" || props[q].type === "rotation") {
          return preset.animators[a].unit;
        }
      }
    }
    return null;
  }

  /**
   * A tweaked copy of a preset, ready to save as the user's own: same
   * animators, the tweaks baked in as its params, and a new id and name.
   */
  function derive(preset, overrides, name) {
    var params = resolveParams(preset, overrides);
    var copy = JSON.parse(JSON.stringify(preset));
    copy.name = String(name || (preset.name + " (custom)")).slice(0, 48);
    copy.id = slug(copy.name);
    copy.basedOn = preset.id;
    copy.user = true;
    copy.params = {
      speed: params.speed,
      intensity: params.intensity,
      overshoot: params.overshoot,
      accent: params.accent
    };
    return copy;
  }

  function slug(name) {
    var s = String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    if (!s || !/^[a-z0-9]/.test(s)) s = "preset-" + s;
    return s.slice(0, 48).replace(/-+$/, "");
  }

  /**
   * Merge built-ins with the user's own. A user preset never replaces a
   * built-in of the same id: it is renamed, so updating the plugin cannot
   * overwrite someone's work and their work cannot hide a built-in.
   */
  function merge(builtins, users) {
    var out = [];
    var ids = {};
    var i;
    for (i = 0; i < builtins.length; i++) {
      out.push(builtins[i]);
      ids[builtins[i].id] = true;
    }
    for (i = 0; i < (users || []).length; i++) {
      var u = users[i];
      if (validate(u).length) continue;
      var id = u.id;
      var n = 2;
      while (ids[id]) { id = (u.id + "-" + n).slice(0, 48); n++; }
      if (id !== u.id) {
        u = JSON.parse(JSON.stringify(u));
        u.id = id;
      }
      u.user = true;
      ids[id] = true;
      out.push(u);
    }
    return out;
  }

  var api = {
    SCHEMA: SCHEMA,
    PREFIX: PREFIX,
    PROPERTY_TYPES: PROPERTY_TYPES,
    PARAM_LIMITS: PARAM_LIMITS,
    validate: validate,
    resolveParams: resolveParams,
    plan: plan,
    usedParams: usedParams,
    needsStroke: needsStroke,
    derive: derive,
    merge: merge,
    slug: slug,
    hexToRgba: hexToRgba
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.KineticapLibrary = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);

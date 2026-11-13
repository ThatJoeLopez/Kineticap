/*
 * Kineticap — After Effects host script.
 *
 * ExtendScript is ES3: no JSON, no let/const, no arrow functions, no
 * Array.prototype.forEach/map/filter. Everything here is plain var and
 * indexed for-loops on purpose. json2.jsx supplies JSON.
 *
 * Nothing is decided here. The panel (js/lib/library.js, unit-tested) works
 * out every animator, pose value and expression; this file only reads the
 * layers it is pointed at and builds what it is handed.
 *
 * STATUS: NOT yet run inside After Effects. Match names follow the scripting
 * reference; the Expression Selector's are looked up by match name AND by
 * display name, because they are the least documented.
 */

#include "json2.jsx"

var KINETICAP_PREFIX = "Kineticap__";
// Written into the comment of every layer Kineticap creates (SRT import).
var KINETICAP_TAG = "Kineticap caption";
// Capset's own tag, so "all captions" finds Capset's layers too.
var CAPSET_TAG = "Capset caption";
// Where an imported caption sits vertically, as a share of comp height.
// Matches Capset, so captions from either land in the same place.
var KINETICAP_BASELINE = 0.85;

var KINETICAP_PROPERTY_MATCH = {
    position: "ADBE Text Position 3D",
    scale: "ADBE Text Scale 3D",
    rotation: "ADBE Text Rotation",
    opacity: "ADBE Text Opacity",
    blur: "ADBE Text Blur",
    tracking: "ADBE Text Tracking Amount",
    skew: "ADBE Text Skew",
    fillColor: "ADBE Text Fill Color",
    strokeColor: "ADBE Text Stroke Color",
    strokeWidth: "ADBE Text Stroke Width"
};

// Expression Selector "Based On" values, the same as the Range Selector's.
var KINETICAP_BASED_ON = { characters: 2, words: 3, lines: 4 };
// Anchor Point Grouping: Character 1, Word 2, Line 3, All 4.
var KINETICAP_GROUPING = { characters: 1, words: 2, lines: 3 };

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function kineticapOk(data) {
    return JSON.stringify({ ok: true, data: data === undefined ? null : data });
}

function kineticapErr(message) {
    return JSON.stringify({ ok: false, error: String(message) });
}

function kineticapActiveComp() {
    var item = app.project ? app.project.activeItem : null;
    if (!item || !(item instanceof CompItem)) {
        throw new Error("Open a composition first.");
    }
    return item;
}

function kineticapIsText(layer) {
    return layer instanceof TextLayer;
}

function kineticapIsCaption(layer) {
    var c = "";
    try { c = layer.comment || ""; } catch (e) {}
    return c.indexOf(KINETICAP_TAG) === 0 || c.indexOf(CAPSET_TAG) === 0;
}

/**
 * A child property by match name, falling back to its display name. The
 * Expression Selector's children are the least documented part of the text
 * animator, and a wrong guess at one name should cost that one setting, not
 * the whole animation.
 */
function kineticapChild(group, matchName, displayName) {
    var found = null;
    try { found = group.property(matchName); } catch (e) {}
    if (!found && displayName) {
        try { found = group.property(displayName); } catch (e2) {}
    }
    if (!found && displayName) {
        for (var i = 1; i <= group.numProperties; i++) {
            var p = group.property(i);
            if (p && p.name === displayName) { found = p; break; }
        }
    }
    return found;
}

function kineticapTextColour(layer) {
    try {
        var c = layer.property("Source Text").value.fillColor;
        if (c && c.length >= 3) return [c[0], c[1], c[2], 1];
    } catch (e) {}
    return [1, 1, 1, 1];
}

/** Pad a pose value to the dimensions the property wants. */
function kineticapValue(type, value, layer) {
    if (value === "$textColor") return kineticapTextColour(layer);
    if (type === "scale" || type === "position") {
        if (value instanceof Array) {
            var z = type === "scale" ? 100 : 0;
            return [value[0], value.length > 1 ? value[1] : value[0], value.length > 2 ? value[2] : z];
        }
        return type === "scale" ? [value, value, 100] : [value, 0, 0];
    }
    if (type === "blur") {
        if (value instanceof Array) return [value[0], value.length > 1 ? value[1] : value[0]];
        return [value, value];
    }
    if (type === "fillColor" || type === "strokeColor") {
        return [value[0], value[1], value[2], value.length > 3 ? value[3] : 1];
    }
    return value;
}

function kineticapAnimators(layer) {
    return layer.property("ADBE Text Properties").property("ADBE Text Animators");
}

function kineticapRemoveAnimators(layer) {
    var animators = kineticapAnimators(layer);
    var removed = 0;
    // Backwards: removing shifts the indices of everything after it.
    for (var i = animators.numProperties; i >= 1; i--) {
        var a = animators.property(i);
        if (a && a.name.indexOf(KINETICAP_PREFIX) === 0) {
            a.remove();
            removed++;
        }
    }
    return removed;
}

/**
 * Build one animator: a fixed pose and an Expression Selector whose Amount
 * expression says, per unit and per frame, how much of the pose applies.
 *
 * Adding a property can invalidate references taken before it in
 * ExtendScript, so the animator is looked up again by index after every
 * addProperty rather than held across them.
 */
function kineticapAddAnimator(layer, spec) {
    var animators = kineticapAnimators(layer);
    animators.addProperty("ADBE Text Animator");
    var index = animators.numProperties;
    var animator = animators.property(index);
    animator.name = spec.name;

    var added = 0;
    for (var i = 0; i < spec.properties.length; i++) {
        var p = spec.properties[i];
        var match = KINETICAP_PROPERTY_MATCH[p.type];
        if (!match) continue;
        try {
            animator = kineticapAnimators(layer).property(index);
            var prop = animator.property("ADBE Text Animator Properties").addProperty(match);
            prop.setValue(kineticapValue(p.type, p.value, layer));
            added++;
        } catch (e) {
            // A property this host will not take is skipped, not fatal.
        }
    }

    animator = kineticapAnimators(layer).property(index);
    var selectors = animator.property("ADBE Text Selectors");
    selectors.addProperty("ADBE Text Expressible Selector");
    animator = kineticapAnimators(layer).property(index);
    selectors = animator.property("ADBE Text Selectors");
    var selector = selectors.property(selectors.numProperties);

    var basedOn = kineticapChild(selector, "ADBE Text Range Type2", "Based On");
    if (basedOn && KINETICAP_BASED_ON[spec.unit]) {
        try { basedOn.setValue(KINETICAP_BASED_ON[spec.unit]); } catch (e) {}
    }
    var amount = kineticapChild(selector, "ADBE Text Expressible Amount", "Amount");
    if (!amount) throw new Error("Could not find the Expression Selector's Amount.");
    amount.expression = spec.expression;
    return added;
}

function kineticapSetGrouping(layer, unit) {
    if (!unit || !KINETICAP_GROUPING[unit]) return;
    try {
        var more = layer.property("ADBE Text Properties").property("ADBE Text More Options");
        var grouping = kineticapChild(more, "ADBE Text Anchor Point Option", "Anchor Point Grouping");
        if (grouping) grouping.setValue(KINETICAP_GROUPING[unit]);
        // Pivot on the middle of the line rather than its baseline, so a
        // word scales from its centre instead of growing upward.
        var align = kineticapChild(more, "ADBE Text Anchor Point Align", "Grouping Alignment");
        if (align) align.setValue([0, -50]);
    } catch (e) {}
}

/**
 * A text animator's stroke only draws on text that has stroke turned on.
 * Turn it on at width 0, behind the fill, so the text looks the same until
 * the animator adds a stroke. Text that already has a stroke is left alone.
 */
function kineticapPrepareStroke(layer) {
    try {
        var source = layer.property("Source Text");
        var doc = source.value;
        if (doc.applyStroke) return;
        doc.applyStroke = true;
        doc.strokeColor = [0, 0, 0];
        doc.strokeWidth = 0;
        doc.strokeOverFill = false;
        source.setValue(doc);
    } catch (e) {}
}

function kineticapDescribe(layer) {
    var text = "";
    try { text = layer.property("Source Text").value.text; } catch (e) {}
    var markers = [];
    try {
        var m = layer.property("Marker");
        for (var k = 1; k <= m.numKeys; k++) markers.push(m.keyTime(k) - layer.inPoint);
    } catch (e2) {}
    return {
        index: layer.index,
        name: layer.name,
        text: text,
        duration: layer.outPoint - layer.inPoint,
        markers: markers,
        caption: kineticapIsCaption(layer)
    };
}

// ---------------------------------------------------------------------------
// entry points: each takes one JSON string and returns kineticapOk/Err JSON
// ---------------------------------------------------------------------------

/**
 * The text layers an action should touch.
 * scope "selected": the selected text layers.
 * scope "all": every caption layer (Kineticap's or Capset's); when the comp
 *              has none, every text layer.
 */
function kineticapGetTargets(payloadJson) {
    try {
        var payload = JSON.parse(payloadJson || "{}");
        var comp = kineticapActiveComp();
        var out = [];
        var i;
        if (payload.scope === "selected") {
            var sel = comp.selectedLayers;
            for (i = 0; i < sel.length; i++) {
                if (kineticapIsText(sel[i])) out.push(kineticapDescribe(sel[i]));
            }
            return kineticapOk({ comp: comp.name, layers: out, usedCaptions: false });
        }
        var all = [];
        for (i = 1; i <= comp.numLayers; i++) {
            var layer = comp.layer(i);
            if (!kineticapIsText(layer)) continue;
            all.push(layer);
            if (kineticapIsCaption(layer)) out.push(kineticapDescribe(layer));
        }
        if (out.length) return kineticapOk({ comp: comp.name, layers: out, usedCaptions: true });
        for (i = 0; i < all.length; i++) out.push(kineticapDescribe(all[i]));
        return kineticapOk({ comp: comp.name, layers: out, usedCaptions: false });
    } catch (e) {
        return kineticapErr(e.message || e);
    }
}

/**
 * Apply planned animators. payload: {preset, layers: [{index, grouping,
 * animators: [{name, unit, properties, expression}]}]}. One undo step.
 */
function kineticapApply(payloadJson) {
    var undoOpen = false;
    try {
        var payload = JSON.parse(payloadJson || "{}");
        var comp = kineticapActiveComp();
        var layers = payload.layers || [];
        if (!layers.length) throw new Error("Nothing to animate.");

        app.beginUndoGroup("Kineticap: " + (payload.preset || "apply"));
        undoOpen = true;

        var animated = 0;
        var skipped = 0;
        for (var i = 0; i < layers.length; i++) {
            var entry = layers[i];
            var layer = comp.layer(entry.index);
            if (!layer || !kineticapIsText(layer)) { skipped++; continue; }
            kineticapRemoveAnimators(layer);
            kineticapSetGrouping(layer, entry.grouping);
            if (entry.needsStroke) kineticapPrepareStroke(layer);
            for (var a = 0; a < entry.animators.length; a++) {
                kineticapAddAnimator(layer, entry.animators[a]);
            }
            animated++;
        }

        app.endUndoGroup();
        undoOpen = false;
        return kineticapOk({ animated: animated, skipped: skipped });
    } catch (e) {
        if (undoOpen) { try { app.endUndoGroup(); } catch (e2) {} }
        return kineticapErr(e.message || e);
    }
}

/** Remove Kineticap's animators from the scoped layers. One undo step. */
function kineticapRemove(payloadJson) {
    var undoOpen = false;
    try {
        var payload = JSON.parse(payloadJson || "{}");
        var comp = kineticapActiveComp();
        app.beginUndoGroup("Kineticap: remove animation");
        undoOpen = true;
        var removed = 0;
        var layers = 0;
        for (var i = 0; i < (payload.indices || []).length; i++) {
            var layer = comp.layer(payload.indices[i]);
            if (!layer || !kineticapIsText(layer)) continue;
            var n = kineticapRemoveAnimators(layer);
            if (n) { removed += n; layers++; }
        }
        app.endUndoGroup();
        undoOpen = false;
        return kineticapOk({ layers: layers, animators: removed });
    } catch (e) {
        if (undoOpen) { try { app.endUndoGroup(); } catch (e2) {} }
        return kineticapErr(e.message || e);
    }
}

function kineticapLayerName(text) {
    var flat = String(text).replace(/[\r\n]+/g, " ");
    return flat.length > 60 ? flat.substring(0, 57) + "..." : flat;
}

/**
 * Build one text layer per subtitle in the active comp. Font, size and colour
 * come from After Effects' Character panel, as with Capset, so whatever the
 * user last set carries through. payload: {captions: [{text, lines, start,
 * end}], offset}. Returns the new layers' indices and descriptions.
 */
function kineticapImportCaptions(payloadJson) {
    var undoOpen = false;
    try {
        var payload = JSON.parse(payloadJson || "{}");
        var captions = payload.captions || [];
        if (!captions.length) throw new Error("The subtitle file has no captions.");
        var comp = kineticapActiveComp();
        var offset = Number(payload.offset) || 0;

        app.beginUndoGroup("Kineticap: import subtitles");
        undoOpen = true;

        var created = [];
        var pastEnd = 0;
        for (var i = 0; i < captions.length; i++) {
            var c = captions[i];
            var text = c.lines && c.lines.length ? c.lines.join("\r") : c.text;
            if (!text) continue;
            var inPoint = offset + c.start;
            if (inPoint >= comp.duration) { pastEnd++; continue; }
            var outPoint = Math.min(offset + c.end, comp.duration);
            if (outPoint <= inPoint) outPoint = inPoint + comp.frameDuration;

            var layer = comp.layers.addText(text);
            layer.name = kineticapLayerName(text);
            try { layer.comment = KINETICAP_TAG; } catch (e) {}
            var source = layer.property("Source Text");
            var doc = source.value;
            doc.justification = ParagraphJustification.CENTER_JUSTIFY;
            source.setValue(doc);
            layer.property("Transform").property("Position").setValue(
                [comp.width * 0.5, comp.height * KINETICAP_BASELINE]
            );
            layer.inPoint = inPoint;
            layer.outPoint = outPoint;
            created.push(layer);
        }

        // Describe after creating: each addText puts the new layer on top,
        // so indices taken during the loop shift as later layers arrive.
        var described = [];
        for (var d = 0; d < created.length; d++) described.push(kineticapDescribe(created[d]));

        app.endUndoGroup();
        undoOpen = false;
        return kineticapOk({ layers: described, pastEnd: pastEnd });
    } catch (e) {
        if (undoOpen) { try { app.endUndoGroup(); } catch (e2) {} }
        return kineticapErr(e.message || e);
    }
}

/*
 * Kineticap panel.
 *
 * The panel decides; After Effects builds. Every animator, pose and
 * expression is planned here by js/lib/library.js (unit-tested under node),
 * then handed to jsx/kineticap.jsx, which only reads layers and builds what
 * it is given.
 */
(function () {
  "use strict";

  var cs = new CSInterface();
  var Library = window.KineticapLibrary;
  var Srt = window.KineticapSrt;

  // Layers per host call. Each layer carries a few expressions of about a
  // kilobyte, and one enormous evalScript string is where CEP gets fragile.
  var BATCH = 20;
  var HOST_TIMEOUT_MS = 5 * 60 * 1000;
  var PARAMS = ["speed", "intensity", "overshoot", "accent"];

  var state = {
    presets: [],
    selected: null,
    tweaks: {},
    busy: false,
    deleteArmed: false
  };

  function $(id) { return document.getElementById(id); }

  // --- status --------------------------------------------------------------

  function status(text, kind) {
    var el = $("status");
    el.textContent = text || "";
    el.className = "status" + (kind ? " " + kind : "");
  }

  function setBusy(busy) {
    state.busy = busy;
    var buttons = document.querySelectorAll("button");
    for (var i = 0; i < buttons.length; i++) buttons[i].disabled = busy;
  }

  // --- ExtendScript bridge -------------------------------------------------

  // evalScript's callback is not guaranteed to fire (a modal dialog in After
  // Effects swallows it), so a timeout turns a hang into a message.
  function host(fn, payload) {
    var call = fn + "(" + arg(payload || {}) + ")";
    return new Promise(function (resolve, reject) {
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        reject(new Error("After Effects did not respond. If a dialog is open there, close it and try again."));
      }, HOST_TIMEOUT_MS);
      cs.evalScript(call, function (raw) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (raw === "EvalScript error.") {
          reject(new Error("The After Effects script failed. Reopen the panel and try again."));
          return;
        }
        var parsed;
        try { parsed = JSON.parse(raw); } catch (e) {
          reject(new Error("Unexpected answer from After Effects: " + String(raw).slice(0, 200)));
          return;
        }
        if (parsed.ok) resolve(parsed.data);
        else reject(new Error(parsed.error || "After Effects reported an error."));
      });
    });
  }

  function arg(value) {
    // ExtendScript reads U+2028 and U+2029 as line ends, which would end the
    // string literal early; escape them.
    return JSON.stringify(JSON.stringify(value))
      .replace(/\u2028/g, "\\u2028")
      .replace(/\u2029/g, "\\u2029");
  }

  // --- files ---------------------------------------------------------------

  // CSInterface strips the file:// prefix only when it recognises the OS, so
  // strip it here too, or cep.fs gets a URL and every read fails.
  function systemPath(kind) {
    var p = cs.getSystemPath(kind);
    p = p.replace(/^file:\/\/\/(?=[A-Za-z]:)/, "").replace(/^file:\/\//, "");
    return p.replace(/\\/g, "/");
  }

  function extensionPath() {
    return systemPath(SystemPath.EXTENSION);
  }

  function userPresetDir() {
    return systemPath(SystemPath.USER_DATA) + "/Kineticap/presets";
  }

  function readText(path) {
    var read = window.cep.fs.readFile(path);
    if (read.err) throw new Error("Could not read " + path + " (error " + read.err + ")");
    return read.data;
  }

  function writeText(path, text) {
    var wrote = window.cep.fs.writeFile(path, text);
    if (wrote.err) throw new Error("Could not write " + path + " (error " + wrote.err + ")");
  }

  function ensureDir(path) {
    var parts = path.split("/");
    var current = "";
    for (var i = 0; i < parts.length; i++) {
      current += (i ? "/" : "") + parts[i];
      if (!current || /^[A-Za-z]:$/.test(current)) continue;
      var stat = window.cep.fs.stat(current);
      if (stat.err) window.cep.fs.makedir(current);
    }
  }

  // --- presets -------------------------------------------------------------

  function loadBuiltins() {
    var root = extensionPath() + "/presets/builtin/";
    var index = JSON.parse(readText(root + "index.json"));
    var out = [];
    for (var i = 0; i < index.files.length; i++) {
      try {
        var p = JSON.parse(readText(root + index.files[i]));
        if (!Library.validate(p).length) out.push(p);
      } catch (e) { /* a broken built-in is a build bug; skip it, keep the rest */ }
    }
    return out;
  }

  function loadUserPresets() {
    var dir = userPresetDir();
    var list = window.cep.fs.readdir(dir);
    if (list.err || !list.data) return [];
    var out = [];
    for (var i = 0; i < list.data.length; i++) {
      var name = list.data[i];
      if (!/\.json$/i.test(name)) continue;
      try {
        var p = JSON.parse(readText(dir + "/" + name));
        p.file = dir + "/" + name;
        out.push(p);
      } catch (e) { /* unreadable file: leave it on disk, don't list it */ }
    }
    return out;
  }

  function reloadPresets(selectId) {
    var builtins = [];
    try { builtins = loadBuiltins(); } catch (e) { status(e.message, "err"); }
    state.presets = Library.merge(builtins, loadUserPresets());
    renderPresets();
    var pick = find(selectId) || (state.selected && find(state.selected.id)) || state.presets[0];
    if (pick) select(pick.id);
  }

  function find(id) {
    for (var i = 0; i < state.presets.length; i++) {
      if (state.presets[i].id === id) return state.presets[i];
    }
    return null;
  }

  function renderPresets() {
    var ul = $("presets");
    ul.innerHTML = "";
    for (var i = 0; i < state.presets.length; i++) {
      var p = state.presets[i];
      var li = document.createElement("li");
      li.setAttribute("role", "option");
      li.setAttribute("data-id", p.id);
      var name = document.createElement("span");
      name.className = "name";
      name.textContent = p.name;
      li.appendChild(name);
      var tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = p.user ? "My style" : (p.tags && p.tags[0]) || "";
      li.appendChild(tag);
      li.addEventListener("click", onPresetClick);
      ul.appendChild(li);
    }
  }

  function onPresetClick(e) {
    select(e.currentTarget.getAttribute("data-id"));
  }

  function select(id) {
    var preset = find(id);
    if (!preset) return;
    state.selected = preset;
    state.tweaks = Library.resolveParams(preset, {});
    state.deleteArmed = false;
    var items = $("presets").children;
    for (var i = 0; i < items.length; i++) {
      items[i].setAttribute("aria-selected", items[i].getAttribute("data-id") === id ? "true" : "false");
    }
    $("preset-description").textContent = preset.description || "";
    $("delete-style").hidden = !preset.user;
    $("delete-style").textContent = "Delete selected style";
    renderTweaks();
  }

  function renderTweaks() {
    var used = Library.usedParams(state.selected);
    for (var i = 0; i < PARAMS.length; i++) {
      var name = PARAMS[i];
      var row = document.querySelector('.row[data-param="' + name + '"]');
      row.hidden = !used[name];
      $(name).value = state.tweaks[name];
      showValue(name);
    }
  }

  function showValue(name) {
    var out = document.querySelector('output[for="' + name + '"]');
    var v = state.tweaks[name];
    if (name === "accent") out.textContent = String(v).toUpperCase();
    else if (name === "speed") out.textContent = Number(v).toFixed(2) + "×";
    else out.textContent = Math.round(Number(v) * 100) + "%";
  }

  function onTweak(e) {
    var name = e.target.id;
    state.tweaks[name] = name === "accent" ? e.target.value : Number(e.target.value);
    showValue(name);
  }

  // --- applying ------------------------------------------------------------

  function buildPayload(preset, layers) {
    var out = [];
    var estimated = 0;
    for (var i = 0; i < layers.length; i++) {
      var l = layers[i];
      if (!l.text || !/\S/.test(l.text)) continue;
      var planned = Library.plan(preset, l, state.tweaks);
      if (planned.timingSource === "estimate") estimated++;
      out.push({
        index: l.index,
        grouping: planned.grouping,
        needsStroke: planned.needsStroke,
        animators: planned.animators
      });
    }
    return { layers: out, estimated: estimated };
  }

  function applyTo(layers) {
    var preset = state.selected;
    if (!preset) throw new Error("No style is selected. If the list is empty, the styles failed to load; see the message above.");
    var built = buildPayload(preset, layers);
    if (!built.layers.length) return Promise.resolve({ animated: 0, estimated: 0 });
    var animated = 0;
    var chain = Promise.resolve();
    for (var start = 0; start < built.layers.length; start += BATCH) {
      (function (slice) {
        chain = chain.then(function () {
          status("Animating " + Math.min(animated + slice.length, built.layers.length) +
            " of " + built.layers.length + "…");
          return host("kineticapApply", { preset: preset.name, layers: slice }).then(function (r) {
            animated += r.animated;
          });
        });
      })(built.layers.slice(start, start + BATCH));
    }
    return chain.then(function () {
      return { animated: animated, estimated: built.estimated };
    });
  }

  function describeResult(r) {
    var text = "Animated " + r.animated + (r.animated === 1 ? " layer" : " layers") +
      " with " + state.selected.name + ".";
    if (r.estimated) {
      text += " Word timing on " + r.estimated + " was estimated; add one marker per word for exact sync.";
    }
    return text;
  }

  function run(work) {
    if (state.busy) return;
    setBusy(true);
    status("Working…");
    Promise.resolve().then(work).then(function (message) {
      if (message) status(message, "ok");
    }, function (err) {
      status(err.message || String(err), "err");
    }).then(function () { setBusy(false); });
  }

  function applyScope(scope) {
    run(function () {
      return host("kineticapGetTargets", { scope: scope }).then(function (t) {
        $("comp-name").textContent = t.comp;
        if (!t.layers.length) {
          throw new Error(scope === "selected"
            ? "Select one or more text layers first."
            : "This comp has no text layers.");
        }
        return applyTo(t.layers).then(describeResult);
      });
    });
  }

  function removeSelected() {
    run(function () {
      return host("kineticapGetTargets", { scope: "selected" }).then(function (t) {
        if (!t.layers.length) throw new Error("Select one or more text layers first.");
        var indices = [];
        for (var i = 0; i < t.layers.length; i++) indices.push(t.layers[i].index);
        return host("kineticapRemove", { indices: indices }).then(function (r) {
          return r.layers
            ? "Removed Kineticap animation from " + r.layers + (r.layers === 1 ? " layer." : " layers.")
            : "The selected layers had no Kineticap animation.";
        });
      });
    });
  }

  function importSubtitles() {
    var picked = window.cep.fs.showOpenDialog(false, false, "Choose a subtitle file", "", ["srt", "vtt"]);
    if (!picked || picked.err || !picked.data || !picked.data.length) return;
    var path = picked.data[0];
    run(function () {
      var parsed = Srt.parse(readText(path));
      if (!parsed.captions.length) {
        throw new Error("No captions found in " + path.split(/[\\/]/).pop() + ".");
      }
      status("Creating " + parsed.captions.length + " caption layers…");
      return host("kineticapImportCaptions", { captions: parsed.captions }).then(function (r) {
        return applyTo(r.layers).then(function (applied) {
          var text = describeResult(applied);
          if (r.pastEnd) text += " " + r.pastEnd + " captions start after the comp ends and were skipped.";
          if (parsed.errors.length) text += " " + parsed.errors.length + " unreadable blocks were skipped.";
          return text;
        });
      });
    });
  }

  // --- saving, export, import ----------------------------------------------

  function openSave() {
    $("save-row").hidden = false;
    $("save-name").value = state.selected.name + " (mine)";
    $("save-name").focus();
    $("save-name").select();
  }

  function closeSave() {
    $("save-row").hidden = true;
  }

  function saveStyle() {
    var name = $("save-name").value.replace(/^\s+|\s+$/g, "");
    if (!name) { status("Give your style a name.", "err"); return; }
    try {
      var preset = Library.derive(state.selected, state.tweaks, name);
      delete preset.file;
      var problems = Library.validate(preset);
      if (problems.length) throw new Error(problems[0]);
      var dir = userPresetDir();
      ensureDir(dir);
      var path = dir + "/" + uniqueFile(dir, preset.id);
      writeText(path, JSON.stringify(preset, null, 2));
      closeSave();
      reloadPresets(preset.id);
      status("Saved " + preset.name + ". It's in your styles list.", "ok");
    } catch (e) {
      status(e.message, "err");
    }
  }

  /** Never overwrite a saved style: a clashing name gets -2, -3 and so on. */
  function uniqueFile(dir, id) {
    var name = id + ".json";
    var n = 2;
    while (!window.cep.fs.stat(dir + "/" + name).err) {
      name = id + "-" + n + ".json";
      n++;
    }
    return name;
  }

  function exportStyle() {
    var preset = Library.derive(state.selected, state.tweaks, state.selected.name);
    delete preset.file;
    var chosen = window.cep.fs.showSaveDialogEx("Export style", "", ["json"], preset.id + ".kineticap.json");
    if (!chosen || chosen.err || !chosen.data) return;
    try {
      writeText(chosen.data, JSON.stringify(preset, null, 2));
      status("Exported " + preset.name + ".", "ok");
    } catch (e) {
      status(e.message, "err");
    }
  }

  function importStyle() {
    var picked = window.cep.fs.showOpenDialog(false, false, "Choose a Kineticap style", "", ["json"]);
    if (!picked || picked.err || !picked.data || !picked.data.length) return;
    try {
      var preset = JSON.parse(readText(picked.data[0]));
      delete preset.file;
      var problems = Library.validate(preset);
      if (problems.length) throw new Error("That file isn't a usable style: " + problems[0]);
      preset.user = true;
      var dir = userPresetDir();
      ensureDir(dir);
      writeText(dir + "/" + uniqueFile(dir, preset.id), JSON.stringify(preset, null, 2));
      reloadPresets(preset.id);
      status("Imported " + preset.name + ".", "ok");
    } catch (e) {
      status(e.message, "err");
    }
  }

  /** Two clicks: the first arms the button, the second deletes the file. */
  function deleteStyle() {
    var preset = state.selected;
    if (!preset || !preset.user || !preset.file) return;
    if (!state.deleteArmed) {
      state.deleteArmed = true;
      $("delete-style").textContent = "Click again to delete " + preset.name;
      return;
    }
    var gone = window.cep.fs.deleteFile(preset.file);
    if (gone.err) { status("Could not delete " + preset.name + ".", "err"); return; }
    state.selected = null;
    reloadPresets();
    status("Deleted " + preset.name + ".", "ok");
  }

  // --- start ---------------------------------------------------------------

  function wire() {
    for (var i = 0; i < PARAMS.length; i++) $(PARAMS[i]).addEventListener("input", onTweak);
    $("reset").addEventListener("click", function () { select(state.selected.id); });
    $("save-open").addEventListener("click", openSave);
    $("save").addEventListener("click", saveStyle);
    $("save-cancel").addEventListener("click", closeSave);
    $("save-name").addEventListener("keydown", function (e) {
      if (e.key === "Enter") saveStyle();
      if (e.key === "Escape") closeSave();
    });
    $("apply-selected").addEventListener("click", function () { applyScope("selected"); });
    $("apply-all").addEventListener("click", function () { applyScope("all"); });
    $("import").addEventListener("click", importSubtitles);
    $("remove").addEventListener("click", removeSelected);
    $("export").addEventListener("click", exportStyle);
    $("import-style").addEventListener("click", importStyle);
    $("delete-style").addEventListener("click", deleteStyle);
  }

  wire();
  reloadPresets();
})();

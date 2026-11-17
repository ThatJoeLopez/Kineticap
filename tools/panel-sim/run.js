const { JSDOM } = require("jsdom");
const fs = require("fs"), path = require("path");
const root = process.argv[2];
const html = fs.readFileSync(path.join(root, "index.html"), "utf8").replace(/<script src="[^"]+"><\/script>/g, "");
const dom = new JSDOM(html, { runScripts: "outside-only" });
Object.defineProperty(dom.window.navigator, "platform", { value: process.env.SIM_PLATFORM || "Linux" });
const w = dom.window;
w.__adobe_cep__ = {
  getSystemPath: (t) => "file:///" + (t === "extension" ? root : "/tmp/kc-userdata"),
  getOSInformation: () => "Windows 10",
  evalScript: (s, cb) => { console.log("evalScript:", s.slice(0, 80)); cb(JSON.stringify(s.startsWith("kineticapApply") ? { ok: true, data: { animated: 1 } } : { ok: true, data: { comp: "Comp 1", layers: [{ index: 1, text: "hello there world", duration: 2, markers: [] }] } })); },
  getHostEnvironment: () => JSON.stringify({}),
  addEventListener: () => {}, dispatchEvent: () => {}
};
w.cep = { fs: {
  readFile: (p) => { try { return { err: 0, data: fs.readFileSync(p, "utf8") }; } catch (e) { return { err: 3 }; } },
  readdir: (p) => { try { return { err: 0, data: fs.readdirSync(p) }; } catch (e) { return { err: 3 }; } },
  stat: (p) => fs.existsSync(p) ? { err: 0 } : { err: 3 },
  makedir: (p) => { fs.mkdirSync(p, { recursive: true }); return { err: 0 }; },
  writeFile: (p, d) => { fs.writeFileSync(p, d); return { err: 0 }; },
} };
w.onerror = (m) => console.log("ERROR:", m);
for (const s of ["js/vendor/CSInterface.js","js/lib/timing.js","js/lib/expression.js","js/lib/library.js","js/lib/srt.js","js/main.js"]) {
  try { w.eval(fs.readFileSync(path.join(root, s), "utf8")); } catch (e) { console.log("SCRIPT ERROR in", s, e.message); }
}
const items = w.document.querySelectorAll("#presets li");
console.log("styles listed:", items.length, "status:", JSON.stringify(w.document.getElementById("status").textContent));
w.document.getElementById("apply-selected").click();
setTimeout(() => console.log("after apply status:", w.document.getElementById("status").textContent), 200);

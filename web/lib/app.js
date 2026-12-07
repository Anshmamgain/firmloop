import { Viewer } from "./viewer.js";
import { run } from "./pipeline.js";
import { DemoEngine, KeyEngine, LocalEngine } from "./engines.js";
import { lineItems, total, workbook } from "./sheet.js";
import { PARTS, BOARDS, CHECKED } from "./catalog.js";
import { slug } from "./plan.js";

const EXCELJS = "https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js";
const ESPTOOL = "https://cdn.jsdelivr.net/npm/esptool-js@0.7.1/bundle.js";
const MODELS = { "claude-haiku-5-5": "Claude Haiku 5.5", "claude-sonnet-5-5": "Claude Sonnet 5.5", "claude-opus-5-5": "Claude Opus 5.5" };
const DEMOS = [
  { slug: "plant-monitor", label: "Plant monitor" },
  { slug: "doorbell", label: "Motion doorbell" },
  { slug: "focus-timer", label: "Focus timer" },
];

const $ = (s) => document.querySelector(s);
const track = (name, data) => window.flTrack && window.flTrack(name, data); // lib/analytics.js; never sends what was typed
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const money = (n) => (n == null ? "?" : "$" + n.toFixed(2));
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const state = {
  config: { compile: false, claude: null },
  key: null, model: "claude-haiku-5-5",
  demos: {}, busy: false,
  plan: null, grams: null, files: null, sketch: "", firmware: null, buildId: 0,
};

// ---------------------------------------------------------------------------------------------- 3D
const viewer = new Viewer($("#view"));
window.firmloop = { viewer }; // handy in the console: firmloop.viewer.open(false)
const worker = new Worker(new URL("./cad-worker.js", import.meta.url), { type: "module" });
let kernelReady = false;
worker.onmessage = ({ data: m }) => {
  if (m.type === "ready") { kernelReady = true; $("#cadload").hidden = true; return; }
  if (m.type === "error") { cadStatus("3D design failed: " + m.error, true); return; }
  if (m.id !== state.buildId) return;
  if (m.type === "layout") {
    viewer.frame(m.layout);
    $("#dims").textContent = `${m.layout.W} × ${m.layout.D} × ${m.layout.H} mm`;
  } else if (m.type === "mesh") {
    viewer.add(m);
  } else if (m.type === "done") {
    state.grams = m.grams;
    $("#cadmeta").textContent = `${m.grams} g of PLA · ${m.solids} solids · built in ${m.seconds.toFixed(1)} s in your browser`;
    setStep("cad", "ok", m.seconds);
    renderParts(true);
  } else if (m.type === "files") {
    state.files = m.files;
    document.querySelectorAll("[data-cad]").forEach((b) => (b.disabled = false));
  }
};
function cadStatus(text, bad) {
  $("#cadload").hidden = false;
  $("#cadload").textContent = text;
  $("#cadload").classList.toggle("bad", !!bad);
}
function buildCad(plan) {
  state.buildId++;
  state.files = null;
  state.grams = null;
  document.querySelectorAll("[data-cad]").forEach((b) => (b.disabled = true));
  viewer.clear();
  $("#lid").textContent = "Close the lid";
  setStep("cad", "run");
  if (!kernelReady) cadStatus("Loading the CAD kernel (OpenCascade, 22 MB, once)…");
  worker.postMessage({ type: "build", id: state.buildId, plan });
}
$("#lid").onclick = () => {
  const open = $("#lid").textContent.startsWith("Open");
  viewer.open(open);
  $("#lid").textContent = open ? "Close the lid" : "Open the lid";
};

// ------------------------------------------------------------------------------------------ steps
const STEP_IDS = ["plan", "cad", "parts", "code", "compile"];
function resetSteps() {
  for (const id of STEP_IDS) setStep(id, "");
}
function setStep(id, cls, seconds, note) {
  const li = document.querySelector(`#steps [data-s="${id}"]`);
  li.className = cls;
  li.querySelector("small").textContent = note || (seconds != null ? `${Number(seconds).toFixed(1)} s` : "");
}

// ------------------------------------------------------------------------------------------ parts
function renderParts(withEnclosure) {
  const plan = state.plan;
  const rows = lineItems(plan, withEnclosure ? state.grams : null);
  const pins = {};
  for (const p of plan.pins) (pins[p.part] ||= []).push(`${p.signal} ${BOARDS.xiao_esp32s3.pins[p.gpio] || ""} (GPIO${p.gpio})`);
  const list = $("#parts");
  const fresh = !withEnclosure;
  if (fresh) list.innerHTML = "";
  rows.forEach((r, i) => {
    let li = list.querySelector(`[data-i="${i}"]`);
    if (li) return;
    li = document.createElement("li");
    li.dataset.i = i;
    li.style.animationDelay = (fresh ? i * 90 : 0) + "ms";
    const link = r.part.url ? `<a href="${esc(r.part.url)}" target="_blank" rel="noopener" aria-label="Buy ${esc(r.part.name)} from ${esc(r.part.vendor)}">${esc(r.part.vendor)} ↗</a>` : `<span>${esc(r.part.vendor || "")}</span>`;
    li.innerHTML = `
      <div class="pname"><b>${r.buy > 1 ? r.buy + " × " : ""}${esc(r.part.name)}</b>${r.part.stock === false ? '<em class="oos">out of stock</em>' : ""}</div>
      <div class="pprice">${r.price == null ? "?" : money(r.price * r.buy)}</div>
      <div class="prole">${esc(r.role)}${pins[r.id] ? `<code>${esc(pins[r.id].join(" · "))}</code>` : ""}</div>
      <div class="pbuy">${link}</div>`;
    if (r.id === "missing") li.classList.add("missing");
    list.appendChild(li);
  });
  $("#total").textContent = money(total(rows));
  $("#partsmeta").textContent = `${rows.length} lines · prices read from vendor pages on ${CHECKED}`;
  $("#xlsx").disabled = false;
  setStep("parts", "ok", null, `${rows.length} lines`);
}

$("#xlsx").onclick = async () => {
  track("download", { what: "xlsx" });
  if (!window.ExcelJS) await loadScript(EXCELJS);
  const { buffer } = await workbook(window.ExcelJS, state.plan, state.grams);
  save(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${slug(state.plan.name)}-parts.xlsx`);
};

// ---------------------------------------------------------------------------------------- firmware
function showCode(code) {
  const pre = $("#code");
  pre.textContent = code || "";
  pre.scrollTop = pre.scrollHeight;
}
function tab(name) {
  document.querySelectorAll("#fwtabs button").forEach((b) => b.setAttribute("aria-selected", b.dataset.t === name));
  for (const t of ["code", "log", "hist"]) $("#" + t).hidden = t !== name;
}
document.querySelectorAll("#fwtabs button").forEach((b) => (b.onclick = () => tab(b.dataset.t)));

async function onCompiled(res, attempt) {
  $("#log").textContent = res.log || res.error || "";
  if (res.skipped) {
    $("#fwbig").textContent = "Code ready to flash";
    $("#fwmeta").textContent = res.error;
    setStep("compile", "ok", null, "flash it yourself");
    tab("code");
    return;
  }
  const hist = $("#hist");
  if (!res.ok) {
    hist.textContent += `Compile ${attempt + 1}: failed\n${res.errors || res.error || ""}\n\n`;
    $("#fwbig").textContent = attempt === 0 && state.planted ? "Compile failed, as planned" : "Compile failed";
    $("#fwmeta").textContent = "The compiler's errors go back to Claude.";
    tab("log");
    return;
  }
  hist.textContent += `Compile ${attempt + 1}: OK\n`;
  if (res.bin_b64) state.firmware = Uint8Array.from(atob(res.bin_b64), (c) => c.charCodeAt(0));
  else if (res.bin) state.firmware = new Uint8Array(await (await fetch("demo/" + res.bin)).arrayBuffer());
  $("#fwbig").textContent = "Firmware compiled";
  $("#fwmeta").textContent = `${res.flash_used || res.bin_size + " bytes"} · compiled in ${res.seconds} s${attempt ? ` after ${attempt} fix${attempt > 1 ? "es" : ""}` : ""}`;
  $("#code").scrollTop = 0;
  $("#bin").disabled = !state.firmware;
  $("#flash").disabled = !state.firmware || !("serial" in navigator);
  $("#flash").title = "serial" in navigator ? "" : "Flashing over USB needs Chrome or Edge on a computer";
  tab("code");
}

$("#ino").onclick = () => track("download", { what: "ino" }) || save(new Blob([state.sketch], { type: "text/plain" }), `${slug(state.plan?.name)}.ino`);
$("#bin").onclick = () => track("download", { what: "bin" }) || save(new Blob([state.firmware], { type: "application/octet-stream" }), `${slug(state.plan?.name)}.merged.bin`);
document.querySelectorAll("[data-cad]").forEach((b) => (b.onclick = () => {
  const name = slug(state.plan?.name), kind = b.dataset.cad;
  track("download", { what: { step: "step", base: "base_stl", lid: "lid_stl" }[kind] });
  const file = { step: `${name}.step`, base: `${name}-base.stl`, lid: `${name}-lid.stl` }[kind];
  save(new Blob([state.files[kind]], { type: kind === "step" ? "application/step" : "model/stl" }), file);
}));

$("#flash").onclick = async () => {
  track("flash_click");
  const out = $("#serial");
  out.hidden = false;
  out.textContent = "";
  const term = {
    clean() { out.textContent = ""; },
    writeLine(s) { out.textContent += s + "\n"; out.scrollTop = 1e9; },
    write(s) { out.textContent += s; out.scrollTop = 1e9; },
  };
  try {
    const { ESPLoader, Transport } = await import(ESPTOOL);
    const port = await navigator.serial.requestPort();
    const transport = new Transport(port, true);
    const loader = new ESPLoader({ transport, baudrate: 921600, terminal: term });
    term.writeLine("Connected: " + (await loader.main()));
    await loader.writeFlash({
      fileArray: [{ data: state.firmware, address: 0x0 }],
      flashMode: "keep", flashFreq: "keep", flashSize: "keep", eraseAll: false, compress: true,
      reportProgress: (_i, written, totalBytes) => { $("#fwmeta").textContent = `Flashing ${Math.round((written / totalBytes) * 100)}%`; },
    });
    await loader.after();
    await transport.disconnect();
    term.writeLine("Done. Press RESET on the board if it does not start.");
    await port.open({ baudRate: 115200 });
    const reader = port.readable.pipeThrough(new TextDecoderStream()).getReader();
    for (;;) { const { value, done } = await reader.read(); if (done) break; term.write(value); }
  } catch (e) {
    term.writeLine("Flash stopped: " + e.message);
  }
};

// -------------------------------------------------------------------------------------------- run
function resetOutputs() {
  resetSteps();
  state.plan = null; state.firmware = null; state.sketch = "";
  $("#parts").innerHTML = "";
  $("#total").textContent = "$0.00";
  $("#partsmeta").textContent = "";
  $("#xlsx").disabled = true;
  $("#cadmeta").textContent = "";
  $("#dims").textContent = "";
  showCode("");
  $("#log").textContent = "";
  $("#hist").textContent = "";
  $("#notes").textContent = "";
  $("#fwbig").textContent = "Waiting for the plan";
  $("#fwmeta").textContent = "";
  for (const id of ["ino", "bin", "flash"]) $("#" + id).disabled = true;
  $("#serial").hidden = true;
  $("#planname").textContent = "";
  $("#err").hidden = true;
}

async function build(engine, idea, { plant = false } = {}) {
  if (state.busy) return;
  state.busy = true;
  state.planted = plant;
  $("#go").disabled = true;
  resetOutputs();
  $("#engine").textContent = engine.label;
  $("#engine").classList.toggle("replay", engine instanceof DemoEngine);
  try {
    await run(engine, idea, {
      plant,
      on: {
        step(id, cls, seconds, attempt) {
          if (id === "fix") { if (cls === "run") setStep("compile", "run", null, `Claude is fixing round ${attempt + 1}`); return; }
          if (id === "compile" && attempt > 0 && cls === "run") return setStep("compile", "run", null, `compile ${attempt + 1}`);
          setStep(id, cls, seconds);
          if (id === "code" && cls === "run") { $("#fwbig").textContent = "Claude is writing the firmware"; tab("code"); }
          if (id === "compile" && cls === "run") { $("#fwbig").textContent = "Compiling for the ESP32-S3"; }
        },
        planErrors(errors) { $("#planname").textContent = `Checker found ${errors.length} problem${errors.length > 1 ? "s" : ""}; Claude is repairing the plan`; },
        plan(plan) {
          state.plan = plan;
          $("#planname").innerHTML = `<b>${esc(plan.name)}</b> ${esc(plan.summary)}`;
          renderParts(false);
          buildCad(plan);
        },
        code(code) { showCode(code); },
        sketch(sketch, notes) { state.sketch = sketch; showCode(sketch); $("#notes").textContent = notes || ""; $("#ino").disabled = false; },
        compiled: onCompiled,
      },
    });
    track("build_done", { what: "ok", engine: engine instanceof DemoEngine ? "demo" : engine instanceof KeyEngine ? "own_key" : "local" });
  } catch (e) {
    track("build_done", { what: "error" });
    $("#err").hidden = false;
    $("#err").textContent = e.message;
    document.querySelectorAll("#steps li.run").forEach((li) => (li.className = "bad"));
  } finally {
    state.busy = false;
    $("#go").disabled = false;
  }
}

async function demo(slugName, { type = false } = {}) {
  const runData = state.demos[slugName];
  if (type) await typeInto($("#idea"), runData.idea);
  else $("#idea").value = runData.idea;
  document.querySelectorAll("#chips button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.slug === slugName));
  await build(new DemoEngine(runData), runData.idea, { plant: runData.planted });
}

async function typeInto(el, text) {
  el.value = "";
  for (let i = 1; i <= text.length; i += 2) {
    el.value = text.slice(0, i);
    await sleep(14);
  }
  el.value = text;
  await sleep(350);
}

$("#go").onclick = async () => {
  const idea = $("#idea").value.trim();
  if (!idea) return;
  const match = Object.values(state.demos).find((d) => d.idea === idea);
  const mode = match && !state.key ? "demo" : state.key ? "own_key" : state.config.claude ? "local" : "needs_key";
  track("generate", { what: mode, ...(match && !state.key ? { demo: match.slug } : {}) });
  if (match && !state.key) return demo(match.slug);
  if (state.key) return build(new KeyEngine(state.key, state.model, state.config.compile ? "api/compile" : null), idea, { plant: $("#plant").checked });
  if (state.config.claude) return build(new LocalEngine(), idea, { plant: $("#plant").checked });
  openKey("Your own idea needs a live Claude call. Paste your Anthropic API key, or pick a demo.");
};
$("#idea").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#go").click(); }
});

// ---------------------------------------------------------------------------------------- your key
function openKey(reason) {
  track("key_dialog_open", reason ? { why: "own_idea" } : {});
  $("#keywhy").textContent = reason || "";
  $("#keywhy").hidden = !reason;
  $("#keyinput").value = state.key || "";
  $("#keymodel").value = state.model;
  $("#keycompile").textContent = state.config.compile
    ? "Compiles run on firmloop's compiler, rate limited."
    : "Hosted compiling is off: you get the 3D design, the parts list and the .ino, ready to flash with the Arduino IDE or arduino-cli. Run firmloop locally for the compile-and-fix loop.";
  $("#keydlg").showModal();
}
$("#usekey").onclick = () => openKey();
$("#keyform").onsubmit = (e) => {
  if (e.submitter?.value === "cancel") return;
  const key = $("#keyinput").value.trim();
  state.key = key || null;
  state.model = $("#keymodel").value;
  if (key) track("key_saved", { model: state.model }); // the model only; the key itself never leaves this browser except to Anthropic
  try {
    if (key && $("#keyremember").checked) localStorage.setItem("firmloop.key", key);
    else localStorage.removeItem("firmloop.key");
    localStorage.setItem("firmloop.model", state.model);
  } catch {}
  updateMode();
};
function updateMode() {
  $("#mode").textContent = state.key
    ? `Live: ${MODELS[state.model] || state.model} with your key.`
    : state.config.claude ? "Live: Claude Code on this machine." : "Demo: replays real runs. No AI calls, free.";
  $("#usekey").textContent = state.key ? "Change key" : "Use your own API key";
  $("#plantrow").hidden = !((state.key && state.config.compile) || state.config.claude);
}

// ------------------------------------------------------------------------------------------- utils
function save(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function loadScript(src) {
  return new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = src; s.onload = ok; s.onerror = () => fail(new Error("Could not load " + src));
    document.head.appendChild(s);
  });
}

// -------------------------------------------------------------------------------------------- boot
(async () => {
  try { state.key = localStorage.getItem("firmloop.key"); state.model = localStorage.getItem("firmloop.model") || state.model; } catch {}
  try {
    const r = await fetch("api/config");
    if (r.ok && (r.headers.get("content-type") || "").includes("json")) state.config = await r.json();
  } catch {}
  updateMode();
  const chips = $("#chips");
  for (const d of DEMOS) {
    const b = document.createElement("button");
    b.type = "button"; b.dataset.slug = d.slug; b.textContent = d.label; b.setAttribute("aria-pressed", "false");
    b.onclick = () => { if (state.busy) return; track("generate", { what: "demo", demo: d.slug }); demo(d.slug); };
    chips.appendChild(b);
  }
  await Promise.all(DEMOS.map(async (d) => {
    try { state.demos[d.slug] = { ...(await (await fetch(`demo/${d.slug}.json`)).json()), slug: d.slug }; }
    catch { chips.querySelector(`[data-slug="${d.slug}"]`)?.remove(); }
  }));
  const wanted = new URLSearchParams(location.search).get("demo");
  const first = wanted in state.demos ? wanted : DEMOS.map((d) => d.slug).find((s) => s in state.demos);
  if (first) { track("autoplay", { what: first }); demo(first, { type: true }); }
})();

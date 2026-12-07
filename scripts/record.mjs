#!/usr/bin/env node
// Records one real run for the demo: Claude plans and writes the code (through the local server,
// on your own Claude subscription), the real compiler builds it, and the CAD kernel checks the
// enclosure builds. Saves web/demo/<slug>.json and the firmware as web/demo/<slug>.bin.
//
//   python3 server.py                      (in another terminal)
//   node scripts/record.mjs plant-monitor "A desk plant monitor that..." --plant

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import opencascade from "replicad-opencascadejs";
import * as rc from "replicad";
import { run } from "../web/lib/pipeline.js";
import { LocalEngine } from "../web/lib/engines.js";
import { validatePlan } from "../web/lib/plan.js";
import { build, filamentGrams } from "../web/lib/cad.js";
import { lineItems, total } from "../web/lib/sheet.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [slugName, idea] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const plant = process.argv.includes("--plant");
if (!slugName || !idea) {
  console.error('usage: node scripts/record.mjs <slug> "<idea>" [--plant]');
  process.exit(1);
}

const pretty = (label) => (/opus-5-5/.test(label) ? "Claude Opus 5.5" : /sonnet-5-5/.test(label) ? "Claude Sonnet 5.5" : label);
const engine = new LocalEngine(process.env.FIRMLOOP_URL || "http://127.0.0.1:8787/");
const rec = { idea, planted: plant, model: "", recorded: new Date().toISOString().slice(0, 10), plans: [], codes: [], compiles: [] };

const recorder = {
  async plan(i) { const p = await engine.plan(i); rec.plans.push(p); return p; },
  async planFix(...a) { const p = await engine.planFix(...a); rec.plans.push(p); return p; },
  async sketch(plan) { const s = await engine.sketch(plan); rec.codes.push(s); return s; },
  async fix(plan, sketch, errors) { const s = await engine.fix(plan, sketch, errors); rec.codes.push(s); return s; },
  async compile(sketch) {
    const c = await engine.compile(sketch);
    const saved = { ...c };
    if (saved.bin_b64) {
      fs.writeFileSync(path.join(ROOT, "web", "demo", `${slugName}.bin`), Buffer.from(saved.bin_b64, "base64"));
      saved.bin = `${slugName}.bin`;
      delete saved.bin_b64;
    }
    rec.compiles.push(saved);
    return c;
  },
};

const t0 = Date.now();
const result = await run(recorder, idea, {
  plant,
  on: { step: (id, cls, s) => cls !== "run" && console.log(`${id}: ${cls}${s != null ? ` ${s} s` : ""}`) },
});
rec.model = pretty(engine.label);

// The enclosure must build from this plan, or the demo would break in the browser.
rc.setOC(await opencascade());
const built = build(rc, result.plan);
const grams = filamentGrams(rc, built);
const rows = lineItems(result.plan, grams);
rec.check = {
  enclosure_mm: [built.layout.W, built.layout.D, built.layout.H],
  solids: built.parts.length + 2,
  grams,
  parts_total_usd: total(rows),
  plan_errors: validatePlan(result.plan),
};
fs.writeFileSync(path.join(ROOT, "web", "demo", `${slugName}.json`), JSON.stringify(rec, null, 1) + "\n");
console.log(`saved web/demo/${slugName}.json in ${Math.round((Date.now() - t0) / 1000)} s:`, JSON.stringify(rec.check));

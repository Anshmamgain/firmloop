import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseCode, DemoEngine } from "../web/lib/engines.js";
import { run } from "../web/lib/pipeline.js";

test("parseCode reads complete and half-streamed replies", () => {
  const full = "Here it is.\n```cpp\nvoid setup(){}\nvoid loop(){}\n```\nNOTES: Wire it up.";
  assert.deepEqual(parseCode(full), { sketch: "void setup(){}\nvoid loop(){}\n", notes: "Wire it up.", complete: true });
  const half = parseCode("```cpp\nvoid setup(){\n  Serial.be");
  assert.equal(half.complete, false);
  assert.match(half.sketch, /Serial\.be/);
});

test("a recorded demo replays through the same pipeline to compiled firmware", async () => {
  const rec = JSON.parse(fs.readFileSync(new URL("../web/demo/plant-monitor.json", import.meta.url)));
  const steps = [];
  const out = await run(new DemoEngine(rec, 1000), rec.idea, { plant: rec.planted, on: { step: (id, cls) => steps.push(`${id}:${cls}`) } });
  assert.equal(out.compile.ok, true);
  assert.equal(out.fixes, rec.compiles.length - 1);
  assert.ok(steps.includes("compile:ok"));
});

test("with no compiler, a build ends with the code ready instead of an error", async () => {
  const rec = JSON.parse(fs.readFileSync(new URL("../web/demo/doorbell.json", import.meta.url)));
  const demo = new DemoEngine(rec, 1000);
  const { KeyEngine } = await import("../web/lib/engines.js");
  const noCompiler = new KeyEngine("unused", "claude-haiku-5-5", null);
  demo.compile = (sketch) => noCompiler.compile(sketch);
  const out = await run(demo, rec.idea);
  assert.equal(out.compile.skipped, true);
  assert.match(out.sketch, /void setup/);
});

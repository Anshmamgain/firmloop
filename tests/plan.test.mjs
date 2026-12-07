import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { validatePlan, sketchPrompt, breakSketch, PLAN_SCHEMA } from "../web/lib/plan.js";
import { PARTS, SELECTABLE } from "../web/lib/catalog.js";

const good = {
  name: "Desk weather", summary: "Shows the room on a screen.",
  parts: [
    { id: "xiao_esp32s3", qty: 1, role: "brain" },
    { id: "bme280", qty: 1, role: "air" },
    { id: "oled_096", qty: 1, role: "screen" },
    { id: "soil_capacitive", qty: 1, role: "soil" },
    { id: "button_12mm", qty: 2, role: "buttons" },
  ],
  pins: [
    { part: "bme280", unit: 1, signal: "SDA", gpio: 5 }, { part: "bme280", unit: 1, signal: "SCL", gpio: 6 },
    { part: "oled_096", unit: 1, signal: "SDA", gpio: 5 }, { part: "oled_096", unit: 1, signal: "SCL", gpio: 6 },
    { part: "soil_capacitive", unit: 1, signal: "AOUT", gpio: 1 },
    { part: "button_12mm", unit: 1, signal: "IN", gpio: 2 }, { part: "button_12mm", unit: 2, signal: "IN", gpio: 3 },
  ],
  missing: [], enclosure: { color: "white" }, firmware: "Show it.",
};
const clone = () => structuredClone(good);

test("a correct plan passes", () => assert.deepEqual(validatePlan(good), []));

test("every catalog part the schema offers has a price, a vendor link and a 3D model", () => {
  assert.deepEqual(PLAN_SCHEMA.properties.parts.items.properties.id.enum, SELECTABLE);
  for (const id of SELECTABLE) {
    const p = PARTS[id];
    assert.ok(p.price > 0 && p.url.startsWith("https://") && p.geo, id);
  }
});

test("catches the mistakes a builder would hit", () => {
  const cases = [
    [(p) => { p.parts.push({ id: "flux_capacitor", qty: 1, role: "x" }); }, /Unknown part/],
    [(p) => { p.parts.shift(); }, /exactly one microcontroller/],
    [(p) => { p.pins.find((x) => x.signal === "AOUT").gpio = 43; }, /no ADC/],
    [(p) => { p.pins.find((x) => x.part === "button_12mm" && x.unit === 2).gpio = 2; }, /GPIO2 is used by/],
    [(p) => { p.pins = p.pins.filter((x) => !(x.part === "button_12mm" && x.unit === 2)); }, /button_12mm #2 IN has no pin/],
    [(p) => { p.pins.find((x) => x.part === "bme280" && x.signal === "SDA").gpio = 7; }, /must be GPIO5/],
    [(p) => { p.pins.push({ part: "bme280", unit: 1, signal: "MISO", gpio: 8 }); }, /no signal "MISO"/],
    [(p) => { p.pins[0].gpio = 99; }, /not a usable pin/],
    [(p) => { p.parts.push({ id: "speaker", qty: 1, role: "sound" }); }, /needs the amp_i2s/],
  ];
  for (const [mutate, expected] of cases) {
    const p = clone();
    mutate(p);
    assert.match(validatePlan(p).join(" | "), expected);
  }
});

test("the firmware prompt carries the exact pin map", () => {
  const text = sketchPrompt(good);
  assert.match(text, /IN -> GPIO3 \(D2\)/);
  assert.match(text, /AOUT -> GPIO1 \(D0\)/);
});

test("the planted bug really breaks the sketch", () => {
  const src = "void setup(){ Serial.begin(115200); }\nvoid loop(){ delay(10); }";
  const bad = breakSketch(src);
  assert.notEqual(bad, src);
  assert.match(bad, /dealy\(/);
});

test("every recorded demo is a valid plan that compiled", () => {
  const dir = new URL("../web/demo/", import.meta.url);
  const runs = fs.readdirSync(dir).filter((f) => f.endsWith(".json"));
  assert.ok(runs.length >= 1);
  for (const f of runs) {
    const run = JSON.parse(fs.readFileSync(new URL(f, dir)));
    assert.deepEqual(validatePlan(run.plans.at(-1)), [], f);
    assert.equal(run.compiles.at(-1).ok, true, f);
    const bin = fs.readFileSync(new URL(run.compiles.at(-1).bin, dir));
    assert.equal(bin[0], 0xe9, `${f}: ESP image magic byte`);
    assert.equal(bin.readUInt16LE(12), 0x0009, `${f}: ESP32-S3 chip id`);
  }
});

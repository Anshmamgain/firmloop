import { test, before } from "node:test";
import assert from "node:assert/strict";
import opencascade from "replicad-opencascadejs";
import * as rc from "replicad";
import { build, layout, printable, stepAssembly, filamentGrams, LID } from "../web/lib/cad.js";
import { SELECTABLE } from "../web/lib/catalog.js";

before(async () => rc.setOC(await opencascade()));

const plant = { parts: [{ id: "xiao_esp32s3", qty: 1 }, { id: "soil_capacitive", qty: 1 }, { id: "oled_096", qty: 1 }, { id: "bme280", qty: 1 }, { id: "neopixel_ring12", qty: 1 }], enclosure: { color: "sage" } };
const everything = { parts: SELECTABLE.filter((k) => k !== "xiao_esp32s3_sense").map((id) => ({ id, qty: id === "button_12mm" ? 3 : 1 })) };

test("every part inside the box fits inside its walls", () => {
  for (const plan of [plant, everything]) {
    const L = layout(plan);
    for (const it of [...L.floor, ...L.lid]) {
      assert.ok(Math.abs(it.x) + it.w / 2 <= L.IW / 2 + 0.01, `${it.key} x`);
      assert.ok(Math.abs(it.y) + it.d / 2 <= L.ID / 2 + 0.01, `${it.key} y`);
      assert.ok(it.z >= 0 && it.z + it.h <= L.IH + 0.01, `${it.key} z`);
    }
  }
});

test("floor and lid parts do not overlap each other", () => {
  const L = layout(everything);
  for (const group of [L.floor, L.lid]) {
    for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
      const a = group[i], b = group[j];
      const apart = Math.abs(a.x - b.x) >= (a.w + b.w) / 2 - 0.01 || Math.abs(a.y - b.y) >= (a.d + b.d) / 2 - 0.01;
      assert.ok(apart, `${a.key} overlaps ${b.key}`);
    }
  }
});

test("builds solids and exports STEP and printable STLs", async () => {
  const built = build(rc, plant);
  assert.ok(built.parts.length > 10);
  assert.ok(rc.measureVolume(built.base) > 1000 && rc.measureVolume(built.lid) > 1000);
  const step = await stepAssembly(rc, built).arrayBuffer();
  assert.match(Buffer.from(step).subarray(0, 40).toString(), /ISO-10303-21/);
  const print = printable(built);
  const lidBox = print.lid.boundingBox.bounds;
  assert.ok(Math.abs(lidBox[0][2]) < 0.01 && Math.abs(lidBox[1][2] - LID) < 0.01, "lid prints flat on the bed");
  assert.ok(Math.abs(print.base.boundingBox.bounds[0][2]) < 0.01, "base sits on the bed");
  assert.ok((await print.base.blobSTL({ binary: true }).arrayBuffer()).byteLength > 10_000);
  const g = filamentGrams(rc, built);
  assert.ok(g > 10 && g < 200, `${g} g`);
});

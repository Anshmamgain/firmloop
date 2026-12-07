import { test } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { workbook, lineItems, total } from "../web/lib/sheet.js";

const plan = {
  name: "Doorbell", summary: "Rings.",
  parts: [{ id: "xiao_esp32s3", qty: 1, role: "brain" }, { id: "button_12mm", qty: 3, role: "press" }, { id: "oled_096", qty: 1, role: "screen" }],
  pins: [{ part: "button_12mm", unit: 1, signal: "IN", gpio: 2 }], missing: [{ name: "Doorbell wire", why: "To reach the door" }],
};

test("line items add cables, screws, filament and the missing parts", () => {
  const rows = lineItems(plan, 40);
  const ids = rows.map((r) => r.id);
  for (const id of ["usb_c_cable", "stemma_qt_cable", "jumper_wires", "m2_5_hardware", "enclosure", "missing"]) assert.ok(ids.includes(id), id);
  assert.equal(rows.find((r) => r.id === "button_12mm").buy, 1, "3 buttons come in one pack of 10");
});

test("the .xlsx opens and its total formula matches", async () => {
  const { buffer, total: t } = await workbook(ExcelJS, plan, 40);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ["Parts", "Wiring", "Build"]);
  const ws = wb.getWorksheet("Parts");
  let found = null;
  ws.eachRow((row) => { if (row.getCell(2).value === "Total") found = row.getCell(7).value; });
  assert.match(found.formula, /^SUM\(G6:G\d+\)$/);
  assert.equal(found.result, t);
  assert.equal(t, total(lineItems(plan, 40)));
});

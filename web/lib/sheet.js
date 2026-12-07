// The shopping list: every part with quantity, price and a link to buy it, as a real .xlsx with
// formulas (change a quantity and the totals follow). Pass in ExcelJS: the browser loads it from a
// CDN, the tests import it from npm.

import { BOARDS, CHECKED, PARTS } from "./catalog.js";

const PLA_PER_KG = 20; // USD, a typical 1 kg spool; an estimate, marked as one in the sheet

/** Rows for the sheet and the page. Claude's parts first, then wiring and hardware firmloop adds. */
export function lineItems(plan, grams) {
  const rows = [];
  for (const p of plan.parts || []) {
    const part = PARTS[p.id];
    if (!part) continue;
    const pack = part.pack || 1;
    rows.push({ id: p.id, part, role: p.role, qty: p.qty, buy: Math.ceil(p.qty / pack), price: part.price });
  }
  const ids = new Set(rows.map((r) => r.id));
  const i2c = rows.filter((r) => r.part.stemma).reduce((n, r) => n + r.qty, 0);
  const wired = rows.filter((r) => r.part.signals && !r.part.stemma && r.part.category !== "Microcontroller").length;
  const auto = [
    ["usb_c_cable", 1, "Powers and flashes the board"],
    i2c ? ["stemma_qt_cable", i2c, "Chains the I2C parts, no soldering"] : null,
    wired ? ["jumper_wires", 1, "Wires the other parts to the board"] : null,
    ["m2_5_hardware", 1, "Screws the lid on"],
  ].filter(Boolean);
  for (const [id, qty, role] of auto) {
    if (!ids.has(id)) rows.push({ id, part: PARTS[id], role, qty, buy: qty, price: PARTS[id].price });
  }
  if (grams) {
    rows.push({
      id: "enclosure", role: "Base and lid from the 3D design", qty: 1, buy: 1,
      price: Math.round((grams / 1000) * PLA_PER_KG * 100) / 100,
      part: { name: `3D printed enclosure, about ${grams} g of PLA`, category: "Enclosure", spec: `Estimate at $${PLA_PER_KG}/kg of filament`, vendor: "Your printer or a print service", url: "", stock: true },
      estimate: true,
    });
  }
  for (const m of plan.missing || []) {
    rows.push({ id: "missing", role: m.why, qty: 1, buy: 1, price: null, part: { name: m.name, category: "Not in catalog", spec: "Not in firmloop's checked catalog: find and price it yourself", vendor: "", url: "", stock: null } });
  }
  return rows;
}

export function total(rows) {
  return Math.round(rows.reduce((s, r) => s + (r.price || 0) * r.buy, 0) * 100) / 100;
}

export async function workbook(ExcelJS, plan, grams) {
  const rows = lineItems(plan, grams);
  const wb = new ExcelJS.Workbook();
  wb.creator = "firmloop";
  const ink = "FF0A0A0A", hair = "FFD4D4D4";
  const head = (ws, r) => {
    ws.getRow(r).eachCell((c) => {
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ink } };
      c.alignment = { vertical: "middle" };
    });
    ws.getRow(r).height = 20;
  };

  // ---- Parts ----
  const ws = wb.addWorksheet("Parts", { views: [{ state: "frozen", ySplit: 5 }] });
  ws.columns = [
    { width: 5 }, { width: 46 }, { width: 40 }, { width: 6 }, { width: 6 }, { width: 12 }, { width: 12 },
    { width: 14 }, { width: 46 }, { width: 13 }, { width: 50 },
  ];
  ws.getCell("A1").value = plan.name || "Device";
  ws.getCell("A1").font = { bold: true, size: 16 };
  ws.getCell("A2").value = plan.summary || "";
  ws.getCell("A3").value = `Prices and stock read from each vendor's product page on ${CHECKED}. Made with firmloop.`;
  ws.getCell("A3").font = { italic: true, color: { argb: "FF6E6E6E" } };
  ws.addRow([]);
  ws.addRow(["#", "Part", "What it does here", "Qty", "Buy", "Unit (USD)", "Total (USD)", "Vendor", "Link", `In stock ${CHECKED}`, "Spec"]);
  head(ws, 5);
  rows.forEach((r, i) => {
    const n = 6 + i;
    const row = ws.addRow([
      i + 1, r.part.name, r.role, r.qty, r.buy, r.price, null, r.part.vendor,
      r.part.url ? { text: r.part.url, hyperlink: r.part.url } : "", r.part.stock == null ? "" : r.part.stock ? "Yes" : "No", r.part.spec,
    ]);
    row.getCell(7).value = r.price == null ? "" : { formula: `E${n}*F${n}`, result: Math.round(r.price * r.buy * 100) / 100 };
    row.getCell(6).numFmt = row.getCell(7).numFmt = '"$"#,##0.00';
    if (r.part.url) row.getCell(9).font = { color: { argb: "FF0B57D0" }, underline: true };
    if (r.estimate || r.price == null) row.getCell(6).note = r.estimate ? "Estimate from the CAD volume" : "Not priced";
    row.eachCell((c) => { c.border = { bottom: { style: "thin", color: { argb: hair } } }; c.alignment = { vertical: "top", wrapText: c.col === 3 || c.col === 11 }; });
  });
  const last = 5 + rows.length, totalRow = ws.addRow(["", "Total", "", "", "", "", { formula: `SUM(G6:G${last})`, result: total(rows) }]);
  totalRow.font = { bold: true };
  totalRow.getCell(7).numFmt = '"$"#,##0.00';
  totalRow.getCell(7).border = { top: { style: "medium", color: { argb: ink } } };

  // ---- Wiring ----
  const b = BOARDS.xiao_esp32s3;
  const wsw = wb.addWorksheet("Wiring");
  wsw.columns = [{ width: 46 }, { width: 7 }, { width: 10 }, { width: 9 }, { width: 10 }, { width: 50 }];
  wsw.addRow(["Part", "Unit", "Signal", "GPIO", "Board pin", "Note"]);
  head(wsw, 1);
  for (const p of plan.pins || []) {
    const part = PARTS[p.part] || {};
    const note = part.bus === "i2c" ? "Shared I2C bus: use a STEMMA QT cable" : part.analog ? "Analog input" : "";
    wsw.addRow([part.name || p.part, p.unit, p.signal, p.gpio, b.pins[p.gpio] || "", note]);
  }
  wsw.addRow([]);
  wsw.addRow(["Power: every part's VIN or 3V goes to the board's 3V3 pin and GND to GND, except the servo (5V pin)."]);

  // ---- Build ----
  const wsb = wb.addWorksheet("Build");
  wsb.columns = [{ width: 6 }, { width: 100 }];
  [
    "Print base.stl and lid.stl in PLA at 0.2 mm layers. No supports needed: the lid prints face down.",
    "Wire each part to the board as the Wiring sheet says. I2C parts chain with STEMMA QT cables.",
    "Seat the board with its USB-C port in the port hole of the base.",
    "Flash the firmware from the firmloop page over USB-C (Chrome or Edge), or open the .ino in the Arduino IDE.",
    "Screw the lid on with four M2.5 screws.",
  ].forEach((t, i) => wsb.addRow([i + 1, t]));
  wsb.getColumn(2).alignment = { wrapText: true };

  return { buffer: await wb.xlsx.writeBuffer(), rows, total: total(rows) };
}

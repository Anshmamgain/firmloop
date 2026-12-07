// Turns a plan into a printable enclosure and a model of every part inside it.
//
// The layout is deterministic: Claude picks the parts, this file decides where they go, so the
// box always fits what is in it. Two steps:
//   layout(plan)        plain numbers: box size and where each part sits (no CAD kernel needed)
//   build(rc, plan)     solids, built with replicad (OpenCascade compiled to WebAssembly)
//
// Frame: millimetres, Z up. The inside of the box spans x in [-IW/2, IW/2], y in [-ID/2, ID/2],
// z from 0 (top of the floor) to IH (underside of the lid). The front wall is the -Y wall, the
// USB-C port is in the -X wall, cables for outside parts leave through the +X wall.

import { PARTS, COLORS } from "./catalog.js";

export const WALL = 2, FLOOR = 2, LID = 2, RADIUS = 4;
const GAP = 4;           // between parts
const CORNER = 7;        // keep-out band for the corner screw posts
const POST_R = 3, POST_INSET = 2.8, PILOT_R = 1.1, SCREW_R = 1.45;
const MAX_ROW = 82;      // wrap a row of parts beyond this length

/** Expand plan parts into one item per physical part that has a 3D model. */
export function items(plan) {
  const out = [];
  for (const p of plan.parts || []) {
    const part = PARTS[p.id];
    if (!part || !part.geo || part.geo.mount === "none") continue;
    const n = Math.max(1, Math.min(8, Math.round(p.qty || 1)));
    for (let i = 0; i < n; i++) out.push({ key: n > 1 ? `${p.id}_${i + 1}` : p.id, id: p.id, part, geo: part.geo });
  }
  // The MCU always goes first, against the left wall where its USB-C port is cut.
  out.sort((a, b) => (b.part.category === "Microcontroller") - (a.part.category === "Microcontroller"));
  return out;
}

function packRows(list, maxLen) {
  const rows = [];
  for (const it of list) {
    const row = rows[rows.length - 1];
    const len = row ? row.reduce((s, r) => s + r.w, 0) + GAP * row.length + it.w : it.w;
    if (!row || len > Math.max(maxLen, it.w)) rows.push([it]);
    else row.push(it);
  }
  return rows;
}

const rowLen = (row) => row.reduce((s, r) => s + r.w, 0) + GAP * (row.length - 1);
const rowDepth = (row) => Math.max(...row.map((r) => r.d));
const rowsDepth = (rows) => rows.reduce((s, r) => s + rowDepth(r), 0) + GAP * Math.max(0, rows.length - 1);

export function layout(plan) {
  const all = items(plan);
  const floor = [], lid = [], wall = [], external = [];
  for (const it of all) {
    const [w, d, h] = it.geo.size;
    const placed = { ...it, w, d, h };
    ({ floor, lid, wall, external })[it.geo.mount].push(placed);
    if (it.geo.camera) lid.unshift({ key: "camera", id: "camera", part: { name: "Camera (OV2640, on the Sense board)" }, geo: { mount: "lid", camera: true, cut: [{ circle: 4.2, at: [0, 0] }] }, w: 9, d: 9, h: 6 });
  }
  const cabled = [...external, ...floor.filter((f) => f.geo.cable)];

  const floorRows = packRows(floor, MAX_ROW);
  const lidRows = packRows(lid, MAX_ROW);
  const wallRow = wall;
  const wallLen = wallRow.length ? rowLen(wallRow) : 0;
  const wallInside = wallRow.length ? Math.max(...wallRow.map((w) => w.d + 4)) : 0;
  const front = Math.max(CORNER, wallInside + 2);

  const IW = Math.ceil(Math.max(
    floorRows.length ? Math.max(...floorRows.map(rowLen)) + 4 : 0,
    lidRows.length ? Math.max(...lidRows.map(rowLen)) + 8 : 0,
    wallLen + 2 * CORNER + 4,
    cabled.length * 9 + 2 * CORNER,
    44,
  ));
  const ID = Math.ceil(Math.max(rowsDepth(floorRows), rowsDepth(lidRows), 24) + front + CORNER);
  const floorTop = floor.length ? Math.max(...floor.map((f) => (f.geo.lift || 0) + f.h)) : 0;
  const lidDepth = lid.length ? Math.max(...lid.map((l) => l.h)) : 0;
  const wallH = wallRow.length ? Math.max(...wallRow.map((w) => w.h)) + 4 : 0;
  const IH = Math.ceil(Math.max(floorTop + lidDepth + 4, wallH, 18));

  const yLo = -ID / 2 + front, yHi = ID / 2 - CORNER;
  const place = (rows, z, centred) => {
    let y = yLo;
    rows.forEach((row, ri) => {
      const depth = rowDepth(row);
      let x = centred || ri > 0 ? -rowLen(row) / 2 : -IW / 2 + 0.4;
      for (const it of row) {
        it.x = x + it.w / 2;
        it.y = y + depth / 2;
        it.z = z(it);
        x += it.w + GAP;
      }
      y += depth + GAP;
    });
    // centre the block of rows in the free band
    const used = rowsDepth(rows), shift = (yHi - yLo - used) / 2;
    rows.flat().forEach((it) => { it.y += shift; });
  };
  place(floorRows, (it) => it.geo.lift || 0, false);
  place(lidRows, (it) => IH - it.h, true);
  let wx = -wallLen / 2;
  for (const it of wallRow) { it.x = wx + it.w / 2; it.y = -ID / 2 + it.d / 2 + 0.3; it.z = 2; wx += it.w + GAP; }
  let ex = IW / 2 + WALL + 8;
  for (const it of external) { it.x = ex + it.w / 2; it.y = 0; it.z = -FLOOR; ex += it.w + 8; }
  cabled.forEach((it, i) => { it.cableY = yLo + ((i + 1) * (yHi - yLo)) / (cabled.length + 1); });

  return {
    IW, ID, IH,
    W: IW + 2 * WALL, D: ID + 2 * WALL, H: IH + FLOOR + LID,
    reach: external.length ? ex - 8 : IW / 2 + WALL, // right-most point, outside parts included
    floor, lid, wall: wallRow, external, cabled,
    posts: [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([sx, sy]) => [sx * (IW / 2 - POST_INSET), sy * (ID / 2 - POST_INSET)]),
  };
}

// ------------------------------------------------------------------------------------------------
export function build(rc, plan) {
  const L = layout(plan);
  const { IW, ID, IH, W, D } = L;
  const box = (x0, y0, z0, x1, y1, z1) => rc.makeBox([x0, y0, z0], [x1, y1, z1]);
  const cyl = (r, h, at, dir = [0, 0, 1]) => rc.makeCylinder(r, h, at, dir);
  const rounded = (w, d, r, z, h) => rc.drawRoundedRectangle(w, d, r).sketchOnPlane("XY", z).extrude(h);
  const cutAll = (shape, tools) => tools.reduce((s, t) => s.cut(t), shape);

  // ---- base: shell, corner posts with pilot holes, port and cable holes, vents ----
  let base = rounded(W, D, RADIUS, -FLOOR, FLOOR + IH).cut(rounded(IW, ID, RADIUS - WALL, 0, IH + 1));
  for (const [px, py] of L.posts) base = base.fuse(cyl(POST_R, IH, [px, py, 0]));
  const baseCuts = L.posts.map(([px, py]) => cyl(PILOT_R, IH - 3, [px, py, 3.01]));
  const mcu = L.floor.find((f) => f.geo.usb);
  if (mcu) {
    const zc = (mcu.geo.lift || 0) + 2.8;
    baseCuts.push(box(-IW / 2 - WALL - 1, mcu.y - 5.5, zc - 3.2, -IW / 2 + 1, mcu.y + 5.5, zc + 3.2));
  }
  for (const it of L.cabled) baseCuts.push(cyl(3, WALL + 2, [IW / 2 - 1, it.cableY, IH / 2], [1, 0, 0]));
  for (const it of L.floor.filter((f) => f.geo.vent)) {
    for (let i = -2; i <= 2; i++) baseCuts.push(box(it.x + i * 4 - 1, ID / 2 - 1, 3, it.x + i * 4 + 1, ID / 2 + WALL + 1, Math.min(13, IH - 3)));
  }
  for (const it of L.wall) {
    const zc = it.z + it.h / 2;
    if (it.geo.eyes) {
      for (const s of [-1, 1]) baseCuts.push(cyl(it.geo.eyes.r + 0.4, WALL + 2, [it.x + (s * it.geo.eyes.spacing) / 2, -ID / 2 - WALL - 1, zc], [0, 1, 0]));
    }
    if (it.geo.grille) baseCuts.push(...grille(it.x, zc, it.geo.grille, (x, z, r) => cyl(r, WALL + 2, [x, -ID / 2 - WALL - 1, z], [0, 1, 0])));
  }
  base = cutAll(base, baseCuts);

  // ---- lid: plate with screw holes and a window or hole for every lid part ----
  let lid = rounded(W, D, RADIUS, IH, LID);
  const lidCuts = L.posts.map(([px, py]) => cyl(SCREW_R, LID + 2, [px, py, IH - 1]));
  const vcyl = (x, y, r) => cyl(r, LID + 2, [x, y, IH - 1]);
  for (const it of L.lid) {
    const g = it.geo;
    for (const c of g.cut || []) {
      const x = it.x + c.at[0], y = it.y + c.at[1];
      if (c.rect) lidCuts.push(box(x - c.rect[0] / 2, y - c.rect[1] / 2, IH - 1, x + c.rect[0] / 2, y + c.rect[1] / 2, IH + LID + 1));
      if (c.circle) lidCuts.push(vcyl(x, y, c.circle));
      if (c.holes) {
        const { r, n, pitch } = c.holes, o = ((n - 1) * pitch) / 2;
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) lidCuts.push(vcyl(x - o + i * pitch, y - o + j * pitch, r));
      }
    }
    if (g.ring) {
      const rr = (g.ring.od + g.ring.id) / 4;
      for (let i = 0; i < g.ring.leds; i++) {
        const a = (2 * Math.PI * i) / g.ring.leds;
        lidCuts.push(vcyl(it.x + rr * Math.cos(a), it.y + rr * Math.sin(a), 2.6));
      }
    }
    if (g.strip) {
      const o = ((g.strip.leds - 1) * g.strip.pitch) / 2;
      for (let i = 0; i < g.strip.leds; i++) lidCuts.push(vcyl(it.x - o + i * g.strip.pitch, it.y, 2.2));
    }
  }
  lid = cutAll(lid, lidCuts);

  // ---- parts ----
  // Each solid is tagged with the half of the box it travels with, so a viewer can lift the lid.
  const parts = [];
  const addTo = (group) => (it, shape, color, suffix = "") =>
    parts.push({ key: it.key, name: (it.part.name || it.id) + suffix, color, shape, group });
  for (const it of L.floor) floorPart(rc, it, addTo("base"), box, cyl);
  for (const it of L.lid) lidPart(rc, it, IH, addTo("lid"), box, cyl);
  for (const it of L.wall) wallPart(it, ID, addTo("base"), box, cyl);
  for (const it of L.external) externalPart(it, addTo("base"), box, cyl);

  const color = COLORS[plan.enclosure && plan.enclosure.color] || COLORS.white;
  return { layout: L, base, lid, parts, color };
}

function grille(xc, zc, g, make) {
  const out = [], pitch = g.r * 2 + 1.6;
  const nx = Math.max(1, Math.floor(g.w / pitch)), nz = Math.max(1, Math.floor(g.h / pitch));
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    out.push(make(xc - ((nx - 1) * pitch) / 2 + i * pitch, zc - ((nz - 1) * pitch) / 2 + j * pitch, g.r));
  }
  return out;
}

function floorPart(rc, it, add, box, cyl) {
  const g = it.geo, z0 = g.lift || 0, x0 = it.x - it.w / 2, y0 = it.y - it.d / 2;
  if (g.lift) add(it, box(x0 + 1, y0 + 1, 0, x0 + it.w - 1, y0 + it.d - 1, z0), "#d8d8d8", " standoff");
  if (g.usb) {
    add(it, box(x0, y0, z0, x0 + it.w, y0 + it.d, z0 + 1.2), g.color);
    add(it, box(it.x - 4, it.y - 6.5, z0 + 1.2, it.x + 8, it.y + 6.5, z0 + 3.6), g.top, " shield");
    add(it, box(x0 - 1.5, it.y - 4.5, z0 + 1.2, x0 + 6, it.y + 4.5, z0 + 4.4), "#9aa0a6", " USB-C");
    if (g.camera) add(it, box(x0, y0, z0 + 5, x0 + it.w, y0 + it.d, z0 + 6.2), "#2b2b2b", " expansion board");
    return;
  }
  if (it.id === "lipo_2000") {
    add(it, box(x0, y0, z0, x0 + it.w, y0 + it.d, z0 + it.h), g.color);
    return;
  }
  add(it, box(x0, y0, z0, x0 + it.w, y0 + it.d, z0 + 1.6), g.color);
  const inset = Math.min(it.w, it.d) * 0.2;
  add(it, box(x0 + inset, y0 + inset, z0 + 1.6, x0 + it.w - inset, y0 + it.d - inset, z0 + it.h), "#2a2a2a", " parts");
}

function lidPart(rc, it, IH, add, box, cyl) {
  const g = it.geo, top = IH, bot = IH - it.h, x0 = it.x - it.w / 2, y0 = it.y - it.d / 2;
  if (g.camera) {
    add(it, box(x0, y0, bot, x0 + it.w, y0 + it.d, top - 1), "#2b2b2b");
    add(it, cyl(3.5, LID + 1, [it.x, it.y, top - 1]), "#101010", " lens");
    return;
  }
  if (g.ring) {
    const ring = cyl(g.ring.od / 2, 1.6, [it.x, it.y, top - 3.2]).cut(cyl(g.ring.id / 2, 3, [it.x, it.y, top - 4]));
    add(it, ring, g.color);
    const rr = (g.ring.od + g.ring.id) / 4;
    for (let i = 0; i < g.ring.leds; i++) {
      const a = (2 * Math.PI * i) / g.ring.leds, x = it.x + rr * Math.cos(a), y = it.y + rr * Math.sin(a);
      add(it, box(x - 2.5, y - 2.5, top - 1.6, x + 2.5, y + 2.5, top), "#fafafa", ` LED ${i + 1}`);
    }
    return;
  }
  if (g.round) {
    add(it, cyl(it.w / 2, it.h, [it.x, it.y, bot]), g.color);
  } else {
    add(it, box(x0, y0, bot, x0 + it.w, y0 + it.d, bot + 1.6), g.color);
  }
  if (g.glass) add(it, box(it.x - g.glass[0] / 2, it.y - g.glass[1] / 2, bot + 1.6, it.x + g.glass[0] / 2, it.y + g.glass[1] / 2, top), "#050505", " screen");
  if (g.strip) {
    const o = ((g.strip.leds - 1) * g.strip.pitch) / 2;
    for (let i = 0; i < g.strip.leds; i++) {
      const x = it.x - o + i * g.strip.pitch;
      add(it, box(x - 2.5, it.y - 2.5, top - 1.6, x + 2.5, it.y + 2.5, top), "#fafafa", ` LED ${i + 1}`);
    }
  }
  if (g.dome) {
    const dome = rc.makeSphere(g.dome).translate([it.x, it.y, top]).cut(box(it.x - 20, it.y - 20, top - 20, it.x + 20, it.y + 20, top));
    add(it, box(x0, y0, bot, x0 + it.w, y0 + it.d, bot + 1.6), g.color);
    add(it, dome, "#f7f7f5", " lens");
  }
  if (g.cap) add(it, cyl(g.cap, top + LID + 1.5 - (bot + 1.6), [it.x, it.y, bot + 1.6]), "#1a1a1a", " cap");
  if (g.knob) {
    add(it, cyl(3, LID + 3, [it.x, it.y, top - 1]), "#b0b3b8", " shaft");
    add(it, cyl(g.knob.r, g.knob.h, [it.x, it.y, top + LID + 0.6]), "#1a1a1a", " knob");
  }
  if (!g.glass && !g.dome && !g.strip && !g.round && !g.cap && !g.knob) {
    add(it, box(x0 + 1, y0 + 1, bot + 1.6, x0 + it.w - 1, y0 + it.d - 1, top - 0.4), "#2a2a2a", " parts");
  }
}

function wallPart(it, ID, add, box, cyl) {
  const g = it.geo, x0 = it.x - it.w / 2, yIn = -ID / 2 + 0.3;
  add(it, box(x0, yIn, it.z, x0 + it.w, yIn + it.d, it.z + it.h), g.color);
  if (g.eyes) {
    const zc = it.z + it.h / 2;
    for (const s of [-1, 1]) add(it, cyl(g.eyes.r, g.eyes.depth, [it.x + (s * g.eyes.spacing) / 2, yIn + it.d, zc], [0, -1, 0]), "#c3c6cb", s < 0 ? " transmitter" : " receiver");
  }
}

function externalPart(it, add, box, cyl) {
  const g = it.geo, x0 = it.x - it.w / 2, y0 = it.y - it.d / 2, z0 = it.z;
  if (it.id === "servo") {
    add(it, box(x0, y0, z0, x0 + it.w, y0 + it.d, z0 + 22.5), g.color);
    add(it, box(x0 - 4.5, y0, z0 + 15.5, x0 + it.w + 4.5, y0 + it.d, z0 + 18), g.color, " tabs");
    add(it, cyl(2.4, 4, [x0 + 5.5, it.y, z0 + 22.5]), "#f2f2f2", " spline");
    add(it, box(x0 + 2, it.y - 2.5, z0 + 26.5, x0 + 24, it.y + 2.5, z0 + 28), "#f2f2f2", " horn");
    return;
  }
  if (it.id === "reed_switch") {
    add(it, box(x0, y0, z0, x0 + it.w, y0 + it.d, z0 + it.h), g.color);
    add(it, box(x0, y0 + it.d + 6, z0, x0 + it.w, y0 + 2 * it.d + 6, z0 + it.h), g.color, " magnet");
    return;
  }
  // soil probe and anything else: a board lying flat beside the box, its circuit at the far end
  add(it, box(x0, y0, z0, x0 + it.w, y0 + it.d, z0 + it.h), g.color);
  add(it, box(x0 + 3, y0 + it.d - 18, z0 + it.h, x0 + it.w - 3, y0 + it.d - 4, z0 + it.h + 2.5), "#2a2a2a", " circuit");
}

// ------------------------------------------------------------------------------------------------
// Exports. The lid is flipped onto its face so it prints without supports.
export function printable(built) {
  const H = built.layout.IH;
  const base = built.base.clone().translate([0, 0, FLOOR]);
  const lid = built.lid.clone().rotate(180, [0, 0, H + LID / 2], [1, 0, 0]).translate([0, 0, -H]);
  return { base, lid };
}

export function stepAssembly(rc, built) {
  const shapes = [
    { shape: built.base, name: "enclosure base", color: built.color },
    { shape: built.lid, name: "enclosure lid", color: built.color },
    ...built.parts.map((p) => ({ shape: p.shape, name: p.name, color: p.color })),
  ];
  return rc.exportSTEP(shapes);
}

/** Grams of filament for base + lid in PLA (1.24 g/cm3), from the real CAD volume. */
export function filamentGrams(rc, built) {
  const cm3 = (rc.measureVolume(built.base) + rc.measureVolume(built.lid)) / 1000;
  return Math.round(cm3 * 1.24);
}

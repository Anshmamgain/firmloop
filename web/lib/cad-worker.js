// Runs the CAD kernel (OpenCascade, compiled to WebAssembly) off the main thread, so the page keeps
// moving while the enclosure is built. Messages in:  {type: "build", id, plan}
// Messages out: ready | layout | mesh (one per solid, in build order) | files | done | error

import { build, printable, stepAssembly, filamentGrams } from "./cad.js";

const OC_JS = "https://cdn.jsdelivr.net/npm/replicad-opencascadejs@1.2.1/dist/replicad_single.js";
const OC_WASM = "https://cdn.jsdelivr.net/npm/replicad-opencascadejs@1.2.1/dist/replicad_single.wasm";
const REPLICAD = "https://cdn.jsdelivr.net/npm/replicad@1.2.1/+esm";

let rc = null;
const ready = (async () => {
  const [{ default: opencascade }, replicad] = await Promise.all([import(OC_JS), import(REPLICAD)]);
  replicad.setOC(await opencascade({ locateFile: () => OC_WASM }));
  rc = replicad;
  postMessage({ type: "ready" });
})().catch((e) => postMessage({ type: "error", error: "CAD kernel did not load: " + e.message }));

function meshOf(shape) {
  const m = shape.mesh({ tolerance: 0.05, angularTolerance: 0.3 });
  const e = shape.meshEdges({ tolerance: 0.05, angularTolerance: 0.3 });
  return {
    vertices: new Float32Array(m.vertices),
    normals: new Float32Array(m.normals),
    triangles: new Uint32Array(m.triangles),
    lines: new Float32Array(e.lines),
  };
}

function send(id, name, color, group, shape) {
  const mesh = meshOf(shape);
  postMessage({ type: "mesh", id, name, color, group, ...mesh },
    [mesh.vertices.buffer, mesh.normals.buffer, mesh.triangles.buffer, mesh.lines.buffer]);
}

onmessage = async ({ data }) => {
  if (data.type !== "build") return;
  const { id, plan } = data;
  try {
    await ready;
    const t0 = performance.now();
    const built = build(rc, plan);
    const L = built.layout;
    postMessage({ type: "layout", id, layout: { W: L.W, D: L.D, H: L.H, IH: L.IH, reach: L.reach } });
    send(id, "Enclosure base", built.color, "base", built.base);
    for (const p of built.parts) send(id, p.name, p.color, p.group, p.shape);
    send(id, "Enclosure lid", built.color, "lid", built.lid);
    const grams = filamentGrams(rc, built);
    const seconds = (performance.now() - t0) / 1000;
    postMessage({ type: "done", id, grams, seconds, solids: built.parts.length + 2 });

    const print = printable(built);
    const files = {
      step: await stepAssembly(rc, built).arrayBuffer(),
      base: await print.base.blobSTL({ binary: true }).arrayBuffer(),
      lid: await print.lid.blobSTL({ binary: true }).arrayBuffer(),
    };
    postMessage({ type: "files", id, files }, Object.values(files));
  } catch (e) {
    postMessage({ type: "error", id, error: e.message || String(e) });
  }
};

// A small three.js viewer: white solids with black outlines, like a technical drawing. Solids drop
// into place one by one as the CAD worker sends them, and the lid floats above the base so you
// can see every part inside.

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const ease = (t) => 1 - Math.pow(1 - t, 3);

export class Viewer {
  constructor(el) {
    this.el = el;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); // keeps frames savable as PNG
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    el.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(28, 1, 1, 5000);
    this.camera.up.set(0, 0, 1);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.enableZoom = false; // the mouse wheel scrolls the page; drag to turn the model
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.9;
    this.controls.addEventListener("start", () => { this.controls.autoRotate = false; });

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xd9d9d9, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-120, -160, 260);
    this.scene.add(sun);

    this.root = new THREE.Group();
    this.base = new THREE.Group();
    this.lid = new THREE.Group();
    this.root.add(this.base, this.lid);
    this.scene.add(this.root);

    this.queue = [];
    this.anims = [];
    this.lidLift = 0;
    this.lidTarget = 0;
    this.size = { W: 80, D: 60, H: 30 };
    this.frame(this.size);

    new ResizeObserver(() => this.resize()).observe(el);
    this.resize();
    this.renderer.setAnimationLoop((t) => this.tick(t));
  }

  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  clear() {
    for (const g of [this.base, this.lid]) {
      for (const c of [...g.children]) {
        g.remove(c);
        c.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
      }
    }
    this.queue = [];
    this.anims = [];
    this.lidLift = this.lidTarget = 0;
    this.lid.position.z = 0;
    this.controls.autoRotate = true;
  }

  frame({ W, D, H, reach = W / 2 }) {
    this.size = { W, D, H };
    this.lastFrame = { W, D, H, reach };
    const lift = H * 1.15 + 18, tall = H + lift + 4; // the lid floats above the base
    const wide = reach + W / 2, cx = (reach - W / 2) / 2; // outside parts sit to the right
    const r = Math.max(wide * 1.05, D * 1.05, tall * 1.5) * 1.75 + 30;
    this.camera.position.set(cx - r * 0.62, -r * 0.78, r * 0.5);
    this.controls.target.set(cx + W * 0.04, 0, tall * 0.42);
    this.camera.near = r / 50;
    this.camera.far = r * 20;
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  /** Queue a solid from the CAD worker. They appear one after another, `stagger` ms apart. */
  add(m, stagger = 110) {
    this.queue.push({ m, at: performance.now() + this.queue.length * stagger });
  }

  _spawn(m) {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(m.vertices, 3));
    geom.setAttribute("normal", new THREE.BufferAttribute(m.normals, 3));
    geom.setIndex(new THREE.BufferAttribute(m.triangles, 1));
    const mat = new THREE.MeshStandardMaterial({
      color: m.color, roughness: 0.72, metalness: 0.02, transparent: true, opacity: 0,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    });
    const mesh = new THREE.Mesh(geom, mat);
    const lineGeom = new THREE.BufferGeometry();
    lineGeom.setAttribute("position", new THREE.BufferAttribute(m.lines, 3));
    const lines = new THREE.LineSegments(lineGeom, new THREE.LineBasicMaterial({ color: 0x0f1f1a, transparent: true, opacity: 0 }));
    const obj = new THREE.Group();
    obj.add(mesh, lines);
    obj.position.z = 26;
    (m.group === "lid" ? this.lid : this.base).add(obj);
    this.anims.push({ obj, mats: [mat, lines.material], t0: performance.now(), dur: 520 });
    if (m.group === "lid" && m.name === "Enclosure lid") this.lidTarget = this.size.H * 1.15 + 18;
  }

  /** Lift the lid off (true) or close the box (false). */
  open(on) { this.lidTarget = on ? this.size.H * 1.15 + 18 : 0; }

  tick(now) {
    while (this.queue.length && this.queue[0].at <= now) this._spawn(this.queue.shift().m);
    this.anims = this.anims.filter((a) => {
      const k = Math.min(1, (now - a.t0) / a.dur), e = ease(k);
      a.obj.position.z = 26 * (1 - e);
      a.mats[0].opacity = Math.min(1, e * 1.4);
      a.mats[1].opacity = e * 0.9;
      if (k >= 1) { a.mats[0].transparent = false; a.mats[0].opacity = 1; }
      return k < 1;
    });
    this.lidLift += (this.lidTarget - this.lidLift) * 0.06;
    this.lid.position.z = this.lidLift;
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}

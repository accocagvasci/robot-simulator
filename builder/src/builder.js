// SPIKE Prime builder: choose parts from one set, snap them together, assign ports, save.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from "three-mesh-bvh";
import { fits, compatible, worldConn, nearestConns, seatOptions, engagedPairs } from "./snap.js";

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

const $ = (s) => document.querySelector(s);
const PARTS_URL = window.SPIKE_PARTS_URL || "../parts/";
const DEVICES = { "45601": "hub", "54675": "large motor", "54696": "medium motor", "37308": "colour sensor", "37316": "distance sensor", "37312": "force sensor" };
const deviceOf = (key) => { const k = Object.keys(DEVICES).find((d) => key.startsWith(d)); return k ? DEVICES[k] : null; };
const PORTS = ["A", "B", "C", "D", "E", "F"];

// ---------------------------------------------------------------- data + models
const DATA = await (await fetch(PARTS_URL + "parts.json")).json();
const PART = Object.fromEntries(DATA.parts.map((p) => [p.key, p]));
const loader = new GLTFLoader();
const modelCache = new Map();
function loadModel(key) {
  if (!modelCache.has(key)) {
    modelCache.set(key, fetch(`${PARTS_URL}models/${key}.json`).then((r) => r.json()).then(({ glb }) => new Promise((res, rej) => {
      const bin = atob(glb), buf = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      loader.parse(buf.buffer, "", (g) => {
        g.scene.traverse((o) => {
          if (!o.isMesh) return;
          o.geometry.computeVertexNormals();
          o.geometry.computeBoundsTree();
          const col = o.geometry.attributes.color;
          const alpha = col && col.itemSize === 4 ? col.getW(0) : 1;
          o.material = new THREE.MeshStandardMaterial({ vertexColors: !!col, color: col ? 0xffffff : 0x888888, roughness: 0.45, side: THREE.DoubleSide, transparent: alpha < 0.99, opacity: alpha < 0.99 ? Math.max(0.35, alpha) : 1 });
          o.castShadow = true; o.receiveShadow = false;
        });
        res(g.scene);
      }, rej);
    })));
  }
  return modelCache.get(key);
}

// ---------------------------------------------------------------- scene
const canvas = $("#stage");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
scene.background = new THREE.Color("#e9edf2");
const camera = new THREE.PerspectiveCamera(35, 1, 2, 5000);
camera.position.set(220, 200, 260);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 20, 0);
controls.enableDamping = true;
controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
scene.add(new THREE.HemisphereLight(0xffffff, 0x7c8594, 0.9));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(200, 400, 250); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
Object.assign(sun.shadow.camera, { left: -400, right: 400, top: 400, bottom: -400, near: 10, far: 1500 });
scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshStandardMaterial({ color: "#dfe4ea", roughness: 1 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; ground.name = "ground";
scene.add(ground);
const grid = new THREE.GridHelper(800, 100, "#b9c2cd", "#cfd6de"); grid.position.y = 0.05; scene.add(grid);
const world = new THREE.Group(); scene.add(world);
function resize() {
  const r = canvas.parentElement.getBoundingClientRect();
  renderer.setSize(r.width, r.height, false); camera.aspect = r.width / r.height; camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(canvas.parentElement);

// ---------------------------------------------------------------- state
let placed = []; // { id, key, pos:[x,y,z], quat:[x,y,z,w], port }
let links = []; // [[idA, connA], [idB, connB]]
let nextId = 1;
const objects = new Map(); // id -> THREE.Object3D
const undoStack = [], redoStack = [];
const snapshot = () => JSON.stringify({ placed, links, nextId });
function pushUndo() { undoStack.push(snapshot()); if (undoStack.length > 100) undoStack.shift(); redoStack.length = 0; }
async function restore(json) {
  const s = JSON.parse(json);
  placed = s.placed; links = s.links; nextId = s.nextId;
  world.clear(); objects.clear(); select(null);
  for (const p of placed) await addObject(p);
  refresh();
}
const matrixOf = (p) => new THREE.Matrix4().compose(new THREE.Vector3(...p.pos), new THREE.Quaternion(...p.quat), new THREE.Vector3(1, 1, 1));
const used = (key) => placed.filter((p) => p.key === key).length;
const remaining = (key) => PART[key].qty - used(key);

async function addObject(p) {
  const obj = (await loadModel(p.key)).clone(true);
  obj.userData.id = p.id;
  obj.position.set(...p.pos); obj.quaternion.set(...p.quat);
  obj.traverse((o) => { if (o.isMesh) o.userData.id = p.id; });
  world.add(obj); objects.set(p.id, obj);
  return obj;
}

// ---------------------------------------------------------------- parts bin
const ORDER = ["Hub, motors & sensors", "Beams, frames & panels", "Connectors", "Pins", "Axles", "Gears", "Wheels & tyres", "Bricks, plates & decoration"];
const cats = [...new Set(DATA.parts.map((p) => p.cat))].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
let catFilter = cats[0], query = "";
const thumbs = new Map();
$("#cats").innerHTML = cats.map((c) => `<option ${c === catFilter ? "selected" : ""}>${c}</option>`).join("") + `<option>All parts</option>`;
$("#cats").addEventListener("change", (e) => { catFilter = e.target.value; renderBin(); });
$("#find").addEventListener("input", (e) => { query = e.target.value.toLowerCase(); renderBin(); });
function renderBin() {
  const list = DATA.parts.filter((p) => (catFilter === "All parts" || p.cat === catFilter) && (!query || (p.name + p.colour + p.bricklink).toLowerCase().includes(query)));
  $("#bin").innerHTML = list.map((p) => {
    const left = remaining(p.key);
    return `<button class="pc ${left ? "" : "out"}" data-key="${p.key}" ${left ? "" : "disabled"} title="${esc(p.name)} (${esc(p.colour)})">
      <img alt="" src="${thumbs.get(p.key) || ""}" data-thumb="${p.key}"><span class="left">${left}/${p.qty}</span><span class="pn">${esc(p.name)}</span></button>`;
  }).join("") || `<p class="empty">No parts match.</p>`;
  queueThumbs(list.map((p) => p.key));
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
$("#bin").addEventListener("click", (e) => { const b = e.target.closest(".pc"); if (b && !b.disabled) startPlacing(b.dataset.key); });

const thumbR = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
thumbR.setSize(120, 90); thumbR.outputColorSpace = THREE.SRGBColorSpace; thumbR.toneMapping = THREE.ACESFilmicToneMapping;
const thumbScene = new THREE.Scene();
thumbScene.add(new THREE.HemisphereLight(0xffffff, 0x6f7889, 0.9));
const tl = new THREE.DirectionalLight(0xffffff, 1.5); tl.position.set(2, 3, 2.5); thumbScene.add(tl);
const thumbCam = new THREE.PerspectiveCamera(30, 4 / 3, 1, 2000);
let thumbQueue = [], thumbBusy = false;
function queueThumbs(keys) { thumbQueue.push(...keys.filter((k) => !thumbs.has(k) && !thumbQueue.includes(k))); pumpThumbs(); }
async function pumpThumbs() {
  if (thumbBusy) return; thumbBusy = true;
  while (thumbQueue.length) {
    const key = thumbQueue.shift();
    try {
      const obj = (await loadModel(key)).clone(true);
      thumbScene.add(obj);
      const box = new THREE.Box3().setFromObject(obj), c = box.getCenter(new THREE.Vector3()), r = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 4);
      thumbCam.position.copy(c).add(new THREE.Vector3(1, 0.8, 1.25).normalize().multiplyScalar(r / Math.tan((15 * Math.PI) / 180) * 1.05));
      thumbCam.near = r / 50; thumbCam.far = r * 50; thumbCam.updateProjectionMatrix(); thumbCam.lookAt(c);
      thumbR.render(thumbScene, thumbCam); thumbScene.remove(obj);
      const url = thumbR.domElement.toDataURL("image/png"); thumbs.set(key, url);
      document.querySelectorAll(`img[data-thumb="${key}"]`).forEach((im) => (im.src = url));
    } catch (err) { console.warn("thumb", key, err); }
  }
  thumbBusy = false;
}

// ---------------------------------------------------------------- placing
const ray = new THREE.Raycaster();
const mouse = new THREE.Vector2();
let ghost = null; // { key, obj, baseQ, spin, flip, gIdx, slide, target, opts, valid }
const ghostMat = (ok) => new THREE.MeshStandardMaterial({ color: ok ? "#2fbf71" : "#ff9f1c", transparent: true, opacity: 0.55, depthWrite: false });
const connViz = new THREE.Group(); scene.add(connViz);

async function startPlacing(key, keepQ) {
  cancelPlacing(); select(null);
  const obj = (await loadModel(key)).clone(true);
  obj.traverse((o) => { if (o.isMesh) { o.material = ghostMat(true); o.castShadow = false; o.raycast = () => {}; } });
  scene.add(obj);
  ghost = { key, obj, baseQ: keepQ ? keepQ.clone() : new THREE.Quaternion(), spin: 0, flip: false, gIdx: 0, slide: 0, target: null, opts: [], valid: false };
  setHint(`Placing: <b>${esc(PART[key].name)}</b>. Move over the robot to snap · click to place · <kbd>←</kbd><kbd>→</kbd><kbd>↑</kbd><kbd>↓</kbd> tilt the part first so it faces the way you want · <kbd>Tab</kbd> other hole · <kbd>R</kbd> turn · <kbd>F</kbd> flip · <kbd>S</kbd> slide · <kbd>Esc</kbd> cancel`);
  canvas.classList.add("placing"); $("#placebar").hidden = false;
  updateGhost();
}
function cancelPlacing() {
  if (ghost) { scene.remove(ghost.obj); ghost = null; }
  connViz.clear(); canvas.classList.remove("placing"); $("#placebar").hidden = true; setHint(defaultHint());
}
let lastPointer = null;
function pointerToRay(e) {
  const r = canvas.getBoundingClientRect();
  mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(mouse, camera);
}
function updateGhost() {
  if (!ghost || !lastPointer) return;
  pointerToRay(lastPointer);
  const hits = ray.intersectObjects([...objects.values()], true);
  const g = ghost, gconns = PART[g.key].conn;
  g.target = null; g.opts = []; g.valid = false;
  connViz.clear();
  if (hits.length) {
    const h = hits[0], id = h.object.userData.id, p = placed.find((x) => x.id === id);
    const M = matrixOf(p);
    const normal = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
    // Boxes of the placed parts, for a quick overlap test of each candidate placement.
    const others = [...objects.entries()].map(([oid, o]) => { const b = solidBox(o); shrink(b); return { oid, b }; });
    for (const near of nearestConns(PART[p.key].conn, M, h.point)) {
      const cands = gconns.map((c, i) => ({ c, i })).filter(({ c }) => compatible(c, near.w))
        .map((o) => ({ ...o, align: Math.abs(new THREE.Vector3(...o.c.b).sub(new THREE.Vector3(...o.c.a)).normalize().applyQuaternion(g.baseQ).dot(near.w.dir)) }));
      if (!cands.length) continue;
      // Respect the student's chosen direction: only the holes/pins that already point along the target axis,
      // unless none do (then all of them).
      const best = Math.max(...cands.map((c) => c.align));
      const pool = cands.filter((c) => c.align > best - 0.05);
      const local = localBox(g);
      const placements = [];
      for (const gc of pool) {
        const opts = seatOptions(near.w, gc.c, g.baseQ, g.spin, g.flip);
        for (const o of opts) {
          const wb = local.clone().applyMatrix4(new THREE.Matrix4().compose(o.t, o.q, new THREE.Vector3(1, 1, 1)));
          const centre = wb.getCenter(new THREE.Vector3());
          shrink(wb);
          const hit = others.find(({ oid, b }) => oid !== id && wb.intersectsBox(b) && !engagedPairs(gconns, new THREE.Matrix4().compose(o.t, o.q, new THREE.Vector3(1, 1, 1)), PART[placed.find((x) => x.id === oid).key].conn, matrixOf(placed.find((x) => x.id === oid))).length);
          placements.push({ ...o, gc, clash: !!hit, out: centre.clone().sub(h.point).dot(normal) });
        }
      }
      if (!placements.length) continue;
      // clean placements first, then the ones that stick out away from the surface
      placements.sort((a, b) => (a.clash - b.clash) || (b.out - a.out));
      const n = placements.length, k = (((g.gIdx + g.slide) % n) + n) % n, o = placements[k];
      g.obj.quaternion.copy(o.q); g.obj.position.copy(o.t);
      g.target = { id, conn: near.i, gconn: o.gc.i, k, n, clean: placements.filter((x) => !x.clash).length };
      g.valid = true;
      drawConn(near.w, "#e0245e");
      break;
    }
  }
  if (!g.target && hits.length) {
    // over the robot but no matching connection here: show where it is, but it can't be placed
    g.obj.quaternion.copy(g.baseQ); g.obj.position.copy(hits[0].point).addScaledVector(ray.ray.direction, -20);
    $("#snapinfo").textContent = "No matching hole, pin or axle here";
    g.obj.traverse((o) => { if (o.isMesh) o.material.color.set("#ff9f1c"); });
    return;
  }
  if (!g.target) {
    // free placement on the floor (first part, or anywhere off the robot)
    const t = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    if (t) {
      const q = g.baseQ.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (g.spin * Math.PI) / 2));
      g.obj.quaternion.copy(q); g.obj.position.set(0, 0, 0); g.obj.updateMatrixWorld(true);
      const box = solidBox(g.obj);
      g.obj.position.set(Math.round(t.x / 4) * 4, -box.min.y, Math.round(t.z / 4) * 4);
      g.valid = true;
    }
  }
  const ok = g.valid && !collides();
  g.obj.traverse((o) => { if (o.isMesh) o.material.color.set(ok ? "#2fbf71" : "#ff9f1c"); });
  $("#snapinfo").textContent = g.target ? `Snapped · option ${g.target.k + 1} of ${g.target.n}${g.target.clean ? ` (${g.target.clean} fit cleanly)` : " · all overlap something"}` : "On the floor";
}
function drawConn(w, colour) {
  const len = Math.max(w.len, 1);
  const m = new THREE.Mesh(new THREE.CylinderGeometry((w.r || 2.4) + 0.6, (w.r || 2.4) + 0.6, len, 24, 1, true), new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.6, depthTest: false, side: THREE.DoubleSide }));
  m.renderOrder = 20;
  m.position.copy(w.wa).add(w.wb).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), w.dir);
  connViz.add(m);
}
// Rough clash test: shrunken bounding boxes of the new part vs parts it doesn't connect to.
function collides() {
  if (!ghost) return false;
  ghost.obj.updateMatrixWorld(true);
  const gb = solidBox(ghost.obj); shrink(gb);
  for (const [id, obj] of objects) {
    if (ghost.target && id === ghost.target.id) continue;
    const b = solidBox(obj); shrink(b);
    if (gb.intersectsBox(b)) {
      // allow if the parts would actually be connected
      const p = placed.find((x) => x.id === id);
      const gm = new THREE.Matrix4().compose(ghost.obj.position, ghost.obj.quaternion, new THREE.Vector3(1, 1, 1));
      if (!engagedPairs(PART[ghost.key].conn, gm, PART[p.key].conn, matrixOf(p)).length) return true;
    }
  }
  return false;
}
// bounding box of the solid part, ignoring flexible cables (LDraw colour 511 = rubber cable)
function solidBox(obj) {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3();
  obj.traverse((o) => { if (o.isMesh && !/c511/.test(o.name + (o.parent ? o.parent.name : ""))) box.expandByObject(o); });
  return box;
}
const localBoxes = new Map();
function localBox(g) {
  if (!localBoxes.has(g.key)) {
    const q = g.obj.quaternion.clone(), pos = g.obj.position.clone();
    g.obj.quaternion.identity(); g.obj.position.set(0, 0, 0);
    localBoxes.set(g.key, solidBox(g.obj));
    g.obj.quaternion.copy(q); g.obj.position.copy(pos); g.obj.updateMatrixWorld(true);
  }
  return localBoxes.get(g.key).clone();
}
function shrink(b) { const s = b.getSize(new THREE.Vector3()).multiplyScalar(0.18); b.min.add(s); b.max.sub(s); }

async function placeGhost() {
  if (!ghost || !ghost.valid) return;
  if (collides() && !confirmClash()) return;
  if (remaining(ghost.key) <= 0) { toast("None of that part left in the set."); return; }
  pushUndo();
  const p = { id: nextId++, key: ghost.key, pos: ghost.obj.position.toArray().map(r2), quat: ghost.obj.quaternion.toArray().map(r6), port: null };
  const dev = deviceOf(p.key);
  if (dev && dev !== "hub") { const free = PORTS.find((x) => !placed.some((q) => q.port === x)); p.port = free || null; }
  placed.push(p);
  await addObject(p);
  recordLinks(p);
  settleOnFloor();
  const key = ghost.key, q = ghost.obj.quaternion.clone();
  refresh();
  if (remaining(key) > 0) startPlacing(key, ghost ? ghost.baseQ : q); else cancelPlacing();
}
let clashWarned = false;
function confirmClash() { if (clashWarned) return true; clashWarned = true; toast("That part looks like it overlaps another part. Click again to place it anyway."); return false; }
const r2 = (v) => Math.round(v * 100) / 100, r6 = (v) => Math.round(v * 1e6) / 1e6;
// keep the whole build standing on the floor (parts can't go under it)
function settleOnFloor() {
  if (!objects.size) return;
  let minY = Infinity;
  for (const o of objects.values()) minY = Math.min(minY, solidBox(o).min.y);
  if (Math.abs(minY) < 0.01) return;
  for (const p of placed) { p.pos[1] = r2(p.pos[1] - minY); objects.get(p.id).position.y = p.pos[1]; }
}
function recordLinks(p) {
  links = links.filter(([a, b]) => a[0] !== p.id && b[0] !== p.id);
  const M = matrixOf(p);
  for (const q of placed) {
    if (q.id === p.id) continue;
    for (const [i, j] of engagedPairs(PART[p.key].conn, M, PART[q.key].conn, matrixOf(q))) links.push([[p.id, i], [q.id, j]]);
  }
}

// ---------------------------------------------------------------- selecting
let selected = null;
const selBox = new THREE.BoxHelper(new THREE.Object3D(), "#e0245e"); selBox.visible = false; scene.add(selBox);
function select(id) {
  selected = id;
  if (id == null) { selBox.visible = false; $("#sel").hidden = true; return; }
  const obj = objects.get(id); selBox.setFromObject(obj); selBox.visible = true;
  const p = placed.find((x) => x.id === id), info = PART[p.key];
  const n = links.filter(([a, b]) => a[0] === id || b[0] === id).length;
  $("#sel").hidden = false;
  $("#selname").textContent = info.name;
  $("#selinfo").textContent = `${info.colour} · ${n} connection${n === 1 ? "" : "s"} · BrickLink ${info.bricklink}`;
}
$("#del").addEventListener("click", () => removePart(selected));
$("#move").addEventListener("click", () => { if (selected == null) return; const p = placed.find((x) => x.id === selected); const q = new THREE.Quaternion(...p.quat); removePart(selected); startPlacing(p.key, q); });
$("#dup").addEventListener("click", () => { if (selected == null) return; const p = placed.find((x) => x.id === selected); if (remaining(p.key) > 0) startPlacing(p.key, new THREE.Quaternion(...p.quat)); else toast("None of that part left in the set."); });
function removePart(id) {
  if (id == null) return;
  pushUndo();
  placed = placed.filter((p) => p.id !== id);
  links = links.filter(([a, b]) => a[0] !== id && b[0] !== id);
  const obj = objects.get(id); if (obj) world.remove(obj); objects.delete(id);
  select(null); refresh();
}

// ---------------------------------------------------------------- pointer + keys
let down = null;
canvas.addEventListener("pointermove", (e) => { lastPointer = e; if (ghost) updateGhost(); });
canvas.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY, e.button]; });
canvas.addEventListener("pointerup", (e) => {
  if (!down || down[2] !== 0 || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
  lastPointer = e;
  if (ghost) { updateGhost(); placeGhost(); return; }
  pointerToRay(e);
  const h = ray.intersectObjects([...objects.values()], true)[0];
  select(h ? h.object.userData.id : null);
});
addEventListener("keydown", (e) => {
  if (e.target.closest("input,select,textarea")) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if ((e.ctrlKey || e.metaKey) && k === "y") { e.preventDefault(); redo(); return; }
  if (ghost) {
    const axis = { arrowleft: [0, 1, 0, 1], arrowright: [0, 1, 0, -1], arrowup: [1, 0, 0, 1], arrowdown: [1, 0, 0, -1] }[k];
    if (k === "tab") { e.preventDefault(); ghost.gIdx++; ghost.slide = 0; }
    else if (k === "r") ghost.spin = (ghost.spin + 1) % 4;
    else if (k === "f") ghost.flip = !ghost.flip;
    else if (k === "s") ghost.slide++;
    else if (k === "escape") { cancelPlacing(); return; }
    else if (axis) { e.preventDefault(); ghost.gIdx = 0; ghost.slide = 0; ghost.baseQ.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(axis[0], axis[1], axis[2]), (axis[3] * Math.PI) / 2)); }
    else return;
    clashWarned = false;
    updateGhost();
    return;
  }
  if ((k === "delete" || k === "backspace") && selected != null) removePart(selected);
  if (k === "escape") select(null);
});
const rot = (ax, sign) => ghost && ghost.baseQ.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...ax), (sign * Math.PI) / 2));
for (const [id, fn] of Object.entries({ "#bt-tilt": () => rot([1, 0, 0], 1), "#bt-tilt2": () => rot([0, 0, 1], 1), "#bt-spin": () => rot([0, 1, 0], 1), "#bt-turn": () => ghost && (ghost.spin = (ghost.spin + 1) % 4), "#bt-flip": () => ghost && (ghost.flip = !ghost.flip), "#bt-conn": () => ghost && (ghost.gIdx++, (ghost.slide = 0)), "#bt-slide": () => ghost && ghost.slide++, "#bt-cancel": cancelPlacing }))
  $(id).addEventListener("click", () => { fn(); if (ghost) { ghost.gIdx = 0; ghost.slide = 0; } clashWarned = false; updateGhost(); });

// ---------------------------------------------------------------- undo, files
async function undo() { if (!undoStack.length) return; redoStack.push(snapshot()); await restore(undoStack.pop()); }
async function redo() { if (!redoStack.length) return; undoStack.push(snapshot()); await restore(redoStack.pop()); }
$("#undo").addEventListener("click", undo); $("#redo").addEventListener("click", redo);
$("#new").addEventListener("click", async () => { if (placed.length && !(await ask("Start a new robot? Your current build will be cleared (you can still undo)."))) return; pushUndo(); await restore(JSON.stringify({ placed: [], links: [], nextId: 1 })); });
$("#save").addEventListener("click", () => {
  const name = ($("#robotname").value || "my-robot").trim();
  const blob = new Blob([JSON.stringify({ app: "spike-sim-builder", version: 1, set: "45678", name, savedAt: new Date().toISOString(), placed, links, nextId }, null, 1)], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${name.replace(/[^\w-]+/g, "_")}.spikebuild.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast("Saved. Keep this file to keep working on your robot.");
});
$("#open").addEventListener("click", () => $("#file").click());
$("#file").addEventListener("change", async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const s = JSON.parse(await f.text());
    if (s.app !== "spike-sim-builder" || !Array.isArray(s.placed)) throw new Error("not a robot file");
    const bad = s.placed.find((p) => !PART[p.key]);
    if (bad) throw new Error("it uses a part that isn't in this set");
    pushUndo(); $("#robotname").value = s.name || "";
    await restore(JSON.stringify({ placed: s.placed, links: s.links || [], nextId: s.nextId || s.placed.length + 1 }));
    frameAll(); toast(`Opened ${s.name || f.name}.`);
  } catch (err) { toast(`Couldn't open that file: ${err.message}.`); }
  e.target.value = "";
});
function autosave() { try { localStorage.setItem("spike-sim-build", JSON.stringify({ placed, links, nextId, name: $("#robotname").value })); } catch {} }

// ---------------------------------------------------------------- ports + check
function renderPorts() {
  const devs = placed.filter((p) => deviceOf(p.key) && deviceOf(p.key) !== "hub");
  const hub = placed.find((p) => deviceOf(p.key) === "hub");
  $("#ports").innerHTML = (hub ? "" : `<p class="warn">Add the hub — every motor and sensor plugs into it.</p>`) +
    (devs.length ? devs.map((p) => {
      const clash = p.port && devs.some((q) => q !== p && q.port === p.port);
      return `<label class="prow ${clash ? "clash" : ""}"><span>${esc(deviceOf(p.key))} <small>#${p.id}</small></span>
      <select data-id="${p.id}"><option value="">—</option>${PORTS.map((x) => `<option ${p.port === x ? "selected" : ""}>${x}</option>`).join("")}</select></label>`;
    }).join("") : `<p class="muted">No motors or sensors yet.</p>`);
}
$("#ports").addEventListener("change", (e) => {
  const s = e.target.closest("select"); if (!s) return;
  pushUndo(); placed.find((p) => p.id === +s.dataset.id).port = s.value || null; refresh();
});
$("#ports").addEventListener("mouseover", (e) => { const s = e.target.closest("[data-id]"); if (s) select(+s.dataset.id); });
function groups() {
  const adj = new Map(placed.map((p) => [p.id, new Set()]));
  for (const [a, b] of links) { adj.get(a[0])?.add(b[0]); adj.get(b[0])?.add(a[0]); }
  const seen = new Set(), out = [];
  for (const p of placed) {
    if (seen.has(p.id)) continue;
    const g = [], st = [p.id]; seen.add(p.id);
    while (st.length) { const x = st.pop(); g.push(x); for (const y of adj.get(x)) if (!seen.has(y)) { seen.add(y); st.push(y); } }
    out.push(g);
  }
  return out.sort((a, b) => b.length - a.length);
}
$("#check").addEventListener("click", () => {
  const msgs = [];
  const hub = placed.find((p) => deviceOf(p.key) === "hub");
  const devs = placed.filter((p) => deviceOf(p.key) && deviceOf(p.key) !== "hub");
  const gs = groups();
  if (!placed.length) msgs.push(["bad", "Your robot is empty."]);
  if (!hub) msgs.push(["bad", "There's no hub. The hub is the robot's brain — add it first."]);
  if (gs.length > 1) msgs.push(["bad", `${gs.length - 1} loose piece group${gs.length > 2 ? "s are" : " is"} not connected to the main robot. Selected the first one for you.`]);
  for (const d of devs) if (!d.port) msgs.push(["bad", `The ${deviceOf(d.key)} (#${d.id}) isn't plugged into a port.`]);
  const byPort = {}; for (const d of devs) if (d.port) (byPort[d.port] ||= []).push(d);
  for (const [port, ds] of Object.entries(byPort)) if (ds.length > 1) msgs.push(["bad", `Port ${port} has ${ds.length} devices plugged in. Only one fits.`]);
  const motors = devs.filter((d) => deviceOf(d.key).includes("motor"));
  if (hub && motors.length < 2) msgs.push(["tip", "A driving robot usually needs two motors, one for each side."]);
  if (!msgs.some(([t]) => t === "bad")) msgs.unshift(["good", `Looks good: ${placed.length} parts, all connected${devs.length ? `, ${devs.length} device${devs.length > 1 ? "s" : ""} plugged in` : ""}.`]);
  $("#report").innerHTML = msgs.map(([t, m]) => `<li class="${t}">${esc(m)}</li>`).join("");
  if (gs.length > 1) select(gs[1][0]);
});

// ---------------------------------------------------------------- misc UI
function refresh() { renderBin(); renderPorts(); $("#count").textContent = `${placed.length} part${placed.length === 1 ? "" : "s"} used`; $("#report").innerHTML = ""; autosave(); if (selected != null && objects.has(selected)) select(selected); }
function setHint(h) { $("#hint").innerHTML = h; }
const defaultHint = () => placed.length ? "Pick a part from the bin · click a part on the robot to select it · drag to turn the view, right-drag to move it" : "Start with the <b>hub</b>: pick it from the bin, then click on the floor.";
let toastT; function toast(m) { const t = $("#toast"); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 3500); }
function ask(q) { return new Promise((res) => { const d = $("#ask"); $("#askq").textContent = q; d.hidden = false; $("#ask-yes").onclick = () => { d.hidden = true; res(true); }; $("#ask-no").onclick = () => { d.hidden = true; res(false); }; }); }
function frameAll() {
  if (!objects.size) return;
  const box = new THREE.Box3(); for (const o of objects.values()) box.expandByObject(o);
  const c = box.getCenter(new THREE.Vector3()), r = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 60);
  controls.target.copy(c); camera.position.copy(c).add(new THREE.Vector3(1, 0.8, 1.2).normalize().multiplyScalar(r * 3));
}
$("#frame").addEventListener("click", frameAll);
$("#helpbtn").addEventListener("click", () => ($("#help").hidden = !$("#help").hidden));
$("#expansion").addEventListener("change", (e) => { e.target.checked = false; toast("The Expansion Set will be added in a later version."); });

(function loop() { controls.update(); selBox.visible && selected != null && selBox.setFromObject(objects.get(selected)); renderer.render(scene, camera); requestAnimationFrame(loop); })();

// restore autosave
try {
  const s = JSON.parse(localStorage.getItem("spike-sim-build") || "null");
  if (s && s.placed && s.placed.every((p) => PART[p.key])) { $("#robotname").value = s.name || ""; await restore(JSON.stringify(s)); frameAll(); }
} catch {}
refresh(); setHint(defaultHint());
$("#loading").remove();

// test hooks (used by automated checks)
window.__builder = { get placed() { return placed; }, get links() { return links; }, PART, startPlacing, placeGhost, updateGhost, groups, matrixOf,
  setPointer: (x, y) => { lastPointer = { clientX: x, clientY: y }; updateGhost(); }, get ghost() { return ghost; }, camera, controls, frameAll, objects, V3: THREE.Vector3 };

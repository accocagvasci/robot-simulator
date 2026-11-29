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
const PARTS_URL = window.SPIKE_PARTS_URL ?? "../parts/";
const ROBOTS_URL = window.SPIKE_ROBOTS_URL ?? "../robots/";
let LIB = null, guide = null, camTween = null; // build-along state (see below)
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
  obj.userData.id = p.id; obj.userData.dev = !!deviceOf(p.key);
  obj.position.set(...p.pos); obj.quaternion.set(...p.quat);
  obj.traverse((o) => { if (o.isMesh) o.userData.id = p.id; });
  const dk = deviceOf(p.key);
  if (dk && dk !== "hub") { const ex = await cableExit(p.key); obj.traverse((o) => { if (o.isMesh && ex.hide.includes(o.name)) o.visible = false; }); }
  world.add(obj); objects.set(p.id, obj);
  return obj;
}

// ---------------------------------------------------------------- cables and hub ports
// Port sockets on the hub, hub-local mm (Y up). Seen from above with the USB end at the top:
// A, C, E down the left side, B, D, F down the right side.
const PORT_POS = { A: [-27.6, 26, -17.6], C: [-27.6, 26, 0], E: [-27.6, 26, 17.6], B: [27.6, 26, -17.6], D: [27.6, 26, 0], F: [27.6, 26, 17.6] };
const exits = new Map();
// where the cable leaves a motor/sensor (part-local), and which meshes are the loose cable + plug
async function cableExit(key) {
  if (exits.has(key)) return exits.get(key);
  const o = (await loadModel(key)).clone(true); o.updateMatrixWorld(true); o.userData.dev = true;
  const body = solidBox(o), centre = body.getCenter(new THREE.Vector3());
  let best = null, bd = Infinity; const v = new THREE.Vector3(), hide = new Set();
  o.traverse((m) => {
    if (!m.isMesh) return;
    if (m.name === "c511") {
      hide.add("c511");
      const a = m.geometry.attributes.position;
      for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i).applyMatrix4(m.matrixWorld); const d = body.distanceToPoint(v); if (d < bd) { bd = d; best = v.clone(); } }
    } else if (m.name === "c47" || m.name === "c334") {
      m.geometry.computeBoundingBox(); const c = m.geometry.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(m.matrixWorld);
      if (body.distanceToPoint(c) > 2) hide.add(m.name); // the plug, not part of the body
    }
  });
  const p = best || new THREE.Vector3(centre.x, body.max.y, centre.z);
  const d = p.clone().sub(body.clampPoint(p, new THREE.Vector3())); if (d.length() < 0.01) d.copy(p).sub(centre); d.normalize();
  const r = { p, d, hide: [...hide] }; exits.set(key, r); return r;
}
const hubPart = () => placed.find((q) => deviceOf(q.key) === "hub");
function portWorld(port) {
  const hub = hubPart(); if (!hub) return null;
  const M = matrixOf(hub), q = new THREE.Quaternion(...hub.quat), [x, y, z] = PORT_POS[port];
  return { p: new THREE.Vector3(x, y, z).applyMatrix4(M), n: new THREE.Vector3(Math.sign(x), 0, 0).applyQuaternion(q) };
}
function nearestFreePort(p, ex) {
  const hub = hubPart(); if (!hub) return null;
  const from = ex ? ex.p.clone().applyMatrix4(matrixOf(p)) : new THREE.Vector3(...p.pos);
  const free = PORTS.filter((x) => !placed.some((q) => q !== p && q.port === x));
  free.sort((a, b) => portWorld(a).p.distanceTo(from) - portWorld(b).p.distanceTo(from));
  return free[0] || null;
}
const cableGroup = new THREE.Group(); scene.add(cableGroup);
const portGroup = new THREE.Group(); scene.add(portGroup);
const cableMat = new THREE.MeshStandardMaterial({ color: "#dfe3e8", roughness: 0.75 });
const plugMat = new THREE.MeshStandardMaterial({ color: "#3b4148", roughness: 0.6 });
const loosePlugMat = new THREE.MeshStandardMaterial({ color: "#e5484d", roughness: 0.6 });
const labelTex = {};
function portTexture(port, state) {
  const k = port + state; if (labelTex[k]) return labelTex[k];
  const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d");
  const [bg, fg] = { free: ["#ffffff", "#1d232b"], used: ["#FAC80A", "#1d232b"], pick: ["#2d7dd2", "#ffffff"], mine: ["#2fbf71", "#ffffff"] }[state];
  g.fillStyle = bg; g.strokeStyle = "#1d232b"; g.lineWidth = 4; g.beginPath(); g.arc(32, 32, 28, 0, Math.PI * 2); g.fill(); g.stroke();
  g.fillStyle = fg; g.font = "bold 38px system-ui, Segoe UI, Arial"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(port, 32, 34);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return (labelTex[k] = t);
}
let cableSig = "", cableBusy = false, portPick = false; // portPick: a device is waiting to be plugged in
async function updateCables(force) {
  const sel = placed.find((q) => q.id === selected), selDev = sel && deviceOf(sel.key) && deviceOf(sel.key) !== "hub";
  const step = guide && guide.steps[guide.k];
  const sig = JSON.stringify([placed.map((q) => [q.id, q.pos, q.quat, q.port]), selected, step && step.cable ? step.port : 0]);
  if ((!force && sig === cableSig) || cableBusy) return;
  cableBusy = true; cableSig = sig;
  cableGroup.clear(); portGroup.clear();
  const hub = hubPart();
  for (const q of placed) {
    const dk = deviceOf(q.key); if (!dk || dk === "hub") continue;
    const ex = await cableExit(q.key), M = matrixOf(q), qq = new THREE.Quaternion(...q.quat);
    const p0 = ex.p.clone().applyMatrix4(M), d0 = ex.d.clone().applyQuaternion(qq);
    const pw = q.port && hub ? portWorld(q.port) : null;
    let pts, end, endDir;
    if (pw) {
      end = pw.p.clone().addScaledVector(pw.n, 5); endDir = pw.n.clone();
      const a = p0.clone().addScaledVector(d0, 16), b = end.clone().addScaledVector(pw.n, 20).add(new THREE.Vector3(0, 8, 0));
      const mid = a.clone().add(b).multiplyScalar(0.5).add(new THREE.Vector3(0, 10 + a.distanceTo(b) * 0.12, 0));
      pts = [p0, a, mid, b, end];
    } else {
      end = p0.clone().addScaledVector(d0, 28).add(new THREE.Vector3(0, -14, 0)); endDir = end.clone().sub(p0).normalize();
      pts = [p0, p0.clone().addScaledVector(d0, 14), end];
    }
    const curve = new THREE.CatmullRomCurve3(pts, false, "centripetal");
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 1.5, 8), cableMat);
    tube.raycast = () => {}; tube.castShadow = true; cableGroup.add(tube);
    const plug = new THREE.Mesh(new THREE.BoxGeometry(5, 7, 10), pw ? plugMat : loosePlugMat);
    plug.position.copy(end); plug.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), endDir); plug.raycast = () => {};
    cableGroup.add(plug);
  }
  if (hub) {
    const wanted = step && step.cable ? step.port : null;
    for (const port of PORTS) {
      const w = portWorld(port), user = placed.find((q) => q.port === port);
      const state = wanted === port ? "pick" : sel && sel.port === port && selDev ? "mine" : user ? "used" : (selDev && !guide) ? "pick" : "free";
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: portTexture(port, state), depthTest: false, transparent: true }));
      sp.position.copy(w.p).addScaledVector(w.n, 13); sp.scale.setScalar(state === "free" ? 9 : 11); sp.renderOrder = 40; sp.userData.port = port;
      portGroup.add(sp);
    }
  }
  cableBusy = false;
}
function portUnderPointer(e) {
  pointerToRay(e); ray.camera = camera;
  const h = ray.intersectObjects(portGroup.children, false)[0];
  return h ? h.object.userData.port : null;
}
function plugDevice(id, port) {
  const p = placed.find((q) => q.id === id); if (!p) return;
  pushUndo();
  const other = placed.find((q) => q.port === port && q.id !== id);
  if (other) { other.port = null; toast(`The ${deviceOf(other.key)} (#${other.id}) was unplugged from port ${port} — plug it in somewhere else.`); }
  p.port = port; refresh(); select(id);
}
// summary of what is plugged in where, for coding and missions
function portMap() {
  const m = {};
  for (const q of placed) if (q.port && deviceOf(q.key) !== "hub") m[q.port] = { device: deviceOf(q.key), part: q.key, id: q.id };
  return m;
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
  const list = DATA.parts.filter((p) => (query || catFilter === "All parts" || p.cat === catFilter) && (!query || (p.name + p.colour + p.bricklink).toLowerCase().includes(query)));
  $("#bin").innerHTML = list.map((p) => {
    const left = remaining(p.key);
    const need = guide && guide.steps[guide.k] && !guide.steps[guide.k].cable && guide.steps[guide.k].key === p.key;
    return `<button class="pc ${left ? "" : "out"} ${need ? "need" : ""}" data-key="${p.key}" ${left ? "" : "disabled"} title="${esc(p.name)} (${esc(p.colour)})">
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

// ---------------------------------------------------------------- snapping search
const ray = new THREE.Raycaster();
const mouse = new THREE.Vector2();
const I4 = new THREE.Vector3(1, 1, 1);
let lastPointer = null;
function pointerToRay(e) {
  const r = canvas.getBoundingClientRect();
  mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(mouse, camera);
}
// bounding box of the solid part, ignoring flexible cables (LDraw colour 511 = rubber cable)
// For motors and sensors, also ignore the plug at the end of the cable (clear shell colour 47, gold contacts 334).
function solidBox(obj) {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3(), dev = obj.userData.dev;
  obj.traverse((o) => { if (o.isMesh && o.name !== "c511" && !(dev && (o.name === "c47" || o.name === "c334"))) box.expandByObject(o); });
  return box;
}
const localBoxes = new Map();
async function localBox(key) {
  if (!localBoxes.has(key)) { const o = (await loadModel(key)).clone(true); o.userData.dev = !!deviceOf(key); localBoxes.set(key, solidBox(o)); }
  return localBoxes.get(key).clone();
}
function shrink(b) { const s = b.getSize(new THREE.Vector3()).multiplyScalar(0.18); b.min.add(s); b.max.sub(s); }

/**
 * Every way part `key` (oriented by baseQ) can attach at a hit on placed part hit.id.
 * Holes/pins that already point along the target axis are used first, so the student's chosen direction is kept.
 * Clean (non-overlapping) placements come first. skipId: a part to ignore (the one being moved/turned).
 */
function findPlacements(key, baseQ, hit, skipId, lbox) {
  const tp = placed.find((x) => x.id === hit.id); if (!tp) return null;
  const M = matrixOf(tp), gconns = PART[key].conn;
  const point = new THREE.Vector3(...hit.point), normal = new THREE.Vector3(...hit.normal);
  const others = [...objects.entries()].filter(([oid]) => oid !== skipId).map(([oid, o]) => { const b = solidBox(o); shrink(b); return { oid, b }; });
  for (const near of nearestConns(PART[tp.key].conn, M, point)) {
    const cands = gconns.map((c, i) => ({ c, i })).filter(({ c }) => compatible(c, near.w))
      .map((o) => ({ ...o, align: Math.abs(new THREE.Vector3(...o.c.b).sub(new THREE.Vector3(...o.c.a)).normalize().applyQuaternion(baseQ).dot(near.w.dir)) }));
    if (!cands.length) continue;
    const best = Math.max(...cands.map((c) => c.align));
    const pool = cands.filter((c) => c.align > best - 0.05);
    const list = [];
    for (const gc of pool) for (const flip of [false, true]) for (const o of seatOptions(near.w, gc.c, baseQ, 0, flip)) {
      if (list.some((x) => x.t.distanceTo(o.t) < 0.05 && x.q.angleTo(o.q) < 0.01)) continue;
      const m = new THREE.Matrix4().compose(o.t, o.q, I4);
      const wb = lbox.clone().applyMatrix4(m), centre = wb.getCenter(new THREE.Vector3()); shrink(wb);
      const clash = others.some(({ oid, b }) => oid !== hit.id && wb.intersectsBox(b) && !engagedPairs(gconns, m, PART[placed.find((x) => x.id === oid).key].conn, matrixOf(placed.find((x) => x.id === oid))).length);
      list.push({ ...o, gc, flip, clash, out: centre.sub(point).dot(normal) });
    }
    if (!list.length) continue;
    list.sort((a, b) => (a.clash - b.clash) || (b.out - a.out));
    return { list, near, clean: list.filter((x) => !x.clash).length };
  }
  return null;
}

// ---------------------------------------------------------------- placing (part follows the pointer)
let ghost = null; // { key, obj, baseQ, idx, target, valid, lbox, moving }
const ghostMat = () => new THREE.MeshStandardMaterial({ color: "#2fbf71", transparent: true, opacity: 0.55, depthWrite: false });
const connViz = new THREE.Group(); scene.add(connViz);
const dotGeo = new THREE.SphereGeometry(1.8, 10, 8), dotMat = new THREE.MeshBasicMaterial({ color: "#ff8a00", depthTest: false, transparent: true, opacity: 0.85 });

async function startPlacing(key, keepQ, moving = null) {
  cancelPlacing(); select(null);
  const obj = (await loadModel(key)).clone(true);
  obj.traverse((o) => { if (o.isMesh) { o.material = ghostMat(); o.castShadow = false; o.raycast = () => {}; } });
  obj.userData.dev = !!deviceOf(key);
  scene.add(obj);
  ghost = { key, obj, baseQ: keepQ ? keepQ.clone() : new THREE.Quaternion(), idx: 0, target: null, valid: false, lbox: await localBox(key), moving };
  setHint(`Placing <b>${esc(PART[key].name)}</b> · move over the robot until it turns <b style="color:#1f9d5c">green</b> · <b>scroll</b> for other ways it fits · <b>click</b> to place · <b>right-click</b> to cancel`);
  canvas.classList.add("placing"); $("#placebar").hidden = false;
  updateGhost();
}
function cancelPlacing(restoreMove = true) {
  if (ghost) {
    scene.remove(ghost.obj);
    const m = ghost.moving; ghost = null;
    if (m && restoreMove) undo(); // a part being moved goes back where it was
  }
  connViz.clear(); canvas.classList.remove("placing"); $("#placebar").hidden = true; setHint(defaultHint());
}
function showDots(p) {
  // free-looking connection points on the hovered part that the held part could use
  const M = matrixOf(p), gconns = PART[ghost.key].conn;
  const pts = PART[p.key].conn.filter((c) => gconns.some((g) => compatible(g, c))).map((c) => new THREE.Vector3(...c.a).add(new THREE.Vector3(...c.b)).multiplyScalar(0.5).applyMatrix4(M));
  if (!pts.length) return;
  const inst = new THREE.InstancedMesh(dotGeo, dotMat, pts.length);
  pts.forEach((v, i) => inst.setMatrixAt(i, new THREE.Matrix4().makeTranslation(v.x, v.y, v.z)));
  inst.renderOrder = 15; inst.raycast = () => {};
  connViz.add(inst);
}
function updateGhost() {
  if (!ghost || !lastPointer) return;
  pointerToRay(lastPointer);
  const g = ghost;
  if (guide && guideUpdate(g)) return;
  const hits = ray.intersectObjects([...objects.values()], true);
  g.target = null; g.valid = false; connViz.clear();
  let status = "";
  if (hits.length) {
    const h = hits[0], id = h.object.userData.id;
    const normal = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
    const hit = { id, point: h.point.toArray(), normal: normal.toArray() };
    showDots(placed.find((x) => x.id === id));
    const res = findPlacements(g.key, g.baseQ, hit, null, g.lbox);
    if (res) {
      const n = res.list.length, k = ((g.idx % n) + n) % n, o = res.list[k];
      g.obj.quaternion.copy(o.q); g.obj.position.copy(o.t);
      g.target = { ...hit, k, n, clean: res.clean, clash: o.clash };
      g.valid = true;
      drawConn(res.near.w, "#e0245e");
      status = `Fits · way ${k + 1} of ${n}${res.clean ? (o.clash ? " · this way overlaps another part" : "") : " · every way overlaps another part"} · scroll for more`;
    } else {
      g.obj.quaternion.copy(g.baseQ); g.obj.position.copy(h.point).addScaledVector(ray.ray.direction, -20);
      status = "No matching hole, pin or axle here";
    }
  } else {
    const t = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    if (t) {
      g.obj.quaternion.copy(g.baseQ); g.obj.position.set(0, 0, 0);
      const box = solidBox(g.obj);
      g.obj.position.set(Math.round(t.x / 4) * 4, -box.min.y, Math.round(t.z / 4) * 4);
      g.valid = true;
      status = placed.length ? "On the floor (not connected to your robot)" : "On the floor · click to put it down";
    }
  }
  const ok = g.valid && !(g.target && g.target.clash);
  g.obj.traverse((o) => { if (o.isMesh) o.material.color.set(ok ? "#2fbf71" : "#ff9f1c"); });
  $("#snapinfo").textContent = status;
}
function drawConn(w, colour) {
  const len = Math.max(w.len, 1);
  const m = new THREE.Mesh(new THREE.CylinderGeometry((w.r || 2.4) + 0.6, (w.r || 2.4) + 0.6, len, 24, 1, true), new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.6, depthTest: false, side: THREE.DoubleSide }));
  m.renderOrder = 20; m.raycast = () => {};
  m.position.copy(w.wa).add(w.wb).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), w.dir);
  connViz.add(m);
}
const r2 = (v) => Math.round(v * 100) / 100, r6 = (v) => Math.round(v * 1e6) / 1e6;
let clashWarned = false;
async function placeGhost() {
  if (guide && ghost) return guidePlace(false);
  if (!ghost || !ghost.valid) return false;
  if (ghost.target && ghost.target.clash) {
    if (!clashWarned) { clashWarned = true; toast("That way overlaps another part. Scroll for a way that fits, or click again to place it anyway."); return false; }
  }
  clashWarned = false;
  if (!ghost.moving && remaining(ghost.key) <= 0) { toast("None of that part left in the set."); return false; }
  if (!ghost.moving) pushUndo();
  const g = ghost;
  const p = { id: g.moving ? g.moving.id : nextId++, key: g.key, pos: g.obj.position.toArray().map(r2), quat: g.obj.quaternion.toArray().map(r6),
    port: g.moving ? g.moving.port : null, base: g.baseQ.toArray().map(r6), idx: g.target ? g.target.k : 0,
    att: g.target ? { id: g.target.id, point: g.target.point.map(r2), normal: g.target.normal.map(r6) } : null };
  const dev = deviceOf(p.key);
  if (!g.moving && dev && dev !== "hub") p.port = nearestFreePort(p, await cableExit(p.key));
  placed.push(p);
  await addObject(p);
  recordLinks(p);
  settleOnFloor();
  cancelPlacing(false);
  refresh();
  select(p.id);
  return true;
}
// nothing may go through the floor: if a part ends up below it, the whole build is pushed up.
// The build is never pulled down automatically, so a lifted robot stays lifted (use "Put on floor").
function settleOnFloor() {
  if (!objects.size) return;
  let minY = Infinity;
  for (const o of objects.values()) minY = Math.min(minY, solidBox(o).min.y);
  if (minY < -0.01) moveParts(placed.map((p) => p.id), -minY);
}
// move a set of parts straight up/down together (connections between them are kept)
function moveParts(ids, dy) {
  const set = new Set(ids);
  for (const p of placed) {
    if (!set.has(p.id)) continue;
    p.pos[1] = r2(p.pos[1] + dy); objects.get(p.id).position.y = p.pos[1];
    if (p.att) { if (set.has(p.att.id)) p.att.point[1] = r2(p.att.point[1] + dy); else p.att = null; }
  }
}
const groupOf = (id) => groups().find((g) => g.includes(id)) || [id];
function lowestY(ids) { let m = Infinity; for (const id of ids) m = Math.min(m, solidBox(objects.get(id)).min.y); return m; }
function putOnFloor() {
  if (!placed.length) return;
  pushUndo();
  for (const g of groups()) { const m = lowestY(g); if (Math.abs(m) > 0.01) moveParts(g, -m); }
  for (const p of placed) recordLinks(p);
  refresh(); if (selected != null) select(selected);
  toast("Everything is back on the floor.");
}
function liftRobot(dy = 48) {
  if (!placed.length) return;
  pushUndo(); moveParts(placed.map((p) => p.id), dy); refresh(); if (selected != null) select(selected);
  toast("Lifted. Turn the view (or press Below) to see underneath and add parts there.");
}
// parts that hang off part `id` (attached to it, or to something attached to it)
function descendants(id) {
  const out = [], seen = new Set([id]); let frontier = [id];
  while (frontier.length) {
    const next = [];
    for (const q of placed) if (q.att && frontier.includes(q.att.id) && !seen.has(q.id)) { seen.add(q.id); out.push(q); next.push(q.id); }
    frontier = next;
  }
  return out;
}
// after part p moved from matrix `before`, carry its attached parts along rigidly
function carryAttached(p, before) {
  const D = matrixOf(p).multiply(before.clone().invert()), Dq = new THREE.Quaternion().setFromRotationMatrix(D);
  const kids = descendants(p.id);
  for (const q of kids) {
    const M = D.clone().multiply(matrixOf(q)), t = new THREE.Vector3(), r = new THREE.Quaternion(), sc = new THREE.Vector3();
    M.decompose(t, r, sc);
    q.pos = t.toArray().map(r2); q.quat = r.toArray().map(r6);
    if (q.base) q.base = Dq.clone().multiply(new THREE.Quaternion(...q.base)).toArray().map(r6);
    const o = objects.get(q.id); o.position.copy(t); o.quaternion.copy(r);
    if (q.att) { q.att.point = new THREE.Vector3(...q.att.point).applyMatrix4(D).toArray().map(r2); q.att.normal = new THREE.Vector3(...q.att.normal).applyQuaternion(Dq).toArray().map(r6); }
  }
  for (const q of kids) recordLinks(q);
}
function recordLinks(p) {
  links = links.filter(([a, b]) => a[0] !== p.id && b[0] !== p.id);
  const M = matrixOf(p);
  for (const q of placed) {
    if (q.id === p.id) continue;
    for (const [i, j] of engagedPairs(PART[p.key].conn, M, PART[q.key].conn, matrixOf(q))) links.push([[p.id, i], [q.id, j]]);
  }
}

// ---------------------------------------------------------------- turning and re-seating a placed part
async function reseat(p, base, idx) {
  // try to attach part p, oriented by `base`, at its stored attachment; returns true on success
  const obj = objects.get(p.id), lbox = await localBox(p.key);
  if (p.att && placed.some((x) => x.id === p.att.id)) {
    const res = findPlacements(p.key, base, p.att, p.id, lbox);
    if (!res) return false;
    const n = res.list.length;
    let k = ((idx % n) + n) % n;
    if (res.list[k].clash && res.clean && idx === 0) k = 0; // list is sorted clean-first
    const o = res.list[k];
    p.quat = o.q.toArray().map(r6); p.pos = o.t.toArray().map(r2); p.base = base.toArray().map(r6); p.idx = k;
    obj.quaternion.copy(o.q); obj.position.copy(o.t);
    return { clash: o.clash, k, n };
  }
  // on the floor: turn about its own centre, then sit it on the floor
  const c = solidBox(obj).getCenter(new THREE.Vector3());
  obj.quaternion.copy(base); obj.position.set(0, 0, 0);
  const b = solidBox(obj), lc = b.getCenter(new THREE.Vector3());
  obj.position.set(c.x - lc.x, Math.max(c.y - lc.y, -b.min.y), c.z - lc.z);
  p.quat = obj.quaternion.toArray().map(r6); p.pos = obj.position.toArray().map(r2); p.base = base.toArray().map(r6); p.idx = 0;
  return { clash: false, k: 0, n: 1 };
}
let rotating = false; // true while a ring drag is in progress (so the drag makes a single undo step)
async function rotateSelected(axis, steps) {
  const p = placed.find((x) => x.id === selected); if (!p) return;
  const before = snapshot();
  if (!rotating) pushUndo(); // one undo step per ring drag
  const base = new THREE.Quaternion().setFromAxisAngle(axis, (steps * Math.PI) / 2).multiply(new THREE.Quaternion(...(p.base || p.quat)));
  const M0 = matrixOf(p);
  const r = await reseat(p, base, 0);
  if (!r) { await restore(before); if (!rotating) undoStack.pop(); select(p.id); toast("It can't turn that way and stay attached here."); return; }
  carryAttached(p, M0); recordLinks(p); settleOnFloor(); refresh(); select(p.id);
  if (r.clash) toast("Turned, but it now overlaps another part. Scroll over it for another way, or turn it again.");
}
async function cycleSelected(dir) {
  const p = placed.find((x) => x.id === selected); if (!p || !p.att) return;
  pushUndo();
  const M0 = matrixOf(p);
  const r = await reseat(p, new THREE.Quaternion(...(p.base || p.quat)), (p.idx || 0) + dir);
  if (!r) return;
  carryAttached(p, M0); recordLinks(p); settleOnFloor(); refresh(); select(p.id);
  $("#selinfo").textContent += ` · way ${r.k + 1} of ${r.n}${r.clash ? " (overlaps)" : ""}`;
}

// ---------------------------------------------------------------- selection, rotation rings, action bar
let selected = null;
const selBox = new THREE.Box3Helper(new THREE.Box3(), 0xe0245e); selBox.visible = false; scene.add(selBox);
const gizmo = new THREE.Group(); gizmo.visible = false; scene.add(gizmo);
const RING_AXES = [["x", new THREE.Vector3(1, 0, 0), "#e5484d"], ["y", new THREE.Vector3(0, 1, 0), "#2fbf71"], ["z", new THREE.Vector3(0, 0, 1), "#2d7dd2"]];
for (const [name, axis, colour] of RING_AXES) {
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.035, 10, 96), new THREE.MeshBasicMaterial({ color: colour, depthTest: false, transparent: true, opacity: 0.9 }));
  const grab = new THREE.Mesh(new THREE.TorusGeometry(1, 0.12, 8, 48), new THREE.MeshBasicMaterial({ visible: false }));
  for (const m of [ring, grab]) { m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis); m.renderOrder = 30; m.userData.ring = name; }
  ring.userData.axis = grab.userData.axis = axis;
  gizmo.add(ring, grab);
}
// yellow up/down arrow: drag to lift or lower the selected part and everything connected to it
const liftMat = new THREE.MeshBasicMaterial({ color: "#f5b301", depthTest: false, transparent: true, opacity: 0.95 });
const lift = new THREE.Group(); lift.position.y = 1.04;
{
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.26, 12), liftMat); shaft.position.y = 0.17;
  const up = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.16, 16), liftMat); up.position.y = 0.38;
  const dn = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.16, 16), liftMat); dn.position.y = -0.04; dn.rotation.x = Math.PI;
  const grab = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.6, 8), new THREE.MeshBasicMaterial({ visible: false })); grab.position.y = 0.17;
  for (const m of [shaft, up, dn, grab]) { m.renderOrder = 31; m.userData.lift = true; lift.add(m); }
}
gizmo.add(lift);
function placeGizmo() {
  if (selected == null || !objects.has(selected) || ghost) { gizmo.visible = false; $("#selbar").hidden = true; return; }
  const b = solidBox(objects.get(selected)), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
  selBox.box.copy(b);
  const r = Math.max(s.x, s.y, s.z) * 0.62 + 10;
  gizmo.position.copy(c); gizmo.scale.setScalar(r); gizmo.visible = true;
  // floating action bar under the part (the lift arrow sits above it)
  const top = c.clone(); top.y = b.min.y - r * 0.15; top.project(camera);
  const rc = canvas.getBoundingClientRect(), bar = $("#selbar");
  bar.hidden = false;
  bar.style.left = `${Math.min(Math.max(((top.x + 1) / 2) * rc.width, 120), rc.width - 120)}px`;
  bar.style.top = `${Math.min(Math.max(((1 - top.y) / 2) * rc.height + 14, 8), rc.height - 60)}px`;
}
function select(id) {
  selected = id;
  if (id == null || !objects.has(id)) { selected = null; selBox.visible = false; $("#sel").hidden = true; return; }
  selBox.box.copy(solidBox(objects.get(id))); selBox.visible = true;
  const p = placed.find((x) => x.id === id), info = PART[p.key];
  const n = links.filter(([a, b]) => a[0] === id || b[0] === id).length;
  $("#sel").hidden = false;
  $("#selname").textContent = info.name;
  $("#selinfo").textContent = `${info.colour} · ${n} connection${n === 1 ? "" : "s"}`;
  const dk = deviceOf(p.key), isDev = dk && dk !== "hub";
  $("#plug").hidden = !isDev;
  if (isDev) $("#plugbtns").innerHTML = PORTS.map((x) => { const u = placed.find((q) => q.port === x && q.id !== id); return `<button data-port="${x}" class="${p.port === x ? "on" : ""}" title="${u ? `Used by ${esc(deviceOf(u.key))} #${u.id}` : "Free"}">${x}${u ? "•" : ""}</button>`; }).join("") + `<button data-port="" title="Unplug">✕</button>`;
  if (!ghost) setHint("Drag the yellow <b>arrow</b> to lift it (and what's attached) · drag a coloured <b>ring</b> to turn it · <b>scroll</b> over it for other ways it fits · <b>drag the part</b> to move it · right-click to deselect");
}
function removePart(id) {
  if (id == null) return;
  pushUndo();
  placed = placed.filter((p) => p.id !== id);
  links = links.filter(([a, b]) => a[0] !== id && b[0] !== id);
  for (const p of placed) if (p.att && p.att.id === id) p.att = null;
  const obj = objects.get(id); if (obj) world.remove(obj); objects.delete(id);
  select(null); refresh();
}
async function pickUp(id) {
  // drag-to-move: take the part off and carry it
  const p = placed.find((x) => x.id === id); if (!p) return;
  pushUndo();
  placed = placed.filter((x) => x.id !== id);
  links = links.filter(([a, b]) => a[0] !== id && b[0] !== id);
  const obj = objects.get(id); if (obj) world.remove(obj); objects.delete(id);
  select(null); refresh();
  await startPlacing(p.key, new THREE.Quaternion(...(p.base || p.quat)), { id: p.id, port: p.port });
}
// ---------------------------------------------------------------- mirror: copy a part (and what hangs off it) to the other side of the hub
const midpoints = (key, M) => PART[key].conn.map((c) => new THREE.Vector3(...c.a).add(new THREE.Vector3(...c.b)).multiplyScalar(0.5).applyMatrix4(M));
function chamfer(A, B) {
  if (!A.length || !B.length) return 0;
  const one = (X, Y) => X.reduce((s, x) => s + Math.min(...Y.map((y) => x.distanceTo(y))), 0) / X.length;
  return one(A, B) + one(B, A);
}
async function mirrorSelected() {
  let p = placed.find((x) => x.id === selected); if (!p) return;
  const origId = p.id;
  const hub = placed.find((x) => deviceOf(x.key) === "hub");
  if (!hub || hub.id === p.id) { toast(hub ? "Select a part attached to the hub to copy it to the other side." : "Add the hub first — parts are copied to the other side of the hub."); return; }
  if (!p.att) { toast("This part isn't attached to anything, so there's no other side to copy it to."); return; }
  // the mirror plane goes through the hub's centre, across the hub axis the part is furthest along
  const hc = solidBox(objects.get(hub.id)).getCenter(new THREE.Vector3()), hq = new THREE.Quaternion(...hub.quat);
  const pc = solidBox(objects.get(p.id)).getCenter(new THREE.Vector3()).sub(hc);
  const axes = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)].map((a) => a.applyQuaternion(hq)).filter((a) => Math.abs(a.y) < 0.7);
  const n = axes.reduce((best, a) => (Math.abs(pc.dot(a)) > Math.abs(pc.dot(best)) ? a : best));
  if (Math.abs(pc.dot(n)) < 6) { toast("This part is in the middle of the hub — there's no other side to copy it to."); return; }
  const S = new THREE.Matrix4().set(1 - 2 * n.x * n.x, -2 * n.x * n.y, -2 * n.x * n.z, 0, -2 * n.y * n.x, 1 - 2 * n.y * n.y, -2 * n.y * n.z, 0, -2 * n.z * n.x, -2 * n.z * n.y, 1 - 2 * n.z * n.z, 0, 0, 0, 0, 1);
  const reflectPoint = (v) => v.clone().sub(n.clone().multiplyScalar(2 * v.clone().sub(hc).dot(n)));
  const reflectQ = (q) => new THREE.Quaternion().setFromRotationMatrix(S.clone().multiply(new THREE.Matrix4().makeRotationFromQuaternion(q)).multiply(S));
  const before = snapshot();
  pushUndo();
  // try the selected part on its own; if there's nothing on the other side to fix it to, copy from the part fixed to the hub
  for (let tries = 0; tries < 8; tries++) {
    const chain = [p, ...descendants(p.id)];
    const need = {}; for (const q of chain) need[q.key] = (need[q.key] || 0) + 1;
    const short = Object.keys(need).find((k) => remaining(k) < need[k]);
    if (short) { await restore(before); undoStack.pop(); select(p.id); toast(`Not enough left in the set: ${PART[short].name}.`); return; }
    const idMap = new Map(); let made = 0, missed = 0, rootFailed = false;
    for (const q of chain) {
      const parentId = q === p ? q.att.id : idMap.get(q.att.id);
      if (parentId == null) { missed++; continue; }
      const point = reflectPoint(new THREE.Vector3(...q.att.point)), normal = new THREE.Vector3(...q.att.normal).applyMatrix4(S).normalize();
      // the part found at the mirrored point: the copied parent, or (for the first part) whatever sits there on the other side
      let targets = [parentId];
      if (q === p) targets = [...placed].filter((x) => x.id !== p.id).sort((a, b) => (a.id === parentId ? -1 : b.id === parentId ? 1 : 0)).filter((x) => { const b = solidBox(objects.get(x.id)); b.expandByScalar(3); return b.containsPoint(point); }).map((x) => x.id);
      const base = reflectQ(new THREE.Quaternion(...(q.base || q.quat))), lbox = await localBox(q.key);
      const want = midpoints(q.key, matrixOf(q)).map(reflectPoint);
      let best = null;
      for (const tid of targets) {
        const res = findPlacements(q.key, base, { id: tid, point: point.toArray(), normal: normal.toArray() }, null, lbox);
        if (!res) continue;
        res.list.forEach((o, k) => {
          const score = chamfer(midpoints(q.key, new THREE.Matrix4().compose(o.t, o.q, I4)), want) + (o.clash ? 1000 : 0);
          if (!best || score < best.score) best = { o, k, score, tid };
        });
        if (best && best.score < 2) break;
      }
      if (!best || best.score > 40) { if (q === p) { rootFailed = true; break; } missed++; continue; }
      const np = { id: nextId++, key: q.key, pos: best.o.t.toArray().map(r2), quat: best.o.q.toArray().map(r6), port: null, base: base.toArray().map(r6), idx: best.k,
        att: { id: best.tid, point: point.toArray().map(r2), normal: normal.toArray().map(r6) } };
      const dev = deviceOf(np.key);
      if (dev && dev !== "hub") np.port = nearestFreePort(np, await cableExit(np.key));
      placed.push(np); await addObject(np); recordLinks(np); idMap.set(q.id, np.id); made++;
    }
    if (!rootFailed) {
      settleOnFloor(); refresh(); select(idMap.get(origId) ?? idMap.get(p.id));
      toast(`Copied ${made} part${made === 1 ? "" : "s"} to the other side.${missed ? ` ${missed} couldn't be fitted — add ${missed === 1 ? "it" : "them"} by hand.` : ""}`);
      return;
    }
    // nothing to attach to on the other side: go up one level (e.g. the pin the motor sits on) and copy from there
    const parent = placed.find((x) => x.id === p.att.id);
    if (!parent || parent.id === hub.id || !parent.att) break;
    p = parent;
  }
  await restore(before); undoStack.pop(); select(selected);
  toast("Couldn't find a matching spot on the other side of the hub.");
}
const addAnother = () => { const p = placed.find((x) => x.id === selected); if (!p) return; if (remaining(p.key) > 0) startPlacing(p.key, new THREE.Quaternion(...(p.base || p.quat))); else toast("None of that part left in the set."); };
$("#plugbtns").addEventListener("click", (e) => { const b = e.target.closest("[data-port]"); if (!b || selected == null) return; if (b.dataset.port) plugDevice(selected, b.dataset.port); else { const p = placed.find((q) => q.id === selected); if (p) { pushUndo(); p.port = null; refresh(); select(p.id); } } });
for (const [sel, fn] of [["#del", () => removePart(selected)], ["#sb-del", () => removePart(selected)], ["#dup", addAnother], ["#sb-dup", addAnother],
  ["#move", () => selected != null && pickUp(selected)], ["#sb-next", () => cycleSelected(1)], ["#mirror", mirrorSelected], ["#sb-mirror", mirrorSelected]])
  $(sel).addEventListener("click", fn);

// ---------------------------------------------------------------- mouse
let press = null; // { x, y, button, kind: 'ring'|'part'|'empty', ... }
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
canvas.addEventListener("pointerdown", (e) => {
  lastPointer = e;
  press = { x: e.clientX, y: e.clientY, button: e.button, kind: "empty", moved: false };
  if (e.button !== 0 || ghost) return;
  if (portUnderPointer(e)) { press.kind = "port"; return; } // port letters on the hub win over rings and parts
  if (guide) return;
  pointerToRay(e);
  const partHit = ray.intersectObjects([...objects.values()], true)[0];
  if (gizmo.visible && ray.intersectObjects(lift.children, false).length) {
    const ids = groupOf(selected), c0 = gizmo.position.clone(), rc = canvas.getBoundingClientRect();
    const sp = (v) => { v.project(camera); return new THREE.Vector2(((v.x + 1) / 2) * rc.width, ((1 - v.y) / 2) * rc.height); };
    const a = sp(c0.clone()), b = sp(c0.clone().add(new THREE.Vector3(0, 50, 0)));
    const dir = b.sub(a), pxPerMm = dir.length() / 50;
    Object.assign(press, { kind: "lift", ids, dir: dir.normalize(), pxPerMm: Math.max(pxPerMm, 0.05), applied: 0, floor: -lowestY(ids) });
    controls.enabled = false; canvas.setPointerCapture(e.pointerId); pushUndo();
    return;
  }
  if (gizmo.visible) {
    const ringHits = ray.intersectObjects(gizmo.children, false).filter((h) => h.object.userData.ring);
    const onPart = partHit && partHit.object.userData.id === selected;
    // the thin visible ring always wins; the wider invisible grab zone only when the part isn't under the pointer
    const rh = ringHits.find((h) => h.object.material.visible) || (!onPart && ringHits[0]);
    if (rh) {
      const c = gizmo.position.clone().project(camera), rc = canvas.getBoundingClientRect();
      press.kind = "ring"; press.axis = rh.object.userData.axis.clone();
      press.cx = rc.left + ((c.x + 1) / 2) * rc.width; press.cy = rc.top + ((1 - c.y) / 2) * rc.height;
      press.last = Math.atan2(e.clientY - press.cy, e.clientX - press.cx); press.acc = 0;
      // turning direction as seen on screen depends on whether the axis points at the camera
      press.sign = press.axis.dot(camera.position.clone().sub(gizmo.position)) > 0 ? -1 : 1;
      controls.enabled = false; canvas.setPointerCapture(e.pointerId);
      pushUndo(); rotating = true;
      return;
    }
  }
  if (partHit && partHit.object.userData.id === selected) { press.kind = "part"; press.id = selected; controls.enabled = false; }
}, { capture: true });
canvas.addEventListener("pointermove", async (e) => {
  lastPointer = e;
  if (ghost) { updateGhost(); return; }
  if (!press) return;
  if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) press.moved = true;
  if (press.kind === "lift") {
    const raw = new THREE.Vector2(e.clientX - press.x, e.clientY - press.y).dot(press.dir) / press.pxPerMm;
    const want = Math.max(Math.round(raw / 8) * 8, press.floor); // one stud (8 mm) at a time, never through the floor
    if (want !== press.applied) { moveParts(press.ids, want - press.applied); press.applied = want; $("#selinfo").textContent = `Lifted ${Math.round(lowestY(press.ids))} mm off the floor`; }
    return;
  }
  if (press.kind === "ring") {
    const a = Math.atan2(e.clientY - press.cy, e.clientX - press.cx);
    let d = a - press.last; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
    press.last = a; press.acc += d;
    if (Math.abs(press.acc) >= Math.PI / 4 && !press.busy) {
      const steps = Math.sign(press.acc); press.acc -= steps * (Math.PI / 2);
      press.busy = true; await rotateSelected(press.axis, steps * press.sign); press.busy = false;
    }
  } else if (press.kind === "part" && press.moved && !press.carrying) {
    press.carrying = true; await pickUp(press.id); updateGhost();
  }
});
canvas.addEventListener("pointerup", async (e) => {
  const pr = press; press = null; controls.enabled = true; rotating = false;
  if (!pr) return;
  lastPointer = e;
  const click = !pr.moved && Math.hypot(e.clientX - pr.x, e.clientY - pr.y) <= 6;
  if (pr.button === 2) { if (click) { if (ghost) cancelPlacing(); else { select(null); setHint(defaultHint()); } } return; }
  if (pr.button !== 0) return;
  if (pr.carrying) { updateGhost(); if (!(await placeGhost())) { /* keep carrying until a click places it */ } return; }
  if (pr.kind === "lift") { if (pr.applied === 0) undoStack.pop(); else { for (const id of pr.ids) recordLinks(placed.find((x) => x.id === id)); refresh(); select(selected); } return; }
  if (pr.kind === "port" && click && !ghost) {
    const port = portUnderPointer(e); if (!port) return;
    if (guide) { guideCable(port); return; }
    const sp = placed.find((q) => q.id === selected);
    if (sp && deviceOf(sp.key) && deviceOf(sp.key) !== "hub") { plugDevice(sp.id, port); return; }
    const user = placed.find((q) => q.port === port);
    if (user) { select(user.id); toast(`Port ${port}: ${deviceOf(user.key)} #${user.id}.`); } else toast(`Port ${port} is free. Click a motor or sensor first, then click a port to plug it in.`);
    return;
  }
  if (!click || pr.kind === "ring") return;
  if (ghost) { updateGhost(); await placeGhost(); return; }
  const port = portUnderPointer(e);
  if (guide) { if (port) guideCable(port); return; }
  if (port) {
    const sp = placed.find((q) => q.id === selected);
    if (sp && deviceOf(sp.key) && deviceOf(sp.key) !== "hub") { plugDevice(sp.id, port); return; }
    const user = placed.find((q) => q.port === port);
    if (user) { select(user.id); toast(`Port ${port}: ${deviceOf(user.key)} #${user.id}.`); } else toast(`Port ${port} is free. Click a motor or sensor first, then click a port to plug it in.`);
    return;
  }
  pointerToRay(e);
  const h = ray.intersectObjects([...objects.values()], true)[0];
  select(h ? h.object.userData.id : null);
  if (!h) setHint(defaultHint());
});
canvas.addEventListener("wheel", (e) => {
  const step = e.deltaY > 0 ? 1 : -1;
  if (ghost && ghost.target) { e.preventDefault(); e.stopImmediatePropagation(); ghost.idx += step; clashWarned = false; updateGhost(); return; }
  if (selected != null && !ghost) {
    pointerToRay(e);
    const h = ray.intersectObjects([...objects.values()], true)[0];
    if (h && h.object.userData.id === selected) { e.preventDefault(); e.stopImmediatePropagation(); cycleSelected(step); }
  }
}, { capture: true, passive: false });

// keyboard shortcuts (optional)
addEventListener("keydown", (e) => {
  if (e.target.closest("input,select,textarea")) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); if (guide) { guideBack(); return; } e.shiftKey ? redo() : undo(); return; }
  if ((e.ctrlKey || e.metaKey) && k === "y") { e.preventDefault(); redo(); return; }
  const axis = { arrowleft: [0, 1, 0, 1], arrowright: [0, 1, 0, -1], arrowup: [1, 0, 0, 1], arrowdown: [1, 0, 0, -1] }[k];
  if (ghost) {
    if (k === "tab" || k === "s") { e.preventDefault(); ghost.idx++; }
    else if (k === "escape") { cancelPlacing(); return; }
    else if (axis) { e.preventDefault(); ghost.idx = 0; ghost.baseQ.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(axis[0], axis[1], axis[2]), (axis[3] * Math.PI) / 2)); }
    else return;
    clashWarned = false; updateGhost(); return;
  }
  if (selected != null && axis) { e.preventDefault(); rotateSelected(new THREE.Vector3(axis[0], axis[1], axis[2]), axis[3]); return; }
  if (selected != null && k === "m") { mirrorSelected(); return; }
  if (selected != null && (k === "tab" || k === "s")) { e.preventDefault(); cycleSelected(1); return; }
  if ((k === "delete" || k === "backspace") && selected != null) removePart(selected);
  if (k === "escape") select(null);
});
$("#lift-all").addEventListener("click", () => liftRobot());
$("#floor-all").addEventListener("click", putOnFloor);
$("#bt-next").addEventListener("click", () => { if (ghost) { ghost.idx++; clashWarned = false; updateGhost(); } });
$("#bt-cancel").addEventListener("click", () => cancelPlacing());

// view buttons
const VIEWS = { front: [0, 0.35, 1], side: [1, 0.35, 0], top: [0.001, 1, 0.001], iso: [1, 0.8, 1.2], below: [0.45, -0.75, 0.6] };
for (const [name, dir] of Object.entries(VIEWS)) $(`#v-${name}`).addEventListener("click", () => {
  const box = new THREE.Box3(); for (const o of objects.values()) box.expandByObject(o);
  const c = box.isEmpty() ? new THREE.Vector3(0, 20, 0) : box.getCenter(new THREE.Vector3());
  const r = box.isEmpty() ? 120 : Math.max(box.getSize(new THREE.Vector3()).length() / 2, 60);
  controls.target.copy(c); camera.position.copy(c).add(new THREE.Vector3(...dir).normalize().multiplyScalar(r * 3.6));
});

// ---------------------------------------------------------------- undo, files
async function undo() { if (!undoStack.length) return; redoStack.push(snapshot()); await restore(undoStack.pop()); }
async function redo() { if (!redoStack.length) return; undoStack.push(snapshot()); await restore(redoStack.pop()); }
$("#undo").addEventListener("click", undo); $("#redo").addEventListener("click", redo);
$("#new").addEventListener("click", async () => { if (placed.length && !(await ask("Start a new robot? Your current build will be cleared (you can still undo)."))) return; pushUndo(); await restore(JSON.stringify({ placed: [], links: [], nextId: 1 })); });
$("#save").addEventListener("click", () => {
  const name = ($("#robotname").value || "my-robot").trim();
  const blob = new Blob([JSON.stringify({ app: "spike-sim-builder", version: 1, set: "45678", name, savedAt: new Date().toISOString(), ports: portMap(), placed, links, nextId }, null, 1)], { type: "application/json" });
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
const defaultHint = () => placed.length ? "Pick a part from the bin · click a part on your robot to select it · drag empty space to turn the view · scroll to zoom" : "Start with the <b>hub</b>: pick it from the bin, then click on the floor.";
let toastT; function toast(m) { const t = $("#toast"); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 3500); }
function ask(q) { return new Promise((res) => { const d = $("#ask"); $("#askq").textContent = q; d.hidden = false; $("#ask-yes").onclick = () => { d.hidden = true; res(true); }; $("#ask-no").onclick = () => { d.hidden = true; res(false); }; }); }
function frameAll() {
  if (!objects.size) return;
  const box = new THREE.Box3(); for (const o of objects.values()) box.expandByObject(o);
  const c = box.getCenter(new THREE.Vector3()), r = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 60);
  controls.target.copy(c); camera.position.copy(c).add(new THREE.Vector3(1, 0.8, 1.2).normalize().multiplyScalar(r * 3.6));
}
$("#frame").addEventListener("click", frameAll);
$("#helpbtn").addEventListener("click", () => ($("#help").hidden = !$("#help").hidden));
$("#expansion").addEventListener("change", (e) => { e.target.checked = false; toast("The Expansion Set will be added in a later version."); });

let frameNo = 0;
(function loop() {
  if (camTween) { const t = Math.min((performance.now() - camTween.t0) / 650, 1), e = t * (2 - t); camera.position.lerpVectors(camTween.fromP, camTween.toP, e); controls.target.lerpVectors(camTween.fromT, camTween.toT, e); if (t >= 1) camTween = null; }
  controls.update(); if ((frameNo = (frameNo + 1) % 12) === 0) updateCables(); grid.visible = camera.position.y > 0; placeGizmo(); renderer.render(scene, camera); requestAnimationFrame(loop); })();

// restore autosave
try {
  const s = JSON.parse(localStorage.getItem("spike-sim-build") || "null");
  if (s && s.placed && s.placed.every((p) => PART[p.key])) { $("#robotname").value = s.name || ""; await restore(JSON.stringify(s)); frameAll(); }
} catch {}
refresh(); setHint(defaultHint());
$("#loading").remove();

// ---------------------------------------------------------------- build along: model library + step-by-step guide
const libData = async () => (LIB ||= await (await fetch(ROBOTS_URL + "index.json")).json());
const targetMat = new THREE.MeshBasicMaterial({ color: "#2d7dd2", transparent: true, opacity: 0.42, depthWrite: false });
async function openLibrary() {
  const d = await libData();
  $("#libgrid").innerHTML = d.models.map((m) => `<button class="mcard" data-model="${m.id}"><img alt="" src="${ROBOTS_URL}${m.thumb}">
    <div class="mb"><div class="lv">${esc(m.level)}</div><h3>${esc(m.name)}</h3><p>${esc(m.about)}</p>
    <div class="meta">${m.parts} parts · ${m.sensors.length ? esc(m.sensors.join(", ")) : "motors only"}${m.extension ? ` · extension: ${esc(d.extensions[m.extension].name)}` : ""}</div></div></button>`).join("");
  $("#lib").hidden = false;
}
$("#libgrid").addEventListener("click", (e) => { const c = e.target.closest("[data-model]"); if (c) { $("#lib").hidden = true; startModel(c.dataset.model); } });
async function startModel(mid) {
  const d = await libData(), m = d.models.find((x) => x.id === mid);
  if (placed.length && !(await ask(`Start building the ${m.name}? Your current build will be cleared (you can still undo).`))) return;
  const data = await (await fetch(ROBOTS_URL + m.steps)).json();
  cancelPlacing(); select(null); $("#ext").hidden = true;
  pushUndo(); await restore(JSON.stringify({ placed: [], links: [], nextId: 1 }));
  $("#robotname").value = m.name;
  // after each motor/sensor comes a cable step: plug it into its port
  const steps = [];
  data.steps.forEach((st, i) => { steps.push({ ...st, pi: i }); if (st.port) steps.push({ cable: true, port: st.port, pi: i, key: st.key, stage: st.stage }); });
  guide = { m, steps, k: 0, helped: new Set(), target: null };
  $("#guide").hidden = false; $("#g-body").hidden = false; $("#g-done").hidden = true;
  catFilter = "All parts"; $("#cats").value = "All parts"; query = ""; $("#find").value = "";
  await showStep();
}
function stepTip(s, k) {
  const name = PART[s.key].name;
  if (k === 0) return "Pick it from the bin, then click on the blue outline. The robot sits on a stand while you build.";
  if (/^Technic, Pin|Axle 1L with Pin/.test(name)) return "Push it into the hole shown in blue.";
  if (/Electric, Motor/.test(name)) return "Push it onto the pins, matching the blue outline. Next you'll plug in its cable.";
  if (/Sensor/.test(name)) return "Fit it where the blue outline is. Next you'll plug in its cable.";
  return "Fit it where the blue outline is.";
}
async function showStep() {
  if (!guide) return;
  if (guide.target) { scene.remove(guide.target); guide.target = null; }
  const { steps, k } = guide, n = steps.length;
  $("#g-bar").style.width = `${(k / n) * 100}%`;
  if (k >= n) return finishModel();
  const s = steps[k], info = PART[s.key];
  if (s.cable) {
    $("#g-step").textContent = `Step ${k + 1} of ${n}${s.stage ? ` · ${s.stage}` : ""}`;
    $("#g-name").textContent = `Cable: ${deviceOf(s.key)} → port ${s.port}`;
    $("#g-img").src = thumbs.get(s.key) || "";
    $("#g-tip").textContent = `Click port ${s.port} on the hub (the blue letter) to plug the ${deviceOf(s.key)}'s cable in. Your code will use port ${s.port} for it.`;
    $("#g-status").textContent = ""; $("#g-status").className = "gstatus"; $("#g-back").disabled = false;
    renderBin(); updateCables(true);
    setHint(`Step ${k + 1}: plug the cable into <b>port ${s.port}</b> — click the blue <b>${s.port}</b> on the hub`);
    const w = portWorld(s.port);
    if (w) { const all = new THREE.Box3(); for (const o of objects.values()) all.union(solidBox(o)); const size = Math.max(all.getSize(new THREE.Vector3()).length() / 2, 70);
      const dir = w.n.clone().add(new THREE.Vector3(0, 0.9, 0)).normalize(); const to = all.getCenter(new THREE.Vector3()).lerp(w.p, 0.5);
      camTween = { t0: performance.now(), fromP: camera.position.clone(), fromT: controls.target.clone(), toP: to.clone().add(dir.multiplyScalar(size * 3)), toT: to }; }
    return;
  }
  const t = (await loadModel(s.key)).clone(true);
  t.traverse((o) => { if (o.isMesh) { o.material = targetMat; o.castShadow = false; o.raycast = () => {}; o.renderOrder = 12; } });
  t.position.fromArray(s.pos); t.quaternion.fromArray(s.quat); t.userData.dev = !!deviceOf(s.key);
  scene.add(t); guide.target = t;
  $("#g-step").textContent = `Step ${k + 1} of ${n}${s.stage ? ` · ${s.stage}` : ""}`;
  $("#g-name").textContent = `${info.name} (${info.colour})`;
  $("#g-img").src = thumbs.get(s.key) || ""; queueThumbs([s.key]);
  $("#g-tip").textContent = stepTip(s, k);
  $("#g-status").textContent = ""; $("#g-status").className = "gstatus";
  $("#g-back").disabled = k === 0;
  renderBin();
  const card = $(`#bin .pc[data-key="${s.key}"]`);
  if (card) { card.classList.add("need"); card.scrollIntoView({ block: "center", behavior: "smooth" }); }
  setHint(`Step ${k + 1}: find the <b>${esc(info.name)}</b> (glowing blue in the bin) and put it on the <b style="color:#2d7dd2">blue outline</b>`);
  frameStep();
}
function frameStep() {
  if (!guide || !guide.target) return;
  const tb = solidBox(guide.target), tc = tb.getCenter(new THREE.Vector3());
  const all = tb.clone(); for (const o of objects.values()) all.union(solidBox(o));
  const c = all.getCenter(new THREE.Vector3()), size = Math.max(all.getSize(new THREE.Vector3()).length() / 2, 70);
  const hubP = placed[0], under = hubP && tc.y < (solidBox(objects.get(hubP.id)).min.y - 2);
  const d = tc.clone().sub(c).setY(0); if (d.length() < 5) d.set(1, 0, 1.2);
  d.normalize().add(new THREE.Vector3(0.35, 0, 0.35)).normalize();
  d.y = under ? -0.85 : 0.75; d.normalize();
  const to = c.clone().lerp(tc, 0.35);
  camTween = { t0: performance.now(), fromP: camera.position.clone(), fromT: controls.target.clone(), toP: to.clone().add(d.multiplyScalar(size * 3.2)), toT: to };
}
function guideUpdate(g) {
  // true = handled (the held part is shown on the outline)
  const s = guide.steps[guide.k]; if (!s) return false;
  const st = $("#g-status");
  if (s.cable) { st.className = "gstatus"; st.textContent = `This step is a cable: put the part back (right-click) and click port ${s.port} on the hub.`; g.guideOK = false; return false; }
  if (g.key !== s.key) { st.className = "gstatus"; st.textContent = `That's not the part for this step — look for the ${PART[s.key].name}.`; g.guideOK = false; return false; }
  const tc = solidBox(guide.target).getCenter(new THREE.Vector3()).project(camera), rc = canvas.getBoundingClientRect();
  const px = ((tc.x + 1) / 2) * rc.width + rc.left, py = ((1 - tc.y) / 2) * rc.height + rc.top;
  if (Math.hypot(lastPointer.clientX - px, lastPointer.clientY - py) < 110) {
    g.obj.position.fromArray(s.pos); g.obj.quaternion.fromArray(s.quat);
    g.valid = true; g.target = null; g.guideOK = true; connViz.clear();
    g.obj.traverse((o) => { if (o.isMesh) o.material.color.set("#2fbf71"); });
    st.className = "gstatus ok"; st.textContent = "That's the spot — click to put it in.";
    $("#snapinfo").textContent = "That's the spot — click to put it in";
    return true;
  }
  g.guideOK = false; st.className = "gstatus"; st.textContent = "Right part! Now move it onto the blue outline.";
  return false;
}
async function guidePlace(forced) {
  const s = guide.steps[guide.k]; if (!s) return false;
  if (s.cable) { if (forced) return guideCable(s.port, true); toast(`This step is a cable — click port ${s.port} on the hub.`); return false; }
  if (!forced && !(ghost && ghost.guideOK)) { toast(ghost && ghost.key !== s.key ? `This step needs the ${PART[s.key].name}.` : "Move it onto the blue outline, then click."); return false; }
  if (remaining(s.key) <= 0) { toast("None of that part left in the set."); return false; }
  pushUndo();
  const p = { id: nextId++, key: s.key, pos: s.pos.slice(), quat: s.quat.slice(), port: null, base: s.quat.slice(), idx: 0, att: null };
  placed.push(p); await addObject(p); recordLinks(p);
  // remember what it is fixed to, so it can be turned or mirrored later
  const par = s.parent != null ? placed[s.parent] : null;
  if (par) {
    const l = links.find(([a, b]) => (a[0] === p.id && b[0] === par.id) || (b[0] === p.id && a[0] === par.id));
    if (l) { const j = l[0][0] === par.id ? l[0][1] : l[1][1], w = worldConn(PART[par.key].conn[j], matrixOf(par)); p.att = { id: par.id, point: w.wa.clone().add(w.wb).multiplyScalar(0.5).toArray().map(r2), normal: w.dir.toArray().map(r6) }; }
  }
  if (forced) guide.helped.add(guide.k); else guide.helped.delete(guide.k);
  cancelPlacing(false); refresh();
  guide.k++; await showStep();
  return true;
}
async function guideCable(port, forced) {
  const s = guide && guide.steps[guide.k]; if (!s) return false;
  if (!s.cable) { toast("Put this part in first — the blue outline shows where."); return false; }
  if (port !== s.port && !forced) { toast(`That's port ${port}. This cable goes into port ${s.port}.`); return false; }
  placed[s.pi].port = s.port;
  if (forced) guide.helped.add(guide.k); else guide.helped.delete(guide.k);
  refresh(); guide.k++; await showStep();
  return true;
}
async function guideBack() {
  if (!guide || guide.k === 0) return;
  cancelPlacing(false);
  const prev = guide.steps[guide.k - 1];
  if (prev.cable) { placed[prev.pi].port = null; guide.k--; guide.helped.delete(guide.k); refresh(); await showStep(); return; }
  const last = placed[placed.length - 1];
  if (last) { placed = placed.filter((x) => x !== last); links = links.filter(([a, b]) => a[0] !== last.id && b[0] !== last.id); const o = objects.get(last.id); if (o) world.remove(o); objects.delete(last.id); nextId = last.id; }
  guide.k--; guide.helped.delete(guide.k); refresh(); await showStep();
}
function finishModel() {
  $("#g-body").hidden = true; $("#g-done").hidden = false; $("#g-bar").style.width = "100%";
  $("#g-step").textContent = `${guide.m.name} · ${placed.length} parts`;
  const ports = Object.entries(guide.m.ports).map(([k, v]) => `${k} = ${v}`).join(", ");
  $("#g-donetxt").innerHTML = `Ports: ${esc(ports)}.${guide.helped.size ? ` You had help with ${guide.helped.size} of ${guide.steps.length} steps.` : " You did every step yourself!"} Now build it for real with your SPIKE Prime set.`;
  setHint(`Finished! Test it, change it${guide.m.extension ? " for the challenge" : ""}, or save it.`);
  frameAll();
}
function exitGuide(keepExt) {
  if (guide && guide.target) scene.remove(guide.target);
  const m = guide && guide.m; guide = null; camTween = null;
  $("#guide").hidden = true; cancelPlacing(false); renderBin(); setHint(defaultHint());
  if (keepExt && m && m.extension) showExtension(m.extension);
}
async function showExtension(key) {
  const x = (await libData()).extensions[key];
  $("#ext-name").textContent = x.name; $("#ext-brief").textContent = x.brief;
  $("#ext-rules").innerHTML = x.rules.map((r) => `<li>${esc(r)}</li>`).join("");
  $("#ext-ideas").innerHTML = x.ideas.map((r) => `<li>${esc(r)}</li>`).join("");
  $("#ext").hidden = false;
}
function checkSumo() {
  const box = new THREE.Box3(); for (const o of objects.values()) box.union(solidBox(o));
  const sz = box.getSize(new THREE.Vector3());
  const dirOf = (key, local) => { const p = placed.find((q) => q.key === key); return p && new THREE.Vector3(...local).applyQuaternion(new THREE.Quaternion(...p.quat)); };
  const col = dirOf("37308c01_0", [0, 0, 1]), dist = dirOf("37316c01_0", [0, 0, 1]);
  const res = [
    [sz.x <= 250 && sz.z <= 250, `Size ${Math.round(sz.x / 10)} × ${Math.round(sz.z / 10)} cm (25 × 25 cm or less)`],
    [true, "Only parts from one SPIKE Prime set (the bin makes sure of this)"],
    [!!col && col.y < -0.8, col ? (col.y < -0.8 ? "Colour sensor looks down" : "Colour sensor isn't looking down") : "No colour sensor yet"],
    [!!dist && Math.abs(dist.y) < 0.35, dist ? (Math.abs(dist.y) < 0.35 ? "Distance sensor looks forward" : "Distance sensor isn't looking forward") : "No distance sensor yet"],
    [groups().length === 1, groups().length === 1 ? "Everything is connected" : "Some parts are loose"],
  ];
  $("#ext-rules").innerHTML = res.map(([ok, t]) => `<li class="${ok ? "pass" : "fail"}">${ok ? "✓" : "✗"} ${esc(t)}</li>`).join("");
  toast(res.every(([ok]) => ok) ? "Your sumobot follows every rule. Time to test it!" : "Not ready yet — see the list on the right.");
}
$("#models").addEventListener("click", openLibrary);
$("#g-back").addEventListener("click", guideBack);
$("#g-show").addEventListener("click", frameStep);
$("#g-help").addEventListener("click", () => guidePlace(true));
$("#g-exit").addEventListener("click", async () => { if (await ask("Stop building this model? The parts you've placed stay.")) exitGuide(false); });
$("#g-modify").addEventListener("click", () => exitGuide(true));
$("#g-save").addEventListener("click", () => $("#save").click());
// hand the robot (parts, connections and which device is on which port) to the missions
function sendToMissions() {
  const hub = hubPart(), devs = placed.filter((q) => deviceOf(q.key) && deviceOf(q.key) !== "hub");
  const problems = [];
  if (!hub) problems.push("there's no hub");
  const loose = devs.filter((q) => !q.port); if (loose.length) problems.push(`${loose.length} motor/sensor cable${loose.length > 1 ? "s aren't" : " isn't"} plugged in`);
  if (groups().length > 1) problems.push("some parts are loose");
  if (problems.length) { toast(`Fix this first: ${problems.join(", ")}.`); return false; }
  const name = ($("#robotname").value || "my-robot").trim();
  try { localStorage.setItem("spike-sim-robot-for-missions", JSON.stringify({ app: "spike-sim-builder", version: 1, name, savedAt: new Date().toISOString(), ports: portMap(), placed, links, nextId })); } catch {}
  const pm = portMap();
  toast(`Ready: ${Object.keys(pm).sort().map((k) => `${k} = ${pm[k].device}`).join(", ")}. Opening the coding page…`);
  setTimeout(() => { if (window.SPIKE_GO) window.SPIKE_GO("code", "mine"); else location.href = CODE_URL + "?robot=mine"; }, 900);
  return true;
}
const CODE_URL = window.SPIKE_CODE_URL ?? "../code/index.html";
$("#tocode").addEventListener("click", () => { if (!placed.length) { if (window.SPIKE_GO) window.SPIKE_GO("code"); else location.href = CODE_URL; return; } sendToMissions(); });
$("#g-test").addEventListener("click", sendToMissions);
$("#to-missions").addEventListener("click", sendToMissions);
$("#ext-check").addEventListener("click", checkSumo);

// ---------------------------------------------------------------- design helpers (used to author the model library)
function designPlace(key, pos = [0, 0, 0], quat = [0, 0, 0, 1]) {
  const p = { id: nextId++, key, pos, quat, port: null, base: quat, idx: 0, att: null };
  placed.push(p); return addObject(p).then(() => p.id);
}
// attach `key` by its connection gci to connection pci of placed part parentId; score(o) picks among every seating (lower is better)
async function designAttach(key, parentId, pci, gci, score, port = null) {
  const tp = placed.find((x) => x.id === parentId), T = worldConn(PART[tp.key].conn[pci], matrixOf(tp));
  const gcis = gci < 0 ? PART[key].conn.map((c, i) => i).filter((i) => compatible(PART[key].conn[i], T)) : [gci];
  const opts = [];
  for (const gi of gcis) for (const flip of [false, true]) for (let spin = 0; spin < 4; spin++) for (const o of seatOptions(T, PART[key].conn[gi], new THREE.Quaternion(), spin, flip)) {
    const M = new THREE.Matrix4().compose(o.t, o.q, I4);
    opts.push({ q: o.q, t: o.t, M, mid: (i) => { const c = PART[key].conn[i]; return new THREE.Vector3(...c.a).add(new THREE.Vector3(...c.b)).multiplyScalar(0.5).applyMatrix4(M); }, axis: (i) => { const c = PART[key].conn[i]; return new THREE.Vector3(...c.b).sub(new THREE.Vector3(...c.a)).normalize().applyQuaternion(o.q); }, local: (v) => new THREE.Vector3(...v).applyMatrix4(M) });
  }
  if (!opts.length) throw new Error(`no seating for ${key} on #${parentId}`);
  opts.forEach((o) => (o.s = score(o)));
  opts.sort((a, b) => a.s - b.s);
  const o = opts[0];
  const p = { id: nextId++, key, pos: o.t.toArray().map(r2), quat: o.q.toArray().map(r6), port, base: o.q.toArray().map(r6), idx: 0,
    att: { id: parentId, point: T.wa.clone().add(T.wb).multiplyScalar(0.5).toArray().map(r2), normal: T.dir.toArray().map(r6) } };
  placed.push(p); await addObject(p);
  for (const q of placed) recordLinks(q);
  return p.id;
}
function designClashes() {
  const out = [];
  for (const a of placed) for (const b of placed) {
    if (a.id >= b.id) continue;
    const A = solidBox(objects.get(a.id)), B = solidBox(objects.get(b.id)); shrink(A); shrink(B);
    if (A.intersectsBox(B) && !links.some(([x, y]) => (x[0] === a.id && y[0] === b.id) || (x[0] === b.id && y[0] === a.id))) out.push([a.id, b.id]);
  }
  return out;
}
const worldMid = (id, i) => { const p = placed.find((x) => x.id === id), c = PART[p.key].conn[i]; return new THREE.Vector3(...c.a).add(new THREE.Vector3(...c.b)).multiplyScalar(0.5).applyMatrix4(matrixOf(p)); };
const boxOf = (id) => solidBox(objects.get(id));

// test hooks (used by automated checks)
window.__builder = { get placed() { return placed; }, get links() { return links; }, PART, startPlacing, placeGhost, updateGhost, groups, matrixOf, rotateSelected, cycleSelected, pickUp, mirrorSelected, startModel, get guide() { return guide; }, guideCable, portMap, sendToMissions, portWorld, plugDevice, updateCables, portScreen: (port) => { const w = portWorld(port); if (!w) return null; const v = w.p.clone().addScaledVector(w.n, 13).project(camera), rc = canvas.getBoundingClientRect(); return [rc.left + ((v.x + 1) / 2) * rc.width, rc.top + ((1 - v.y) / 2) * rc.height]; }, guideTargetScreen: () => { if (!guide || !guide.target) return null; const v = solidBox(guide.target).getCenter(new THREE.Vector3()).project(camera), rc = canvas.getBoundingClientRect(); return [rc.left + ((v.x + 1) / 2) * rc.width, rc.top + ((1 - v.y) / 2) * rc.height, guide.k, guide.steps.length, guide.steps[guide.k].key]; }, guidePlace, guideBack, checkSumo, exitGuide, designPlace, designAttach, designClashes, worldMid, boxOf, recordLinks, refresh, snapshot, restore, settleOnFloor, liftRobot, putOnFloor, lift, select, get selected() { return selected; }, gizmo,
  get press() { return press; },
  pickAt: (x, y) => { pointerToRay({ clientX: x, clientY: y }); const h = ray.intersectObjects([...objects.values()], true)[0]; return h ? h.object.userData.id : null; },
  setPointer: (x, y) => { lastPointer = { clientX: x, clientY: y }; updateGhost(); }, get ghost() { return ghost; }, camera, controls, frameAll, objects, V3: THREE.Vector3 };

// opened from the welcome page with "Follow a model step by step"
if (new URLSearchParams(location.search).get("models") === "1" || window.SPIKE_OPEN === "models") openLibrary();

// SPIKE Prime code page: word blocks (Blockly) + SPIKE Python view + test field.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import * as Blockly from "blockly";
import { toolbox, toJS, toPython, robotPorts, COL, BLOCKS } from "./blocks.js";
import { HELP, GROUPS, exampleProgram } from "./help.js";
import { Sim, makeApi, buildRobot, drawMat, paintArena, prep, OBSTACLES, TEST_OBSTACLES, SURFACES, MOVERS, FIELD, deviceOf, Stop } from "./sim.js";
import { Tracker } from "./missions.js";

const $ = (s) => document.querySelector(s);
const PARTS_URL = window.SPIKE_PARTS_URL ?? "../parts/";
const ROBOTS_URL = window.SPIKE_ROBOTS_URL ?? "../robots/";
const MISSIONS_URL = window.SPIKE_MISSIONS_URL ?? "../missions/";
const DATA = await (await fetch(PARTS_URL + "parts.json")).json();
const PART = Object.fromEntries(DATA.parts.map((p) => [p.key, p]));
const loader = new GLTFLoader(), cache = new Map();
function loadModel(key) {
  if (!cache.has(key)) cache.set(key, fetch(`${PARTS_URL}models/${key}.json`).then((r) => r.json()).then(({ glb }) => new Promise((res, rej) => {
    const bin = atob(glb), buf = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    loader.parse(buf.buffer, "", (g) => {
      g.scene.traverse((o) => { if (!o.isMesh) return; o.geometry.computeVertexNormals(); const col = o.geometry.attributes.color, a = col && col.itemSize === 4 ? col.getW(0) : 1;
        o.material = new THREE.MeshStandardMaterial({ vertexColors: !!col, color: col ? 0xffffff : 0x888888, roughness: 0.45, side: THREE.DoubleSide, transparent: a < 0.99, opacity: a < 0.99 ? Math.max(0.35, a) : 1 }); });
      res(g.scene);
    }, rej);
  })));
  return cache.get(key);
}
let toastT; function toast(m) { const t = $("#toast"); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 3800); }

// ---------------------------------------------------------------- 3D test field
const canvas = $("#field");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.shadowMap.enabled = true;
const scene = new THREE.Scene(); scene.background = new THREE.Color("#e9edf2");
const camera = new THREE.PerspectiveCamera(40, 1, 5, 20000);
const controls = new OrbitControls(camera, canvas); controls.enableDamping = true;
controls.zoomToCursor = true; controls.screenSpacePanning = true; controls.minDistance = 40; controls.maxDistance = 9000; controls.maxPolarAngle = Math.PI * 0.495;
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a93a0, 1.0));
const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(900, 1600, 300); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 1.5;
Object.assign(sun.shadow.camera, { left: -1500, right: 1500, top: 1500, bottom: -1500, near: 100, far: 4000 }); sun.target.position.set(FIELD.w / 2, 0, FIELD.d / 2); scene.add(sun, sun.target);
// the field: the test field (drawn here) or a mission arena (3D model + data from missions/<id>.json)
const fieldGroup = new THREE.Group(); scene.add(fieldGroup);
const field = { id: "test", def: null, start: { x: 250, z: 600, heading: 0 }, crate: {} };
let missionIndex = { missions: [] }, tracker = null;
const missionCache = new Map();
function loadMission(id) {
  if (!missionCache.has(id)) missionCache.set(id, (async () => {
    const m = missionIndex.missions.find((x) => x.id === id);
    const def = await (await fetch(MISSIONS_URL + m.file)).json();
    const bin = atob(def.glb), buf = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    def.scene = await new Promise((res, rej) => loader.parse(buf.buffer, "", (g) => res(g.scene), rej));
    return def;
  })());
  return missionCache.get(id);
}
async function setField(id) {
  let def = null;
  if (id !== "test") { try { def = await loadMission(id); } catch (e) { console.error(e); toast("Couldn't open that mission field."); id = "test"; } }
  stopProgram("");
  fieldGroup.clear(); OBSTACLES.length = 0; SURFACES.length = 0; MOVERS.length = 0; field.crate = {};
  let mat;
  if (!def) {
    Object.assign(FIELD, { w: 2400, d: 1200, px: 1 });
    for (const o of TEST_OBSTACLES) OBSTACLES.push(prep({ ...o }));
    mat = drawMat(); field.start = { x: 250, z: 600, heading: 0 };
    const tex = new THREE.CanvasTexture(mat); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const matMesh = new THREE.Mesh(new THREE.PlaneGeometry(FIELD.w, FIELD.d), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }));
    matMesh.rotation.x = -Math.PI / 2; matMesh.position.set(FIELD.w / 2, 0, FIELD.d / 2); matMesh.receiveShadow = true; fieldGroup.add(matMesh);
    for (const o of TEST_OBSTACLES) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(o.w, o.h, o.d), new THREE.MeshStandardMaterial({ color: o.wall ? "#c8ced6" : o.colour, roughness: 0.8 }));
      m.position.set(o.x + o.w / 2, o.h / 2, o.z + o.d / 2); m.castShadow = m.receiveShadow = true; fieldGroup.add(m);
    }
  } else {
    Object.assign(FIELD, { w: def.size[0], d: def.size[1], px: Math.max(def.size[0], def.size[1]) > 3000 ? 2 : 1 });
    for (const o of def.obstacles) OBSTACLES.push(prep({ ...o, poly: o.poly.map((p) => [...p]) }));
    for (const o of def.surfaces) SURFACES.push(prep({ ...o, poly: o.poly.map((p) => [...p]) }));
    for (const o of def.movers) MOVERS.push(prep({ ...o, poly: o.poly.map((p) => [...p]), home: o.poly.map((p) => [...p]) }));
    mat = paintArena(def);
    field.start = { x: def.start.x, z: def.start.z, heading: def.start.heading * Math.PI / 180 };
    const g = def.scene; g.scale.setScalar(def.model.scale); g.position.fromArray(def.model.offset);
    g.traverse((m) => {
      if (!m.isMesh) return;
      m.castShadow = !/FLOOR|LINE|ZONE|COLOUR|CHECK|START|GUIDE|DIVIDER|TICK|APPROACH|RACE_TRACK|INFIELD|LANE|STOP_BAND|CRATE_SPOT|MARK/.test(m.name); m.receiveShadow = true;
      if (m.name === "TUNNEL_ROOF") { m.material = m.material.clone(); m.material.transparent = true; m.material.opacity = 0.45; m.castShadow = false; }
    });
    for (const mv of MOVERS) { const mesh = g.getObjectByName(mv.name); if (mesh) { mesh.userData.home ??= mesh.position.clone(); field.crate[mv.name] = { mesh, home: mesh.userData.home, cx: mv.obb.cx, cz: mv.obb.cz }; } }
    fieldGroup.add(g);
  }
  field.id = id; field.def = def;
  const big = Math.max(FIELD.w, FIELD.d);
  sun.position.set(FIELD.w / 2 + 600, 1600 + big * 0.2, FIELD.d / 2 + 300); sun.target.position.set(FIELD.w / 2, 0, FIELD.d / 2);
  Object.assign(sun.shadow.camera, { left: -big * 0.65, right: big * 0.65, top: big * 0.65, bottom: -big * 0.65, far: 4000 + big }); sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.set(big > 3000 ? 4096 : 2048, big > 3000 ? 4096 : 2048); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  controls.maxDistance = Math.max(9000, big * 2.2);
  sim.setField(mat, field.start); syncMovers();
  tracker = def ? new Tracker(def, sim) : null;
  localStorage.setItem("spike-sim-field", id);
  $("#fieldsel").value = id;
  renderMission(true); sensorHint(); renderReadings(true); userMoved = false; view("3d");
}
function syncMovers() {
  for (const mv of MOVERS) { const c = field.crate[mv.name]; if (c) c.mesh.position.set(c.home.x + (mv.obb.cx - c.cx) / 1000, c.home.y, c.home.z + (mv.obb.cz - c.cz) / 1000); }
}
let follow = false, viewKind = "3d", userMoved = false;
controls.addEventListener("start", () => { userMoved = true; });
function resize() { const r = canvas.parentElement.getBoundingClientRect(); renderer.setSize(r.width, r.height, false); camera.aspect = r.width / r.height; camera.updateProjectionMatrix(); if (!userMoved && viewKind !== "follow") view(viewKind); }
new ResizeObserver(resize).observe(canvas.parentElement);
// put the camera just far enough back that the whole mat (and its walls) fills the view
function fitField(dir) {
  const c = new THREE.Vector3(FIELD.w / 2, 0, FIELD.d / 2), d = dir.clone().normalize();
  const corners = []; for (const x of [-30, FIELD.w + 30]) for (const z of [-30, FIELD.d + 30]) for (const y of [0, 70]) corners.push(new THREE.Vector3(x, y, z));
  controls.target.copy(c);
  let lo = 300, hi = 20000;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2; camera.position.copy(c).addScaledVector(d, mid); camera.lookAt(c); camera.updateMatrixWorld(true);
    const ok = corners.every((p) => { const v = p.clone().project(camera); return Math.abs(v.x) < 0.96 && Math.abs(v.y) < 0.94 && v.z < 1; });
    if (ok) hi = mid; else lo = mid;
  }
  camera.position.copy(c).addScaledVector(d, hi);
}
function view(kind) {
  follow = kind === "follow"; viewKind = kind; if (kind !== "follow") userMoved = false;
  if (kind === "top") fitField(new THREE.Vector3(0, 1, 0.0001));
  if (kind === "3d") fitField(new THREE.Vector3(0, 1.15, 1));
  if (kind === "follow" && sim.robot) { const g = sim.robot.group.position; controls.target.copy(g); camera.position.set(g.x - 400, 420, g.z + 500); }
}
$("#v-wide").onclick = () => { const w = document.querySelector("main").classList.toggle("wide"); $("#v-wide").textContent = w ? "⇆ Show blocks" : "⇆ Field only"; setTimeout(() => { resize(); Blockly.svgResize(ws); }, 30); };
// zoom buttons and double-click to look closer at a spot (mat, box or robot)
let camTween = null;
function tweenTo(target, pos) { camTween = { t0: performance.now(), fT: controls.target.clone(), fP: camera.position.clone(), tT: target, tP: pos }; }
function zoomBy(f) { const d = camera.position.clone().sub(controls.target); const len = Math.min(controls.maxDistance, Math.max(controls.minDistance, d.length() * f)); tweenTo(controls.target.clone(), controls.target.clone().add(d.setLength(len))); userMoved = true; }
$("#z-in").onclick = () => zoomBy(0.6); $("#z-out").onclick = () => zoomBy(1 / 0.6);
// (the camera controls swallow the browser's dblclick, so spot two quick clicks ourselves)
let lastDown = { t: 0, x: 0, y: 0 };
canvas.addEventListener("pointerdown", (e) => {
  const now = performance.now();
  if (e.button === 0 && now - lastDown.t < 400 && Math.hypot(e.clientX - lastDown.x, e.clientY - lastDown.y) < 8) { lastDown.t = 0; lookCloser(e); return; }
  lastDown = { t: now, x: e.clientX, y: e.clientY };
}, { capture: true });
function lookCloser(e) {
  const r = canvas.getBoundingClientRect(), ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  const hit = ray.intersectObjects(scene.children, true)[0]; if (!hit) return;
  const p = hit.point, d = camera.position.clone().sub(controls.target); const len = Math.max(controls.minDistance, Math.min(d.length() * 0.45, 600));
  tweenTo(p.clone(), p.clone().add(d.setLength(len))); userMoved = true; follow = false;
}
$("#v-top").onclick = () => view("top"); $("#v-3d").onclick = () => view("3d"); $("#v-follow").onclick = () => view("follow");

// ---------------------------------------------------------------- simulation + robot
const sim = new Sim(drawMat());
let robotPlaced = null, robotName = "";
async function setRobot(placed, name) {
  if (sim.robot) scene.remove(sim.robot.group);
  robotPlaced = placed; robotName = name;
  const r = await buildRobot(placed, PART, loadModel);
  scene.add(r.group); sim.setRobot(r, field.start); tracker?.newRun(false);
  for (const k of Object.keys(robotPorts)) delete robotPorts[k];
  for (const p of placed) if (p.port && deviceOf(p.key) && deviceOf(p.key) !== "hub") robotPorts[p.port] = deviceOf(p.key);
  const drive = Object.values(r.motors).filter((m) => m.wheels.length).length;
  log(!r.hasHub ? "This robot has no hub." : drive < 2 ? `Only ${drive} motor drives a wheel that touches the floor — movement blocks need two.` : "");
  sensorHint();
  renderReadings(true); updatePython();
  // refresh port menus on blocks already in the workspace
  for (const b of ws.getAllBlocks(false)) for (const inp of b.inputList) for (const f of inp.fieldRow) if (f.kind || f instanceof Blockly.FieldDropdown) try { f.forceRerender && f.forceRerender(); } catch {}
}
async function robotFromModel(id) { const d = await (await fetch(`${ROBOTS_URL}${id}.json`)).json(); return d.steps.map((s, i) => ({ id: i + 1, key: s.key, pos: s.pos, quat: s.quat, port: s.port || null })); }
async function fillRobotMenu(selectId) {
  const lib = await (await fetch(ROBOTS_URL + "index.json")).json();
  let mine = null; try { mine = JSON.parse(localStorage.getItem("spike-sim-robot-for-missions") || "null"); } catch {}
  const opts = [];
  if (mine && mine.placed && mine.placed.length) opts.push([`mine`, `My robot: ${mine.name || "from the builder"}`]);
  for (const m of lib.models) opts.push([`model:${m.id}`, m.name]);
  opts.push(["file", "Open a robot file…"]);
  $("#robotsel").innerHTML = opts.map(([v, t]) => `<option value="${v}">${t.replace(/</g, "&lt;")}</option>`).join("");
  $("#robotsel").value = selectId && opts.some(([v]) => v === selectId) ? selectId : opts[0][0];
  return mine;
}
async function chooseRobot(v) {
  stopProgram("");
  if (v === "mine") { const mine = JSON.parse(localStorage.getItem("spike-sim-robot-for-missions")); await setRobot(mine.placed, mine.name); }
  else if (v.startsWith("model:")) { const id = v.slice(6); await setRobot(await robotFromModel(id), $("#robotsel").selectedOptions[0].textContent); }
  else if (v === "file") { robotFile.click(); return; }
  localStorage.setItem("spike-sim-code-robot", v);
}
const robotFile = Object.assign(document.createElement("input"), { type: "file", accept: ".json,application/json" });
robotFile.onchange = async () => {
  const f = robotFile.files[0]; if (!f) return; robotFile.value = "";
  try { const s = JSON.parse(await f.text()); if (s.app !== "spike-sim-builder" || !Array.isArray(s.placed)) throw new Error("that isn't a robot file from the builder"); if (s.placed.some((p) => !PART[p.key])) throw new Error("it uses a part that isn't in the set");
    localStorage.setItem("spike-sim-robot-for-missions", JSON.stringify(s)); await fillRobotMenu("mine"); await chooseRobot("mine"); toast(`Robot opened: ${s.name || f.name}.`);
  } catch (e) { toast(`Couldn't open that robot: ${e.message}.`); await fillRobotMenu(localStorage.getItem("spike-sim-code-robot")); }
};
$("#robotsel").onchange = (e) => chooseRobot(e.target.value);
$("#reset").onclick = () => { stopProgram(""); sim.reset(); tracker?.newRun(false); renderMission(); renderHub(); renderReadings(); };

// ---------------------------------------------------------------- missions: field menu, checklist, result file for Compass
function sensorHint() {
  if (!tracker || !sim.robot) return;
  const have = new Set(Object.values(robotPorts)), miss = tracker.needs().filter((n) => !have.has(n));
  if (miss.length) log(`This mission needs a ${miss.join(" and a ")} plugged in. Change your robot in the Builder, or pick a model that has one.`);
}
function renderMission(full) {
  const box = $("#mission");
  if (!tracker) { box.hidden = true; return; }
  box.hidden = false;
  const d = tracker.def;
  if (full) { $("#ms-title").textContent = d.title; $("#ms-topic").textContent = d.topic; $("#ms-intro").textContent = d.intro; }
  $("#ms-tasks").innerHTML = d.tasks.map((t) => { const st = tracker.state[t.id], pr = tracker.progress(t);
    return `<li class="${st.done ? "done" : ""}"><span class="tick">${st.done ? "✓" : ""}</span><span>${t.label.replace(/</g, "&lt;")}${pr ? ` <em>${pr}</em>` : ""}</span></li>`; }).join("");
  const done = d.tasks.filter((t) => tracker.state[t.id].done).length;
  $("#ms-sum").innerHTML = tracker.complete ? `<b>Mission complete!</b> Save your result for Compass.` : `${done} of ${d.tasks.length} done · bumps this run: ${sim.bumps}`;
  box.classList.toggle("complete", tracker.complete);
}
let lastMs = "";
function tickMission(dt) {
  if (!tracker) return;
  const ticked = tracker.update(dt);
  for (const t of ticked) toast(tracker.complete ? "🎉 Mission complete! Press “Save result” to keep it for Compass." : `✓ ${t.label}`);
  const key = JSON.stringify(tracker.state, (k, v) => (v instanceof Set ? v.size : v)) + sim.bumps;
  if (ticked.length || key !== lastMs) { lastMs = key; renderMission(); }
}
$("#ms-clear").onclick = () => { if (!tracker || !confirm("Clear all the ticks and start this mission again?")) return; stopProgram(""); sim.reset(); tracker.clear(); renderMission(); };
$("#ms-min").onclick = () => { const m = $("#mission").classList.toggle("min"); $("#ms-min").textContent = m ? "▸" : "▾"; };
$("#ms-save").onclick = () => {
  if (!tracker) return;
  const who = (prompt("Your name (so your teacher knows whose result this is)", localStorage.getItem("spike-sim-student") || "") || "").trim(); if (!who) return;
  localStorage.setItem("spike-sim-student", who);
  const out = { app: "spike-sim-mission", version: 1, student: who, ...tracker.result(), robot: robotName, ports: { ...robotPorts }, savedAt: new Date().toISOString(),
    program: { blocks: Blockly.serialization.workspaces.save(ws), python: toPython(ws, { pair: pairGuess() }) } };
  const blob = new Blob([JSON.stringify(out, null, 1)], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${who.replace(/[^\w-]+/g, "_")}_${tracker.def.id}.spikemission.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast(tracker.complete ? "Result saved. Upload this file to Compass." : "Result saved (not finished yet — it shows which tasks you've done). Upload it to Compass.");
};
$("#fieldsel").onchange = (e) => setField(e.target.value);

// ---------------------------------------------------------------- hub panel + readings
const M = $("#matrix"); M.innerHTML = "<i></i>".repeat(25);
const CENTRE = { white: "#ffffff", red: "#e5484d", green: "#2fbf71", blue: "#2d7dd2", azure: "#4cc3f0", yellow: "#fac80a", magenta: "#d63384", off: "#39414b" };
function renderHub() {
  [...M.children].forEach((el, i) => { const b = sim.pixels[i] * sim.brightness / 100; el.style.background = b > 0 ? `rgba(255,255,255,${0.25 + 0.75 * b / 100})` : "#39414b"; });
  $("#centre").style.background = CENTRE[sim.center] || "#fff";
}
let lastRead = "";
function renderReadings(force) {
  if (!sim.robot) return;
  const rows = [];
  for (const p of "ABCDEF") {
    const dev = robotPorts[p]; if (!dev) continue;
    let val = "";
    if (/motor/.test(dev)) { const m = sim.motor[p]; val = `${Math.round(((m.deg % 360) + 540) % 360 - 180)}° · ${Math.round(m.v / (sim.robot.motors[p]?.maxv || 1110) * 100)} %${sim.robot.motors[p]?.wheels.length ? " · drives a wheel" : ""}`; }
    if (dev === "colour sensor") { const c = sim.colorReading(p); val = `${c.color} · reflected ${c.refl} %`; }
    if (dev === "distance sensor") { const d = sim.distanceMM(p); val = d < 0 ? "nothing in range" : `${(d / 10).toFixed(1)} cm`; }
    if (dev === "force sensor") { const f = sim.forceN(p); val = f >= 1 ? `pressed · ${f} N` : "released"; }
    rows.push(`<tr><td>${p}</td><td>${dev}</td><td>${val}</td></tr>`);
  }
  rows.push(`<tr><td>⟳</td><td>hub</td><td>yaw ${Math.round(((sim.yawDeg() + 180) % 360 + 360) % 360 - 180)}° · timer ${(sim.t - sim.timer0).toFixed(1)} s${sim.blocked ? " · <b>bumped into something</b>" : ""}</td></tr>`);
  const html = rows.join("");
  if (force || html !== lastRead) { $("#readings").innerHTML = html; lastRead = html; }
}
let lastLog = "";
function log(m) { if (m === lastLog) return; lastLog = m; $("#log").textContent = m; }

// ---------------------------------------------------------------- sound
let actx = null, osc = null;
function beep(note, secs) {
  try {
    if (osc) { osc.stop(); osc = null; }
    if (note == null) return;
    actx ||= new AudioContext();
    osc = actx.createOscillator(); const g = actx.createGain(); g.gain.value = 0.08;
    osc.type = "square"; osc.frequency.value = 440 * 2 ** ((note - 69) / 12); osc.connect(g).connect(actx.destination); osc.start();
    if (secs != null) { const o = osc; setTimeout(() => { try { o.stop(); } catch {} }, secs * 1000); }
  } catch {}
}

// ---------------------------------------------------------------- blocks workspace
const theme = Blockly.Theme.defineTheme("spike", {
  base: Blockly.Themes.Classic,
  blockStyles: { variable_blocks: { colourPrimary: COL.variables }, variable_dynamic_blocks: { colourPrimary: COL.variables }, math_blocks: { colourPrimary: COL.operators }, text_blocks: { colourPrimary: COL.operators } },
  componentStyles: { workspaceBackgroundColour: "#f6f7f9", flyoutBackgroundColour: "#eceff3", flyoutOpacity: 1, scrollbarColour: "#c3c9d1" },
  fontStyle: { family: "Inter, Segoe UI, Arial, sans-serif", weight: "600", size: 11 },
});
const ws = Blockly.inject("blockly", { media: (window.SPIKE_CODE_MEDIA ?? "./media/"), toolbox: toolbox(), renderer: "zelos", theme, trashcan: true, zoom: { controls: true, wheel: true, startScale: 0.78 }, move: { scrollbars: true, drag: true, wheel: false }, sounds: false });
function defaultProgram() {
  const pair = Object.keys(robotPorts).filter((p) => /motor/.test(robotPorts[p])).slice(0, 2).join("+") || "A+B";
  return { blocks: { languageVersion: 0, blocks: [{ type: "spike_when_start", x: 40, y: 40, next: { block: { type: "spike_move_pair", fields: { PAIR: pair }, next: { block: { type: "spike_move_for", fields: { DIR: "fwd", UNIT: "cm" }, inputs: { AMOUNT: { shadow: { type: "math_number", fields: { NUM: 20 } } } },
    next: { block: { type: "spike_light_image", fields: { IMAGE: "HAPPY" } } } } } } } }] } };
}
function loadProgram(state) { ws.clear(); Blockly.serialization.workspaces.load(state, ws); }
$("#new").onclick = () => { if (confirm("Start a new program? Your blocks will be cleared.")) { loadProgram(defaultProgram()); } };
$("#save").onclick = () => {
  const name = (prompt("Name your program", localStorage.getItem("spike-sim-code-name") || "my-program") || "").trim(); if (!name) return;
  localStorage.setItem("spike-sim-code-name", name);
  const blob = new Blob([JSON.stringify({ app: "spike-sim-code", version: 1, name, robot: robotName, ports: { ...robotPorts }, savedAt: new Date().toISOString(), blocks: Blockly.serialization.workspaces.save(ws), python: toPython(ws, { pair: pairGuess() }) }, null, 1)], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${name.replace(/[^\w-]+/g, "_")}.spikecode.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast("Saved. Keep this file to keep working on your program.");
};
$("#open").onclick = () => $("#file").click();
$("#file").onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return; e.target.value = "";
  try { const s = JSON.parse(await f.text()); if (s.app !== "spike-sim-code" || !s.blocks) throw new Error("that isn't a program file from this page"); loadProgram(s.blocks); if (s.name) localStorage.setItem("spike-sim-code-name", s.name); toast(`Opened ${s.name || f.name}.`); }
  catch (err) { toast(`Couldn't open that file: ${err.message}.`); }
};
const pairGuess = () => { const b = ws.getAllBlocks(false).find((x) => x.type === "spike_move_pair"); return b ? b.getFieldValue("PAIR") : Object.keys(robotPorts).filter((p) => /motor/.test(robotPorts[p])).slice(0, 2).join("+") || "A+B"; };

// Python tab
function highlight(src) {
  const esc = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
  return src.split("\n").map((line) => {
    const i = line.indexOf("#"); const code = i >= 0 ? line.slice(0, i) : line, com = i >= 0 ? line.slice(i) : "";
    const lead = code.match(/^ */)[0].length;
    const body = esc(code.slice(lead)).replace(/(".*?")/g, '<span class="s">$1</span>').replace(/\b(from|import|async|def|await|while|True|False|for|in|range|if|else|not|and|or|global|return|lambda|pass|raise)\b/g, '<span class="k">$1</span>').replace(/\b(\d+(\.\d+)?)\b/g, '<span class="n">$1</span>') + (com ? `<span class="c">${esc(com)}</span>` : "");
    // each line is its own block, indented like the code; long lines wrap under themselves
    return `<span class="ln" style="margin-left:${lead}ch">${body || "\u200b"}</span>`;
  }).join("");
}
function updatePython() { if (!$("#pyview").hidden) $("#py").innerHTML = highlight(toPython(ws, { pair: pairGuess() })); }
$("#t-blocks").onclick = () => { $("#pyview").hidden = true; $("#t-blocks").classList.add("on"); $("#t-py").classList.remove("on"); Blockly.svgResize(ws); };
$("#t-py").onclick = () => { $("#pyview").hidden = false; $("#t-py").classList.add("on"); $("#t-blocks").classList.remove("on"); updatePython(); };
$("#copypy").onclick = async () => { try { await navigator.clipboard.writeText(toPython(ws, { pair: pairGuess() })); toast("Python copied."); } catch { toast("Select the code and copy it with Ctrl+C."); } };
ws.addChangeListener((e) => { if (e.isUiEvent) return; try { localStorage.setItem("spike-sim-code", JSON.stringify(Blockly.serialization.workspaces.save(ws))); } catch {} updatePython(); });

// ---------------------------------------------------------------- block help: help bar, right-click "What does this block do?", example pop-up, guide
const DEF = Object.fromEntries(BLOCKS.map((d) => [d.type, d]));
function blockTitle(type) {
  const d = DEF[type]; if (!d) return type;
  return d.message.replace(/%(\d)/g, (_, i) => {
    const a = d.args[i - 1]; if (!a) return "";
    if (a.type === "input_value") return a.check === "Boolean" ? "⟨ ⟩" : "( )";
    if (a.type === "field_port") return "A";
    if (a.type === "field_pair") return "A+B";
    if (a.type === "field_dropdown") return a.options[0][0];
    return "";
  }).replace(/%%/g, "%").replace(/\s+/g, " ").trim();
}
let hbType = null;
function showHelpBar(type) {
  hbType = HELP[type] ? type : null;
  if (!hbType) { $("#hb-chip").style.background = "#c8ced6"; $("#hb-text").innerHTML = "Hover over a block to see what it does. Click a block, then <b>Example</b>, to see it used in a program."; $("#hb-ex").hidden = true; return; }
  $("#hb-chip").style.background = COL[DEF[type].cat]; $("#hb-text").textContent = HELP[type][0]; $("#hb-ex").hidden = false;
}
$("#hb-ex").onclick = () => hbType && openHelp(hbType);
let exWs = null, exType = null;
function openHelp(type) {
  const d = DEF[type], h = HELP[type]; if (!d || !h) return;
  exType = type;
  $("#bh-chip").style.background = COL[d.cat]; $("#bh-title").textContent = blockTitle(type);
  $("#bh-group").textContent = `${GROUPS[d.cat][0]} group — ${GROUPS[d.cat][1]}`;
  $("#bh-what").textContent = h[0];
  $("#bh-tip").hidden = !h[2]; $("#bh-tip").textContent = h[2] ? `Tip: ${h[2]}` : "";
  $("#bhelp").hidden = false;
  if (!exWs) exWs = Blockly.inject("exws", { media: (window.SPIKE_CODE_MEDIA ?? "./media/"), readOnly: true, renderer: "zelos", theme, scrollbars: true, zoom: { startScale: 0.8 }, sounds: false });
  exWs.clear(); Blockly.serialization.workspaces.load(exampleProgram(type), exWs);
  setTimeout(() => { Blockly.svgResize(exWs); exWs.zoomToFit(); if (exWs.getScale() > 0.9) exWs.setScale(0.9); exWs.scrollCenter(); }, 30);
  $("#expy").textContent = toPython(exWs, { pair: pairGuess() });
}
$("#bh-add").onclick = () => {
  if (!exType) return;
  const prog = exampleProgram(exType).blocks.blocks[0];
  const right = ws.getTopBlocks(false).reduce((m, b) => Math.max(m, b.getBoundingRectangle().right), 0);
  prog.x = right + 40; prog.y = 20;
  Blockly.serialization.blocks.append(prog, ws);
  $("#bhelp").hidden = true; toast("Example added to the right of your blocks. If you already have a 'when program starts' stack, both run together — remove one if you only want the example.");
};
Blockly.ContextMenuRegistry.registry.register({
  id: "spikeHelp", scopeType: Blockly.ContextMenuRegistry.ScopeType.BLOCK, weight: -10,
  displayText: "What does this block do?",
  preconditionFn: (scope) => (HELP[scope.block.type] ? "enabled" : "hidden"),
  callback: (scope) => openHelp(scope.block.type),
});
ws.addChangeListener((e) => {
  if (e.type === Blockly.Events.SELECTED) { const b = e.newElementId && ws.getBlockById(e.newElementId); showHelpBar(b ? b.type : null); }
});
// hovering a block in the flyout updates the help bar too
document.querySelector("#blockly").addEventListener("pointerover", (e) => {
  const g = e.target.closest && e.target.closest(".blocklyDraggable"); if (!g) return;
  const id = g.getAttribute("data-id"); const fl = ws.getFlyout && ws.getFlyout();
  const b = id && ((fl && fl.getWorkspace().getBlockById(id)) || ws.getBlockById(id));
  if (b && HELP[b.type]) showHelpBar(b.type);
});
function buildGuide() {
  const cats = ["motors", "movement", "light", "sound", "events", "control", "sensors", "operators", "variables"];
  $("#guidelist").innerHTML = cats.map((c) => `<div class="ggroup" style="border-color:${COL[c]}"><h3 style="color:${c === "events" ? "#b88600" : COL[c]}">${GROUPS[c][0]}</h3><p>${GROUPS[c][1]}</p>
    <ul>${BLOCKS.filter((d) => d.cat === c).map((d) => `<li><b>${blockTitle(d.type).replace(/</g, "&lt;")}</b><span>${(HELP[d.type] || [""])[0]}</span>${HELP[d.type] ? `<button data-help="${d.type}">Example</button>` : ""}</li>`).join("")}
    ${c === "variables" ? `<li><b>make a variable</b><span>Click <i>Create variable…</i> in the Variables group, give it a name, then use 'set', 'change' and the round variable block.</span></li>` : ""}</ul></div>`).join("");
}
$("#guidebtn").onclick = () => { buildGuide(); $("#guide").hidden = false; };
$("#guidelist").addEventListener("click", (e) => { const b = e.target.closest("[data-help]"); if (b) { $("#guide").hidden = true; openHelp(b.dataset.help); } });

// ---------------------------------------------------------------- draggable divider between blocks and field
(() => {
  const main = document.querySelector("main"), split = $("#split");
  const set = (px) => { const w = main.getBoundingClientRect().width; px = Math.max(260, Math.min(w - 340, px)); main.style.setProperty("--lw", `${px}px`); };
  const saved = Number(localStorage.getItem("spike-sim-code-split")); if (saved) set(saved);
  split.addEventListener("pointerdown", (e) => {
    split.setPointerCapture(e.pointerId); split.classList.add("drag");
    const move = (ev) => { set(ev.clientX - main.getBoundingClientRect().left); Blockly.svgResize(ws); };
    const up = () => { split.classList.remove("drag"); split.removeEventListener("pointermove", move); split.removeEventListener("pointerup", up); localStorage.setItem("spike-sim-code-split", parseFloat(getComputedStyle(main).getPropertyValue("--lw")) || ""); Blockly.svgResize(ws); };
    split.addEventListener("pointermove", move); split.addEventListener("pointerup", up);
  });
  split.addEventListener("dblclick", () => { main.style.removeProperty("--lw"); localStorage.removeItem("spike-sim-code-split"); Blockly.svgResize(ws); });
  new ResizeObserver(() => Blockly.svgResize(ws)).observe($("#left"));
})();

// ---------------------------------------------------------------- run / stop
let running = false, runId = 0;
const ui = { warn: (m) => log(m), hub: renderHub, beep, stopped: (m) => stopProgram(m) };
async function runProgram() {
  if (!sim.robot) return;
  stopProgram(""); sim.reset(); tracker?.newRun(); renderMission(); renderHub(); log("");
  let program;
  try {
    const src = toJS(ws);
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    program = new Function("api", src);
    var api = makeApi(sim, ui); program = program(api);
  } catch (e) { log(`Something in the blocks can't run: ${e.message}`); return; }
  if (!program.starts.length && !program.events.length) { log("Add a 'when program starts' block (Events) to start your program."); return; }
  running = true; const id = ++runId; sim.stopped = false;
  $("#run").disabled = true; $("#stop").disabled = false; $("#status").textContent = "Running"; $("#status").className = "run";
  if (follow) view("follow");
  const guard = (fn) => fn().catch((e) => { if (!(e instanceof Stop)) { log(`Error: ${e.message}`); console.error(e); } });
  const eventLoops = program.events.map((ev) => guard(async () => { while (true) { await sim.waitFor(() => !!ev.cond()); await ev.body(); await sim.waitFor(() => !ev.cond()); } }));
  await Promise.all(program.starts.map((f) => guard(f)));
  if (id !== runId) return;
  if (!program.events.length) stopProgram("Program finished.");
}
function stopProgram(msg) {
  if (running) { sim.stopEverything(); beep(null); }
  running = false;
  for (const p of "ABCDEF") { sim.motor[p].target = 0; sim.motor[p].goal = null; }
  $("#run").disabled = false; $("#stop").disabled = true; $("#status").textContent = msg || "Ready"; $("#status").className = "";
}
$("#run").onclick = runProgram;
$("#stop").onclick = () => stopProgram("Stopped.");

// ---------------------------------------------------------------- main loop
let last = performance.now();
(function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (sim.robot) {
    // the robot keeps rolling to a stop after a program ends; physics runs in 5 ms steps
    let t = dt; while (t > 1e-6) { const h = Math.min(0.005, t); sim.step(h); tickMission(h); t -= h; }
    syncMovers();
    if (follow && !camTween) { const g = sim.robot.group.position, d = g.clone().sub(controls.target); controls.target.add(d); camera.position.add(d); }
    renderReadings();
  }
  if (camTween) { const t = Math.min((now - camTween.t0) / 450, 1), k = t * (2 - t); controls.target.lerpVectors(camTween.fT, camTween.tT, k); camera.position.lerpVectors(camTween.fP, camTween.tP, k); if (t >= 1) camTween = null; }
  controls.update(); renderer.render(scene, camera); requestAnimationFrame(frame);
})(last);

// ---------------------------------------------------------------- start up
const wantMine = new URLSearchParams(location.search).get("robot") === "mine" || window.SPIKE_ROBOT === "mine";
const saved = wantMine ? "mine" : localStorage.getItem("spike-sim-code-robot");
try { missionIndex = await (await fetch(MISSIONS_URL + "index.json")).json(); } catch { missionIndex = { missions: [] }; }
$("#fieldsel").innerHTML = `<option value="test">Test field</option>` + missionIndex.missions.map((m) => `<option value="${m.id}" title="${m.topic}">Mission ${m.title}</option>`).join("");
const wantField = new URLSearchParams(location.search).get("field") || localStorage.getItem("spike-sim-field") || "test";
await setField(missionIndex.missions.some((m) => m.id === wantField) ? wantField : "test");
const mine = await fillRobotMenu(saved);
await chooseRobot($("#robotsel").value);
try { const s = JSON.parse(localStorage.getItem("spike-sim-code") || "null"); if (s && s.blocks && s.blocks.blocks && s.blocks.blocks.length) loadProgram(s); else loadProgram(defaultProgram()); } catch { loadProgram(defaultProgram()); }
renderHub(); resize(); view("3d"); renderMission(true); sensorHint();
$("#loading").remove();
$("#tobuilder").href = window.SPIKE_BUILDER_URL ?? "../builder/index.html";
if (window.SPIKE_GO) $("#tobuilder").addEventListener("click", (e) => { e.preventDefault(); window.SPIKE_GO("builder"); });
window.__code = { setField, tracker: () => tracker, field, movers: () => MOVERS.map((m) => [m.name, Math.round(m.obb.cx), Math.round(m.obb.cz)]), openHelp, showHelpBar, camDist: () => Math.round(camera.position.distanceTo(controls.target)), robotScreen: () => { const v = sim.robot.group.position.clone(); v.y = 40; v.project(camera); const r = canvas.getBoundingClientRect(); return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height]; }, ws, sim, Blockly, runProgram, stopProgram, toPython: () => toPython(ws, { pair: pairGuess() }), toJS: () => toJS(ws), loadProgram, chooseRobot, robotPorts, view };

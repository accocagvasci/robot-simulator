import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

const $ = (s) => document.querySelector(s);
const loader = new GLTFLoader();
const cache = new Map();
const loadPart = (key) => {
  if (!cache.has(key)) cache.set(key, fetch(`models/${key}.json`).then((r) => r.json()).then(({ glb }) => new Promise((res, rej) => {
    const bin = atob(glb), buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    loader.parse(buf.buffer, "", (g) => res(g.scene), rej);
  })));
  return cache.get(key).then((s) => s.clone(true));
};

function prep(obj) {
  obj.traverse((o) => {
    if (o.isMesh) {
      const m = o.material;
      o.geometry.computeVertexNormals();
      const c = m.color ? m.color.clone() : new THREE.Color("#888");
      const opacity = m.opacity ?? 1;
      o.material = new THREE.MeshStandardMaterial({ vertexColors: !!o.geometry.attributes.color, color: o.geometry.attributes.color ? 0xffffff : c, roughness: 0.42, metalness: 0.0, side: THREE.DoubleSide, flatShading: false, transparent: opacity < 1, opacity });
      if (o.geometry.attributes.color) {
        const a = o.geometry.attributes.color;
        if (a.itemSize === 4 && a.getW(0) < 0.99) { o.material.transparent = true; o.material.opacity = Math.max(0.35, a.getW(0)); }
      }
    }
  });
  return obj;
}

// ---------- thumbnails ----------
const thumbR = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
thumbR.setSize(220, 165);
thumbR.outputColorSpace = THREE.SRGBColorSpace;
thumbR.toneMapping = THREE.ACESFilmicToneMapping; thumbR.toneMappingExposure = 1.0;
function stageLights(scene) {
  scene.add(new THREE.HemisphereLight(0xffffff, 0x6f7889, 0.8));
  const k = new THREE.DirectionalLight(0xffffff, 1.5); k.position.set(2, 3, 2.5); scene.add(k);
  const r = new THREE.DirectionalLight(0xbcd2ff, 0.9); r.position.set(-3, 1, -2); scene.add(r);
}
function frame(cam, obj, dir = new THREE.Vector3(1, 0.8, 1.25)) {
  const box = new THREE.Box3().setFromObject(obj), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const r = Math.max(size.length() / 2, 4);
  cam.near = r / 50; cam.far = r * 50; cam.updateProjectionMatrix();
  cam.position.copy(c).add(dir.normalize().multiplyScalar(r / Math.tan((cam.fov * Math.PI) / 360) * 1.05));
  cam.lookAt(c);
  return { c, r };
}
async function thumb(key) {
  const scene = new THREE.Scene(); stageLights(scene);
  const obj = prep(await loadPart(key)); scene.add(obj);
  const cam = new THREE.PerspectiveCamera(30, 220 / 165, 1, 1000); frame(cam, obj);
  thumbR.render(scene, cam);
  return thumbR.domElement.toDataURL("image/png");
}

// ---------- viewer ----------
let V = null;
function viewer() {
  if (V) return V;
  const canvas = $("#view");
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene(); stageLights(scene);
  const cam = new THREE.PerspectiveCamera(30, 1, 1, 1000);
  const ctl = new OrbitControls(cam, canvas); ctl.enableDamping = true;
  const holder = new THREE.Group(); scene.add(holder);
  const conn = new THREE.Group(); scene.add(conn);
  const size = () => { const b = canvas.parentElement.getBoundingClientRect(); r.setSize(b.width, b.height, false); cam.aspect = b.width / b.height; cam.updateProjectionMatrix(); };
  new ResizeObserver(size).observe(canvas.parentElement);
  (function loop() { ctl.update(); r.render(scene, cam); requestAnimationFrame(loop); })();
  V = { r, scene, cam, ctl, holder, conn, size };
  return V;
}
const MAT = {
  F: new THREE.MeshBasicMaterial({ color: "#ff8a00", transparent: true, opacity: 0.85, depthTest: false }),
  FA: new THREE.MeshBasicMaterial({ color: "#e0245e", transparent: true, opacity: 0.9, depthTest: false }),
  M: new THREE.MeshBasicMaterial({ color: "#1f8fff", transparent: true, opacity: 0.85, depthTest: false }),
  MA: new THREE.MeshBasicMaterial({ color: "#7b2ff7", transparent: true, opacity: 0.9, depthTest: false }),
};
function connMesh(c) {
  const a = new THREE.Vector3(...c.a), b = new THREE.Vector3(...c.b);
  const len = a.distanceTo(b);
  const axle = c.shape.includes("A") && !c.shape.includes("R");
  const key = c.g + (axle ? "A" : "");
  const geo = axle ? new THREE.BoxGeometry(1.2, len, 1.2) : c.g === "F" ? new THREE.CylinderGeometry(Math.min(c.r, 4) + 0.3, Math.min(c.r, 4) + 0.3, Math.max(len, 0.6), 20, 1, true) : new THREE.CylinderGeometry(0.9, 0.9, len, 10);
  const m = new THREE.Mesh(geo, MAT[key] || MAT[c.g]);
  m.renderOrder = 10;
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return m;
}
async function open(p) {
  const v = viewer();
  $("#detail").hidden = false;
  v.size();
  v.holder.clear(); v.conn.clear();
  const obj = prep(await loadPart(p.key)); v.holder.add(obj);
  const { c } = frame(v.cam, obj); v.ctl.target.copy(c);
  for (const k of p.conn) v.conn.add(connMesh(k));
  v.conn.visible = $("#showConn").checked;
  const counts = { pinhole: 0, axlehole: 0, pin: 0, axle: 0, stud: 0, antistud: 0 };
  for (const k of p.conn) {
    const axle = k.shape.includes("A") && !k.shape.includes("R");
    const stud = k.r > 3.5 && k.secs.length === 1 && k.secs[0][2] <= 2;
    if (k.g === "F") counts[axle ? "axlehole" : stud ? "antistud" : "pinhole"]++;
    else counts[axle ? "axle" : stud || k.r > 3.5 ? "stud" : "pin"]++;
  }
  const dims = p.bbox[1].map((v, i) => (v - p.bbox[0][i]).toFixed(1));
  $("#dname").textContent = p.title;
  $("#dmeta").innerHTML = `
    <div><b>${p.qty}</b> in the kit · ${p.colour}</div>
    <div>BrickLink <code>${p.bricklink}</code> · LDraw <code>${p.ldraw}</code></div>
    <div>Size: ${dims[0]} × ${dims[1]} × ${dims[2]} mm</div>
    ${p.gear ? `<div>Gear: <b>${p.gear} teeth</b></div>` : ""}
    <div class="cc">${Object.entries(counts).filter(([, n]) => n).map(([k, n]) => `<span class="chip ${k}">${n} ${k.replace("pinhole", "pin hole").replace("axlehole", "axle hole").replace("antistud", "stud socket")}${n > 1 ? "s" : ""}</span>`).join("") || "<span class='chip'>no connection points</span>"}</div>
    ${p.note ? `<div class="note">${p.note}</div>` : ""}`;
}
$("#showConn").addEventListener("change", (e) => { if (V) V.conn.visible = e.target.checked; });
$("#close").addEventListener("click", () => ($("#detail").hidden = true));
addEventListener("keydown", (e) => { if (e.key === "Escape") $("#detail").hidden = true; });

// ---------- list ----------
const data = await (await fetch("parts.json")).json();
$("#total").textContent = `${data.pieces} pieces · ${data.parts.length} part types`;
const cats = [...new Set(data.parts.map((p) => p.cat))];
const ORDER = ["Hub, motors & sensors", "Beams, frames & panels", "Connectors", "Pins", "Axles", "Gears", "Wheels & tyres", "Bricks, plates & decoration"];
cats.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
let filter = "All", q = "";
const tabs = $("#tabs");
tabs.innerHTML = ["All", ...cats].map((c) => `<button data-c="${c}" class="${c === "All" ? "on" : ""}">${c}</button>`).join("");
tabs.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; filter = b.dataset.c; tabs.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); render(); });
$("#search").addEventListener("input", (e) => { q = e.target.value.toLowerCase(); render(); });
const thumbs = new Map();
function render() {
  const list = data.parts.filter((p) => (filter === "All" || p.cat === filter) && (!q || (p.name + p.title + p.bricklink + p.ldraw + p.colour).toLowerCase().includes(q)));
  $("#grid").innerHTML = list.map((p, i) => `<button class="card" data-i="${data.parts.indexOf(p)}"><img alt="" data-key="${p.key}" src="${thumbs.get(p.key) || ""}"><span class="qty">×${p.qty}</span><span class="nm">${p.name}</span><span class="cl"><i style="background:${swatch(p.colour)}"></i>${p.colour}</span></button>`).join("") || `<p class="empty">No parts match.</p>`;
  $("#count").textContent = `${list.length} shown`;
}
function swatch(c) { return { Black: "#1B2A34", Blue: "#1E5AA8", Green: "#00852B", Red: "#B40000", Yellow: "#FAC80A", White: "#F4F4F4", Tan: "#B0A06F", Magenta: "#901F76", "Light Bluish Gray": "#A0A5A9", "Medium Azure": "#68C3E2", "Flat Silver": "#898788", "Trans-Clear": "#e8f1f6" }[c] || "#888"; }
$("#grid").addEventListener("click", (e) => { const b = e.target.closest(".card"); if (b) open(data.parts[+b.dataset.i]); });
render();
// make thumbnails one by one
for (const p of data.parts) {
  try { const url = await thumb(p.key); thumbs.set(p.key, url); document.querySelectorAll(`img[data-key="${p.key}"]`).forEach((im) => (im.src = url)); } catch (err) { console.error(p.key, err); }
}
$("#loading").remove();

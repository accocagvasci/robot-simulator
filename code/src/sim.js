// Test field + robot simulator. Units: mm, seconds, degrees. Field: x right, z down the mat, y up.
import * as THREE from "three";

export const FIELD = { w: 2400, d: 1200, px: 1 }; // px = mm per pixel of the mat picture
const DEVICES = { "45601": "hub", "54675": "large motor", "54696": "medium motor", "37308": "colour sensor", "37316": "distance sensor", "37312": "force sensor" };
export const deviceOf = (key) => { const k = Object.keys(DEVICES).find((d) => key.startsWith(d)); return k ? DEVICES[k] : null; };
const MAXV = { "medium motor": 1110, "large motor": 1050 }; // deg/s at 100 %

// ---------------------------------------------------------------- the mat (drawn once, also sampled by the colour sensor)
export function drawMat() {
  const c = document.createElement("canvas"); c.width = FIELD.w; c.height = FIELD.d;
  const g = c.getContext("2d");
  g.fillStyle = "#f4f4f0"; g.fillRect(0, 0, FIELD.w, FIELD.d);
  // 10 cm grid
  g.strokeStyle = "#e3e3dc"; g.lineWidth = 2;
  for (let x = 100; x < FIELD.w; x += 100) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, FIELD.d); g.stroke(); }
  for (let z = 100; z < FIELD.d; z += 100) { g.beginPath(); g.moveTo(0, z); g.lineTo(FIELD.w, z); g.stroke(); }
  // start box
  g.fillStyle = "#d9dde3"; g.fillRect(80, 420, 340, 360);
  g.fillStyle = "#6b7480"; g.font = "bold 44px Arial"; g.textAlign = "center"; g.fillText("START", 250, 470);
  // black line loop (2 cm wide)
  g.strokeStyle = "#141414"; g.lineWidth = 20;
  const r = 230; g.beginPath(); g.roundRect(560, 240, 1300, 720, r); g.stroke();
  // red stop mark across the top straight, green across the bottom
  g.fillStyle = "#d62828"; g.fillRect(1190, 215, 40, 50);
  g.fillStyle = "#1f9d4b"; g.fillRect(1190, 935, 40, 50);
  // colour squares
  for (const [col, x, z] of [["#d62828", 2050, 120], ["#1f9d4b", 2050, 930], ["#1f5fd6", 2180, 520], ["#f2c500", 600, 1030], ["#c2185b", 980, 1030]]) { g.fillStyle = col; g.fillRect(x, z, 150, 150); }
  // distance marks along the start lane
  g.fillStyle = "#6b7480"; g.font = "28px Arial"; g.textAlign = "left";
  for (let cm = 10; cm <= 40; cm += 10) { const x = 250 + cm * 10; g.fillRect(x - 1, 795, 3, 40); g.fillText(`${cm} cm`, x - 26, 870); }
  return c;
}
export const TEST_OBSTACLES = [
  // walls round the mat
  { x: -20, z: -20, w: FIELD.w + 40, d: 20, h: 60, wall: true }, { x: -20, z: FIELD.d, w: FIELD.w + 40, d: 20, h: 60, wall: true },
  { x: -20, z: 0, w: 20, d: FIELD.d, h: 60, wall: true }, { x: FIELD.w, z: 0, w: 20, d: FIELD.d, h: 60, wall: true },
  // a box to find with the distance sensor / push with the bumper
  { x: 1140, z: 530, w: 140, d: 140, h: 140, colour: "#f08c00" },
];
// what is on the current field (filled by setField in main.js): solid blocks, ramp/plateau surfaces, things the robot can push
export const OBSTACLES = [], SURFACES = [], MOVERS = [];
const STEP = 12; // mm: the highest edge the wheels roll over

// ---------------------------------------------------------------- geometry: blocks are 4-corner footprints (xz) with a bottom y0 and height h
const hexRgb = (h) => { const n = parseInt(String(h || "#c8ced6").slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
export function prep(o) {
  if (!o.poly) o.poly = [[o.x, o.z], [o.x + o.w, o.z], [o.x + o.w, o.z + o.d], [o.x, o.z + o.d]];
  o.y0 ??= 0; o.h ??= 0;
  o.rgb = hexRgb(o.c || o.colour || (o.wall ? "#c8ced6" : null));
  obb(o); return o;
}
function obb(o) {
  const [a, b, , d] = o.poly, ux = b[0] - a[0], uz = b[1] - a[1], vx = d[0] - a[0], vz = d[1] - a[1], lu = Math.hypot(ux, uz) || 1, lv = Math.hypot(vx, vz) || 1;
  o.obb = { cx: o.poly.reduce((s, p) => s + p[0], 0) / 4, cz: o.poly.reduce((s, p) => s + p[1], 0) / 4, ux: ux / lu, uz: uz / lu, vx: vx / lv, vz: vz / lv, hu: lu / 2, hv: lv / 2 };
}
export function inside(o, x, z, m = 0) {
  const b = o.obb, dx = x - b.cx, dz = z - b.cz;
  return Math.abs(dx * b.ux + dz * b.uz) <= b.hu + m && Math.abs(dx * b.vx + dz * b.vz) <= b.hv + m;
}
export function polyHit(P, Q) { // separating-axis test for two convex polygons [[x, z], ...]
  for (const poly of [P, Q]) for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], ax = -(b[1] - a[1]), az = b[0] - a[0];
    let p0 = Infinity, p1 = -Infinity, q0 = Infinity, q1 = -Infinity;
    for (const [x, z] of P) { const v = x * ax + z * az; p0 = Math.min(p0, v); p1 = Math.max(p1, v); }
    for (const [x, z] of Q) { const v = x * ax + z * az; q0 = Math.min(q0, v); q1 = Math.max(q1, v); }
    if (p1 < q0 || q1 < p0) return false;
  }
  return true;
}
export function distToBlock(o, x, z) { // distance in xz from a point to a block's footprint (0 inside)
  const b = o.obb, dx = x - b.cx, dz = z - b.cz;
  const u = Math.max(0, Math.abs(dx * b.ux + dz * b.uz) - b.hu), v = Math.max(0, Math.abs(dx * b.vx + dz * b.vz) - b.hv);
  return Math.hypot(u, v);
}
export function heightAt(x, z) { // height of the ground (ramps, plateaus), 0 = the mat
  let y = 0;
  for (const s of SURFACES) {
    if (!inside(s, x, z)) continue;
    const b = s.obb, t = s.rise ? Math.max(0, Math.min(1, ((x - s.poly[0][0]) * b.vx + (z - s.poly[0][1]) * b.vz) / (2 * b.hv))) : 0;
    y = Math.max(y, s.y0 + s.rise * t);
  }
  return y;
}
function rayBlock(ray, o, y0, y1) { // ray against a block, done in the block's own frame
  const b = o.obb, ox = ray.origin.x - b.cx, oz = ray.origin.z - b.cz;
  const lo = new THREE.Vector3(ox * b.ux + oz * b.uz, ray.origin.y, ox * b.vx + oz * b.vz);
  const ld = new THREE.Vector3(ray.direction.x * b.ux + ray.direction.z * b.uz, ray.direction.y, ray.direction.x * b.vx + ray.direction.z * b.vz);
  const hit = new THREE.Ray(lo, ld).intersectBox(new THREE.Box3(new THREE.Vector3(-b.hu, y0, -b.hv), new THREE.Vector3(b.hu, y1, b.hv)), new THREE.Vector3());
  return hit ? hit.distanceTo(lo) : Infinity;
}
export function moveBlock(o, dx, dz) { for (const p of o.poly) { p[0] += dx; p[1] += dz; } o.obb.cx += dx; o.obb.cz += dz; }

// ---------------------------------------------------------------- a mission field's mat picture (what the colour sensor sees), from the arena's paint layers
export function paintArena(def) {
  const px = FIELD.px, c = document.createElement("canvas"); c.width = Math.ceil(def.size[0] / px); c.height = Math.ceil(def.size[1] / px);
  const g = c.getContext("2d"); g.scale(1 / px, 1 / px); g.lineJoin = "round"; g.lineWidth = 0.7 * px;
  g.fillStyle = "#f4f4f0"; g.fillRect(0, 0, def.size[0], def.size[1]);
  for (const L of def.paint) {
    g.fillStyle = g.strokeStyle = L.c; g.beginPath();
    for (let i = 0; i < L.t.length; i += 6) { g.moveTo(L.t[i], L.t[i + 1]); g.lineTo(L.t[i + 2], L.t[i + 3]); g.lineTo(L.t[i + 4], L.t[i + 5]); g.closePath(); }
    g.fill(); g.stroke(); // the thin stroke hides hairline seams between triangles
  }
  return c;
}

// ---------------------------------------------------------------- robot geometry from the builder's parts
const ROLL = /^(39367|56903|61254|4185|2815)/; // wheels and tyres in set 45678
export async function buildRobot(placed, PART, loadModel) {
  const group = new THREE.Group(), body = new THREE.Group(); group.add(body);
  const parts = [];
  for (const p of placed) {
    const o = (await loadModel(p.key)).clone(true);
    o.position.fromArray(p.pos); o.quaternion.fromArray(p.quat); o.updateMatrixWorld(true);
    const dev = deviceOf(p.key);
    o.traverse((m) => { if (m.isMesh) { m.castShadow = true; if (m.name === "c511" || (dev && dev !== "hub" && (m.name === "c47" || m.name === "c334"))) m.visible = false; } });
    body.add(o); parts.push({ p, o, dev });
  }
  const solid = (o) => { o.updateMatrixWorld(true); const b = new THREE.Box3(); o.traverse((m) => { if (m.isMesh && m.visible) b.expandByObject(m); }); return b; };
  // stand it on the floor
  let minY = Infinity; for (const x of parts) minY = Math.min(minY, solid(x.o).min.y);
  body.position.y = -minY; body.updateMatrixWorld(true);
  const all = new THREE.Box3(); for (const x of parts) all.union(solid(x.o));
  const M = (p) => new THREE.Matrix4().compose(new THREE.Vector3(...p.pos).add(new THREE.Vector3(0, -minY, 0)), new THREE.Quaternion(...p.quat), new THREE.Vector3(1, 1, 1));
  const L = (p, v) => new THREE.Vector3(...v).applyMatrix4(M(p));
  const D = (p, v) => new THREE.Vector3(...v).applyQuaternion(new THREE.Quaternion(...p.quat)).normalize();
  // motors: output axis from the axle-hole connection
  const motors = {};
  for (const x of parts) {
    if (!/motor/.test(x.dev || "") || !x.p.port) continue;
    // SPIKE Prime motors (LDraw 54696/54675): output disc on the local +Y face, turning about the Y axis at x = z = 0
    const centre = L(x.p, [0, 0, 0]), axis = D(x.p, [0, 1, 0]);
    motors[x.p.port] = { port: x.p.port, kind: x.dev, centre, axis, maxv: MAXV[x.dev] || 1000, wheels: [] };
  }
  // wheels touching the floor
  const groundY = 0, wheels = [];
  for (const x of parts) {
    if (!ROLL.test(x.p.key)) continue;
    const b = solid(x.o); if (b.min.y > groundY + 2) continue;
    const centre = b.getCenter(new THREE.Vector3()), R = (b.max.y - b.min.y) / 2;
    // its axle: the thinnest direction of the part
    const lb = new THREE.Box3(); x.o.traverse((m) => { if (m.isMesh) { m.geometry.computeBoundingBox(); lb.union(m.geometry.boundingBox); } });
    const s = lb.getSize(new THREE.Vector3()), local = s.x < s.y && s.x < s.z ? [1, 0, 0] : s.y < s.z ? [0, 1, 0] : [0, 0, 1];
    const axis = D(x.p, local);
    if (wheels.some((w) => w.centre.distanceTo(centre) < 4)) { const w = wheels.find((w) => w.centre.distanceTo(centre) < 4); w.R = Math.max(w.R, R); continue; }
    wheels.push({ centre, R, axis, motor: null });
  }
  for (const w of wheels) {
    // the nearest motor whose output axle line runs through the wheel's centre
    let best = null, bd = Infinity;
    for (const m of Object.values(motors)) {
      const rel = w.centre.clone().sub(m.centre), along = rel.dot(m.axis), off = rel.clone().sub(m.axis.clone().multiplyScalar(along)).length();
      if (off < 6 && Math.abs(w.axis.dot(m.axis)) > 0.95 && along > 0 && rel.length() < bd) { bd = rel.length(); best = m; }
    }
    if (best) { w.motor = best.port; best.wheels.push(w); }
  }
  // sensors
  const sensors = {};
  for (const x of parts) {
    if (!x.p.port || !x.dev || /motor|hub/.test(x.dev)) continue;
    if (x.dev === "colour sensor") sensors[x.p.port] = { kind: "color", lens: L(x.p, [0, 0, 39.2]), dir: D(x.p, [0, 0, 1]) };
    if (x.dev === "distance sensor") sensors[x.p.port] = { kind: "distance", eye: L(x.p, [0, 0, 51.6]), dir: D(x.p, [0, 0, 1]) };
    if (x.dev === "force sensor") sensors[x.p.port] = { kind: "force", tip: L(x.p, [0, 0, 35]), dir: D(x.p, [0, 0, 1]) };
  }
  return { group, body, motors, wheels, sensors, foot: { minX: all.min.x, maxX: all.max.x, minZ: all.min.z, maxZ: all.max.z }, height: all.max.y - all.min.y, hasHub: parts.some((x) => x.dev === "hub") };
}

// ---------------------------------------------------------------- runtime: motors, drive, sensors, hub
class Stop extends Error {}
const IMAGES = {
  HAPPY: "09090 09090 00000 90009 09990", SAD: "09090 09090 00000 09990 90009", HEART: "09090 99999 99999 09990 00900",
  YES: "00000 00009 00090 90900 09000", NO: "90009 09090 00900 09090 90009", ARROW_N: "00900 09990 90909 00900 00900",
  ARROW_E: "00900 00090 99999 00090 00900", ARROW_S: "00900 00900 90909 09990 00900", ARROW_W: "00900 09000 99999 09000 00900",
  SQUARE: "99999 90009 90009 90009 99999", TRIANGLE: "00000 00900 09090 99999 00000", SURPRISED: "09090 00000 00900 09090 00900", SILLY: "90009 00000 99999 00099 00099",
};
const FONT = { // 5x5 capitals and digits for "write"
  A: "09900 90090 99990 90090 90090", B: "99900 90090 99900 90090 99900", C: "09990 90000 90000 90000 09990", D: "99900 90090 90090 90090 99900", E: "99990 90000 99900 90000 99990",
  F: "99990 90000 99900 90000 90000", G: "09990 90000 90990 90090 09990", H: "90090 90090 99990 90090 90090", I: "99900 09000 09000 09000 99900", J: "99990 00900 00900 90900 09900",
  K: "90090 90900 99000 90900 90090", L: "90000 90000 90000 90000 99990", M: "90009 99099 90909 90009 90009", N: "90009 99009 90909 90099 90009", O: "09900 90090 90090 90090 09900",
  P: "99900 90090 99900 90000 90000", Q: "09900 90090 90090 09900 00990", R: "99900 90090 99900 90090 90009", S: "09990 90000 09900 00090 99900", T: "99999 00900 00900 00900 00900",
  U: "90090 90090 90090 90090 09900", V: "90009 90009 90009 09090 00900", W: "90009 90009 90909 99099 90009", X: "90090 90090 09900 90090 90090", Y: "90009 09090 00900 00900 00900", Z: "99990 00900 09000 90000 99990",
  0: "09900 90090 90090 90090 09900", 1: "09000 99000 09000 09000 99900", 2: "99900 00090 09900 90000 99990", 3: "99900 00090 09900 00090 99900", 4: "00990 09090 90090 99999 00090",
  5: "99990 90000 99900 00090 99900", 6: "09900 90000 99900 90090 09900", 7: "99999 00090 00900 09000 90000", 8: "09900 90090 09900 90090 09900", 9: "09900 90090 09990 00090 09900",
  " ": "00000 00000 00000 00000 00000", "!": "00900 00900 00900 00000 00900", "?": "09900 90090 00900 00000 00900",
};
const COLOURS = { black: [20, 20, 20], magenta: [194, 24, 91], blue: [31, 95, 214], azure: [60, 170, 230], green: [31, 157, 75], yellow: [242, 197, 0], red: [214, 40, 40], white: [244, 244, 240] };

export class Sim {
  constructor(mat) {
    this.start = { x: 250, z: 600, heading: 0 }; this.robot = null; this.listeners = new Set(); this.setField(mat);
  }
  setField(mat, start) {
    this.mat = mat; this.matW = mat.width; this.matH = mat.height; this.matData = mat.getContext("2d").getImageData(0, 0, mat.width, mat.height).data;
    if (start) this.start = start;
    this.reset();
  }
  setRobot(robot, start) { this.robot = robot; if (start) this.start = start; this.reset(); }
  solids() { return MOVERS.length ? OBSTACLES.concat(MOVERS) : OBSTACLES; }
  isStill() { return "ABCDEF".split("").every((p) => Math.abs(this.motor[p].v) < 1 && !this.motor[p].target); }
  reset() {
    const r = this.robot;
    for (const m of MOVERS) { m.poly = m.home.map((p) => [...p]); obb(m); }
    this.t = 0; this.timer0 = 0; this.yaw0 = 0; this.running = false; this.stopped = false; this.blocked = false; this.wasBlocked = false; this.bumps = 0; this.base = 0; this.cornerH = null;
    this.motor = {}; for (const p of "ABCDEF") this.motor[p] = { deg: 0, v: 0, target: 0, speed: 75 };
    this.move = { pair: null, speed: 50, cmPerRot: 17.5 };
    this.waiters = []; this.pixels = new Array(25).fill(0); this.brightness = 100; this.center = "white"; this.sound = null;
    if (r) {
      // the robot's forward is the way it goes when the movement pair runs "forward"
      this.move.pair = this.defaultPair();
      this.forwardBody = this.computeForward();
      this.pose = { x: this.start.x, z: this.start.z, h: this.start.heading };
      this.applyPose();
      this.cornerH = this.footprint().map((p) => heightAt(p.x, p.z));
    }
  }
  defaultPair() {
    const r = this.robot, ms = Object.keys(r.motors).filter((p) => r.motors[p].wheels.length);
    if (ms.length < 2) return ms.length ? [ms[0], ms[0]] : null;
    // left motor first: the one on the left when facing forward
    const [a, b] = ms.slice(0, 2), f = this.computeForwardFor([a, b]);
    const left = new THREE.Vector3(0, 1, 0).cross(f); // up x forward = left
    return r.motors[a].centre.dot(left) >= r.motors[b].centre.dot(left) ? [a, b] : [b, a];
  }
  computeForwardFor(pair) {
    const r = this.robot, v = new THREE.Vector3();
    pair.forEach((port, i) => { const m = r.motors[port]; if (!m) return; const w = i === 0 ? -1 : 1; for (const wh of m.wheels) v.add(this.wheelVel(m, wh, w)); });
    v.y = 0; if (v.length() < 1e-6) v.set(0, 0, 1);
    return v.normalize();
  }
  computeForward() { return this.move.pair ? this.computeForwardFor(this.move.pair) : new THREE.Vector3(0, 0, 1); }
  // ground velocity (body frame) of a wheel driven by motor m turning at w deg/s (+ = clockwise seen from the output)
  wheelVel(m, wh, w) {
    const omega = m.axis.clone().multiplyScalar(-w * Math.PI / 180); // clockwise = negative about the outward axis
    return omega.cross(new THREE.Vector3(0, wh.R, 0));
  }
  applyPose() {
    const g = this.robot.group, f = this.forwardBody;
    // rotate so the body's forward (in xz) points along the heading (0 = world +x)
    const bodyAng = Math.atan2(f.x, f.z), worldAng = Math.atan2(Math.cos(this.pose.h), -Math.sin(this.pose.h));
    // world forward for heading h: (cos h, 0, -sin h) — heading increases turning left (anticlockwise seen from above)
    const yaw = Math.atan2(Math.cos(this.pose.h), -Math.sin(this.pose.h)) - bodyAng;
    let y = 0;
    if (SURFACES.length) {
      // sit on the ramp: height and tilt from the ground under the robot
      const { x, z } = this.pose, f = this.robot.foot, r = Math.max(30, Math.min(f.maxX - f.minX, f.maxZ - f.minZ) / 2);
      const hx1 = heightAt(x + r, z), hx0 = heightAt(x - r, z), hz1 = heightAt(x, z + r), hz0 = heightAt(x, z - r);
      y = Math.max(heightAt(x, z), (hx1 + hx0 + hz1 + hz0) / 4);
      const n = new THREE.Vector3(-(hx1 - hx0) / (2 * r), 1, -(hz1 - hz0) / (2 * r)).normalize();
      g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw));
    } else g.rotation.set(0, yaw, 0);
    this.base = y;
    g.position.set(this.pose.x, y, this.pose.z);
    g.updateMatrixWorld(true);
  }
  toWorld(v) { return v.clone().applyMatrix4(this.robot.group.matrixWorld); }
  dirWorld(v) { return v.clone().applyQuaternion(this.robot.group.quaternion); }

  // ---------------- stepping
  step(dt) {
    if (!this.robot) return;
    this.t += dt;
    const r = this.robot;
    for (const p of "ABCDEF") {
      const m = this.motor[p], acc = 4000 * dt;
      m.v += Math.max(-acc, Math.min(acc, m.target - m.v));
      if (m.goal != null) { // position-controlled
        const left = m.goal - m.deg;
        if (Math.abs(left) <= Math.abs(m.v * dt) + 0.5) { m.deg = m.goal; m.v = 0; m.target = 0; m.goal = null; continue; }
      }
      m.deg += m.v * dt;
    }
    // body twist from the wheels (least squares: each wheel rolls without sliding sideways)
    let A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], bb = [0, 0, 0];
    const add = (row, val, wgt = 1) => { for (let i = 0; i < 3; i++) { bb[i] += wgt * row[i] * val; for (let j = 0; j < 3; j++) A[i][j] += wgt * row[i] * row[j]; } };
    let any = false;
    for (const wh of r.wheels) {
      const c = wh.centre, ax = new THREE.Vector3(wh.axis.x, 0, wh.axis.z).normalize(), roll = new THREE.Vector3(-ax.z, 0, ax.x);
      // velocity of contact point = (vx + w*cz, vz - w*cx)
      const rowFor = (d) => [d.x, d.z, d.x * c.z - d.z * c.x];
      add(rowFor(ax), 0, 1); // no sideways slip
      if (wh.motor) { const m = r.motors[wh.motor], v = this.wheelVel(m, wh, this.motor[wh.motor].v); add(rowFor(roll), v.dot(roll), 1); any = true; }
    }
    let vx = 0, vz = 0, w = 0;
    if (any) {
      A[2][2] += 1e-3; A[0][0] += 1e-6; A[1][1] += 1e-6;
      [vx, vz, w] = solve3(A, bb);
    }
    // integrate in the world
    const prev = { ...this.pose };
    const q = this.robot.group.quaternion, dv = new THREE.Vector3(vx, 0, vz).applyQuaternion(q);
    // body yaw rate w is about +y; heading h increases anticlockwise from above = about +y as well
    this.pose.x += dv.x * dt; this.pose.z += dv.z * dt; this.pose.h += w * dt;
    this.applyPose();
    this.blocked = false;
    const pushed = this.push(prev);
    if (pushed === false || this.collides()) { if (pushed) for (const [m, dx, dz] of pushed) moveBlock(m, -dx, -dz); this.pose = prev; this.applyPose(); this.blocked = true; }
    else this.cornerH = this.footprint().map((p) => heightAt(p.x, p.z));
    if (this.blocked && !this.wasBlocked) this.bumps++;
    this.wasBlocked = this.blocked;
    // waiters
    for (const wt of [...this.waiters]) { try { if (wt.cond()) { this.waiters.splice(this.waiters.indexOf(wt), 1); wt.res(); } } catch (e) { this.waiters.splice(this.waiters.indexOf(wt), 1); wt.rej(e); } }
  }
  footprint() {
    const f = this.robot.foot, pts = [[f.minX, f.minZ], [f.maxX, f.minZ], [f.maxX, f.maxZ], [f.minX, f.maxZ]];
    return pts.map(([x, z]) => this.toWorld(new THREE.Vector3(x, 0, z)));
  }
  blocks(o, yb, yt) { return o.y0 + o.h > yb + STEP && o.y0 < yt; } // does this block stand in the way at these heights?
  collides() {
    const pts = this.footprint(), P = pts.map((p) => [p.x, p.z]), yb = this.base, yt = yb + this.robot.height;
    for (const o of this.solids()) if (this.blocks(o, yb, yt) && polyHit(P, o.poly)) return true;
    // a step up the wheels can't climb (the side of a ramp or plateau)
    if (this.cornerH && SURFACES.length) for (let i = 0; i < 4; i++) if (heightAt(pts[i].x, pts[i].z) - this.cornerH[i] > STEP) return true;
    return false;
  }
  // push anything loose (the crate) out of the robot's way; false = it's stuck against something
  push(prev) {
    if (!MOVERS.length) return [];
    const P = this.footprint().map((p) => [p.x, p.z]), done = [];
    let dx = this.pose.x - prev.x, dz = this.pose.z - prev.z;
    for (const m of MOVERS) {
      if (!polyHit(P, m.poly)) continue;
      let ux = dx, uz = dz, len = Math.hypot(ux, uz);
      if (len < 1e-3) { ux = m.obb.cx - this.pose.x; uz = m.obb.cz - this.pose.z; len = Math.hypot(ux, uz) || 1; } // turning on the spot: push it away
      ux /= len; uz /= len;
      let moved = 0;
      while (polyHit(P, m.poly) && moved < 80) { moveBlock(m, ux * 2, uz * 2); moved += 2; }
      done.push([m, ux * moved, uz * moved]);
      for (const o of OBSTACLES) if (o.y0 < m.y0 + m.h && o.y0 + o.h > m.y0 + 2 && polyHit(m.poly, o.poly)) { for (const [mm, a, b] of done) moveBlock(mm, -a, -b); return false; }
    }
    return done;
  }
  // ---------------- sensors
  sample(x, z, y = 0) {
    if (x < 2 || z < 2 || x > FIELD.w - 3 || z > FIELD.d - 3) return [60, 60, 60];
    let r = 0, g = 0, b = 0, n = 0; const px = FIELD.px;
    for (let dx = -3; dx <= 3; dx += 3) for (let dz = -3; dz <= 3; dz += 3) {
      const ix = Math.min(this.matW - 1, Math.max(0, Math.round((x + dx) / px))), iz = Math.min(this.matH - 1, Math.max(0, Math.round((z + dz) / px)));
      const i = (iz * this.matW + ix) * 4; r += this.matData[i]; g += this.matData[i + 1]; b += this.matData[i + 2]; n++;
    }
    for (const o of this.solids()) if (o.role !== "roof" && o.y0 <= y && inside(o, x, z)) return o.rgb; // looking down at the top of a block
    return [r / n, g / n, b / n];
  }
  colorReading(port) {
    const s = this.robot.sensors[port]; if (!s || s.kind !== "color") return { color: "none", refl: 0 };
    const p = this.toWorld(s.lens), d = this.dirWorld(s.dir);
    if (d.y > -0.6) return { color: "none", refl: 0 }; // not looking at the floor
    const h = p.y - heightAt(p.x, p.z); const [r, g, b] = this.sample(p.x, p.z, p.y);
    const lum = (0.3 * r + 0.59 * g + 0.11 * b) / 255;
    const fade = Math.max(0, Math.min(1, (40 - h) / 24));
    const refl = Math.round(Math.max(0, Math.min(100, lum * 100)) * fade);
    let color = "none";
    if (h < 26) {
      let best = Infinity;
      for (const [name, c] of Object.entries(COLOURS)) { const dd = (c[0] - r) ** 2 + (c[1] - g) ** 2 + (c[2] - b) ** 2; if (dd < best) { best = dd; color = name; } }
      if (best > 9000) color = "none";
    }
    return { color, refl };
  }
  distanceMM(port) {
    const s = this.robot.sensors[port]; if (!s || s.kind !== "distance") return -1;
    const o = this.toWorld(s.eye), d = this.dirWorld(s.dir), ray = new THREE.Ray(o, d);
    let best = Infinity;
    for (const ob of this.solids()) best = Math.min(best, rayBlock(ray, ob, ob.y0, ob.y0 + ob.h));
    for (const s of SURFACES) if (!s.rise) best = Math.min(best, rayBlock(ray, s, 0, s.y0)); // the sides of a plateau
    if (d.y < -0.05) { const t = (heightAt(o.x, o.z) - o.y) / d.y; if (t > 0) best = Math.min(best, t); }
    return best >= 40 && best <= 2000 ? best : -1;
  }
  forceN(port) {
    const s = this.robot.sensors[port]; if (!s || s.kind !== "force") return 0;
    return this.forceContact(port) ? (this.blocked ? 10 : 4) : 0;
  }
  forceContact(port) { // the block the force sensor's button is touching, or null
    const s = this.robot.sensors[port]; if (!s || s.kind !== "force") return null;
    const p = this.toWorld(s.tip);
    for (const o of this.solids()) if (p.y > o.y0 - 2 && p.y < o.y0 + o.h + 2 && inside(o, p.x, p.z, 6)) return o;
    return null;
  }
  yawDeg() { return -((this.pose.h - this.start.heading) * 180 / Math.PI) - this.yaw0; } // turning right is positive, as in SPIKE word blocks
  waitFor(cond) { this.check(); if (cond()) return Promise.resolve(); return new Promise((res, rej) => this.waiters.push({ cond: () => { if (this.stopped) throw new Stop(); return cond(); }, res, rej })); }
  check() { if (this.stopped) throw new Stop(); }
  stopEverything() {
    this.stopped = true;
    for (const p of "ABCDEF") { this.motor[p].target = 0; this.motor[p].goal = null; }
    for (const w of this.waiters) w.rej(new Stop()); this.waiters = [];
    if (this.sound) { try { this.sound.stop(); } catch {} this.sound = null; }
  }
}

function solve3(A, b) {
  const m = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < 3; i++) {
    let p = i; for (let k = i + 1; k < 3; k++) if (Math.abs(m[k][i]) > Math.abs(m[p][i])) p = k;
    [m[i], m[p]] = [m[p], m[i]];
    if (Math.abs(m[i][i]) < 1e-12) return [0, 0, 0];
    for (let k = 0; k < 3; k++) if (k !== i) { const f = m[k][i] / m[i][i]; for (let j = i; j < 4; j++) m[k][j] -= f * m[i][j]; }
  }
  return [m[0][3] / m[0][0], m[1][3] / m[1][1], m[2][3] / m[2][2]];
}
// ---------------------------------------------------------------- the API the generated program calls
export function makeApi(sim, ui) {
  const S = sim;
  const port = (p) => S.motor[p];
  const motorMax = (p) => (S.robot.motors[p] ? S.robot.motors[p].maxv : 1110);
  const ensureMotor = (p) => { if (!S.robot.motors[p]) ui.warn(`There's no motor on port ${p}.`); };
  const ensureSensor = (p, kind) => { const s = S.robot.sensors[p]; if (!s || s.kind !== kind) ui.warn(`There's no ${{ color: "colour", distance: "distance", force: "force" }[kind]} sensor on port ${p}.`); };
  const deg = (amount, unit) => ({ cm: (amount / S.move.cmPerRot) * 360, in: (amount * 2.54 / S.move.cmPerRot) * 360, rotations: amount * 360, degrees: amount }[unit]);
  const api = {
    check: () => S.check(),
    loop: () => { const t0 = S.t; return S.waitFor(() => S.t > t0); }, // one loop pass per simulation step
    wait: (secs) => { const until = S.t + Math.max(0, Number(secs) || 0); return S.waitFor(() => S.t >= until); },
    waitUntil: (fn) => S.waitFor(() => !!fn()),
    stopAll: () => { S.stopEverything(); ui.stopped("Program stopped by a stop block."); throw new Stop(); },
    // motors
    motorSetSpeed: (p, pct) => { port(p).speed = Math.max(-100, Math.min(100, Number(pct))); },
    motorStart: (p, dir) => { ensureMotor(p); const m = port(p); m.goal = null; m.target = (dir === "ccw" ? -1 : 1) * m.speed / 100 * motorMax(p); },
    motorStop: (p) => { const m = port(p); m.goal = null; m.target = 0; m.v = 0; },
    motorRunFor: async (p, dir, amount, unit) => {
      ensureMotor(p); const m = port(p), sign = (dir === "ccw" ? -1 : 1) * Math.sign(m.speed || 1) * (Number(amount) < 0 ? -1 : 1);
      const speed = Math.abs(m.speed) / 100 * motorMax(p);
      if (unit === "seconds") { m.goal = null; m.target = sign * speed; const until = S.t + Math.abs(Number(amount)); await S.waitFor(() => S.t >= until); m.target = 0; m.v = 0; return; }
      const d = Math.abs(unit === "rotations" ? Number(amount) * 360 : Number(amount));
      m.goal = m.deg + sign * d; m.target = sign * speed; await S.waitFor(() => m.goal == null);
    },
    motorGoTo: async (p, mode, pos) => {
      ensureMotor(p); const m = port(p), cur = ((m.deg % 360) + 360) % 360, to = ((Number(pos) % 360) + 360) % 360;
      let delta = to - cur; if (mode === "cw" && delta < 0) delta += 360; if (mode === "ccw" && delta > 0) delta -= 360; if (mode === "shortest") { if (delta > 180) delta -= 360; if (delta < -180) delta += 360; }
      if (Math.abs(delta) < 0.5) return;
      m.goal = m.deg + delta; m.target = Math.sign(delta) * Math.abs(m.speed) / 100 * motorMax(p); await S.waitFor(() => m.goal == null);
    },
    motorPosition: (p) => Math.round(((port(p).deg % 360) + 540) % 360 - 180),
    motorSpeed: (p) => Math.round(port(p).v / motorMax(p) * 100),
    // movement
    setMovePair: (pair) => { const [l, r] = pair.split("+"); S.move.pair = [l, r]; ensureMotor(l); ensureMotor(r); S.forwardBody = S.computeForward(); },
    setMoveSpeed: (pct) => { S.move.speed = Math.max(-100, Math.min(100, Number(pct))); },
    setRotation: (dist, unit) => { S.move.cmPerRot = unit === "in" ? Number(dist) * 2.54 : Number(dist); },
    startMoving: (dir, steer) => { const [l, r] = S.move.pair || []; if (!l) return ui.warn("Set the movement motors first."); const [vl, vr] = steerSpeeds(Number(steer), dir * S.move.speed / 100 * motorMax(l)); Object.assign(port(l), { goal: null, target: -vl }); Object.assign(port(r), { goal: null, target: vr }); },
    stopMoving: () => { const [l, r] = S.move.pair || []; for (const p of [l, r]) if (p) Object.assign(port(p), { goal: null, target: 0, v: 0 }); },
    moveFor: async (dir, steer, amount, unit) => {
      const [l, r] = S.move.pair || []; if (!l) return ui.warn("Set the movement motors first.");
      amount = Number(amount); if (amount < 0) { dir = -dir; amount = -amount; }
      const [vl, vr] = steerSpeeds(Number(steer), dir * S.move.speed / 100 * motorMax(l));
      if (unit === "seconds") { Object.assign(port(l), { goal: null, target: -vl }); Object.assign(port(r), { goal: null, target: vr }); const until = S.t + amount; await S.waitFor(() => S.t >= until); api.stopMoving(); return; }
      const total = deg(amount, unit), big = Math.max(Math.abs(vl), Math.abs(vr)) || 1;
      const L = port(l), R = port(r);
      L.goal = L.deg + Math.sign(-vl) * total * Math.abs(vl) / big; L.target = -vl; if (Math.abs(vl) < 1e-6) L.goal = null;
      R.goal = R.deg + Math.sign(vr) * total * Math.abs(vr) / big; R.target = vr; if (Math.abs(vr) < 1e-6) R.goal = null;
      await S.waitFor(() => L.goal == null && R.goal == null);
    },
    // light + sound
    image: (name, secs) => { S.pixels = IMAGES[name].replace(/ /g, "").split("").map((c) => (c === "9" ? 100 : 0)); S.textJob = null; ui.hub(); if (secs != null) return api.wait(secs).then(() => { S.pixels.fill(0); ui.hub(); }); },
    write: (text) => { const job = (S.textJob = {}); (async () => { for (const ch of String(text).toUpperCase()) { if (S.textJob !== job || S.stopped) return; S.pixels = (FONT[ch] || FONT["?"]).replace(/ /g, "").split("").map((c) => (c === "9" ? 100 : 0)); ui.hub(); try { await api.wait(0.5); } catch { return; } } })(); },
    pixelsOff: () => { S.textJob = null; S.pixels.fill(0); ui.hub(); },
    brightness: (b) => { S.brightness = Math.max(0, Math.min(100, Number(b))); ui.hub(); },
    pixel: (x, y, b) => { const i = (Math.round(y) - 1) * 5 + (Math.round(x) - 1); if (i >= 0 && i < 25) S.pixels[i] = Math.max(0, Math.min(100, Number(b))); ui.hub(); },
    centerLight: (c) => { S.center = c; ui.hub(); },
    beep: (note, secs) => { ui.beep(Number(note), secs == null ? null : Number(secs)); if (secs != null) return api.wait(secs); },
    soundStop: () => ui.beep(null),
    // sensors
    color: (p) => { ensureSensor(p, "color"); return S.colorReading(p).color; },
    reflected: (p) => { ensureSensor(p, "color"); return S.colorReading(p).refl; },
    isForce: (p, state) => { ensureSensor(p, "force"); const f = S.forceN(p); return state === "released" ? f < 1 : state === "hard" ? f >= 9 : f >= 1; },
    force: (p, unit) => { ensureSensor(p, "force"); const f = S.forceN(p); return unit === "n" ? f : Math.round(f * 10); },
    distance: (p, unit) => { ensureSensor(p, "distance"); const mm = S.distanceMM(p); if (mm < 0) return unit === "pct" ? 100 : unit === "in" ? 79 : 200; return unit === "cm" ? Math.round(mm / 10) : unit === "in" ? Math.round(mm / 25.4) : Math.round(mm / 20); },
    angle: (axis) => (axis === "yaw" ? Math.round(wrap180(S.yawDeg())) : 0),
    setYaw: () => { S.yaw0 += S.yawDeg(); },
    timer: () => Math.round((S.t - S.timer0) * 100) / 100,
    resetTimer: () => { S.timer0 = S.t; },
    // operators
    compare: (a, op, b, needReading) => { a = Number(a); b = Number(b); return op === "lt" ? a < b : op === "gt" ? a > b : Math.abs(a - b) < 0.5; },
    random: (a, b) => { a = Number(a); b = Number(b); const lo = Math.min(a, b), hi = Math.max(a, b); return Number.isInteger(a) && Number.isInteger(b) ? lo + Math.floor(Math.random() * (hi - lo + 1)) : lo + Math.random() * (hi - lo); },
    equal: (a, b) => (isNaN(Number(a)) || isNaN(Number(b)) ? String(a).toLowerCase() === String(b).toLowerCase() : Number(a) === Number(b)),
    mod: (a, b) => { a = Number(a); b = Number(b); return ((a % b) + b) % b; },
    math: (fn, a) => { a = Number(a); return { abs: Math.abs(a), floor: Math.floor(a), ceil: Math.ceil(a), sqrt: Math.sqrt(a), sin: Math.sin(a * Math.PI / 180), cos: Math.cos(a * Math.PI / 180), tan: Math.tan(a * Math.PI / 180) }[fn]; },
  };
  return api;
}
// SPIKE steering: 0 straight, +-50 one wheel stopped, +-100 spin. Returns [left, right] wheel speeds (deg/s, + = forward).
function steerSpeeds(steer, v) {
  steer = Math.max(-100, Math.min(100, steer || 0));
  const k = 1 - Math.abs(steer) / 50;
  return steer >= 0 ? [v, v * k] : [v * k, v];
}
const wrap180 = (a) => ((a + 180) % 360 + 360) % 360 - 180;
export { Stop };

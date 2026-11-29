// Connection snapping for real LEGO Technic/System connections.
// Connections come from parts.json: { g: "M"|"F", shape, a:[x,y,z], b:[x,y,z], r } in part-local mm, Y up.
import * as THREE from "three";

const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
export const hasAxle = (c) => c.shape.includes("A");
export const hasRound = (c) => /R|L/.test(c.shape);

/** Can male connection m go into female connection f? */
export function fits(f, m) {
  if (f.g !== "F" || m.g !== "M") return false;
  // ball joints: a ball only goes into a ball socket
  if (f.shape === "B" || m.shape === "B") return f.shape === "B" && m.shape === "B" && Math.abs((f.r || 3) - (m.r || 3)) <= 1.25;
  if (!hasAxle(m) && !hasRound(m)) return false;
  if (!hasAxle(f) && !hasRound(f)) return false;
  // an axle-shaped hole only takes something with an axle profile
  if (hasAxle(f) && !hasRound(f) && !hasAxle(m)) return false;
  // a plain round pin cannot enter an axle-only hole (handled above); axles fit round holes (they spin freely)
  return Math.abs((f.r || 3) - (m.r || 3)) <= 1.25;
}
export const compatible = (c1, c2) => fits(c1, c2) || fits(c2, c1);

/** World-space segment of a connection for a given object matrix. */
export function worldConn(c, matrix) {
  const a = V(c.a).applyMatrix4(matrix), b = V(c.b).applyMatrix4(matrix);
  return { ...c, wa: a, wb: b, dir: b.clone().sub(a).normalize(), len: a.distanceTo(b) };
}

function distToSegment(p, a, b) {
  const ab = b.clone().sub(a), t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / Math.max(ab.lengthSq(), 1e-9)));
  return p.distanceTo(a.clone().addScaledVector(ab, t));
}

/** Pick the connection on a placed part nearest a surface hit point. */
export function nearestConns(conns, matrix, point, maxDist = 7) {
  return conns
    .map((c, i) => ({ i, w: worldConn(c, matrix) }))
    .map((o) => ({ ...o, d: distToSegment(point, o.w.wa, o.w.wb) }))
    .filter((o) => o.d <= maxDist)
    .sort((x, y) => x.d - y.d);
}

/** Overlap length of two collinear segments measured along dir. */
function overlap(a1, b1, a2, b2, dir) {
  const s1 = [a1.dot(dir), b1.dot(dir)].sort((x, y) => x - y), s2 = [a2.dot(dir), b2.dot(dir)].sort((x, y) => x - y);
  return Math.min(s1[1], s2[1]) - Math.max(s1[0], s2[0]);
}

/**
 * All ways to seat ghost connection gc onto target connection T.
 * baseQ: the ghost's free orientation; spin: quarter turns about the target axis.
 * Returns [{ q, t, overlap }] — candidate orientations + translations.
 */
export function seatOptions(T, gc, baseQ, spin, flip = false) {
  const tdir = T.dir.clone();
  const g = V(gc.b).sub(V(gc.a)).normalize().applyQuaternion(baseQ);
  let sign = g.dot(tdir) >= 0 ? 1 : -1;
  if (flip) sign = -sign;
  const qAlign = new THREE.Quaternion().setFromUnitVectors(g, tdir.clone().multiplyScalar(sign));
  const qSpin = new THREE.Quaternion().setFromAxisAngle(tdir, (spin * Math.PI) / 2);
  const q = qSpin.multiply(qAlign).multiply(baseQ.clone());
  const A = V(gc.a).applyQuaternion(q), B = V(gc.b).applyQuaternion(q);
  const mA = A.clone().add(B).multiplyScalar(0.5), mT = T.wa.clone().add(T.wb).multiplyScalar(0.5);
  const raw = [T.wa.clone().sub(A), T.wb.clone().sub(A), T.wa.clone().sub(B), T.wb.clone().sub(B), mT.sub(mA)];
  const out = [];
  for (const t of raw) {
    const ov = overlap(A.clone().add(t), B.clone().add(t), T.wa, T.wb, tdir);
    if (ov < 0.4) continue;
    if (out.some((o) => o.t.distanceTo(t) < 0.05)) continue;
    out.push({ q: q.clone(), t, overlap: ov });
  }
  return out;
}

/** Find every connection pair that is actually engaged between two placed parts. */
export function engagedPairs(connsA, matA, connsB, matB) {
  const res = [];
  const wa = connsA.map((c) => worldConn(c, matA)), wb = connsB.map((c) => worldConn(c, matB));
  wa.forEach((x, i) => {
    wb.forEach((y, j) => {
      if (!compatible(x, y)) return;
      if (x.dir.clone().cross(y.dir).length() > 0.03) return; // not parallel
      // perpendicular distance between the two lines
      const d = y.wa.clone().sub(x.wa);
      const perp = d.clone().sub(x.dir.clone().multiplyScalar(d.dot(x.dir))).length();
      if (perp > 0.35) return;
      if (overlap(x.wa, x.wb, y.wa, y.wb, x.dir) < 0.4) return;
      res.push([i, j]);
    });
  });
  return res;
}

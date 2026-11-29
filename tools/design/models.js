const P = B.PART;
const HUB = '45601p01_15', MM = '54696c01_15', PIN = '2780_0', PIN3 = '6558_1', WHEEL = '39367p01_0', REC = '39370_322', BALL = '52629_15',
  BEAM15 = '32278_0', BEAM7 = '32524_322', COL = '37308c01_0', DIST = '37316c01_0', FORCE = '37312c01_0';
const centre = (o, key) => { const cs = P[key].conn, v = new V(); cs.forEach((c, i) => v.add(o.mid(i))); return v.multiplyScalar(1 / cs.length); };
const connAt = (id, pt, tol = 1) => { const p = B.placed.find(x => x.id === id); const i = P[p.key].conn.findIndex((c, i) => B.worldMid(id, i).distanceTo(pt) < tol); if (i < 0) { console.log('connAt miss', p.key, pt.toArray(), JSON.stringify(P[p.key].conn.map((c, j) => B.worldMid(id, j).toArray().map(v => +v.toFixed(1))))); } return i; };
// the hub is turned round (USB end forward), so world (x, z) is hub-local (-x, -z)
const hubIdx = (x, y, z) => P[HUB].conn.findIndex(c => { const m = c.a.map((v, i) => (v + c.b[i]) / 2); return Math.abs(m[0] + x) < 0.5 && Math.abs(m[1] - y) < 0.5 && Math.abs(m[2] + z) < 0.5; });
const pinAt = (key, parent, pci, target) => B.designAttach(key, parent, pci, -1, (o) => centre(o, key).distanceTo(target));
const id = {};
async function drivingBase() {
  id.hub = await B.designPlace(HUB, [0, 40, 0], [0, 1, 0, 0]);
  const pinDown = (x, z) => pinAt(PIN, id.hub, hubIdx(x, 3.6, z), new V(x, 40, z));
  const motor = async (side, port) => {
    const pins = [];
    for (const [x, z] of [[8, 40], [24, 40], [24, 24], [24, -24]]) pins.push(await pinDown(side * x, z));
    return B.designAttach(MM, pins[0], 0, -1, (o) => o.local([0, 0, 0]).distanceTo(new V(side * 16, 28, 32)) + 50 * (1 - o.axis(19).dot(new V(side, 0, 0))) + 5 * Math.abs(o.local([0, 0, -30]).z - 2), port);
  };
  stage('Hub'); id.mL = await motor(1, 'E'); stage('Left motor'); id.mR = await motor(-1, 'F'); stage('Right motor');
  const wheelOn = async (m, side) => {
    const out = new V(side, 0, 0), wp = [];
    for (const ci of [20, 22]) wp.push(await pinAt(PIN, m, ci, B.worldMid(m, ci).add(out.clone().multiplyScalar(3.6))));
    const face = B.worldMid(m, 20).x + side * 3.6, mc = B.worldMid(m, 19);
    return B.designAttach(WHEEL, wp[0], 0, -1, (o) => o.local([0, 0, 0]).distanceTo(new V(face + side * 7, mc.y, mc.z)) + 50 * (1 - Math.abs(o.axis(8).dot(out))));
  };
  id.wL = await wheelOn(id.mL, 1); stage('Left wheel'); id.wR = await wheelOn(id.mR, -1); stage('Right wheel');
  const cp = [await pinDown(8, -40), await pinDown(-8, -40)];
  const bi = P[REC].conn.findIndex(c => c.shape === 'B');
  id.rec = await B.designAttach(REC, cp[0], 0, -1, (o) => { const s = o.mid(bi); return Math.abs(s.x) + Math.abs(s.z + 40) * 2 + s.y; });
  id.ball = await B.designAttach(BALL, id.rec, bi, 0, () => 0); stage('Ball caster');
}
async function spine() {
  // 3L pins through both motors' inner faces, with a 1x15 beam between the motors
  const pa = await pinAt(PIN3, id.mL, connAt(id.mL, new V(4 + 3.6, 26.4, 40), 1.5), new V(0, 26.4, 40));
  id.spine = await B.designAttach(BEAM15, pa, connAt(pa, new V(0, 26.4, 40), 4), -1, (o) => centre(o, BEAM15).distanceTo(new V(0, 26.4, 32)) + 50 * (1 - Math.abs(o.axis(0).dot(new V(1, 0, 0)))));
  await pinAt(PIN3, id.spine, connAt(id.spine, new V(0, 26.4, -24), 2), new V(0, 26.4, -24)); stage('Sensor beam');
}
async function colour() {
  const ps = [];
  for (const z of [56, 72]) ps.push(await pinAt(PIN, id.spine, connAt(id.spine, new V(0, 26.4, z), 2), new V(-4 + 8, 26.4, z).setX(4)));
  // colour sensor on the left of the spine (x > 0), lens facing down
  id.col = await B.designAttach(COL, ps[0], connAt(ps[0], new V(8, 26.4, 56), 6), -1, (o) => o.local([0, 0, 19.4]).distanceTo(new V(16, 26.4, 64)) + 50 * (1 - o.local([0, 0, 39.2]).sub(o.local([0, 0, 15.6])).normalize().dot(new V(0, -1, 0))), 'C'); stage('Colour sensor');
}
async function force() {
  const ps = [];
  for (const z of [48, 80]) ps.push(await pinAt(PIN, id.spine, connAt(id.spine, new V(0, 26.4, z), 2), new V(-4, 26.4, z)));
  id.force = await B.designAttach(FORCE, ps[0], connAt(ps[0], new V(-8, 26.4, 48), 6), -1, (o) => o.local([0, 8, 0]).distanceTo(new V(-16, 26.4, 64)) + 50 * (1 - o.local([0, 0, 32]).sub(o.local([0, 0, 0])).normalize().dot(new V(0, 0, 1))), 'D'); stage('Force sensor');
}
async function distance() {
  const hp = [];
  for (const x of [16, -16]) hp.push(await pinAt(PIN, id.hub, hubIdx(x, 12, 40.4), new V(x, 52, 44)));
  id.front = await B.designAttach(BEAM7, hp[0], connAt(hp[0], new V(16, 52, 48), 6), -1, (o) => centre(o, BEAM7).distanceTo(new V(0, 52, 48)) + 50 * (1 - Math.abs(o.axis(0).dot(new V(0, 0, 1)))));
  const sp = [];
  for (const x of [24, -24]) sp.push(await pinAt(PIN, id.front, connAt(id.front, new V(x, 52, 48), 2), new V(x, 52, 52)));
  id.dist = await B.designAttach(DIST, sp[0], connAt(sp[0], new V(24, 52, 56), 6), -1, (o) => o.local([0, 0, 27.6]).distanceTo(new V(0, 52, 52)) + 50 * (1 - o.local([0, 0, 51.6]).sub(o.local([0, 0, 27.6])).normalize().dot(new V(0, 0, 1))), 'A'); stage('Distance sensor');
}
const VARIANT = window.__variant || 'rover';
const stages = []; let mark = 0;
const stage = (label) => { const n = B.placed.length; if (n > mark) { stages.push([mark, n, label]); mark = n; } };
await drivingBase();
if (['line', 'bumper', 'rover'].includes(VARIANT)) await spine();
if (VARIANT === 'line' || VARIANT === 'rover') await colour();
if (VARIANT === 'explorer' || VARIANT === 'rover') await distance();
if (VARIANT === 'bumper' || VARIANT === 'rover') await force();
B.settleOnFloor();
const mn = Math.min(...B.placed.map(p => B.boxOf(p.id).min.y));
return { variant: VARIANT, n: B.placed.length, groups: B.groups().map(g => g.length), clashes: B.designClashes(), links: B.links.length, floor: +mn.toFixed(2),
  bottoms: Object.fromEntries(['wL', 'wR', 'ball', 'col', 'force', 'dist'].filter(k => id[k]).map(k => [k, +B.boxOf(id[k]).min.y.toFixed(1)])),
  devs: B.placed.filter(p => p.port).map(p => p.key + ':' + p.port),
  steps: B.placed.map((p, i) => ({ key: p.key, pos: p.pos, quat: p.quat, port: p.port || undefined, parent: p.att ? B.placed.findIndex(q => q.id === p.att.id) : undefined, stage: (stages.find(([a, b]) => i >= a && i < b) || [0, 0, ''])[2] })) };

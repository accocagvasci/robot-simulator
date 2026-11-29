// Mission checklist: watches the robot on a mission field and ticks tasks off (auto-marking).
// Task types (written by tools/arenas/build_arenas.py into missions/<id>.json):
//   route     steps in order; a step is {zone, by:"colour"?, park?, min_height?} or {button}
//   lap       visit every zone in `zones` (any order), then cross `line`
//   stop_near come to rest with the robot's nearest point min–max mm from block `wall`
//   deliver   the centre of loose block `object` inside `zone`
//   no_bumps  the tasks in `needs` were finished in this run without bumping into anything
import { prep, inside, polyHit, distToBlock, MOVERS } from "./sim.js";

export class Tracker {
  constructor(def, sim) {
    this.def = def; this.sim = sim;
    this.zones = Object.fromEntries(Object.entries(def.zones).map(([k, z]) => [k, prep({ ...z, poly: z.poly.map((p) => [...p]) })]));
    this.clear();
  }
  clear() {
    this.run = 0; this.state = {}; this.completeAt = null;
    for (const t of this.def.tasks) this.state[t.id] = { done: false, step: 0, seen: new Set(), run: null, time: null };
    this.newRun(false);
  }
  // count = a new press of Run; otherwise (Reset, another robot) just start the unfinished tasks over
  newRun(count = true) { if (count) this.run++; this.still = 0; for (const t of this.def.tasks) { const st = this.state[t.id]; if (!st.done) { st.step = 0; st.seen = new Set(); } } }
  get complete() { return this.def.tasks.every((t) => this.state[t.id].done); }
  // what each task needs from the robot, so the page can warn early
  needs() {
    const n = new Set();
    for (const t of this.def.tasks) {
      if (t.type === "stop_near") n.add("distance sensor");
      for (const s of t.steps || []) { if (s.by === "colour") n.add("colour sensor"); if (s.button) n.add("force sensor"); }
    }
    return [...n];
  }
  // ---------------- per simulation step
  update(dt) {
    const S = this.sim, r = S.robot; if (!r) return [];
    this.still = S.isStill() ? this.still + dt : 0;
    const corners = S.footprint();
    const lens = Object.keys(r.sensors).filter((p) => r.sensors[p].kind === "color").map((p) => S.toWorld(r.sensors[p].lens));
    const P = corners.map((p) => [p.x, p.z]);
    // visiting = any part of the robot over the zone (the colour sensor's lens for colour markers)
    const at = (zone, by) => { const z = this.zones[zone]; if (!z) return false; if (by === "colour" && lens.length) return lens.some((p) => inside(z, p.x, p.z, 4)); return polyHit(P, z.poly); };
    const parked = (zone) => { const z = this.zones[zone]; return z && this.still > 0.5 && corners.every((p) => inside(z, p.x, p.z)); };
    const pressing = (name) => Object.keys(r.sensors).some((p) => r.sensors[p].kind === "force" && S.forceContact(p)?.name === name);
    const met = (s) => s.button ? pressing(s.button) : (s.min_height == null || S.base >= s.min_height) && (s.park ? parked(s.zone) : at(s.zone, s.by));
    const ticked = [];
    for (const t of this.def.tasks) {
      const st = this.state[t.id]; if (st.done) continue;
      if (t.after && !this.state[t.after].done) continue;
      let done = false;
      if (t.type === "route") { while (st.step < t.steps.length && met(t.steps[st.step])) st.step++; done = st.step >= t.steps.length; }
      else if (t.type === "lap") { for (const z of t.zones) if (at(z)) st.seen.add(z); done = st.seen.size === t.zones.length && at(t.line); }
      else if (t.type === "stop_near") {
        const w = S.solids().find((o) => o.name === t.wall);
        if (w && this.still > 0.5 && !S.blocked) { const d = Math.min(...corners.map((p) => distToBlock(w, p.x, p.z))); done = d >= t.min && d <= t.max; }
      } else if (t.type === "deliver") { const m = MOVERS.find((o) => o.name === t.object); done = !!m && inside(this.zones[t.zone], m.obb.cx, m.obb.cz); }
      else if (t.type === "no_bumps") done = S.bumps === 0 && t.needs.every((id) => this.state[id].done && this.state[id].run === this.run);
      if (done) { Object.assign(st, { done: true, run: this.run, time: Math.round(S.t * 10) / 10 }); ticked.push(t); }
    }
    if (ticked.length && this.complete && !this.completeAt) this.completeAt = { run: this.run, time: Math.round(S.t * 10) / 10 };
    return ticked;
  }
  progress(t) {
    const st = this.state[t.id];
    if (st.done) return "";
    if (t.type === "route" && t.steps.length > 1) return `${st.step}/${t.steps.length}`;
    if (t.type === "lap") return `${st.seen.size}/${t.zones.length}`;
    return "";
  }
  result() {
    return {
      mission: { id: this.def.id, title: this.def.title, topic: this.def.topic },
      complete: this.complete, completedIn: this.completeAt,
      tasks: this.def.tasks.map((t) => ({ task: t.label, done: this.state[t.id].done, run: this.state[t.id].run, time: this.state[t.id].time })),
      runs: this.run,
    };
  }
}

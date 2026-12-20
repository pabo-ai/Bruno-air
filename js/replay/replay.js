// Records the simulation at 30 Hz and plays it back with interpolation,
// slow motion and scrubbing. Structural damage is rebuilt deterministically
// from the logged deformation events, so seeking backwards works.
import * as THREE from 'three';

const RATE = 30;
const MAX_SECONDS = 150;

export class Replay {
  constructor() { this.reset(); }
  reset() {
    this.frames = [];
    this.events = [];
    this.debrisMap = new Map(); // id -> {debris, parts, t}
    this.t0 = 0;
    this._acc = 0;
    this.playing = false;
    this.time = 0;
    this.speed = 1;
    this.paused = false;
    this._appliedUntil = -1;
    this._fxUntil = -1;
  }
  get start() { return this.frames.length ? this.frames[0].t : 0; }
  get end() { return this.frames.length ? this.frames[this.frames.length - 1].t : 0; }

  event(e) { this.events.push(e); }

  record(dt, simTime, ac, debrisList) {
    this._acc += dt;
    if (this._acc < 1 / RATE && this.frames.length) return;
    this._acc = 0;
    const f = ac.fm;
    const v = ac.captureVisual();
    const fr = {
      t: simTime,
      p: f.pos.toArray(), q: [f.q.x, f.q.y, f.q.z, f.q.w], cg: f.cgOffset.toArray(),
      v: [v.elevator, v.aileron, v.rudder, v.flaps, v.spoiler, v.gear, v.steer], n1: v.n1.slice(), comp: v.comp.slice(), wheel: v.wheel.slice(),
      tel: { ias: f.tel.ias, alt: f.tel.alt, agl: f.tel.agl, heading: f.tel.heading, vs: f.tel.vs, pitch: f.tel.pitch, bank: f.tel.bank, nz: f.tel.nz, throttle: f.ctl.throttle },
      d: debrisList.map((d) => [d.id, d.pos.x, d.pos.y, d.pos.z, d.q.x, d.q.y, d.q.z, d.q.w]),
    };
    this.frames.push(fr);
    // trim old frames (keep events that still matter for damage reconstruction)
    while (this.frames.length > MAX_SECONDS * RATE) this.frames.shift();
  }

  registerDebris(d, t) { this.debrisMap.set(d.id, { debris: d, t }); }

  _frameAt(t) {
    const F = this.frames;
    let lo = 0, hi = F.length - 1;
    if (t <= F[0].t) return [F[0], F[0], 0];
    if (t >= F[hi].t) return [F[hi], F[hi], 0];
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (F[m].t <= t) lo = m; else hi = m; }
    const a = F[lo], b = F[hi];
    return [a, b, (t - a.t) / Math.max(1e-6, b.t - a.t)];
  }

  // apply the recorded state at time t to the scene objects
  apply(t, ac, world, fx) {
    if (!this.frames.length) return null;
    const [a, b, k] = this._frameAt(t);
    const fm = ac.fm;
    const lerp = (x, y) => x + (y - x) * k;
    const P = new THREE.Vector3(lerp(a.p[0], b.p[0]), lerp(a.p[1], b.p[1]), lerp(a.p[2], b.p[2]));
    const Q = new THREE.Quaternion(...a.q).slerp(new THREE.Quaternion(...b.q), k);
    ac.group.position.copy(P);
    ac.group.quaternion.copy(Q);
    ac.model.root.position.set(-lerp(a.cg[0], b.cg[0]), -lerp(a.cg[1], b.cg[1]), -lerp(a.cg[2], b.cg[2]));
    const v = ac.visual;
    v.elevator = lerp(a.v[0], b.v[0]); v.aileron = lerp(a.v[1], b.v[1]); v.rudder = lerp(a.v[2], b.v[2]);
    v.flaps = lerp(a.v[3], b.v[3]); v.spoiler = lerp(a.v[4], b.v[4]); v.gear = lerp(a.v[5], b.v[5]); v.steer = lerp(a.v[6], b.v[6]);
    for (let i = 0; i < v.n1.length; i++) v.n1[i] = lerp(a.n1[i] || 0, b.n1[i] || 0);
    for (let i = 0; i < v.comp.length; i++) { v.comp[i] = lerp(a.comp[i] || 0, b.comp[i] || 0); v.wheel[i] = lerp(a.wheel[i] || 0, b.wheel[i] || 0); }
    // detachment state: parts belong to the aircraft before their detach time
    for (const e of this.events) {
      if (e.type !== 'detach') continue;
      const rec = this.debrisMap.get(e.debrisId);
      if (!rec) continue;
      const d = rec.debris;
      const detached = t >= e.t;
      for (const id of e.parts) {
        const pg = ac.model.parts[id].group;
        const want = detached ? d.inner : ac.model.root;
        if (pg.parent !== want) want.add(pg);
      }
      d.group.visible = detached && !(d.shatterT !== undefined && t >= d.shatterT);
    }
    // debris transforms
    const da = new Map(a.d.map((x) => [x[0], x])), db = new Map(b.d.map((x) => [x[0], x]));
    for (const [id, rec] of this.debrisMap) {
      const x = da.get(id), y = db.get(id) || x;
      if (!x) continue;
      rec.debris.group.position.set(lerp(x[1], y[1]), lerp(x[2], y[2]), lerp(x[3], y[3]));
      rec.debris.group.quaternion.set(x[4], x[5], x[6], x[7]).slerp(new THREE.Quaternion(y[4], y[5], y[6], y[7]), k);
    }
    // deformation: rebuild when going backwards, otherwise apply new events
    if (t < this._appliedUntil) {
      ac.resetDeformation();
      this._appliedUntil = -1;
      world.restoreDestruction();
    }
    for (const e of this.events) {
      if (e.t <= this._appliedUntil || e.t > t) continue;
      if (e.type === 'deform') ac.deformPart(e.part, new THREE.Vector3(...e.point), new THREE.Vector3(...e.dir), e.amount, e.radius, e.seed, e.soot);
      else if (e.type === 'deformDebris') for (const id of e.parts) ac.deformPart(id, new THREE.Vector3(...e.point), new THREE.Vector3(...e.dir), e.amount, e.radius, e.seed, e.soot);
      else if (e.type === 'tear') ac._tear(e.part, new THREE.Vector3(...e.point), e.radius, { time: e.t }, null, 'r', { seed: e.seed });
      else if (e.type === 'bend') ac._setBend(e.part, e.bend);
      else if (e.type === 'building') world.destroyBuildingById(e.id, true);
      else if (e.type === 'tree') world.destroyTree(e.ref, null, null, true);
    }
    ac.flushDeform();
    // objects removed during the crash (wheels that came off)
    for (const e of this.events) if (e.type === 'hide') e.obj.visible = t < e.t;
    // particle bursts when playing forwards
    if (fx && t > this._fxUntil && t - this._fxUntil < 0.5) {
      for (const e of this.events) {
        if (e.type !== 'fx' || e.t <= this._fxUntil || e.t > t) continue;
        const pos = new THREE.Vector3(...e.pos), vel = e.vel ? new THREE.Vector3(...e.vel) : new THREE.Vector3();
        if (e.kind === 'impact') fx.impact(pos, null, e.s, e.vt, e.surface, vel);
        else if (e.kind === 'scrape') fx.scrape(pos, e.vt, e.surface, vel);
        else if (e.kind === 'splash') fx.splash(pos, e.s, e.vt, vel);
        else if (e.kind === 'explosion') fx.explosion(pos, e.size, vel);
        else if (e.kind === 'tire') fx.tireSmoke(pos, e.rate);
        else if (e.kind === 'shards') fx.shards(pos, vel, e.n, e.colors);
      }
    }
    this._fxUntil = t;
    this._appliedUntil = t;
    return { a, b, k, tel: a.tel };
  }

  restoreHidden() { for (const e of this.events) if (e.type === 'hide') e.obj.visible = false; }

  // time of the first damage event (useful for jumping to the crash)
  firstImpact() {
    const e = this.events.find((x) => x.type === 'deform' || x.type === 'detach' || (x.type === 'fx' && (x.kind === 'impact' || x.kind === 'splash')));
    return e ? e.t : null;
  }
}

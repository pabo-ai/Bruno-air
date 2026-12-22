// City life: cars driving the street grid and people walking the pavements.
// Cars can be shot up or flattened by a crashing aircraft; people scatter from
// gunfire, explosions and low aircraft, and are knocked over by blasts.
import * as THREE from 'three';
import { Crowd } from '../emergency/models.js';
import { mulberry32 } from '../core/math.js';

const V3 = THREE.Vector3;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new V3(), _s = new V3(1, 1, 1), _c = new THREE.Color();
const UP = new V3(0, 1, 0);
const CAR_COLORS = [0xe8e8e6, 0x1d1f22, 0xb0b5ba, 0x7a1a1a, 0x1c3d73, 0x2f5a3a, 0xc9a227, 0x5a5f66, 0xd65a1f, 0xf2f2ee];
const CLOTHES = ['#2b4f8a', '#8a2b2b', '#3b6b3b', '#c9a227', '#555', '#e6e6e6', '#6b3b8a', '#d97a2b', '#2b8a8a'];
const SKIN = ['#c68e6a', '#8d5a3b', '#e0b896', '#a8714f', '#5c3a24', '#f0c8a8'];

export class CityLife {
  constructor(scene, map, city, combat, quality, isWater) {
    this.isWater = isWater || (() => false);
    this.scene = scene;
    this.G = city.grid;
    this.combat = combat;
    const G = this.G;
    const rnd = mulberry32(map.seed + 77);
    this.rnd = rnd;
    this.lines = Math.max(1, G.n);
    // traffic lives in a zone around whoever is watching (recycled as the camera moves)
    const nCars = { low: 90, medium: 160, high: 240, ultra: 320 }[quality] || 160;
    const nPeople = { low: 110, medium: 200, high: 280, ultra: 360 }[quality] || 200;
    this.focus = { x: 0, z: 0 };
    // ---- cars
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.5 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x1a222b, roughness: 0.1, metalness: 0.6 });
    const mk = (geo, m, n) => { const im = new THREE.InstancedMesh(geo, m, n); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.frustumCulled = false; im.castShadow = true; im.count = 0; scene.add(im); return im; };
    this.body = mk(new THREE.BoxGeometry(1.85, 0.72, 4.3).translate(0, 0.62, 0), mat, nCars);
    this.cabin = mk(new THREE.BoxGeometry(1.62, 0.62, 2.2).translate(0, 1.27, 0.25), glass, nCars);
    this.cars = [];
    for (let i = 0; i < nCars; i++) {
      const car = this._place({ R: 450, speed: 7 + rnd() * 7, color: CAR_COLORS[Math.floor(rnd() * CAR_COLORS.length)], lane: 3.3, dead: false });
      car.t = combat.register({ kind: 'car', pos: new V3(), r: 2.4, hp: 55, surface: 'metal', name: 'Car' });
      car.t.onKill = (p, dir, ctx) => this._wreck(car, ctx);
      this.body.setColorAt(i, _c.setHex(car.color));
      this.cars.push(car);
    }
    this.body.count = this.cabin.count = nCars;
    // ---- people
    this.crowd = new Crowd(scene, nPeople);
    this.people = [];
    for (let i = 0; i < nPeople; i++) {
      const w = this._place({ R: 280, speed: 1.1 + rnd() * 0.6, lane: (rnd() < 0.5 ? 1 : -1) * (G.street / 2 + 1.5 + rnd() * 1.5), flee: 0, down: false, tilt: 0 });
      w.p = this.crowd.add({ x: 0, y: 0, z: 0, yaw: 0, phase: rnd() * 6, pose: 'walk', torso: CLOTHES[Math.floor(rnd() * CLOTHES.length)], legs: rnd() < 0.5 ? '#1f2a44' : '#333', skin: SKIN[Math.floor(rnd() * SKIN.length)], hat: null, visible: true });
      this.people.push(w);
    }
    this.alarms = [];
    this.charColor = new THREE.Color(0x141312);
    this.active = true;
  }

  // a random spot on the street grid inside the city, within o.R of the focus
  _place(o) {
    const G = this.G, rnd = this.rnd, F = this.focus;
    for (let tries = 0; tries < 50; tries++) {
      o.axis = rnd() < 0.5 ? 0 : 1;
      const fa = o.axis === 0 ? F.z : F.x, fs = o.axis === 0 ? F.x : F.z;
      o.fixed = (Math.round(fa / G.block + (rnd() * 2 - 1) * o.R / G.block - 0.5) + 0.5) * G.block;
      o.s = fs + (rnd() * 2 - 1) * o.R;
      o.dir = rnd() < 0.5 ? 1 : -1;
      if (Math.hypot(o.fixed, o.s) < G.c.r * 0.88 && !this._wet(o)) break;
    }
    o.last = Math.floor(o.s / G.block - 0.5);
    return o;
  }
  // is this mover's spot on the water? (the street grid runs out over the bay)
  _wet(o) {
    const G = this.G;
    const lx = o.axis === 0 ? o.s : o.fixed, lz = o.axis === 0 ? o.fixed : o.s;
    return this.isWater(G.c.x + lx * G.ca - lz * G.sa, G.c.z + lx * G.sa + lz * G.ca);
  }
  _far(o) {
    const F = this.focus;
    const x = o.axis === 0 ? o.s : o.fixed, z = o.axis === 0 ? o.fixed : o.s;
    return Math.max(Math.abs(x - F.x), Math.abs(z - F.z)) > o.R * 1.3;
  }
  _local(o, out) {
    // grid position (lx, lz) of a mover including its lane offset
    const off = o.lane * o.dir;
    const lx = o.axis === 0 ? o.s : o.fixed + (o.axis === 1 ? -off : 0);
    const lz = o.axis === 1 ? o.s : o.fixed + (o.axis === 0 ? off : 0);
    return out.set(lx, 0, lz);
  }
  _world(lx, lz, out) {
    const G = this.G;
    return out.set(G.c.x + lx * G.ca - lz * G.sa, 0, G.c.z + lx * G.sa + lz * G.ca);
  }
  _advance(o, dist) {
    const G = this.G, rnd = this.rnd;
    o.s += o.dir * dist;
    // the street ends at the water: turn back
    o.wd = (o.wd || 0) + dist;
    if (o.wd > 6) { o.wd = 0; if (this._wet(o)) { o.s -= o.dir * 6; o.dir = -o.dir; return; } }
    // crossed an intersection?
    const cell = Math.floor(o.s / G.block - 0.5);
    if (cell !== o.last) {
      const crossing = (Math.max(cell, o.last) + 0.5) * G.block;
      o.last = cell;
      const aheadOut = Math.hypot(o.fixed, o.s + o.dir * G.block) > G.c.r * 0.9;
      if (aheadOut || rnd() < 0.3) {
        // turn onto the cross street
        const nd = rnd() < 0.5 ? 1 : -1;
        let dir = nd;
        if (Math.hypot(crossing, o.fixed + dir * G.block) > G.c.r * 0.9) dir = -dir;
        if (Math.hypot(crossing, o.fixed + dir * G.block) > G.c.r * 0.9) { o.dir = -o.dir; return; }
        const newFixed = crossing;
        o.s = o.fixed; o.fixed = newFixed; o.axis = 1 - o.axis; o.dir = dir;
        o.last = Math.floor(o.s / G.block - 0.5);
      }
    }
  }
  _yaw(o) {
    const G = this.G;
    const dx = o.axis === 0 ? o.dir : 0, dz = o.axis === 1 ? o.dir : 0;
    const wx = dx * G.ca - dz * G.sa, wz = dx * G.sa + dz * G.ca;
    return Math.atan2(-wx, -wz);
  }

  _wreck(car, ctx) {
    car.dead = true;
    ctx.fx.explosion(car.t.pos, 0.8, null);
    ctx.audio && ctx.audio.explosion(0.35);
    const i = this.cars.indexOf(car);
    this.body.setColorAt(i, this.charColor);
    this.body.instanceColor.needsUpdate = true;
    const fp = car.t.pos.clone();
    ctx.fx.addEmitter({ kind: 'fire', getPos: (out) => out.copy(fp), rate: 22, intensity: 1, size: 1.1, duration: 80 });
    ctx.fx.addEmitter({ kind: 'smoke', getPos: (out) => out.copy(fp), rate: 6, intensity: 1, size: 2.2, color: [0.07, 0.07, 0.07], alpha: 0.8, grow: 5, duration: 90 });
    this.alarm(fp, 90);
  }

  // something dangerous happened here: people within r run away
  alarm(p, r) {
    const G = this.G;
    if (Math.hypot(p.x - G.c.x, p.z - G.c.z) > G.c.r + r) return;
    const near = this.alarms.find((a) => Math.hypot(a.x - p.x, a.z - p.z) < 30);
    if (near) { near.t = 0.2; near.r = Math.max(near.r, r); return; }
    if (this.alarms.length > 40) return;
    this.alarms.push({ x: p.x, z: p.z, r, t: 0.2 });
    // blasts close by knock people over
    for (const w of this.people) {
      if (w.down) continue;
      const d = Math.hypot(w.p.x - p.x, w.p.z - p.z);
      if (d < Math.min(18, r * 0.12)) w.down = true;
    }
  }

  update(dt, ctx) {
    const { env, ac } = ctx;
    const debris = ctx.debris && ctx.debris.list;
    const cam = ctx.listener;
    const G = this.G;
    // only animate when someone could see it
    const far = cam && Math.hypot(cam.x - G.c.x, cam.z - G.c.z) > G.c.r + 7000;
    this.active = !far;
    this.body.visible = this.cabin.visible = !far;
    for (const m of this.crowd.meshes) m.visible = !far;
    if (far) return;
    // focus: the camera (or the crash), in grid coordinates, kept inside the city
    {
      const dx = cam.x - G.c.x, dz = cam.z - G.c.z;
      let fx = dx * G.ca + dz * G.sa, fz = -dx * G.sa + dz * G.ca;
      const d = Math.hypot(fx, fz), lim = G.c.r * 0.8;
      if (d > lim) { fx *= lim / d; fz *= lim / d; }
      this.focus.x = fx; this.focus.z = fz;
      // how far the viewer is from the streets: skip what can't be seen
      const wx = G.c.x + fx * G.ca - fz * G.sa, wz = G.c.z + fx * G.sa + fz * G.ca;
      this.viewD = Math.hypot(cam.x - wx, cam.z - wz, Math.max(0, cam.y - env.groundHeight(cam.x, cam.z) - 200));
    }
    const carsOn = this.viewD < 3500, peopleOn = this.viewD < 1400;
    this.body.visible = this.cabin.visible = carsOn;
    for (const m of this.crowd.meshes) m.visible = peopleOn;
    // an aircraft (or a big piece of one) ploughing through the streets
    const hazards = [];
    if (ac) {
      const fm = ac.fm;
      if (fm.tel.agl < 60) hazards.push({ p: fm.pos, r: (ac.def.size || 20) * 0.42, v: fm.vel.length() });
      if (fm.tel.agl < 250 && fm.vel.length() > 20) this.alarm(fm.pos, 200);
    }
    if (debris) for (const d of debris) if (d.vel && d.vel.length() > 8) hazards.push({ p: d.pos, r: 6, v: d.vel.length() });
    for (const a of this.alarms) a.t -= dt;
    this.alarms = this.alarms.filter((a) => a.t > 0);
    // ---- cars
    if (carsOn) for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (!c.dead && this._far(c)) this._place(c);
      if (!c.dead) this._advance(c, c.speed * dt);
      this._local(c, _p);
      this._world(_p.x, _p.z, _p);
      const gy = env.groundHeight(_p.x, _p.z);
      _p.y = gy;
      c.t.pos.set(_p.x, gy + 0.9, _p.z);
      if (!c.dead) for (const h of hazards) {
        if (h.v > 8 && Math.abs(h.p.y - gy) < h.r + 4 && Math.hypot(h.p.x - _p.x, h.p.z - _p.z) < h.r + 2.5) { c.t.alive = false; this._wreck(c, ctx); break; }
      }
      _q.setFromAxisAngle(UP, this._yaw(c));
      if (c.dead) _q.multiply(new THREE.Quaternion().setFromAxisAngle(new V3(0, 0, 1), 0.08));
      _m.compose(_p, _q, _s.set(1, c.dead ? 0.8 : 1, 1));
      this.body.setMatrixAt(i, _m);
      this.cabin.setMatrixAt(i, _m);
    }
    if (carsOn) { this.body.instanceMatrix.needsUpdate = true; this.cabin.instanceMatrix.needsUpdate = true; }
    if (!peopleOn) return;
    // ---- people
    for (const w of this.people) {
      const p = w.p;
      if (this._far(w)) { this._place(w); w.down = false; w.tilt = 0; p.tilt = 0; w.flee = 0; }
      if (w.down) {
        w.tilt = Math.min(Math.PI / 2, w.tilt + dt * 4);
        p.tilt = -w.tilt; p.pose = 'idle';
        continue;
      }
      for (const h of hazards) if (h.v > 8 && Math.hypot(h.p.x - p.x, h.p.z - p.z) < h.r + 1.5 && Math.abs(h.p.y - p.y) < h.r + 3) w.down = true;
      for (const a of this.alarms) {
        if (Math.hypot(a.x - p.x, a.z - p.z) < a.r) {
          if (w.flee <= 0) {
            // run along the street, away from the danger
            this._local(w, _p);
            const ax = (a.x - G.c.x) * G.ca + (a.z - G.c.z) * G.sa, az = -(a.x - G.c.x) * G.sa + (a.z - G.c.z) * G.ca;
            const along = w.axis === 0 ? _p.x - ax : _p.z - az;
            w.dir = along >= 0 ? 1 : -1;
          }
          w.flee = 8;
        }
      }
      const sp = w.flee > 0 ? 4.6 : w.speed;
      w.flee -= dt;
      this._advance(w, sp * dt);
      this._local(w, _p);
      this._world(_p.x, _p.z, _p);
      p.x = _p.x; p.z = _p.z; p.y = env.groundHeight(_p.x, _p.z);
      p.yaw = this._yaw(w);
      p.phase += dt * sp * 4.2;
      p.pose = 'walk';
    }
    this.crowd.draw();
  }

  reset() {
    for (let i = 0; i < this.cars.length; i++) { const c = this.cars[i]; c.dead = false; c.t.alive = true; c.t.hp = c.t.maxHp; this.body.setColorAt(i, _c.setHex(c.color)); }
    if (this.body.instanceColor) this.body.instanceColor.needsUpdate = true;
    for (const w of this.people) { w.down = false; w.tilt = 0; w.p.tilt = 0; w.flee = 0; }
    this.alarms.length = 0;
  }
  dispose() {
    this.scene.remove(this.body); this.scene.remove(this.cabin);
    this.crowd.dispose(this.scene);
  }
}

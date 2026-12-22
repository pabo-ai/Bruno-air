// Detached aircraft components as free rigid bodies: tumble, aerodynamic drag,
// ground/water/building contacts, further deformation and fire.
import * as THREE from 'three';
import { RigidBody, solveContacts } from '../physics/rigidbody.js';
import { airDensity } from '../physics/atmosphere.js';
import { SURFACE_PROPS } from '../aircraft/flightmodel.js';

const _g = { h: 0, nx: 0, ny: 1, nz: 0, surface: 'grass', wl: 0 };
const _o = {};
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _P = new THREE.Vector3();

let NEXT_ID = 1;

export class Debris extends RigidBody {
  constructor(opts) {
    // opts: {parts: [{id, group}], probes: [V3 design], cgDesign, mass, pos, q, vel, w(world), dragArea, fuel, name}
    const m = Math.max(5, opts.mass);
    const pts = opts.probes.map((p) => p.clone().sub(opts.cgDesign));
    // inertia from probe cloud
    const I = new THREE.Vector3();
    for (const p of pts) { I.x += p.y * p.y + p.z * p.z; I.y += p.x * p.x + p.z * p.z; I.z += p.x * p.x + p.y * p.y; }
    I.multiplyScalar(m / Math.max(1, pts.length));
    I.set(Math.max(I.x, m * 0.3), Math.max(I.y, m * 0.3), Math.max(I.z, m * 0.3));
    super(m, I);
    this.id = NEXT_ID++;
    this.name = opts.name;
    this.probes = pts;
    this.pos.copy(opts.pos);
    this.q.copy(opts.q);
    this.vel.copy(opts.vel);
    this.w.copy(opts.w).applyQuaternion(this.q.clone().invert());
    this.group = new THREE.Group();
    this.inner = new THREE.Group();
    this.inner.position.copy(opts.cgDesign).negate();
    this.group.add(this.inner);
    this.parts = opts.parts;
    for (const p of opts.parts) this.inner.add(p.group);
    this.cgDesign = opts.cgDesign.clone();
    // drag area from extent
    const box = new THREE.Box3().setFromPoints(pts.length ? pts : [new THREE.Vector3()]);
    const s = box.getSize(new THREE.Vector3());
    this.area = new THREE.Vector3(Math.max(0.3, s.y * s.z), Math.max(0.3, s.x * s.z), Math.max(0.3, s.x * s.y)).multiplyScalar(0.7);
    this.radius = Math.max(1, s.length() / 2 + 0.5);
    this.sleep = 0;
    this.asleep = false;
    this.fuel = opts.fuel || 0;
    this.flood = 0;
    this.lastImpact = -1;
    this.t = 0;
    this.health = 1;
    this.angDamp = 0.05;
  }

  step(dt, env, onImpact) {
    if (this.asleep) return;
    this.t += dt;
    this.clearForces();
    this.force.y -= this.mass * 9.81;
    // aerodynamic drag along body axes (flat pieces flutter and tumble)
    const rho = airDensity(this.pos.y);
    this.toBodyDir(_a.copy(this.vel).sub(env.windAt(this.pos)), _b);
    const k = -0.5 * rho * 1.1;
    _a.set(k * this.area.x * _b.x * Math.abs(_b.x), k * this.area.y * _b.y * Math.abs(_b.y), k * this.area.z * _b.z * Math.abs(_b.z));
    // centre of pressure offset -> tumbling
    this.addForceBodyAt(_a, _b.set(0.05 * this.radius, 0.02 * this.radius, 0.1 * this.radius));
    this.torque.addScaledVector(this.w, -0.02 * rho * this.radius ** 4);
    // contacts
    env.ground(this.pos.x, this.pos.z, _g);
    const clr = this.pos.y - Math.max(_g.h, _g.surface === 'water' ? _g.wl : -1e9);
    let contacts = null, water = 0;
    if (clr < this.radius + 2 + (env.obstacleHeight || 0)) {
      contacts = [];
      for (const r of this.probes) {
        this.toWorldPoint(r, _P);
        env.ground(_P.x, _P.z, _g);
        if (_g.surface === 'water' && _g.h < _g.wl) {
          const d = _g.wl - _P.y;
          if (d > 0) {
            water++;
            this.pointVelocity(r, _a);
            // water is ~800x denser than air: a piece that goes in is stopped
            // hard and then floats (or slowly sinks), it does not skip back out
            const sub = Math.min(1, d / Math.max(0.3, this.radius * 0.35));
            const per = this.mass / this.probes.length;
            const vol = (this.mass * 1.3 / 1000) / this.probes.length * (1 - this.flood);
            const sp = _a.length();
            const kd = per * (2.2 + 0.12 * sp) * sub;
            const F = _b.copy(_a).multiplyScalar(-kd);
            F.y += 1000 * 9.81 * vol * sub - _a.y * per * 3 * sub;
            this.addForceWorldAt(F, r);
          }
          continue;
        }
        if (_P.y < _g.h) {
          const sp = SURFACE_PROPS[_g.surface] || SURFACE_PROPS.grass;
          contacts.push({ r, n: new THREE.Vector3(_g.nx, _g.ny, _g.nz), pen: (_g.h - _P.y) * _g.ny, mu: sp.mu * 1.1, e: 0.2, surface: _g.surface, P: _P.clone() });
        } else if (env.obstacle) {
          const o = env.obstacle(_P.x, _P.y, _P.z, _o);
          if (o && o.kind === 'building') contacts.push({ r, n: new THREE.Vector3(o.nx, o.ny, o.nz), pen: o.pen, mu: 0.5, e: 0.15, surface: 'urban', P: _P.clone() });
        }
      }
      if (water) {
        this.flood = Math.min(1, this.flood + dt * 0.01);
        this.vel.multiplyScalar(1 - Math.min(0.5, dt * 0.8));
        this.w.multiplyScalar(1 - Math.min(0.5, dt * 2.5));
        // never pop back up out of the water
        if (this.vel.y > 0.6) this.vel.y += (0.6 - this.vel.y) * Math.min(1, dt * 10);
      }
    }
    if (contacts && contacts.length) {
      solveContacts(this, contacts, dt, 5);
      let worst = null;
      for (const c of contacts) { const s = -c.vn0; if (!worst || s + c.vt0 * 0.1 > worst.s + worst.vt * 0.1) worst = { c, s, vt: c.vt0 }; }
      if (worst && onImpact && (worst.s > 3 || worst.vt > 6) && this.t - this.lastImpact > 0.07) {
        this.lastImpact = this.t;
        onImpact(this, worst.c, worst.s, worst.vt);
      }
    }
    this.integrate(dt);
    // sleep when at rest
    if (this.vel.lengthSq() < 0.15 && this.w.lengthSq() < 0.05 && (contacts && contacts.length || water)) {
      this.sleep += dt;
      if (this.sleep > 2.5) { this.asleep = true; this.vel.set(0, 0, 0); this.w.set(0, 0, 0); }
    } else this.sleep = 0;
    if (water && this.flood > 0.95 && this.pos.y < -this.radius) this.asleep = true;
    this.sync();
  }
  sync() {
    this.group.position.copy(this.pos);
    this.group.quaternion.copy(this.q);
  }
  dispose(scene) { scene.remove(this.group); }
}

export class DebrisManager {
  constructor(scene) { this.scene = scene; this.list = []; }
  add(d) { this.list.push(d); this.scene.add(d.group); d.sync(); return d; }
  step(dt, env, onImpact) { for (const d of this.list) d.step(dt, env, onImpact); }
  clear() { for (const d of this.list) d.dispose(this.scene); this.list.length = 0; }
}

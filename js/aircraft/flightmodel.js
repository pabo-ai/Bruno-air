// Component-based flight dynamics model.
// Each lifting surface is evaluated separately with its own local airflow
// (body velocity + rotation + wind), so stalls, spins, damping, dihedral effect
// and asymmetric damage emerge from the physics rather than being scripted.
import * as THREE from 'three';
import { RigidBody, solveContacts } from '../physics/rigidbody.js';
import { airDensity, speedOfSound } from '../physics/atmosphere.js';
import { clamp, smoothstep, DEG } from '../core/math.js';

const G = 9.81;
const V3 = THREE.Vector3;
const _a = new V3(), _b = new V3(), _c = new V3(), _d = new V3(), _e = new V3(), _f = new V3();
const _wind = new V3(), _vb = new V3(), _q = new THREE.Quaternion();
const _gq = { h: 0, nx: 0, ny: 1, nz: 0, surface: 'grass', wl: 0 };
const UP = new V3(0, 1, 0);

export const SURFACE_PROPS = {
  asphalt: { mu: 0.45, hard: 1.0 },
  concrete: { mu: 0.5, hard: 1.0 },
  grass: { mu: 0.55, hard: 0.55 },
  forest: { mu: 0.6, hard: 0.6 },
  dirt: { mu: 0.6, hard: 0.6 },
  sand: { mu: 0.7, hard: 0.45 },
  rock: { mu: 0.55, hard: 1.2 },
  snow: { mu: 0.3, hard: 0.4 },
  urban: { mu: 0.5, hard: 1.1 },
  water: { mu: 0.05, hard: 0.3 },
};

export function defaultMalfunctions() {
  return {
    engFail: [false, false, false, false], engFire: [false, false, false, false], hydraulics: false, gearJam: false,
    flapJam: false, elevatorJam: false, rudderHardover: false, fuelLeak: false, icing: false,
    electrical: false,
  };
}

export class FlightModel extends RigidBody {
  constructor(def) {
    super(1, new V3(1, 1, 1));
    this.def = def;
    this.parts = {};
    for (const p of def.parts) {
      this.parts[p.id] = {
        ...p, c: new V3(...p.c), health: p.health, maxHealth: p.health, attached: true,
        children: [], probes: [], probeArea: 1, lastDeform: -1, lastScrape: -1, fuel: p.fuel || 0,
      };
    }
    for (const p of Object.values(this.parts)) if (p.parent) this.parts[p.parent].children.push(p.id);
    this.surfaces = def.surfaces.map((s) => {
      const span = new V3(...s.span).normalize();
      const chord = new V3(0, 0, -1);
      const n = new V3().crossVectors(span, chord).normalize();
      return { ...s, chordLen: s.chord, pos: new V3(...s.pos), span, chord, n, alive: true, alpha: 0, alphaE: 0, cl: 0, stalled: false, eff: 1, force: new V3() };
    });
    this.engines = def.engines.map((e) => ({
      ...e, pos: new V3(...e.pos), n1: 0, thrust: 0, failed: false, fire: false, bottles: 1, alive: true, health: 1, reverse: false,
    }));
    this.gears = def.gears.map((g) => ({
      ...g, attach: new V3(...g.attach), comp: 0, compRate: 0, contact: false, spin: 0, angle: 0, steerAngle: 0, load: 0, alive: true, surface: null,
    }));
    this.wingSpan = Math.max(...this.surfaces.filter((s) => s.wing).map((s) => Math.abs(s.pos.x))) * 2.8;
    this.fuel = def.fuel;
    this.cgOffset = new V3();
    this.ctl = { pitch: 0, roll: 0, yaw: 0, throttle: 0, flapIndex: 0, gearDown: true, brake: 0, parkBrake: false, spoiler: 0, trim: 0, assist: true, autoSpoiler: true };
    this.act = { elevator: 0, aileron: 0, rudder: 0, flaps: 0, spoiler: 0, gear: 1 };
    this.mal = defaultMalfunctions();
    this.fbw = { ie: 0, bankHold: 0, gammaHold: 0, pitchFree: true, rollFree: true };
    this.events = [];
    this.time = 0;
    this.destroyed = false;
    this.flood = 0;
    this.wasOnGround = false;
    this.radius = 30;
    this.tel = {
      ias: 0, tas: 0, gs: 0, mach: 0, alt: 0, agl: 0, vs: 0, heading: 0, pitch: 0, bank: 0, alpha: 0, beta: 0,
      nz: 1, stall: false, onGround: false, rho: 1.225, gamma: 0, track: 0,
    };
    this._lastWingCL = 0.4;
    this._nzF = new V3();
    this._initMass();
  }

  // ---------------------------------------------------------------- mass
  _rawInertia(withFuel = true) {
    const I = new V3(), parts = Object.values(this.parts).filter((p) => p.attached);
    const fuelParts = parts.filter((p) => p.fuel > 0);
    const fsum = fuelParts.reduce((s, p) => s + p.fuel, 0) || 1;
    for (const p of parts) {
      const m = p.mass + (withFuel && p.fuel > 0 ? (this.fuel * p.fuel) / fsum : 0);
      const c = p.c;
      I.x += m * (c.y * c.y + c.z * c.z);
      I.y += m * (c.x * c.x + c.z * c.z);
      I.z += m * (c.x * c.x + c.y * c.y);
    }
    return I;
  }
  _massCG() {
    const parts = Object.values(this.parts).filter((p) => p.attached);
    const fuelParts = parts.filter((p) => p.fuel > 0);
    const fsum = fuelParts.reduce((s, p) => s + p.fuel, 0);
    if (fsum <= 0) this.fuel = 0;
    let m = 0;
    const cg = new V3();
    for (const p of parts) {
      const pm = p.mass + (p.fuel > 0 && fsum > 0 ? (this.fuel * p.fuel) / fsum : 0);
      m += pm;
      cg.addScaledVector(p.c, pm);
    }
    cg.divideScalar(m);
    return { m, cg };
  }
  _initMass() {
    // Balance the design so that the computed CG lands exactly on the origin.
    const { m, cg } = this._massCG();
    const root = this.parts.center;
    root.c.addScaledVector(cg, -m / root.mass);
    const raw = this._rawInertia();
    const I = this.def.inertia;
    this.inertiaScale = new V3(I[0] / raw.x, I[1] / raw.y, I[2] / raw.z);
    this.setMass(m, new V3(I[0], I[1], I[2]));
    this._updateRadius();
  }
  recomputeMass() {
    const { m, cg } = this._massCG();
    if (cg.lengthSq() > 1e-6) this.shiftOrigin(cg);
    const raw = this._rawInertia();
    const I = new V3(raw.x * this.inertiaScale.x, raw.y * this.inertiaScale.y, raw.z * this.inertiaScale.z);
    // keep a floor so tiny wrecks stay numerically stable
    const floor = m * 0.5;
    I.set(Math.max(I.x, floor), Math.max(I.y, floor), Math.max(I.z, floor));
    this.setMass(m, I);
    this._updateRadius();
  }
  _updateRadius() {
    let r = 1;
    for (const p of Object.values(this.parts)) if (p.attached) {
      for (const pr of p.probes) r = Math.max(r, pr.length());
      r = Math.max(r, p.c.length() + 2);
    }
    this.radius = r + 1;
  }
  shiftOrigin(d) {
    for (const p of Object.values(this.parts)) {
      p.c.sub(d);
      for (const pr of p.probes) pr.sub(d);
    }
    for (const s of this.surfaces) s.pos.sub(d);
    for (const e of this.engines) e.pos.sub(d);
    for (const g of this.gears) g.attach.sub(d);
    this.cgOffset.add(d);
    this.pos.add(_a.copy(d).applyQuaternion(this.q));
  }
  // Probes are given in design coordinates (as the visual model is built).
  setProbes(partId, pts, area) {
    const p = this.parts[partId];
    if (!p) return;
    p.probes = pts.map((v) => v.clone().sub(this.cgOffset));
    p.probeArea = area;
    this._updateRadius();
  }

  // ---------------------------------------------------------------- spawn
  // roll onto the back (angle in radians, over dur seconds)
  flip(angle = Math.PI, dur = 0.9, dir = 1, pivot = null, ease = false) { this._roll = { total: angle, done: 0, t: 0, dur, dir, pivot, ease }; }
  spawn(position, headingDeg, speed, onGround) {
    this._roll = null;
    this._sinkPk = 0; this._wetT = undefined; this._hardWater = 0;
    for (const p of Object.values(this.parts)) { p._dented = false; p._wetHit = undefined; }
    this.pos.copy(position);
    const h = -headingDeg * DEG;
    this.q.setFromAxisAngle(UP, h);
    this.vel.set(0, 0, -speed).applyQuaternion(this.q);
    this.w.set(0, 0, 0);
    this.act.gear = this.ctl.gearDown ? 1 : 0;
    this.fbw.ie = onGround ? 0 : 0.0;
    this.fbw.bankHold = 0;
    this.fbw.gammaHold = 0;
    for (const e of this.engines) e.n1 = onGround && speed < 1 ? e.idle : 0.6;
  }

  get attachedPartIds() { return Object.values(this.parts).filter((p) => p.attached).map((p) => p.id); }
  partAlive(id) { const p = this.parts[id]; return p && p.attached; }

  // ---------------------------------------------------------------- systems
  _systems(dt) {
    const c = this.ctl, a = this.act, def = this.def, mal = this.mal;
    const hyd = mal.hydraulics ? 0.25 : 1;
    const rate = (cur, tgt, r) => cur + clamp(tgt - cur, -r * dt, r * dt);
    // flaps
    const ft = def.flaps.detents[clamp(c.flapIndex, 0, def.flaps.detents.length - 1)];
    if (!mal.flapJam) a.flaps = rate(a.flaps, ft, def.flaps.rate * (mal.hydraulics ? 0.3 : 1));
    // gear
    if (def.fixedGear) a.gear = 1;
    else if (!mal.gearJam) {
      const wow = this.gears.some((g) => g.contact);
      const tgt = c.gearDown || wow ? 1 : 0;
      a.gear = rate(a.gear, tgt, (1 / def.gearTime) * (mal.hydraulics ? 0.35 : 1));
    }
    // spoilers (manual + auto ground spoilers)
    let sp = c.spoiler;
    if (c.autoSpoiler && this.tel.onGround && c.throttle < 0.08 && this.tel.gs > 20) sp = 1;
    a.spoiler = rate(a.spoiler, sp, 1.5 * hyd);
    // fuel
    let flow = 0;
    for (const e of this.engines) if (e.alive && !e.failed) flow += e.fuelFlow * (0.15 + e.n1 * e.n1) * (e.ab ? 3.5 : 1);
    if (mal.fuelLeak) flow += def.maxFuel / 1800;
    this.fuel = Math.max(0, this.fuel - flow * dt);
    // engines
    for (let i = 0; i < this.engines.length; i++) {
      const e = this.engines[i];
      if (!e.alive) { e.n1 = 0; e.thrust = 0; continue; }
      if (mal.engFail[i]) e.failed = true;
      if (mal.engFire[i] && !e._fireTriggered) { e._fireTriggered = true; e.fire = true; e.failed = true; this.events.push({ type: 'engineFire', engine: i, part: e.part }); }
      if (this.fuel <= 0) e.failed = true;
      if (e.health < 0.35 && !e.failed) { e.failed = true; this.events.push({ type: 'engineFail', engine: i }); }
      const target = e.failed ? (this.tel.tas > 40 ? 0.08 : 0) : e.idle + (1 - e.idle) * c.throttle;
      const r = e.type === 'jet' ? e.spool * (0.35 + e.n1) : e.spool;
      e.n1 += clamp(target - e.n1, -r * dt * 1.3, r * dt);
      if (e.fire) {
        const p = this.parts[e.part];
        if (p) p.health -= 0.9 * dt;
        e.health -= 0.012 * dt;
      }
    }
  }

  extinguish(i) {
    const e = this.engines[i];
    if (!e || e.bottles <= 0) return false;
    e.bottles--;
    if (e.fire && Math.random() < 0.85) { e.fire = false; this.mal.engFire[i] = false; this.events.push({ type: 'fireOut', engine: i }); }
    return true;
  }

  // ---------------------------------------------------------------- FBW
  _controlLaw(dt) {
    const c = this.ctl, a = this.act, t = this.tel, f = this.fbw, fd = this.def.fbw, mal = this.mal;
    const hydAuth = mal.hydraulics ? 0.35 : 1;
    const hydRate = mal.hydraulics ? 0.35 : 1;
    let elev, ail, rud;
    const p = -this.w.z, q = this.w.x, r = -this.w.y;
    const V = Math.max(t.tas, 1);
    const onGround = t.onGround && t.ias < 0.75 * this.def.vspeeds.vr / 1.944;
    if (c.assist && !this.destroyed) {
      const gain = clamp(fd.qRef / Math.max(0.5 * t.rho * V * V, 200), 0.2, 3.0);
      // ---- roll: rate command, attitude hold
      const bank = t.bank * DEG;
      let pCmd;
      if (Math.abs(c.roll) > 0.04) { pCmd = c.roll * fd.maxP; f.bankHold = bank; }
      else {
        let hold = fd.fighter ? f.bankHold : clamp(f.bankHold, -33 * DEG, 33 * DEG);
        if (Math.abs(bank) < 3 * DEG && Math.abs(f.bankHold) < 4 * DEG) hold = 0;
        f.bankHold = hold;
        pCmd = clamp((hold - bank) * 1.1, -fd.maxP, fd.maxP);
      }
      const maxB = this.def.maxBank * DEG;
      if (bank > maxB) pCmd = Math.min(pCmd, -(bank - maxB) * 2);
      if (bank < -maxB) pCmd = Math.max(pCmd, (-maxB - bank) * 2);
      ail = onGround ? c.roll : clamp(fd.rollKp * gain * (pCmd - p) + (pCmd / fd.maxP) * 0.35 * gain, -1, 1);
      // ---- pitch: rate command, flight path hold, alpha protection
      const cb = Math.cos(clamp(bank, -1.2, 1.2));
      const qTurn = (G / V) * Math.sin(bank) * Math.tan(clamp(bank, -1.2, 1.2)) * 0.9;
      let qCmd;
      const gamma = t.gamma * DEG;
      if (Math.abs(c.pitch) > 0.04) { qCmd = c.pitch * fd.maxQ + qTurn; f.gammaHold = gamma; }
      else qCmd = clamp((f.gammaHold - gamma) * 0.8, -0.06, 0.06) + qTurn * cb;
      const alpha = t.alpha * DEG;
      if (alpha > fd.alphaProt - 2 * DEG) qCmd = Math.min(qCmd, -(alpha - (fd.alphaProt - 2 * DEG)) * 3);
      // load factor protection (limit load = ultimate / 1.5)
      const L = this.def.limits;
      qCmd = Math.min(qCmd, ((L.pos / 1.5) * 0.95 - cb) * G / V);
      qCmd = Math.max(qCmd, ((L.neg / 1.5) * 0.9 - cb) * G / V);
      if (t.pitch > 30) qCmd = Math.min(qCmd, -(t.pitch - 30) * DEG);
      if (t.pitch < -25) qCmd = Math.max(qCmd, (-25 - t.pitch) * DEG);
      if (onGround) {
        f.ie *= Math.max(0, 1 - dt * 2);
        elev = c.pitch;
        f.gammaHold = gamma;
      } else {
        const err = qCmd - q;
        f.ie = clamp(f.ie + err * fd.ki * gain * dt, -1, 1);
        elev = clamp(fd.kp * gain * err + f.ie, -1, 1);
      }
      // ---- yaw damper / turn coordination
      const beta = t.beta * DEG;
      const rTurn = (G / V) * Math.sin(bank) * cb;
      rud = onGround ? c.yaw : clamp(c.yaw + beta * 2.5 * gain - (r - rTurn) * 1.2 * gain, -1, 1);
    } else {
      elev = clamp(c.pitch + c.trim, -1, 1);
      ail = c.roll;
      rud = c.yaw;
      f.ie = 0; f.gammaHold = t.gamma * DEG; f.bankHold = t.bank * DEG;
    }
    if (mal.rudderHardover) rud = clamp(rud + 0.55, -1, 1);
    elev *= hydAuth; ail *= hydAuth; rud *= hydAuth;
    const rate = (cur, tgt, rr) => cur + clamp(tgt - cur, -rr * dt, rr * dt);
    if (!mal.elevatorJam) a.elevator = rate(a.elevator, elev, 2.2 * hydRate);
    a.aileron = rate(a.aileron, ail, 3.0 * hydRate);
    a.rudder = rate(a.rudder, rud, 2.0 * hydRate);
  }

  // ---------------------------------------------------------------- step
  step(dt, env) {
    this._sinkPk = Math.max(-this.vel.y, (this._sinkPk || 0) - dt * 4);
    // sandbox flip: a forced roll about the fuselage axis
    // (optionally pivoting on a point of the airframe that stays put, e.g. a
    // wing root dug into the ground, and speeding up like a toppling body)
    if (this._roll) {
      const R = this._roll;
      R.t += dt;
      const k = Math.min(1, R.t / R.dur);
      const target = R.total * (R.ease ? Math.pow(k, 2.2) : k);
      const a = target - R.done;
      R.done = target;
      const dq = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a * R.dir);
      if (R.pivot) {
        const P = R.pivot.clone().applyQuaternion(this.q).add(this.pos);
        this.q.multiply(dq).normalize();
        this.pos.copy(P).sub(R.pivot.clone().applyQuaternion(this.q));
        if (this.vel.y < 0) this.vel.y = 0;
      } else this.q.multiply(dq).normalize();
      this.w.z = 0;
      if (k >= 1) {
        const rate = (R.total / R.dur) * (R.ease ? 2.2 : 1);
        this.w.z = R.dir * rate * (R.pivot ? 0.35 : 0.15);
        if (R.pivot) this.vel.y = -2.5;
        this._roll = null;
      }
    }
    this.time += dt;
    this.events.length = 0;
    this._telemetry(env);
    this._systems(dt);
    this._controlLaw(dt);
    this.clearForces();
    this.force.y -= this.mass * G;
    this._nzF.set(0, 0, 0);
    const rho = this.tel.rho;
    const icing = this.mal.icing;
    // -------- aerodynamics
    let wingCLsum = 0, wingArea = 0;
    let stallWarn = false;
    const hAGL = this.tel.agl;
    for (const s of this.surfaces) {
      if (!s.alive) continue;
      this.toWorldPoint(s.pos, _a);
      env.wind.sample(_a.x, _a.y, _a.z, Math.max(1, hAGL + s.pos.y), _wind);
      // air-relative velocity of the surface in body frame
      this.toBodyDir(_b.copy(this.vel).sub(_wind), _vb);
      _vb.add(_c.copy(this.w).cross(s.pos));
      const vs = _vb.dot(s.span);
      const vp = _d.copy(_vb).addScaledVector(s.span, -vs);
      const V = vp.length();
      if (V < 0.5) { s.force.set(0, 0, 0); continue; }
      const alpha = Math.atan2(-vp.dot(s.n), vp.dot(s.chord));
      let shift = s.cl0 / s.cla, stallA = s.stall, cdx = 0, cmx = 0, clMul = 1;
      for (const k of s.ctl || []) {
        const v = k.ch === 'flaps' ? this.act.flaps : k.ch === 'spoiler' ? this.act.spoiler : this.act[k.ch];
        if (!v) continue;
        if (k.g) shift += k.g * v;
        if (k.st) stallA += k.st * v;
        if (k.cd) cdx += k.cd * Math.abs(v);
        if (k.cm) cmx += k.cm * v;
        if (k.cl) clMul -= k.cl * v;
      }
      if (s.tail && s.ctl) shift -= 0.3 * this._lastWingCL / 3.0; // downwash
      if (icing && s.wing) { stallA -= 4.5 * DEG; cdx += 0.012; }
      const ae = alpha + shift;
      const aabs = Math.abs(ae);
      const t = smoothstep(stallA, stallA + 9 * DEG, aabs);
      const clLin = s.cla * (icing && s.wing ? 0.88 : 1) * ae;
      const clPost = 1.15 * Math.sin(2 * (alpha + shift * 0.5));
      let cl = clLin * (1 - t) + clPost * t;
      // above stall, lift falls off sharply before the flat-plate regime
      if (aabs > stallA) cl *= 1 - 0.25 * smoothstep(stallA, stallA + 3 * DEG, aabs) * (1 - t);
      cl *= clMul * s.eff;
      let cdi = s.k * cl * cl;
      // ground effect
      if (s.ge && hAGL < 40) {
        const span = this.wingSpan;
        const h = Math.max(0.5, hAGL + s.pos.y + 3);
        const x = (16 * h / span) ** 2;
        cdi *= x / (1 + x);
        cl *= 1 + 0.12 * Math.max(0, 1 - h / span);
      }
      const sa = Math.sin(alpha);
      const cd = s.cd0 + cdi + cdx + t * 1.25 * sa * sa + (1 - s.eff) * 0.05;
      const q = 0.5 * rho * V * V;
      const vhat = vp.divideScalar(V);
      const Ldir = _e.crossVectors(s.span, vhat);
      const F = s.force.copy(Ldir).multiplyScalar(q * s.area * cl).addScaledVector(vhat, -q * s.area * cd);
      this.addForceBodyAt(F, s.pos);
      this._nzF.add(F);
      const cm = ((s.cm0 || 0) + cmx) * s.eff;
      if (cm) this.torque.addScaledVector(s.span, q * s.area * s.chordLen * cm);
      s.alpha = alpha; s.alphaE = ae; s.cl = cl; s.stalled = aabs > stallA;
      if (s.wing) {
        wingCLsum += cl * s.area; wingArea += s.area;
        if (aabs > stallA - 2.5 * DEG && V > 15 && !this.tel.onGround) stallWarn = true;
      }
    }
    if (wingArea > 0) this._lastWingCL = wingCLsum / wingArea;
    this._structure(dt);
    this.tel.stall = stallWarn;
    // -------- fuselage drag
    const bd = this.def.bodyDrag;
    if (this.parts[bd.part].attached) {
      env.wind.sample(this.pos.x, this.pos.y, this.pos.z, Math.max(1, hAGL), _wind);
      this.toBodyDir(_b.copy(this.vel).sub(_wind), _vb);
      const k = 0.5 * rho;
      _a.set(
        -k * bd.side * _vb.x * Math.abs(_vb.x),
        -k * bd.vert * _vb.y * Math.abs(_vb.y),
        -k * bd.fwd * _vb.z * Math.abs(_vb.z) * (1 + 0.3 * this.act.gear * (this.def.fixedGear ? 0.2 : 1)),
      );
      // landing gear drag
      _a.z -= k * (this.def.fixedGear ? 0.25 : 2.2) * this.act.gear * _vb.z * Math.abs(_vb.z) * (this.def.fixedGear ? 0 : 1);
      this.addForceBodyAt(_a, _b.set(0, 0, 0.5));
      this._nzF.add(_a);
      // rotational damping from the fuselage/structure (small)
      const rd = k * 0.004 * this.mass;
      this.torque.addScaledVector(this.w, -rd * Math.min(this.tel.tas, 300) * 0.02);
    }
    // -------- engines
    const a0 = speedOfSound(this.pos.y);
    const mach = this.tel.tas / a0;
    for (const e of this.engines) {
      if (!e.alive) continue;
      let T = 0;
      if (e.type === 'jet') {
        T = e.failed ? -0.5 * rho * this.tel.tas * this.tel.tas * 0.35 : e.maxThrust * e.n1 * e.n1 * Math.pow(rho / 1.225, 0.75) * (1 - 0.28 * mach + 0.1 * mach * mach);
        // afterburner: full throttle on an engine that has one
        e.ab = !!e.abThrust && !e.failed && this.ctl.throttle > 0.96 && e.n1 > 0.95 && this.fuel > 0;
        if (e.ab) T += (e.abThrust - e.maxThrust) * Math.pow(rho / 1.225, 0.7) * (1 + 0.25 * mach);
      } else {
        const V = Math.max(this.tel.tas, 8);
        const pw = (e.n1 - e.idle) / (1 - e.idle);
        T = e.failed ? -0.5 * rho * V * V * 0.12 : Math.min(e.staticThrust * (0.15 + 0.85 * pw), (e.power * 0.82 * Math.max(pw, 0.02)) / V) * Math.pow(rho / 1.225, 0.9);
        if (!e.failed) this.torque.z += T * (e.torque || 0) * 0.3;
      }
      T *= e.health;
      e.thrust = T;
      _a.set(0, 0, -T);
      this.addForceBodyAt(_a, e.pos);
      this._nzF.add(_a);
    }
    // -------- gear & ground/water/obstacle contacts
    this._gear(dt, env);
    this._contacts(dt, env);
    this.integrate(dt);
    if (this.pos.y < -200) this.pos.y = -200;
  }

  // aerodynamic overload and overspeed flutter
  _structure(dt) {
    if (this.tel.onGround || this.destroyed) return;
    const nzA = this._nzF.y / (this.mass * G);
    const L = this.def.limits;
    const over = nzA > 0 ? nzA - L.pos : L.neg - nzA;
    const now = this.time;
    if (over > 0) {
      for (const id of ['wingLO', 'wingRO', 'wingLI', 'wingRI', 'hstabL', 'hstabR']) {
        const p = this.parts[id];
        if (!p || !p.attached) continue;
        const k = id.endsWith('O') ? 1.4 : id.startsWith('h') ? 0.5 : 0.8;
        this.damagePart(id, over * dt * 95 * k * p.fragility * (0.6 + Math.random() * 0.8), p.c, UP, 0, 0, 'air', null);
        // a badly weakened spar under overload lets go suddenly
        if (p.attached && p.health < p.maxHealth * 0.4) this.detach(id, 'overload');
      }
      if (!this._lastStress || now - this._lastStress > 0.7) { this._lastStress = now; this.events.push({ type: 'overstress', nz: nzA }); }
    }
    const vr = (this.tel.ias * 1.943844) / this.def.vspeeds.vmo;
    if (vr > 1.22) {
      const list = ['hstabL', 'hstabR', 'vfin', 'wingLO', 'wingRO'];
      const id = list[Math.floor(Math.random() * list.length)];
      const p = this.parts[id];
      if (p && p.attached) this.damagePart(id, (vr - 1.22) * dt * 140 * p.fragility, p.c, UP, 0, 0, 'air', null);
      if (!this._lastFlutter || now - this._lastFlutter > 1.2) { this._lastFlutter = now; this.events.push({ type: 'flutter' }); }
    }
  }

  _telemetry(env) {
    const t = this.tel;
    env.ground(this.pos.x, this.pos.z, _gq);
    const gh = _gq.surface === 'water' ? Math.max(_gq.h, _gq.wl || 0) : _gq.h;
    t.alt = this.pos.y;
    t.agl = this.pos.y - gh;
    t.rho = airDensity(this.pos.y);
    env.wind.sample(this.pos.x, this.pos.y, this.pos.z, Math.max(1, t.agl), _wind);
    _a.copy(this.vel).sub(_wind);
    t.tas = _a.length();
    t.ias = t.tas * Math.sqrt(t.rho / 1.225);
    t.mach = t.tas / speedOfSound(this.pos.y);
    t.gs = Math.hypot(this.vel.x, this.vel.z);
    t.vs = this.vel.y;
    this.toBodyDir(_a, _vb);
    const V = Math.max(_vb.length(), 0.1);
    t.alpha = V > 3 ? Math.atan2(-_vb.y, -_vb.z) / DEG : 0;
    t.beta = V > 3 ? Math.asin(clamp(_vb.x / V, -1, 1)) / DEG : 0;
    const fw = _b.set(0, 0, -1).applyQuaternion(this.q);
    t.heading = ((Math.atan2(fw.x, -fw.z) / DEG) + 360) % 360;
    t.pitch = Math.asin(clamp(fw.y, -1, 1)) / DEG;
    const rt = _c.set(1, 0, 0).applyQuaternion(this.q), up = _d.set(0, 1, 0).applyQuaternion(this.q);
    t.bank = Math.atan2(-rt.y, up.y) / DEG;
    t.gamma = t.gs > 1 || Math.abs(t.vs) > 1 ? Math.atan2(t.vs, t.gs) / DEG : 0;
    t.track = ((Math.atan2(this.vel.x, -this.vel.z) / DEG) + 360) % 360;
    // load factor from last step's non-gravity forces (body Y)
    t.nz = this._nzF.y / (this.mass * G) + (this._gearNz || 0);
    t.onGround = this.gears.some((g) => g.contact) || this._probeContact;
  }

  // ---------------------------------------------------------------- gear
  _gear(dt, env) {
    let nz = 0;
    const deployed = this.act.gear > 0.985;
    for (const g of this.gears) {
      const part = this.parts[g.part];
      g.contact = false;
      if (!g.alive || !part.attached || !deployed) { g.comp *= 0.9; g.load = 0; continue; }
      // wheel bottom at full extension (body)
      const bottom = _a.copy(g.attach); bottom.y -= g.ext + g.r;
      const P = this.toWorldPoint(bottom, _b);
      env.ground(P.x, P.z, _gq);
      if (_gq.surface === 'water') { g.comp *= 0.9; g.load = 0; continue; }
      const pen = (_gq.h - P.y) * _gq.ny;
      if (pen <= 0) { g.comp *= 0.85; g.load = 0; g.spin *= 0.995; g.angle += g.spin * dt; continue; }
      const comp = Math.min(pen, g.travel);
      const cp = _c.copy(bottom); cp.y += comp; // contact point (body)
      const n = _d.set(_gq.nx, _gq.ny, _gq.nz);
      const pv = this.pointVelocity(cp, _e);
      const compRate = -pv.dot(n);
      let F = g.k * comp + g.c * compRate;
      if (pen > g.travel) {
        F += g.k * 6 * (pen - g.travel) + g.c * 2 * Math.max(0, compRate);
      }
      F = Math.max(0, F);
      // touchdown damage
      if (!g.wasContact && compRate > g.maxSink) {
        const dmg = (compRate - g.maxSink) * 22;
        this.damagePart(g.part, dmg, cp, n, compRate, 0, _gq.surface, P);
      }
      // ground track directions
      const fwd = _f.set(0, 0, -1).applyQuaternion(this.q);
      if (g.steer) {
        const spd = this.tel.gs;
        g.steerAngle = -this.ctl.yaw * g.steer * clamp(1 - (spd - 8) / 30, 0.08, 1);
        fwd.applyAxisAngle(n, g.steerAngle);
      }
      fwd.addScaledVector(n, -fwd.dot(n)).normalize();
      const side = _a.crossVectors(fwd, n);
      const vl = pv.dot(fwd), vs = pv.dot(side);
      const sp = SURFACE_PROPS[_gq.surface] || SURFACE_PROPS.grass;
      const roll = _gq.surface === 'asphalt' || _gq.surface === 'concrete' ? 0.012 : 0.05;
      const brake = g.brake ? Math.max(this.ctl.brake, this.ctl.parkBrake ? 1 : 0) : 0;
      const latMu = 0.85 * Math.min(1, sp.mu / 0.45);
      const Flat = -clamp(vs / 0.35, -1, 1) * F * latMu;
      const Flong = -clamp(vl / 0.5, -1, 1) * F * (roll + brake * 0.6 * Math.min(1, sp.mu / 0.45));
      const Fw = _b.copy(n).multiplyScalar(F).addScaledVector(side, Flat).addScaledVector(fwd, Flong);
      this.addForceWorldAt(Fw, cp);
      this.toBodyDir(Fw, _f);
      nz += _f.y;
      // side-load damage (e.g. landing in a crab)
      if (Math.abs(vs) > 4 && Math.abs(Flat) > F * 0.6 && F > this.mass * 2) this.damagePart(g.part, Math.abs(vs) * dt * 3, cp, n, 0, Math.abs(vs), _gq.surface, P);
      if (pen > g.travel + 0.15) this.damagePart(g.part, (pen - g.travel) * 30 * dt * 10, cp, n, compRate, 0, _gq.surface, P);
      g.contact = true;
      g.comp = comp;
      g.compRate = compRate;
      g.load = F;
      g.surface = _gq.surface;
      g.spin = vl / g.r;
      g.angle += g.spin * dt;
      if (!g.wasContact && compRate > 0.8) this.events.push({ type: 'touchdown', gear: g.id, rate: compRate, pos: P.clone(), surface: _gq.surface });
    }
    for (const g of this.gears) g.wasContact = g.contact;
    this._gearNz = nz / (this.mass * G);
  }

  // ---------------------------------------------------------------- contacts
  _contacts(dt, env) {
    this._probeContact = false;
    this._lastImpactSeverity = 0;
    env.ground(this.pos.x, this.pos.z, _gq);
    const gh = Math.max(_gq.h, _gq.surface === 'water' ? (_gq.wl || 0) : -1e9);
    const clearance = this.pos.y - gh;
    const obstH = env.obstacleHeight || 0;
    if (clearance > this.radius + 3 + obstH) return;
    const contacts = [];
    const water = [];
    const P = new V3();
    const checkObs = env.obstacle && clearance < this.radius + obstH + 5;
    for (const id in this.parts) {
      const part = this.parts[id];
      if (!part.attached || part.gear) continue;
      for (const r of part.probes) {
        this.toWorldPoint(r, P);
        env.ground(P.x, P.z, _gq);
        if (_gq.surface === 'water') {
          const wl = _gq.wl || 0;
          if (P.y < wl) water.push({ part, r, depth: wl - P.y, P: P.clone() });
          this._wl = wl;
          continue;
        }
        if (P.y < _gq.h) {
          const n = new V3(_gq.nx, _gq.ny, _gq.nz);
          const sp = SURFACE_PROPS[_gq.surface] || SURFACE_PROPS.grass;
          contacts.push({ part, r, n, pen: (_gq.h - P.y) * _gq.ny, mu: sp.mu, e: 0.12, surface: _gq.surface, P: P.clone() });
          continue;
        }
        if (checkObs) {
          const o = env.obstacle(P.x, P.y, P.z);
          if (o) {
            if (o.kind === 'building') {
              contacts.push({ part, r, n: new V3(o.nx, o.ny, o.nz), pen: o.pen, mu: 0.5, e: 0.1, surface: 'urban', P: P.clone(), obstacle: o });
            } else if (o.kind === 'tree') {
              this._treeHit(part, r, o, P, dt);
            }
          }
        }
      }
    }
    if (contacts.length) {
      this._probeContact = true;
      solveContacts(this, contacts, dt, 6);
      // damage, grouped by part
      const byPart = new Map();
      for (const c of contacts) {
        const s = Math.max(0, -c.vn0);
        const prev = byPart.get(c.part);
        const sev = s + c.vt0 * 0.05;
        if (!prev || sev > prev.sev) byPart.set(c.part, { c, sev, s, vt: c.vt0, count: (prev ? prev.count : 0) + 1 });
        else prev.count++;
        if (c.obstacle && s > 6) this.events.push({ type: 'obstacleHit', obstacle: c.obstacle, speed: s, vt: c.vt0, pos: c.P });
      }
      // structural crushing and ploughing absorb energy on severe impacts
      let sMax = 0;
      for (const [, info] of byPart) sMax = Math.max(sMax, info.s);
      if (sMax > 22) {
        const k = Math.max(0.3, 1 - (sMax - 22) / 110);
        this.vel.multiplyScalar(k);
        this.w.multiplyScalar(Math.max(0.4, k));
      }
      this._lastImpactSeverity = sMax;
      for (const [part, info] of byPart) {
        const { c, s, vt } = info;
        const sp = SURFACE_PROPS[c.surface] || SURFACE_PROPS.grass;
        let dmg = 0;
        if (s > part.crush) dmg += Math.pow(s - part.crush, 1.6) * 2.0 * part.fragility * sp.hard;
        if (vt > 3) dmg += vt * dt * 0.3 * part.fragility * sp.hard;
        this.damagePart(part.id, dmg, c.r, c.n, s, vt, c.surface, c.P);
      }
    }
    if (water.length) this._water(water, dt);
  }

  _water(list, dt) {
    // how it arrived on the water decides how hard the hull is hit: a normal
    // ditching (sinking a few m/s, nose up) keeps the nose on; a hard one
    // (sinking fast, or nose down) tears it off
    if (this._wetT === undefined || this.time - this._wetT > 2) {
      // the sink rate just before touching (the first probes in can already have slowed it)
      const vs = Math.max(0, -this.vel.y, this._sinkPk || 0), pitch = this.tel.pitch;
      this._hardWater = clamp((vs - 6) / 3.5, 0, 1.5) + clamp((-pitch - 2) / 6, 0, 1);
    }
    this._wetT = this.time;
    const totalProbes = Object.values(this.parts).reduce((n, p) => n + (p.attached && !p.gear ? p.probes.length : 0), 0) || 1;
    const volPer = (this.mass * 1.6 / 1025) / totalProbes; // float volume share
    // once it has slowed down on the water the hull simply floats: a calm,
    // damped float at its waterline instead of the probe forces (see below)
    const gsW = Math.hypot(this.vel.x, this.vel.z);
    const floatK = clamp((26 - gsW) / 14, 0, 1) * (1 - this.flood);
    const pv = new V3(), F = new V3(), n = UP;
    let worst = null;
    for (const w of list) {
      const d = Math.min(w.depth, 2.5);
      this.pointVelocity(w.r, pv);
      const vn = pv.y;
      const vt = Math.hypot(pv.x, pv.z);
      const A = w.part.probeArea;
      const sub = Math.min(1, d / 0.6);
      F.set(0, 1025 * G * volPer * Math.min(1, d / 1.2) * (1 - this.flood) * (1 - floatK), 0);
      const cn = vn < 0 ? 0.9 : 0.25;
      F.y += -0.5 * 1025 * A * cn * vn * Math.abs(vn) * sub;
      F.x += -0.5 * 1025 * A * 0.05 * pv.x * vt * sub;
      F.z += -0.5 * 1025 * A * 0.05 * pv.z * vt * sub;
      // never let water forces reverse the motion within one step
      const k = 1 / this.effInvMass(n, w.r);
      const maxImp = Math.abs(vn) * k * 0.8 + 1025 * G * volPer * dt;
      if (Math.abs(F.y * dt) > maxImp) F.y = Math.sign(F.y) * maxImp / dt;
      const ht = Math.hypot(F.x, F.z), maxT = vt * this.mass * 0.15 / Math.max(1, list.length) / dt;
      if (ht > maxT && ht > 0) { F.x *= maxT / ht; F.z *= maxT / ht; }
      this.addForceWorldAt(F, w.r);
      const s = -vn;
      if (!worst || s + vt * 0.1 > worst.s + worst.vt * 0.1) worst = { w, s, vt };
    }
    this._probeContact = true;
    this._float(floatK, dt);
    if (worst) {
      const { w, s, vt } = worst;
      // A controlled ditching (sinking a few m/s, skimming in) dents the
      // skin but keeps the airframe in one piece; only a hard arrival on the
      // water, or ploughing in deep at speed, tears sections off.
      // (a slap is one blow: a part only takes impact damage again a moment later)
      let dmg = 0;
      const P = w.part, fresh = this.time - (P._wetHit ?? -1) > 0.35;
      if (fresh && s > 4) {
        P._wetHit = this.time;
        if (s > 8.5) dmg += Math.pow(s - 8.5, 1.8) * 1.5 * P.fragility;
        else dmg += (s - 4) * 0.4 * P.fragility;
      }
      if (vt > 60 && w.depth > 1.2) dmg += (vt - 60) * dt * 0.8 * P.fragility;
      if (P.id === 'nose' || P.id === 'cabinF') {
        const hw = this._hardWater || 0;
        dmg *= 0.3 + 3 * hw;
        if (P.id === 'nose' && P.attached) {
          if (hw >= 1 && fresh && s > 3.5) dmg = Math.max(dmg, P.health + 1);
          else {
            // a normal ditching: the nose is dented and damaged, but stays on
            if (fresh && s > 2.5 && !P._dented) { P._dented = true; dmg = Math.max(dmg, P.maxHealth * 0.35 * Math.min(1, (s - 2.5) / 4)); }
            dmg = Math.min(dmg, Math.max(0, P.health - P.maxHealth * 0.1));
          }
        }
      }
      this.damagePart(w.part.id, dmg, w.r, new V3(0, 1, 0), s, vt, 'water', w.P);
      if (s > 2 || vt > 8) this.events.push({ type: 'splash', pos: w.P, s, vt, n: list.length });
    }
    // flooding once the hull is damaged
    const hull = this.parts.center;
    const dmgFrac = 1 - hull.health / hull.maxHealth;
    this.flood = Math.min(0.95, this.flood + dt * (0.0005 + dmgFrac * 0.006) * (this.tel.gs < 15 ? 1 : 0.2));
    for (const e of this.engines) if (e.alive && !e.failed && this.toWorldPoint(e.pos, _f).y < (this._wl || 0) + 0.3) { e.failed = true; this.events.push({ type: 'engineFail', engine: this.engines.indexOf(e), reason: 'water' }); }
  }

  // Floating: hold the fuselage at its waterline with a well damped spring,
  // ease it level (the cabin floats upright, low on the water), and let the
  // water slow any spin. As it floods it settles lower.
  _float(k, dt) {
    if (this._R === undefined) {
      const st = this.def.model.fuselage.stations;
      this._R = st.reduce((m, q) => Math.max(m, q[2]), 0);
    }
    const wl = this._wl || 0;
    const target = wl + this._R * (0.55 - 1.1 * this.flood);
    const err = target - this.pos.y;
    // gravity carried by the float, plus spring and damping
    if (k > 0) {
      const ay = (G + 3 * err - 3.2 * this.vel.y) * k;
      this.vel.y += ay * dt;
      if (this.vel.y > 1.5) this.vel.y += (1.5 - this.vel.y) * Math.min(1, dt * 8 * k);
    }
    // the water resists rolling over even while it is still skimming fast
    const kr = Math.max(k, 0.6);
    // upright and level (unless it ended up on its back: then it floats that way)
    const up = _f.set(0, 1, 0).applyQuaternion(this.q);
    if (up.y > -0.2) {
      const axis = new V3().crossVectors(up, UP); // world
      const qi = this.q.clone().invert();
      axis.applyQuaternion(qi);
      this.w.addScaledVector(axis, 1.6 * kr * dt);
    }
    // water damping of rotation and drift
    const damp = Math.min(1, 2.2 * kr * dt);
    this.w.multiplyScalar(1 - damp);
    const dh = Math.min(1, 0.25 * k * dt);
    this.vel.x *= 1 - dh; this.vel.z *= 1 - dh;
  }

  _treeHit(part, r, o, P, dt) {
    const v = this.vel.length();
    if (v < 3) return;
    // trees absorb energy and shred lighter structure
    const J = Math.min(v, 2.2) * this.mass * 0.004 * (o.size || 1);
    _a.copy(this.vel).normalize().multiplyScalar(-J);
    this.applyImpulseWorldAt(_a, r);
    const dmg = 0.012 * v * part.fragility * (o.size || 1);
    this.damagePart(part.id, dmg, r, _b.copy(this.vel).normalize().negate(), v * 0.05, v, 'forest', P);
    this.events.push({ type: 'treeHit', obstacle: o, pos: P.clone(), speed: v });
  }

  // ---------------------------------------------------------------- damage
  damagePart(id, dmg, rBody, nWorld, s, vt, surface, pWorld) {
    const part = this.parts[id];
    if (!part || !part.attached) return;
    const now = this.time;
    if (dmg > 0) {
      part.health -= dmg;
      if (part.parent && dmg > 6) {
        const par = this.parts[part.parent];
        if (par && par.attached) par.health -= dmg * 0.2;
      }
    }
    // structural deformation event (rate limited)
    const strong = s > part.crush * 0.55;
    const scrape = vt > 6;
    if ((strong && now - part.lastDeform > 0.05) || (scrape && now - part.lastScrape > 0.11)) {
      if (strong) part.lastDeform = now; else part.lastScrape = now;
      const nB = this.toBodyDir(nWorld, new V3());
      this.events.push({
        type: 'impact', part: id, r: rBody.clone().add(this.cgOffset), nBody: nB, s, vt, surface,
        pos: pWorld ? pWorld.clone() : this.toWorldPoint(rBody, new V3()), n: nWorld.clone(), strong,
      });
    }
    // update dependent systems
    this._applyDamageEffects(part);
    if (part.health <= 0) {
      if (part.parent === null) {
        if (!this.destroyed) this._hullLoss(s);
        part.health = 0;
      } else this.detach(id, surface === 'water' ? 'water' : 'damage');
    }
  }
  // the airframe fails: engines out, lift spoiled, the fuselage breaks into sections
  _hullLoss(s) {
    if (this._hullLost) return;
    this._hullLost = true;
    this.destroyed = true;
    this.events.push({ type: 'hullLoss', pos: this.pos.clone() });
    for (const e of this.engines) e.failed = true;
    for (const sf of this.surfaces) sf.eff = Math.min(sf.eff ?? 1, 0.55);
    const violent = s > 34;
    const root = Object.values(this.parts).find((p) => p.parent === null);
    for (const cid of [...root.children]) {
      const ch = this.parts[cid];
      if (ch.attached && (violent || ch.health < ch.maxHealth * 0.6 || Math.random() < 0.5)) this.detach(cid, 'breakup');
    }
    // fuselage sections further back crack apart too
    if (s > 26) for (const p of Object.values(this.parts)) {
      if (p.attached && /^(cabin|tail)/.test(p.id) && Math.random() < 0.6) this.detach(p.id, 'breakup');
    }
  }
  _applyDamageEffects(part) {
    const f = clamp(part.health / part.maxHealth, 0, 1);
    for (const s of this.surfaces) if (s.part === part.id) s.eff = Math.min(this._hullLost ? 0.55 : this.destroyed ? 0.3 : 1, 0.35 + 0.65 * f);
    for (let i = 0; i < this.engines.length; i++) {
      const e = this.engines[i];
      if (e.part !== part.id) continue;
      const prev = e.health;
      e.health = Math.min(e.health, 0.25 + 0.75 * f);
      if (prev >= 0.5 && e.health < 0.5 && !e.fire && Math.random() < 0.6) {
        e.fire = true; e.failed = true;
        this.events.push({ type: 'engineFire', engine: i, part: e.part });
      }
    }
  }

  detach(id, reason = 'damage') {
    const root = this.parts[id];
    if (!root || !root.attached || root.parent === null) return;
    const ids = [];
    const walk = (pid) => {
      const p = this.parts[pid];
      if (!p.attached) return;
      ids.push(pid);
      for (const c of p.children) walk(c);
    };
    walk(id);
    // combined mass/centre of the separating piece (body)
    let m = 0;
    const cg = new V3();
    const fuelParts = Object.values(this.parts).filter((p) => p.attached && p.fuel > 0);
    const fsum = fuelParts.reduce((s, p) => s + p.fuel, 0);
    let fuelLost = 0;
    for (const pid of ids) {
      const p = this.parts[pid];
      m += p.mass;
      cg.addScaledVector(p.c, p.mass);
      if (p.fuel > 0 && fsum > 0) fuelLost += (this.fuel * p.fuel) / fsum;
    }
    cg.divideScalar(m);
    const vel = this.pointVelocity(cg, new V3());
    const wWorld = this.w.clone().applyQuaternion(this.q);
    for (const pid of ids) this.parts[pid].attached = false;
    for (const s of this.surfaces) if (ids.includes(s.part)) s.alive = false;
    for (let i = 0; i < this.engines.length; i++) {
      const e = this.engines[i];
      if (ids.includes(e.part)) { e.alive = false; e.thrust = 0; }
    }
    for (const g of this.gears) if (ids.includes(g.part)) { g.alive = false; g.contact = false; }
    for (const p of Object.values(this.parts)) {
      if (p.attached && p.fuel > 0 && fuelLost > 0) { /* keep remaining tanks */ }
    }
    // remove the share of fuel carried by lost tanks
    const fuelPartsAfter = Object.values(this.parts).filter((p) => p.attached && p.fuel > 0);
    const fsumAfter = fuelPartsAfter.reduce((s, p) => s + p.fuel, 0);
    if (fsum > 0) this.fuel *= fsumAfter / fsum;
    this.events.push({
      type: 'detach', part: id, parts: ids, reason, mass: m + fuelLost, severity: this._lastImpactSeverity || 0,
      cgDesign: cg.clone().add(this.cgOffset), pos: this.toWorldPoint(cg, new V3()), vel, w: wWorld, fuel: fuelLost,
    });
    this.recomputeMass();
    if ((ids.includes('nose') || ids.includes('cabinF')) && !this.destroyed) {
      this.destroyed = true;
      for (const sf of this.surfaces) sf.eff = Math.min(sf.eff ?? 1, 0.3); // an open, broken fuselage cannot fly on
      if ((this._lastImpactSeverity || 0) > 22) this._hullLoss(this._lastImpactSeverity);
    }
  }

  // ---------------------------------------------------------------- misc
  forwardWorld(out) { return out.set(0, 0, -1).applyQuaternion(this.q); }
  get flapLabel() { return this.def.flaps.labels[this.ctl.flapIndex]; }
}

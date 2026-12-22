// Aircraft = flight model + procedural model + damage/debris/effects wiring.
import * as THREE from 'three';
import { FlightModel } from './flightmodel.js';
import { buildAircraftModel } from './builder.js';
import { deformMesh, finishDeform, resetMesh, tearMesh, collapseTris, shredEdges } from '../damage/deform.js';
import { Debris } from '../fx/debris.js';
import { Occupants } from '../sim/occupants.js';
import { clamp, DEG } from '../core/math.js';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();

export class Aircraft {
  constructor(def, scene) {
    this.def = def;
    this.scene = scene;
    this.fm = new FlightModel(def);
    this.model = buildAircraftModel(def);
    this.group = new THREE.Group();
    this.group.add(this.model.root);
    scene.add(this.group);
    for (const [id, pr] of Object.entries(this.model.probes)) this.fm.setProbes(id, pr.pts, pr.area);
    // gear parts get a single probe at the wheel so detached gear still collides as debris
    this.big = !!def.big;
    this.occupants = new Occupants(def);
    this.S = def.scale || 1; // size relative to the MJ-200 (fire, deformation, fragments)
    this.bends = {};
    this._tearT = {};
    this._fireSpots = 0;
    this.deformSeed = 1;
    this.dirtyMeshes = new Set();
    this.engineEmitters = [];
    this.wreckFires = false;
    this.visual = { elevator: 0, aileron: 0, rudder: 0, flaps: 0, spoiler: 0, gear: 1, n1: [0, 0], comp: [0, 0, 0], wheel: [0, 0, 0], steer: 0, fire: [false, false] };
    this.fanAngle = [0, 0];
    this.lightClock = 0;
    this.night = 0;
    this.cockpitMode = false;
    const stripe = new THREE.Color(def.livery.stripe).getHex();
    this.shardColors = [0xf2f2f0, 0xf2f2f0, 0xc8ccd0, 0x9aa0a6, stripe];
    this.sync();
  }

  sync() {
    this.group.position.copy(this.fm.pos);
    this.group.quaternion.copy(this.fm.q);
    this.model.root.position.copy(this.fm.cgOffset).negate();
  }

  captureVisual() {
    const f = this.fm, v = this.visual;
    v.elevator = f.act.elevator; v.aileron = f.act.aileron; v.rudder = f.act.rudder; v.flaps = f.act.flaps; v.spoiler = f.act.spoiler; v.gear = f.act.gear;
    for (let i = 0; i < f.engines.length; i++) v.n1[i] = f.engines[i].alive ? f.engines[i].n1 : 0;
    for (let i = 0; i < f.gears.length; i++) { v.comp[i] = f.gears[i].comp; v.wheel[i] = f.gears[i].angle; }
    v.steer = f.gears[0].steerAngle || 0;
    v.ab = f.engines.map((e) => !!e.ab);
    return v;
  }

  // apply a visual state (live or replayed)
  animate(dt, v = this.visual) {
    const M = this.model;
    for (const c of M.controls) {
      let a = 0;
      switch (c.kind) {
        case 'elevator': a = -v.elevator * 24 * DEG; break;
        case 'aileron': a = -c.side * v.aileron * 21 * DEG; break;
        case 'rudder': a = v.rudder * 27 * DEG; break;
        case 'flap': a = v.flaps * (this.big ? 36 : 32) * DEG; break;
        case 'spoiler': a = -v.spoiler * 48 * DEG; break;
      }
      c.pivot.quaternion.setFromAxisAngle(c.axis, a);
    }
    M.gears.forEach((g, i) => {
      const r = 1 - v.gear;
      if (g.isNose) g.pivot.rotation.x = r * 1.75;
      else g.pivot.rotation.z = -g.side * r * 1.62;
      g.root.visible = v.gear > 0.03;
      g.oleo.position.y = v.comp[i] || 0;
      if (g.isNose) g.oleo.rotation.y = v.steer;
      for (const w of g.wheels) w.rotation.x = -(v.wheel[i] || 0);
    });
    M.engines.forEach((e, i) => {
      const n1 = v.n1[i] || 0;
      this.fanAngle[i] = (this.fanAngle[i] + n1 * (e.type === 'jet' ? 55 : 230) * dt) % (Math.PI * 2);
      e.fan.rotation.z = this.fanAngle[i];
      if (e.disc) e.disc.material.opacity = clamp((n1 - 0.25) * 0.35, 0, 0.16);
      if (e.disc) e.fan.visible = n1 < 0.55;
      if (e.ab) {
        const on = !!(v.ab && v.ab[i]);
        e.ab.visible = on;
        if (on) { const f = 0.85 + Math.random() * 0.3; e.ab.scale.set(1, 1, f); }
      }
    });
    // lights
    this.lightClock += dt;
    const L = M.lights, t = this.lightClock;
    const vis = 0.35 + 0.65 * this.night;
    const show = (s, o) => { s.material.opacity = o; s.visible = o > 0.01; };
    for (const s of L.nav) show(s, vis);
    const strobe = (t % 1.3 < 0.05) || (t % 1.3 > 0.12 && t % 1.3 < 0.17);
    for (const s of L.strobes) show(s, strobe ? 1 : 0);
    const beacon = (t % 1.0) < 0.12 && this.fm.engines.some((e) => e.alive && e.n1 > 0.1);
    for (const s of L.beacons) show(s, beacon ? vis : 0);
    const landing = v.gear > 0.9 && this.fm.tel.agl < 3000;
    L.landing.intensity = landing ? 4000 * this.night * (this.big ? 3 * this.S : 0.6) : 0;
    show(L.landingGlow, landing ? 0.3 + 0.7 * this.night : 0);
  }

  setCockpitView(on) {
    this.cockpitMode = on;
    const M = this.model;
    M.cockpit.visible = on && M.cockpit.parent && M.cockpit.parent.parent === M.root;
    // hide the exterior forward fuselage so the cockpit frame is what you see
    // airliners: the nose shell's liner (with the windscreen cut out) is the flight deck,
    // and the outer skin is invisible from inside, so nothing needs hiding
    const hide = this.big ? [] : ['center'];
    for (const id of hide) for (const m of M.parts[id].meshes) if (m.parent === M.parts[id].group) m.visible = !on;
    for (const id of hide) M.parts[id].group.children.forEach((o) => { if (o.isMesh && !M.parts[id].meshes.includes(o) && o !== M.parts.center.canopy) o.visible = !on; });
  }

  partMeshes(id) { const p = this.model.parts[id]; return p ? p.meshes : []; }

  // Deform the meshes of a part. point/dir in design (model root) frame.
  deformPart(id, point, dir, amount, radius, seed, soot) {
    const root = this.model.root;
    for (const m of this.partMeshes(id)) {
      // quick reject by bounding sphere (in mesh local ~ design frame for most meshes)
      if (deformMesh(m, this._partRoot(id), point, dir, amount, radius, seed, { soot, maxStrain: radius * 0.75 })) this.dirtyMeshes.add(m);
    }
  }
  // the frame design coordinates are expressed in for a part (root while attached, debris inner when detached)
  _partRoot(id) { const p = this.model.parts[id]; return p.group.parent || this.model.root; }

  flushDeform() {
    for (const m of this.dirtyMeshes) finishDeform(m);
    this.dirtyMeshes.clear();
  }
  resetDeformation() {
    for (const p of Object.values(this.model.parts)) for (const m of p.meshes) resetMesh(m);
    for (const id of Object.keys(this.bends)) this._setBend(id, null);
  }

  // ---------------------------------------------------------------- events
  handleEvents(ctx) {
    const { fx, debris, audio, world, replay, time, camera } = ctx;
    const fm = this.fm;
    for (const e of fm.events) {
      switch (e.type) {
        case 'impact': {
          const big = this.big, S = this.S;
          const part = fm.parts[e.part];
          let amount, radius, soot;
          if (e.strong) {
            amount = clamp((e.s - part.crush * 0.4) * (big ? 0.05 * S : 0.022), 0.04, big ? 1.5 * S : 0.45);
            radius = big ? (1.1 + Math.min(3, e.s * 0.07)) * S : 0.3 + Math.min(0.9, e.s * 0.025);
            soot = 0.45;
          } else {
            amount = big ? 0.035 * S : 0.012;
            radius = big ? 0.9 * S : 0.28;
            soot = 0.22;
          }
          if (ctx.scars && e.surface !== 'water') ctx.scars.mark('ac:' + e.part, e.pos, fm.vel, this._scarWidth(e.part), time, ctx.env || world.env);
          const dir = _v.copy(e.nBody);
          const seed = this.deformSeed++;
          this.deformPart(e.part, e.r, dir, amount, radius, seed, soot);
          if (replay) replay.event({ t: time, type: 'deform', target: 'ac', part: e.part, point: e.r.toArray(), dir: dir.toArray(), amount, radius, seed, soot });
          // on water nothing is ripped off and flung away by the touch itself:
          // the water just loads and dents the skin
          const wet = e.surface === 'water';
          if (e.strong) { if (!wet) this._crashDetail(e.part, e.r, dir, e.s, ctx, fm.vel, null); this.occupants.impact(e.part, e.s); }
          if (e.strong) {
            fx.impact(e.pos, e.n, e.s, e.vt, e.surface, fm.vel);
            if (e.s > 6 && !wet) {
              const n = Math.min(16, Math.round(e.s / 3));
              fx.shards(e.pos, fm.vel, n, this.shardColors);
              if (replay) replay.event({ t: time, type: 'fx', kind: 'shards', pos: e.pos.toArray(), n, colors: this.shardColors, vel: fm.vel.toArray() });
            }
            if (replay) replay.event({ t: time, type: 'fx', kind: 'impact', pos: e.pos.toArray(), s: e.s, vt: e.vt, surface: e.surface, vel: fm.vel.toArray() });
            audio && audio.impact(e.s, e.surface);
            camera && camera.shake(Math.min(1.5, e.s / 15));
          } else {
            fx.scrape(e.pos, e.vt, e.surface, fm.vel);
            // sliding hard on the ground slowly grinds through the skin
            if (e.vt > 14 && e.surface !== 'water' && /^(nose|cabin|center|tail|eng|wing)/.test(e.part)) this._tear(e.part, e.r, (this.big ? 0.5 : 0.2) * this.S * (0.8 + Math.random() * 0.6), ctx, fm.vel, 'scrape');
            if (replay && Math.random() < 0.5) replay.event({ t: time, type: 'fx', kind: 'scrape', pos: e.pos.toArray(), vt: e.vt, surface: e.surface, vel: fm.vel.toArray() });
            audio && audio.scrape(e.vt, e.surface);
            camera && camera.shake(Math.min(0.4, e.vt / 80));
          }
          break;
        }
        case 'detach': this._detach(e, ctx); break;
        case 'engineFire': {
          this._engineFire(e.engine, ctx);
          audio && audio.warning('fire');
          break;
        }
        case 'fireOut': {
          const em = this.engineEmitters[e.engine];
          if (em) { em.fire.duration = em.fire.age + 1; em.fire.intensity *= 0.5; }
          break;
        }
        case 'engineFail': {
          const eng = this.model.engines[e.engine];
          if (eng) this._engineSmoke(e.engine, ctx, 0.6);
          break;
        }
        case 'hullLoss': {
          this.occupants.hullLoss();
          const p = fm.pos.clone();
          const k = Math.min(2.2, 0.5 + fm.fuel / (this.big ? 6000 * this.S : 80));
          if (fm.fuel > (this.big ? 300 : 5) && !this._inWater()) {
            const size = k * (this.big ? 1.6 * Math.sqrt(this.S) : 0.6);
            fx.explosion(p, size, fm.vel);
            if (replay) replay.event({ t: time, type: 'fx', kind: 'explosion', pos: p.toArray(), size, vel: fm.vel.toArray() });
            audio && audio.explosion(k);
            camera && camera.shake(2.5);
            this._wreckFire(ctx);
          }
          break;
        }
        case 'splash': {
          fx.splash(e.pos, e.s, e.vt, fm.vel);
          if (replay && Math.random() < 0.4) replay.event({ t: time, type: 'fx', kind: 'splash', pos: e.pos.toArray(), s: e.s, vt: e.vt, vel: fm.vel.toArray() });
          if (e.s > 5) { audio && audio.splash(e.s); camera && camera.shake(Math.min(1, e.s / 12)); }
          break;
        }
        case 'touchdown': {
          if (e.rate > 0.8 && e.surface !== 'water') {
            fx.tireSmoke(e.pos, Math.min(3, e.rate));
            if (replay) replay.event({ t: time, type: 'fx', kind: 'tire', pos: e.pos.toArray(), rate: e.rate });
            audio && audio.tire(e.rate);
            camera && camera.shake(Math.min(0.6, e.rate / 6));
          }
          break;
        }
        case 'obstacleHit': {
          const o = e.obstacle.ref;
          if (o && o.kind === 'building' && e.speed > 12) {
            world.destroyBuilding(o, e.pos, fm.vel);
            if (replay) replay.event({ t: time, type: 'building', id: o.id });
          }
          // a parked airliner: it breaks up too
          else if (o && o.kind === 'parked' && e.speed > 5 && world.parked) world.parked.smash(o.plane, e.pos, fm.vel.clone(), { ...ctx, world });
          break;
        }
        case 'treeHit': {
          const o = e.obstacle.ref;
          if (o && o.alive) {
            world.destroyTree(o, e.pos, fm.vel);
            if (replay) replay.event({ t: time, type: 'tree', ref: o });
          }
          break;
        }
      }
    }
    // smoke from damaged engines
    fm.engines.forEach((en, i) => { if (en.alive && en.health < 0.7 && !this.engineEmitters[i]) this._engineSmoke(i, ctx, 1 - en.health); });
    // fuel-fed wreck fires once stopped on the ground
    if (fm.destroyed && !this.wreckFires && fm.tel.gs < 25 && fm.tel.onGround && fm.fuel > 50 && !this._inWater()) this._wreckFire(ctx);
  }

  _inWater() { const fm = this.fm; return fm._wetT !== undefined && fm.time - fm._wetT < 1.5 && fm.pos.y < (fm._wl || 0) + 6; }

  _attachedPoint(designPt) {
    return (out) => {
      out.copy(designPt).sub(this.fm.cgOffset).applyQuaternion(this.fm.q).add(this.fm.pos);
      return true;
    };
  }

  _engineFire(i, ctx) {
    const eng = this.model.engines[i];
    if (!eng) return;
    const part = eng.part;
    const pt = eng.exhaust.clone();
    const alive = () => this.fm.parts[part] && this.fm.parts[part].attached;
    const getPos = (out) => { if (!alive()) return false; return this._attachedPoint(pt)(out); };
    const vel = () => this.fm.vel;
    const t0 = ctx.time;
    const fire = ctx.fx.addEmitter({ kind: 'fire', getPos, getVel: vel, rate: 60, intensity: 1, size: this.big ? 1.6 * this.S : 0.5, t0 });
    const smoke = ctx.fx.addEmitter({ kind: 'smoke', getPos, getVel: vel, rate: 25, intensity: 1, size: this.big ? 2.5 * this.S : 0.8, color: [0.05, 0.05, 0.05], alpha: 0.8, grow: 7, t0 });
    this.engineEmitters[i] = { fire, smoke };
    if (ctx.replay) ctx.replay.event({ t: t0, type: 'note', text: 'engine fire' });
  }
  _engineSmoke(i, ctx, k) {
    if (this.engineEmitters[i]) return;
    const eng = this.model.engines[i];
    if (!eng) return;
    const part = eng.part, pt = eng.exhaust.clone();
    const getPos = (out) => { if (!(this.fm.parts[part] && this.fm.parts[part].attached)) return false; return this._attachedPoint(pt)(out); };
    const smoke = ctx.fx.addEmitter({ kind: 'smoke', getPos, getVel: () => this.fm.vel, rate: 18, intensity: Math.min(1, k + 0.3), size: this.big ? 1.8 * this.S : 0.6, color: [0.18, 0.18, 0.19], alpha: 0.55, grow: 6, t0: ctx.time });
    this.engineEmitters[i] = { smoke, fire: null };
  }
  _wreckFire(ctx) {
    if (this.wreckFires) return;
    this.wreckFires = true;
    const fm = this.fm;
    const t0 = ctx.time;
    const spots = [];
    for (const p of Object.values(fm.parts)) if (p.attached && !p.gear && (p.fuel > 0 || p.parent === null)) spots.push(p.c.clone().add(fm.cgOffset));
    if (!spots.length) spots.push(fm.cgOffset.clone());
    for (const s of spots.slice(0, 6)) {
      const getPos = this._attachedPoint(s);
      ctx.fx.addEmitter({ kind: 'fire', getPos, rate: 70, intensity: 1, size: this.big ? 5 * this.S : 1.3, t0, duration: 240 });
      ctx.fx.addEmitter({ kind: 'smoke', getPos, rate: 10, intensity: 1, size: this.big ? 6 * this.S : 2, color: [0.06, 0.06, 0.06], alpha: 0.85, grow: 6, t0, duration: 260 });
      if (ctx.scars) { const wp = new THREE.Vector3(); getPos(wp); ctx.scars.burn(wp, (this.big ? 16 : 5) * this.S, t0, ctx.env || ctx.world.env); }
    }
  }

  _detach(e, ctx) {
    if (e.reason !== 'snap' && e.parts.some((id) => /^(cabin|nose|tail|center)/.test(id))) this.occupants.separated(e.parts, e.severity || 0);
    const M = this.model;
    const parts = [];
    const probes = [];
    for (const id of e.parts) {
      const p = M.parts[id];
      if (!p) continue;
      parts.push(p);
      if (M.probes[id]) for (const v of M.probes[id].pts) probes.push(v);
      else probes.push(new THREE.Vector3(...this.def.parts.find((x) => x.id === id).c));
      // hide cockpit when the nose leaves
      if (p.group === M.cockpit.parent && this.cockpitMode) M.cockpit.visible = false;
    }
    const d = new Debris({ parts, probes, cgDesign: e.cgDesign, mass: e.mass, pos: e.pos, q: this.fm.q.clone(), vel: e.vel, w: e.w, fuel: e.fuel, name: e.part });
    d.partIds = e.parts.slice();
    ctx.debris.add(d);
    if (ctx.replay) ctx.replay.registerDebris(d, ctx.time);
    // slight separation impulse so the pieces don't instantly re-collide
    d.vel.add(_v.set((Math.random() - 0.5) * 2, Math.random() * 1.5, (Math.random() - 0.5) * 2));
    d.w.add(_v.set((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2));
    // sandbox explosion: everything is thrown outward from the blast and set spinning
    if (this._blast && ctx.time - this._blast.t < 0.6) {
      const B = this._blast;
      _v.subVectors(d.pos, B.center);
      if (_v.lengthSq() < 0.01) _v.set(Math.random() - 0.5, 0.3, Math.random() - 0.5);
      _v.normalize();
      d.vel.addScaledVector(_v, B.power * (0.6 + Math.random() * 0.7));
      d.vel.y += B.power * (0.35 + Math.random() * 0.4);
      d.w.add(_v.set((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3));
    }
    if (ctx.replay) ctx.replay.event({ t: ctx.time, type: 'detach', parts: e.parts.slice(), debrisId: d.id });
    d.solid = e.parts.every((id) => id.startsWith('eng') || id.startsWith('gear'));
    // wheels come off detached gear and roll away on their own
    this._releaseWheels(e.parts, d, ctx);
    const thr = this.big ? 24 : 16;
    const fuselage = e.parts.some((id) => id.startsWith('cabin') || id === 'tail' || id === 'nose' || id === 'center');
    // torn off by the water: the piece stays whole and floats (water does not shatter it into flying bits)
    const wet = e.reason === 'water' || (this._inWater() && !this._blast);
    if (wet) { d.vel.multiplyScalar(0.6); if (d.vel.y > 0) d.vel.y *= 0.2; d.w.multiplyScalar(0.4); }
    // fuselage sections usually stay as big hollow tubes (like the real thing) unless the hit is extreme
    if (!wet && !d.solid && e.severity > thr * (fuselage && e.parts.length <= 2 ? 1.8 : 1)) this.shatterDebris(d, ctx, e.severity, e.pos);
    else if (fuselage && ctx.fragments) {
      // an open fuselage end spills some of the cabin
      const axis = new THREE.Vector3(0, 0, 1).applyQuaternion(this.fm.q);
      ctx.fragments.spill(e.pos, axis, 3 * this.S, (p, out) => out.copy(e.vel), ctx.time, this.big ? Math.round(12 * this.S) : 0);
      // ragged edges where the section tore apart
      if (this.big) for (const id of e.parts) if (this.model.parts[id]) {
        const bp = this._breakPoint(e.part);
        if (bp) this._tear(id, bp, (1.6 + Math.random()) * this.S, ctx, d.vel, 'debris');
      }
    }
    // effects at the break point
    ctx.fx.impact(e.pos, _v2.set(0, 1, 0), 18, 10, 'asphalt', e.vel);
    ctx.audio && ctx.audio.tear();
    const engine = e.parts.some((id) => id.startsWith('eng')) || (this.def.engines.some((en) => en.part === e.part) && !this.big);
    const t0 = ctx.time;
    if (e.fuel > (this.big ? 200 : 4) || engine) {
      const env = ctx.world.env;
      const getPos = (out) => { out.copy(d.pos); return !(d.shattered && d.pos.y - env.groundHeight(d.pos.x, d.pos.z) > 4); };
      ctx.fx.addEmitter({ kind: 'fire', getPos, getVel: () => d.vel, rate: 45, intensity: Math.min(1.5, 0.5 + e.fuel / 1500), size: this.big ? 2.2 * this.S : 0.6, t0, duration: 180 });
      ctx.fx.addEmitter({ kind: 'smoke', getPos, getVel: () => d.vel, rate: 12, intensity: 1, size: this.big ? 3.5 * this.S : 1.2, color: [0.06, 0.06, 0.06], alpha: 0.8, grow: 6, t0, duration: 200 });
      // fuel spilling from the wing root, burning on the stub and trailing behind
      if (e.fuel > (this.big ? 500 : 10)) {
        const root = e.cgDesign.clone().multiplyScalar(0.4);
        const stub = this._attachedPoint(root);
        ctx.fx.addEmitter({ kind: 'fire', getPos: stub, getVel: () => this.fm.vel, rate: 40, intensity: 1, size: this.big ? 1.8 * this.S : 0.5, t0, duration: 90 });
        ctx.fx.addEmitter({ kind: 'smoke', getPos: stub, getVel: () => this.fm.vel, rate: 10, intensity: 1, size: this.big ? 2.4 * this.S : 0.8, color: [0.05, 0.05, 0.05], alpha: 0.8, grow: 6, t0, duration: 120 });
      }
    }
  }

  // Break a separated piece into many fragments (Besiege-style)
  shatterDebris(d, ctx, severity, at) {
    if (!ctx.fragments || d.shattered) return;
    const meshes = [];
    d.inner.traverse((o) => { if (o.isMesh) meshes.push(o); });
    d.group.updateMatrixWorld(true);
    const wW = d.w.clone().applyQuaternion(d.q);
    const velAt = (p, out) => out.copy(wW).cross(_v.subVectors(p, d.pos)).add(d.vel);
    const frags = ctx.fragments.shatter(meshes, {
      cell: this.big ? (1.5 + Math.random() * 0.8) * Math.sqrt(this.S) : 0.45 + Math.random() * 0.2,
      maxPieces: this.big ? Math.round(64 * Math.sqrt(this.S)) : 28, minPieces: 10, velAt, center: at || d.pos, spread: 2 + Math.min(18, severity * 0.25), t: ctx.time, density: this.big ? 18 : 6,
    });
    if (!frags.length) return;
    d.shattered = true; d.shatterT = ctx.time; d.group.visible = false; d.asleep = true;
    if (d.partIds.some((id) => id.startsWith('cabin') || id === 'tail' || id === 'nose')) {
      const axis = new THREE.Vector3(0, 0, 1).applyQuaternion(d.q);
      ctx.fragments.spill(d.pos, axis, this.big ? 8 * this.S : 1.5, velAt, ctx.time, this.big ? Math.round(34 * this.S) : 3);
    }
    if (ctx.scars) ctx.scars.burn(d.pos, (this.big ? 10 : 3) * this.S, ctx.time, ctx.env || ctx.world.env);
    if (ctx.replay) ctx.replay.event({ t: ctx.time, type: 'shatter', debrisId: d.id });
    this.occupants.shattered(d.partIds, severity);
    ctx.audio && ctx.audio.crunch(Math.min(1.5, severity / 30));
    ctx.fx.shards(d.pos, d.vel, 20, this.shardColors);
  }

  // debris collided with something: deform its meshes and make effects
  onDebrisImpact(d, c, s, vt, ctx) {
    const fus = d.partIds.some((id) => id.startsWith('cabin') || id === 'tail' || id === 'nose' || id === 'center');
    if (!d.solid && !d.shattered && s > (this.big ? 22 : 15) * (fus ? 1.6 : 1)) { this.shatterDebris(d, ctx, s, c.P); return; }
    if (ctx.scars && c.surface !== 'water' && (vt > 2 || s > 3)) ctx.scars.mark('d' + d.id + ':' + (c.r.x > 0 ? 1 : 0) + (c.r.z > 0 ? 1 : 0), c.P, d.vel, this._scarWidth(d.partIds[0]) * 0.8, ctx.time, ctx.env || ctx.world.env);
    const pDesign = c.r.clone().add(d.cgDesign);
    const nBody = d.toBodyDir(c.n, new THREE.Vector3());
    const strong = s > 4;
    const S = this.S;
    const amount = strong ? clamp(s * (this.big ? 0.04 * S : 0.015), 0.04, this.big ? 1.2 * S : 0.35) : (this.big ? 0.03 * S : 0.01);
    const radius = this.big ? (1 + Math.min(2.5, s * 0.06)) * S : 0.3 + Math.min(0.6, s * 0.02);
    const seed = this.deformSeed++;
    for (const id of d.partIds) this.deformPart(id, pDesign, nBody, amount, radius, seed, strong ? 0.4 : 0.2);
    if (ctx.replay) ctx.replay.event({ t: ctx.time, type: 'deformDebris', parts: d.partIds.slice(), point: pDesign.toArray(), dir: nBody.toArray(), amount, radius, seed, soot: strong ? 0.4 : 0.2 });
    if (strong) {
      // which part of the debris was hit: the probe point nearest any of its parts' centres
      let best = d.partIds[0], bd = 1e9;
      for (const id of d.partIds) { const pd = this.def.parts.find((x) => x.id === id); if (!pd) continue; const dd = pDesign.distanceToSquared(_v.set(...pd.c)); if (dd < bd) { bd = dd; best = id; } }
      this._crashDetail(best, pDesign, nBody, s, ctx, d.vel, d);
      for (const id of d.partIds) this.occupants.impact(id, s);
    }
    if (strong) ctx.fx.impact(c.P, c.n, s, vt, c.surface, d.vel); else ctx.fx.scrape(c.P, vt, c.surface, d.vel);
    if (strong && ctx.audio) ctx.audio.impact(s * 0.6, c.surface);
  }

  // ---------------------------------------------------------------- crash detail
  _scarWidth(id) {
    const S = this.big ? this.S : 0.3;
    if (!id) return 1.5 * S;
    if (id.startsWith('cabin') || id === 'center' || id === 'nose' || id === 'tail') return 3.2 * S;
    if (id.startsWith('eng')) return 2.2 * S;
    if (id.startsWith('gear')) return 0.6 * S;
    return 1.2 * S;
  }
  // where a part joins its parent (design frame)
  _breakPoint(id) {
    const F = this.def.model.fuselage;
    const sec = F.sections.find((x) => x.part === id);
    if (sec) {
      const pd = this.def.parts.find((x) => x.id === id);
      const parent = pd && pd.parent ? F.sections.find((x) => x.part === pd.parent) : null;
      const z = parent ? (parent.z0 >= sec.z1 - 0.01 ? sec.z1 : sec.z0) : sec.z0;
      return new THREE.Vector3(0, 0, z);
    }
    const W = this.def.model.wings[0];
    const side = id.endsWith('R') || id.includes('R') ? 1 : -1;
    if (id.startsWith('wing') && id.endsWith('O')) {
      const x = W.split, st = W.stations;
      const k = clamp((x - st[0][0]) / (st[1][0] - st[0][0]), 0, 1);
      return new THREE.Vector3(side * x, W.y0 + (x - st[0][0]) * Math.tan(W.dihedral), st[0][1] + (st[1][1] - st[0][1]) * k + (st[0][2] + (st[1][2] - st[0][2]) * k) * 0.4);
    }
    if (id.startsWith('wing')) return new THREE.Vector3(side * W.stations[0][0], W.y0, W.stations[0][1] + W.stations[0][2] * 0.4);
    if (id.startsWith('hstab')) { const H = this.def.model.hstab; return new THREE.Vector3(side * H.stations[0][0], H.y0, H.stations[0][1] + H.stations[0][2] * 0.4); }
    if (id === 'vfin') { const V = this.def.model.vfin; return new THREE.Vector3(0, V.stations[0][0], V.stations[0][1] + V.stations[0][2] * 0.4); }
    return null;
  }
  // hard hits: tear the skin open, bend wings and tail, shed panels
  _crashDetail(id, pDesign, dirBody, s, ctx, vel, debris) {
    if (!this.model.parts[id]) return;
    const S = this.big ? this.S : 0.3;
    const thr = this.big ? 5 : 5;
    if (s > thr) {
      const r = (0.55 + Math.min(2.4, (s - thr) * 0.09)) * S;
      this._tear(id, pDesign, r, ctx, vel, debris ? 'debris' : 'ac');
    }
    // bending: outer wings fold up/down, tail surfaces and the nose droop
    if (s > thr * 1.3 && /^(wing.O|hstab.|vfin|nose|wing.I)$/.test(id)) {
      const bp = this._breakPoint(id);
      if (!bp) return;
      const side = id === 'vfin' || id === 'nose' ? 0 : (id.includes('R') ? 1 : -1);
      let axis, sign;
      if (id === 'nose') { axis = new THREE.Vector3(1, 0, 0); sign = dirBody.y >= 0 ? -1 : 1; }
      else if (id === 'vfin') { axis = new THREE.Vector3(0, 0, 1); sign = dirBody.x >= 0 ? -1 : 1; }
      else { axis = new THREE.Vector3(0, 0, 1); sign = (dirBody.y >= 0 ? 1 : -1) * side; }
      const k = id.startsWith('wingL') || id.startsWith('wingR') ? (id.endsWith('I') ? 0.35 : 1) : 0.8;
      const da = sign * Math.min(0.14, (s - thr * 1.3) * 0.009) * k;
      const b = this.bends[id] || { angle: 0, sweep: 0 };
      const lim = id === 'nose' ? 0.12 : 0.6;
      const angle = clamp(b.angle + da, -lim, lim);
      const sweep = clamp(b.sweep + (Math.random() - 0.5) * 0.05 * k, -0.2, 0.2);
      if (angle === b.angle) return;
      this._setBend(id, { angle, sweep, axis: axis.toArray(), pivot: bp.toArray() });
      if (ctx.replay) ctx.replay.event({ t: ctx.time, type: 'bend', part: id, bend: { ...this.bends[id] } });
      ctx.audio && ctx.audio.tear && Math.random() < 0.3 && ctx.audio.tear();
    }
  }
  _setBend(id, b) {
    const g = this.model.parts[id] && this.model.parts[id].group;
    if (!g) return;
    if (!b) { delete this.bends[id]; g.position.set(0, 0, 0); g.quaternion.identity(); return; }
    this.bends[id] = b;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...b.axis), b.angle).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.sweep));
    const p = new THREE.Vector3(...b.pivot);
    g.quaternion.copy(q);
    g.position.copy(p).sub(p.clone().applyQuaternion(q));
    // children that hang off this part (engines on a wing) follow the bend
    for (const pd of this.def.parts) if (pd.parent === id && /^(eng|wing.O)/.test(pd.id) && !this.bends[pd.id]) {
      const cg = this.model.parts[pd.id] && this.model.parts[pd.id].group;
      if (cg && cg.parent === g.parent) { cg.quaternion.copy(g.quaternion); cg.position.copy(g.position); }
    }
  }
  // rip a ragged hole in the skin; the torn panels fly off as fragments
  _tear(id, pDesign, radius, ctx, vel, where, replaying) {
    const p = this.model.parts[id];
    if (!p) return;
    const now = ctx.time;
    if (!replaying) {
      const key = id + where;
      if (this._tearT[key] !== undefined && now - this._tearT[key] < (where === 'scrape' ? 0.28 : 0.1)) return;
      this._tearT[key] = now;
    }
    const seed = replaying ? replaying.seed : this.deformSeed++;
    const root = this._partRoot(id);
    const only = new Map();
    let total = 0;
    for (const m of p.meshes) {
      if (m.userData.noShatter || !m.geometry.index) continue;
      const isWing = !m.userData.tear;
      const tris = tearMesh(m, root, pDesign, isWing ? radius * 0.55 : radius, seed);
      if (tris && tris.length) { only.set(m, tris); total += tris.length; }
    }
    if (!total) return;
    if (!replaying && ctx.fragments) {
      const wv = vel ? vel.clone() : new THREE.Vector3();
      const centre = new THREE.Vector3();
      const anyMesh = only.keys().next().value;
      anyMesh.updateWorldMatrix(true, false);
      root.updateWorldMatrix(true, false);
      centre.copy(pDesign).applyMatrix4(root.matrixWorld);
      ctx.fragments.shatter([...only.keys()], {
        only, cell: Math.max(0.35, radius * 0.55), maxPieces: this.big ? 14 : 6, minPieces: 2,
        velAt: (q, out) => out.copy(wv).multiplyScalar(0.85), center: centre, spread: 3 + radius * 2, t: now, density: this.big ? 12 : 5,
      });
      ctx.fx && ctx.fx.shards(centre, wv, Math.round(6 + radius * 4), this.shardColors);
      if (ctx.replay) ctx.replay.event({ t: now, type: 'fx', kind: 'shards', pos: centre.toArray(), n: Math.round(6 + radius * 4), colors: this.shardColors, vel: wv.toArray() });
    }
    for (const [m, tris] of only) {
      collapseTris(m, tris);
      if (shredEdges(m, root, pDesign, m.userData.tear ? radius : radius * 0.55, seed)) this.dirtyMeshes.add(m);
    }
    if (!replaying && ctx.replay) ctx.replay.event({ t: now, type: 'tear', part: id, point: pDesign.toArray(), radius, seed });
  }
  // detached gear legs drop their wheels, which then roll on their own
  _releaseWheels(partIds, d, ctx) {
    if (!ctx.fragments) return;
    for (const g of this.model.gears) {
      if (!partIds.includes(g.def.part) || g._released) continue;
      if (!g.root.visible) continue; // retracted
      g._released = true;
      for (const w of g.wheels) {
        if (!w.visible) continue;
        w.updateWorldMatrix(true, false);
        const pos = new THREE.Vector3(), q = new THREE.Quaternion();
        w.matrixWorld.decompose(pos, q, new THREE.Vector3());
        const obj = w.clone();
        obj.position.set(0, 0, 0); obj.rotation.set(0, 0, 0); obj.scale.set(1, 1, 1);
        const holder = new THREE.Group();
        holder.add(obj);
        const axis = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
        const v = d.vel.clone().add(_v.set((Math.random() - 0.5) * 4, 1 + Math.random() * 3, (Math.random() - 0.5) * 4));
        ctx.fragments.wheel(holder, g.def.r, pos, q, v, axis, ctx.time);
        w.visible = false;
        if (ctx.replay) ctx.replay.event({ t: ctx.time, type: 'hide', obj: w });
      }
    }
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
  }
}

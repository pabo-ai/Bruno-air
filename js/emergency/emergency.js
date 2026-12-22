// Emergency services: airport fire station, fire engines with roof water
// cannons, ladder truck, ambulances, police, rescue helicopter and boats,
// crews on foot, evacuation slides and passengers. Vehicles drive over the
// terrain, park in slots around the incident, aim water at the fires and put
// them out. Everything is recorded for replays.
import * as THREE from 'three';
import { buildVehicle, buildFireStation, Crowd } from './models.js';
import { clamp, DEG } from '../core/math.js';

const SPEC = {
  fire: { vmax: 27, accel: 3.2, len: 11.2, wid: 3.0, crew: 4, label: 'Fire engine' },
  ladder: { vmax: 24, accel: 2.8, len: 10.6, wid: 3.0, crew: 3, label: 'Aerial ladder' },
  ambulance: { vmax: 26, accel: 3.4, len: 6.6, wid: 2.35, crew: 2, label: 'Ambulance' },
  police: { vmax: 32, accel: 4.5, len: 4.8, wid: 1.9, crew: 2, label: 'Police car' },
  heli: { vmax: 55, accel: 5, len: 9, wid: 3, crew: 2, label: 'Rescue helicopter' },
  boat: { vmax: 18, accel: 3, len: 7, wid: 2.6, crew: 2, label: 'Rescue boat' },
};
const ROLE = {
  fire: { torso: '#e8b923', legs: '#1c1c1e', hat: '#141414' },
  medic: { torso: '#2d8a4e', legs: '#1f4a30', hat: null },
  police: { torso: '#d6e021', legs: '#1d2a44', hat: '#101418' },
};
const SKIN = ['#f1c9a5', '#d9a77e', '#a86f4a', '#7a4b2f', '#f5d6bc', '#c08a62'];
const CLOTHES = ['#2b4c7e', '#7e2b2b', '#3a6e3a', '#d8d4c8', '#444', '#8a5a2b', '#5b3d7a', '#c97f1a', '#1f6f7a', '#e0e0e0'];
const POSE = ['idle', 'walk', 'spray', 'sit', 'wave'];
const _v = new THREE.Vector3(), _w = new THREE.Vector3();
const fwdOf = (yaw, out) => out.set(-Math.sin(yaw), 0, -Math.cos(yaw));
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export class Emergency {
  constructor(scene, world, fx, audio, quality) {
    this.scene = scene;
    this.world = world;
    this.env = world.env;
    this.fx = fx;
    this.audio = audio;
    // room for crews plus every survivor of the largest aircraft
    this.crowd = new Crowd(scene, 640);
    this.vehicles = [];
    this.slides = [];
    this.rafts = [];
    this.incident = null;
    this.time = 0;
    this.autoDispatch = true;
    this.autoEvacuate = true;
    this.onMessage = null;
    this._num = 10;
    // fire station at the airport
    const ap = world.airport;
    this.station = buildFireStation();
    this.station.position.set(495, 0, -520);
    ap.group.add(this.station);
    ap.group.updateMatrixWorld(true);
    this.stationWorld = new THREE.Vector3(470, 0, -520).applyMatrix4(ap.group.matrixWorld);
    this.homeYaw = ap.group.rotation.y + Math.PI / 2;
    this.parked = [];
    const kinds = ['fire', 'fire', 'ladder'];
    kinds.forEach((k, i) => {
      const local = new THREE.Vector3(462, 0, -532 + i * 12.5).applyMatrix4(ap.group.matrixWorld);
      const v = this._makeVehicle(k, local, this.homeYaw, 'parked');
      v.home = { pos: local.clone(), yaw: this.homeYaw };
      this.parked.push(v);
    });
    this.city = new THREE.Vector3(world.map.city.x, 0, world.map.city.z);
    this._fires = [];
  }

  _makeVehicle(kind, pos, yaw, state) {
    const V = buildVehicle(kind, String(this._num++));
    const v = {
      kind, V, group: V.group, pos: pos.clone(), yaw, pitch: 0, roll: 0, speed: 0, state, target: null, face: null,
      t0: this.time, track: [], spray: false, turretYaw: 0, turretPitch: 0, wheel: 0, siren: false, crewOut: false, lastRec: -1, alt: 0,
    };
    v.pos.y = this._ground(pos.x, pos.z);
    this.scene.add(V.group);
    this.vehicles.push(v);
    this._syncVehicle(v, 0);
    return v;
  }
  _ground(x, z) { return this.env.groundHeight(x, z); }
  _isWater(x, z) { return this.env.isWater(x, z); }

  // ---------------------------------------------------------------- control
  reset() {
    for (const v of [...this.vehicles]) if (!v.home) { this.scene.remove(v.group); this.vehicles.splice(this.vehicles.indexOf(v), 1); }
    for (const v of this.vehicles) {
      v.pos.copy(v.home.pos); v.yaw = v.home.yaw; v.state = 'parked'; v.speed = 0; v.target = null; v.spray = false; v.siren = false; v.crewOut = false;
      v.turretYaw = v.turretPitch = 0; v.t0 = 0; v.track = []; v.lastRec = -1;
      if (v.V.ladder) v.V.ladder.rotation.x = 0;
      this._syncVehicle(v, 0);
    }
    for (const s of this.slides) this.scene.remove(s.mesh);
    this.slides = [];
    for (const r of this.rafts) this.scene.remove(r.mesh);
    this.rafts = [];
    this.crowd.clear();
    this.incident = null;
    this.time = 0;
    this._evacuated = false;
    this._evacWait = 0; this._evacWaitW = 0;
    this._standby = false;
  }

  get active() { return !!this.incident; }

  // send everything that suits the situation
  dispatchAll(center, opts = {}) {
    const water = this._isWater(center.x, center.z);
    this.incident = { center: center.clone(), water, t: this.time, standby: false };
    const msg = [];
    if (!water) {
      for (const v of this.parked) this._send(v, center);
      if (center.distanceTo(this.stationWorld) > 9000) { this._spawnNear(center, 'fire'); this._spawnNear(center, 'fire'); }
      for (let i = 0; i < (opts.big === false ? 1 : 3); i++) this._spawnFromTown(center, 'ambulance', i);
      for (let i = 0; i < 2; i++) this._spawnFromTown(center, 'police', i);
      msg.push('fire engines', 'ambulances', 'police');
    } else {
      this._spawnNear(center, 'boat'); this._spawnNear(center, 'boat');
      msg.push('rescue boats');
    }
    this._spawnHeli(center);
    msg.push('helicopter');
    this._layout();
    this._say(`Emergency services dispatched: ${msg.join(', ')}`);
    this.audio && this.audio.radio();
  }
  dispatchOne(kind, center) {
    if (!this.incident) this.incident = { center: center.clone(), water: this._isWater(center.x, center.z), t: this.time };
    else this.incident.center.copy(center);
    if (kind === 'heli') this._spawnHeli(center);
    else if (kind === 'boat') this._spawnNear(center, 'boat');
    else if (kind === 'fire' || kind === 'ladder') {
      const p = this.parked.find((v) => v.kind === kind && v.state === 'parked');
      if (p && center.distanceTo(this.stationWorld) < 9000) this._send(p, center); else this._spawnNear(center, kind);
    } else this._spawnFromTown(center, kind, this.vehicles.filter((v) => v.kind === kind).length);
    this._layout();
    this._say(`${SPEC[kind].label} dispatched`);
    this.audio && this.audio.radio();
  }
  // full emergency declared in flight: fire engines wait beside the runway
  standby() {
    if (this.incident || this._standby) return;
    this._standby = true;
    const ap = this.world.airport;
    const pts = [[90, 600], [90, 0], [90, -600]];
    this.parked.forEach((v, i) => {
      const p = new THREE.Vector3(pts[i % 3][0], 0, pts[i % 3][1]).applyMatrix4(ap.group.matrixWorld);
      v.state = 'driving'; v.siren = true; v.target = p; v.face = new THREE.Vector3(...[0, 0, pts[i % 3][1]]).applyMatrix4(ap.group.matrixWorld); v.t0 = Math.min(v.t0, this.time);
    });
    this._say('Full emergency: fire engines moving to runway standby positions');
    this.audio && this.audio.radio();
  }
  clearScene() { this.reset(); this._say('Scene cleared'); }

  _say(t) { if (this.onMessage) this.onMessage(t); }

  _send(v, center) {
    v.state = 'driving'; v.siren = true; v.target = center.clone(); v.crewOut = false;
  }
  _landPointNear(center, dist, prefer) {
    for (let k = 0; k < 16; k++) {
      const a = (prefer ?? Math.random() * Math.PI * 2) + (k ? (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.4 : 0);
      const x = center.x + Math.sin(a) * dist, z = center.z - Math.cos(a) * dist;
      if (!this._isWater(x, z)) return new THREE.Vector3(x, 0, z);
    }
    return new THREE.Vector3(center.x + dist, 0, center.z);
  }
  _waterPointNear(center, dist) {
    for (let k = 0; k < 24; k++) {
      const a = Math.random() * Math.PI * 2;
      const x = center.x + Math.sin(a) * dist, z = center.z - Math.cos(a) * dist;
      if (this._isWater(x, z)) return new THREE.Vector3(x, 0, z);
    }
    return null;
  }
  _spawnNear(center, kind) {
    let p;
    if (kind === 'boat') { p = this._waterPointNear(center, 900) || this._waterPointNear(center, 400); if (!p) return; }
    else p = this._landPointNear(center, 1300);
    const yaw = Math.atan2(-(center.x - p.x), -(center.z - p.z));
    const v = this._makeVehicle(kind, p, yaw, 'driving');
    v.siren = true; v.target = center.clone(); v.t0 = this.time;
  }
  _spawnFromTown(center, kind, i) {
    const fromTown = this.city.distanceTo(_v.set(center.x, 0, center.z)) < 14000 && !this._isWater(this.city.x, this.city.z);
    const base = fromTown ? this.city.clone() : this._landPointNear(center, 1500);
    const p = base.add(_v.set((Math.random() - 0.5) * 60, 0, (Math.random() - 0.5) * 60));
    if (fromTown) {
      // start on the edge of town toward the incident so they arrive in reasonable time
      const dir = _w.set(center.x - p.x, 0, center.z - p.z);
      const d = dir.length();
      if (d > 1700) p.addScaledVector(dir.normalize(), d - 1700 + i * 40);
    }
    const yaw = Math.atan2(-(center.x - p.x), -(center.z - p.z));
    const v = this._makeVehicle(kind, p, yaw, 'driving');
    v.siren = true; v.target = center.clone(); v.t0 = this.time;
  }
  _spawnHeli(center) {
    const p = this._landPointNear(center, 2600);
    const yaw = Math.atan2(-(center.x - p.x), -(center.z - p.z));
    const v = this._makeVehicle('heli', p, yaw, 'driving');
    v.alt = 120;
    v.pos.y = this._ground(p.x, p.z) + v.alt;
    v.target = center.clone(); v.t0 = this.time; v.siren = false;
  }

  // assign parking slots around the incident (upwind for the fire engines)
  _layout() {
    const I = this.incident;
    if (!I) return;
    const C = I.center;
    const up = (this.world.wind.dirDeg * Math.PI) / 180; // compass bearing the wind comes from = upwind side
    const slot = (bearing, dist) => {
      let p = new THREE.Vector3(C.x + Math.sin(bearing) * dist, 0, C.z - Math.cos(bearing) * dist);
      if (this._isWater(p.x, p.z)) p = this._landPointNear(C, dist, bearing);
      return p;
    };
    let nf = 0, na = 0, np = 0;
    for (const v of this.vehicles) {
      if (v.state === 'parked' || v.state === 'returning') continue;
      let b, d;
      if (v.kind === 'fire') { b = up + (nf % 2 ? 1 : -1) * (0.45 + Math.floor(nf / 2) * 0.5); d = 34 + (nf % 2) * 4; nf++; }
      else if (v.kind === 'ladder') { b = up; d = 30; }
      else if (v.kind === 'ambulance') { b = up + 1.3 + na * 0.18; d = 105 + na * 4; na++; }
      else if (v.kind === 'police') { b = up + (np % 2 ? 2.6 : -1.9); d = 150; np++; }
      else if (v.kind === 'heli') { b = up - 1.35; d = 90; }
      else if (v.kind === 'boat') {
        const p = this._waterPointNear(C, 30 + Math.random() * 20) || C.clone();
        v.target = p; v.face = C.clone(); v.state = 'driving'; continue;
      }
      v.target = slot(b, d);
      v.face = C.clone();
      if (v.state !== 'driving' && v.state !== 'flying') v.state = 'driving';
    }
    I.muster = slot(up + 1.6, 125);
  }

  updateIncidentCenter(p) {
    if (!this.incident) return;
    if (this.incident.center.distanceTo(p) > 25) { this.incident.center.copy(p); this._layout(); }
  }

  // ---------------------------------------------------------------- evacuation
  evacuate(ac) {
    if (this._evacuated) return false;
    const fm = ac.fm, def = ac.def;
    const big = ac.big;
    if (fm.tel.gs > 1.5 || ac._inWater()) return false;
    this._evacuated = true;
    if (!this.incident) this.dispatchAll(ac.group.position, { big });
    const I = this.incident;
    const muster = I.muster || this._landPointNear(ac.group.position, 120);
    const exits = [];
    const F = def.model.fuselage;
    ac.model.root.updateWorldMatrix(true, false);
    const M = ac.model.root.matrixWorld;
    if (big) {
      const parts = fm.parts;
      const st = F.stations;
      const decks = F.windows ? (F.windows.rows || [F.windows.y]) : [0.4];
      for (const z of F.doors) for (const wy of decks) {
        const sec = F.sections.find((x) => z >= x.z0 && z < x.z1);
        const pid = sec ? sec.part : 'center';
        if (!parts[pid] || !parts[pid].attached) continue;
        // half-width of the fuselage at the door sill
        let hb = 2, hy = 0;
        for (let i = 1; i < st.length; i++) if (z <= st[i][0]) { const k = (z - st[i - 1][0]) / (st[i][0] - st[i - 1][0]); hb = st[i - 1][2] + (st[i][2] - st[i - 1][2]) * k; hy = st[i - 1][3] + (st[i][3] - st[i - 1][3]) * k; break; }
        const sillY = wy - 1.27;
        const ha = Math.max(0.5, Math.sqrt(Math.max(0, 1 - Math.pow((sillY - hy) / (hb * 1.05), 2))));
        for (const sx of [-1, 1]) {
          const a = new THREE.Vector3(sx * hb * ha * 0.98, sillY, z).applyMatrix4(M);
          const side = new THREE.Vector3(sx, 0, 0).transformDirection(M); side.y = 0; side.normalize();
          const b = a.clone().addScaledVector(side, Math.max(6.5, (a.y - this._ground(a.x, a.z)) * 1.6));
          b.y = this._ground(b.x, b.z) + 0.2;
          if (a.y - b.y < 0.5) b.y = a.y - 0.5;
          exits.push({ a, b });
        }
      }
    } else {
      const a = new THREE.Vector3(-0.9, -0.3, 0).applyMatrix4(M);
      exits.push({ a, b: a.clone().add(new THREE.Vector3(-1.5, 0, 0).transformDirection(M).multiplyScalar(2)), noSlide: true });
    }
    const alive = ac.occupants ? ac.occupants.alive : (big ? 90 : 2);
    if (!exits.length && alive > 0) {
      // no door left on the wreck: survivors climb out through the breaks
      const a = ac.group.position.clone(); a.y = Math.max(this._ground(a.x, a.z) + 0.3, a.y - 1);
      const side = new THREE.Vector3(1, 0, 0).transformDirection(M); side.y = 0; side.normalize();
      exits.push({ a, b: a.clone().addScaledVector(side, 6), noSlide: true });
    }
    if (!exits.length) return false;
    for (const e of exits) if (!e.noSlide) this._slide(e);
    // exactly the survivors walk off; nobody who died comes out
    const n = Math.max(0, Math.min(alive, this.crowd.max - this.crowd.list.length));
    if (ac.occupants) ac.occupants.evacuate(n);
    for (let i = 0; i < n; i++) {
      const e = exits[i % exits.length];
      const delay = 2.6 + Math.floor(i / exits.length) * (big ? 1.1 : 1.5) + Math.random() * 0.3;
      const p = this.crowd.add({
        role: 'pax', x: e.a.x, y: e.a.y, z: e.a.z, yaw: 0, phase: Math.random() * 6, pose: 'sit', visible: false,
        torso: pick(CLOTHES), legs: pick(['#1f2a44', '#333', '#5a4a3a', '#2a3a5a', '#6a6a6a']), skin: pick(SKIN), hat: null,
        t0: this.time + delay, exit: e, stage: 'wait', slideT: 0, speed: 2.6 + Math.random() * 1.4,
        dest: muster.clone().add(new THREE.Vector3((Math.random() - 0.5) * 40, 0, (Math.random() - 0.5) * 40)), track: [], lastRec: -1,
      });
      if (!p) break;
    }
    this._say(big ? 'Evacuate! Slides deployed.' : 'Occupants are climbing out');
    this.audio && this.audio.evacuate();
    return true;
  }

  // ---------------------------------------------------------------- water evacuation
  // Ditched: the slide-rafts inflate at the doors, the survivors climb in and
  // sit down, and the rafts drift clear of the aircraft while boats come out.
  evacuateWater(ac) {
    if (this._evacuated) return false;
    const fm = ac.fm, def = ac.def, big = ac.big;
    if (!ac._inWater() || fm.tel.gs > 4) return false;
    this._evacuated = true;
    if (!this.incident) this.dispatchAll(ac.group.position, { big });
    ac.sync();
    ac.model.root.updateWorldMatrix(true, false);
    const M = ac.model.root.matrixWorld;
    const wl = this._waterLevel(ac.group.position);
    const F = def.model.fuselage, st = F.stations;
    const R = st.reduce((m, q) => Math.max(m, q[2]), 0);
    const doors = [];
    const sideOf = (sx) => { const v = new THREE.Vector3(sx, 0, 0).transformDirection(M); v.y = 0; return v.normalize(); };
    if (big && F.doors) {
      const deck = F.windows ? ((F.windows.rows || [F.windows.y])[0]) : 0.4;
      for (const z of F.doors) {
        const sec = F.sections.find((x) => z >= x.z0 && z < x.z1);
        if (sec && fm.parts[sec.part] && !fm.parts[sec.part].attached) continue;
        for (const sx of [-1, 1]) {
          const a = new THREE.Vector3(sx * R * 0.95, deck - 1.27, z).applyMatrix4(M);
          if (a.y < wl - 0.4) continue; // that door is under water
          doors.push({ a, side: sideOf(sx) });
        }
      }
    }
    if (!doors.length) {
      // small aircraft (or no usable door): out over the side
      for (const sx of [-1, 1]) doors.push({ a: new THREE.Vector3(sx * R, R * 0.2, 0).applyMatrix4(M), side: sideOf(sx) });
    }
    const alive = ac.occupants ? ac.occupants.alive : (big ? 90 : 2);
    const n = Math.max(0, Math.min(alive, this.crowd.max - this.crowd.list.length));
    if (ac.occupants) ac.occupants.evacuate(n);
    if (!n) return true;
    // no more rafts than needed, and no raft for fewer than a handful
    const use = Math.max(1, Math.min(doors.length, Math.ceil(n / 6)));
    const chosen = [];
    for (let i = 0; i < use; i++) chosen.push(doors[use === 1 ? 0 : Math.round((i * (doors.length - 1)) / (use - 1))]);
    // a raft holds up to ~55; the rest wait standing on the wings, as on the Hudson
    const raftCap = big ? 55 : 8;
    const wingSpots = this._wingSpots(ac, R);
    let onWing = Math.max(0, Math.min(wingSpots.length, n - use * raftCap));
    const per = Math.ceil((n - onWing) / use);
    const rafts = chosen.map((d, i) => this._raft(d.a, d.side, per, wl, this.time + 0.5 + i * 0.15));
    this._wingAc = ac;
    for (let i = 0; i < onWing; i++) {
      const spot = wingSpots[i];
      const p = this.crowd.add({
        role: 'pax', x: 0, y: 0, z: 0, yaw: 0, phase: Math.random() * 6, pose: 'walk', visible: false,
        torso: pick(CLOTHES), legs: pick(['#1f2a44', '#333', '#5a4a3a', '#2a3a5a', '#6a6a6a']), skin: pick(SKIN), hat: null,
        t0: this.time + 3 + i * 0.35 + Math.random() * 0.3, stage: 'wing', spot, walkT: 0, wave: Math.random() < 0.3, track: [], lastRec: -1,
      });
      if (!p) { onWing = i; break; }
    }
    for (let i = 0; i < n - onWing; i++) {
      const r = rafts[i % use], seat = Math.floor(i / use);
      const delay = 2.4 + seat * (big ? 0.9 : 1.4) + Math.random() * 0.3;
      const p = this.crowd.add({
        role: 'pax', x: r.door.x, y: r.door.y, z: r.door.z, yaw: 0, phase: Math.random() * 6, pose: 'sit', visible: false,
        torso: pick(CLOTHES), legs: pick(['#1f2a44', '#333', '#5a4a3a', '#2a3a5a', '#6a6a6a']), skin: pick(SKIN), hat: null,
        t0: this.time + delay, raft: r, seat: r.seats[seat % r.seats.length], stage: 'board', hopT: 0, track: [], lastRec: -1,
      });
      if (!p) break;
    }
    this._say(big ? 'Evacuate! Slide-rafts deployed.' : 'Occupants are climbing out onto the water');
    this.audio && this.audio.evacuate();
    return true;
  }

  // places to stand on top of the wings (design frame), filled from the root outward
  _wingSpots(ac, R) {
    const fm = ac.fm, spots = [];
    for (const w of ac.def.model.wings) {
      for (const sx of [-1, 1]) {
        const L = sx < 0 ? 'L' : 'R';
        if (!fm.parts['wing' + L + 'I'] || !fm.parts['wing' + L + 'I'].attached) continue;
        const st = w.stations, semi = st[st.length - 1][0];
        for (let span = R + 1.2; span < semi * 0.62; span += 0.85) {
          let i = 1; while (i < st.length - 1 && span > st[i][0]) i++;
          const k = (span - st[i - 1][0]) / (st[i][0] - st[i - 1][0]);
          const zle = st[i - 1][1] + (st[i][1] - st[i - 1][1]) * k, ch = st[i - 1][2] + (st[i][2] - st[i - 1][2]) * k;
          const T = w.thick, th = Array.isArray(T) ? T[i - 1] + (T[i] - T[i - 1]) * k : (T || 0.1);
          const y = (w.y0 || 0) + span * Math.tan(w.dihedral || 0) + th * ch * 0.5;
          for (const f of [0.3, 0.55]) if (ch > 1.6) spots.push({ p: new THREE.Vector3(sx * span, y, zle + ch * f), sx, d: span });
        }
      }
      break; // main wing only
    }
    spots.sort((a, b) => a.d - b.d);
    return spots;
  }
  // an inflatable raft beside a door: yellow tubes, grey floor, seats in rows
  _raft(door, side, cap, wl, t0) {
    const cols = Math.max(2, Math.ceil(Math.sqrt(cap * 1.6))), rows = Math.max(2, Math.ceil(cap / cols));
    const W = rows * 0.62 + 1.3, L = cols * 0.62 + 1.3; // across x (away from the aircraft), along z
    const g = new THREE.Group();
    const tube = new THREE.MeshStandardMaterial({ color: 0xf2a51b, roughness: 0.6 });
    const floor = new THREE.MeshStandardMaterial({ color: 0x4d4f52, roughness: 0.8 });
    const r = 0.3;
    const fl = new THREE.Mesh(new THREE.BoxGeometry(W - 0.2, 0.12, L - 0.2), floor); fl.position.y = 0.02; g.add(fl);
    for (const [len, x, z, rot] of [[L, -W / 2 + r, 0, 0], [L, W / 2 - r, 0, 0], [W, 0, -L / 2 + r, 1], [W, 0, L / 2 - r, 1]]) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len - 2 * r, 12), tube);
      if (rot) m.rotation.z = Math.PI / 2; else m.rotation.x = Math.PI / 2;
      m.position.set(x, r * 0.8, z); g.add(m);
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const c = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), tube); c.position.set(sx * (W / 2 - r), r * 0.8, sz * (L / 2 - r)); g.add(c); }
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    const yaw = Math.atan2(-side.z, side.x); // local +x points away from the aircraft
    const pos = door.clone().addScaledVector(side, W / 2 + 0.8);
    pos.y = wl;
    g.position.copy(pos); g.rotation.y = yaw; g.scale.setScalar(0.01); g.visible = false;
    this.scene.add(g);
    const seats = [];
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) seats.push([(i - (rows - 1) / 2) * 0.62, (j - (cols - 1) / 2) * 0.62]);
    // fill from the middle outward so a part-full raft looks right
    seats.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
    const raft = { mesh: g, pos, yaw, side: side.clone(), wl, t0, door: door.clone(), seats, ph: Math.random() * 6, drift: 0, cap };
    this.rafts.push(raft);
    return raft;
  }
  _raftPoint(r, sx, sz, h, out) {
    const c = Math.cos(r.yaw), s = Math.sin(r.yaw);
    return out.set(r.pos.x + sx * c + sz * s, r.pos.y + h, r.pos.z - sx * s + sz * c);
  }
  _updateRafts(dt) {
    for (const r of this.rafts) {
      const k = clamp((this.time - r.t0) / 1.5, 0, 1);
      r.mesh.visible = this.time >= r.t0;
      r.mesh.scale.set(1, Math.max(0.01, k), Math.max(0.05, k));
      r.mesh.scale.x = Math.max(0.05, k);
      // once everyone is in (about), paddle clear of the aircraft for a while
      if (this.time - r.t0 > 4 + r.cap * 1.1 && r.drift < 40) { const d = Math.min(dt * 0.6, 40 - r.drift); r.drift += d; r.pos.addScaledVector(r.side, d); }
      r.pos.y = r.wl + 0.05 + Math.sin(this.time * 1.3 + r.ph) * 0.07;
      r.mesh.position.copy(r.pos);
      r.mesh.rotation.set(Math.sin(this.time * 1.1 + r.ph) * 0.03, r.yaw, Math.sin(this.time * 0.9 + r.ph * 2) * 0.03);
    }
  }

  _slide(e) {
    const L = e.a.distanceTo(e.b);
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0xf2c21b, roughness: 0.55 });
    const bed = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.12, L), mat);
    g.add(bed);
    for (const sx of [-0.9, 0.9]) { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, L, 10).rotateX(Math.PI / 2), mat); r.position.set(sx, 0.15, 0); g.add(r); }
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    g.position.copy(e.a).add(e.b).multiplyScalar(0.5);
    g.lookAt(e.b);
    g.scale.set(1, 1, 0.01);
    g.visible = false;
    this.scene.add(g);
    this.slides.push({ mesh: g, t0: this.time + 0.4, e });
  }

  // ---------------------------------------------------------------- crews
  _crew(v) {
    const I = this.incident;
    if (!I) return;
    const role = v.kind === 'fire' || v.kind === 'ladder' ? 'fire' : v.kind === 'police' ? 'police' : 'medic';
    const n = SPEC[v.kind].crew;
    const R = ROLE[role];
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1;
      const r = _v.set(side * (SPEC[v.kind].wid / 2 + 0.6), 0, -1.5 + i).applyAxisAngle(new THREE.Vector3(0, 1, 0), v.yaw);
      const x = v.pos.x + r.x, z = v.pos.z + r.z;
      let dest, task = 'stand';
      if (role === 'fire' && i < 2) { task = 'hose'; dest = null; }
      else if (role === 'fire') dest = this._around(I.center, 20 + Math.random() * 8);
      else if (role === 'police') dest = this._around(I.center, 150 + Math.random() * 20);
      else dest = (I.muster || I.center).clone().add(new THREE.Vector3((Math.random() - 0.5) * 20, 0, (Math.random() - 0.5) * 20));
      this.crowd.add({
        role, x, y: this._ground(x, z), z, yaw: v.yaw, phase: Math.random() * 6, pose: 'idle', visible: true,
        torso: R.torso, legs: R.legs, skin: pick(SKIN), hat: R.hat, t0: this.time, task, dest, speed: role === 'fire' ? 3.0 : 2.2, stage: 'go', track: [], lastRec: -1,
      });
    }
  }
  _around(c, r) { const a = Math.random() * Math.PI * 2; return new THREE.Vector3(c.x + Math.sin(a) * r, 0, c.z + Math.cos(a) * r); }

  // ---------------------------------------------------------------- update
  update(dt, ctx) {
    this.time = ctx.time;
    const ac = ctx.ac;
    // automatic responses
    if (ac) {
      const fm = ac.fm, t = fm.tel;
      // only fires at the aircraft itself count (not burning cars, parked jets or targets elsewhere)
      const near = (ac.def.size || 20) * 1.2 + 40;
      const anyFire = this.fx.emitters.some((e) => e.kind === 'fire' && e.lastPos && e.lastPos.distanceTo(fm.pos) < near);
      const lost = Object.values(fm.parts).some((p) => !p.attached);
      const inWater = fm.flood > 0.01;
      if (this.autoDispatch && !this.incident) {
        if (fm.destroyed || (t.onGround && t.gs < 4 && (anyFire || lost || fm.engines.some((e) => e.fire))) || inWater) {
          this._pendingDispatch = (this._pendingDispatch || 0) + dt;
          if (this._pendingDispatch > 1.5) this.dispatchAll(ac.group.position, { big: ac.big });
        } else if (!t.onGround && (fm.engines.some((e) => e.fire || e.failed) || fm.mal.gearJam || fm.mal.hydraulics) && ac.group.position.distanceTo(this.stationWorld) < 16000) this.standby();
      }
      if (this.incident && t.gs < 2) this.updateIncidentCenter(ac.group.position);
      if (this.autoEvacuate && !this._evacuated && t.onGround && t.gs < 0.8 && !inWater && Math.abs(t.bank) < 40 && Math.abs(t.pitch) < 20 && (fm.destroyed || anyFire || lost || this.incident)) {
        this._evacWait = (this._evacWait || 0) + dt;
        if (this._evacWait > 2.5) this.evacuate(ac);
      }
      // ditched and floating: into the rafts
      if (this.autoEvacuate && !this._evacuated && ac._inWater() && t.gs < 3 && !fm.destroyed) {
        this._evacWaitW = (this._evacWaitW || 0) + dt;
        if (this._evacWaitW > 4) this.evacuateWater(ac);
      }
      if (this._standby && !this.incident && t.onGround && t.gs < 8) this.dispatchAll(ac.group.position, { big: ac.big });
    }
    // fires the crews can see
    this._fires = this.fx.emitters.filter((e) => e.kind === 'fire' && e.lastPos && e.intensity > 0.04 && !e.out);
    for (const v of this.vehicles) this._updateVehicle(v, dt);
    this._updateRafts(dt);
    for (const p of this.crowd.list) this._updatePerson(p, dt);
    for (const s of this.slides) {
      const k = clamp((this.time - s.t0) / 2.5, 0, 1);
      s.mesh.visible = this.time >= s.t0;
      s.mesh.scale.set(1, 0.3 + 0.7 * k, Math.max(0.01, k));
    }
    this.crowd.draw();
  }

  _updateVehicle(v, dt) {
    const spec = SPEC[v.kind];
    if (v.kind === 'heli') return this._updateHeli(v, dt);
    if (v.state === 'driving' && v.target) {
      const to = _v.set(v.target.x - v.pos.x, 0, v.target.z - v.pos.z);
      const d = to.length();
      const want = Math.atan2(-to.x, -to.z);
      let diff = angDiff(v.yaw, want);
      // keep clear of the wreck and of each other
      if (this.incident && d > 8) {
        const c = this.incident.center;
        const dc = Math.hypot(c.x - v.pos.x, c.z - v.pos.z);
        if (dc < 22) { const away = Math.atan2(-(v.pos.x - c.x), -(v.pos.z - c.z)); diff = angDiff(v.yaw, away) * 0.5 + diff * 0.5; }
      }
      let slow = 1;
      const f = fwdOf(v.yaw, _w);
      for (const o of this.vehicles) {
        if (o === v || o.kind === 'heli') continue;
        const dx = o.pos.x - v.pos.x, dz = o.pos.z - v.pos.z, dd = Math.hypot(dx, dz);
        if (dd < 12 && (dx * f.x + dz * f.z) > 0) { slow = Math.min(slow, dd < 6 ? 0.1 : 0.4); diff += 0.25; }
      }
      const turn = (0.35 + Math.min(0.5, v.speed * 0.03)) * dt;
      v.yaw += clamp(diff, -turn, turn);
      const tgt = Math.min(spec.vmax, d * 0.45 + 1) * (Math.abs(diff) > 1.1 ? 0.35 : 1) * slow;
      v.speed += clamp(tgt - v.speed, -7 * dt, spec.accel * dt);
      fwdOf(v.yaw, f);
      const nx = v.pos.x + f.x * v.speed * dt, nz = v.pos.z + f.z * v.speed * dt;
      const water = this._isWater(nx + f.x * 4, nz + f.z * 4);
      if ((water && v.kind !== 'boat') || (!water && v.kind === 'boat' && !this._isWater(nx, nz))) { v.speed = 0; v.state = 'arrived'; }
      else { v.pos.x = nx; v.pos.z = nz; }
      if (d < 3 || (v.speed < 0.2 && d < 10)) { v.state = 'arrived'; v.speed = 0; }
    } else if (v.state === 'arrived') {
      v.speed = Math.max(0, v.speed - 6 * dt);
      if (v.face) { const want = Math.atan2(-(v.face.x - v.pos.x), -(v.face.z - v.pos.z)); v.yaw += clamp(angDiff(v.yaw, want), -0.4 * dt, 0.4 * dt); }
      if (!v.crewOut && this.incident && !this._standbyOnly(v)) { v.crewOut = true; this._crew(v); }
      v.siren = false;
    }
    v.wheel += (v.speed * dt) / 0.6;
    // water cannon
    v.spray = false;
    if ((v.kind === 'fire' || v.kind === 'ladder') && v.state === 'arrived' && this._fires.length) {
      const nz = v.V.nozzle;
      let best = null, bd = 110;
      for (const e of this._fires) { const d = Math.hypot(e.lastPos.x - v.pos.x, e.lastPos.z - v.pos.z); if (d < bd) { bd = d; best = e; } }
      if (!best && v.speed < 0.5) {
        // nothing in reach: move up to the nearest fire
        let near = null, nd = 700;
        for (const e of this._fires) { const d = Math.hypot(e.lastPos.x - v.pos.x, e.lastPos.z - v.pos.z); if (d < nd) { nd = d; near = e; } }
        if (near) {
          const k = this.vehicles.indexOf(v);
          const a = Math.atan2(v.pos.x - near.lastPos.x, v.pos.z - near.lastPos.z) + ((k % 3) - 1) * 0.55;
          const p = new THREE.Vector3(near.lastPos.x + Math.sin(a) * 32, 0, near.lastPos.z + Math.cos(a) * 32);
          if (!this._isWater(p.x, p.z)) { v.target = p; v.face = near.lastPos.clone(); v.state = 'driving'; }
        }
      }
      if (best) {
        v.spray = true;
        const rel = Math.atan2(-(best.lastPos.x - v.pos.x), -(best.lastPos.z - v.pos.z));
        if (v.kind === 'fire') {
          v.turretYaw += clamp(angDiff(v.turretYaw, angDiff(v.yaw, rel)), -1.2 * dt, 1.2 * dt);
          v.turretPitch = 0.18 + Math.min(0.35, bd / 260);
        } else if (v.V.ladder) {
          v.V.ladder.rotation.x = Math.min(0.75, v.V.ladder.rotation.x + dt * 0.15);
        }
        this._syncVehicle(v, dt);
        nz.updateWorldMatrix(true, false);
        const P = nz.getWorldPosition(new THREE.Vector3());
        this._jet(P, best.lastPos, dt, v.kind === 'fire' ? 95 : 70, 36);
        best.intensity -= dt * (v.kind === 'fire' ? 0.045 : 0.03);
        best.hit = this.time;
        this._douse(best);
      }
    }
    if (v.kind === 'boat') v.pos.y = this._waterLevel(v.pos) + Math.sin(this.time * 1.7 + v.t0) * 0.12 - 0.35;
    else v.pos.y = this._ground(v.pos.x, v.pos.z);
    this._syncVehicle(v, dt);
  }
  _standbyOnly() { return !this.incident; }
  _waterLevel(p) { return this.world.terrain.fn.waterLevel(p.x, p.z); }

  _updateHeli(v, dt) {
    const I = this.incident;
    const target = v.target || (I && I.center);
    if (!target) return;
    const land = I && !I.water;
    const to = _v.set(target.x - v.pos.x, 0, target.z - v.pos.z);
    const d = to.length();
    const gh = this._ground(v.pos.x, v.pos.z);
    const wl = this._isWater(v.pos.x, v.pos.z) ? this._waterLevel(v.pos) : -1e9;
    const floor = Math.max(gh, wl);
    if (v.state === 'driving' || v.state === 'flying') {
      v.state = 'flying';
      const want = Math.atan2(-to.x, -to.z);
      const diff = angDiff(v.yaw, want);
      v.yaw += clamp(diff, -0.5 * dt, 0.5 * dt);
      const tgt = Math.min(SPEC.heli.vmax, d * 0.3);
      v.speed += clamp(tgt - v.speed, -5 * dt, 4 * dt);
      const f = fwdOf(v.yaw, _w);
      v.pos.x += f.x * v.speed * dt; v.pos.z += f.z * v.speed * dt;
      const altT = d > 300 ? 90 : land ? 25 : 15;
      v.alt += clamp(altT - v.alt, -4 * dt, 6 * dt);
      v.pitch = -clamp(v.speed / SPEC.heli.vmax * 0.18, -0.1, 0.18) * (tgt > v.speed ? 1.3 : 0.6);
      v.roll = -diff * 0.4;
      if (d < 6 && v.speed < 3) v.state = land ? 'landing' : 'hover';
    } else if (v.state === 'landing') {
      v.alt = Math.max(0, v.alt - 3.5 * dt);
      v.pitch *= 0.95; v.roll *= 0.95;
      if (v.alt <= 0.01) { v.state = 'landed'; this._crew(v); }
    } else if (v.state === 'hover') {
      v.alt += (15 - v.alt) * dt; v.pitch *= 0.95; v.roll = Math.sin(this.time * 0.7) * 0.03;
      v.yaw += 0.05 * dt;
    }
    v.pos.y = floor + v.alt;
    // rotor wash
    if (v.alt < 22 && v.state !== 'landed' || (v.state === 'landed' && this.time % 1 < 0.5)) {
      const k = 1 - v.alt / 22;
      const n = Math.random() < k ? 2 : 0;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, r = 3 + Math.random() * 6;
        const c = wl > gh ? [0.92, 0.95, 0.98] : [0.55, 0.5, 0.42];
        this.fx.smokePuff(v.pos.x + Math.cos(a) * r, floor + 0.5, v.pos.z + Math.sin(a) * r, Math.cos(a) * 9, 0.8, Math.sin(a) * 9, 2.5, 3, 2.5, c, 0.4);
      }
    }
    this._syncVehicle(v, dt);
  }

  // arc of water droplets from P to target T
  _jet(P, T, dt, rate, v0) {
    const tx = T.x - P.x, tz = T.z - P.z, ty = T.y + 1.2 - P.y;
    const dx = Math.max(0.5, Math.hypot(tx, tz));
    const g = 9.81;
    const disc = v0 ** 4 - g * (g * dx * dx + 2 * ty * v0 * v0);
    const th = disc > 0 ? Math.atan((v0 * v0 - Math.sqrt(disc)) / (g * dx)) : Math.PI / 4;
    const hx = tx / dx, hz = tz / dx;
    const vh = v0 * Math.cos(th), vy = v0 * Math.sin(th);
    const life = dx / Math.max(1, vh) + 0.35;
    const n = Math.ceil(rate * dt * this.fx.q + Math.random());
    for (let i = 0; i < n; i++) {
      const j = 1 + (Math.random() - 0.5) * 0.06;
      this.fx.smoke.add({
        x: P.x, y: P.y, z: P.z, vx: hx * vh * j + (Math.random() - 0.5) * 0.8, vy: vy * j + (Math.random() - 0.5) * 0.8, vz: hz * vh * j + (Math.random() - 0.5) * 0.8,
        s0: 0.35, s1: 2.4, life: life * (0.9 + Math.random() * 0.2), c0: [0.9, 0.94, 1, 0.75], c1: [0.95, 0.97, 1, 0.15], drag: 0.02, grav: 9.81, heat: 0.6,
      });
    }
    // steam and spray where the water lands
    if (Math.random() < dt * 8) this.fx.smokePuff(T.x + (Math.random() - 0.5) * 3, T.y + 1, T.z + (Math.random() - 0.5) * 3, 0, 2.5, 0, 2.5, 4, 3 + Math.random() * 3, [0.92, 0.93, 0.95], 0.5);
  }
  _douse(e) {
    if (e.intensity > 0.05) return;
    e.out = true;
    e.intensity = 0;
    const i = this.fx.emitters.indexOf(e);
    if (i >= 0) this.fx.emitters.splice(i, 1);
    // nearby black smoke turns to white steam and dies away
    for (const s of this.fx.emitters) {
      if (s.kind !== 'smoke' || !s.lastPos) continue;
      if (s.lastPos.distanceTo(e.lastPos) < 10) { s.color = [0.75, 0.76, 0.78]; s.alpha = 0.45; s.duration = s.age + 20; }
    }
    this._say('Fire knocked down');
  }

  _updatePerson(p, dt) {
    if (this.time < p.t0) { p.visible = false; return; }
    p.visible = true;
    const I = this.incident;
    if (p.role === 'pax') {
      if (p.stage === 'wing' || p.stage === 'onwing') {
        // out of the overwing exit and along the wing, standing (some waving)
        const ac = this._wingAc;
        if (!ac) return;
        const M = ac.model.root.matrixWorld;
        const to = _w.copy(p.spot.p).applyMatrix4(M);
        if (p.stage === 'wing') {
          if (p.walkT === 0) { const from = new THREE.Vector3(p.spot.sx * 1.5, p.spot.p.y + 0.3, p.spot.p.z).applyMatrix4(M); p.fx = from.x; p.fy = from.y; p.fz = from.z; }
          p.walkT += dt / 2.2;
          const k = Math.min(1, p.walkT);
          p.x = p.fx + (to.x - p.fx) * k; p.y = p.fy + (to.y - p.fy) * k; p.z = p.fz + (to.z - p.fz) * k;
          p.yaw = Math.atan2(-(to.x - p.fx), -(to.z - p.fz));
          p.pose = 'walk'; p.phase += dt * 6;
          if (k >= 1) { p.stage = 'onwing'; p.pose = p.wave ? 'wave' : 'idle'; }
          return;
        }
        p.x = to.x; p.y = to.y; p.z = to.z;
        if (p.pose === 'wave') p.phase += dt * 3;
        return;
      }
      if (p.stage === 'board' || p.stage === 'raft') {
        const r = p.raft;
        const seat = this._raftPoint(r, p.seat[0], p.seat[1], 0.3, _v);
        p.pose = 'sit';
        p.yaw = Math.atan2(p.seat[0] * Math.cos(r.yaw) + p.seat[1] * Math.sin(r.yaw), -p.seat[0] * Math.sin(r.yaw) + p.seat[1] * Math.cos(r.yaw));
        if (p.stage === 'board') {
          // a short hop from the door sill down into the raft
          p.hopT += dt / 1.1;
          const k = Math.min(1, p.hopT);
          p.x = r.door.x + (seat.x - r.door.x) * k; p.z = r.door.z + (seat.z - r.door.z) * k;
          p.y = r.door.y + (seat.y - r.door.y) * k + Math.sin(k * Math.PI) * 0.6;
          if (k >= 1) p.stage = 'raft';
          return;
        }
        p.x = seat.x; p.y = seat.y; p.z = seat.z;
        return;
      }
      if (p.stage === 'wait') { p.stage = p.exit.noSlide ? 'run' : 'slide'; p.slideT = 0; }
      if (p.stage === 'slide') {
        p.slideT += dt / 1.5;
        const k = Math.min(1, p.slideT);
        p.x = p.exit.a.x + (p.exit.b.x - p.exit.a.x) * k; p.y = p.exit.a.y + (p.exit.b.y - p.exit.a.y) * k + 0.15; p.z = p.exit.a.z + (p.exit.b.z - p.exit.a.z) * k;
        p.yaw = Math.atan2(-(p.exit.b.x - p.exit.a.x), -(p.exit.b.z - p.exit.a.z));
        p.pose = 'sit';
        if (k >= 1) p.stage = 'run';
        return;
      }
      if (p.stage === 'run') { if (this._walk(p, p.dest, dt)) { p.stage = 'safe'; p.pose = Math.random() < 0.15 ? 'wave' : 'idle'; } return; }
      if (p.pose === 'wave') p.phase += dt * 3;
      return;
    }
    if (p.task === 'hose') {
      // pick a fire and stand off it
      let best = null, bd = 160;
      for (const e of this._fires) { const d = Math.hypot(e.lastPos.x - p.x, e.lastPos.z - p.z); if (d < bd) { bd = d; best = e; } }
      if (!best) { p.pose = 'idle'; if (I && !p.dest) p.dest = this._around(I.center, 22); if (p.dest) this._walk(p, p.dest, dt); return; }
      const want = 13;
      if (bd > want + 1.5) {
        const dir = _v.set(best.lastPos.x - p.x, 0, best.lastPos.z - p.z).normalize();
        this._walk(p, new THREE.Vector3(best.lastPos.x - dir.x * want, 0, best.lastPos.z - dir.z * want), dt);
      } else {
        p.pose = 'spray';
        p.yaw = Math.atan2(-(best.lastPos.x - p.x), -(best.lastPos.z - p.z));
        const f = fwdOf(p.yaw, _w);
        this._jet(new THREE.Vector3(p.x + f.x * 0.7, p.y + 1.25, p.z + f.z * 0.7), best.lastPos, dt, 22, 17);
        best.intensity -= dt * 0.015;
        this._douse(best);
      }
      return;
    }
    if (p.dest) { if (this._walk(p, p.dest, dt)) { p.dest = null; p.pose = 'idle'; if (I) p.yaw = Math.atan2(-(I.center.x - p.x), -(I.center.z - p.z)); } }
  }
  _walk(p, dest, dt) {
    const dx = dest.x - p.x, dz = dest.z - p.z, d = Math.hypot(dx, dz);
    if (d < 0.6) { p.pose = 'idle'; return true; }
    const want = Math.atan2(-dx, -dz);
    p.yaw += clamp(angDiff(p.yaw, want), -5 * dt, 5 * dt);
    const s = Math.min(p.speed, d * 2);
    p.x += (dx / d) * s * dt; p.z += (dz / d) * s * dt;
    p.y = this._ground(p.x, p.z);
    p.phase += s * dt * 3.4;
    p.pose = 'walk';
    return false;
  }

  _syncVehicle(v, dt) {
    const V = v.V, g = v.group, sp = SPEC[v.kind];
    if (v.kind !== 'heli' && v.kind !== 'boat') {
      // follow the ground slope
      const f = fwdOf(v.yaw, _v), r = _w.set(-f.z, 0, f.x);
      const hf = this._ground(v.pos.x + f.x * sp.len * 0.4, v.pos.z + f.z * sp.len * 0.4), hb = this._ground(v.pos.x - f.x * sp.len * 0.4, v.pos.z - f.z * sp.len * 0.4);
      const hr = this._ground(v.pos.x + r.x * sp.wid * 0.5, v.pos.z + r.z * sp.wid * 0.5), hl = this._ground(v.pos.x - r.x * sp.wid * 0.5, v.pos.z - r.z * sp.wid * 0.5);
      v.pitch = Math.atan2(hf - hb, sp.len * 0.8);
      v.roll = Math.atan2(hl - hr, sp.wid);
    }
    g.position.copy(v.pos);
    g.rotation.set(v.pitch, v.yaw, v.roll, 'YXZ');
    for (const w of V.wheels) w.rotation.x = -v.wheel;
    if (V.turret) { V.turret.rotation.y = v.turretYaw; V.turretPitch.rotation.x = v.turretPitch; }
    if (V.rotor) { const spin = v.state === 'landed' ? 14 : 26; V.rotor.rotation.y += spin * dt; V.tailRotor.rotation.x += spin * 3 * dt; }
    const flash = v.siren || v.state === 'arrived' || v.state === 'landed' || v.state === 'flying' || v.state === 'hover';
    const t = this.time * 7 + v.t0;
    V.blue.forEach((s, i) => { const o = flash && v.state !== 'parked' ? ((Math.floor(t + i * 0.5) % 2) ? 1 : 0.05) : 0; s.material.opacity = o; s.visible = o > 0.01; });
    for (const h of V.head) { h.material.opacity = v.state === 'parked' ? 0 : 0.9; h.visible = v.state !== 'parked'; }
    if (V.spot) V.spot.intensity = this._night > 0.4 ? 3000 : 0;
  }
  setNight(n) { this._night = n; }

  // ---------------------------------------------------------------- audio info
  audioInfo(cam) {
    const out = { fire: Infinity, amb: Infinity, police: Infinity, heli: Infinity, spray: Infinity, truck: Infinity, fireV: 0, ambV: 0, polV: 0 };
    for (const v of this.vehicles) {
      if (v.state === 'parked') continue;
      const d = cam.distanceTo(v.group.position);
      const rel = v.speed * (fwdOf(v.yaw, _v).dot(_w.copy(cam).sub(v.group.position).normalize()));
      if (v.kind === 'heli') out.heli = Math.min(out.heli, d);
      else if (v.siren) {
        if ((v.kind === 'fire' || v.kind === 'ladder') && d < out.fire) { out.fire = d; out.fireV = rel; }
        if (v.kind === 'ambulance' && d < out.amb) { out.amb = d; out.ambV = rel; }
        if (v.kind === 'police' && d < out.police) { out.police = d; out.polV = rel; }
      }
      if (v.spray) out.spray = Math.min(out.spray, d);
      if (v.kind !== 'heli' && v.state !== 'parked') out.truck = Math.min(out.truck, d);
    }
    for (const p of this.crowd.list) if (p.pose === 'spray') out.spray = Math.min(out.spray, cam.distanceTo(_v.set(p.x, p.y, p.z)));
    out.scene = this.incident ? cam.distanceTo(this.incident.center) : Infinity;
    return out;
  }

  // ---------------------------------------------------------------- replay
  record(t) {
    for (const v of this.vehicles) {
      if (t - v.lastRec < 0.1) continue;
      v.lastRec = t;
      v.track.push(t, v.pos.x, v.pos.y, v.pos.z, v.yaw, v.pitch, v.roll, v.spray ? 1 : 0, v.turretYaw, v.turretPitch, v.wheel, v.V.ladder ? v.V.ladder.rotation.x : 0, POSE.indexOf(v.state === 'parked' ? 'idle' : 'walk'));
    }
    for (const p of this.crowd.list) {
      if (t < p.t0 || t - p.lastRec < 0.1) continue;
      p.lastRec = t;
      p.track.push(t, p.x, p.y, p.z, p.yaw, POSE.indexOf(p.pose), p.phase);
    }
    this._recSlides = true;
  }
  _sample(T, stride, t) {
    const n = T.length / stride;
    if (!n) return null;
    let lo = 0, hi = n - 1;
    if (t <= T[0]) return [0, 0, 0];
    if (t >= T[hi * stride]) return [hi * stride, hi * stride, 0];
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m * stride] <= t) lo = m; else hi = m; }
    const a = lo * stride, b = hi * stride;
    return [a, b, (t - T[a]) / Math.max(1e-6, T[b] - T[a])];
  }
  applyReplay(t, playing, dt) {
    const L = (x, y, k) => x + (y - x) * k;
    for (const v of this.vehicles) {
      const T = v.track;
      const s = this._sample(T, 13, t);
      if (!s || (t < T[0] && !v.home)) { v.group.visible = !!v.home; continue; }
      v.group.visible = true;
      const [a, b, k] = s;
      v.group.position.set(L(T[a + 1], T[b + 1], k), L(T[a + 2], T[b + 2], k), L(T[a + 3], T[b + 3], k));
      v.group.rotation.set(L(T[a + 5], T[b + 5], k), T[a + 4] + angDiff(T[a + 4], T[b + 4]) * k, L(T[a + 6], T[b + 6], k), 'YXZ');
      if (v.V.turret) { v.V.turret.rotation.y = T[a + 8]; v.V.turretPitch.rotation.x = T[a + 9]; }
      for (const w of v.V.wheels) w.rotation.x = -L(T[a + 10], T[b + 10], k);
      if (v.V.ladder) v.V.ladder.rotation.x = T[a + 11];
      if (v.V.rotor) { v.V.rotor.rotation.y += 20 * dt; v.V.tailRotor.rotation.x += 60 * dt; }
      if (playing && T[a + 7] && v.V.nozzle && this._fires.length) {
        v.V.nozzle.updateWorldMatrix(true, false);
        const P = v.V.nozzle.getWorldPosition(new THREE.Vector3());
        let best = null, bd = 120;
        for (const e of this._fires) { const d = e.lastPos.distanceTo(P); if (d < bd) { bd = d; best = e; } }
        if (best) this._jet(P, best.lastPos, dt, 60, 36);
      }
    }
    for (const p of this.crowd.list) {
      const T = p.track;
      if (!T.length || t < T[0]) { p.visible = false; continue; }
      p.visible = true;
      const [a, b, k] = this._sample(T, 7, t);
      p.x = L(T[a + 1], T[b + 1], k); p.y = L(T[a + 2], T[b + 2], k); p.z = L(T[a + 3], T[b + 3], k);
      p.yaw = T[a + 4] + angDiff(T[a + 4], T[b + 4]) * k; p.pose = POSE[T[a + 5]] || 'idle'; p.phase = L(T[a + 6], T[b + 6], k);
    }
    for (const s of this.slides) {
      const kk = clamp((t - s.t0) / 2.5, 0, 1);
      s.mesh.visible = t >= s.t0;
      s.mesh.scale.set(1, 0.3 + 0.7 * kk, Math.max(0.01, kk));
    }
    this.crowd.draw();
  }
  // after a replay, put people back where the live simulation has them
  restoreLive() {
    for (const p of this.crowd.list) {
      const T = p.track;
      if (T.length) { const a = T.length - 7; p.x = T[a + 1]; p.y = T[a + 2]; p.z = T[a + 3]; p.yaw = T[a + 4]; }
    }
    for (const v of this.vehicles) { v.group.visible = true; this._syncVehicle(v, 0); }
  }

  dispose() {
    for (const v of this.vehicles) this.scene.remove(v.group);
    for (const s of this.slides) this.scene.remove(s.mesh);
    for (const r of this.rafts) this.scene.remove(r.mesh);
    this.crowd.dispose(this.scene);
  }
}

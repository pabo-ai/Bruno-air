// Besiege-style breakup: aircraft parts are cut into many small physics
// fragments taken from the real (painted, deformed) skin, plus loose cabin
// contents (seats, luggage, panels). Every fragment keeps a motion track so
// replays can rebuild the breakup exactly.
import * as THREE from 'three';
import { RigidBody, solveContacts } from '../physics/rigidbody.js';

const _g = { h: 0, nx: 0, ny: 1, nz: 0, surface: 'grass', wl: 0 };
const _P = new THREE.Vector3(), _v = new THREE.Vector3(), _w = new THREE.Vector3();
let NEXT = 1;

class Fragment extends RigidBody {
  constructor(mesh, mass, box, t0) {
    const s = box.getSize(new THREE.Vector3());
    const I = new THREE.Vector3(s.y * s.y + s.z * s.z, s.x * s.x + s.z * s.z, s.x * s.x + s.y * s.y).multiplyScalar(mass / 12);
    I.set(Math.max(I.x, mass * 0.02), Math.max(I.y, mass * 0.02), Math.max(I.z, mass * 0.02));
    super(mass, I);
    this.id = NEXT++;
    this.mesh = mesh;
    this.t0 = t0;
    this.track = [];
    this.asleep = false;
    this.rest = 0;
    this.radius = s.length() / 2;
    this.area = Math.max(0.05, (s.x * s.y + s.y * s.z + s.x * s.z) / 3);
    const a = box.min, b = box.max;
    this.probes = [];
    for (const x of [a.x, b.x]) for (const y of [a.y, b.y]) for (const z of [a.z, b.z]) this.probes.push(new THREE.Vector3(x, y, z));
    this._lastRec = -1;
  }
}

export class Fragments {
  constructor(scene, quality) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'fragments';
    scene.add(this.group);
    this.max = { low: 120, medium: 260, high: 480, ultra: 800 }[quality] || 300;
    this.list = [];
    this.matCache = new Map();
    this._acc = 0;
    this._seat = null;
  }
  get count() { return this.list.length; }

  _mat(m) {
    if (Array.isArray(m)) m = m[0];
    let c = this.matCache.get(m.uuid);
    if (!c) { c = m.clone(); c.side = THREE.DoubleSide; this.matCache.set(m.uuid, c); }
    return c;
  }

  // make room by removing the oldest sleeping fragments
  _budget(n) {
    let over = this.list.length + n - this.max;
    if (over <= 0) return;
    for (let i = 0; i < this.list.length && over > 0; i++) {
      const f = this.list[i];
      if (!f.asleep) continue;
      this.group.remove(f.mesh); if (!f.shared) f.mesh.geometry.dispose();
      this.list.splice(i, 1); i--; over--;
    }
  }

  // Cut meshes into pieces. opts: {cell, maxPieces, velAt(p,out), center, spread, t, density}
  shatter(meshes, opts) {
    const tris = [];
    const pA = new THREE.Vector3(), pB = new THREE.Vector3(), pC = new THREE.Vector3();
    const nm = new THREE.Matrix3();
    for (const mesh of meshes) {
      if (!mesh.isMesh || !mesh.visible || !mesh.geometry || !mesh.geometry.attributes.position) continue;
      if (mesh.userData.noShatter) continue;
      const only = opts.only ? opts.only.get(mesh) : null;
      if (opts.only && !only) continue;
      let vis = true;
      mesh.traverseAncestors((a) => { if (!a.visible) vis = false; });
      if (!vis) continue;
      mesh.updateWorldMatrix(true, false);
      nm.getNormalMatrix(mesh.matrixWorld);
      const g = mesh.geometry, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, C = g.attributes.color;
      const idx = g.index ? g.index.array : null;
      const nt = idx ? idx.length / 3 : P.count / 3;
      const mat = this._mat(mesh.material);
      for (let t0 = 0; t0 < (only ? only.length : nt); t0++) {
        const t = only ? only[t0] : t0;
        const i0 = idx ? idx[t * 3] : t * 3, i1 = idx ? idx[t * 3 + 1] : t * 3 + 1, i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
        pA.fromBufferAttribute(P, i0).applyMatrix4(mesh.matrixWorld);
        pB.fromBufferAttribute(P, i1).applyMatrix4(mesh.matrixWorld);
        pC.fromBufferAttribute(P, i2).applyMatrix4(mesh.matrixWorld);
        const area = _v.subVectors(pB, pA).cross(_w.subVectors(pC, pA)).length() * 0.5;
        if (!(area >= 1e-6) || !isFinite(area)) continue;
        const tri = { p: [pA.clone(), pB.clone(), pC.clone()], area, mat, c: pA.clone().add(pB).add(pC).divideScalar(3) };
        if (N) tri.n = [i0, i1, i2].map((i) => new THREE.Vector3().fromBufferAttribute(N, i).applyMatrix3(nm).normalize());
        if (U) tri.uv = [i0, i1, i2].map((i) => [U.getX(i), U.getY(i)]);
        if (C) tri.col = [i0, i1, i2].map((i) => [C.getX(i), C.getY(i), C.getZ(i)]);
        tris.push(tri);
      }
    }
    if (!tris.length) return [];
    const allowed = Math.max(opts.minPieces || 4, Math.min(opts.maxPieces || 80, Math.floor(this.max * 1.5) - this.list.length));
    this._budget(Math.min(allowed, 60));
    // bucket by a jittered grid; grow the cell until the piece count fits the budget
    let cell = opts.cell || 1.5;
    let buckets;
    const jitter = (tri, s) => Math.sin(tri.c.x * 12.9898 + tri.c.z * 78.233 + tri.c.y * 37.7) * 0.35 * s;
    for (let tries = 0; tries < 8; tries++) {
      buckets = new Map();
      for (const tri of tris) {
        const j = jitter(tri, cell);
        const key = Math.floor((tri.c.x + j) / cell) + ',' + Math.floor((tri.c.y - j) / cell) + ',' + Math.floor((tri.c.z + j * 0.7) / cell) + '|' + tri.mat.uuid;
        let b = buckets.get(key);
        if (!b) buckets.set(key, (b = []));
        b.push(tri);
      }
      if (buckets.size <= allowed) break;
      cell *= 1.35;
    }
    const out = [];
    const center = opts.center || new THREE.Vector3();
    for (const list of buckets.values()) {
      let A = 0;
      const c = new THREE.Vector3();
      for (const t of list) { c.addScaledVector(t.c, t.area); A += t.area; }
      if (A < 0.002) continue;
      c.divideScalar(A);
      if (!isFinite(c.x + c.y + c.z)) continue;
      const n = list.length * 3;
      const pos = new Float32Array(n * 3);
      const nor = list[0].n ? new Float32Array(n * 3) : null;
      const uv = list[0].uv ? new Float32Array(n * 2) : null;
      const col = list[0].col ? new Float32Array(n * 3) : null;
      let k = 0;
      for (const t of list) for (let v = 0; v < 3; v++, k++) {
        pos[k * 3] = t.p[v].x - c.x; pos[k * 3 + 1] = t.p[v].y - c.y; pos[k * 3 + 2] = t.p[v].z - c.z;
        if (nor) { const nn = t.n[v]; nor[k * 3] = nn.x; nor[k * 3 + 1] = nn.y; nor[k * 3 + 2] = nn.z; }
        if (uv) { uv[k * 2] = t.uv[v][0]; uv[k * 2 + 1] = t.uv[v][1]; }
        if (col) { const d = 0.75 + Math.random() * 0.25; col[k * 3] = t.col[v][0] * d; col[k * 3 + 1] = t.col[v][1] * d; col[k * 3 + 2] = t.col[v][2] * d; }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      if (nor) g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); else g.computeVertexNormals();
      if (uv) g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.computeBoundingBox(); g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, list[0].mat);
      mesh.castShadow = A > 0.6;
      mesh.receiveShadow = true;
      const mass = Math.max(2, A * (opts.density || 14));
      const f = new Fragment(mesh, mass, g.boundingBox, opts.t || 0);
      f.pos.copy(c);
      opts.velAt(c, f.vel);
      // scatter away from the impact, with some lift
      const dir = _v.subVectors(c, center);
      const dl = dir.length() || 1;
      dir.divideScalar(dl);
      const sp = (opts.spread || 6) * (0.4 + Math.random() * 0.9);
      f.vel.addScaledVector(dir, sp).add(_w.set((Math.random() - 0.5) * sp, Math.random() * sp * 0.7, (Math.random() - 0.5) * sp));
      f.w.set((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9);
      mesh.position.copy(f.pos);
      this.group.add(mesh);
      this.list.push(f);
      f.track.push(f.t0, f.pos.x, f.pos.y, f.pos.z, 0, 0, 0, 1);
      out.push(f);
    }
    return out;
  }

  // loose cabin contents: seats, luggage and panels
  spill(center, axis, length, velAt, t, count) {
    if (!this._seat) {
      const pan = new THREE.BoxGeometry(0.5, 0.12, 0.5).translate(0, 0.45, 0);
      const back = new THREE.BoxGeometry(0.5, 0.7, 0.1).translate(0, 0.8, 0.22);
      const legs = new THREE.BoxGeometry(0.42, 0.4, 0.06).translate(0, 0.2, 0);
      const merge = (gs) => {
        const pos = [], nor = [];
        for (const gg of gs) { const n = gg.toNonIndexed(); pos.push(...n.attributes.position.array); nor.push(...n.attributes.normal.array); }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        return g;
      };
      this._seat = merge([pan, back, legs]);
      this._seatMat = new THREE.MeshStandardMaterial({ color: 0x23407a, roughness: 0.9 });
      this._bagMats = [0x2b2b2b, 0x7a1f1f, 0x1f3f6a, 0x5a4a2a, 0x2f5a3a, 0x8a8a8a, 0xb07020].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, metalness: 0.1 }));
      this._panelMat = new THREE.MeshStandardMaterial({ color: 0xd8d8d4, roughness: 0.7, side: THREE.DoubleSide });
    }
    const n = Math.min(count, Math.max(0, this.max - this.list.length + 20));
    this._budget(n);
    for (let i = 0; i < n; i++) {
      const r = Math.random();
      let geo, mat, mass;
      if (r < 0.5) { geo = this._seat; mat = this._seatMat; mass = 14; }
      else if (r < 0.85) {
        const sx = 0.35 + Math.random() * 0.4, sy = 0.25 + Math.random() * 0.3, sz = 0.5 + Math.random() * 0.3;
        geo = new THREE.BoxGeometry(sx, sy, sz); mat = this._bagMats[Math.floor(Math.random() * this._bagMats.length)]; mass = 12;
      } else { geo = new THREE.BoxGeometry(1.2 + Math.random(), 0.04, 0.5 + Math.random() * 0.5); mat = this._panelMat; mass = 4; }
      if (!geo.boundingBox) geo.computeBoundingBox();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      const f = new Fragment(mesh, mass, geo.boundingBox, t);
      f.shared = geo === this._seat;
      f.pos.copy(center).addScaledVector(axis, (Math.random() - 0.5) * length).add(_v.set((Math.random() - 0.5) * 2.5, (Math.random() - 0.3) * 1.5, (Math.random() - 0.5) * 2.5));
      velAt(f.pos, f.vel);
      f.vel.add(_v.set((Math.random() - 0.5) * 8, Math.random() * 6, (Math.random() - 0.5) * 8));
      f.w.set((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6);
      f.q.setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
      mesh.position.copy(f.pos); mesh.quaternion.copy(f.q);
      this.group.add(mesh);
      this.list.push(f);
      f.track.push(t, f.pos.x, f.pos.y, f.pos.z, f.q.x, f.q.y, f.q.z, f.q.w);
    }
  }

  // concrete slabs and blocks from a collapsing building
  rubble(center, w, h, d, count, t) {
    if (!this._concrete) this._concrete = [0x8f8c85, 0x7d7a73, 0xa39f96, 0x6e6b65].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 }));
    const n = Math.min(count, Math.max(0, this.max - this.list.length + 10));
    this._budget(n);
    for (let i = 0; i < n; i++) {
      const sx = 1 + Math.random() * Math.min(5, w * 0.25), sy = 0.4 + Math.random() * 1.2, sz = 1 + Math.random() * Math.min(5, d * 0.25);
      const geo = new THREE.BoxGeometry(sx, sy, sz);
      geo.computeBoundingBox();
      const mesh = new THREE.Mesh(geo, this._concrete[i % 4]);
      mesh.castShadow = true; mesh.receiveShadow = true;
      const f = new Fragment(mesh, sx * sy * sz * 1800, geo.boundingBox, t);
      f.pos.set(center.x + (Math.random() - 0.5) * w, center.y + (Math.random() - 0.3) * h * 0.4, center.z + (Math.random() - 0.5) * d);
      const out = _v.set(f.pos.x - center.x, 0, f.pos.z - center.z);
      const l = out.length() || 1;
      f.vel.set((out.x / l) * (3 + Math.random() * 6), Math.random() * 3, (out.z / l) * (3 + Math.random() * 6));
      f.w.set((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3);
      f.q.setFromEuler(new THREE.Euler(Math.random(), Math.random() * 6, Math.random()));
      mesh.position.copy(f.pos); mesh.quaternion.copy(f.q);
      this.group.add(mesh);
      this.list.push(f);
      f.track.push(t, f.pos.x, f.pos.y, f.pos.z, f.q.x, f.q.y, f.q.z, f.q.w);
    }
  }

  // a detached wheel: sphere collider so it rolls, bounces and wobbles away
  wheel(obj, radius, pos, q, vel, axisW, t) {
    this._budget(1);
    const mass = 60 + radius * radius * 900;
    const box = new THREE.Box3(new THREE.Vector3(-radius, -radius, -radius), new THREE.Vector3(radius, radius, radius));
    const f = new Fragment(obj, mass, box, t);
    f.sphere = radius;
    f.shared = true;
    f.pos.copy(pos); f.q.copy(q); f.vel.copy(vel);
    // spin about the axle to match the ground speed
    const v = vel.length();
    f.toBodyDir(axisW, f.w).multiplyScalar(-v / radius * 0.9);
    f.w.add(_w.set((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2));
    obj.position.copy(pos); obj.quaternion.copy(q);
    this.group.add(obj);
    this.list.push(f);
    f.track.push(t, pos.x, pos.y, pos.z, q.x, q.y, q.z, q.w);
    return f;
  }

  step(dt, env) {
    this._acc += dt;
    if (this._acc < 1 / 60) return;
    const h = this._acc;
    this._acc = 0;
    for (const f of this.list) {
      if (f.asleep) continue;
      f.clearForces();
      f.force.y -= f.mass * 9.81;
      // quadratic drag: thin panels flutter down
      const sp = f.vel.length();
      if (sp > 0.1) f.force.addScaledVector(f.vel, -0.5 * 1.2 * f.area * 1.1 * sp);
      f.torque.addScaledVector(f.w, -0.02 * f.mass * f.radius);
      env.ground(f.pos.x, f.pos.z, _g);
      const top = Math.max(_g.h, _g.surface === 'water' ? _g.wl : -1e9);
      let contacts = null, wet = false;
      if (f.sphere && f.pos.y - top < f.sphere + 1) {
        contacts = [];
        env.ground(f.pos.x, f.pos.z, _g);
        if (_g.surface === 'water' && f.pos.y < _g.wl) wet = true;
        else {
          const n = new THREE.Vector3(_g.nx, _g.ny, _g.nz);
          const pen = (_g.h - (f.pos.y - f.sphere)) * _g.ny;
          if (pen > 0) contacts.push({ r: f.toBodyDir(n.clone().multiplyScalar(-f.sphere), new THREE.Vector3()), n, pen, mu: 0.95, e: 0.35 });
        }
        // rolling resistance
        if (contacts.length) f.w.multiplyScalar(Math.max(0, 1 - h * 0.25));
      } else if (f.pos.y - top < f.radius + 1) {
        contacts = [];
        for (const r of f.probes) {
          f.toWorldPoint(r, _P);
          env.ground(_P.x, _P.z, _g);
          if (_g.surface === 'water' && _P.y < _g.wl) { wet = true; continue; }
          if (_P.y < _g.h) contacts.push({ r, n: new THREE.Vector3(_g.nx, _g.ny, _g.nz), pen: (_g.h - _P.y) * _g.ny, mu: 0.7, e: 0.22 });
        }
      }
      if (wet) {
        // light pieces bob on the surface, heavy ones sink slowly; the water
        // stops them quickly and never throws them back up
        f.force.y += f.mass * 9.81 * (f.mass < 30 ? 1.15 : 0.7);
        const v = f.vel.length();
        f.vel.multiplyScalar(Math.max(0, 1 - h * (2.5 + 0.12 * v)));
        if (f.vel.y > 0.5) f.vel.y = 0.5;
        f.w.multiplyScalar(Math.max(0, 1 - h * 4));
      }
      if (contacts && contacts.length) solveContacts(f, contacts, h, 3);
      f.integrate(h);
      const moving = f.vel.lengthSq() > 0.08 || f.w.lengthSq() > 0.15;
      if (!moving && ((contacts && contacts.length) || wet)) { f.rest += h; if (f.rest > 1.2) { f.asleep = true; f.vel.set(0, 0, 0); f.w.set(0, 0, 0); } }
      else f.rest = 0;
      if (f.pos.y < -60) f.asleep = true;
      f.mesh.position.copy(f.pos);
      f.mesh.quaternion.copy(f.q);
    }
  }

  // ~15 Hz samples while moving (replays)
  record(t) {
    for (const f of this.list) {
      if (f.asleep && f._lastRec >= 0 && f._sleptRec) continue;
      if (t - f._lastRec < 1 / 15) continue;
      f._lastRec = t;
      f._sleptRec = f.asleep;
      f.track.push(t, f.pos.x, f.pos.y, f.pos.z, f.q.x, f.q.y, f.q.z, f.q.w);
    }
  }
  applyReplay(t) {
    const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();
    for (const f of this.list) {
      const m = f.mesh, T = f.track;
      if (t < f.t0) { m.visible = false; continue; }
      m.visible = true;
      const n = T.length / 8;
      let lo = 0, hi = n - 1;
      if (t >= T[hi * 8]) lo = hi;
      else { while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (T[mid * 8] <= t) lo = mid; else hi = mid; } }
      const a = lo * 8, b = Math.min(n - 1, lo + 1) * 8;
      const k = b > a ? Math.min(1, Math.max(0, (t - T[a]) / Math.max(1e-6, T[b] - T[a]))) : 0;
      m.position.set(T[a + 1] + (T[b + 1] - T[a + 1]) * k, T[a + 2] + (T[b + 2] - T[a + 2]) * k, T[a + 3] + (T[b + 3] - T[a + 3]) * k);
      q1.set(T[a + 4], T[a + 5], T[a + 6], T[a + 7]); q2.set(T[b + 4], T[b + 5], T[b + 6], T[b + 7]);
      m.quaternion.copy(q1.slerp(q2, k));
    }
  }
  syncLive() { for (const f of this.list) { f.mesh.visible = true; f.mesh.position.copy(f.pos); f.mesh.quaternion.copy(f.q); } }
  clear() {
    for (const f of this.list) { this.group.remove(f.mesh); if (!f.shared) f.mesh.geometry.dispose(); }
    this.list.length = 0;
  }
}

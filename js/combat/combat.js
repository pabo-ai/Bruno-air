// Ballistics for the sandbox weapons: cannon and rifle rounds with tracers,
// anti-aircraft flak with proximity fuses, and guided missiles. Targets are
// simple spheres / upright cylinders registered by the world (base objects,
// drones, guards); the player's aircraft is tested separately.
import * as THREE from 'three';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _c = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1);
const _g = { h: 0, nx: 0, ny: 1, nz: 0, surface: 'grass', wl: 0 };

// closest distance between segment AB and point P (returns t in [0,1] via out)
function segPoint(A, B, P, out) {
  _d.subVectors(B, A);
  const L2 = _d.lengthSq() || 1e-9;
  let t = _c.subVectors(P, A).dot(_d) / L2;
  t = Math.max(0, Math.min(1, t));
  out.copy(A).addScaledVector(_d, t);
  return { t, dist: out.distanceTo(P) };
}

export class Combat {
  constructor(scene, quality) {
    this.scene = scene;
    this.bullets = [];
    this.missiles = [];
    this.targets = [];
    this.max = quality === 'low' ? 250 : 600;
    const geo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    this.tracers = new THREE.InstancedMesh(geo, mat, this.max);
    this.tracers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.tracers.frustumCulled = false;
    this.tracers.count = 0;
    this.tracers.setColorAt(0, new THREE.Color(1, 1, 1));
    scene.add(this.tracers);
    this._col = new THREE.Color();
    this.missileGeo = new THREE.CylinderGeometry(0.07, 0.07, 2.8, 8).rotateX(Math.PI / 2);
    this.missileMat = new THREE.MeshStandardMaterial({ color: 0xd9dcdf, roughness: 0.5, metalness: 0.3 });
    this.onKill = null; // (target) => {}
  }

  register(t) { t.alive = t.alive !== false; t.maxHp = t.hp; this.targets.push(t); return t; }
  unregister(t) { const i = this.targets.indexOf(t); if (i >= 0) this.targets.splice(i, 1); }

  // o: {owner, p, v (world velocity incl. launcher), dmg, life, tracer, color, gravity, flak, size}
  fire(o) {
    if (this.bullets.length >= this.max * 1.5) this.bullets.shift();
    const b = { p: o.p.clone(), v: o.v.clone(), owner: o.owner, dmg: o.dmg || 10, life: o.life || 3, tracer: o.tracer !== false, color: o.color || [1, 0.85, 0.45], gravity: o.gravity !== false, flak: !!o.flak, size: o.size || 1, age: 0 };
    this.bullets.push(b);
    return b;
  }

  // o (optional): {boost, thrust, burn, maxSpeed, radius, dmg, size, scale} for rockets other than the air-to-air missile
  launchMissile(p, v, dir, target, owner, fx, o = {}) {
    const mesh = new THREE.Mesh(this.missileGeo, this.missileMat);
    mesh.position.copy(p);
    if (o.scale) mesh.scale.setScalar(o.scale);
    this.scene.add(mesh);
    const m = { p: p.clone(), v: v.clone().addScaledVector(dir, o.boost ?? 25), dir: dir.clone().normalize(), target, owner, life: o.life || 14, age: 0, mesh, alive: true,
      thrust: o.thrust ?? 260, burn: o.burn ?? 3.2, maxSpeed: o.maxSpeed ?? 900, radius: o.radius ?? 22, dmg: o.dmg ?? 140, size: o.size ?? 1.1 };
    if (fx) {
      m.smoke = fx.addEmitter({ kind: 'smoke', getPos: (out) => { out.copy(m.p); return m.alive; }, rate: 45, intensity: 1, size: 0.7, color: [0.85, 0.85, 0.85], alpha: 0.55, grow: 6, duration: 16 });
      m.flame = fx.addEmitter({ kind: 'fire', getPos: (out) => { out.copy(m.p).addScaledVector(m.dir, -1.6); return m.alive && m.age < m.burn; }, rate: 50, intensity: 1, size: 0.35, duration: 4 });
    }
    this.missiles.push(m);
    return m;
  }

  // best target in front of an aircraft (for the missile seeker)
  pickTarget(pos, dir, maxRange = 7000, cone = 0.85) {
    let best = null, bs = -1;
    for (const t of this.targets) {
      if (!t.alive || !t.lockable) continue;
      _a.subVectors(t.pos, pos);
      const d = _a.length();
      if (d > maxRange || d < 60) continue;
      const c = _a.dot(dir) / d;
      if (c < cone) continue;
      const s = c * 2 - d / maxRange + (t.air ? 0.4 : 0);
      if (s > bs) { bs = s; best = t; }
    }
    return best;
  }

  _hitTargets(A, B, owner) {
    let best = null, bt = 2;
    for (const t of this.targets) {
      if (!t.alive || t.owner === owner) continue;
      if (Math.abs(t.pos.x - A.x) > 400 && Math.abs(t.pos.x - B.x) > 400) continue;
      if (t.h) {
        // upright cylinder (people, posts): test in the horizontal plane, then height
        const r = segPoint(_a.set(A.x, 0, A.z), _b.set(B.x, 0, B.z), _c.set(t.pos.x, 0, t.pos.z), new THREE.Vector3());
        if (r.dist > t.r) continue;
        const y = A.y + (B.y - A.y) * r.t;
        if (y < t.pos.y || y > t.pos.y + t.h) continue;
        if (r.t < bt) { bt = r.t; best = t; }
      } else {
        const out = new THREE.Vector3();
        const r = segPoint(A, B, t.pos, out);
        if (r.dist > t.r) continue;
        if (r.t < bt) { bt = r.t; best = t; }
      }
    }
    return best ? { t: best, k: bt } : null;
  }

  _aircraftHit(ac, A, B) {
    if (!ac) return null;
    const fm = ac.fm;
    const R = (ac.def.size || 20) * 0.3;
    const out = new THREE.Vector3();
    const r = segPoint(A, B, fm.pos, out);
    if (r.dist > R) return null;
    // nearest structural part to the closest approach point
    _a.copy(out).sub(fm.pos).applyQuaternion(_q.copy(fm.q).invert()).add(fm.cgOffset);
    let id = null, bd = 1e9;
    for (const pd of ac.def.parts) {
      const p = fm.parts[pd.id];
      if (!p || !p.attached) continue;
      const d = _a.distanceToSquared(_b.set(pd.c[0], pd.c[1], pd.c[2]));
      if (d < bd) { bd = d; id = pd.id; }
    }
    const partR = R * 0.55;
    if (!id || Math.sqrt(bd) > partR + r.dist * 0.5) return null;
    return { k: r.t, part: id, pDesign: _a.clone(), point: out };
  }

  damageAircraft(ac, part, pDesign, point, dir, dmg, ctx) {
    const fm = ac.fm;
    const rBody = pDesign.clone().sub(fm.cgOffset);
    fm.damagePart(part, dmg, rBody, dir.clone().negate(), 0, 0, 'metal', point);
    // bullet holes torn in the skin
    if (ac._tear && Math.random() < 0.6) ac._tear(part, pDesign, (ac.big ? 0.25 * ac.S : 0.12), ctx, fm.vel, 'bullet');
    ctx.fx.shards(point, fm.vel, 3, ac.shardColors);
    for (let i = 0; i < 6; i++) ctx.fx.spark(point.x, point.y, point.z, fm.vel.x + (Math.random() - 0.5) * 20, fm.vel.y + Math.random() * 10, fm.vel.z + (Math.random() - 0.5) * 20, 0.4);
  }

  _impactFx(p, v, surface, fx, size = 1) {
    if (surface === 'water') { fx.splash(p, 2 * size, 4, null); return; }
    const hard = surface === 'asphalt' || surface === 'concrete' || surface === 'rock' || surface === 'urban' || surface === 'metal';
    const n = hard ? 5 : 1;
    for (let i = 0; i < n * size; i++) fx.spark(p.x, p.y + 0.05, p.z, (Math.random() - 0.5) * 10, Math.random() * 8, (Math.random() - 0.5) * 10, 0.3 + Math.random() * 0.3);
    fx.smokePuff(p.x, p.y + 0.2, p.z, 0, 1.2, 0, 0.3 * size, 3 * size, 1.2, hard ? [0.55, 0.55, 0.52] : [0.45, 0.38, 0.27], 0.5);
  }

  explode(p, radius, dmg, owner, ctx, size = 1) {
    ctx.fx.explosion(p, size, null);
    if (ctx.world && ctx.world.alarm) ctx.world.alarm(p, 120 + radius * 4);
    ctx.audio && ctx.audio.gun('flak', ctx.listener ? ctx.listener.distanceTo(p) : 0);
    if (size > 0.6 && ctx.audio) ctx.audio.explosion(0.2 * size);
    for (const t of this.targets) {
      if (!t.alive) continue;
      const d = t.pos.distanceTo(p) - (t.r || 0);
      if (d < radius) this._damage(t, dmg * (1 - Math.max(0, d) / radius), p, _d.set(0, 1, 0), ctx);
    }
    if (ctx.ac && owner !== 'ac') {
      const fm = ctx.ac.fm;
      const d = fm.pos.distanceTo(p);
      if (d < radius + (ctx.ac.def.size || 20) * 0.25) {
        const hit = this._aircraftHit(ctx.ac, p, fm.pos);
        if (hit) this.damageAircraft(ctx.ac, hit.part, hit.pDesign, hit.point, _d.subVectors(fm.pos, p).normalize(), dmg * Math.max(0.2, 1 - d / (radius * 2)), ctx);
      }
    }
  }

  _damage(t, dmg, p, dir, ctx) {
    if (!t.alive) return;
    t.hp -= dmg;
    if (t.onHit) t.onHit(dmg, p, dir, ctx);
    if (t.hp <= 0 && t.alive) {
      t.alive = false;
      if (t.onKill) t.onKill(p, dir, ctx);
      if (this.onKill) this.onKill(t);
    }
  }

  step(dt, ctx) {
    const { env, fx } = ctx;
    // ---- bullets
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.age += dt;
      const A = b.p.clone();
      if (b.gravity) b.v.y -= 9.81 * dt;
      b.p.addScaledVector(b.v, dt);
      const B = b.p;
      let dead = b.age > b.life;
      // flak: proximity fuse near the aircraft
      if (b.flak && ctx.ac && !dead) {
        const out = new THREE.Vector3();
        const r = segPoint(A.clone(), B.clone(), ctx.ac.fm.pos, out);
        if (r.dist < 16 + (ctx.ac.def.size || 20) * 0.15) { this.explode(out, 14, b.dmg, b.owner, ctx, 0.35); dead = true; }
      }
      if (!dead) {
        const segA = A.clone();
        const tHit = this._hitTargets(segA, B, b.owner);
        const aHit = b.owner !== 'ac' ? this._aircraftHit(ctx.ac, segA, B) : null;
        if (aHit && (!tHit || aHit.k < tHit.k)) {
          this.damageAircraft(ctx.ac, aHit.part, aHit.pDesign, aHit.point, _d.copy(b.v).normalize(), b.dmg, ctx);
          ctx.audio && ctx.audio.gun('hit', ctx.listener ? ctx.listener.distanceTo(aHit.point) : 0);
          dead = true;
        } else if (tHit) {
          const hp = segA.clone().lerp(B, tHit.k);
          this._damage(tHit.t, b.dmg, hp, _d.copy(b.v).normalize(), ctx);
          this._impactFx(hp, b.v, tHit.t.surface || 'metal', fx, 0.7);
          dead = true;
        } else {
          // ground / water
          env.ground(B.x, B.z, _g);
          const top = _g.surface === 'water' ? _g.wl : _g.h;
          if (B.y <= top) {
            // walk back to the surface along the segment
            const h0 = A.y - top, h1 = B.y - top;
            const k = h0 / Math.max(1e-6, h0 - h1);
            const hp = A.clone().lerp(B, Math.max(0, Math.min(1, k)));
            hp.y = top;
            if (b.flak) this.explode(hp, 12, b.dmg, b.owner, ctx, 0.3);
            else this._impactFx(hp, b.v, _g.surface, fx, b.size);
            dead = true;
          } else if (B.y - top < 60) {
            const o = env.obstacle(B.x, B.y, B.z, {});
            if (o && o.kind !== 'tree') { this._impactFx(B, b.v, 'concrete', fx, b.size); dead = true; }
          }
        }
      }
      if (dead) this.bullets.splice(i, 1);
    }
    // ---- missiles
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      m.age += dt;
      const sp = m.v.length();
      // boost, then coast
      const thrust = m.age < m.burn ? m.thrust : 0;
      // proportional pursuit with lead
      if (m.target && m.target.alive && m.age > 0.25) {
        _b.copy(m.target.pos);
        if (m.target.vel) _b.addScaledVector(m.target.vel, Math.min(4, m.p.distanceTo(m.target.pos) / Math.max(200, sp)));
        _b.sub(m.p).normalize();
        const maxTurn = (35 * 9.81 / Math.max(80, sp)) * dt;
        const ang = m.dir.angleTo(_b);
        if (ang > 1e-4) {
          _c.crossVectors(m.dir, _b).normalize();
          m.dir.applyAxisAngle(_c, Math.min(ang, maxTurn));
        }
      }
      const newSp = Math.min(m.maxSpeed, sp + thrust * dt) * (1 - 0.02 * dt);
      m.v.copy(m.dir).multiplyScalar(newSp);
      if (!m.target || m.age > m.burn) m.v.y -= 9.81 * dt * 0.3;
      const A = m.p.clone();
      m.p.addScaledVector(m.v, dt);
      m.mesh.position.copy(m.p);
      m.mesh.quaternion.setFromUnitVectors(_z, _d.copy(m.dir).negate());
      let boom = m.age > m.life;
      if (m.target && m.target.alive && m.p.distanceTo(m.target.pos) < 9 + (m.target.r || 0)) boom = true;
      const th = this._hitTargets(A, m.p, m.owner);
      if (th) boom = true;
      env.ground(m.p.x, m.p.z, _g);
      if (m.p.y < (_g.surface === 'water' ? _g.wl : _g.h) + 0.5) boom = true;
      const o = !boom && env.obstacle(m.p.x, m.p.y, m.p.z, {});
      if (o && o.kind === 'building' && ctx.world) { ctx.world.destroyBuilding(o.ref, m.p.clone(), m.v.clone()); boom = true; }
      else if (o && o.kind !== 'tree') boom = true;
      if (boom) {
        this.explode(m.p.clone(), m.radius, m.dmg, m.owner, ctx, m.size);
        m.alive = false;
        this.scene.remove(m.mesh);
        this.missiles.splice(i, 1);
      }
    }
  }

  // draw tracer streaks (call every frame, also when paused)
  draw(camera) {
    let n = 0;
    for (const b of this.bullets) {
      if (!b.tracer || n >= this.max) continue;
      const sp = b.v.length();
      const L = Math.min(22, sp * 0.03) * b.size;
      const dcam = camera.position.distanceTo(b.p);
      const r = (0.045 + dcam * 0.0011) * b.size;
      _q.setFromUnitVectors(_z, _d.copy(b.v).normalize());
      _m.compose(_b.copy(b.p).addScaledVector(_d, -L * 0.5), _q, _s.set(r, r, L));
      this.tracers.setMatrixAt(n, _m);
      this.tracers.setColorAt(n, this._col.setRGB(b.color[0], b.color[1], b.color[2]));
      n++;
    }
    this.tracers.count = n;
    this.tracers.instanceMatrix.needsUpdate = true;
    if (this.tracers.instanceColor) this.tracers.instanceColor.needsUpdate = true;
  }

  clear() {
    this.bullets.length = 0;
    for (const m of this.missiles) { m.alive = false; this.scene.remove(m.mesh); }
    this.missiles.length = 0;
    this.tracers.count = 0;
  }
  resetTargets() { this.targets.length = 0; }
}

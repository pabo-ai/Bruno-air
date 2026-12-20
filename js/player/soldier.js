// On-foot player: third-person soldier who can walk, run and jump around the
// airfield, shoot a rifle or a pistol, and climb into aircraft.
import * as THREE from 'three';
import { clamp } from '../core/math.js';

const V3 = THREE.Vector3;
const _v = new V3(), _w = new V3(), _f = new V3(), _r = new V3();
const WEAPONS = {
  rifle: { name: 'RIFLE', auto: true, rate: 11, dmg: 30, speed: 720, mag: 30, reserve: 210, spread: 0.008, recoil: 0.006, reload: 2.1, sound: 'rifle' },
  pistol: { name: 'PISTOL', auto: false, rate: 6, dmg: 22, speed: 360, mag: 15, reserve: 90, spread: 0.012, recoil: 0.016, reload: 1.4, sound: 'pistol' },
  rocket: { name: 'ROCKET', auto: false, rate: 1, dmg: 450, speed: 60, mag: 1, reserve: 8, spread: 0.004, recoil: 0.04, reload: 2.6, sound: 'missile', rocket: true },
};
const ORDER = ['rifle', 'pistol', 'rocket'];

function makeSoldier() {
  const camo = new THREE.MeshStandardMaterial({ color: 0x4b5320, roughness: 0.85 });
  const camo2 = new THREE.MeshStandardMaterial({ color: 0x3b4218, roughness: 0.85 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xc68e6a, roughness: 0.8 });
  const black = new THREE.MeshStandardMaterial({ color: 0x1b1c1a, roughness: 0.55, metalness: 0.45 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2b, roughness: 0.7 });
  const g = new THREE.Group();
  const mk = (geo, mat, parent, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };
  const legs = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(s * 0.13, 0.9, 0); g.add(hip);
    mk(new THREE.BoxGeometry(0.2, 0.88, 0.24).translate(0, -0.44, 0), camo2, hip, 0, 0, 0);
    mk(new THREE.BoxGeometry(0.22, 0.12, 0.32).translate(0, -0.86, -0.04), black, hip, 0, 0, 0);
    legs.push(hip);
  }
  mk(new THREE.BoxGeometry(0.5, 0.64, 0.3), camo, g, 0, 1.22, 0);
  mk(new THREE.BoxGeometry(0.54, 0.4, 0.34), camo2, g, 0, 1.28, 0); // vest
  mk(new THREE.SphereGeometry(0.15, 12, 10), skin, g, 0, 1.68, 0);
  mk(new THREE.SphereGeometry(0.19, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), camo2, g, 0, 1.72, 0);
  const arms = new THREE.Group(); arms.position.set(0, 1.46, 0); g.add(arms);
  for (const s of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set(s * 0.32, 0, 0); arms.add(sh);
    const a = mk(new THREE.BoxGeometry(0.13, 0.6, 0.14).translate(0, -0.3, 0), camo, sh, 0, 0, 0);
    a.rotation.z = -s * 0.1;
    sh.rotation.x = -1.25; sh.rotation.y = s * 0.35;
  }
  // weapons held in front of the chest
  const rifle = new THREE.Group();
  mk(new THREE.BoxGeometry(0.07, 0.13, 0.55), black, rifle, 0, 0, -0.05);       // receiver
  mk(new THREE.CylinderGeometry(0.018, 0.018, 0.45, 8).rotateX(Math.PI / 2), black, rifle, 0, 0.03, -0.52); // barrel
  mk(new THREE.BoxGeometry(0.06, 0.07, 0.28), wood, rifle, 0, 0.0, -0.36);     // handguard
  mk(new THREE.BoxGeometry(0.06, 0.12, 0.3), wood, rifle, 0, -0.04, 0.36);     // stock
  const magz = mk(new THREE.BoxGeometry(0.05, 0.22, 0.08), black, rifle, 0, -0.16, -0.1); magz.rotation.x = 0.35; // curved mag
  mk(new THREE.BoxGeometry(0.04, 0.1, 0.05), black, rifle, 0, -0.1, 0.1);       // grip
  rifle.position.set(0.12, 1.32, -0.42);
  const pistol = new THREE.Group();
  mk(new THREE.BoxGeometry(0.035, 0.05, 0.2), black, pistol, 0, 0.04, -0.03);
  const pg = mk(new THREE.BoxGeometry(0.035, 0.12, 0.05), black, pistol, 0, -0.03, 0.04); pg.rotation.x = 0.25;
  pistol.position.set(0.05, 1.38, -0.55);
  // shoulder-fired rocket launcher: olive tube with grips and a sight
  const olive = new THREE.MeshStandardMaterial({ color: 0x4f5a2e, roughness: 0.7 });
  const rocket = new THREE.Group();
  mk(new THREE.CylinderGeometry(0.075, 0.075, 1.1, 12).rotateX(Math.PI / 2), olive, rocket, 0, 0, -0.05);
  mk(new THREE.CylinderGeometry(0.1, 0.075, 0.14, 12).rotateX(Math.PI / 2), black, rocket, 0, 0, -0.62);
  mk(new THREE.CylinderGeometry(0.09, 0.075, 0.1, 12).rotateX(Math.PI / 2), black, rocket, 0, 0, 0.52);
  mk(new THREE.BoxGeometry(0.04, 0.12, 0.05), black, rocket, 0, -0.12, -0.15);
  mk(new THREE.BoxGeometry(0.04, 0.12, 0.05), black, rocket, 0, -0.12, 0.12);
  mk(new THREE.BoxGeometry(0.05, 0.06, 0.08), black, rocket, -0.1, 0.06, -0.2);
  rocket.position.set(0.2, 1.62, -0.1);
  g.add(rifle, pistol, rocket);
  const flash = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
  flash.visible = false;
  g.add(flash);
  return { g, legs, arms, rifle, pistol, rocket, flash };
}

export class Soldier {
  constructor(scene, pos, yaw = 0) {
    this.scene = scene;
    this.m = makeSoldier();
    scene.add(this.m.g);
    this.pos = pos.clone();
    this.vel = new V3();
    this.yaw = yaw; this.pitch = 0;
    this.onGround = false;
    this.weapon = 'rifle';
    this.ammo = { rifle: { mag: 30, res: 210 }, pistol: { mag: 15, res: 90 }, rocket: { mag: 1, res: 8 } };
    this.reloadT = 0; this.cool = 0; this.flashT = 0;
    this.phase = 0; this.wasFiring = false;
    this.camPos = null;
    this.hint = '';
    this._setWeaponVisible();
  }
  get W() { return WEAPONS[this.weapon]; }
  get wp() { return this.m[this.weapon]; }
  _setWeaponVisible() { for (const w of ORDER) this.m[w].visible = this.weapon === w; }
  swap(audio) { this.select(ORDER[(ORDER.indexOf(this.weapon) + 1) % ORDER.length], audio); }
  select(w, audio) {
    if (this.weapon === w || !WEAPONS[w]) return;
    this.reloadT = 0;
    this.weapon = w; this._setWeaponVisible(); audio && audio.gun('click');
    const a = this.ammo[w];
    if (a.mag === 0 && a.res > 0) this.reload(audio);
  }
  reload(audio) {
    const a = this.ammo[this.weapon], W = this.W;
    if (this.reloadT > 0 || a.mag >= W.mag || a.res <= 0) return;
    this.reloadT = W.reload;
    audio && audio.gun('reload');
  }
  look(dx, dy) {
    this.yaw -= dx * 0.0042;
    this.pitch = clamp(this.pitch - dy * 0.0036, -1.25, 1.2);
  }

  // move: {f, r} in -1..1, run, jump; fire: held
  update(dt, ctl, ctx) {
    const { env, combat, audio, camera } = ctx;
    // ---- movement
    const speed = (ctl.run ? 6.2 : 3.4) * Math.min(1, Math.hypot(ctl.f, ctl.r));
    _f.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    _r.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    _v.set(0, 0, 0).addScaledVector(_f, ctl.f).addScaledVector(_r, ctl.r);
    if (_v.lengthSq() > 1e-6) _v.normalize().multiplyScalar(speed);
    const acc = this.onGround ? 14 : 3;
    this.vel.x += clamp(_v.x - this.vel.x, -acc * dt, acc * dt);
    this.vel.z += clamp(_v.z - this.vel.z, -acc * dt, acc * dt);
    if (ctl.jump && this.onGround) { this.vel.y = 5.2; this.onGround = false; }
    this.vel.y -= 9.81 * dt;
    this.pos.addScaledVector(this.vel, dt);
    // ---- collisions: buildings / walls (push out sideways), then the ground
    for (const hy of [0.4, 1.2]) {
      const o = env.obstacle(this.pos.x, this.pos.y + hy, this.pos.z, {});
      if (o && o.kind !== 'tree') {
        if (o.ny > 0.5 && o.pen < 0.8 && this.vel.y <= 0) { this.pos.y += o.pen; this.vel.y = 0; this.onGround = true; }
        else { this.pos.x += o.nx * (o.pen + 0.02); this.pos.z += o.nz * (o.pen + 0.02); }
      }
    }
    const gh = env.groundHeight(this.pos.x, this.pos.z);
    if (this.pos.y <= gh) { this.pos.y = gh; if (this.vel.y < 0) this.vel.y = 0; this.onGround = true; }
    else if (this.pos.y > gh + 0.05 && this.vel.y < -0.5) this.onGround = false;
    // ---- animation
    const hs = Math.hypot(this.vel.x, this.vel.z);
    this.phase += dt * hs * 2.2;
    const sw = this.onGround ? Math.sin(this.phase) * Math.min(0.8, hs * 0.18) : 0.4;
    this.m.legs[0].rotation.x = sw; this.m.legs[1].rotation.x = -sw;
    this.m.g.position.copy(this.pos);
    this.m.g.rotation.y = this.yaw;
    this.m.arms.rotation.x = clamp(-this.pitch * 0.6, -0.6, 0.6);
    this.wp.rotation.x = this.weapon === 'rocket' ? -this.pitch * 0.9 : this.m.arms.rotation.x;
    // ---- reload / fire
    const a = this.ammo[this.weapon], W = this.W;
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) { const need = W.mag - a.mag, take = Math.min(need, a.res); a.mag += take; a.res -= take; }
    }
    this.cool -= dt;
    const pull = ctl.fire && (W.auto || !this.wasFiring);
    this.wasFiring = ctl.fire;
    if (pull && this.cool <= 0 && this.reloadT <= 0) {
      if (a.mag <= 0) { audio && audio.gun('click'); this.cool = 0.25; if (a.res > 0) this.reload(audio); }
      else {
        a.mag--; this.cool = 1 / W.rate;
        this._shoot(camera, combat, env, audio, ctx);
        if (a.mag === 0 && a.res > 0) this.reload(audio);
      }
    }
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.m.flash.visible = false; }
  }

  muzzleWorld(out) {
    const wp = this.wp;
    wp.updateWorldMatrix(true, false);
    return out.set(0, this.weapon === 'rocket' ? 0 : 0.03, this.weapon === 'rifle' ? -0.75 : this.weapon === 'rocket' ? -0.75 : -0.15).applyMatrix4(wp.matrixWorld);
  }

  _shoot(camera, combat, env, audio, ctx) {
    const W = this.W;
    // aim where the crosshair points: first thing along the camera ray
    const o = camera.position.clone();
    const d = new V3(0, 0, -1).applyQuaternion(camera.quaternion);
    let far = 600;
    const hit = combat._hitTargets(o, o.clone().addScaledVector(d, far), 'foot');
    if (hit) far = Math.min(far, hit.k * 600);
    for (let s = 2; s < far; s += 2) {
      _w.copy(o).addScaledVector(d, s);
      if (_w.y < env.groundHeight(_w.x, _w.z)) { far = s; break; }
    }
    const aim = o.clone().addScaledVector(d, far);
    const muzzle = this.muzzleWorld(new V3());
    const moving = Math.hypot(this.vel.x, this.vel.z) > 0.5;
    const spread = W.spread * (moving ? 2 : 1) * (this.onGround ? 1 : 3);
    const dir = aim.sub(muzzle).normalize();
    dir.x += (Math.random() - 0.5) * spread; dir.y += (Math.random() - 0.5) * spread; dir.z += (Math.random() - 0.5) * spread;
    dir.normalize();
    if (W.rocket) {
      // slow unguided rocket: kicks out, then its motor burns for a second
      combat.launchMissile(muzzle, new V3(), dir, null, 'foot', ctx.fx, { boost: 55, thrust: 160, burn: 1.1, maxSpeed: 230, radius: 18, dmg: W.dmg, size: 1.3, life: 7, scale: 1.5 });
      // back-blast
      if (ctx.fx) { const bb = muzzle.clone().addScaledVector(dir, -1.6); for (let i = 0; i < 6; i++) ctx.fx.smokePuff(bb.x, bb.y, bb.z, -dir.x * 6 + (Math.random() - 0.5) * 2, 0.5, -dir.z * 6 + (Math.random() - 0.5) * 2, 0.8, 4, 2.5, [0.75, 0.74, 0.72], 0.6); }
    } else combat.fire({ owner: 'foot', p: muzzle, v: dir.multiplyScalar(W.speed), dmg: W.dmg, life: 2.5, tracer: this.weapon === 'rifle' ? Math.random() < 0.5 : false, color: [1, 0.8, 0.45], size: 0.45 });
    this.pitch = clamp(this.pitch + W.recoil, -1.25, 1.2);
    this.yaw += (Math.random() - 0.5) * W.recoil * 0.5;
    this.m.flash.position.copy(this.m.g.worldToLocal(muzzle.clone()));
    this.m.flash.visible = true; this.flashT = 0.05;
    ctx.fx && ctx.fx.spark(muzzle.x, muzzle.y, muzzle.z, dir.x * 0.02, 0.5, dir.z * 0.02, 0.08);
    audio && audio.gun(W.sound, 0);
    ctx.camera && ctx.camera.shake && ctx.camera.shake(this.weapon === 'rifle' ? 0.05 : this.weapon === 'rocket' ? 0.3 : 0.08);
  }

  // over-the-shoulder camera
  updateCamera(camera, env, dt) {
    const head = _v.copy(this.pos); head.y += 1.62;
    const back = new V3(Math.sin(this.yaw) * Math.cos(this.pitch), -Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
    const right = new V3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const want = head.clone().addScaledVector(back, 2.8).addScaledVector(right, 0.65).add(new V3(0, 0.25, 0));
    const gh = env.groundHeight(want.x, want.z) + 0.35;
    if (want.y < gh) want.y = gh;
    if (!this.camPos) this.camPos = want.clone();
    this.camPos.lerp(want, 1 - Math.exp(-dt * 18));
    camera.position.copy(this.camPos);
    const lookAt = head.clone().addScaledVector(back, -30).addScaledVector(right, 0.65);
    camera.lookAt(lookAt);
    if (Math.abs(camera.fov - 62) > 0.1) { camera.fov = 62; camera.updateProjectionMatrix(); }
  }

  dispose() { this.scene.remove(this.m.g); }
}

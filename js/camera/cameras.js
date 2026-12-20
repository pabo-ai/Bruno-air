// Camera rig: cockpit, chase, orbit/inspect, free-roam, tower flyby and an
// automatic cinematic director (used for replays).
import * as THREE from 'three';
import { clamp, lerp } from '../core/math.js';

export const CAMERA_MODES = ['chase', 'cockpit', 'orbit', 'tower', 'free', 'cinematic'];
export const CAMERA_LABELS = { foot: 'On foot', chase: 'Chase', cockpit: 'Cockpit', orbit: 'Orbit / inspect', tower: 'Flyby', free: 'Free camera', cinematic: 'Cinematic' };

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');

export class CameraRig {
  constructor(camera) {
    this.cam = camera;
    this.mode = 'chase';
    this.yaw = 0; this.pitch = 0.12; this.dist = 1; // orbit offsets (chase/orbit)
    this.headYaw = 0; this.headPitch = 0;
    this.free = { pos: new THREE.Vector3(), yaw: 0, pitch: 0, speed: 40 };
    this.tower = { pos: new THREE.Vector3(), t: 999 };
    this.shot = { kind: 'chase', t: 0, dur: 5, pos: new THREE.Vector3(), seed: 0 };
    this.smoothPos = new THREE.Vector3();
    this.smoothLook = new THREE.Vector3();
    this.prevPos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.shakeAmt = 0;
    this.fov = 62;
    this.zoom = 1;
    this.initialized = false;
  }
  setMode(m, target) {
    this.mode = m;
    if (m === 'free' && target) {
      this.free.pos.copy(this.cam.position);
      const d = _v.copy(target.pos).sub(this.cam.position).normalize();
      this.free.yaw = Math.atan2(-d.x, -d.z);
      this.free.pitch = Math.asin(clamp(d.y, -1, 1));
    }
    if (m === 'tower') this.tower.t = 999;
    if (m === 'cinematic') this.shot.t = 999;
    if (m === 'cockpit') { this.headYaw = 0; this.headPitch = 0; }
  }
  cycle(target) {
    const list = CAMERA_MODES.filter((m) => m !== 'cinematic');
    const i = list.indexOf(this.mode);
    this.setMode(list[(i + 1) % list.length], target);
  }
  shake(a) { this.shakeAmt = Math.min(3, this.shakeAmt + a); }
  drag(dx, dy) {
    if (this.mode === 'cockpit') { this.headYaw = clamp(this.headYaw - dx * 0.005, -2.6, 2.6); this.headPitch = clamp(this.headPitch - dy * 0.005, -1.0, 1.2); }
    else if (this.mode === 'free') { this.free.yaw -= dx * 0.004; this.free.pitch = clamp(this.free.pitch - dy * 0.004, -1.5, 1.5); }
    else { this.yaw -= dx * 0.006; this.pitch = clamp(this.pitch + dy * 0.005, -1.2, 1.45); }
  }
  wheel(d) {
    if (this.mode === 'free') this.free.speed = clamp(this.free.speed * (d > 0 ? 0.8 : 1.25), 2, 600);
    else if (this.mode === 'cockpit') this.zoom = clamp(this.zoom * (d > 0 ? 1.08 : 0.92), 0.4, 1.3);
    else this.dist = clamp(this.dist * (d > 0 ? 1.12 : 0.89), 0.25, 8);
  }
  resetView() { this.yaw = 0; this.pitch = 0.12; this.dist = 1; this.headYaw = 0; this.headPitch = 0; this.zoom = 1; }

  // target: {pos, q, vel, size, eyeWorld(out), groundAt(x,z), chase:{dist,height}, wingtipWorld(out, side), accel}
  update(dt, target, freeInput) {
    const cam = this.cam;
    const k = (r) => 1 - Math.exp(-r * dt);
    const size = target.size;
    let pos = _v, look = _v2;
    let fov = this.fov;
    const chaseD = target.chase.dist * this.dist, chaseH = target.chase.height * this.dist;
    switch (this.mode) {
      case 'cockpit': {
        target.eyeWorld(pos);
        // head bob from load factor
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(target.q);
        pos.addScaledVector(up, -clamp((target.nz - 1) * 0.025, -0.06, 0.08));
        _e.set(this.headPitch, this.headYaw, 0, 'YXZ');
        _q.setFromEuler(_e);
        cam.quaternion.copy(target.q).multiply(_q);
        cam.position.copy(pos);
        fov = 68 * this.zoom;
        this._finish(dt, fov, false, target);
        return;
      }
      case 'chase': {
        // follow behind the flight path, mostly ignoring roll
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(target.q);
        const vd = target.vel.lengthSq() > 25 ? target.vel.clone().normalize() : fwd;
        const dir = fwd.clone().lerp(vd, 0.5).normalize();
        const hd = Math.atan2(-dir.x, -dir.z) + this.yaw;
        const pt = Math.asin(clamp(dir.y, -1, 1)) * 0.6 - this.pitch;
        const back = new THREE.Vector3(Math.sin(hd) * Math.cos(pt), -Math.sin(pt), Math.cos(hd) * Math.cos(pt));
        pos.copy(target.pos).addScaledVector(back, chaseD).add(new THREE.Vector3(0, chaseH * 0.4, 0));
        look.copy(target.pos).addScaledVector(fwd, size * 0.3);
        if (!this.initialized) { this.smoothPos.copy(pos); this.initialized = true; }
        // stiff enough to keep up with a 250 m/s jet
        this.smoothPos.lerp(pos, k(9));
        this.smoothPos.add(_v.copy(target.vel).multiplyScalar(dt * Math.exp(-9 * dt) * 0));
        cam.position.copy(this.smoothPos);
        cam.lookAt(look);
        break;
      }
      case 'orbit': {
        const d = size * 2.2 * this.dist;
        const y = this.yaw, p = this.pitch;
        pos.set(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)).multiplyScalar(d).add(target.pos);
        cam.position.copy(pos);
        cam.lookAt(target.pos);
        break;
      }
      case 'tower': {
        const T = this.tower;
        T.t += dt;
        const away = T.pos.distanceTo(target.pos);
        if (T.t > 2 && (away > size * 60 + 400 || T.t > 25)) {
          // place a camera ahead of the aircraft, off to the side, near the ground
          const v = target.vel.lengthSq() > 4 ? target.vel.clone() : new THREE.Vector3(0, 0, -10).applyQuaternion(target.q);
          const ahead = v.clone().multiplyScalar(4 + Math.random() * 3);
          const side = new THREE.Vector3(-v.z, 0, v.x).normalize().multiplyScalar((Math.random() < 0.5 ? -1 : 1) * (size * 3 + 30 + Math.random() * 60));
          T.pos.copy(target.pos).add(ahead).add(side);
          const gh = target.groundAt(T.pos.x, T.pos.z);
          T.pos.y = Math.max(gh + 2 + Math.random() * 15, Math.min(T.pos.y - 10 - Math.random() * 30, T.pos.y));
          T.t = 0;
        }
        cam.position.copy(T.pos);
        cam.lookAt(target.pos);
        fov = clamp(2 * Math.atan(size * 1.6 / Math.max(1, away)) * 180 / Math.PI * 2.2, 14, 60);
        break;
      }
      case 'free': {
        const F = this.free;
        const fwd = new THREE.Vector3(-Math.sin(F.yaw) * Math.cos(F.pitch), Math.sin(F.pitch), -Math.cos(F.yaw) * Math.cos(F.pitch));
        const right = new THREE.Vector3(Math.cos(F.yaw), 0, -Math.sin(F.yaw));
        if (freeInput) {
          F.pos.addScaledVector(fwd, freeInput.f * F.speed * dt);
          F.pos.addScaledVector(right, freeInput.r * F.speed * dt);
          F.pos.y += freeInput.u * F.speed * dt;
        }
        cam.position.copy(F.pos);
        cam.lookAt(_v.copy(F.pos).add(fwd));
        break;
      }
      case 'cinematic': {
        this._director(dt, target);
        fov = this.shot.fov || 50;
        break;
      }
    }
    this._finish(dt, fov, true, target);
  }

  _director(dt, target) {
    const S = this.shot, cam = this.cam, size = target.size;
    S.t += dt;
    if (S.t > S.dur) {
      const kinds = ['chaseLow', 'flyby', 'orbit', 'wing', 'tail', 'ground', 'side'];
      let kind;
      do { kind = kinds[Math.floor(Math.random() * kinds.length)]; } while (kind === S.kind);
      S.kind = kind; S.t = 0; S.dur = 3.5 + Math.random() * 3; S.seed = Math.random();
      const v = target.vel.lengthSq() > 4 ? target.vel.clone() : new THREE.Vector3(0, 0, -5).applyQuaternion(target.q);
      if (kind === 'flyby' || kind === 'ground') {
        const ahead = v.clone().multiplyScalar(kind === 'ground' ? 1.5 + Math.random() : 2.5);
        const side = new THREE.Vector3(-v.z, 0, v.x).normalize().multiplyScalar((S.seed < 0.5 ? -1 : 1) * (size * (kind === 'ground' ? 2.5 : 4) + 10));
        S.pos.copy(target.pos).add(ahead).add(side);
        const gh = target.groundAt(S.pos.x, S.pos.z);
        S.pos.y = kind === 'ground' ? gh + 1.6 : Math.max(gh + 3, target.pos.y - size * 0.5);
        S.fov = 35 + Math.random() * 25;
      } else S.fov = 50 + Math.random() * 15;
    }
    const t = S.t / S.dur;
    switch (S.kind) {
      case 'chaseLow': {
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(target.q);
        cam.position.copy(target.pos).addScaledVector(fwd, -size * (1.8 - t * 0.5)).add(new THREE.Vector3(0, -size * 0.12, 0)).addScaledVector(new THREE.Vector3(1, 0, 0).applyQuaternion(target.q), size * 0.5 * (S.seed - 0.5));
        cam.lookAt(target.pos);
        break;
      }
      case 'flyby': case 'ground':
        cam.position.copy(S.pos);
        cam.lookAt(target.pos);
        break;
      case 'orbit': {
        const a = S.seed * 6.28 + t * 1.2;
        cam.position.set(Math.sin(a), 0.25 + 0.2 * Math.sin(t * 3), Math.cos(a)).multiplyScalar(size * 1.9).add(target.pos);
        cam.lookAt(target.pos);
        break;
      }
      case 'wing': {
        target.wingtipWorld(cam.position, S.seed < 0.5 ? 1 : -1);
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(target.q);
        cam.position.addScaledVector(up, size * 0.06);
        cam.up.copy(up);
        cam.lookAt(target.pos);
        cam.up.set(0, 1, 0);
        break;
      }
      case 'tail': {
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(target.q);
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(target.q);
        cam.position.copy(target.pos).addScaledVector(fwd, -size * 0.62).addScaledVector(up, size * 0.2);
        cam.up.copy(up);
        cam.lookAt(_v.copy(target.pos).addScaledVector(fwd, size * 2));
        cam.up.set(0, 1, 0);
        break;
      }
      case 'side': {
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(target.q);
        right.y = 0; right.normalize();
        cam.position.copy(target.pos).addScaledVector(right, size * (1.2 + t * 0.5) * (S.seed < 0.5 ? 1 : -1)).add(new THREE.Vector3(0, size * 0.1, 0));
        cam.lookAt(target.pos);
        break;
      }
    }
  }

  _finish(dt, fov, groundClamp, target) {
    const cam = this.cam;
    if (groundClamp) {
      const gh = target.groundAt(cam.position.x, cam.position.z);
      if (cam.position.y < gh + 1.2) cam.position.y = gh + 1.2;
    }
    if (this.shakeAmt > 0.001) {
      const a = this.shakeAmt * (this.mode === 'cockpit' ? 0.012 : 0.02);
      cam.rotateX((Math.random() - 0.5) * a);
      cam.rotateY((Math.random() - 0.5) * a);
      cam.rotateZ((Math.random() - 0.5) * a * 0.5);
      this.shakeAmt *= Math.exp(-dt * 3.5);
    }
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = lerp(cam.fov, fov, this.mode === 'tower' ? 1 : 1 - Math.exp(-dt * 4)); cam.updateProjectionMatrix(); }
    if (dt > 0) this.vel.copy(cam.position).sub(this.prevPos).divideScalar(dt);
    if (this.vel.lengthSq() > 1e6) this.vel.set(0, 0, 0);
    this.prevPos.copy(cam.position);
  }
}

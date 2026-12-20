// Weather presets, rain streaks (relative to the moving camera) and lightning.
import * as THREE from 'three';
import { mulberry32 } from '../core/math.js';

export const WEATHER = {
  clear: { label: 'Clear', clouds: { type: 'cumulus', coverage: 0.12, base: 1700 }, overcast: 0, visibility: 70000, wind: 4, turbulence: 0.06, gust: 0.1, rain: 0, lightning: 0 },
  scattered: { label: 'Scattered cumulus', clouds: { type: 'cumulus', coverage: 0.5, base: 1250 }, overcast: 0.1, visibility: 45000, wind: 9, turbulence: 0.22, gust: 0.3, rain: 0, lightning: 0 },
  overcast: { label: 'Overcast, drizzle', clouds: { type: 'stratus', coverage: 0.9, base: 950 }, overcast: 0.72, visibility: 20000, wind: 12, turbulence: 0.3, gust: 0.4, rain: 0.25, lightning: 0 },
  storm: { label: 'Thunderstorm', clouds: { type: 'storm', coverage: 1, base: 650 }, overcast: 1, visibility: 7000, wind: 19, turbulence: 0.85, gust: 0.85, rain: 1, lightning: 1 },
  fog: { label: 'Dense fog', clouds: { type: 'stratus', coverage: 0.6, base: 250 }, overcast: 0.55, visibility: 1600, wind: 2, turbulence: 0.04, gust: 0.05, rain: 0, lightning: 0 },
};

export class Weather {
  constructor(scene, audio) {
    this.scene = scene;
    this.audio = audio;
    this.preset = WEATHER.clear;
    this.rainAmount = 0;
    this.flash = 0;
    this._lightTimer = 6;
    this._flashSeq = [];
    this.rnd = mulberry32(17);
    const N = 5000;
    this.N = N;
    this.drops = new Float32Array(N * 3);
    for (let i = 0; i < N * 3; i += 3) {
      this.drops[i] = (Math.random() - 0.5) * 120; this.drops[i + 1] = (Math.random() - 0.5) * 80; this.drops[i + 2] = (Math.random() - 0.5) * 120;
    }
    const g = new THREE.BufferGeometry();
    this.rainPos = new Float32Array(N * 6);
    g.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xaab4c2, transparent: true, opacity: 0.32, depthWrite: false, fog: false }));
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    scene.add(this.rain);
    // lightning bolt
    this.boltGeo = new THREE.BufferGeometry();
    this.boltGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(64 * 6), 3));
    this.bolt = new THREE.LineSegments(this.boltGeo, new THREE.LineBasicMaterial({ color: 0xe8eeff, transparent: true, opacity: 1, fog: false, blending: THREE.AdditiveBlending }));
    this.bolt.frustumCulled = false;
    this.bolt.visible = false;
    scene.add(this.bolt);
  }
  set(preset) { this.preset = preset; }

  _makeBolt(cam) {
    const r = this.rnd;
    const a = r() * Math.PI * 2, d = 2500 + r() * 6000;
    let x = cam.x + Math.cos(a) * d, z = cam.z + Math.sin(a) * d, y = 1800;
    const P = this.boltGeo.attributes.position.array;
    let k = 0;
    for (let i = 0; i < 32 && y > 0; i++) {
      const nx = x + (r() - 0.5) * 220, nz = z + (r() - 0.5) * 220, ny = y - 40 - r() * 80;
      P[k++] = x; P[k++] = y; P[k++] = z; P[k++] = nx; P[k++] = ny; P[k++] = nz;
      x = nx; y = ny; z = nz;
    }
    for (; k < P.length; k++) P[k] = P[k - 3] || 0;
    this.boltGeo.attributes.position.needsUpdate = true;
    return d;
  }

  update(dt, camera, camVel, wind) {
    const p = this.preset;
    // rain
    const target = p.rain;
    this.rainAmount += (target - this.rainAmount) * Math.min(1, dt * 0.5);
    const active = this.rainAmount > 0.02;
    this.rain.visible = active;
    if (active) {
      const N = Math.floor(this.N * Math.min(1, this.rainAmount));
      const fall = 9;
      const vx = wind.x - camVel.x, vy = -fall - camVel.y, vz = wind.z - camVel.z;
      const sl = 0.035 + 0.02 * this.rainAmount; // streak exposure time
      const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
      const D = this.drops, R = this.rainPos;
      for (let i = 0; i < N; i++) {
        const j = i * 3;
        D[j] += vx * dt; D[j + 1] += vy * dt; D[j + 2] += vz * dt;
        // wrap in a 120x80x120 box around the camera
        if (D[j] > 60) D[j] -= 120; else if (D[j] < -60) D[j] += 120;
        if (D[j + 1] > 40) D[j + 1] -= 80; else if (D[j + 1] < -40) D[j + 1] += 80;
        if (D[j + 2] > 60) D[j + 2] -= 120; else if (D[j + 2] < -60) D[j + 2] += 120;
        const k = i * 6;
        R[k] = cx + D[j]; R[k + 1] = cy + D[j + 1]; R[k + 2] = cz + D[j + 2];
        R[k + 3] = R[k] - vx * sl; R[k + 4] = R[k + 1] - vy * sl; R[k + 5] = R[k + 2] - vz * sl;
      }
      this.rain.geometry.setDrawRange(0, N * 2);
      this.rain.geometry.attributes.position.needsUpdate = true;
      this.rain.material.opacity = 0.18 + 0.22 * this.rainAmount;
    }
    // lightning
    if (p.lightning > 0) {
      this._lightTimer -= dt;
      if (this._lightTimer <= 0) {
        this._lightTimer = 4 + this.rnd() * 14;
        const d = this._makeBolt(camera.position);
        this._flashSeq = [[0, 1], [0.07, 0.2], [0.12, 0.85], [0.2, 0.1], [0.27, 0.5], [0.45, 0]];
        this._flashT = 0;
        if (this.audio) this.audio.thunder(d);
      }
    }
    if (this._flashSeq.length) {
      this._flashT += dt;
      let f = 0;
      for (const [t, v] of this._flashSeq) if (this._flashT >= t) f = v;
      this.flash = f;
      this.bolt.visible = f > 0.3;
      if (this._flashT > 0.5) { this._flashSeq = []; this.flash = 0; this.bolt.visible = false; }
    }
  }
}

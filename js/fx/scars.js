// Ground scars: gouges, scrape trails and scorch marks left on the terrain by
// a sliding wreck. Instanced flat decals following the ground slope. Each mark
// keeps its creation time so replays can grow the trail as it happened.
import * as THREE from 'three';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const _g = { h: 0, nx: 0, ny: 1, nz: 0, surface: 'grass', wl: 0 };

function scarTexture() {
  const W = 128, H = 256;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  // soft-edged streak with darker grooves and torn edges
  for (let i = 0; i < 260; i++) {
    const x = W / 2 + (Math.random() - 0.5) * W * 0.75 * Math.random();
    const y = Math.random() * H;
    const a = 0.05 + Math.random() * 0.12;
    g.fillStyle = `rgba(0,0,0,${a})`;
    g.beginPath(); g.ellipse(x, y, 3 + Math.random() * 10, 10 + Math.random() * 30, 0, 0, Math.PI * 2); g.fill();
  }
  g.strokeStyle = 'rgba(0,0,0,0.45)';
  for (let k = 0; k < 6; k++) {
    g.lineWidth = 1 + Math.random() * 3;
    const x = W * (0.25 + Math.random() * 0.5);
    g.beginPath(); g.moveTo(x, 0);
    for (let y = 0; y <= H; y += 16) g.lineTo(x + (Math.random() - 0.5) * 4, y);
    g.stroke();
  }
  // fade the long ends a little so segments blend into each other
  const grad = g.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, 'rgba(0,0,0,1)'); grad.addColorStop(0.12, 'rgba(0,0,0,0)'); grad.addColorStop(0.88, 'rgba(0,0,0,0)'); grad.addColorStop(1, 'rgba(0,0,0,1)');
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function scorchTexture() {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');
  for (let i = 0; i < 60; i++) {
    const r = S * (0.15 + Math.random() * 0.3);
    const x = S / 2 + (Math.random() - 0.5) * S * 0.35, y = S / 2 + (Math.random() - 0.5) * S * 0.35;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(8,6,5,0.22)'); gr.addColorStop(1, 'rgba(8,6,5,0)');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

class Layer {
  constructor(scene, max, map, color) {
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ map, color, transparent: true, depthWrite: false, roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    this.max = max;
    this.next = 0;
    this.used = 0;
    this.mats = new Float32Array(max * 16);
    this.t0 = new Float32Array(max).fill(1e9);
  }
  add(pos, dir, len, width, t) {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    this.used = Math.min(this.max, this.used + 1);
    _y.set(_g.nx, _g.ny, _g.nz);
    _z.copy(dir).addScaledVector(_y, -dir.dot(_y));
    if (_z.lengthSq() < 1e-6) _z.set(0, 0, 1);
    _z.normalize();
    _x.crossVectors(_y, _z);
    _m.makeBasis(_x, _y, _z);
    _q.setFromRotationMatrix(_m);
    _p.copy(pos);
    _m.compose(_p, _q, _s.set(width, 1, len));
    _m.toArray(this.mats, i * 16);
    this.mesh.setMatrixAt(i, _m);
    this.t0[i] = t;
    this.mesh.count = this.used;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  show(t) {
    for (let i = 0; i < this.used; i++) {
      if (this.t0[i] <= t) _m.fromArray(this.mats, i * 16); else _m.makeScale(0, 0, 0);
      this.mesh.setMatrixAt(i, _m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  clear() { this.used = 0; this.next = 0; this.mesh.count = 0; }
}

export class Scars {
  constructor(scene, quality) {
    const n = { low: 300, medium: 600, high: 1100, ultra: 1600 }[quality] || 600;
    this.trails = new Layer(scene, n, scarTexture(), 0x3b2f23);
    this.scorch = new Layer(scene, Math.round(n / 6), scorchTexture(), 0xffffff);
    this.last = new Map();
  }
  // A body touching the ground at pos (world). key identifies the contact source
  // so consecutive contacts join into a continuous trail.
  mark(key, pos, vel, width, t, env) {
    env.ground(pos.x, pos.z, _g);
    if (_g.surface === 'water' || pos.y > _g.h + 1.5) { this.last.delete(key); return; }
    const p = new THREE.Vector3(pos.x, _g.h + 0.03, pos.z);
    const L = this.last.get(key);
    if (L && t - L.t < 0.35) {
      const d = p.distanceTo(L.p);
      if (d < Math.max(0.8, width * 0.6)) return;
      if (d < 25) {
        const mid = _p.addVectors(p, L.p).multiplyScalar(0.5).clone();
        env.ground(mid.x, mid.z, _g);
        mid.y = _g.h + 0.03;
        const dir = new THREE.Vector3().subVectors(p, L.p);
        this.trails.add(mid, dir, d + width * 0.5, width * (0.85 + Math.random() * 0.3), t);
      }
    } else if (vel.lengthSq() > 4) {
      this.trails.add(p, vel, width * 1.2, width, t);
    }
    this.last.set(key, { p, t });
  }
  burn(pos, size, t, env) {
    env.ground(pos.x, pos.z, _g);
    if (_g.surface === 'water') return;
    this.scorch.add(new THREE.Vector3(pos.x, _g.h + 0.04, pos.z), new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5), size, size, t);
  }
  applyReplay(t) { this.trails.show(t); this.scorch.show(t); }
  syncLive() { this.applyReplay(1e9); }
  clear() { this.trails.clear(); this.scorch.clear(); this.last.clear(); }
}

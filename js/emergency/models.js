// Procedural emergency vehicles, fire station and an instanced crowd of people.
// Vehicles face -Z. All liveries are generic and fictional.
import * as THREE from 'three';
import { textures } from '../core/textures.js';

const cache = {};
const glowTex = () => textures.glowSprite();

function sideTexture(kind) {
  if (cache['side' + kind]) return cache['side' + kind];
  const [c, g] = textures.canvas(512, 128);
  const checker = (y, h, a, b, n = 16) => { for (let i = 0; i < n * 2; i++) { g.fillStyle = i % 2 ? a : b; g.fillRect((i * 512) / (n * 2), y, 512 / (n * 2) + 1, h); } };
  const checker2 = (y, h, a, b, n = 16) => { checker(y, h / 2, a, b, n); checker(y + h / 2, h / 2, b, a, n); };
  if (kind === 'fire') {
    g.fillStyle = '#c4161c'; g.fillRect(0, 0, 512, 128);
    // roller shutters
    g.fillStyle = '#b8bcc0';
    for (const x of [150, 250, 350]) { g.fillRect(x, 18, 90, 64); g.strokeStyle = '#8a8e92'; for (let y = 22; y < 82; y += 5) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + 90, y); g.stroke(); } }
    checker(92, 22, '#f2d21b', '#c4161c', 20);
    g.fillStyle = '#fff'; g.font = 'bold 15px Arial'; g.fillText('AIRPORT FIRE & RESCUE', 18, 40);
  } else if (kind === 'ambulance') {
    g.fillStyle = '#f2e11b'; g.fillRect(0, 0, 512, 128);
    checker2(70, 40, '#1d8a3e', '#f2e11b', 14);
    g.fillStyle = '#1d4fa3'; g.fillRect(0, 60, 512, 6);
    g.fillStyle = '#1a1a1a'; g.font = 'bold 26px Arial'; g.fillText('AMBULANCE', 150, 44);
    g.fillStyle = '#c41f1f'; g.fillRect(70, 22, 30, 10); g.fillRect(80, 12, 10, 30);
  } else if (kind === 'police') {
    g.fillStyle = '#f4f4f2'; g.fillRect(0, 0, 512, 128);
    checker2(58, 40, '#1b3f99', '#f2d21b', 12);
    g.fillStyle = '#1b3f99'; g.font = 'bold 22px Arial'; g.fillText('POLICE', 190, 40);
  } else if (kind === 'heli') {
    g.fillStyle = '#f2c200'; g.fillRect(0, 0, 512, 128);
    g.fillStyle = '#c41f1f'; g.fillRect(0, 74, 512, 14);
    g.fillStyle = '#1a1a1a'; g.font = 'bold 24px Arial'; g.fillText('RESCUE', 200, 60);
  } else {
    g.fillStyle = '#ef6a12'; g.fillRect(0, 0, 512, 128);
    g.fillStyle = '#fff'; g.font = 'bold 24px Arial'; g.fillText('RESCUE', 200, 70);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return (cache['side' + kind] = t);
}
function roofTexture(num, base) {
  const key = 'roof' + num + base;
  if (cache[key]) return cache[key];
  const [c, g] = textures.canvas(128, 256);
  g.fillStyle = base; g.fillRect(0, 0, 128, 256);
  g.fillStyle = '#1a1a1a'; g.font = 'bold 70px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.save(); g.translate(64, 128); g.rotate(Math.PI / 2); g.fillText(num, 0, 0); g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return (cache[key] = t);
}

const M = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.15, ...o });

function sprite(color, size) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
  s.scale.setScalar(size);
  return s;
}

function box(g, w, h, l, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), mat);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  g.add(m);
  return m;
}
function wheelSet(g, w, r, zs, width = 0.45) {
  const tire = M(0x141414, { roughness: 0.9, metalness: 0 }), hub = M(0xb0b4b8, { metalness: 0.7 });
  const wheels = [];
  for (const z of zs) for (const sx of [-1, 1]) {
    const wg = new THREE.Group();
    wg.position.set(sx * (w / 2 - width / 2 + 0.05), r, z);
    const t = new THREE.Mesh(new THREE.CylinderGeometry(r, r, width, 18).rotateZ(Math.PI / 2), tire);
    const h = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.55, r * 0.55, width + 0.02, 10).rotateZ(Math.PI / 2), hub);
    t.castShadow = true;
    wg.add(t, h);
    g.add(wg);
    wheels.push(wg);
  }
  return wheels;
}
function lightBar(g, w, y, z, out) {
  box(g, w * 0.7, 0.18, 0.35, M(0x222222), 0, y, z);
  for (let i = 0; i < 4; i++) {
    const s = sprite(i % 2 ? 0x2f6bff : 0x3d8bff, 1.6);
    s.position.set((i / 3 - 0.5) * w * 0.6, y + 0.15, z);
    g.add(s);
    out.push(s);
  }
}

// ---------------------------------------------------------------- vehicles
export function buildVehicle(kind, num = '1') {
  const g = new THREE.Group();
  const V = { kind, group: g, wheels: [], blue: [], head: [], turret: null, nozzle: null, rotor: null, tailRotor: null, ladder: null };
  const glass = M(0x1b2430, { roughness: 0.1, metalness: 0.6 });
  if (kind === 'fire' || kind === 'ladder') {
    const L = kind === 'fire' ? 11.2 : 10.6, W = 3.0, H = kind === 'fire' ? 3.4 : 3.1;
    const red = M(0xc4161c, { roughness: 0.4 });
    const side = new THREE.MeshStandardMaterial({ map: sideTexture('fire'), roughness: 0.45 });
    const roof = new THREE.MeshStandardMaterial({ map: roofTexture(num, '#d8d8d8'), roughness: 0.6 });
    // body (rear)
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H - 0.8, L - 2.8), [side, side, roof, red, red, red]);
    body.position.set(0, 0.8 + (H - 0.8) / 2, 1.3);
    body.castShadow = body.receiveShadow = true;
    g.add(body);
    // cab
    box(g, W, H - 0.9, 2.7, red, 0, 0.85 + (H - 0.9) / 2, -L / 2 + 1.35);
    box(g, W * 0.96, 1.0, 0.1, glass, 0, H - 0.75, -L / 2 - 0.02);
    for (const sx of [-1, 1]) box(g, 0.06, 0.9, 1.6, glass, sx * W / 2, H - 0.8, -L / 2 + 1.3);
    box(g, W * 0.9, 0.35, 0.2, M(0xd8d8d8, { metalness: 0.6 }), 0, 0.75, -L / 2 - 0.05);
    V.wheels = wheelSet(g, W, 0.62, kind === 'fire' ? [-L / 2 + 1.6, 1.4, 3.6] : [-L / 2 + 1.6, 3.2]);
    lightBar(g, W, H + 0.12, -L / 2 + 1.2, V.blue);
    for (const sx of [-0.9, 0.9]) { const h = sprite(0xfff4dd, 1.2); h.position.set(sx, 1.1, -L / 2 - 0.1); g.add(h); V.head.push(h); }
    if (kind === 'fire') {
      // roof monitor turret
      const tur = new THREE.Group();
      tur.position.set(0, H + 0.05, -L / 2 + 2.2);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 0.4, 12), M(0x999da2, { metalness: 0.7 }));
      base.position.y = 0.2;
      tur.add(base);
      const pitch = new THREE.Group();
      pitch.position.y = 0.45;
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 1.6, 10).rotateX(Math.PI / 2).translate(0, 0, -0.8), M(0xd9dde2, { metalness: 0.9, roughness: 0.25 }));
      pitch.add(barrel);
      const nozzle = new THREE.Object3D();
      nozzle.position.set(0, 0, -1.65);
      pitch.add(nozzle);
      tur.add(pitch);
      g.add(tur);
      V.turret = tur; V.turretPitch = pitch; V.nozzle = nozzle;
    } else {
      const lad = new THREE.Group();
      lad.position.set(0, H + 0.1, L / 2 - 0.6);
      const metal = M(0xc9cdd1, { metalness: 0.8, roughness: 0.3 });
      for (const sx of [-0.45, 0.45]) { const r = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 9.5), metal); r.position.set(sx, 0.1, -4.75); lad.add(r); }
      for (let z = -0.3; z > -9.4; z -= 0.45) { const r = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.05, 0.05), metal); r.position.set(0, 0.12, z); lad.add(r); }
      const nozzle = new THREE.Object3D();
      nozzle.position.set(0, 0.3, -9.6);
      lad.add(nozzle);
      g.add(lad);
      V.ladder = lad; V.nozzle = nozzle;
    }
  } else if (kind === 'ambulance') {
    const L = 6.6, W = 2.35, H = 2.85;
    const side = new THREE.MeshStandardMaterial({ map: sideTexture('ambulance'), roughness: 0.45 });
    const yel = M(0xf2e11b, { roughness: 0.45 });
    const roof = new THREE.MeshStandardMaterial({ map: roofTexture(num, '#f4f4f0'), roughness: 0.6 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H - 0.45, L - 1.6), [side, side, roof, yel, yel, yel]);
    body.position.set(0, 0.45 + (H - 0.45) / 2, 0.8);
    body.castShadow = body.receiveShadow = true;
    g.add(body);
    box(g, W, 1.35, 1.7, yel, 0, 0.45 + 0.67, -L / 2 + 0.85);
    box(g, W * 0.95, 0.65, 0.9, glass, 0, 1.7, -L / 2 + 1.2).rotation.x = -0.5;
    V.wheels = wheelSet(g, W, 0.42, [-L / 2 + 1.0, L / 2 - 1.1], 0.3);
    lightBar(g, W, H + 0.1, -L / 2 + 1.75, V.blue);
    for (const sx of [-0.8, 0.8]) { const h = sprite(0xfff4dd, 0.9); h.position.set(sx, 0.85, -L / 2 - 0.05); g.add(h); V.head.push(h); }
  } else if (kind === 'police') {
    const L = 4.8, W = 1.9;
    const side = new THREE.MeshStandardMaterial({ map: sideTexture('police'), roughness: 0.35 });
    const white = M(0xf4f4f2, { roughness: 0.35 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, 0.75, L), [side, side, white, white, white, white]);
    body.position.y = 0.75;
    body.castShadow = true;
    g.add(body);
    box(g, W * 0.9, 0.55, L * 0.5, glass, 0, 1.38, 0.2);
    box(g, W * 0.86, 0.06, L * 0.46, white, 0, 1.67, 0.2);
    V.wheels = wheelSet(g, W, 0.34, [-1.45, 1.45], 0.25);
    lightBar(g, W, 1.78, 0.1, V.blue);
    for (const sx of [-0.65, 0.65]) { const h = sprite(0xfff4dd, 0.8); h.position.set(sx, 0.75, -L / 2 - 0.05); g.add(h); V.head.push(h); }
  } else if (kind === 'heli') {
    const yel = new THREE.MeshStandardMaterial({ map: sideTexture('heli'), roughness: 0.35, metalness: 0.2 });
    const fus = new THREE.Mesh(new THREE.CapsuleGeometry(1.15, 3.2, 8, 16).rotateX(Math.PI / 2), yel);
    fus.position.y = 1.6;
    fus.castShadow = true;
    g.add(fus);
    const cp = new THREE.Mesh(new THREE.SphereGeometry(1.1, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 0.9, 1.2), glass);
    cp.position.set(0, 1.7, -2.0);
    g.add(cp);
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.42, 5.5, 10).rotateX(Math.PI / 2), M(0xf2c200));
    boom.position.set(0, 2.0, 4.6);
    boom.castShadow = true;
    g.add(boom);
    box(g, 0.12, 1.5, 1.0, M(0xc41f1f), 0, 2.6, 7.1);
    box(g, 2.2, 0.08, 0.6, M(0xf2c200), 0, 2.1, 6.6);
    const skid = M(0x333333, { metalness: 0.6 });
    for (const sx of [-1, 1]) {
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 4.2, 8).rotateX(Math.PI / 2), skid);
      s.position.set(sx * 1.1, 0.07, -0.3);
      g.add(s);
      for (const z of [-1.3, 0.8]) { const st = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.75, 6), skid); st.position.set(sx * 0.95, 0.42, z); st.rotation.z = sx * 0.3; g.add(st); }
    }
    const rotor = new THREE.Group();
    rotor.position.set(0, 3.0, 0);
    const blade = M(0x222222);
    for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.05, 5.5).translate(0, 0, 2.75), blade); b.rotation.y = (i * Math.PI) / 2; rotor.add(b); }
    rotor.add(new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.4, 10), blade));
    const disc = new THREE.Mesh(new THREE.CircleGeometry(5.6, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }));
    rotor.add(disc);
    g.add(rotor);
    const tr = new THREE.Group();
    tr.position.set(0.25, 2.6, 7.2);
    for (let i = 0; i < 2; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.2, 0.12), blade); b.rotation.x = (i * Math.PI) / 2; tr.add(b); }
    g.add(tr);
    V.rotor = rotor; V.tailRotor = tr;
    const s = sprite(0xff2a10, 1.2); s.position.set(0, 2.85, 1.2); g.add(s); V.blue.push(s);
    const sp = new THREE.SpotLight(0xffffff, 0, 300, 0.35, 0.5, 1); sp.position.set(0, 0.6, -2.5);
    const tg = new THREE.Object3D(); tg.position.set(0, -40, -20); g.add(sp, tg); sp.target = tg; V.spot = sp;
  } else if (kind === 'boat') {
    const shape = new THREE.Shape();
    shape.moveTo(-1.3, 3.5); shape.lineTo(1.3, 3.5); shape.lineTo(1.3, -1.5); shape.quadraticCurveTo(1.2, -3.2, 0, -4); shape.quadraticCurveTo(-1.2, -3.2, -1.3, -1.5); shape.closePath();
    const hull = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.9, bevelEnabled: true, bevelSize: 0.25, bevelThickness: 0.25, bevelSegments: 3 }).rotateX(Math.PI / 2), M(0xef6a12, { roughness: 0.5 }));
    hull.position.y = 1.0;
    hull.castShadow = true;
    g.add(hull);
    box(g, 1.4, 1.1, 1.2, M(0xe8e8e8), 0, 1.6, 0.2);
    box(g, 1.3, 0.5, 0.1, glass, 0, 2.0, -0.42);
    lightBar(g, 1.6, 2.3, 0.2, V.blue);
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
  return V;
}

export function buildFireStation() {
  const g = new THREE.Group();
  const brick = M(0x8e3b2b, { roughness: 0.85 });
  const white = M(0xe9e6df, { roughness: 0.7 });
  const b = box(g, 22, 9, 40, brick, 0, 4.5, 0);
  b.receiveShadow = true;
  box(g, 23, 0.8, 41, white, 0, 9.3, 0);
  // garage doors facing -X (towards the apron)
  for (let i = -1; i <= 1; i++) {
    const [c, gg] = textures.canvas(64, 64);
    gg.fillStyle = '#c4161c'; gg.fillRect(0, 0, 64, 64);
    gg.strokeStyle = 'rgba(0,0,0,0.3)'; for (let y = 4; y < 64; y += 6) { gg.beginPath(); gg.moveTo(0, y); gg.lineTo(64, y); gg.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const d = new THREE.Mesh(new THREE.PlaneGeometry(9, 6.5), new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 }));
    d.rotation.y = -Math.PI / 2;
    d.position.set(-11.05, 3.25, i * 12.5);
    g.add(d);
  }
  const [c, gg] = textures.canvas(512, 64);
  gg.fillStyle = '#e9e6df'; gg.fillRect(0, 0, 512, 64);
  gg.fillStyle = '#c4161c'; gg.font = 'bold 40px Arial'; gg.textAlign = 'center'; gg.textBaseline = 'middle'; gg.fillText('AIRPORT FIRE STATION', 256, 34);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(26, 3.2), new THREE.MeshStandardMaterial({ map: t }));
  sign.rotation.y = -Math.PI / 2;
  sign.position.set(-11.1, 8.0, 0);
  g.add(sign);
  // drill tower
  box(g, 5, 18, 5, brick, 6, 9, -24);
  return g;
}

// ---------------------------------------------------------------- crowd
// People are drawn with instanced body parts so a hundred of them cost a few draw calls.
export class Crowd {
  constructor(scene, max = 240) {
    this.max = max;
    this.list = [];
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0 });
    const mk = (geo, n) => { const m = new THREE.InstancedMesh(geo, mat, n); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.count = 0; m.castShadow = true; m.frustumCulled = false; scene.add(m); return m; };
    this.torso = mk(new THREE.BoxGeometry(0.5, 0.62, 0.3).translate(0, 1.18, 0), max);
    this.head = mk(new THREE.SphereGeometry(0.15, 10, 8).translate(0, 1.66, 0), max);
    this.hat = mk(new THREE.SphereGeometry(0.19, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 1.7, 0), max);
    this.leg = mk(new THREE.BoxGeometry(0.19, 0.86, 0.22).translate(0, -0.43, 0), max * 2);
    this.arm = mk(new THREE.BoxGeometry(0.13, 0.6, 0.14).translate(0, -0.3, 0), max * 2);
    this.meshes = [this.torso, this.head, this.hat, this.leg, this.arm];
    this._m = new THREE.Matrix4(); this._b = new THREE.Matrix4(); this._t = new THREE.Matrix4(); this._r = new THREE.Matrix4();
    this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(1, 1, 1); this._c = new THREE.Color();
    this.Y = new THREE.Vector3(0, 1, 0);
    this.X = new THREE.Vector3(1, 0, 0);
    this._tq = new THREE.Quaternion();
  }
  add(p) {
    if (this.list.length >= this.max) return null;
    this.list.push(p);
    return p;
  }
  clear() { this.list.length = 0; for (const m of this.meshes) m.count = 0; }
  // writes the instance matrices; each person: {x,y,z,yaw,phase,pose,torso,legs,skin,hat (color|null),visible,scale}
  draw() {
    const L = this.list;
    let n = 0;
    for (const p of L) {
      if (p.visible === false) continue;
      const i = n++;
      this._q.setFromAxisAngle(this.Y, p.yaw);
      if (p.tilt) this._q.multiply(this._tq.setFromAxisAngle(this.X, p.tilt)); // fallen over
      this._p.set(p.x, p.y, p.z);
      this._b.compose(this._p, this._q, this._s.setScalar(p.scale || 1));
      const sw = p.pose === 'walk' ? Math.sin(p.phase) * 0.7 : 0;
      const sit = p.pose === 'sit';
      this.torso.setMatrixAt(i, this._b); this.torso.setColorAt(i, this._c.set(p.torso));
      this.head.setMatrixAt(i, this._b); this.head.setColorAt(i, this._c.set(p.skin));
      if (p.hat) { this.hat.setMatrixAt(i, this._b); this.hat.setColorAt(i, this._c.set(p.hat)); }
      else { this._t.makeScale(0, 0, 0); this.hat.setMatrixAt(i, this._t); }
      for (let s = 0; s < 2; s++) {
        const side = s ? 1 : -1;
        // legs pivot at the hip
        const la = sit ? -1.45 : sw * side;
        this._t.makeTranslation(side * 0.13, 0.88, 0);
        this._r.makeRotationX(la);
        this._m.multiplyMatrices(this._b, this._t).multiply(this._r);
        this.leg.setMatrixAt(i * 2 + s, this._m); this.leg.setColorAt(i * 2 + s, this._c.set(p.legs));
        // arms pivot at the shoulder
        const aa = p.pose === 'spray' ? -1.35 : p.pose === 'wave' ? (s ? -2.8 + Math.sin(p.phase * 2) * 0.3 : 0) : sit ? -0.6 : -sw * side * 0.9;
        this._t.makeTranslation(side * 0.32, 1.44, 0);
        this._r.makeRotationX(aa);
        this._m.multiplyMatrices(this._b, this._t).multiply(this._r);
        this.arm.setMatrixAt(i * 2 + s, this._m); this.arm.setColorAt(i * 2 + s, this._c.set(p.torso));
      }
    }
    this.torso.count = this.head.count = this.hat.count = n;
    this.leg.count = this.arm.count = n * 2;
    for (const m of this.meshes) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }
  dispose(scene) { for (const m of this.meshes) { scene.remove(m); m.dispose(); } }
}

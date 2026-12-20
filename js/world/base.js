// Military airbase beside the main runway: hardened aircraft shelters with
// parked fighters, a maintenance hangar, tower, barracks, fuel farm, radar,
// fence, anti-aircraft guns, patrolling armed guards, a shooting range,
// trucks and target drones. Everything shootable is registered with Combat.
import * as THREE from 'three';
import { buildAircraftModel, bakeStatic } from '../aircraft/builder.js';
import { AIRCRAFT } from '../aircraft/definitions.js';
import { Crowd } from '../emergency/models.js';
import { textures } from '../core/textures.js';

const V3 = THREE.Vector3;
const _v = new V3(), _w = new V3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _s = new V3(1, 1, 1);

// arch shell (half cylinder) along +x, opening toward +x
function archGeometry(r, len, seg = 20) {
  const pos = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI;
    const z = Math.cos(a) * r, y = Math.sin(a) * r;
    pos.push(-len / 2, y, z, len / 2, y, z);
  }
  for (let i = 0; i < seg; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export class MilitaryBase {
  constructor(scene, map, obstacles, combat, quality) {
    this.scene = scene;
    this.combat = combat;
    const ap = map.airport;
    this.ap = ap;
    const g = new THREE.Group();
    g.position.set(ap.x, ap.elev, ap.z);
    g.rotation.y = -ap.heading * Math.PI / 180;
    g.updateMatrixWorld(true);
    this.group = g;
    scene.add(g);
    this.elev = ap.elev;
    const L = (x, z, y = 0) => g.localToWorld(new V3(x, y, z));
    this.L = L;
    const o = L(0, 0), ex = L(1, 0).sub(o);
    this.hdgOut = (Math.atan2(ex.x, -ex.z) * 180 / Math.PI + 360) % 360; // heading of local +x (toward the runway)
    const addObs = (x, z, hx, hy, hz, kind = 'static') => {
      const w = L(x, z);
      const ob = { cx: w.x, cy: ap.elev, cz: w.z, hx, hy, hz, ang: g.rotation.y, alive: true, kind };
      obstacles.add(ob);
      return ob;
    };
    const det = textures.terrainDetail();
    const concrete = new THREE.MeshStandardMaterial({ color: 0x8a8b86, roughness: 0.95, map: det, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const asphalt = new THREE.MeshStandardMaterial({ color: 0x38393b, roughness: 0.9, map: det, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const flat = (w, l, x, z, mat, y = 0.09) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2), mat);
      m.position.set(x, y, z); m.receiveShadow = true; g.add(m); return m;
    };
    flat(270, 1300, -200, 0, concrete);
    for (const z of [-450, 0, 450]) flat(52, 22, -48, z, asphalt, 0.1);
    // yellow taxi lines
    const yellow = new THREE.MeshBasicMaterial({ color: 0xc9a227, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    const line = (w, l, x, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2), yellow); m.position.set(x, 0.14, z); g.add(m); };
    line(0.4, 1240, -180, 0);
    // ---- materials
    const camo = new THREE.MeshStandardMaterial({ color: 0x6f7058, roughness: 0.92, side: THREE.DoubleSide, map: det });
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x8a8a7e, roughness: 0.9 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x4e5a3a, roughness: 0.85 });
    const metal = new THREE.MeshStandardMaterial({ color: 0x8e959b, roughness: 0.45, metalness: 0.55, side: THREE.DoubleSide });
    const olive = new THREE.MeshStandardMaterial({ color: 0x4b5320, roughness: 0.8 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a2d2f, roughness: 0.7, metalness: 0.4 });
    this.charred = new THREE.MeshStandardMaterial({ color: 0x171514, roughness: 1 });
    this._undo = [];
    // blacken a destroyed object, remembering how to put it back on reset
    this.char = (obj, keep) => {
      const saved = [];
      obj.traverse((ob) => { if (ob.isMesh && ob.material !== keep) { saved.push([ob, ob.material]); ob.material = this.charred; } });
      const pos = obj.position.clone(), rot = obj.rotation.clone();
      this._undo.push(() => { for (const [ob, m] of saved) ob.material = m; obj.position.copy(pos); obj.rotation.copy(rot); });
    };
    const box = (w, h, d, x, y, z, mat, parent = g) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
    };
    // ---- parked fighter template
    this.jetDef = AIRCRAFT.af9;
    const raw = buildAircraftModel(this.jetDef, { lite: true }).root;
    raw.traverse((ob) => { if (ob.isSprite || ob.isLight) ob.visible = false; });
    const tpl = bakeStatic(raw);
    const gd = this.jetDef.gears[1];
    this.jetGroundY = -(gd.attach[1] - gd.ext - gd.r) - 0.05;
    this.jets = [];
    const parkJet = (x, z, inShelter) => {
      const j = tpl.clone(true);
      j.rotation.y = -Math.PI / 2; // nose toward +x
      j.position.set(x, this.jetGroundY, z);
      g.add(j);
      const t = combat.register({ kind: 'jet', pos: L(x, z, 2), r: 5, hp: 150, lockable: true, surface: 'metal', name: 'Parked jet' });
      const jet = { mesh: j, x, z, target: t, taken: false, world: L(x, z, 0), inShelter };
      t.onKill = (p, dir, ctx) => {
        ctx.fx.explosion(t.pos, 1.6, null);
        ctx.audio && ctx.audio.explosion(0.8);
        this.char(j);
        j.rotation.z = (Math.random() - 0.5) * 0.15;
        j.position.y -= 0.6;
        const fp = t.pos.clone();
        ctx.fx.addEmitter({ kind: 'fire', getPos: (out) => out.copy(fp), rate: 40, intensity: 1, size: 2.2, duration: 120 });
        ctx.fx.addEmitter({ kind: 'smoke', getPos: (out) => out.copy(fp), rate: 10, intensity: 1, size: 4, color: [0.06, 0.06, 0.06], alpha: 0.8, grow: 6, duration: 140 });
      };
      this.jets.push(jet);
      return jet;
    };
    // ---- hardened aircraft shelters
    this.shelters = [];
    const shelterZ = [-560, -340, -120, 100, 320];
    const sx = -255, depth = 36, r = 12.5;
    shelterZ.forEach((z, i) => {
      const sg = new THREE.Group();
      sg.position.set(sx, 0, z);
      g.add(sg);
      const shell = new THREE.Mesh(archGeometry(r, depth), camo);
      shell.castShadow = true; shell.receiveShadow = true;
      sg.add(shell);
      const outer = new THREE.Mesh(archGeometry(r + 0.9, depth + 0.6), camo);
      outer.castShadow = true;
      sg.add(outer);
      // front frame and back wall
      const frame = new THREE.Mesh(new THREE.TorusGeometry(r + 0.45, 0.55, 8, 24, Math.PI).rotateY(Math.PI / 2), wallMat);
      frame.position.x = depth / 2;
      sg.add(frame);
      const back = new THREE.Mesh(new THREE.CircleGeometry(r + 0.6, 24, 0, Math.PI).rotateY(Math.PI / 2).rotateX(0), wallMat);
      back.rotation.x = 0; back.rotation.z = 0;
      back.position.x = -depth / 2;
      back.rotation.y = 0;
      const bg = new THREE.CircleGeometry(r + 0.6, 24, 0, Math.PI);
      bg.rotateX(0); // half disc in the xy plane, y >= 0
      const backWall = new THREE.Mesh(bg.rotateY(Math.PI / 2), wallMat);
      backWall.position.x = -depth / 2;
      sg.add(backWall);
      // number on the frame
      addObs(sx, z - r - 0.4, depth / 2, 4, 0.8);
      addObs(sx, z + r + 0.4, depth / 2, 4, 0.8);
      addObs(sx - depth / 2 - 0.5, z, 0.6, 6, r);
      this.shelters.push({ x: sx, z, i });
      if (i !== 2) parkJet(sx + 2, z, true);
    });
    // ---- maintenance hangar with two jets
    const hz = 560, hx = -255;
    box(40, 14, 0.8, hx, 7, hz - 26, metal); box(40, 14, 0.8, hx, 7, hz + 26, metal); box(0.8, 14, 52, hx - 20, 7, hz, metal);
    const roof = box(42, 0.8, 54, hx, 14.3, hz, metal);
    roof.castShadow = true;
    box(1.2, 3, 52, hx + 20, 12.5, hz, metal); // door header
    addObs(hx, hz - 26, 20, 7, 0.6); addObs(hx, hz + 26, 20, 7, 0.6); addObs(hx - 20, hz, 0.6, 7, 26);
    parkJet(hx + 2, hz - 12, true);
    parkJet(hx + 2, hz + 12, true);
    // ---- tower, barracks, fuel farm, radar
    box(9, 15, 9, -300, 7.5, 150, wallMat); addObs(-300, 150, 4.5, 7.5, 4.5);
    const cab = box(11, 4, 11, -300, 17, 150, new THREE.MeshStandardMaterial({ color: 0x24313a, roughness: 0.1, metalness: 0.6 }));
    cab.castShadow = false;
    box(12, 0.6, 12, -300, 19.3, 150, roofMat);
    for (const z of [-500, -300, 60]) {
      box(12, 4.5, 34, -308, 2.25, z, wallMat); box(13, 0.8, 35, -308, 4.9, z, roofMat);
      addObs(-308, z, 6, 2.6, 17);
    }
    const tankMat = new THREE.MeshStandardMaterial({ color: 0xa9aea4, roughness: 0.55, metalness: 0.4 });
    for (const [x, z] of [[-305, 250], [-305, 275], [-282, 262]]) {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 8, 20), tankMat);
      t.position.set(x, 4, z); t.castShadow = true; g.add(t);
      addObs(x, z, 4.5, 4, 4.5);
    }
    // radar
    const mast = box(1.2, 10, 1.2, -300, 5, 430, dark);
    void mast;
    this.radar = new THREE.Group();
    this.radar.position.set(-300, 10.5, 430);
    const dish = new THREE.Mesh(new THREE.BoxGeometry(7, 2.4, 0.4), metal);
    dish.position.z = 0.6; this.radar.add(dish);
    g.add(this.radar);
    // ---- fence (posts + rails) on the three outer sides
    const posts = [];
    for (let z = -650; z <= 650; z += 6) posts.push([-335, z]);
    for (let x = -335; x <= -70; x += 6) { posts.push([x, -655]); posts.push([x, 655]); }
    const pm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 2.4, 0.12).translate(0, 1.2, 0), dark, posts.length);
    posts.forEach(([x, z], i) => pm.setMatrixAt(i, _m.makeTranslation(x, 0, z)));
    g.add(pm);
    const railMat = new THREE.MeshStandardMaterial({ color: 0x7d8286, roughness: 0.5, metalness: 0.6 });
    for (const y of [0.9, 1.8, 2.35]) {
      box(0.05, 0.05, 1310, -335, y, 0, railMat).castShadow = false;
      box(265, 0.05, 0.05, -202, y, -655, railMat).castShadow = false;
      box(265, 0.05, 0.05, -202, y, 655, railMat).castShadow = false;
    }
    // ---- shooting range: firing line marker and pop-up target boards
    this.boards = [];
    line(0.3, 60, -200, -620);
    const boardTex = (() => {
      const [c, gx] = textures.canvas(128, 128);
      gx.fillStyle = '#efe9d8'; gx.fillRect(0, 0, 128, 128);
      for (const [rr, col] of [[58, '#1d1d1d'], [44, '#efe9d8'], [30, '#1d1d1d'], [16, '#c8302a']]) { gx.fillStyle = col; gx.beginPath(); gx.arc(64, 64, rr, 0, Math.PI * 2); gx.fill(); }
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    const boardMat = new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.9, side: THREE.DoubleSide });
    const berm = box(6, 4, 70, -318, 2, -620, new THREE.MeshStandardMaterial({ color: 0x6b5a3e, roughness: 1 }));
    void berm;
    addObs(-318, -620, 3, 2, 35);
    for (let i = 0; i < 6; i++) {
      const z = -645 + i * 10;
      const pivot = new THREE.Group();
      pivot.position.set(-300, 0.2, z);
      const b = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4).rotateY(Math.PI / 2), boardMat);
      b.position.y = 1.4;
      pivot.add(b);
      box(0.1, 0.8, 0.1, 0, 0.4, 0, dark, pivot);
      g.add(pivot);
      const t = combat.register({ kind: 'board', pos: L(-300, z, 1.6), r: 0.75, hp: 1e9, surface: 'wood', name: 'Target' });
      const board = { pivot, t, down: 0 };
      t.onHit = () => { if (board.down <= 0) { board.down = 3; this.score = (this.score || 0) + 1; } };
      this.boards.push(board);
    }
    // ---- trucks
    this.trucks = [];
    for (const [x, z, ry] of [[-180, 190, 0.3], [-182, 215, 0.25], [-160, -600, -0.4], [-200, 400, 1.2]]) {
      const tg = new THREE.Group();
      tg.position.set(x, 0, z); tg.rotation.y = ry;
      const mat = olive.clone();
      box(2.4, 2.2, 2.2, 0, 1.6, -3.2, mat, tg);
      box(2.4, 1.0, 5.0, 0, 1.2, 0.6, mat, tg);
      box(2.5, 1.6, 5.0, 0, 2.5, 0.6, new THREE.MeshStandardMaterial({ color: 0x5a6038, roughness: 1 }), tg);
      for (const [wx, wz] of [[-1.2, -3.2], [1.2, -3.2], [-1.2, 1.4], [1.2, 1.4], [-1.2, 2.6], [1.2, 2.6]]) {
        const w = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.4, 14).rotateZ(Math.PI / 2), dark);
        w.position.set(wx, 0.55, wz); tg.add(w);
      }
      g.add(tg);
      const t = combat.register({ kind: 'truck', pos: L(x, z, 1.5), r: 3, hp: 70, lockable: true, surface: 'metal', name: 'Truck' });
      t.onKill = (p, dir, ctx) => {
        ctx.fx.explosion(t.pos, 0.9, null);
        ctx.audio && ctx.audio.explosion(0.4);
        this.char(tg);
        const fp = t.pos.clone();
        ctx.fx.addEmitter({ kind: 'fire', getPos: (out) => out.copy(fp), rate: 25, intensity: 1, size: 1.2, duration: 90 });
        ctx.fx.addEmitter({ kind: 'smoke', getPos: (out) => out.copy(fp), rate: 6, intensity: 1, size: 2.4, color: [0.07, 0.07, 0.07], alpha: 0.8, grow: 5, duration: 100 });
      };
      this.trucks.push({ group: tg, t });
    }
    // ---- anti-aircraft guns
    this.guns = [];
    const sand = new THREE.MeshStandardMaterial({ color: 0x8c7a55, roughness: 1 });
    for (const [x, z] of [[-90, -630], [-90, 630], [-320, -400], [-320, 470]]) {
      const base = new THREE.Group();
      base.position.set(x, 0, z);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.6, 6, 18).rotateX(Math.PI / 2), sand);
      ring.scale.y = 1.4; ring.position.y = 0.5; ring.castShadow = true; base.add(ring);
      box(1.6, 0.9, 1.6, 0, 0.45, 0, dark, base);
      const yaw = new THREE.Group(); yaw.position.y = 0.9; base.add(yaw);
      box(1.8, 1.0, 2.0, 0, 0.5, 0, olive, yaw);
      const pitch = new THREE.Group(); pitch.position.y = 1.2; yaw.add(pitch);
      for (const bx of [-0.32, 0.32]) {
        const brl = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 3.4, 8).rotateX(Math.PI / 2).translate(0, 0, -1.9), dark);
        brl.position.x = bx; brl.castShadow = true; pitch.add(brl);
      }
      g.add(base);
      addObs(x, z, 2.2, 1.6, 2.2);
      const gun = { base, yaw, pitch, x, z, world: L(x, z, 2.1), cur: { y: 0, p: 0.2 }, burst: 0, cool: Math.random() * 2, acc: 0, alive: true };
      const t = combat.register({ kind: 'aa', pos: L(x, z, 1.8), r: 2.4, hp: 60, lockable: true, surface: 'metal', name: 'AA gun' });
      t.onKill = (p, dir, ctx) => {
        gun.alive = false;
        ctx.fx.explosion(t.pos, 0.8, null);
        ctx.audio && ctx.audio.explosion(0.4);
        this.char(base, sand);
        this._undo.push(() => { gun.alive = true; yaw.rotation.z = 0; });
        pitch.rotation.x = 0.5; yaw.rotation.z = 0.3;
        const fp = t.pos.clone();
        ctx.fx.addEmitter({ kind: 'smoke', getPos: (out) => out.copy(fp), rate: 6, intensity: 1, size: 2, color: [0.08, 0.08, 0.08], alpha: 0.75, grow: 5, duration: 80 });
      };
      gun.t = t;
      this.guns.push(gun);
    }
    // ---- armed guards
    this.crowd = new Crowd(scene, 32);
    const rifleGeo = new THREE.BoxGeometry(0.07, 0.12, 0.95);
    this.rifles = new THREE.InstancedMesh(rifleGeo, new THREE.MeshStandardMaterial({ color: 0x1c1d1b, roughness: 0.6, metalness: 0.4 }), 32);
    this.rifles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.rifles.count = 0; this.rifles.frustumCulled = false; this.rifles.castShadow = true;
    scene.add(this.rifles);
    this.guards = [];
    const routes = [
      [[-205, -600], [-205, 600]],
      [[-215, 600], [-215, -600]],
      [[-290, -520], [-290, -280], [-325, -280], [-325, -520]],
      [[-285, 120], [-285, 180], [-320, 180], [-320, 120]],
      [[-150, -300], [-150, 300]],
    ];
    const skins = ['#c68e6a', '#8d5a3b', '#e0b896', '#a8714f', '#5c3a24'];
    let gi = 0;
    const addGuard = (route, offset, idle) => {
      const pts = route.map(([x, z]) => L(x, z, 0));
      const p = this.crowd.add({ x: pts[0].x, y: ap.elev, z: pts[0].z, yaw: 0, phase: Math.random() * 6, pose: idle ? 'idle' : 'walk', torso: '#4b5320', legs: '#3b4218', skin: skins[gi++ % skins.length], hat: '#3d4a26', visible: true });
      const guard = { p, pts, seg: 0, k: offset, idle, tilt: 0, dead: false, speed: 1.3 + Math.random() * 0.3 };
      guard.t = combat.register({ kind: 'person', pos: new V3(p.x, p.y, p.z), r: 0.38, h: 1.8, hp: 30, surface: 'soft', name: 'Guard' });
      guard.t.onKill = () => { guard.dead = true; guard.p.pose = 'idle'; };
      this.guards.push(guard);
    };
    routes.forEach((rt, i) => { addGuard(rt, 0, false); if (i < 2) addGuard(rt, 0.5, false); });
    for (const gun of this.guns) addGuard([[gun.x + 4, gun.z + 4]], 0, true);
    addGuard([[-290, 150]], 0, true); addGuard([[-120, -60]], 0, true); addGuard([[-120, 60]], 0, true);
    // ---- target drones
    this.drones = [];
    const droneMat = new THREE.MeshStandardMaterial({ color: 0xe8661c, roughness: 0.5, metalness: 0.2 });
    this.center = L(-200, 0, 0);
    for (let i = 0; i < 2; i++) {
      const dg = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.25, 4, 10).rotateX(Math.PI / 2), droneMat);
      const wing = new THREE.Mesh(new THREE.BoxGeometry(5, 0.1, 1), droneMat);
      const tail = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.08, 0.6), droneMat); tail.position.z = 1.8;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.8, 0.6), droneMat); fin.position.set(0, 0.4, 1.8);
      dg.add(body, wing, tail, fin);
      dg.traverse((ob) => { if (ob.isMesh) ob.castShadow = true; });
      scene.add(dg);
      const d = { mesh: dg, ang: i * Math.PI, R: 2200 + i * 500, alt: 650 + i * 250, speed: 70, state: 'fly', vel: new V3(), respawn: 0, spin: 0 };
      d.t = combat.register({ kind: 'drone', pos: new V3(), vel: d.vel, r: 4, hp: 25, lockable: true, air: true, surface: 'metal', name: 'Target drone' });
      d.t.onKill = (p, dir, ctx) => {
        d.state = 'fall'; d.spin = (Math.random() - 0.5) * 4;
        ctx.fx.explosion(d.t.pos, 0.7, d.vel);
        ctx.audio && ctx.audio.explosion(0.3);
        d.smoke = ctx.fx.addEmitter({ kind: 'smoke', getPos: (out) => { out.copy(d.mesh.position); return d.state === 'fall'; }, rate: 30, intensity: 1, size: 1.5, color: [0.1, 0.1, 0.1], alpha: 0.8, grow: 5, duration: 30 });
      };
      this.drones.push(d);
    }
    this.score = 0;
    this.airDefence = 'fighters';
    this._alertT = 0;
  }

  // spawn spots (world): fighter inside the free shelter, apron parking, on-foot start
  spawnShelter() { const s = this.shelters[2]; return { pos: this.L(s.x + 2, s.z, 0), hdg: this.hdgOut }; }
  spawnApron() { return { pos: this.L(-140, -60, 0), hdg: this.hdgOut }; }
  spawnFoot() { return { pos: this.L(-200, -100, 0), yaw: (this.hdgOut * Math.PI) / 180 }; }

  // nearest parked jet that can be boarded
  nearestJet(p, maxD = 9) {
    let best = null, bd = maxD;
    for (const j of this.jets) {
      if (j.taken || !j.target.alive) continue;
      const d = Math.hypot(j.world.x - p.x, j.world.z - p.z);
      if (d < bd) { bd = d; best = j; }
    }
    return best;
  }
  takeJet(j) { j.taken = true; j.mesh.visible = false; j.target.alive = false; }

  reset() {
    for (const u of this._undo.splice(0)) u();
    for (const j of this.jets) { j.taken = false; j.mesh.visible = true; }
    for (const t of this.combat.targets) { t.alive = true; t.hp = t.maxHp ?? t.hp; }
    for (const gd of this.guards) { gd.dead = false; gd.tilt = 0; gd.p.tilt = 0; }
    for (const d of this.drones) { d.state = 'fly'; d.mesh.visible = true; }
    for (const b of this.boards) { b.down = 0; b.pivot.rotation.z = 0; }
    this.score = 0;
  }

  update(dt, ctx) {
    const { ac, env, time } = ctx;
    this.radar.rotation.y += dt * 1.2;
    // ---- target boards pop back up
    for (const b of this.boards) {
      if (b.down > 0) { b.down -= dt; b.pivot.rotation.z = Math.min(1.45, b.pivot.rotation.z + dt * 8); }
      else b.pivot.rotation.z = Math.max(0, b.pivot.rotation.z - dt * 4);
    }
    // ---- guards
    for (const gd of this.guards) {
      const p = gd.p;
      if (gd.dead) {
        gd.tilt = Math.min(Math.PI / 2, gd.tilt + dt * 4);
        p.tilt = -gd.tilt; p.pose = 'idle';
        p.y = this.elev + 0.15 * (gd.tilt / (Math.PI / 2));
        continue;
      }
      if (!gd.idle && gd.pts.length > 1) {
        const a = gd.pts[gd.seg], b = gd.pts[(gd.seg + 1) % gd.pts.length];
        const len = a.distanceTo(b) || 1;
        gd.k += (gd.speed * dt) / len;
        if (gd.k >= 1) { gd.k = 0; gd.seg = (gd.seg + 1) % gd.pts.length; }
        const a2 = gd.pts[gd.seg], b2 = gd.pts[(gd.seg + 1) % gd.pts.length];
        p.x = a2.x + (b2.x - a2.x) * gd.k; p.z = a2.z + (b2.z - a2.z) * gd.k;
        p.yaw = Math.atan2(-(b2.x - a2.x), -(b2.z - a2.z));
        p.phase += dt * 6.5; p.pose = 'walk';
      } else {
        p.pose = 'idle';
        // idle guards turn to watch the aircraft
        if (ac) { const ya = Math.atan2(-(ac.fm.pos.x - p.x), -(ac.fm.pos.z - p.z)); p.yaw += Math.atan2(Math.sin(ya - p.yaw), Math.cos(ya - p.yaw)) * Math.min(1, dt * 0.8); }
      }
      p.y = this.elev;
      gd.t.pos.set(p.x, p.y, p.z);
    }
    this.crowd.draw();
    // rifles held across the chest (or lying next to a fallen guard)
    let n = 0;
    for (const gd of this.guards) {
      const p = gd.p;
      _q.setFromAxisAngle(_w.set(0, 1, 0), p.yaw);
      if (gd.dead) {
        _m.compose(_v.set(p.x, p.y + 0.06, p.z).add(_w.set(0.7, 0, 0.3).applyQuaternion(_q)), _q.multiply(new THREE.Quaternion().setFromAxisAngle(_w.set(0, 1, 0), 0.9)), _s.set(1, 1, 1));
      } else {
        const tq = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.35, 0, -0.6));
        _m.compose(_v.set(p.x, p.y + 1.18, p.z).add(_w.set(0.05, 0, -0.22).applyQuaternion(_q)), _q.multiply(tq), _s.set(1, 1, 1));
      }
      this.rifles.setMatrixAt(n++, _m);
    }
    this.rifles.count = n;
    this.rifles.instanceMatrix.needsUpdate = true;
    // ---- drones fly a racetrack around the base
    for (const d of this.drones) {
      if (d.state === 'fly') {
        d.ang += (d.speed / d.R) * dt;
        const x = this.center.x + Math.cos(d.ang) * d.R, z = this.center.z + Math.sin(d.ang) * d.R;
        const y = Math.max(env.groundHeight(x, z) + 250, this.elev + d.alt);
        d.vel.set(-Math.sin(d.ang) * d.speed, 0, Math.cos(d.ang) * d.speed);
        d.mesh.position.set(x, y, z);
        d.mesh.quaternion.setFromUnitVectors(_w.set(0, 0, -1), _v.copy(d.vel).normalize());
        d.mesh.rotateZ(-0.35);
      } else if (d.state === 'fall') {
        d.vel.y -= 9.81 * dt; d.vel.multiplyScalar(1 - 0.1 * dt);
        d.mesh.position.addScaledVector(d.vel, dt);
        d.mesh.rotateZ(d.spin * dt); d.mesh.rotateX(0.6 * dt);
        if (d.mesh.position.y < env.groundHeight(d.mesh.position.x, d.mesh.position.z) + 0.5) {
          ctx.fx.explosion(d.mesh.position.clone(), 0.8, null);
          ctx.audio && ctx.audio.explosion(0.25);
          d.state = 'down'; d.respawn = 30; d.mesh.visible = false;
        }
      } else if (d.state === 'down') {
        d.respawn -= dt;
        if (d.respawn <= 0) { d.state = 'fly'; d.mesh.visible = true; d.t.hp = 25; d.t.alive = true; }
      }
      d.t.pos.copy(d.mesh.position);
    }
    // ---- anti-aircraft guns
    const engage = ac && !ac.fm.destroyed && this.airDefence !== 'off' && (this.airDefence === 'all' || ac.def.military);
    let firing = false;
    for (const gun of this.guns) {
      if (!gun.alive) continue;
      let aimY = gun.cur.y + dt * 0.2, aimP = 0.35;
      let shoot = false;
      if (engage) {
        const fm = ac.fm;
        const d = gun.world.distanceTo(fm.pos);
        if (d < 2400 && fm.tel.agl > 25) {
          const tof = d / 950;
          _v.copy(fm.pos).addScaledVector(fm.vel, tof);
          _v.y += 0.5 * 9.81 * tof * tof;
          _w.subVectors(_v, gun.world);
          aimY = Math.atan2(-_w.x, -_w.z) - this.group.rotation.y;
          aimP = Math.atan2(_w.y, Math.hypot(_w.x, _w.z));
          shoot = true;
        }
      }
      // slew the turret
      const dy = Math.atan2(Math.sin(aimY - gun.cur.y), Math.cos(aimY - gun.cur.y));
      gun.cur.y += Math.sign(dy) * Math.min(Math.abs(dy), 1.3 * dt);
      gun.cur.p += Math.sign(aimP - gun.cur.p) * Math.min(Math.abs(aimP - gun.cur.p), 0.9 * dt);
      gun.yaw.rotation.y = gun.cur.y;
      gun.pitch.rotation.x = gun.cur.p;
      if (!shoot) continue;
      gun.cool -= dt;
      const aligned = Math.abs(dy) < 0.06;
      if (gun.cool <= 0 && aligned) { gun.burst = 1.4; gun.cool = 2.8 + Math.random(); }
      if (gun.burst > 0) {
        gun.burst -= dt;
        gun.acc += dt * 12;
        while (gun.acc >= 1) {
          gun.acc -= 1;
          firing = true;
          const dirW = _v.set(0, 0, -1).applyAxisAngle(_w.set(1, 0, 0), gun.cur.p).applyAxisAngle(_w.set(0, 1, 0), gun.cur.y + this.group.rotation.y);
          dirW.x += (Math.random() - 0.5) * 0.012; dirW.y += (Math.random() - 0.5) * 0.012; dirW.z += (Math.random() - 0.5) * 0.012;
          dirW.normalize();
          const muzzle = gun.world.clone().addScaledVector(dirW, 3.5);
          this.combat.fire({ owner: 'enemy', p: muzzle, v: dirW.clone().multiplyScalar(950), dmg: 3.5, life: 4, flak: true, color: [1, 0.35, 0.25], size: 1.6 });
          ctx.fx.spark(muzzle.x, muzzle.y, muzzle.z, dirW.x * 30, dirW.y * 30, dirW.z * 30, 0.15);
          ctx.audio && ctx.audio.gun('cannon', ctx.listener ? ctx.listener.distanceTo(muzzle) : 300);
        }
      }
    }
    if (firing) this._alertT = 1.5; else this._alertT = Math.max(0, this._alertT - dt);
    this.alert = this._alertT > 0;
  }

  dispose() {
    this.scene.remove(this.group);
    this.scene.remove(this.rifles);
    this.crowd.dispose(this.scene);
    for (const d of this.drones) this.scene.remove(d.mesh);
  }
}

// Procedural aircraft model builder. Produces part groups (detachable), animated
// control surfaces, gear, engines, lights and an interior cockpit, all from the
// definition data. Geometry is dense enough to deform convincingly on impact.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { textures } from '../core/textures.js';
import { clamp, lerp } from '../core/math.js';

const V3 = THREE.Vector3;

// ---------------------------------------------------------------- helpers
function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}
function stationAt(st, z) {
  const n = st.length;
  if (z <= st[0][0]) return st[0].slice(1);
  if (z >= st[n - 1][0]) return st[n - 1].slice(1);
  let i = 0;
  while (i < n - 2 && st[i + 1][0] < z) i++;
  const t = (z - st[i][0]) / (st[i + 1][0] - st[i][0]);
  const g = (k) => st[clamp(k, 0, n - 1)];
  const out = [];
  for (let c = 1; c < 4; c++) out.push(Math.max(c === 3 ? -99 : 0, catmull(g(i - 1)[c], g(i)[c], g(i + 1)[c], g(i + 2)[c], t)));
  return out;
}
function addColor(g, c = [1, 1, 1]) {
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c[0]; a[i * 3 + 1] = c[1]; a[i * 3 + 2] = c[2]; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
function prep(g) {
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.color) addColor(g);
  return g;
}

// Cockpit windscreen painted where the pilots actually look out: each texel of
// the nose is classified by its azimuth / elevation seen from the flight deck,
// so the panes wrap around the nose like on a real airliner (two front panes,
// two side panes and the sliding windows each side, with posts between).
function paintWindscreen(def, g, gp, W, H, z0, z1) {
  const F = def.model.fuselage, st = F.stations;
  const E = def.cockpitEye;
  const ex = 0, ey = E[1], ez = E[2];
  const R = st.reduce((m, s) => Math.max(m, s[1]), 0);
  const k = clamp(Math.sqrt(R / 2), 0.85, 1.3); // flight decks grow much less than fuselages
  const bEye = stationAt(st, ez)[1];
  const rk = Math.max(k, bEye / 1.6); // glass reaches the cabin walls on wide noses
  // panes: azimuth range (deg from straight ahead), sill height below the eye (m),
  // top edge elevation (deg) at both ends, and how far ahead of the eye the glass may reach
  const panes = [
    { a0: 2.2, a1: 36, sill: 0.46, t0: 21, t1: 18, reach: 1.75 },
    { a0: 40, a1: 68, sill: 0.43, t0: 17, t1: 13.5, reach: 1.7 },
    { a0: 72, a1: 100, sill: 0.4, t0: 12.5, t1: 9, reach: 1.7 },
  ];
  const zEnd = Math.min(z1, ez + 4);
  const r0 = 0, r1 = Math.min(H - 1, Math.ceil(((zEnd - z0) / (z1 - z0)) * H));
  const img = g.getImageData(0, r0, W, r1 - r0 + 1);
  const D = img.data;
  const SS = [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]];
  const inside = (ph, z, S) => {
    const [a, b, yc] = S || stationAt(st, z);
    if (a < 0.05) return 0;
    const si = Math.sin(ph), co = Math.cos(ph);
    const x = b * Math.sign(si) * Math.pow(Math.abs(si), 0.92), y = yc + a * Math.sign(co) * Math.pow(Math.abs(co), 0.92);
    const fwd = ez - z;
    const az = Math.atan2(Math.abs(x - ex), fwd) * 180 / Math.PI;
    const el = Math.atan2(y - ey, Math.hypot(x - ex, fwd)) * 180 / Math.PI;
    const hd = Math.hypot(x - ex, fwd);
    for (const p of panes) {
      if (az < p.a0 || az > p.a1) continue;
      const t = (az - p.a0) / (p.a1 - p.a0);
      const top = p.t0 + (p.t1 - p.t0) * t;
      const sillY = ey - p.sill * k + 0.04 * k * t;
      if (y < sillY || el > top || hd > p.reach * rk) continue;
      // rounded corners (distance to the nearest two edges, in cm-ish units)
      const dA = Math.min(az - p.a0, p.a1 - az) * hd * 0.0175 / k;
      const dE = Math.min((y - sillY) / k, (top - el) * hd * 0.0175 / k, (p.reach * rk - hd) / k);
      const rr = 0.07;
      if (dA < rr && dE < rr && Math.hypot(rr - dA, rr - dE) > rr) return 0;
      return 1 + clamp((y - sillY) / (0.9 * k), 0, 1);
    }
    return 0;
  };
  for (let row = r0; row <= r1; row++) {
    const zA = z0 + ((row + 0.25) / H) * (z1 - z0), zB = z0 + ((row + 0.75) / H) * (z1 - z0);
    const sA = stationAt(st, zA), sB = stationAt(st, zB);
    for (let px = 0; px < W; px++) {
      const cph = Math.cos(((px + 0.5) / W) * Math.PI * 2);
      if (cph < -0.75) continue; // belly: never glazed
      let cov = 0, h = 0;
      for (const [sx, sy] of SS) {
        const ph = ((px + sx) / W) * Math.PI * 2;
        const r = sy < 0.5 ? inside(ph, zA, sA) : inside(ph, zB, sB);
        if (r) { cov++; h += r - 1; }
      }
      if (!cov) continue;
      const f = cov / 4, hh = h / cov;
      const o = ((row - r0) * W + px) * 4;
      // dark tinted glass, a touch lighter (sky reflection) toward the top
      const cr = 18 + 26 * hh, cg = 24 + 30 * hh, cb = 32 + 38 * hh;
      D[o] = D[o] * (1 - f) + cr * f; D[o + 1] = D[o + 1] * (1 - f) + cg * f; D[o + 2] = D[o + 2] * (1 - f) + cb * f;
    }
  }
  g.putImageData(img, 0, r0);
  // glossy, non-metal glass in the roughness/metalness map
  const w4 = W / 4, h4 = H / 4;
  gp.fillStyle = 'rgb(0,10,235)';
  for (let row = 0; row <= Math.ceil(r1 / 4); row++) for (let px = 0; px < w4; px++) {
    if (inside(((px + 0.5) / w4) * Math.PI * 2, z0 + ((row + 0.5) / h4) * (z1 - z0))) gp.fillRect(px, row, 1, 1);
  }
}

// ---------------------------------------------------------------- livery
function makeLivery(def) {
  const L = def.livery, F = def.model.fuselage;
  const W = 2048, H = def.big ? 2048 : 1024; // finer along the length: crisp windows and stripes
  const [c, g] = textures.canvas(W, H);
  const [cp, gp] = textures.canvas(W / 4, H / 4); // roughness(G)/metalness(B)
  const st = F.stations;
  const z0 = st[0][0], z1 = st[st.length - 1][0];
  const zy = (z) => ((z - z0) / (z1 - z0)) * H;
  g.fillStyle = L.base; g.fillRect(0, 0, W, H);
  gp.fillStyle = 'rgb(0,90,20)'; gp.fillRect(0, 0, W / 4, H / 4);
  // belly
  g.fillStyle = '#b9bcc2';
  g.fillRect(W * 0.5 - W * 0.13, 0, W * 0.26, H);
  gp.fillStyle = 'rgb(0,120,25)'; gp.fillRect((W * 0.37) / 4, 0, (W * 0.26) / 4, H / 4);
  // phi (from top, around +X) for a height y at station z
  const phiAt = (z, y) => { const [a, , yc] = stationAt(st, z); return Math.acos(clamp((y - yc) / Math.max(a, 0.01), -1, 1)); };
  const xR = (phi) => (phi / (Math.PI * 2)) * W, xL = (phi) => (1 - phi / (Math.PI * 2)) * W;
  const R = st.reduce((m, s) => Math.max(m, s[1]), 0);
  const rows = F.windows ? (F.windows.rows || [F.windows.y]) : [0.1];
  const winY = rows[0];
  // cheatline stripes
  for (const [dy, col, w] of [[-0.35, L.stripe, 0.32], [-0.62, L.accent, 0.08]]) {
    g.fillStyle = col;
    for (let k = 0; k < H; k += 2) {
      const z = z0 + (k / H) * (z1 - z0);
      const [a, , yc] = stationAt(st, z);
      if (a < R * 0.35) continue;
      const y = Math.min(yc + a * 0.9, winY + dy * (R / 2));
      const ph = phiAt(z, y);
      const dph = (w * (R / 2)) / Math.max(a, 0.2) / (Math.PI * 2) * W;
      g.fillRect(xR(ph) - dph / 2, k, dph, 2.5);
      g.fillRect(xL(ph) - dph / 2, k, dph, 2.5);
    }
  }
  // passenger windows
  if (F.windows) {
    const w = F.windows;
    g.fillStyle = '#1b2026';
    gp.fillStyle = 'rgb(0,15,230)';
    const a = stationAt(st, 0)[0];
    const dph = (w.h / a / (Math.PI * 2)) * W;
    for (const wy of rows) {
      const ph = phiAt(0, wy);
      for (let z = w.z0; z < w.z1; z += w.pitch) {
        if (F.doors.some((d) => Math.abs(z - d) < 0.9)) continue;
        if (stationAt(st, z)[0] < a * 0.93) continue;
        const y0 = zy(z), hh = (w.w / (z1 - z0)) * H;
        for (const x of [xR(ph), xL(ph)]) {
          g.fillStyle = '#1b2026'; gp.fillStyle = 'rgb(0,15,230)';
          g.beginPath();
          g.roundRect ? g.roundRect(x - dph / 2, y0 - hh / 2, dph, hh, 3) : g.rect(x - dph / 2, y0 - hh / 2, dph, hh);
          g.fill();
          gp.fillRect((x - dph / 2) / 4, (y0 - hh / 2) / 4, dph / 4 + 1, hh / 4 + 1);
        }
      }
    }
    // doors (one per deck)
    g.strokeStyle = 'rgba(60,60,70,0.7)'; g.lineWidth = 2;
    for (const wy of rows) for (const d of F.doors) {
      const y0 = zy(d), hh = (1.0 / (z1 - z0)) * H;
      const p1 = phiAt(d, wy + 0.5), p2 = phiAt(d, wy - 1.35);
      for (const [xa, xb] of [[xR(p1), xR(p2)], [xL(p2), xL(p1)]]) g.strokeRect(Math.min(xa, xb), y0 - hh / 2, Math.abs(xb - xa), hh);
    }
    paintWindscreen(def, g, gp, W, H, z0, z1);
  }
  // airline name along the upper fuselage
  const topRow = Math.max(...rows);
  const nameY = F.windows ? topRow + (stationAt(st, 0)[0] - topRow) * 0.6 : 0.5;
  const phN = phiAt(-3, nameY);
  g.fillStyle = L.stripe;
  const aMid = stationAt(st, 0)[0], Lf = z1 - z0;
  const fontPx = Math.round((F.windows ? 74 * Math.sqrt(40.5 / Lf) : 60) * H / 1024);
  g.font = `bold ${fontPx}px "Trebuchet MS", Arial, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const zN = F.windows ? (F.windows.z0 + F.windows.z1) * 0.5 - (F.windows.z1 - F.windows.z0) * 0.12 : -0.2;
  const nameK = F.windows ? Math.min(2.63 * Math.sqrt(Lf / 40.5), aMid * (aMid < 1.8 ? 0.8 : 1.32), 2.8) * W / (fontPx * 2 * Math.PI * aMid) : (W / (2 * Math.PI * 2)) / (H / Lf) * 0.9 * 1024 / H;
  g.save(); g.translate(xR(phN), zy(zN)); g.rotate(-Math.PI / 2); g.scale(1, nameK); g.fillText(L.name, 0, 0); g.restore();
  g.save(); g.translate(xL(phN), zy(zN)); g.rotate(Math.PI / 2); g.scale(1, nameK); g.fillText(L.name, 0, 0); g.restore();
  // registration near the tail
  g.fillStyle = '#333'; g.font = `bold ${Math.round(34 * H / 1024)}px Arial, sans-serif`;
  const zr = z1 - (z1 - z0) * 0.2;
  const phr = phiAt(zr, stationAt(st, zr)[2] - 0.1);
  g.save(); g.translate(xR(phr), zy(zr)); g.rotate(-Math.PI / 2); g.scale(1, 1024 / H); g.fillText(L.reg, 0, 0); g.restore();
  g.save(); g.translate(xL(phr), zy(zr)); g.rotate(Math.PI / 2); g.scale(1, 1024 / H); g.fillText(L.reg, 0, 0); g.restore();
  // subtle panel seams around the fuselage
  g.strokeStyle = 'rgba(0,0,0,0.08)'; g.lineWidth = 1.5;
  for (let z = z0 + 2; z < z1; z += 2.6) { g.beginPath(); g.moveTo(0, zy(z)); g.lineTo(W, zy(z)); g.stroke(); }
  for (let k = 0; k < 16; k++) { g.beginPath(); g.moveTo((k / 16) * W, 0); g.lineTo((k / 16) * W, H); g.stroke(); }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace; map.flipY = false; map.anisotropy = 8;
  const pbr = new THREE.CanvasTexture(cp);
  pbr.flipY = false;
  return { map, pbr, canvas: c, phiAt };
}

function tailTexture(def) {
  const L = def.livery;
  const [c, g] = textures.canvas(512, 512);
  g.fillStyle = L.tail; g.fillRect(0, 0, 512, 512);
  g.fillStyle = L.accent;
  g.beginPath(); g.moveTo(80, 512); g.quadraticCurveTo(300, 330, 512, 90); g.lineTo(512, 170); g.quadraticCurveTo(320, 380, 170, 512); g.closePath(); g.fill();
  g.fillStyle = L.base;
  g.beginPath(); g.arc(330, 250, 62, 0, Math.PI * 2); g.fill();
  g.fillStyle = L.tail;
  g.beginPath(); g.moveTo(290, 270); g.lineTo(330, 200); g.lineTo(370, 270); g.lineTo(350, 270); g.lineTo(330, 235); g.lineTo(310, 270); g.closePath(); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function fanTexture() {
  const [c, g] = textures.canvas(256, 256);
  g.fillStyle = '#1a1c1f'; g.fillRect(0, 0, 256, 256);
  g.translate(128, 128);
  for (let i = 0; i < 22; i++) {
    g.rotate((Math.PI * 2) / 22);
    const grd = g.createLinearGradient(0, 0, 120, 0);
    grd.addColorStop(0, '#555a60'); grd.addColorStop(1, '#8c939b');
    g.fillStyle = grd;
    g.beginPath(); g.moveTo(18, -4); g.quadraticCurveTo(70, -16, 124, -10); g.lineTo(124, 4); g.quadraticCurveTo(70, 0, 18, 6); g.closePath(); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// inside of the fuselage: insulation blankets between frames and stringers,
// window reveals and a lighter cabin wall band
function linerTexture(def) {
  const F = def.model.fuselage, st = F.stations;
  const len = st[st.length - 1][0] - st[0][0];
  const W = 256, H = 1024;
  const [c, g] = textures.canvas(W, H);
  g.fillStyle = '#5b6a58'; g.fillRect(0, 0, W, H);
  // cabin sidewall panels around the window line (u≈0.25 and 0.75)
  if (F.windows) {
    g.fillStyle = '#c9c6bd';
    g.fillRect(W * 0.17, 0, W * 0.16, H); g.fillRect(W * 0.67, 0, W * 0.16, H);
    g.fillStyle = '#d8d5cc'; g.fillRect(W * 0.38, 0, W * 0.24, H * 0.0); // overhead
  }
  // stringers
  g.fillStyle = 'rgba(150,158,165,0.55)';
  for (let k = 0; k < 40; k++) g.fillRect((k / 40) * W, 0, 1.6, H);
  // frames every ~0.53 m
  const pitch = (0.53 / len) * H;
  g.fillStyle = '#8d949b';
  for (let y = 0; y < H; y += pitch) g.fillRect(0, y, W, Math.max(1.2, pitch * 0.12));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.flipY = false;
  return t;
}
function floorTexture() {
  const [c, g] = textures.canvas(256, 128);
  g.fillStyle = '#4b4f57'; g.fillRect(0, 0, 256, 128);
  g.fillStyle = '#23407a';
  for (const x of [14, 54, 94, 150, 190, 230]) g.fillRect(x - 15, 20, 30, 70);
  g.fillStyle = '#1b2f5a';
  for (const x of [14, 54, 94, 150, 190, 230]) g.fillRect(x - 15, 82, 30, 14);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------------------------------------------------------------- fuselage
function fuselageSection(F, za, zb, step, inset = 0.1) {
  const st = F.stations, seg = F.segments;
  const z0 = st[0][0], z1 = st[st.length - 1][0];
  const n = Math.max(2, Math.ceil((zb - za) / step) + 1);
  const pos = [], uv = [], idx = [], lpos = [];
  for (let j = 0; j < n; j++) {
    const z = za + ((zb - za) * j) / (n - 1);
    const [a, b, yc] = stationAt(st, z);
    for (let k = 0; k <= seg; k++) {
      const ph = (k / seg) * Math.PI * 2;
      // slightly squarer cross-section reads better as an airliner
      const s = Math.sin(ph), co = Math.cos(ph);
      const e = 0.92;
      const sx = Math.sign(s) * Math.pow(Math.abs(s), e), sy = Math.sign(co) * Math.pow(Math.abs(co), e);
      pos.push(b * sx, yc + a * sy, z);
      lpos.push(Math.max(0.01, b - inset) * sx, yc + Math.max(0.01, a - inset) * sy, z);
      uv.push(k / seg, (z - z0) / (z1 - z0));
    }
  }
  const R = seg + 1;
  for (let j = 0; j < n - 1; j++) for (let k = 0; k < seg; k++) {
    const a = j * R + k, b = a + 1, c = a + R, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // weld seam normals
  const N = g.attributes.normal;
  for (let j = 0; j < n; j++) {
    const a = j * R, b = a + seg;
    const x = N.getX(a) + N.getX(b), y = N.getY(a) + N.getY(b), zz = N.getZ(a) + N.getZ(b);
    const l = Math.hypot(x, y, zz) || 1;
    N.setXYZ(a, x / l, y / l, zz / l); N.setXYZ(b, x / l, y / l, zz / l);
  }
  // cabin liner: same topology a little inside the skin, seen from within
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute(lpos, 3));
  lg.setAttribute('uv', new THREE.Float32BufferAttribute(uv.slice(), 2));
  lg.setIndex(idx.slice());
  lg.computeVertexNormals();
  // open ends are rims (skin + frame depth), so a broken section shows a hollow tube
  const capEnd = (j, dir) => {
    const [a] = stationAt(st, za + ((zb - za) * j) / (n - 1));
    if (a < 0.05) return null;
    const p = [], ix = [];
    for (let k = 0; k < seg; k++) {
      const o = (j * R + k) * 3;
      p.push(pos[o], pos[o + 1], pos[o + 2], lpos[o], lpos[o + 1], lpos[o + 2]);
    }
    for (let k = 0; k < seg; k++) {
      const o0 = k * 2, i0 = k * 2 + 1, o1 = ((k + 1) % seg) * 2, i1 = o1 + 1;
      if (dir > 0) ix.push(o0, o1, i0, i0, o1, i1); else ix.push(o0, i0, o1, i0, i1, o1);
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    cg.setIndex(ix);
    cg.computeVertexNormals();
    return cg;
  };
  // cabin floor with seat rows (one per deck)
  const floors = [];
  if (F.windows && zb - za > 1.5) {
    const decks = F.windows.rows || [F.windows.y];
    for (const wy of decks) {
      const fy = wy - 0.95;
      const fp = [], fi = [], fuv = [];
      const m = Math.max(2, Math.ceil((zb - za) / step) + 1);
      for (let j = 0; j < m; j++) {
        const z = za + ((zb - za) * j) / (m - 1);
        const [a, b, yc] = stationAt(st, z);
        const ya = (fy - yc) / Math.max(0.05, a - inset);
        const half = Math.abs(ya) < 0.95 ? Math.max(0.01, (b - inset) * Math.sqrt(1 - ya * ya) * 0.97) : 0.01;
        fp.push(-half, fy, z, half, fy, z);
        fuv.push(0, z / 0.85, 1, z / 0.85);
      }
      for (let j = 0; j < m - 1; j++) { const a = j * 2; fi.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      const fg = new THREE.BufferGeometry();
      fg.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
      fg.setAttribute('uv', new THREE.Float32BufferAttribute(fuv, 2));
      fg.setIndex(fi);
      fg.computeVertexNormals();
      floors.push(fg);
    }
  }
  return { geo: g, liner: lg, floors, capA: capEnd(0, -1), capB: capEnd(n - 1, 1) };
}

// ---------------------------------------------------------------- lifting surfaces
function airfoilLoop(f0, f1, n) {
  // returns [[x, yUpperSign]] loop: upper from f1 -> f0, lower from f0 -> f1
  const xs = [];
  for (let i = 0; i <= n; i++) { const t = i / n; xs.push(f0 + (f1 - f0) * (0.5 - 0.5 * Math.cos(Math.PI * t))); }
  const loop = [];
  for (let i = n; i >= 0; i--) loop.push([xs[i], 1]);
  for (let i = f0 === 0 ? 1 : 0; i <= n; i++) loop.push([xs[i], -1]);
  return loop;
}
function thickness(x, t) {
  x = clamp(x, 0, 1);
  return 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x * x * x - 0.1036 * x * x * x * x);
}
function camber(x, m = 0.02, p = 0.4) {
  return x < p ? (m / (p * p)) * (2 * p * x - x * x) : (m / ((1 - p) * (1 - p))) * (1 - 2 * p + 2 * p * x - x * x);
}

// sections: [{s (span coord), y, zLE, c, t}] -> mesh (span axis +X)
function loftSurface(sections, f0, f1, n, mirror, camberAmt = 0.02) {
  const loop = airfoilLoop(f0, f1, n);
  const M = loop.length;
  const pos = [], uv = [], idx = [];
  for (const s of sections) {
    for (const [x, side] of loop) {
      const yy = (side * thickness(x, s.t) + camber(x, camberAmt)) * s.c;
      const X = mirror ? -s.s : s.s;
      pos.push(X, s.y + yy, s.zLE + x * s.c);
      uv.push(X / 3, (s.zLE + x * s.c) / 3);
    }
  }
  for (let i = 0; i < sections.length - 1; i++) for (let l = 0; l < M; l++) {
    const l2 = (l + 1) % M;
    const a = i * M + l, b = i * M + l2, c = (i + 1) * M + l, d = (i + 1) * M + l2;
    if (!mirror) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
  }
  // caps
  for (const [i, dir] of [[0, -1], [sections.length - 1, 1]]) {
    const base = pos.length / 3;
    let cx = 0, cy = 0, cz = 0;
    for (let l = 0; l < M; l++) { cx += pos[(i * M + l) * 3]; cy += pos[(i * M + l) * 3 + 1]; cz += pos[(i * M + l) * 3 + 2]; }
    pos.push(cx / M, cy / M, cz / M); uv.push(0, 0);
    const flip = (dir > 0) !== mirror;
    for (let l = 0; l < M; l++) {
      const a = i * M + l, b = i * M + ((l + 1) % M);
      if (flip) idx.push(base, b, a); else idx.push(base, a, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function interpStations(st, s) {
  // st: [[s, zLE, c]] -> {zLE, c, k (segment index), t}
  if (s <= st[0][0]) return { zLE: st[0][1], c: st[0][2], k: 0, t: 0 };
  for (let i = 0; i < st.length - 1; i++) if (s <= st[i + 1][0]) {
    const t = (s - st[i][0]) / (st[i + 1][0] - st[i][0]);
    return { zLE: lerp(st[i][1], st[i + 1][1], t), c: lerp(st[i][2], st[i + 1][2], t), k: i, t };
  }
  const L = st[st.length - 1];
  return { zLE: L[1], c: L[2], k: st.length - 2, t: 1 };
}

// Builds one side of a wing-like surface. Returns {parts: {inner, outer}, controls: [...]}
function buildWingSide(W, side, maxSeg, n) {
  const st = W.stations;
  const s0 = st[0][0], s1 = st[st.length - 1][0];
  const thickAt = (s) => {
    const r = interpStations(st, s);
    const tk = W.thick;
    return lerp(tk[Math.min(r.k, tk.length - 1)], tk[Math.min(r.k + 1, tk.length - 1)], r.t);
  };
  const yAt = (s) => W.y0 + (s - s0) * Math.tan(W.dihedral || 0);
  const sec = (s) => { const r = interpStations(st, s); return { s, y: yAt(s), zLE: r.zLE, c: r.c, t: thickAt(s) }; };
  const ctlRanges = [];
  for (const [a, b, f] of W.flaps || []) ctlRanges.push({ a, b, f, kind: 'flap' });
  for (const [a, b, f] of W.ailerons || []) ctlRanges.push({ a, b, f, kind: 'aileron' });
  if (W.elevFrac) ctlRanges.push({ a: s0, b: s1, f: W.elevFrac, kind: 'elevator' });
  if (W.rudFrac) ctlRanges.push({ a: s0, b: s1, f: W.rudFrac, kind: 'rudder' });
  const bps = new Set(st.map((x) => x[0]));
  for (const r of ctlRanges) { bps.add(r.a); bps.add(r.b); }
  if (W.split) bps.add(W.split);
  const B = [...bps].filter((x) => x >= s0 && x <= s1).sort((a, b) => a - b);
  const inner = [], outer = [];
  const ctlGeos = new Map();
  for (let i = 0; i < B.length - 1; i++) {
    const a = B[i], b = B[i + 1];
    if (b - a < 1e-3) continue;
    const mid = (a + b) / 2;
    const r = ctlRanges.find((r) => mid > r.a && mid < r.b);
    const cut = r ? r.f : 1;
    const k = Math.max(1, Math.ceil((b - a) / maxSeg));
    const secs = [];
    for (let j = 0; j <= k; j++) secs.push(sec(a + ((b - a) * j) / k));
    const g = loftSurface(secs, 0, cut, n, side < 0);
    (W.split && mid > W.split ? outer : inner).push(g);
    if (r) {
      const cg = loftSurface(secs, cut, 1, 4, side < 0);
      if (!ctlGeos.has(r)) ctlGeos.set(r, []);
      ctlGeos.get(r).push({ g, secs, cut });
      ctlGeos.get(r).push({ g: cg, secs, cut, ctl: true });
    }
  }
  const controls = [];
  for (const [r, list] of ctlGeos) {
    const geos = list.filter((x) => x.ctl).map((x) => x.g);
    const first = list[0].secs[0], last = list[list.length - 1].secs[list[list.length - 1].secs.length - 1];
    const hz = (s) => s.zLE + s.c * r.f;
    const hy = (s) => s.y + camber(r.f) * s.c;
    const pA = new V3(side * first.s, hy(first), hz(first));
    const pB = new V3(side * last.s, hy(last), hz(last));
    controls.push({ kind: r.kind, geo: mergeGeometries(geos), hingeA: pA, hingeB: pB, mid: (r.a + r.b) / 2 });
  }
  return { inner: inner.length ? mergeGeometries(inner) : null, outer: outer.length ? mergeGeometries(outer) : null, controls, sec, yAt };
}

// ---------------------------------------------------------------- engines
function turbofan(E, mats) {
  const R = E.r, L = E.len;
  const prof = [
    [0.8, 0.0], [0.9, -0.03], [0.97, -0.02], [1.0, 0.06], [1.02, 0.25], [1.0, 0.55], [0.93, 0.8], [0.8, 1.0], [0.78, 1.0],
    [0.74, 0.86], [0.8, 0.5], [0.82, 0.2], [0.84, 0.05], [0.8, 0.0],
  ];
  const pts = prof.map(([r, a]) => new THREE.Vector2(r * R, a * L));
  const shell = new THREE.LatheGeometry(pts, 40).rotateX(Math.PI / 2); // axis now +Z
  const g = new THREE.Group();
  const shellMesh = new THREE.Mesh(prep(shell), mats.paintPlain);
  g.add(shellMesh);
  // inlet lip (polished)
  const lip = new THREE.Mesh(prep(new THREE.TorusGeometry(R * 0.88, R * 0.075, 10, 40)), mats.chrome);
  lip.position.z = 0.02 * L;
  g.add(lip);
  // fan
  const fan = new THREE.Mesh(new THREE.CircleGeometry(R * 0.83, 40), new THREE.MeshStandardMaterial({ map: fanTexture(), metalness: 0.6, roughness: 0.4, side: THREE.DoubleSide }));
  fan.position.z = 0.2 * L;
  fan.rotation.y = Math.PI; // face forward (-Z)
  g.add(fan);
  const spinner = new THREE.Mesh(prep(new THREE.ConeGeometry(R * 0.24, R * 0.5, 20).rotateX(-Math.PI / 2)), mats.dark);
  spinner.position.z = 0.2 * L - R * 0.25;
  g.add(spinner);
  // core exhaust
  const core = new THREE.Mesh(prep(new THREE.LatheGeometry([new THREE.Vector2(0.6 * R, 0), new THREE.Vector2(0.55 * R, 0.25 * L), new THREE.Vector2(0.4 * R, 0.45 * L), new THREE.Vector2(0.38 * R, 0.47 * L)], 24).rotateX(Math.PI / 2)), mats.metal);
  core.position.z = 0.9 * L;
  g.add(core);
  const plug = new THREE.Mesh(prep(new THREE.ConeGeometry(0.3 * R, 0.6 * R, 16).rotateX(Math.PI / 2)), mats.dark);
  plug.position.z = 0.9 * L + 0.47 * L + 0.3 * R;
  g.add(plug);
  // inner dark intake wall
  const inner = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.84, R * 0.84, 0.2 * L, 32, 1, true).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2a2d31, side: THREE.BackSide, roughness: 0.6 }));
  inner.position.z = 0.1 * L;
  g.add(inner);
  // centre the nacelle on its reference point
  g.position.set(E.pos[0], E.pos[1], E.pos[2] - L * 0.45);
  return { group: g, fan, deformables: [shellMesh] };
}

function propeller(E, mats) {
  const g = new THREE.Group();
  const spin = new THREE.Group();
  const k = E.nacelle ? E.nacelle.r / 0.32 : 1;
  const spinner = new THREE.Mesh(prep(new THREE.ConeGeometry(0.17 * k, 0.42 * k, 20).rotateX(-Math.PI / 2)), E.nacelle ? mats.paintPlain : mats.paintAccent);
  spinner.position.z = -0.12 * k;
  spin.add(spinner);
  const nb = E.blades || 2;
  const bw = E.nacelle ? 0.2 : 0.11;
  for (let i = 0; i < nb; i++) {
    const geo = prep(new THREE.BoxGeometry(bw, E.r, 0.035).translate(0, E.r / 2, 0));
    // taper toward the tip
    const p = geo.attributes.position;
    for (let j = 0; j < p.count; j++) { const t = p.getY(j) / E.r; p.setX(j, p.getX(j) * (1.15 - 0.6 * t)); }
    const holder = new THREE.Group();
    holder.rotation.z = (i / nb) * Math.PI * 2;
    const bl = new THREE.Mesh(geo, mats.dark);
    bl.rotation.y = 0.32;
    holder.add(bl);
    spin.add(holder);
  }
  g.add(spin);
  if (E.nacelle) {
    // turboprop nacelle: a long cowling running back under the wing
    const N = E.nacelle, R = N.r, L = N.len;
    const prof = [[0.55, 0], [0.85, 0.05], [1, 0.16], [1.02, 0.4], [0.95, 0.7], [0.7, 0.92], [0.3, 1]];
    const shell = new THREE.LatheGeometry(prof.map(([r, a]) => new THREE.Vector2(r * R, a * L)), 24).rotateX(Math.PI / 2).scale(0.92, 1.12, 1);
    const sh = new THREE.Mesh(prep(shell), mats.paintPlain);
    sh.position.set(0, -0.08, 0.1);
    g.add(sh);
    const intake = new THREE.Mesh(prep(new THREE.BoxGeometry(R * 0.7, R * 0.35, R * 1.2)), mats.dark);
    intake.position.set(0, -R * 1.0, R * 0.9);
    g.add(intake);
    g.userData.nacelle = sh;
    g.userData.nacelleGeo = shell.clone().translate(E.pos[0], E.pos[1] - 0.08, E.pos[2] + 0.18);
  }
  const disc = new THREE.Mesh(new THREE.CircleGeometry(E.r, 40), new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.0, depthWrite: false, side: THREE.DoubleSide }));
  g.add(disc);
  g.position.set(E.pos[0], E.pos[1], E.pos[2] + 0.08);
  return { group: g, fan: spin, disc };
}

// ---------------------------------------------------------------- gear
function buildGear(G, mats, isNose) {
  const root = new THREE.Group();
  root.position.set(...G.attach);
  const pivot = new THREE.Group();
  root.add(pivot);
  const upperLen = G.ext - G.travel * 0.5;
  const upper = new THREE.Mesh(prep(new THREE.CylinderGeometry(G.r * 0.22, G.r * 0.26, upperLen, 10).translate(0, -upperLen / 2, 0)), mats.gear);
  pivot.add(upper);
  const oleo = new THREE.Group();
  pivot.add(oleo);
  const lowerLen = G.travel + 0.15;
  const lower = new THREE.Mesh(prep(new THREE.CylinderGeometry(G.r * 0.15, G.r * 0.15, lowerLen, 10).translate(0, -G.ext + lowerLen / 2, 0)), mats.chrome);
  oleo.add(lower);
  const wheels = [];
  const nW = G.twin ? 2 : 1, nR = G.rows || 1, pitch = G.r * 2.3;
  if (nR > 1) {
    const beam = new THREE.Mesh(prep(new THREE.BoxGeometry(G.r * 0.3, G.r * 0.3, pitch * (nR - 1) + G.r * 0.6)), mats.gear);
    beam.position.y = -G.ext;
    oleo.add(beam);
  }
  for (let rI = 0; rI < nR; rI++) for (let i = 0; i < nW; i++) {
    const x = nW === 2 ? (i - 0.5) * G.twin : 0;
    const z = (rI - (nR - 1) / 2) * pitch;
    const w = new THREE.Group();
    w.position.set(x, -G.ext, z);
    const tire = new THREE.Mesh(prep(new THREE.CylinderGeometry(G.r, G.r, G.width, 24).rotateZ(Math.PI / 2)), mats.tire);
    const hub = new THREE.Mesh(prep(new THREE.CylinderGeometry(G.r * 0.55, G.r * 0.55, G.width * 1.04, 16).rotateZ(Math.PI / 2)), mats.metal);
    tire.castShadow = true;
    w.add(tire, hub);
    oleo.add(w);
    wheels.push(w);
  }
  for (let rI = 0; rI < nR; rI++) {
    const axle = new THREE.Mesh(prep(new THREE.CylinderGeometry(0.06 * G.r * 4, 0.06 * G.r * 4, (G.twin || 0) + G.width, 8).rotateZ(Math.PI / 2)), mats.gear);
    axle.position.set(0, -G.ext, (rI - (nR - 1) / 2) * pitch);
    oleo.add(axle);
  }
  if (!G.twin && !isNose && G.r < 0.3) {
    // wheel spat on light aircraft
    const spat = new THREE.Mesh(prep(new THREE.SphereGeometry(1, 16, 10).scale(G.width * 1.3, G.r * 1.05, G.r * 2.0)), mats.paint);
    spat.position.y = -G.ext + G.r * 0.15;
    oleo.add(spat);
  }
  return { root, pivot, oleo, wheels, meshes: [upper, lower] };
}

// ---------------------------------------------------------------- probe sampling
function sampleProbes(geos, cell, max) {
  const pts = [];
  const seen = new Map();
  for (const g of geos) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const k = Math.round(x / cell) + ',' + Math.round(y / cell) + ',' + Math.round(z / cell);
      if (!seen.has(k)) seen.set(k, new V3(x, y, z));
    }
  }
  let list = [...seen.values()];
  // prefer extreme points: sort by distance from centroid then thin out evenly
  if (list.length > max) {
    const c = list.reduce((a, v) => a.add(v), new V3()).divideScalar(list.length);
    list.sort((a, b) => b.distanceToSquared(c) - a.distanceToSquared(c));
    const keep = list.slice(0, Math.floor(max * 0.6));
    const rest = list.slice(Math.floor(max * 0.6));
    const stride = rest.length / (max - keep.length);
    for (let i = 0; i < max - keep.length; i++) keep.push(rest[Math.floor(i * stride)]);
    list = keep;
  }
  for (const v of list) pts.push(v);
  return pts;
}

// ---------------------------------------------------------------- main builder
export function buildAircraftModel(def) {
  const M = def.model;
  const big = !!def.big, S = def.scale || 1;
  const liv = makeLivery(def);
  const mats = {
    paint: new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: liv.map, roughnessMap: liv.pbr, metalnessMap: liv.pbr, roughness: 1, metalness: 1, clearcoat: 0.6, clearcoatRoughness: 0.18, vertexColors: true }),
    paintPlain: new THREE.MeshPhysicalMaterial({ color: def.livery.base, roughness: 0.32, metalness: 0.08, clearcoat: 0.5, clearcoatRoughness: 0.2, vertexColors: true }),
    paintAccent: new THREE.MeshStandardMaterial({ color: def.livery.stripe, roughness: 0.35, metalness: 0.1 }),
    wing: new THREE.MeshStandardMaterial({ color: big ? 0xc4c8cd : 0xf0f0ea, roughness: 0.42, metalness: big ? 0.45 : 0.1, roughnessMap: textures.panels(), map: textures.panels(), vertexColors: true }),
    tail: new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: tailTexture(def), roughness: 0.3, metalness: 0.1, clearcoat: 0.5, vertexColors: true }),
    metal: new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.35, metalness: 0.85, vertexColors: true }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xd9dde2, roughness: 0.18, metalness: 1.0 }),
    interior: new THREE.MeshStandardMaterial({ color: 0x4a4d52, roughness: 0.85, metalness: 0.2, side: THREE.DoubleSide }),
    rim: new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.5, metalness: 0.7, side: THREE.DoubleSide }),
    liner: new THREE.MeshStandardMaterial({ color: 0xffffff, map: linerTexture(def), roughness: 0.85, metalness: 0.15, side: THREE.BackSide, vertexColors: true }),
    floor: new THREE.MeshStandardMaterial({ color: 0xffffff, map: floorTexture(), roughness: 0.9, metalness: 0, side: THREE.DoubleSide }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1d1f22, roughness: 0.5, metalness: 0.3, vertexColors: true }),
    tire: new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9, metalness: 0 }),
    gear: new THREE.MeshStandardMaterial({ color: 0xb5b8bb, roughness: 0.45, metalness: 0.6, vertexColors: true }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x1a2a33, roughness: 0.04, metalness: 0.2, transmission: 0, transparent: true, opacity: 0.55, clearcoat: 1 }),
  };
  mats.paint.userData.isPaint = true;
  const root = new THREE.Group();
  root.name = 'aircraft';
  const parts = {};
  const P = (id) => {
    if (!parts[id]) {
      const g = new THREE.Group();
      g.name = id;
      root.add(g);
      parts[id] = { id, group: g, meshes: [], geos: [] };
    }
    return parts[id];
  };
  const addMesh = (pid, geo, mat, deform = true) => {
    prep(geo);
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true; m.receiveShadow = true;
    P(pid).group.add(m);
    if (deform) P(pid).meshes.push(m);
    P(pid).geos.push(geo);
    return m;
  };
  const F = M.fuselage;
  const step = big ? 0.5 * Math.sqrt(S) : 0.18;
  const inset = big ? 0.12 * Math.sqrt(S) : 0.05;
  for (const s of F.sections) {
    const { geo, liner, floors, capA, capB } = fuselageSection(F, s.z0, s.z1, step, inset);
    const skin = addMesh(s.part, geo, mats.paint);
    skin.userData.tear = 'skin';
    const ln = addMesh(s.part, liner, mats.liner);
    ln.castShadow = false;
    ln.userData.noShatter = true;
    for (const fg of floors) {
      const m = addMesh(s.part, fg, mats.floor, false);
      m.castShadow = false; m.userData.noShatter = true;
    }
    for (const c of [capA, capB]) if (c) {
      const m = addMesh(s.part, c, mats.rim, false);
      m.castShadow = false;
    }
  }
  // canopy for light aircraft
  if (F.canopy) {
    const C = F.canopy;
    const cg = new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(C.w, C.h, (C.z1 - C.z0) / 2);
    const can = new THREE.Mesh(cg, mats.glass);
    can.position.set(0, C.y, (C.z0 + C.z1) / 2);
    P('center').group.add(can);
    parts.center.canopy = can;
  }
  // wings
  const controls = [];
  const maxSeg = big ? 1.4 * S : 0.5;
  for (const W of M.wings) {
    for (const side of [1, -1]) {
      const r = buildWingSide(W, side, maxSeg, big ? 12 : 9);
      const s = side > 0 ? 'R' : 'L';
      if (r.inner) addMesh('wing' + s + 'I', r.inner, mats.wing);
      if (r.outer) addMesh('wing' + s + 'O', r.outer, mats.wing);
      for (const c of r.controls) {
        const pid = 'wing' + s + (W.split && c.mid > W.split ? 'O' : 'I');
        const pivot = new THREE.Group();
        pivot.position.copy(c.hingeA);
        c.geo.translate(-c.hingeA.x, -c.hingeA.y, -c.hingeA.z);
        const m = new THREE.Mesh(prep(c.geo), mats.wing);
        m.castShadow = true;
        pivot.add(m);
        P(pid).group.add(pivot);
        const axis = c.hingeB.clone().sub(c.hingeA).normalize();
        if (side < 0) axis.negate(); // keep positive rotation = trailing edge down on both sides
        controls.push({ kind: c.kind, side, pivot, axis, part: pid, base: new THREE.Quaternion() });
      }
      // spoilers: thin panels on the upper surface
      for (const [a, b] of W.spoilers || []) {
        const sa = r.sec(a), sb = r.sec(b);
        const f0 = 0.5, f1 = 0.68;
        const pid = 'wing' + s + (W.split && (a + b) / 2 > W.split ? 'O' : 'I');
        const yA = (sec, f) => sec.y + (thickness(f, sec.t) + camber(f)) * sec.c + 0.02;
        const pts = [
          [sa.s, yA(sa, f0), sa.zLE + sa.c * f0], [sb.s, yA(sb, f0), sb.zLE + sb.c * f0],
          [sb.s, yA(sb, f1), sb.zLE + sb.c * f1], [sa.s, yA(sa, f1), sa.zLE + sa.c * f1],
        ].map((p) => new V3(side * p[0], p[1], p[2]));
        const hinge = pts[0].clone();
        const g = new THREE.BufferGeometry().setFromPoints(pts.map((p) => p.clone().sub(hinge)));
        g.setIndex(side > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]);
        g.computeVertexNormals();
        const pivot = new THREE.Group();
        pivot.position.copy(hinge);
        const m = new THREE.Mesh(prep(g), mats.wing);
        pivot.add(m);
        P(pid).group.add(pivot);
        const axis = pts[1].clone().sub(pts[0]).normalize();
        if (side < 0) axis.negate();
        controls.push({ kind: 'spoiler', side, pivot, axis, part: pid });
      }
      // winglet
      if (W.winglet) {
        const tip = r.sec(W.stations[W.stations.length - 1][0]);
        const wl = W.winglet;
        const secs = [];
        for (let k = 0; k <= 4; k++) {
          const t = k / 4;
          secs.push({ s: t * wl.h, y: 0, zLE: tip.zLE + t * wl.sweep + (1 - t) * 0, c: lerp(tip.c * 0.95, wl.chordTop, t), t: 0.08 });
        }
        const g = loftSurface(secs, 0, 1, 8, false);
        // rotate so span axis points up (and slightly outward)
        g.rotateZ(Math.PI / 2 - 0.18);
        if (side < 0) { g.scale(-1, 1, 1); const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } g.computeVertexNormals(); }
        g.translate(side * (tip.s - 0.05), tip.y, 0);
        addMesh('wing' + s + 'O', g, mats.tail);
      }
    }
  }
  // horizontal stabiliser
  {
    const Hs = M.hstab;
    const W = { stations: Hs.stations, y0: Hs.y0, dihedral: Hs.dihedral, thick: [Hs.thick, Hs.thick * 0.9], elevFrac: Hs.elevFrac };
    for (const side of [1, -1]) {
      const r = buildWingSide(W, side, big ? 1.0 * S : 0.4, 8);
      const pid = side > 0 ? 'hstabR' : 'hstabL';
      addMesh(pid, r.inner, mats.paintPlain);
      for (const c of r.controls) {
        const pivot = new THREE.Group();
        pivot.position.copy(c.hingeA);
        c.geo.translate(-c.hingeA.x, -c.hingeA.y, -c.hingeA.z);
        const m = new THREE.Mesh(prep(c.geo), mats.paintPlain);
        m.castShadow = true;
        pivot.add(m);
        P(pid).group.add(pivot);
        const axis = c.hingeB.clone().sub(c.hingeA).normalize();
        if (side < 0) axis.negate();
        controls.push({ kind: 'elevator', side, pivot, axis, part: pid });
      }
    }
  }
  // vertical fin: build as a wing along +X then rotate to +Y
  {
    const Vf = M.vfin;
    const W = { stations: Vf.stations, y0: 0, dihedral: 0, thick: [Vf.thick, Vf.thick * 0.85], rudFrac: Vf.rudFrac };
    const r = buildWingSide(W, 1, big ? 1.0 * S : 0.35, 9);
    const toFin = (g) => { g.rotateZ(Math.PI / 2); return g; };
    const fin = toFin(r.inner);
    // planar UVs for the tail art (z, y)
    const p = fin.attributes.position, uv = fin.attributes.uv;
    const zs = Vf.stations, zmin = zs[0][1], zmax = zs[0][1] + zs[0][2], ymin = zs[0][0], ymax = zs[zs.length - 1][0];
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getZ(i) - zmin) / (zmax - zmin), (p.getY(i) - ymin) / (ymax - ymin));
    addMesh('vfin', fin, mats.tail);
    for (const c of r.controls) {
      toFin(c.geo);
      const hA = new V3(-c.hingeA.y, c.hingeA.x, c.hingeA.z), hB = new V3(-c.hingeB.y, c.hingeB.x, c.hingeB.z);
      const pivot = new THREE.Group();
      pivot.position.copy(hA);
      c.geo.translate(-hA.x, -hA.y, -hA.z);
      const m = new THREE.Mesh(prep(c.geo), mats.tail);
      m.castShadow = true;
      pivot.add(m);
      P('vfin').group.add(pivot);
      controls.push({ kind: 'rudder', side: 1, pivot, axis: hB.clone().sub(hA).normalize(), part: 'vfin' });
    }
  }
  // engines
  const engines = [];
  for (const E of M.engines) {
    if (E.kind === 'turbofan') {
      const e = turbofan(E, mats);
      P(E.part).group.add(e.group);
      for (const m of e.deformables) { m.castShadow = true; P(E.part).meshes.push(m); }
      e.group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      P(E.part).geos.push(new THREE.CylinderGeometry(E.r, E.r * 0.8, E.len, 10, 3).rotateX(Math.PI / 2).translate(E.pos[0], E.pos[1], E.pos[2]));
      // pylon
      const ph = E.pylonH || E.r * 1.2;
      const top = new THREE.Mesh(prep(new THREE.BoxGeometry(0.3 * E.r, ph, E.len * 0.95).translate(0, 0, 0)), mats.paintPlain);
      top.position.set(E.pos[0], E.pos[1] + E.r + ph * 0.35, E.pos[2] + 0.25);
      top.rotation.x = -0.06;
      top.castShadow = true;
      P(E.part).group.add(top);
      engines.push({ fan: e.fan, part: E.part, type: 'jet', pos: new V3(...E.pos), r: E.r, len: E.len, exhaust: new V3(E.pos[0], E.pos[1], E.pos[2] + E.len * 0.55) });
    } else {
      const e = propeller(E, mats);
      P(E.part).group.add(e.group);
      e.group.traverse((o) => { if (o.isMesh && o !== e.disc) o.castShadow = true; });
      if (e.group.userData.nacelle) { P(E.part).meshes.push(e.group.userData.nacelle); P(E.part).geos.push(e.group.userData.nacelleGeo); }
      const ex = E.nacelle ? new V3(E.pos[0] + Math.sign(E.pos[0]) * E.nacelle.r * 0.7, E.pos[1] - E.nacelle.r * 0.3, E.pos[2] + E.nacelle.len * 0.55) : new V3(E.pos[0] + 0.3, E.pos[1] - 0.3, E.pos[2] + 1.2);
      engines.push({ fan: e.fan, disc: e.disc, part: E.part, type: 'prop', pos: new V3(...E.pos), r: E.r, len: E.nacelle ? E.nacelle.len : 1, exhaust: ex });
    }
  }
  // gear
  const gears = [];
  for (const G of def.gears) {
    const isNose = G.id === 'N';
    const g = buildGear(G, mats, isNose);
    P(G.part === 'gearN' || G.part.startsWith('gear') ? G.part : G.part).group.add(g.root);
    for (const m of g.meshes) P(G.part).meshes.push(m);
    g.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    gears.push({ ...g, def: G, isNose, side: Math.sign(G.attach[0]) });
  }
  // ---------------------------------------------------------------- lights
  const glowTex = textures.glowSprite();
  const lights = { nav: [], strobes: [], beacons: [], landing: null };
  const glow = (pid, pos, color, size) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
    s.position.copy(pos);
    s.scale.setScalar(size);
    P(pid).group.add(s);
    return s;
  };
  const tipR = M.wings[0].stations[M.wings[0].stations.length - 1];
  const tipY = M.wings[0].y0 + (tipR[0] - M.wings[0].stations[0][0]) * Math.tan(M.wings[0].dihedral);
  const ls = big ? 2.2 * Math.sqrt(S) : 0.9;
  lights.nav.push(glow('wingRO', new V3(tipR[0] + 0.1, tipY + 0.1, tipR[1] + 0.2), 0x33ff66, ls));
  lights.nav.push(glow('wingLO', new V3(-tipR[0] - 0.1, tipY + 0.1, tipR[1] + 0.2), 0xff2222, ls));
  const tailZ = F.stations[F.stations.length - 1][0];
  lights.nav.push(glow('tail', new V3(0, F.stations[F.stations.length - 1][3], tailZ + 0.1), 0xffffff, ls * 0.8));
  lights.strobes.push(glow('wingRO', new V3(tipR[0] + 0.15, tipY + 0.1, tipR[1] + 0.6), 0xffffff, ls * 2.2));
  lights.strobes.push(glow('wingLO', new V3(-tipR[0] - 0.15, tipY + 0.1, tipR[1] + 0.6), 0xffffff, ls * 2.2));
  const topY = stationAt(F.stations, 0)[0] + stationAt(F.stations, 0)[2];
  const botY = stationAt(F.stations, 0)[2] - stationAt(F.stations, 0)[0];
  lights.beacons.push(glow('center', new V3(0, topY + 0.12, 0), 0xff2a10, ls * 1.6));
  lights.beacons.push(glow(big ? 'center' : 'center', new V3(0, botY - 0.12, big ? 2 : 0), 0xff2a10, ls * 1.6));
  const spot = new THREE.SpotLight(0xfff4e0, 0, big ? 1600 : 500, 0.22, 0.5, 1.2);
  const g0 = def.gears[0];
  spot.position.set(0, g0.attach[1] - 0.4, g0.attach[2] - 0.6);
  const tgt = new THREE.Object3D();
  tgt.position.set(0, g0.attach[1] - 25, g0.attach[2] - 300);
  P(big ? 'cabinF' : 'nose').group.add(spot, tgt);
  spot.target = tgt;
  lights.landing = spot;
  lights.landingGlow = glow(big ? 'cabinF' : 'nose', spot.position.clone(), 0xfff0d0, ls * 1.6);

  // ---------------------------------------------------------------- cockpit interior
  const cockpit = new THREE.Group();
  cockpit.visible = false;
  const eye = new V3(...def.cockpitEye);
  const panelMat = new THREE.MeshStandardMaterial({ color: 0x2c3036, roughness: 0.8, metalness: 0.1 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x3b4047, roughness: 0.75, metalness: 0.15, side: THREE.DoubleSide });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x5a6068, roughness: 0.6, metalness: 0.2, side: THREE.DoubleSide });
  // a box between two points (pillars / frame bars)
  const bar = (a, b, w, mat = frameMat) => {
    const d = new V3().subVectors(b, a), L = d.length();
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, L, w * 0.7), mat);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new V3(0, 1, 0), d.normalize());
    cockpit.add(m);
    return m;
  };
  const quad = (pts, mat = frameMat) => {
    const g = new THREE.BufferGeometry().setFromPoints(pts);
    g.setIndex(pts.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    cockpit.add(m);
    return m;
  };
  if (big) {
    const sill = eye.y - 0.2, roof = eye.y + 0.52, zf = eye.z - 1.05, zs = eye.z + 0.9;
    const W2 = 1.45;
    // windscreen frame: centre post, A pillars, side posts (raked)
    const rake = 0.45;
    bar(new V3(0, sill, zf), new V3(0, roof - 0.05, zf + rake), 0.06);
    for (const sx of [-1, 1]) {
      bar(new V3(sx * 0.95, sill, zf + 0.12), new V3(sx * 0.82, roof - 0.04, zf + rake + 0.05), 0.11);
      bar(new V3(sx * 1.38, sill + 0.02, zf + 0.62), new V3(sx * 1.2, roof - 0.04, zf + rake + 0.55), 0.13);
      bar(new V3(sx * 1.45, sill + 0.02, zf + 1.35), new V3(sx * 1.3, roof - 0.04, zf + 1.3), 0.16);
      // side wall below the sill and behind the side windows
      quad([new V3(sx * 1.45, sill - 1.1, zf), new V3(sx * 1.45, sill - 1.1, zs + 0.6), new V3(sx * 1.48, sill, zs + 0.6), new V3(sx * 1.42, sill, zf + 0.1)]);
      quad([new V3(sx * 1.48, sill, zf + 1.45), new V3(sx * 1.48, sill, zs + 0.6), new V3(sx * 1.3, roof, zs + 0.6), new V3(sx * 1.32, roof, zf + 1.4)]);
      // sill trim
      bar(new V3(sx * 1.42, sill, zf + 0.1), new V3(sx * 1.48, sill, zf + 1.4), 0.06, trimMat);
    }
    // window bottom frame and ceiling
    bar(new V3(-0.95, sill, zf + 0.12), new V3(0.95, sill, zf + 0.12), 0.07);
    quad([new V3(-1.32, roof, zf + rake + 0.05), new V3(1.32, roof, zf + rake + 0.05), new V3(1.32, roof + 0.05, zs + 0.6), new V3(-1.32, roof + 0.05, zs + 0.6)]);
    bar(new V3(-0.85, roof - 0.03, zf + rake + 0.05), new V3(0.85, roof - 0.03, zf + rake + 0.05), 0.12);
    // floor and rear bulkhead
    quad([new V3(-1.45, eye.y - 1.3, zf - 0.2), new V3(1.45, eye.y - 1.3, zf - 0.2), new V3(1.45, eye.y - 1.3, zs + 0.6), new V3(-1.45, eye.y - 1.3, zs + 0.6)], panelMat);
    quad([new V3(-1.45, eye.y - 1.3, zs + 0.6), new V3(1.45, eye.y - 1.3, zs + 0.6), new V3(1.3, roof + 0.05, zs + 0.6), new V3(-1.3, roof + 0.05, zs + 0.6)], panelMat);
    // seats
    for (const sx of [-0.55, 0.55]) {
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.9, 0.12), new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.9 }));
      seat.position.set(sx, eye.y - 0.35, eye.z + 0.42);
      cockpit.add(seat);
    }
  } else {
    // light aircraft: canopy arches over an open bubble
    const sill = eye.y - 0.22, zf = eye.z - 0.62;
    const C = F.canopy;
    for (const z of [C.z0 + 0.15, (C.z0 + C.z1) / 2 + 0.1, C.z1 - 0.05]) {
      const pts = [];
      for (let k = 0; k <= 12; k++) {
        const a = (k / 12) * Math.PI;
        pts.push(new V3(Math.cos(a) * C.w * 0.98, C.y + Math.sin(a) * C.h * 0.95 * (z === C.z1 - 0.05 ? 0.8 : 1), z));
      }
      for (let k = 0; k < 12; k++) bar(pts[k], pts[k + 1], 0.035);
    }
    for (const sx of [-1, 1]) {
      quad([new V3(sx * 0.58, sill - 0.6, zf - 0.3), new V3(sx * 0.58, sill - 0.6, eye.z + 1.2), new V3(sx * 0.55, sill, eye.z + 1.2), new V3(sx * 0.55, sill, zf - 0.3)]);
      bar(new V3(sx * 0.55, sill, zf - 0.3), new V3(sx * 0.55, sill, eye.z + 1.0), 0.05, trimMat);
    }
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.75, 0.1), new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.9 }));
    seat.position.set(0.3, eye.y - 0.3, eye.z + 0.35);
    cockpit.add(seat);
  }
  // glareshield + main panel
  const fwd = big ? 1.05 : 0.75;
  const panelW = big ? 2.0 : 1.0;
  const panel = new THREE.Mesh(new THREE.BoxGeometry(panelW, big ? 0.5 : 0.36, 0.12), panelMat);
  panel.position.set(0, eye.y - (big ? 0.56 : 0.4), eye.z - fwd);
  panel.rotation.x = -0.25;
  cockpit.add(panel);
  const glare = new THREE.Mesh(new THREE.BoxGeometry(panelW * 1.02, 0.06, big ? 0.5 : 0.3), panelMat);
  glare.position.set(0, eye.y - (big ? 0.21 : 0.17), eye.z - fwd - 0.08);
  cockpit.add(glare);
  // displays (canvas-driven, updated by the HUD module)
  const dispCanvas = document.createElement('canvas');
  dispCanvas.width = 1024; dispCanvas.height = 256;
  const dispTex = new THREE.CanvasTexture(dispCanvas);
  dispTex.colorSpace = THREE.SRGBColorSpace;
  const disp = new THREE.Mesh(new THREE.PlaneGeometry(panelW * 0.94, panelW * 0.94 / 4), new THREE.MeshBasicMaterial({ map: dispTex, toneMapped: false }));
  disp.position.copy(panel.position).add(new V3(0, 0.02, 0.065));
  disp.rotation.x = -0.25;
  cockpit.add(disp);
  // pedestal / yoke
  if (big) {
    const ped = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 1.1), panelMat);
    ped.position.set(0, eye.y - 0.75, eye.z - 0.4);
    cockpit.add(ped);
    const ov = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.08, 0.9), panelMat);
    ov.position.set(0, eye.y + 0.55, eye.z - 0.35);
    ov.rotation.x = 0.35;
    cockpit.add(ov);
  }
  const yoke = new THREE.Mesh(new THREE.TorusGeometry(big ? 0.15 : 0.12, 0.018, 8, 20, Math.PI * 1.3), panelMat);
  yoke.position.set(eye.x, eye.y - 0.42, eye.z - (big ? 0.55 : 0.45));
  yoke.rotation.z = Math.PI * 0.85;
  cockpit.add(yoke);
  cockpit.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  if (def.cockpitScale) {
    // narrow flight decks: squeeze the frame sideways around the centreline
    for (const o of cockpit.children) { o.position.x *= def.cockpitScale; if (o !== disp && o !== panel && o !== glare) o.scale.x *= def.cockpitScale; }
    disp.scale.setScalar(0.85); panel.scale.set(0.85, 1, 1); glare.scale.set(0.85, 1, 1);
  }
  P(big ? 'nose' : 'center').group.add(cockpit);

  // ---------------------------------------------------------------- probes
  const probes = {};
  const cell = big ? 1.7 * S : 0.45;
  for (const id of Object.keys(parts)) {
    const max = id.startsWith('gear') ? 0 : id.startsWith('cabin') || id === 'center' ? 46 : 30;
    if (!max) continue;
    const pts = sampleProbes(parts[id].geos, cell, max);
    // surface area estimate for water forces
    const box = new THREE.Box3().setFromPoints(pts);
    const sz = box.getSize(new V3());
    const area = Math.max(0.2, (sz.x * sz.z + sz.y * sz.z + sz.x * sz.y) * 0.5) / Math.max(1, pts.length);
    probes[id] = { pts, area };
  }
  // keep original geometry for deformation / replay reset
  for (const p of Object.values(parts)) for (const m of p.meshes) {
    const pos = m.geometry.attributes.position;
    m.userData.orig = pos.array.slice();
    m.userData.origColor = m.geometry.attributes.color ? m.geometry.attributes.color.array.slice() : null;
    m.geometry.computeBoundingSphere();
  }
  // shared materials may need a per-part tint on damage; keep as is (vertex colours carry soot)
  return { root, parts, controls, engines, gears, lights, cockpit, cockpitDisplay: { canvas: dispCanvas, tex: dispTex }, probes, mats, eye };
}

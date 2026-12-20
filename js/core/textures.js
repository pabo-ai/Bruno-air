// Procedurally generated textures (no external image assets).
import * as THREE from 'three';
import { mulberry32 } from './math.js';

const cache = {};
let anisotropy = 8;
export function setAnisotropy(a) { anisotropy = a; }

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

// tileable value noise in [0,1]
function periodicNoise(size, cells, seed) {
  const rnd = mulberry32(seed);
  const g = new Float32Array(cells * cells);
  for (let i = 0; i < g.length; i++) g[i] = rnd();
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const fx = (x / size) * cells, fy = (y / size) * cells;
    const ix = Math.floor(fx), iy = Math.floor(fy);
    let tx = fx - ix, ty = fy - iy;
    tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
    const a = g[(iy % cells) * cells + (ix % cells)], b = g[(iy % cells) * cells + ((ix + 1) % cells)];
    const c = g[((iy + 1) % cells) * cells + (ix % cells)], d = g[((iy + 1) % cells) * cells + ((ix + 1) % cells)];
    out[y * size + x] = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  }
  return out;
}
function fbmTile(size, base, octaves, seed) {
  const out = new Float32Array(size * size);
  let amp = 1, tot = 0;
  for (let o = 0; o < octaves; o++) {
    const n = periodicNoise(size, base << o, seed + o * 17);
    for (let i = 0; i < out.length; i++) out[i] += n[i] * amp;
    tot += amp; amp *= 0.55;
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot;
  return out;
}

function dataTex(data, size, opts = {}) {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  if (opts.srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

export const textures = {
  terrainDetail() {
    if (cache.td) return cache.td;
    const size = 512;
    const n = fbmTile(size, 8, 6, 11);
    const d = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++) {
      const v = Math.max(0, Math.min(255, (0.5 + (n[i] - 0.5) * 1.6) * 255));
      d[i * 4] = v; d[i * 4 + 1] = v * 0.99; d[i * 4 + 2] = v * 0.97; d[i * 4 + 3] = 255;
    }
    return (cache.td = dataTex(d, size));
  },
  waterNormal() {
    if (cache.wn) return cache.wn;
    const size = 512, rnd = mulberry32(5);
    const waves = [];
    for (let i = 0; i < 28; i++) {
      const kx = Math.round((rnd() * 2 - 1) * (2 + i)), ky = Math.round((rnd() * 2 - 1) * (2 + i));
      if (!kx && !ky) continue;
      waves.push({ kx, ky, a: 1 / Math.pow(Math.hypot(kx, ky), 1.35), p: rnd() * Math.PI * 2 });
    }
    const d = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      let dx = 0, dy = 0;
      for (const w of waves) {
        const ph = 2 * Math.PI * (w.kx * x + w.ky * y) / size + w.p;
        const c = Math.cos(ph) * w.a;
        dx += c * w.kx; dy += c * w.ky;
      }
      let nx = -dx * 0.06, ny = -dy * 0.06, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      const i = (y * size + x) * 4;
      d[i] = (nx / l * 0.5 + 0.5) * 255; d[i + 1] = (ny / l * 0.5 + 0.5) * 255; d[i + 2] = (nz / l * 0.5 + 0.5) * 255; d[i + 3] = 255;
    }
    return (cache.wn = dataTex(d, size));
  },
  // 2x2 atlas of soft cumulus puffs (alpha + baked shading in green channel)
  cloudAtlas() {
    if (cache.ca) return cache.ca;
    const size = 256, half = 128;
    const d = new Uint8Array(size * size * 4);
    const n = fbmTile(size, 6, 5, 77);
    for (let q = 0; q < 4; q++) {
      const ox = (q % 2) * half, oy = Math.floor(q / 2) * half;
      const rnd = mulberry32(100 + q);
      const blobs = [];
      for (let i = 0; i < 7; i++) blobs.push([0.3 + rnd() * 0.4, 0.32 + rnd() * 0.36, 0.14 + rnd() * 0.16]);
      for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) {
        const u = x / half, v = y / half;
        let a = 0;
        for (const b of blobs) { const r = Math.hypot(u - b[0], v - b[1]) / b[2]; a = Math.max(a, 1 - r * r); }
        const nn = n[(oy + y) * size + ox + x];
        a = Math.max(0, a * (0.65 + nn * 0.7) - 0.12);
        const edge = Math.min(1, Math.min(u, 1 - u, v, 1 - v) * 8);
        a *= edge;
        const i = ((oy + y) * size + ox + x) * 4;
        d[i] = 255; d[i + 1] = Math.min(255, (0.55 + 0.45 * nn) * 255); d[i + 2] = 255; d[i + 3] = Math.min(255, a * 300);
      }
    }
    const t = dataTex(d, size);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return (cache.ca = t);
  },
  smoke() {
    if (cache.sm) return cache.sm;
    const size = 128;
    const n = fbmTile(size, 5, 4, 31);
    const d = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const u = x / size - 0.5, v = y / size - 0.5;
      const r = Math.hypot(u, v) * 2;
      let a = Math.max(0, 1 - r);
      a = a * a * (3 - 2 * a);
      a *= 0.55 + n[y * size + x] * 0.9;
      const i = (y * size + x) * 4;
      const s = 200 + n[y * size + x] * 55;
      d[i] = s; d[i + 1] = s; d[i + 2] = s; d[i + 3] = Math.min(255, a * 255);
    }
    const t = dataTex(d, size);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return (cache.sm = t);
  },
  glow() {
    if (cache.gl) return cache.gl;
    const size = 64;
    const d = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const r = Math.hypot(x / size - 0.5, y / size - 0.5) * 2;
      const a = Math.max(0, 1 - r);
      const i = (y * size + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = Math.min(255, Math.pow(a, 1.8) * 255);
    }
    const t = dataTex(d, size);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return (cache.gl = t);
  },
  // soft round glow drawn on a canvas (used by light sprites)
  glowSprite() {
    if (cache.gs) return cache.gs;
    const [c, g] = canvas(64, 64);
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.25, 'rgba(255,255,255,0.55)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return (cache.gs = t);
  },
  runway(ap) {
    const key = 'rw' + ap.heading + ap.length;
    if (cache[key]) return cache[key];
    const W = 256, H = 4096;
    const [c, g] = canvas(W, H);
    const rnd = mulberry32(3);
    g.fillStyle = '#2a2b2d';
    g.fillRect(0, 0, W, H);
    // asphalt grain
    for (let i = 0; i < 52000; i++) {
      const v = 30 + rnd() * 40;
      g.fillStyle = `rgba(${v},${v},${v + 2},0.35)`;
      g.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 2, 1 + rnd() * 3);
    }
    // tyre marks near touchdown zones
    for (const end of [0, 1]) for (let i = 0; i < 60; i++) {
      const y0 = end ? H - 260 - rnd() * 500 : 260 + rnd() * 500;
      g.fillStyle = 'rgba(10,10,10,0.22)';
      g.fillRect(W / 2 - 30 + rnd() * 60, y0, 3 + rnd() * 6, 30 + rnd() * 90);
    }
    const ppm = H / ap.length; // pixels per metre along length
    const pw = W / ap.width;
    g.fillStyle = '#e8e8e2';
    // edge lines
    g.fillRect(1 * pw, 0, 0.9 * pw, H);
    g.fillRect(W - 1.9 * pw, 0, 0.9 * pw, H);
    // centreline dashes 30 m / 20 m gap
    for (let m = 100; m < ap.length - 100; m += 50) g.fillRect(W / 2 - 0.45 * pw, m * ppm, 0.9 * pw, 30 * ppm);
    // threshold piano keys + numbers at both ends
    const hdg = ap.heading;
    const num1 = String(Math.round(hdg / 10) % 36 || 36).padStart(2, '0');
    const num2 = String(Math.round(((hdg + 180) % 360) / 10) % 36 || 36).padStart(2, '0');
    const drawEnd = (flip, num) => {
      g.save();
      if (flip) { g.translate(W, H); g.rotate(Math.PI); }
      g.fillStyle = '#ecece6';
      for (let k = 0; k < 8; k++) {
        const x = 3 * pw + k * 4.6 * pw + (k >= 4 ? 4 * pw : 0);
        g.fillRect(x, H - 36 * ppm, 1.8 * pw, 30 * ppm);
      }
      // numbers
      g.save();
      g.translate(W / 2, H - 70 * ppm);
      g.scale(1, 18 * ppm / (W * 0.3));
      g.font = `bold ${Math.round(W * 0.3)}px Arial, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(num, 0, 0);
      g.restore();
      // aiming point and touchdown zone
      g.fillRect(W / 2 - 9 * pw, H - 400 * ppm, 4 * pw, 45 * ppm);
      g.fillRect(W / 2 + 5 * pw, H - 400 * ppm, 4 * pw, 45 * ppm);
      for (const [dist, cnt] of [[150, 3], [300, 3], [550, 2], [700, 2], [850, 1]]) {
        for (let k = 0; k < cnt; k++) {
          g.fillRect(W / 2 - (6 + k * 2) * pw, H - (dist + 22) * ppm, 1.2 * pw, 22 * ppm);
          g.fillRect(W / 2 + (5 + k * 2) * pw, H - (dist + 22) * ppm, 1.2 * pw, 22 * ppm);
        }
      }
      g.restore();
    };
    drawEnd(false, num1);
    drawEnd(true, num2);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = anisotropy;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return (cache[key] = t);
  },
  facade() {
    if (cache.fa) return cache.fa;
    const S = 256;
    const [c, g] = canvas(S, S);
    const [ce, ge] = canvas(S, S);
    const rnd = mulberry32(9);
    g.fillStyle = '#9a9a96'; g.fillRect(0, 0, S, S);
    ge.fillStyle = '#000'; ge.fillRect(0, 0, S, S);
    const cols = 8, rows = 8, cw = S / cols, rh = S / rows;
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
      const x = k * cw + cw * 0.18, y = r * rh + rh * 0.2, w = cw * 0.64, h = rh * 0.55;
      const t = 30 + rnd() * 40;
      g.fillStyle = `rgb(${t},${t + 8},${t + 18})`;
      g.fillRect(x, y, w, h);
      g.fillStyle = 'rgba(255,255,255,0.12)';
      g.fillRect(x, y, w, h * 0.3);
      if (rnd() < 0.42) {
        const warm = rnd();
        ge.fillStyle = warm < 0.7 ? `rgb(255,${200 + rnd() * 40},${120 + rnd() * 60})` : `rgb(${190 + rnd() * 40},${215 + rnd() * 30},255)`;
        ge.globalAlpha = 0.5 + rnd() * 0.5;
        ge.fillRect(x, y, w, h);
      }
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = anisotropy;
    const te = new THREE.CanvasTexture(ce);
    te.colorSpace = THREE.SRGBColorSpace; te.wrapS = te.wrapT = THREE.RepeatWrapping;
    return (cache.fa = { map: t, emissive: te });
  },
  // brushed metal / panel lines for aircraft skin (roughness variation)
  panels() {
    if (cache.pn) return cache.pn;
    const S = 512;
    const [c, g] = canvas(S, S);
    const rnd = mulberry32(21);
    g.fillStyle = '#808080'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 4000; i++) {
      const v = 110 + rnd() * 40;
      g.fillStyle = `rgba(${v},${v},${v},0.18)`;
      g.fillRect(rnd() * S, rnd() * S, 30 + rnd() * 90, 1);
    }
    g.strokeStyle = 'rgba(40,40,40,0.55)';
    g.lineWidth = 1.2;
    for (let x = 0; x <= S; x += 64) { g.beginPath(); g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, S); g.stroke(); }
    for (let y = 0; y <= S; y += 128) { g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(S, y + 0.5); g.stroke(); }
    g.fillStyle = 'rgba(50,50,50,0.45)';
    for (let x = 0; x <= S; x += 64) for (let y = 4; y < S; y += 8) g.fillRect(x + 3, y, 1.2, 1.2);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = anisotropy;
    return (cache.pn = t);
  },
  canvas,
};

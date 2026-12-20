// Terrain tile generator (module worker): heights, normals, surface classes,
// vertex colours and tree placement for one tile at one level of detail.
import { makeTerrain, S } from './heightfn.js';
import { Simplex, mulberry32, clamp } from '../core/math.js';

let T = null, map = null, nz = null;

function tile(msg) {
  const { tx, tz, segs, tileSize, wantTrees, treeDensity } = msg;
  const half = map.size / 2;
  const x0 = -half + tx * tileSize, z0 = -half + tz * tileSize;
  const step = tileSize / segs;
  const n = segs + 1, nb = segs + 3;
  const hb = new Float32Array(nb * nb);
  for (let j = 0; j < nb; j++) for (let i = 0; i < nb; i++) hb[j * nb + i] = T.height(x0 + (i - 1) * step, z0 + (j - 1) * step);
  const heights = new Float32Array(n * n), normals = new Float32Array(n * n * 3), colors = new Float32Array(n * n * 3);
  const classes = new Uint8Array(n * n);
  const P = map.palette;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, b = (j + 1) * nb + (i + 1);
    const h = hb[b];
    heights[k] = h;
    let nx = hb[b - 1] - hb[b + 1], ny = 2 * step, nzz = hb[b - nb] - hb[b + nb];
    const l = Math.hypot(nx, ny, nzz);
    nx /= l; ny /= l; nzz /= l;
    normals[k * 3] = nx; normals[k * 3 + 1] = ny; normals[k * 3 + 2] = nzz;
    const x = x0 + i * step, z = z0 + j * step;
    const c = T.classify(x, z, h, ny);
    classes[k] = c;
    const v1 = nz.noise2(x / 220, z / 220), v2 = nz.noise2(x / 1500, z / 1500), v3 = nz.noise2(x / 47, z / 47);
    let r, g, bl;
    const mix = (a, bb, t) => [a[0] + (bb[0] - a[0]) * t, a[1] + (bb[1] - a[1]) * t, a[2] + (bb[2] - a[2]) * t];
    let col;
    switch (c) {
      case S.water: {
        const wl = T.waterLevel(x, z);
        const d = clamp((wl - h) / 40, 0, 1);
        col = mix(P.seabed, [P.seabed[0] * 0.35, P.seabed[1] * 0.4, P.seabed[2] * 0.45], d);
        break;
      }
      case S.sand: col = mix(P.sand, [P.sand[0] * 0.9, P.sand[1] * 0.85, P.sand[2] * 0.75], v1 * 0.5 + 0.5); break;
      case S.grass: col = mix(P.grass, P.grass2, clamp(v2 * 0.8 + 0.5 + v1 * 0.3, 0, 1)); break;
      case S.forest: col = mix(P.forest, [P.forest[0] * 1.3, P.forest[1] * 1.25, P.forest[2] * 1.1], v1 * 0.5 + 0.5); break;
      case S.rock: col = mix(P.rock, P.rock2, clamp(v1 * 0.6 + 0.5 + v3 * 0.2, 0, 1)); break;
      case S.snow: col = mix(P.snow, [P.snow[0] * 0.86, P.snow[1] * 0.89, P.snow[2] * 0.95], clamp(1 - ny, 0, 1) * 2); break;
      case S.asphalt: col = [0.09, 0.09, 0.095]; break;
      case S.concrete: col = [0.5, 0.5, 0.48]; break;
      case S.urban: col = mix([0.3, 0.3, 0.3], [0.36, 0.38, 0.32], v1 * 0.5 + 0.5); break;
      case S.dirt: col = P.dirt; break;
      default: col = P.grass;
    }
    // soft blend toward rock on slopes, toward sand near shore
    if (c === S.grass || c === S.forest) {
      const rk = clamp((0.86 - ny) * 6, 0, 0.7);
      col = mix(col, P.rock2, rk);
    }
    const shade = 0.9 + 0.2 * v3;
    r = col[0] * shade; g = col[1] * shade; bl = col[2] * shade;
    colors[k * 3] = Math.pow(r, 2.2); colors[k * 3 + 1] = Math.pow(g, 2.2); colors[k * 3 + 2] = Math.pow(bl, 2.2);
  }
  let trees = null;
  if (wantTrees && treeDensity > 0) {
    const rnd = mulberry32((tx * 73856093) ^ (tz * 19349663) ^ map.seed);
    const sp = 17 / Math.sqrt(treeDensity);
    const out = [];
    const cnt = Math.floor(tileSize / sp);
    for (let jj = 0; jj < cnt; jj++) for (let ii = 0; ii < cnt; ii++) {
      const x = x0 + (ii + rnd()) * sp, z = z0 + (jj + rnd()) * sp;
      const fi = (x - x0) / step, fj = (z - z0) / step;
      const i = Math.min(segs - 1, Math.floor(fi)), j = Math.min(segs - 1, Math.floor(fj));
      const fx = fi - i, fz = fj - j;
      const a = heights[j * n + i], b = heights[j * n + i + 1], c = heights[(j + 1) * n + i], d = heights[(j + 1) * n + i + 1];
      const y = fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
      const k = Math.round(fj) * n + Math.round(fi);
      const cl = classes[k];
      let p = 0;
      if (cl === S.forest) p = 0.8;
      else if (cl === S.grass) p = map.forest < 0.1 ? 0.012 : 0.035;
      else if (cl === S.dirt || cl === S.sand) p = map.forest < 0.1 ? 0.01 : 0.0;
      if (normals[k * 3 + 1] < 0.8) p *= 0.3;
      if (rnd() > p) continue;
      const hn = nz.noise2(x / 900, z / 900);
      let type = map.forest < 0.1 ? 2 : (y > map.treeLine * 0.45 || hn > 0.25 ? 0 : 1);
      if (map.id === 'sierra' && hn < 0.6) type = 0;
      const sc = (0.75 + rnd() * 0.6) * (type === 2 ? 0.55 : 1);
      out.push(x, y, z, type, sc, rnd() * Math.PI * 2);
    }
    trees = new Float32Array(out);
  }
  const res = { type: 'tile', id: msg.id, tx, tz, segs, heights, normals, colors, classes, trees };
  const transfer = [heights.buffer, normals.buffer, colors.buffer, classes.buffer];
  if (trees) transfer.push(trees.buffer);
  postMessage(res, transfer);
}

function heightmap(msg) {
  // low-res whole-world height texture for the water shader (shore depth)
  const { res } = msg;
  const half = map.size / 2;
  const data = new Float32Array(res * res);
  for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
    const x = -half + (i + 0.5) / res * map.size, z = -half + (j + 0.5) / res * map.size;
    data[j * res + i] = T.height(x, z) - T.waterLevel(x, z);
  }
  postMessage({ type: 'heightmap', res, data }, [data.buffer]);
}

onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') { map = m.map; T = makeTerrain(map); nz = new Simplex(map.seed + 99); postMessage({ type: 'ready' }); }
  else if (m.type === 'tile') tile(m);
  else if (m.type === 'heightmap') heightmap(m);
};

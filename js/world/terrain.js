// Chunked LOD terrain. Tiles are generated in a worker; the finest LOD of each
// tile doubles as the collision heightfield so physics matches what you see.
import * as THREE from 'three';
import { makeTerrain, SURF, S } from './heightfn.js';
import { buildTreeGeometries } from './vegetation.js';
import { textures } from '../core/textures.js';

const TILE = 2000;

export class Terrain {
  constructor(scene, map, quality) {
    this.scene = scene;
    this.map = map;
    this.fn = makeTerrain(map);
    this.n = Math.round(map.size / TILE);
    this.half = map.size / 2;
    this.tiles = new Map();
    this.pending = 0;
    this.queue = [];
    this.group = new THREE.Group();
    this.group.name = 'terrain';
    scene.add(this.group);
    this.treeGroup = new THREE.Group();
    scene.add(this.treeGroup);
    this.setQuality(quality);
    this.material = this._material();
    this.indexCache = new Map();
    this.ready = false;
    this.destroyedTrees = new Set();
    const tg = buildTreeGeometries();
    this.treeGeo = tg.hi; this.treeGeoLo = tg.lo;
    this.treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
    this.worker = new Worker(new URL('./terrainWorker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e) => this._onMessage(e.data);
    this.worker.onerror = (e) => console.error('terrain worker', e.message || e);
    this.worker.postMessage({ type: 'init', map });
    this.workerReady = false;
    this.heightTex = null;
    this.onHeightmap = null;
    this._nextId = 1;
    this.focus = [new THREE.Vector3(), new THREE.Vector3()];
  }

  setQuality(q) {
    const Q = {
      low: { segs: [64, 32, 16, 8], dist: [2500, 6000, 11000], view: 17000, trees: 0.35, treeDist: 2600 },
      medium: { segs: [96, 48, 24, 12], dist: [3000, 7000, 13000], view: 22000, trees: 0.6, treeDist: 3200 },
      high: { segs: [128, 64, 32, 16], dist: [3500, 8000, 15000], view: 27000, trees: 0.85, treeDist: 4200 },
      ultra: { segs: [128, 64, 32, 16], dist: [4500, 9500, 17000], view: 30000, trees: 1.1, treeDist: 5200 },
    }[q] || null;
    const changed = this.Q && this.Q.segs[0] !== Q.segs[0];
    this.Q = Q;
    if (changed) this.reset();
  }
  reset() {
    for (const t of this.tiles.values()) this._disposeTile(t);
    this.tiles.clear();
  }

  _material() {
    const det = textures.terrainDetail();
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, map: det, roughness: 0.94, metalness: 0 });
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
          vec3 d1 = texture2D(map, vMapUv).rgb;
          vec3 d2 = texture2D(map, vMapUv * 0.071 + 0.37).rgb;
          vec3 d3 = texture2D(map, vMapUv * 4.3).rgb;
          float fd = clamp(vViewPosition.z / 2500.0, 0.0, 1.0);
          vec3 det = mix(d1 * d2 * mix(d3, vec3(0.5), clamp(vViewPosition.z/150.0,0.0,1.0)) * 8.0, d2 * 2.0, fd);
          diffuseColor.rgb *= mix(vec3(1.0), clamp(det, 0.5, 1.5), 0.55);
        #endif`,
      );
    };
    return m;
  }

  _indices(segs) {
    if (this.indexCache.has(segs)) return this.indexCache.get(segs);
    const n = segs + 1;
    const idx = [];
    for (let j = 0; j < segs; j++) for (let i = 0; i < segs; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    // skirts: 4 edges, extra ring of vertices after the grid
    const base = n * n;
    const edge = (k) => base + k;
    // edge vertex order: top row (j=0), bottom row (j=segs), left col (i=0), right col (i=segs)
    for (let i = 0; i < segs; i++) {
      // top: grid j=0
      let a = i, b = i + 1, sa = edge(i), sb = edge(i + 1);
      idx.push(a, b, sa, b, sb, sa);
      // bottom
      a = segs * n + i; b = a + 1; sa = edge(n + i); sb = edge(n + i + 1);
      idx.push(a, sa, b, b, sa, sb);
      // left: i=0, j
      a = i * n; b = (i + 1) * n; sa = edge(2 * n + i); sb = edge(2 * n + i + 1);
      idx.push(a, sa, b, b, sa, sb);
      // right
      a = i * n + segs; b = (i + 1) * n + segs; sa = edge(3 * n + i); sb = edge(3 * n + i + 1);
      idx.push(a, b, sa, b, sb, sa);
    }
    const attr = new THREE.Uint32BufferAttribute(idx, 1);
    this.indexCache.set(segs, attr);
    return attr;
  }

  _buildGeometry(r) {
    const { tx, tz, segs, heights, normals, colors } = r;
    const n = segs + 1, step = TILE / segs;
    const x0 = -this.half + tx * TILE, z0 = -this.half + tz * TILE;
    const vc = n * n + 4 * n;
    const pos = new Float32Array(vc * 3), nor = new Float32Array(vc * 3), col = new Float32Array(vc * 3), uv = new Float32Array(vc * 2);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i, x = x0 + i * step, z = z0 + j * step;
      pos[k * 3] = x; pos[k * 3 + 1] = heights[k]; pos[k * 3 + 2] = z;
      uv[k * 2] = x / 14; uv[k * 2 + 1] = z / 14;
    }
    nor.set(normals);
    col.set(colors);
    const skirt = 18 + step * 0.8;
    const put = (dst, src) => {
      pos[dst * 3] = pos[src * 3]; pos[dst * 3 + 1] = pos[src * 3 + 1] - skirt; pos[dst * 3 + 2] = pos[src * 3 + 2];
      nor[dst * 3] = nor[src * 3]; nor[dst * 3 + 1] = nor[src * 3 + 1]; nor[dst * 3 + 2] = nor[src * 3 + 2];
      col[dst * 3] = col[src * 3] * 0.8; col[dst * 3 + 1] = col[src * 3 + 1] * 0.8; col[dst * 3 + 2] = col[src * 3 + 2] * 0.8;
      uv[dst * 2] = uv[src * 2]; uv[dst * 2 + 1] = uv[src * 2 + 1];
    };
    const base = n * n;
    for (let i = 0; i < n; i++) {
      put(base + i, i);
      put(base + n + i, segs * n + i);
      put(base + 2 * n + i, i * n);
      put(base + 3 * n + i, i * n + segs);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(this._indices(segs));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }

  _key(tx, tz) { return tx + ',' + tz; }
  _tile(tx, tz) {
    const k = this._key(tx, tz);
    let t = this.tiles.get(k);
    if (!t) {
      t = { tx, tz, key: k, meshes: [null, null, null, null], pending: [false, false, false, false], shown: -1, col: null, trees: null, treeMeshes: null, wantLod: 3, cx: -this.half + (tx + 0.5) * TILE, cz: -this.half + (tz + 0.5) * TILE };
      this.tiles.set(k, t);
    }
    return t;
  }

  _request(t, lod, priority) {
    if (t.pending[lod] || t.meshes[lod]) return;
    t.pending[lod] = true;
    this.queue.push({ t, lod, priority });
  }

  _pump() {
    if (!this.workerReady) return;
    this.queue.sort((a, b) => a.priority - b.priority);
    while (this.pending < 6 && this.queue.length) {
      const { t, lod } = this.queue.shift();
      this.pending++;
      const segs = this.Q.segs[lod];
      this.worker.postMessage({ type: 'tile', id: t.key + '|' + lod, tx: t.tx, tz: t.tz, segs, tileSize: TILE, wantTrees: lod === 0, treeDensity: this.Q.trees });
    }
  }

  _onMessage(r) {
    if (r.type === 'ready') {
      this.workerReady = true;
      this.worker.postMessage({ type: 'heightmap', res: 384 });
      this._pump();
      return;
    }
    if (r.type === 'heightmap') {
      const d = new Uint8Array(r.res * r.res * 4);
      for (let i = 0; i < r.res * r.res; i++) {
        const v = Math.max(0, Math.min(255, Math.round(((r.data[i] + 80) / 120) * 255)));
        d[i * 4] = v; d[i * 4 + 1] = v; d[i * 4 + 2] = v; d[i * 4 + 3] = 255;
      }
      const tex = new THREE.DataTexture(d, r.res, r.res, THREE.RGBAFormat);
      tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
      tex.needsUpdate = true;
      this.heightTex = tex;
      if (this.onHeightmap) this.onHeightmap(tex);
      return;
    }
    if (r.type !== 'tile') return;
    this.pending--;
    const [key, lodS] = r.id.split('|');
    const lod = +lodS;
    const t = this.tiles.get(key);
    if (!t) { this._pump(); return; }
    t.pending[lod] = false;
    if (r.segs !== this.Q.segs[lod]) { this._pump(); return; }
    const g = this._buildGeometry(r);
    const mesh = new THREE.Mesh(g, this.material);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    this.group.add(mesh);
    t.meshes[lod] = mesh;
    if (lod === 0) {
      t.col = { segs: r.segs, heights: r.heights, classes: r.classes, step: TILE / r.segs, x0: -this.half + t.tx * TILE, z0: -this.half + t.tz * TILE };
      if (r.trees) this._buildTrees(t, r.trees);
    }
    this._pump();
  }

  _buildTrees(t, arr) {
    // trees are split into 2x2 cells per tile so near cells can use the
    // detailed model (and cast shadows) while far ones stay light
    const x0 = t.cx - TILE / 2, z0 = t.cz - TILE / 2, H = TILE / 2;
    const cellOf = (x, z) => Math.min(1, Math.max(0, Math.floor((x - x0) / H))) + 2 * Math.min(1, Math.max(0, Math.floor((z - z0) / H)));
    const counts = new Array(12).fill(0);
    for (let i = 0; i < arr.length; i += 6) counts[cellOf(arr[i], arr[i + 2]) * 3 + arr[i + 3]]++;
    const list = [];
    const grid = new Map();
    const meshes = [];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    const idx = new Array(12).fill(0);
    for (let c = 0; c < 12; c++) {
      if (!counts[c]) { meshes.push(null); continue; }
      const type = c % 3, cell = (c / 3) | 0;
      const im = new THREE.InstancedMesh(this.treeGeoLo[type], this.treeMat, counts[c]);
      im.castShadow = false;
      im.receiveShadow = false;
      im.userData = { type, cx: x0 + ((cell % 2) + 0.5) * H, cz: z0 + (((cell / 2) | 0) + 0.5) * H, hi: false };
      meshes.push(im);
    }
    for (let i = 0; i < arr.length; i += 6) {
      const type = arr[i + 3], sc = arr[i + 4];
      const c = cellOf(arr[i], arr[i + 2]) * 3 + type;
      const im = meshes[c];
      const k = idx[c]++;
      p.set(arr[i], arr[i + 1] - 0.3, arr[i + 2]);
      q.setFromAxisAngle(up, arr[i + 5]);
      const hs = sc * (0.85 + ((i * 7919) % 100) / 400);
      s.set(sc, hs, sc);
      m.compose(p, q, s);
      im.setMatrixAt(k, m);
      const v = 0.8 + ((i * 104729) % 100) / 250;
      col.setRGB(v, v * (0.95 + ((i * 31) % 10) / 100), v * 0.9);
      im.setColorAt(k, col);
      const tree = { id: t.key + ':' + i, x: p.x, y: arr[i + 1], z: p.z, h: (type === 0 ? 17 : type === 1 ? 13 : 4) * hs, r: (type === 0 ? 2.6 : type === 1 ? 3.6 : 1.6) * sc, type, mesh: im, index: k, alive: true };
      list.push(tree);
      const gk = Math.floor(p.x / 32) + ',' + Math.floor(p.z / 32);
      let cell = grid.get(gk);
      if (!cell) grid.set(gk, (cell = []));
      cell.push(tree);
      if (this.destroyedTrees.has(tree.id)) this._hideTree(tree);
    }
    for (const im of meshes) if (im) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
      im.visible = false;
      this.treeGroup.add(im);
    }
    t.trees = { list, grid };
    t.treeMeshes = meshes;
  }

  _hideTree(tree) {
    tree.alive = false;
    const m = new THREE.Matrix4().makeScale(0, 0, 0);
    tree.mesh.setMatrixAt(tree.index, m);
    tree.mesh.instanceMatrix.needsUpdate = true;
  }
  destroyTree(tree) {
    if (!tree.alive) return;
    this.destroyedTrees.add(tree.id);
    this._hideTree(tree);
  }
  restoreTrees() {
    this.destroyedTrees.clear();
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    for (const t of this.tiles.values()) if (t.trees) {
      // rebuild from scratch is simplest: rebuilding requires original data, so re-request lod0
      let any = false;
      for (const tr of t.trees.list) if (!tr.alive) any = true;
      if (any) {
        for (const im of t.treeMeshes) if (im) { this.treeGroup.remove(im); im.dispose(); }
        t.trees = null; t.treeMeshes = null;
        if (t.meshes[0]) { this.group.remove(t.meshes[0]); t.meshes[0].geometry.dispose(); t.meshes[0] = null; t.shown = -1; }
      }
    }
  }

  _disposeTile(t) {
    for (const m of t.meshes) if (m) { this.group.remove(m); m.geometry.dispose(); }
    if (t.treeMeshes) for (const im of t.treeMeshes) if (im) { this.treeGroup.remove(im); im.dispose(); }
  }

  // focus[0] = camera, focus[1] = aircraft
  update(camPos, acPos) {
    const Q = this.Q;
    let need = 0, have = 0;
    for (let tz = 0; tz < this.n; tz++) for (let tx = 0; tx < this.n; tx++) {
      const cx = -this.half + (tx + 0.5) * TILE, cz = -this.half + (tz + 0.5) * TILE;
      const dx = Math.max(0, Math.abs(camPos.x - cx) - TILE / 2), dz = Math.max(0, Math.abs(camPos.z - cz) - TILE / 2);
      const d = Math.hypot(dx, dz, Math.max(0, camPos.y - 3000) * 0.5);
      const ax = Math.max(0, Math.abs(acPos.x - cx) - TILE / 2), az = Math.max(0, Math.abs(acPos.z - cz) - TILE / 2);
      const da = Math.hypot(ax, az);
      const k = this._key(tx, tz);
      let t = this.tiles.get(k);
      if (d > Q.view && da > 2500) {
        if (t && t.shown >= 0) { t.meshes[t.shown].visible = false; t.shown = -1; }
        if (t && t.treeMeshes) for (const im of t.treeMeshes) if (im) im.visible = false;
        continue;
      }
      t = this._tile(tx, tz);
      let lod = d < Q.dist[0] ? 0 : d < Q.dist[1] ? 1 : d < Q.dist[2] ? 2 : 3;
      t.wantLod = lod;
      // collision data near the aircraft
      if (da < 2600 && !t.col) this._request(t, 0, da - 100000);
      if (d <= Q.view) {
        need++;
        this._request(t, lod, d);
        // choose best available: wanted, else nearest coarser, else any finer
        let show = -1;
        if (t.meshes[lod]) show = lod;
        else {
          for (let l = lod + 1; l < 4 && show < 0; l++) if (t.meshes[l]) show = l;
          for (let l = lod - 1; l >= 0 && show < 0; l--) if (t.meshes[l]) show = l;
          if (show < 0) this._request(t, 3, d - 50000);
        }
        if (show >= 0) have++;
        if (show !== t.shown) {
          if (t.shown >= 0 && t.meshes[t.shown]) t.meshes[t.shown].visible = false;
          if (show >= 0) t.meshes[show].visible = true;
          t.shown = show;
        }
        // free finer meshes that are far away (keep collision data)
        for (let l = 0; l < lod - 1; l++) if (t.meshes[l] && l !== show) { this.group.remove(t.meshes[l]); t.meshes[l].geometry.dispose(); t.meshes[l] = null; }
      } else if (t.shown >= 0) { t.meshes[t.shown].visible = false; t.shown = -1; }
      if (t.treeMeshes) {
        const high = camPos.y < 9000;
        for (const im of t.treeMeshes) if (im) {
          const u = im.userData;
          const dc = Math.hypot(camPos.x - u.cx, camPos.z - u.cz);
          im.visible = high && dc < Q.treeDist + TILE * 0.36;
          // detailed model and shadows only for the cells around the viewer
          const hi = im.visible && dc < TILE * 0.36 + 450 && camPos.y < 1500;
          if (hi !== u.hi) { u.hi = hi; im.geometry = hi ? this.treeGeo[u.type] : this.treeGeoLo[u.type]; im.castShadow = hi; }
        }
      } else if (d < Q.treeDist && !t.trees && !t.meshes[0]) this._request(t, 0, d);
    }
    this.progress = need ? have / need : 1;
    this._pump();
    return this.progress;
  }

  // ------------------------------------------------------------- queries
  tileAt(x, z) {
    const tx = Math.floor((x + this.half) / TILE), tz = Math.floor((z + this.half) / TILE);
    if (tx < 0 || tz < 0 || tx >= this.n || tz >= this.n) return null;
    return this.tiles.get(this._key(tx, tz));
  }

  // Ground query: height, normal, surface name, water level.
  ground(x, z, out) {
    const t = this.tileAt(x, z);
    const wl = this.fn.waterLevel(x, z);
    out.wl = wl;
    if (t && t.col) {
      const c = t.col, n = c.segs + 1;
      const fi = (x - c.x0) / c.step, fj = (z - c.z0) / c.step;
      const i = Math.min(c.segs - 1, Math.max(0, Math.floor(fi))), j = Math.min(c.segs - 1, Math.max(0, Math.floor(fj)));
      const fx = fi - i, fz = fj - j;
      const H = c.heights;
      const a = H[j * n + i], b = H[j * n + i + 1], cc = H[(j + 1) * n + i], d = H[(j + 1) * n + i + 1];
      let h, nx, ny, nz;
      const st = c.step;
      if (fx + fz <= 1) {
        h = a + (b - a) * fx + (cc - a) * fz;
        nx = -(b - a); ny = st; nz = -(cc - a);
      } else {
        h = d + (cc - d) * (1 - fx) + (b - d) * (1 - fz);
        nx = -(d - cc); ny = st; nz = -(d - b);
      }
      const l = Math.hypot(nx, ny, nz);
      out.h = h; out.nx = nx / l; out.ny = ny / l; out.nz = nz / l;
      const cls = c.classes[Math.round(fj) * n + Math.round(fi)];
      out.surface = h < wl - 0.2 ? 'water' : SURF[cls === S.water ? S.sand : cls];
      return out;
    }
    // analytic fallback
    const h = this.fn.height(x, z), e = 3;
    const hx = this.fn.height(x + e, z), hz = this.fn.height(x, z + e);
    let nx = -(hx - h), ny = e, nz = -(hz - h);
    const l = Math.hypot(nx, ny, nz);
    out.h = h; out.nx = nx / l; out.ny = ny / l; out.nz = nz / l;
    out.surface = h < wl - 0.2 ? 'water' : SURF[this.fn.classify(x, z, h, out.ny)];
    if (out.surface === 'water' && h >= wl - 0.2) out.surface = 'sand';
    return out;
  }

  // trees near a world point (for collision)
  treeAt(x, y, z) {
    const t = this.tileAt(x, z);
    if (!t || !t.trees) return null;
    const cell = t.trees.grid.get(Math.floor(x / 32) + ',' + Math.floor(z / 32));
    if (!cell) return null;
    for (const tr of cell) {
      if (!tr.alive) continue;
      if (y > tr.y + tr.h || y < tr.y - 1) continue;
      const dx = x - tr.x, dz = z - tr.z;
      const rr = tr.r * (tr.type === 0 ? Math.max(0.25, 1 - (y - tr.y) / tr.h) : 1);
      if (dx * dx + dz * dz < rr * rr) return tr;
    }
    return null;
  }

  dispose() {
    this.worker.terminate();
    this.reset();
    this.scene.remove(this.group);
    this.scene.remove(this.treeGroup);
    this.material.dispose();
  }
}

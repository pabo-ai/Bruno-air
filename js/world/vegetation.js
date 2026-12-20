// Low-poly tree models (conifer, broadleaf, shrub) with baked vertex colours.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/math.js';

function colorize(g, c, jitter, rnd, ao = true) {
  g = g.index ? g.toNonIndexed() : g;
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  let ymin = Infinity, ymax = -Infinity;
  for (let i = 0; i < pos.count; i++) { ymin = Math.min(ymin, pos.getY(i)); ymax = Math.max(ymax, pos.getY(i)); }
  for (let i = 0; i < pos.count; i += 3) {
    const j = 1 + (rnd() - 0.5) * jitter;
    for (let k = 0; k < 3; k++) {
      const y = pos.getY(i + k);
      const a = ao ? 0.55 + 0.45 * ((y - ymin) / Math.max(0.01, ymax - ymin)) : 1;
      col[(i + k) * 3] = c[0] * j * a; col[(i + k) * 3 + 1] = c[1] * j * a; col[(i + k) * 3 + 2] = c[2] * j * a;
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g;
}
function jiggle(g, amt, rnd) {
  const p = g.attributes.position;
  const map = new Map();
  for (let i = 0; i < p.count; i++) {
    const k = p.getX(i).toFixed(3) + ',' + p.getY(i).toFixed(3) + ',' + p.getZ(i).toFixed(3);
    let o = map.get(k);
    if (!o) map.set(k, (o = [(rnd() - 0.5) * amt, (rnd() - 0.5) * amt, (rnd() - 0.5) * amt]));
    p.setXYZ(i, p.getX(i) + o[0], p.getY(i) + o[1], p.getZ(i) + o[2]);
  }
  g.computeVertexNormals();
  return g;
}

// Two levels of detail: index 0..2 near (conifer, broadleaf, shrub), and a
// much lighter set for trees further away.
export function buildTreeGeometries() {
  return { hi: buildSet(false), lo: buildSet(true) };
}
function buildSet(lo) {
  const rnd = mulberry32(42);
  const bark = [0.24, 0.17, 0.11];
  // conifer
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.22, 0.4, 4, lo ? 4 : 6, 1, true).translate(0, 2, 0);
  parts.push(colorize(trunk, bark, 0.1, rnd));
  const layers = lo ? [[2.8, 8.5, 2.4], [1.7, 7.5, 8.6]] : [[2.9, 6.5, 2.4], [2.3, 5.6, 6.2], [1.7, 5.0, 9.6], [1.05, 4.2, 12.6]];
  for (const [r, h, y] of layers) {
    let c = new THREE.ConeGeometry(r, h, lo ? 5 : 7, 1, true).translate(0, y + h / 2, 0);
    c = jiggle(c.toNonIndexed(), 0.5, rnd);
    parts.push(colorize(c, [0.07, 0.16, 0.08], 0.3, rnd));
  }
  const conifer = mergeGeometries(parts);
  conifer.computeVertexNormals();
  // broadleaf
  const p2 = [];
  p2.push(colorize(new THREE.CylinderGeometry(0.28, 0.45, 5.5, lo ? 4 : 6, 1, true).translate(0, 2.75, 0), bark, 0.1, rnd));
  const blobs = lo ? [[0, 8.4, 0, 4.4], [0.4, 10.4, -0.3, 3.0]] : [[0, 8.6, 0, 3.9], [1.9, 7.4, 0.7, 2.8], [-1.6, 7.6, -0.9, 3.0], [0.3, 10.6, -0.3, 2.6], [-0.4, 7.2, 1.8, 2.4]];
  for (const [x, y, z, r] of blobs) {
    let s = new THREE.IcosahedronGeometry(r, 0).scale(1, 0.85, 1).translate(x, y, z);
    s = jiggle(s.toNonIndexed(), r * 0.35, rnd);
    p2.push(colorize(s, [0.13, 0.24, 0.08], 0.35, rnd));
  }
  const broad = mergeGeometries(p2);
  // shrub / desert bush
  const p3 = [];
  for (const [x, y, z, r] of lo ? [[0, 1.3, 0, 1.9]] : [[0, 1.4, 0, 1.6], [0.9, 1.1, 0.4, 1.1], [-0.8, 1.0, -0.3, 1.2]]) {
    let s = new THREE.IcosahedronGeometry(r, 0).scale(1, 0.8, 1).translate(x, y, z);
    s = jiggle(s.toNonIndexed(), r * 0.4, rnd);
    p3.push(colorize(s, [0.28, 0.3, 0.14], 0.35, rnd));
  }
  const shrub = mergeGeometries(p3);
  for (const g of [conifer, broad, shrub]) { g.computeBoundingSphere(); g.computeBoundingBox(); }
  return [conifer, broad, shrub];
}

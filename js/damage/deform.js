// Soft-body inspired plastic deformation for aircraft meshes.
// Impacts push vertices along the impact direction with a smooth falloff,
// add crumple noise, clamp total strain and darken the area (scrapes/soot).
// All operations are deterministic (seeded) so replays can rebuild them.
import * as THREE from 'three';

const _inv = new THREE.Matrix4(), _p = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion();

function hash(i, s) {
  let h = (i * 374761393 + s * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// pointRoot/dirRoot are in the aircraft model-root (design) frame.
export function deformMesh(mesh, rootObj, pointRoot, dirRoot, amount, radius, seed, opts = {}) {
  const geo = mesh.geometry;
  const pos = geo.attributes.position;
  const orig = mesh.userData.orig;
  if (!orig) return false;
  // transform into mesh local frame (relative to root)
  mesh.updateWorldMatrix(true, false);
  rootObj.updateWorldMatrix(true, false);
  _inv.copy(mesh.matrixWorld).invert().multiply(rootObj.matrixWorld);
  _p.copy(pointRoot).applyMatrix4(_inv);
  _q.setFromRotationMatrix(_inv);
  _d.copy(dirRoot).applyQuaternion(_q).normalize();
  if (!isFinite(amount) || !isFinite(radius) || !isFinite(_p.x + _p.y + _p.z) || !isFinite(_d.x + _d.y + _d.z)) return false;
  const r2 = radius * radius;
  const maxStrain = opts.maxStrain || radius * 0.6;
  const arr = pos.array;
  const col = geo.attributes.color;
  let touched = 0;
  // perpendicular basis for crumple noise
  const t1 = new THREE.Vector3().crossVectors(_d, Math.abs(_d.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
  const t2 = new THREE.Vector3().crossVectors(_d, t1);
  for (let i = 0; i < pos.count; i++) {
    const x = arr[i * 3], y = arr[i * 3 + 1], z = arr[i * 3 + 2];
    const dx = x - _p.x, dy = y - _p.y, dz = z - _p.z;
    const dd = dx * dx + dy * dy + dz * dz;
    if (dd > r2) continue;
    const f = 1 - Math.sqrt(dd) / radius;
    const fall = f * f * (3 - 2 * f);
    const n = 0.55 + hash(i, seed) * 0.9;
    const c1 = (hash(i, seed + 7) - 0.5) * amount * 0.5 * fall;
    const c2 = (hash(i, seed + 13) - 0.5) * amount * 0.5 * fall;
    let nx = x + _d.x * amount * fall * n + t1.x * c1 + t2.x * c2;
    let ny = y + _d.y * amount * fall * n + t1.y * c1 + t2.y * c2;
    let nz = z + _d.z * amount * fall * n + t1.z * c1 + t2.z * c2;
    // clamp accumulated strain relative to the undeformed shape
    const ox = orig[i * 3], oy = orig[i * 3 + 1], oz = orig[i * 3 + 2];
    const sx = nx - ox, sy = ny - oy, sz = nz - oz;
    const sl = Math.hypot(sx, sy, sz);
    if (sl > maxStrain) { const k = maxStrain / sl; nx = ox + sx * k; ny = oy + sy * k; nz = oz + sz * k; }
    arr[i * 3] = nx; arr[i * 3 + 1] = ny; arr[i * 3 + 2] = nz;
    if (col) {
      const dark = 1 - (opts.soot || 0.35) * fall;
      const cs = col.itemSize;
      col.array[i * cs] *= dark; col.array[i * cs + 1] *= dark; col.array[i * cs + 2] *= dark;
    }
    touched++;
  }
  if (touched) {
    pos.needsUpdate = true;
    if (col) col.needsUpdate = true;
    mesh.userData.dirtyNormals = true;
  }
  return touched > 0;
}

export function finishDeform(mesh) {
  if (!mesh.userData.dirtyNormals) return;
  mesh.userData.dirtyNormals = false;
  mesh.geometry.computeVertexNormals();
  mesh.geometry.computeBoundingSphere();
}

// Tear a ragged hole in a mesh: triangles near the point are collapsed so the
// cabin liner / structure behind shows through. Returns the triangle ids that
// were torn (so the caller can turn them into flying skin panels).
export function tearMesh(mesh, rootObj, pointRoot, radius, seed) {
  const geo = mesh.geometry;
  if (!geo.index || !mesh.userData.orig) return null;
  if (!mesh.userData.origIndex) mesh.userData.origIndex = geo.index.array.slice();
  mesh.updateWorldMatrix(true, false);
  rootObj.updateWorldMatrix(true, false);
  _inv.copy(mesh.matrixWorld).invert().multiply(rootObj.matrixWorld);
  _p.copy(pointRoot).applyMatrix4(_inv);
  if (!isFinite(_p.x + _p.y + _p.z) || !isFinite(radius)) return null;
  const ix = geo.index.array, P = geo.attributes.position.array;
  const torn = [];
  const r2 = radius * radius * 1.3;
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t], b = ix[t + 1], c = ix[t + 2];
    if (a === b && b === c) continue;
    const cx = (P[a * 3] + P[b * 3] + P[c * 3]) / 3, cy = (P[a * 3 + 1] + P[b * 3 + 1] + P[c * 3 + 1]) / 3, cz = (P[a * 3 + 2] + P[b * 3 + 2] + P[c * 3 + 2]) / 3;
    const dx = cx - _p.x, dy = cy - _p.y, dz = cz - _p.z;
    const dd = dx * dx + dy * dy + dz * dz;
    if (dd > r2) continue;
    // ragged edge: per-triangle random reach, plus jagged lobes around the hole
    const ang = Math.atan2(dy, dx) * 3 + Math.atan2(dz, dx) * 2;
    const reach = radius * (0.45 + 0.55 * hash(t / 3, seed) + 0.18 * Math.sin(ang + seed));
    if (dd > reach * reach) continue;
    torn.push(t / 3);
  }
  return torn;
}
// Shred the rim of a tear: skin around the hole is bent in and out into
// ragged petals and spikes (deterministic, so replays rebuild it exactly).
export function shredEdges(mesh, rootObj, pointRoot, radius, seed) {
  const geo = mesh.geometry, P = geo.attributes.position, N = geo.attributes.normal;
  if (!N || !mesh.userData.orig) return false;
  mesh.updateWorldMatrix(true, false);
  rootObj.updateWorldMatrix(true, false);
  _inv.copy(mesh.matrixWorld).invert().multiply(rootObj.matrixWorld);
  _p.copy(pointRoot).applyMatrix4(_inv);
  if (!isFinite(_p.x + _p.y + _p.z) || !isFinite(radius)) return false;
  const a = P.array, n = N.array, r0 = radius * 0.4, r1 = radius * 1.55;
  let touched = 0;
  for (let i = 0; i < P.count; i++) {
    const dx = a[i * 3] - _p.x, dy = a[i * 3 + 1] - _p.y, dz = a[i * 3 + 2] - _p.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d > r1 || d < r0 * 0.5) continue;
    const f = 1 - Math.max(0, d - r0) / (r1 - r0);
    const h1 = hash(i, seed + 31), h2 = hash(i, seed + 57), h3 = hash(i, seed + 83);
    // petals mostly fold inward, some spike outward; plus sideways tearing
    const out = (h1 - 0.62) * 0.75 * radius * f;
    const tw = 0.22 * radius * f;
    a[i * 3] += n[i * 3] * out + (h2 - 0.5) * tw;
    a[i * 3 + 1] += n[i * 3 + 1] * out + (h3 - 0.5) * tw;
    a[i * 3 + 2] += n[i * 3 + 2] * out + (h2 - h3) * tw;
    touched++;
  }
  if (touched) { P.needsUpdate = true; mesh.userData.dirtyNormals = true; }
  return touched > 0;
}
export function collapseTris(mesh, tris) {
  const ix = mesh.geometry.index.array;
  for (const t of tris) { const a = ix[t * 3]; ix[t * 3 + 1] = a; ix[t * 3 + 2] = a; }
  mesh.geometry.index.needsUpdate = true;
}

export function resetMesh(mesh) {
  if (mesh.userData.origIndex) { mesh.geometry.index.array.set(mesh.userData.origIndex); mesh.geometry.index.needsUpdate = true; }
  const o = mesh.userData.orig;
  if (!o) return;
  mesh.geometry.attributes.position.array.set(o);
  mesh.geometry.attributes.position.needsUpdate = true;
  if (mesh.userData.origColor && mesh.geometry.attributes.color) {
    mesh.geometry.attributes.color.array.set(mesh.userData.origColor);
    mesh.geometry.attributes.color.needsUpdate = true;
  }
  mesh.geometry.computeVertexNormals();
}

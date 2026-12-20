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
      col.array[i * 3] *= dark; col.array[i * 3 + 1] *= dark; col.array[i * 3 + 2] *= dark;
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

export function resetMesh(mesh) {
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

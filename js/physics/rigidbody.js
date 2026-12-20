// 6-DOF rigid body with diagonal inertia (body frame: +X right, +Y up, -Z forward)
// and a small sequential-impulse contact solver shared by aircraft and debris.
import * as THREE from 'three';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
const _qi = new THREE.Quaternion(), _dq = new THREE.Quaternion();

export class RigidBody {
  constructor(mass = 1, inertia = new THREE.Vector3(1, 1, 1)) {
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.q = new THREE.Quaternion();
    this.w = new THREE.Vector3(); // body-frame angular velocity (rad/s)
    this.force = new THREE.Vector3(); // world
    this.torque = new THREE.Vector3(); // body
    this.setMass(mass, inertia);
    this.linDamp = 0;
    this.angDamp = 0;
  }
  setMass(m, I) {
    this.mass = m;
    this.invMass = 1 / m;
    this.I = I.clone();
    this.invI = new THREE.Vector3(1 / I.x, 1 / I.y, 1 / I.z);
  }
  clearForces() { this.force.set(0, 0, 0); this.torque.set(0, 0, 0); }
  toWorldDir(vb, out) { return out.copy(vb).applyQuaternion(this.q); }
  toBodyDir(vw, out) { _qi.copy(this.q).invert(); return out.copy(vw).applyQuaternion(_qi); }
  toWorldPoint(rb, out) { return out.copy(rb).applyQuaternion(this.q).add(this.pos); }
  // Velocity of a body-frame point, in world frame.
  pointVelocity(rb, out) {
    out.copy(this.w).cross(rb).applyQuaternion(this.q);
    return out.add(this.vel);
  }
  addForceBodyAt(Fb, rb) {
    this.force.add(_v.copy(Fb).applyQuaternion(this.q));
    this.torque.add(_v2.copy(rb).cross(Fb));
  }
  addForceWorldAt(Fw, rb) {
    this.force.add(Fw);
    this.toBodyDir(Fw, _v);
    this.torque.add(_v2.copy(rb).cross(_v));
  }
  applyImpulseWorldAt(Jw, rb) {
    this.vel.addScaledVector(Jw, this.invMass);
    this.toBodyDir(Jw, _v);
    _v2.copy(rb).cross(_v);
    this.w.x += _v2.x * this.invI.x;
    this.w.y += _v2.y * this.invI.y;
    this.w.z += _v2.z * this.invI.z;
  }
  // Effective inverse mass along world direction n at body point rb.
  effInvMass(nw, rb) {
    this.toBodyDir(nw, _v);
    _v2.copy(rb).cross(_v);
    _v2.x *= this.invI.x; _v2.y *= this.invI.y; _v2.z *= this.invI.z;
    _v3.copy(_v2).cross(rb);
    return this.invMass + _v.dot(_v3);
  }
  integrate(dt) {
    // linear
    this.vel.addScaledVector(this.force, this.invMass * dt);
    if (this.linDamp) this.vel.multiplyScalar(Math.max(0, 1 - this.linDamp * dt));
    this.pos.addScaledVector(this.vel, dt);
    // angular (Euler's equations, diagonal inertia)
    const w = this.w, I = this.I, t = this.torque;
    const gx = (I.z - I.y) * w.y * w.z; // w x (Iw)
    const gy = (I.x - I.z) * w.z * w.x;
    const gz = (I.y - I.x) * w.x * w.y;
    w.x += (t.x - gx) * this.invI.x * dt;
    w.y += (t.y - gy) * this.invI.y * dt;
    w.z += (t.z - gz) * this.invI.z * dt;
    if (this.angDamp) w.multiplyScalar(Math.max(0, 1 - this.angDamp * dt));
    const wl = w.length();
    if (wl > 60) w.multiplyScalar(60 / wl);
    const ang = w.length() * dt;
    if (ang > 1e-9) {
      _v.copy(w).normalize();
      _dq.setFromAxisAngle(_v, ang);
      this.q.multiply(_dq).normalize();
    }
  }
}

// contacts: [{r: body Vector3, n: world unit Vector3, pen, mu, e, vn0 (filled), jn (filled)}]
export function solveContacts(body, contacts, dt, iterations = 6) {
  const pv = new THREE.Vector3(), t = new THREE.Vector3(), J = new THREE.Vector3();
  for (const c of contacts) {
    body.pointVelocity(c.r, pv);
    c.vn0 = pv.dot(c.n);
    c.vt0 = Math.sqrt(Math.max(0, pv.lengthSq() - c.vn0 * c.vn0));
    c.kn = 1 / body.effInvMass(c.n, c.r);
    c.jn = 0;
    c.jt = new THREE.Vector3();
    // velocity target: restitution + gentle penetration recovery
    const bias = Math.min(c.pen * 0.25 / dt, 4);
    const e = c.e * Math.max(0, 1 + c.vn0 / 18); // hard impacts crush instead of bouncing
    c.target = Math.max(c.vn0 < -1 ? -e * c.vn0 : 0, bias);
  }
  for (let it = 0; it < iterations; it++) {
    for (const c of contacts) {
      body.pointVelocity(c.r, pv);
      const vn = pv.dot(c.n);
      let dj = (c.target - vn) * c.kn;
      const old = c.jn;
      c.jn = Math.max(0, old + dj);
      dj = c.jn - old;
      if (dj !== 0) body.applyImpulseWorldAt(J.copy(c.n).multiplyScalar(dj), c.r);
      // friction (isotropic, Coulomb)
      body.pointVelocity(c.r, pv);
      const vn2 = pv.dot(c.n);
      t.copy(pv).addScaledVector(c.n, -vn2);
      const vt = t.length();
      if (vt > 1e-5) {
        t.divideScalar(vt);
        const kt = 1 / body.effInvMass(t, c.r);
        const want = -vt * kt; // impulse to stop sliding
        const maxF = c.mu * c.jn;
        // accumulate along current direction, clamp magnitude
        const jtNew = J.copy(c.jt).addScaledVector(t, want);
        const len = jtNew.length();
        if (len > maxF) jtNew.multiplyScalar(maxF / len);
        const d = jtNew.sub(c.jt);
        c.jt.add(d);
        body.applyImpulseWorldAt(d, c.r);
      }
    }
  }
  return contacts;
}

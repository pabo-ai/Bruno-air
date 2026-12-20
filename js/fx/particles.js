// GPU-drawn, CPU-simulated particles (smoke, dust, spray, fire, sparks) and
// small rigid fragments. Surface-aware impact effects live here.
import * as THREE from 'three';
import { textures } from '../core/textures.js';

const VS = `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  attribute vec3 iPos; attribute vec4 iCol; attribute vec4 iMisc; attribute vec3 iVel;
  varying vec2 vUv; varying vec4 vCol; varying float vDist; varying float vHeat; varying float vCover;
  void main(){
    vec4 mv = viewMatrix * vec4(iPos, 1.0);
    vCover = iMisc.x / max(-mv.z, 0.05);
    float c = cos(iMisc.y), s = sin(iMisc.y);
    vec2 q = position.xy;
    // stretch along screen-space velocity (sparks)
    if (iMisc.z > 0.0) {
      vec3 vv = (viewMatrix * vec4(iVel, 0.0)).xyz;
      vec2 d = vv.xy; float l = length(d);
      if (l > 0.001) { d /= l; vec2 p = vec2(-d.y, d.x); q = d * q.y * (1.0 + iMisc.z * l * 0.06) + p * q.x; }
      mv.xy += q * iMisc.x;
    } else {
      mv.xy += vec2(q.x * c - q.y * s, q.x * s + q.y * c) * iMisc.x;
    }
    gl_Position = projectionMatrix * mv;
    vUv = uv; vCol = iCol; vDist = -mv.z; vHeat = iMisc.w;
    // invalid particle data: push it outside the clip volume so it is never drawn
    if (any(isnan(iPos)) || any(isnan(iMisc)) || any(isnan(iCol)) || !(iMisc.x > 0.0) || iMisc.x > 5000.0) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    #include <logdepthbuf_vertex>
  }`;
const FS = (additive) => `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  uniform sampler2D uTex; uniform vec3 uLight; uniform vec3 uFogCol; uniform float uFogDen;
  varying vec2 vUv; varying vec4 vCol; varying float vDist; varying float vHeat; varying float vCover;
  void main(){
    #include <logdepthbuf_fragment>
    vec4 t = texture2D(uTex, vUv);
    // fade puffs that are right in front of the camera (they would fill the screen)
    float a = t.a * vCol.a * smoothstep(0.5, 4.0, vDist) * (1.0 - smoothstep(0.9, 2.2, vCover));
    if (!(a > 0.004) || isnan(a)) discard;
    a = min(a, 1.0);
    float fx = max(vDist * uFogDen, 0.0);
    float f = 1.0 - exp(-fx * fx);
    ${additive
    ? 'vec3 col = max(vCol.rgb, vec3(0.0)) * t.rgb * (1.0 + vHeat * 3.0); col *= (1.0 - f); if (any(isnan(col))) discard; gl_FragColor = vec4(col * a, 1.0);'
    : 'vec3 col = max(vCol.rgb, vec3(0.0)) * t.rgb * mix(uLight, vec3(1.0), vHeat); col = mix(col, uFogCol, f); if (any(isnan(col))) discard; gl_FragColor = vec4(col, a);'}
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

class Pool {
  constructor(scene, max, additive, tex) {
    this.max = max;
    this.n = 0;
    this.p = new Float32Array(max * 3);
    this.v = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max);
    this.c0 = new Float32Array(max * 4); this.c1 = new Float32Array(max * 4);
    this.rot = new Float32Array(max); this.rs = new Float32Array(max);
    this.drag = new Float32Array(max); this.grav = new Float32Array(max);
    this.stretch = new Float32Array(max); this.heat = new Float32Array(max); this.bounce = new Float32Array(max);
    const quad = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute('position', quad.attributes.position);
    g.setAttribute('uv', quad.attributes.uv);
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aMisc = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aVel = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', this.aPos); g.setAttribute('iCol', this.aCol); g.setAttribute('iMisc', this.aMisc); g.setAttribute('iVel', this.aVel);
    g.instanceCount = 0;
    this.uniforms = { uTex: { value: tex }, uLight: { value: new THREE.Color(1, 1, 1) }, uFogCol: { value: new THREE.Color() }, uFogDen: { value: 0.0001 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: VS, fragmentShader: FS(additive), transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 11 : 10;
    scene.add(this.mesh);
    this.ground = null;
  }
  add(o) {
    if (!Number.isFinite(o.x + o.y + o.z)) return;
    if (this.n >= this.max) {
      // recycle the oldest-ish slot
      const i = Math.floor(Math.random() * this.max);
      this._set(i, o);
      return;
    }
    this._set(this.n++, o);
  }
  _set(i, o) {
    const s1 = o.s1 ?? o.s0;
    if (!Number.isFinite(o.x + o.y + o.z + (o.vx || 0) + (o.vy || 0) + (o.vz || 0) + o.s0 + s1 + o.life) || !(o.life > 0) || !(o.s0 >= 0)) return;
    this.p[i * 3] = o.x; this.p[i * 3 + 1] = o.y; this.p[i * 3 + 2] = o.z;
    this.v[i * 3] = o.vx || 0; this.v[i * 3 + 1] = o.vy || 0; this.v[i * 3 + 2] = o.vz || 0;
    this.life[i] = 0; this.maxLife[i] = o.life;
    this.s0[i] = o.s0; this.s1[i] = o.s1 ?? o.s0;
    const c0 = o.c0, c1 = o.c1 || o.c0;
    this.c0.set(c0, i * 4); this.c1.set(c1, i * 4);
    this.rot[i] = Math.random() * 6.28; this.rs[i] = o.rs ?? (Math.random() - 0.5) * 0.8;
    this.drag[i] = o.drag ?? 0.5; this.grav[i] = o.grav ?? 0;
    this.stretch[i] = o.stretch || 0; this.heat[i] = o.heat || 0; this.bounce[i] = o.bounce || 0;
  }
  update(dt, env, wind) {
    let w = 0;
    const P = this.p, V = this.v;
    for (let i = 0; i < this.n; i++) {
      this.life[i] += dt;
      if (this.life[i] >= this.maxLife[i]) continue;
      // compact
      if (w !== i) {
        P[w * 3] = P[i * 3]; P[w * 3 + 1] = P[i * 3 + 1]; P[w * 3 + 2] = P[i * 3 + 2];
        V[w * 3] = V[i * 3]; V[w * 3 + 1] = V[i * 3 + 1]; V[w * 3 + 2] = V[i * 3 + 2];
        this.life[w] = this.life[i]; this.maxLife[w] = this.maxLife[i];
        this.s0[w] = this.s0[i]; this.s1[w] = this.s1[i];
        for (let k = 0; k < 4; k++) { this.c0[w * 4 + k] = this.c0[i * 4 + k]; this.c1[w * 4 + k] = this.c1[i * 4 + k]; }
        this.rot[w] = this.rot[i]; this.rs[w] = this.rs[i]; this.drag[w] = this.drag[i]; this.grav[w] = this.grav[i];
        this.stretch[w] = this.stretch[i]; this.heat[w] = this.heat[i]; this.bounce[w] = this.bounce[i];
      }
      const dr = Math.exp(-this.drag[w] * dt);
      V[w * 3] = wind.x + (V[w * 3] - wind.x) * dr;
      V[w * 3 + 1] = (V[w * 3 + 1] - this.grav[w] * dt) * (this.grav[w] > 0 ? 1 : dr);
      V[w * 3 + 2] = wind.z + (V[w * 3 + 2] - wind.z) * dr;
      P[w * 3] += V[w * 3] * dt; P[w * 3 + 1] += V[w * 3 + 1] * dt; P[w * 3 + 2] += V[w * 3 + 2] * dt;
      if (this.bounce[w] > 0 && env && (w & 3) === 0) {
        const gh = env.groundHeight(P[w * 3], P[w * 3 + 2]);
        if (P[w * 3 + 1] < gh) { P[w * 3 + 1] = gh; V[w * 3 + 1] = Math.abs(V[w * 3 + 1]) * this.bounce[w]; V[w * 3] *= 0.6; V[w * 3 + 2] *= 0.6; }
      }
      this.rot[w] += this.rs[w] * dt;
      w++;
    }
    this.n = w;
    const ap = this.aPos.array, ac = this.aCol.array, am = this.aMisc.array, av = this.aVel.array;
    for (let i = 0; i < w; i++) {
      const t = this.life[i] / this.maxLife[i];
      ap[i * 3] = P[i * 3]; ap[i * 3 + 1] = P[i * 3 + 1]; ap[i * 3 + 2] = P[i * 3 + 2];
      av[i * 3] = V[i * 3]; av[i * 3 + 1] = V[i * 3 + 1]; av[i * 3 + 2] = V[i * 3 + 2];
      for (let k = 0; k < 4; k++) ac[i * 4 + k] = this.c0[i * 4 + k] + (this.c1[i * 4 + k] - this.c0[i * 4 + k]) * t;
      // fade in quickly, out smoothly
      ac[i * 4 + 3] *= Math.min(1, t * 12) * (1 - t * t);
      am[i * 4] = this.s0[i] + (this.s1[i] - this.s0[i]) * Math.sqrt(t);
      am[i * 4 + 1] = this.rot[i];
      am[i * 4 + 2] = this.stretch[i];
      am[i * 4 + 3] = this.heat[i] * (1 - t);
    }
    this.mesh.geometry.instanceCount = w;
    this.aPos.needsUpdate = this.aCol.needsUpdate = this.aMisc.needsUpdate = this.aVel.needsUpdate = true;
    this.aPos.clearUpdateRanges(); this.aPos.addUpdateRange(0, w * 3);
    this.aVel.clearUpdateRanges(); this.aVel.addUpdateRange(0, w * 3);
    this.aCol.clearUpdateRanges(); this.aCol.addUpdateRange(0, w * 4);
    this.aMisc.clearUpdateRanges(); this.aMisc.addUpdateRange(0, w * 4);
  }
  clear() { this.n = 0; this.mesh.geometry.instanceCount = 0; }
}

// small solid fragments
class Chunks {
  constructor(scene, max) {
    this.max = max;
    const g = new THREE.IcosahedronGeometry(1, 0);
    g.scale(1, 0.35, 0.7);
    this.mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.4 }), max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = true;
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.items = [];
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._s = new THREE.Vector3(); this._p = new THREE.Vector3();
    this.col = new THREE.Color();
  }
  add(x, y, z, vx, vy, vz, size, color, life = 12) {
    if (this.items.length >= this.max) this.items.shift();
    this.items.push({ x, y, z, vx, vy, vz, size, color, rx: Math.random() * 6, ry: Math.random() * 6, wr: (Math.random() - 0.5) * 20, life, t: 0, rest: false });
  }
  update(dt, env) {
    const it = this.items;
    for (let i = it.length - 1; i >= 0; i--) {
      const c = it[i];
      c.t += dt;
      if (c.t > c.life) { it.splice(i, 1); continue; }
      if (c.rest) continue;
      c.vy -= 9.81 * dt;
      const d = Math.exp(-0.15 * dt);
      c.vx *= d; c.vz *= d;
      c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
      c.rx += c.wr * dt; c.ry += c.wr * 0.7 * dt;
      const gh = env.groundHeight(c.x, c.z);
      if (c.y < gh + c.size * 0.3) {
        c.y = gh + c.size * 0.3;
        if (env.isWater(c.x, c.z)) { c.life = Math.min(c.life, c.t + 0.5); c.vy = 0; continue; }
        c.vy = Math.abs(c.vy) * 0.3; c.vx *= 0.55; c.vz *= 0.55; c.wr *= 0.5;
        if (Math.abs(c.vy) < 0.8 && Math.hypot(c.vx, c.vz) < 0.8) c.rest = true;
      }
    }
    const m = this.mesh;
    for (let i = 0; i < it.length; i++) {
      const c = it[i];
      const fade = c.t > c.life - 1 ? Math.max(0.01, c.life - c.t) : 1;
      this._e.set(c.rx, c.ry, 0);
      this._q.setFromEuler(this._e);
      this._s.setScalar(c.size * fade);
      this._p.set(c.x, c.y, c.z);
      this._m.compose(this._p, this._q, this._s);
      m.setMatrixAt(i, this._m);
      this.col.setHex(c.color);
      m.setColorAt(i, this.col);
    }
    m.count = it.length;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
  clear() { this.items.length = 0; this.mesh.count = 0; }
}

const rnd = (a, b) => a + Math.random() * (b - a);
const SURF_FX = {
  asphalt: { dust: [0.32, 0.31, 0.3], sparks: 1, chunks: 0x2b2b2b, debrisCol: 0x333333 },
  concrete: { dust: [0.6, 0.59, 0.56], sparks: 1, chunks: 0x8a8a86 },
  rock: { dust: [0.5, 0.47, 0.43], sparks: 0.8, chunks: 0x6b665f },
  urban: { dust: [0.62, 0.6, 0.57], sparks: 0.7, chunks: 0x888884 },
  grass: { dust: [0.42, 0.36, 0.26], sparks: 0, chunks: 0x4a3c28, green: 0x3c5a22 },
  forest: { dust: [0.38, 0.33, 0.24], sparks: 0, chunks: 0x3a2e1f, green: 0x24401a },
  dirt: { dust: [0.5, 0.4, 0.28], sparks: 0, chunks: 0x5a4632 },
  sand: { dust: [0.82, 0.7, 0.5], sparks: 0, chunks: 0xb89a6a },
  snow: { dust: [0.95, 0.96, 1.0], sparks: 0, chunks: 0xf2f4f8 },
  water: { dust: [0.92, 0.95, 0.97], sparks: 0, chunks: 0 },
};

export class Effects {
  constructor(scene, quality) {
    this.scene = scene;
    const q = { low: 0.45, medium: 0.7, high: 1, ultra: 1.4 }[quality] || 1;
    this.q = q;
    this.smoke = new Pool(scene, Math.floor(7000 * q), false, textures.smoke());
    this.glow = new Pool(scene, Math.floor(5000 * q), true, textures.glow());
    this.fireTex = new Pool(scene, Math.floor(2500 * q), true, textures.smoke());
    this.chunks = new Chunks(scene, Math.floor(500 * q));
    this.emitters = [];
    this.lights = [new THREE.PointLight(0xff8a3a, 0, 140, 1.6), new THREE.PointLight(0xff7a2a, 0, 140, 1.6)];
    for (const l of this.lights) scene.add(l);
    this.flashLight = new THREE.PointLight(0xffc88a, 0, 600, 1.2);
    scene.add(this.flashLight);
    this.flash = 0;
    this._v = new THREE.Vector3();
    this.wind = new THREE.Vector3();
    this.env = null;
  }
  setAmbient(c, fogCol, fogDen) {
    for (const p of [this.smoke, this.glow, this.fireTex]) {
      p.uniforms.uLight.value.copy(c);
      p.uniforms.uFogCol.value.copy(fogCol);
      p.uniforms.uFogDen.value = fogDen;
    }
  }

  // ------------------------------------------------ primitives
  smokePuff(x, y, z, vx, vy, vz, size, grow, life, col, alpha = 0.7) {
    this.smoke.add({ x, y, z, vx, vy, vz, s0: size, s1: size * grow, life, c0: [col[0], col[1], col[2], alpha], c1: [col[0] * 0.9, col[1] * 0.9, col[2] * 0.9, 0], drag: 0.6 });
  }
  fire(x, y, z, vx, vy, vz, size, life = 0.9) {
    this.fireTex.add({ x, y, z, vx, vy, vz, s0: size, s1: size * 1.8, life, c0: [1.0, 0.55, 0.15, 1], c1: [0.6, 0.12, 0.02, 0], drag: 1.2, heat: 1, rs: (Math.random() - 0.5) * 3 });
  }
  spark(x, y, z, vx, vy, vz, life = 0.8) {
    this.glow.add({ x, y, z, vx, vy, vz, s0: rnd(0.08, 0.2), s1: 0.05, life, c0: [1, 0.75, 0.35, 1], c1: [1, 0.3, 0.05, 0], drag: 0.3, grav: 9.81, stretch: 3, heat: 1, bounce: 0.35 });
  }

  // ------------------------------------------------ composite effects
  impact(pos, n, speed, vt, surface, vel) {
    const fx = SURF_FX[surface] || SURF_FX.grass;
    const k = Math.min(1, (speed + vt * 0.15) / 30) * this.q;
    const vx = vel ? vel.x * 0.4 : 0, vz = vel ? vel.z * 0.4 : 0;
    if (surface === 'water') return this.splash(pos, speed, vt, vel);
    const nd = Math.floor(3 + 22 * k);
    for (let i = 0; i < nd; i++) {
      const s = rnd(1.5, 4) * (0.6 + k * 2);
      this.smokePuff(pos.x + rnd(-1, 1), pos.y + 0.5, pos.z + rnd(-1, 1), vx * rnd(0.2, 0.8) + rnd(-4, 4), rnd(1, 6) * (0.5 + k), vz * rnd(0.2, 0.8) + rnd(-4, 4), s, rnd(2.5, 5), rnd(3, 8), fx.dust, 0.55);
    }
    if (fx.sparks) {
      const ns = Math.floor((8 + 60 * k) * fx.sparks * Math.min(1, vt / 15 + speed / 20));
      for (let i = 0; i < ns; i++) this.spark(pos.x, pos.y + 0.2, pos.z, vx * rnd(0.6, 1.3) + rnd(-8, 8), rnd(2, 12), vz * rnd(0.6, 1.3) + rnd(-8, 8), rnd(0.3, 1.2));
    }
    const nc = Math.floor(2 + 10 * k);
    for (let i = 0; i < nc; i++) this.chunks.add(pos.x, pos.y + 0.3, pos.z, vx * rnd(0.3, 1) + rnd(-5, 5), rnd(3, 12) * (0.4 + k), vz * rnd(0.3, 1) + rnd(-5, 5), rnd(0.12, 0.45), i % 3 === 0 && fx.green ? fx.green : fx.chunks, rnd(6, 14));
  }
  scrape(pos, vt, surface, vel) {
    const fx = SURF_FX[surface] || SURF_FX.grass;
    if (surface === 'water') return this.splash(pos, 2, vt, vel);
    if (fx.sparks) for (let i = 0; i < 4 * this.q; i++) this.spark(pos.x, pos.y + 0.1, pos.z, vel.x * rnd(0.5, 1) + rnd(-3, 3), rnd(0.5, 5), vel.z * rnd(0.5, 1) + rnd(-3, 3), rnd(0.2, 0.7));
    this.smokePuff(pos.x, pos.y + 0.4, pos.z, vel.x * 0.2, rnd(0.5, 2), vel.z * 0.2, rnd(1.5, 3), 4, rnd(2.5, 5), fx.dust, 0.45);
    if (Math.random() < 0.3) this.chunks.add(pos.x, pos.y + 0.2, pos.z, vel.x * 0.5 + rnd(-2, 2), rnd(1, 5), vel.z * 0.5 + rnd(-2, 2), rnd(0.1, 0.3), fx.chunks || 0x555555, 8);
  }
  splash(pos, s, vt, vel) {
    const k = Math.min(1.5, (s + vt * 0.2) / 20) * this.q;
    const n = Math.floor(6 + 40 * k);
    for (let i = 0; i < n; i++) {
      const up = rnd(3, 16) * (0.5 + k);
      this.smoke.add({ x: pos.x + rnd(-2, 2), y: 0.3, z: pos.z + rnd(-2, 2), vx: (vel ? vel.x * 0.35 : 0) + rnd(-6, 6), vy: up, vz: (vel ? vel.z * 0.35 : 0) + rnd(-6, 6), s0: rnd(0.8, 2.5), s1: rnd(4, 9) * (0.6 + k), life: rnd(1.2, 3), c0: [0.95, 0.97, 1, 0.85], c1: [0.9, 0.93, 0.96, 0], drag: 0.4, grav: 9.81, heat: 0.4 });
    }
    for (let i = 0; i < 3 + 6 * k; i++) this.smokePuff(pos.x + rnd(-4, 4), 1, pos.z + rnd(-4, 4), vel ? vel.x * 0.1 : 0, rnd(0.5, 2), vel ? vel.z * 0.1 : 0, rnd(3, 6), 3, rnd(3, 6), [0.9, 0.93, 0.96], 0.35);
  }
  tireSmoke(pos, rate) {
    for (let i = 0; i < 3 + rate * 4; i++) this.smokePuff(pos.x + rnd(-0.4, 0.4), pos.y + 0.3, pos.z + rnd(-0.4, 0.4), rnd(-1, 1), rnd(0.3, 1.5), rnd(-1, 1), rnd(0.6, 1.2), 5, rnd(1.5, 3.5), [0.85, 0.85, 0.85], 0.55);
  }
  explosion(pos, size, vel) {
    const q = this.q;
    const vx = vel ? vel.x * 0.25 : 0, vz = vel ? vel.z * 0.25 : 0;
    for (let i = 0; i < 70 * q * Math.min(2, size); i++) {
      const d = new THREE.Vector3(rnd(-1, 1), rnd(-0.2, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(4, 22) * size);
      this.fire(pos.x, pos.y + 1, pos.z, vx + d.x, d.y + 3, vz + d.z, rnd(3, 7) * size, rnd(0.8, 2.2));
    }
    for (let i = 0; i < 40 * q * size; i++) {
      const d = new THREE.Vector3(rnd(-1, 1), rnd(0, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(2, 12) * size);
      this.smokePuff(pos.x, pos.y + 2, pos.z, vx + d.x, d.y + 4, vz + d.z, rnd(4, 9) * size, 3.5, rnd(6, 14), [0.08, 0.075, 0.07], 0.85);
    }
    for (let i = 0; i < 90 * q; i++) this.spark(pos.x, pos.y + 1, pos.z, vx + rnd(-30, 30), rnd(5, 35), vz + rnd(-30, 30), rnd(0.8, 2.5));
    this.flash = Math.max(this.flash, 1.5 * size);
    this.flashLight.position.copy(pos).y += 10;
  }

  // persistent emitters: getPos(out) -> bool alive
  addEmitter(e) { e.acc = 0; e.age = 0; this.emitters.push(e); return e; }
  removeEmitters(pred) { this.emitters = this.emitters.filter((e) => !pred(e)); }

  shards(pos, vel, n, colors) {
    for (let i = 0; i < n * this.q; i++) this.chunks.add(pos.x, pos.y + 0.3, pos.z, (vel ? vel.x * rnd(0.25, 0.9) : 0) + rnd(-7, 7), rnd(2, 11), (vel ? vel.z * rnd(0.25, 0.9) : 0) + rnd(-7, 7), rnd(0.15, 0.55), colors[Math.floor(Math.random() * colors.length)], rnd(12, 25));
  }

  update(dt, env, wind, camPos, now) {
    this.env = env;
    this.wind.copy(wind);
    const p = this._v;
    const fires = [];
    for (let i = this.emitters.length - 1; i >= 0; i--) {
      const e = this.emitters[i];
      if (e.t0 !== undefined && now !== undefined && e.t0 > now) continue;
      e.age += dt;
      if (e.duration && e.age > e.duration) { this.emitters.splice(i, 1); continue; }
      if (!e.getPos(p)) continue;
      if (!e.lastPos) e.lastPos = new THREE.Vector3();
      e.lastPos.copy(p);
      const vel = e.getVel ? e.getVel() : null;
      const fade = e.duration ? Math.max(0, 1 - e.age / e.duration) : 1;
      const I = e.intensity * fade;
      e.acc += dt * e.rate * I * this.q;
      while (e.acc >= 1) {
        e.acc -= 1;
        const bx = vel ? vel.x : 0, by = vel ? vel.y : 0, bz = vel ? vel.z : 0;
        if (e.kind === 'fire') {
          const s = e.size || 2;
          this.fire(p.x + rnd(-s, s) * 0.6, p.y + rnd(0, s * 0.3), p.z + rnd(-s, s) * 0.6, bx * 0.9 + rnd(-1, 1), by * 0.9 + rnd(2, 5) * (0.5 + I), bz * 0.9 + rnd(-1, 1), s * rnd(0.6, 1.3), rnd(0.5, 1.2));
          if (Math.random() < 0.45) this.smokePuff(p.x, p.y + s, p.z, bx * 0.7 + rnd(-1, 1), by * 0.7 + rnd(3, 6), bz * 0.7 + rnd(-1, 1), s * 1.5, 5, rnd(8, 16), [0.07, 0.065, 0.06], 0.75);
        } else if (e.kind === 'smoke') {
          const s = e.size || 2;
          const c = e.color || [0.12, 0.12, 0.12];
          this.smokePuff(p.x + rnd(-0.5, 0.5), p.y, p.z + rnd(-0.5, 0.5), bx * 0.8 + rnd(-1, 1), by * 0.8 + rnd(0.5, 2.5), bz * 0.8 + rnd(-1, 1), s, e.grow || 5, rnd(4, 9), c, e.alpha || 0.6);
        } else if (e.kind === 'sparks') {
          this.spark(p.x, p.y, p.z, bx + rnd(-4, 4), by + rnd(0, 5), bz + rnd(-4, 4), rnd(0.3, 0.9));
        } else if (e.kind === 'vapor') {
          this.smokePuff(p.x, p.y, p.z, bx * 0.95, by * 0.95, bz * 0.95, e.size || 0.6, 3, rnd(0.6, 1.5), [0.95, 0.95, 0.97], 0.35);
        }
      }
      if (e.kind === 'fire') fires.push({ x: p.x, y: p.y, z: p.z, I, d: camPos ? camPos.distanceToSquared(p) : 0 });
    }
    // flickering fire lights on the two nearest fires
    fires.sort((a, b) => a.d - b.d);
    for (let i = 0; i < this.lights.length; i++) {
      const L = this.lights[i], f = fires[i];
      if (f) { L.position.set(f.x, f.y + 3, f.z); L.intensity = (900 + Math.random() * 500) * Math.min(1.5, f.I); } else L.intensity = 0;
    }
    this.flash = Math.max(0, this.flash - dt * 2.5);
    this.flashLight.intensity = this.flash * 60000;
    this.smoke.update(dt, env, wind);
    this.glow.update(dt, env, wind);
    this.fireTex.update(dt, env, wind);
    this.chunks.update(dt, env);
  }
  clear() {
    this.smoke.clear(); this.glow.clear(); this.fireTex.clear(); this.chunks.clear();
    this.emitters.length = 0;
    for (const l of this.lights) l.intensity = 0;
    this.flash = 0;
  }
}

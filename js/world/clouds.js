// Cloud field built from thousands of lit, depth-sorted billboard puffs.
// Puffs are shaded by height in the cloud and sun-facing side, with forward
// scattering (silver lining). Fades out near the camera so you can fly through.
import * as THREE from 'three';
import { textures } from '../core/textures.js';
import { mulberry32 } from '../core/math.js';

const WRAP = 72000;

export class Clouds {
  constructor(scene) {
    this.scene = scene;
    this.clusters = [];
    this.mesh = null;
    this.uniforms = {
      uTex: { value: textures.cloudAtlas() },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunCol: { value: new THREE.Color(1, 1, 1) },
      uAmb: { value: new THREE.Color(0.6, 0.65, 0.75) },
      uFogCol: { value: new THREE.Color() },
      uFogDen: { value: 0.00003 },
      uOpacity: { value: 1 },
      uFlash: { value: 0 },
      uDark: { value: 0 },
      uDay: { value: 1 },
      uOffset: { value: new THREE.Vector3() },
      uWrap: { value: WRAP },
      uCam: { value: new THREE.Vector3() },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        attribute vec3 iPos; attribute vec4 iData; attribute vec4 iData2;
        uniform vec3 uOffset; uniform float uWrap; uniform vec3 uCam; uniform vec3 uSunDir;
        varying vec2 vUv; varying float vShade; varying float vDist; varying vec3 vWorld; varying float vSide;
        void main(){
          vec3 p = iPos + uOffset;
          p.x = uCam.x + mod(p.x - uCam.x + uWrap*0.5, uWrap) - uWrap*0.5;
          p.z = uCam.z + mod(p.z - uCam.z + uWrap*0.5, uWrap) - uWrap*0.5;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          float c = cos(iData.z), s = sin(iData.z);
          vec2 q = vec2(position.x*c - position.y*s, position.x*s + position.y*c) * iData.x;
          mv.xy += q;
          gl_Position = projectionMatrix * mv;
          float idx = iData.w;
          vUv = (uv + vec2(mod(idx, 2.0), floor(idx / 2.0))) * 0.5;
          vShade = iData2.x;
          vSide = dot(normalize(iData2.yzw + vec3(0.0001)), uSunDir) * 0.5 + 0.5;
          vDist = -mv.z; vWorld = p;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `
        #include <common>
        #include <logdepthbuf_pars_fragment>
        uniform sampler2D uTex; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uAmb; uniform vec3 uFogCol;
        uniform float uFogDen; uniform float uOpacity; uniform float uFlash; uniform float uDark; uniform float uDay;
        varying vec2 vUv; varying float vShade; varying float vDist; varying vec3 vWorld; varying float vSide;
        void main(){
          #include <logdepthbuf_fragment>
          vec4 t = texture2D(uTex, vUv);
          float a = t.a * uOpacity * smoothstep(25.0, 260.0, vDist);
          if (!(a > 0.008) || isnan(a)) discard;
          vec3 V = normalize(vWorld - cameraPosition);
          float mu = dot(V, uSunDir);
          float m1 = max(mu, 0.0); float m2 = m1 * m1; float m4 = m2 * m2;
          float phase = 0.6 + 1.4 * m4 * m4 + 0.25 * m2;
          float lit = clamp(mix(vShade, vSide, 0.45) * (0.6 + 0.5 * t.g), 0.0, 1.0);
          vec3 col = (uAmb * (0.62 + 0.38 * lit) + uSunCol * (0.18 + lit * lit * phase) * (1.0 - uDark * 0.8)) * 1.9;
          col *= (1.0 - uDark * 0.6) * mix(0.22, 1.0, uDay);
          col += uFlash * vec3(0.9, 0.92, 1.0) * (0.5 + lit);
          float fx = max(vDist * uFogDen * 0.55, 0.0);
          float f = 1.0 - exp(-fx * fx);
          if (any(isnan(col))) discard;
          col = mix(col, uFogCol, f);
          gl_FragColor = vec4(col, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.camPos = new THREE.Vector3();
    this.drift = new THREE.Vector3();
    this._sortTimer = 0;
  }

  // preset: {coverage 0..1, base, top, type: 'cumulus'|'stratus'|'storm'|'none'}, count limit
  build(preset, quality, seed = 3) {
    if (this.mesh) { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh = null; }
    this.clusters = [];
    const maxPuffs = { low: 900, medium: 1700, high: 2600, ultra: 3600 }[quality] || 2000;
    const rnd = mulberry32(seed);
    const puffs = [];
    const add = (cx, cy, cz, rx, ry, rz, n, size, flatBase, type) => {
      this.clusters.push({ x: cx, y: cy, z: cz, rx, ry, rz, dens: type === 'stratus' ? 0.9 : 1 });
      for (let i = 0; i < n; i++) {
        let ox, oy, oz;
        do { ox = rnd() * 2 - 1; oy = rnd() * 2 - 1; oz = rnd() * 2 - 1; } while (ox * ox + oy * oy + oz * oz > 1);
        if (flatBase) oy = Math.abs(oy) * (oy < 0 ? 0.25 : 1) - 0.25;
        // denser, bigger puffs at the core
        const core = 1 - Math.hypot(ox, oz) * 0.5;
        const px = cx + ox * rx, py = cy + oy * ry, pz = cz + oz * rz;
        const yFrac = Math.min(1, Math.max(0, (oy + 0.5) / 1.4));
        puffs.push([px, py, pz, size * (0.6 + rnd() * 0.6) * core, yFrac, rnd() * 6.283, Math.floor(rnd() * 4), ox, oy, oz]);
      }
    };
    const cov = preset.coverage;
    if (preset.type !== 'none' && cov > 0) {
      if (preset.type === 'cumulus' || preset.type === 'storm') {
        const nClusters = Math.round(14 + cov * 90);
        const per = Math.max(16, Math.floor(maxPuffs / nClusters));
        for (let c = 0; c < nClusters; c++) {
          const x = (rnd() - 0.5) * WRAP, z = (rnd() - 0.5) * WRAP;
          const big = preset.type === 'storm' && rnd() < 0.25;
          const rx = (big ? 2200 : 500 + rnd() * 1200), ry = big ? 2600 : 250 + rnd() * 450 * (0.5 + cov);
          const y = preset.base + ry * 0.6 + rnd() * 200;
          add(x, y, z, rx, ry, rx * (0.7 + rnd() * 0.6), per, (big ? 900 : 300 + rx * 0.32), true, 'cumulus');
        }
      }
      if (preset.type === 'stratus' || preset.type === 'storm' || cov > 0.7) {
        const layerPuffs = preset.type === 'stratus' ? maxPuffs : Math.floor(maxPuffs * 0.45);
        const nC = 60;
        const per = Math.floor(layerPuffs / nC);
        const top = preset.type === 'storm' ? preset.base + 900 : preset.base + 400;
        for (let c = 0; c < nC; c++) {
          const x = (rnd() - 0.5) * WRAP, z = (rnd() - 0.5) * WRAP;
          add(x, (preset.base + top) / 2, z, 4200, (top - preset.base) / 2, 4200, per, 1100, false, 'stratus');
        }
      }
    }
    if (!puffs.length) return;
    const N = puffs.length;
    const quad = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute('position', quad.attributes.position);
    g.setAttribute('uv', quad.attributes.uv);
    this.iPos = new Float32Array(N * 3);
    this.iData = new Float32Array(N * 4);
    this.iData2 = new Float32Array(N * 4);
    this.puffs = puffs;
    this.order = puffs.map((_, i) => i);
    this._writeOrder();
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(this.iPos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('iData', new THREE.InstancedBufferAttribute(this.iData, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('iData2', new THREE.InstancedBufferAttribute(this.iData2, 4).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = N;
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.scene.add(this.mesh);
  }

  _writeOrder() {
    const P = this.puffs;
    for (let k = 0; k < this.order.length; k++) {
      const p = P[this.order[k]];
      this.iPos[k * 3] = p[0]; this.iPos[k * 3 + 1] = p[1]; this.iPos[k * 3 + 2] = p[2];
      this.iData[k * 4] = p[3]; this.iData[k * 4 + 1] = p[4]; this.iData[k * 4 + 2] = p[5]; this.iData[k * 4 + 3] = p[6];
      this.iData2[k * 4] = p[4]; this.iData2[k * 4 + 1] = p[7]; this.iData2[k * 4 + 2] = p[8]; this.iData2[k * 4 + 3] = p[9];
    }
  }

  _wrapped(x, z, out) {
    const ox = x + this.drift.x, oz = z + this.drift.z;
    out[0] = this.camPos.x + (((ox - this.camPos.x + WRAP / 2) % WRAP) + WRAP) % WRAP - WRAP / 2;
    out[1] = this.camPos.z + (((oz - this.camPos.z + WRAP / 2) % WRAP) + WRAP) % WRAP - WRAP / 2;
    return out;
  }

  // returns 0..1 how deep the given point is inside cloud
  density(p) {
    let d = 0;
    const w = [0, 0];
    for (const c of this.clusters) {
      this._wrapped(c.x, c.z, w);
      const dx = (p.x - w[0]) / c.rx, dy = (p.y - c.y) / c.ry, dz = (p.z - w[1]) / c.rz;
      const r = dx * dx + dy * dy + dz * dz;
      if (r < 1) d = Math.max(d, (1 - r) * c.dens);
    }
    return Math.min(1, d * 2.2);
  }

  update(dt, cam, wind, sky, darkness, flash) {
    if (!this.mesh) return;
    this.camPos.copy(cam.position);
    this.drift.x += wind.x * dt; this.drift.z += wind.z * dt;
    const U = this.uniforms;
    U.uOffset.value.set(this.drift.x, 0, this.drift.z);
    U.uCam.value.copy(cam.position);
    const night = sky.daylight < 0.5;
    U.uSunDir.value.copy(night ? sky.moonDir : sky.sunDir);
    const d = sky.daylight;
    U.uSunCol.value.copy(sky.sun.color).multiplyScalar(night ? 0.12 : Math.min(1.25, 0.25 + sky.sun.intensity * 0.32));
    U.uAmb.value.copy(sky.hemi.color).multiplyScalar(0.25 + 0.75 * d);
    if (!night) U.uAmb.value.lerp(sky.fogColor, 0.35);
    U.uFogCol.value.copy(sky.fogColor);
    U.uFogDen.value = sky.fog.density;
    U.uDark.value = darkness;
    U.uDay.value = sky.daylight;
    U.uFlash.value = flash;
    // back-to-front sort every few frames
    this._sortTimer -= dt;
    if (this._sortTimer <= 0) {
      this._sortTimer = 0.25;
      const P = this.puffs, cx = cam.position.x, cy = cam.position.y, cz = cam.position.z;
      const dist = new Float32Array(P.length);
      const w = [0, 0];
      for (let i = 0; i < P.length; i++) {
        this._wrapped(P[i][0], P[i][2], w);
        const dx = w[0] - cx, dy = P[i][1] - cy, dz = w[1] - cz;
        dist[i] = dx * dx + dy * dy + dz * dz;
      }
      this.order.sort((a, b) => dist[b] - dist[a]);
      this._writeOrder();
      const g = this.mesh.geometry;
      g.attributes.iPos.needsUpdate = true;
      g.attributes.iData.needsUpdate = true;
      g.attributes.iData2.needsUpdate = true;
    }
  }

  dispose() { if (this.mesh) { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); } }
}

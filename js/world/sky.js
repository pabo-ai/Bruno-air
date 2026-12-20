// Physically based sky (Preetham), sun/moon lighting, day-night cycle, stars,
// environment map for reflections, fog colour.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { clamp, smoothstep, lerp, mulberry32 } from '../core/math.js';

export class SkySystem {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.skyScene = new THREE.Scene();
    this.sky = new Sky();
    this.sky.scale.setScalar(4000);
    this.skyScene.add(this.sky);
    // overcast dome drawn over the clear sky
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(3000, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, transparent: true, depthWrite: false,
        uniforms: { top: { value: new THREE.Color() }, bottom: { value: new THREE.Color() }, amount: { value: 0 } },
        vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
        fragmentShader: 'uniform vec3 top; uniform vec3 bottom; uniform float amount; varying vec3 vP; void main(){ float t = clamp(vP.y*2.2+0.15,0.0,1.0); gl_FragColor = vec4(mix(bottom, top, t), amount);}',
      }),
    );
    this.skyScene.add(this.dome);
    this._stars();
    this.moon = new THREE.Mesh(new THREE.SphereGeometry(28, 24, 12), new THREE.MeshBasicMaterial({ color: 0xdde4ee, fog: false }));
    this.skyScene.add(this.moon);
    this.cubeRT = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.cubeCam = new THREE.CubeCamera(1, 10000, this.cubeRT);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envRT = null;
    scene.background = this.cubeRT.texture;

    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;
    scene.add(this.sun);
    scene.add(this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xbfd6ff, 0x4a4434, 1);
    scene.add(this.hemi);
    this.fog = new THREE.FogExp2(0xaabbcc, 0.00004);
    scene.fog = this.fog;

    this.sunDir = new THREE.Vector3(0, 1, 0);
    this.moonDir = new THREE.Vector3(0, -1, 0);
    this.time = 10; // hours
    this.overcast = 0;
    this.visibility = 50000;
    this.daylight = 1;
    this.flash = 0;
    this._lastKey = '';
    this.fogColor = new THREE.Color();
    this.horizonColor = new THREE.Color();
    this.exposure = 0.5;
    this.setShadowQuality('high');
  }

  _stars() {
    const rnd = mulberry32(8);
    const N = 2600;
    const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), size = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      pos[i * 3] = r * Math.cos(th) * 2500; pos[i * 3 + 1] = Math.abs(u) * 2500; pos[i * 3 + 2] = r * Math.sin(th) * 2500;
      const t = rnd();
      col[i * 3] = 0.8 + t * 0.2; col[i * 3 + 1] = 0.85 + rnd() * 0.15; col[i * 3 + 2] = 1 - t * 0.2;
      size[i] = 1 + Math.pow(rnd(), 6) * 4;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('size', new THREE.BufferAttribute(size, 1));
    this.starMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { opacity: { value: 0 } },
      fog: false,
      vertexShader: `#include <common>
        #include <logdepthbuf_pars_vertex>
        attribute float size; attribute vec3 color; varying vec3 vC;
        void main(){ vC=color; gl_PointSize=size*${Math.min(2, devicePixelRatio || 1).toFixed(1)}; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
        #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `#include <common>
        #include <logdepthbuf_pars_fragment>
        uniform float opacity; varying vec3 vC;
        void main(){
          #include <logdepthbuf_fragment>
          float d=length(gl_PointCoord-0.5); if(d>0.5) discard; gl_FragColor=vec4(vC*opacity*(1.0-d*2.0)*2.2,1.0);
        }`,
    });
    this.stars = new THREE.Points(g, this.starMat);
    this.stars.scale.setScalar(32);
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -2;
    this.scene.add(this.stars);
  }

  setShadowQuality(q) {
    const s = { low: 1024, medium: 2048, high: 2048, ultra: 4096 }[q] || 2048;
    this.sun.shadow.mapSize.set(s, s);
    if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
  }

  // hours 0..24 ; overcast 0..1
  update(hours, overcast, visibility, focus, shadowSize, dt) {
    this.time = hours;
    this.overcast = overcast;
    this.visibility = visibility;
    // simple solar path: rises ~6:00 in the east, sets ~18:00 in the west, max elev ~62deg
    const ang = ((hours - 6) / 12) * Math.PI;
    const elev = Math.sin(ang) * 62 * (Math.PI / 180) - 0.06;
    const az = Math.PI * 0.5 + ((hours - 6) / 12) * Math.PI; // east -> south -> west
    // world: +X east, -Z north, south = +Z
    this.sunDir.set(Math.sin(az) * Math.cos(elev), Math.sin(elev), -Math.cos(az) * Math.cos(elev)).normalize();
    this.moonDir.set(-this.sunDir.x * 0.9, -this.sunDir.y * 0.8 + 0.25, -this.sunDir.z * 0.9 + 0.2).normalize();
    const se = this.sunDir.y;
    const day = smoothstep(-0.12, 0.08, se);
    this.daylight = day;
    const golden = 1 - smoothstep(0.02, 0.32, se);
    const ov = overcast;

    // sky shader
    const u = this.sky.material.uniforms;
    u.sunPosition.value.copy(this.sunDir).multiplyScalar(1000);
    u.turbidity.value = lerp(2.4, 9, ov) + golden * 2;
    u.rayleigh.value = lerp(1.3, 0.6, ov) + golden * 1.2;
    u.mieCoefficient.value = lerp(0.0045, 0.02, ov);
    u.mieDirectionalG.value = 0.82;
    // overcast dome colours
    const dl = Math.max(0.02, day * (1 - 0.35 * golden));
    const lum = dl * (1 - ov * 0.55);
    this.dome.material.uniforms.top.value.setRGB(0.55 * lum, 0.57 * lum, 0.6 * lum);
    this.dome.material.uniforms.bottom.value.setRGB(0.68 * lum, 0.69 * lum, 0.7 * lum);
    this.dome.material.uniforms.amount.value = smoothstep(0.35, 0.95, ov) * 0.96 + (1 - day) * 0.0;
    this.starMat.uniforms.opacity.value = (1 - smoothstep(-0.2, 0.02, se)) * (1 - ov);
    this.moon.position.copy(this.moonDir).multiplyScalar(2400);
    if (focus) this.stars.position.copy(this._camPos || focus);
    this.moon.visible = this.moonDir.y > -0.05 && ov < 0.8;
    this.sky.visible = true;

    // lights
    const sunCol = new THREE.Color().setRGB(1, lerp(0.96, 0.62, golden), lerp(0.9, 0.38, golden));
    const sunVisible = smoothstep(-0.04, 0.05, se);
    this.sun.color.copy(sunCol);
    const flash = this.flash;
    let sunI = 3.2 * sunVisible * (1 - ov * 0.82);
    // moonlight at night
    const night = 1 - day;
    if (night > 0.5) {
      this.sun.position.copy(this.moonDir).multiplyScalar(4000);
      this.sun.color.setRGB(0.55, 0.65, 0.95);
      sunI = 0.6 * night * (1 - ov * 0.6) * smoothstep(-0.05, 0.2, this.moonDir.y);
    } else this.sun.position.copy(this.sunDir).multiplyScalar(4000);
    this.sun.intensity = sunI + flash * 6;
    this.hemi.intensity = lerp(0.55, 1.25, day) * (1 - ov * 0.2) + flash * 4;
    this.hemi.color.setRGB(lerp(0.2, 0.72, day) - golden * 0.05, lerp(0.26, 0.8, day) - golden * 0.1, lerp(0.42, 0.95, day));
    this.hemi.groundColor.setRGB(lerp(0.05, 0.36, day), lerp(0.055, 0.32, day), lerp(0.07, 0.26, day));
    if (ov > 0.3) this.hemi.color.lerp(new THREE.Color(0.62, 0.64, 0.68).multiplyScalar(Math.max(0.15, day)), ov * 0.7);

    // fog colour approximates the horizon of the sky
    const hc = this.horizonColor;
    hc.setRGB(lerp(0.05, 0.7, day), lerp(0.065, 0.79, day), lerp(0.1, 0.9, day));
    hc.lerp(new THREE.Color(0.95, 0.62, 0.42).multiplyScalar(Math.max(0.2, day)), golden * 0.55 * (1 - ov));
    hc.lerp(new THREE.Color(0.62, 0.64, 0.67).multiplyScalar(Math.max(0.05, day) * (1 - ov * 0.35)), ov);
    this.fogColor.copy(hc);
    this.fog.color.copy(hc);
    this.fog.density = 1.95 / Math.max(800, visibility);

    // exposure: ACES curve wants more at night so the scene isn't black
    this.exposure = lerp(1.35, 0.52, day) * (1 + ov * 0.3);

    // shadows follow the focus point
    if (focus) {
      const L = this.sun;
      L.target.position.copy(focus);
      const off = (night > 0.5 ? this.moonDir : this.sunDir).clone().multiplyScalar(2500);
      L.position.copy(focus).add(off);
      const c = L.shadow.camera;
      const s = shadowSize;
      if (c.right !== s) { c.left = -s; c.right = s; c.top = s; c.bottom = -s; c.near = 100; c.far = 6000; c.updateProjectionMatrix(); }
      L.castShadow = sunI > 0.05;
    }

    // re-render environment when lighting changes noticeably
    const key = [Math.round(hours * 20), Math.round(ov * 20), Math.round(flash * 4)].join(',');
    if (key !== this._lastKey) {
      this._lastKey = key;
      this.cubeCam.update(this.renderer, this.skyScene);
      if (this.envRT) this.envRT.dispose();
      this.envRT = this.pmrem.fromCubemap(this.cubeRT.texture);
      this.scene.environment = this.envRT.texture;
    }
    this.scene.environmentIntensity = lerp(0.25, 1, day) * (1 - ov * 0.3);
  }
}

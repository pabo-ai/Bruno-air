// Ocean and lakes: PBR water with animated two-layer normals, sky reflections,
// sun glint, depth-based shallow colour and shoreline foam.
import * as THREE from 'three';
import { textures } from '../core/textures.js';

export class Water {
  constructor(scene, map) {
    this.scene = scene;
    this.map = map;
    this.uniforms = {
      uTime: { value: 0 },
      uHeight: { value: null },
      uWorld: { value: map.size },
      uDeep: { value: new THREE.Color().setRGB(...map.water.deep) },
      uShallow: { value: new THREE.Color().setRGB(...map.water.shallow) },
      uHasHeight: { value: 0 },
      uWaveScale: { value: 1 },
      uChop: { value: 0.6 },
    };
    const nm = textures.waterNormal();
    this.material = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.06, metalness: 0.0, normalMap: nm, normalScale: new THREE.Vector2(0.55, 0.55),
      envMapIntensity: 1.0,
    });
    const U = this.uniforms;
    this.material.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWPos; uniform float uTime; uniform sampler2D uHeight; uniform float uWorld; uniform vec3 uDeep; uniform vec3 uShallow; uniform float uHasHeight; uniform float uWaveScale; uniform float uChop;
          float wDepth(){ vec2 uv = vWPos.xz / uWorld + 0.5; float h = texture2D(uHeight, uv).r * 120.0 - 80.0; return mix(60.0, -h, uHasHeight); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float dep = max(wDepth(), 0.0);
          float sh = exp(-dep / 9.0);
          vec3 wcol = mix(uDeep, uShallow, sh);
          float distF = clamp(length(vWPos - cameraPosition) / 9000.0, 0.0, 1.0);
          diffuseColor.rgb = wcol;`)
        .replace('#include <normal_fragment_maps>', `
          vec2 wuv = vWPos.xz;
          vec3 n1 = texture2D(normalMap, wuv / (95.0*uWaveScale) + vec2(uTime*0.011, uTime*0.006)).xyz * 2.0 - 1.0;
          vec3 n2 = texture2D(normalMap, wuv / (31.0*uWaveScale) + vec2(-uTime*0.017, uTime*0.021)).xyz * 2.0 - 1.0;
          vec3 n3 = texture2D(normalMap, wuv / (610.0*uWaveScale) + vec2(uTime*0.002, -uTime*0.003)).xyz * 2.0 - 1.0;
          float fadeN = 1.0 - clamp(length(vWPos - cameraPosition) / 7000.0, 0.0, 0.85);
          vec3 mapN = normalize(vec3((n1.xy + n2.xy * 0.6 + n3.xy * 0.8) * uChop * fadeN, 1.0));
          mapN.xy *= normalScale;
          normal = normalize( wtbn * mapN );
        `)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float foam = smoothstep(2.2, 0.0, dep) * uHasHeight;
          float fn = texture2D(normalMap, vWPos.xz / 13.0 + vec2(uTime*0.03, 0.0)).r;
          foam *= smoothstep(0.35, 0.75, fn + 0.25 * sin(dep * 3.0 - uTime * 1.6));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9), foam * 0.85);`);
      // tbn is only defined for tangent-space maps in the default chunk; build it here
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
          mat3 wtbn = mat3(viewMatrix) * mat3(vec3(1.0,0.0,0.0), vec3(0.0,0.0,-1.0), vec3(0.0,1.0,0.0));`);
    };
    const g = new THREE.PlaneGeometry(240000, 240000, 1, 1).rotateX(-Math.PI / 2);
    this.ocean = new THREE.Mesh(g, this.material);
    this.ocean.receiveShadow = true;
    this.ocean.renderOrder = -1;
    scene.add(this.ocean);
    this.lakes = [];
    for (const L of map.lakes) {
      const lg = new THREE.CircleGeometry(L.r * 1.25, 64).rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(lg, this.material);
      m.position.set(L.x, L.level, L.z);
      m.receiveShadow = true;
      scene.add(m);
      this.lakes.push(m);
    }
  }
  setHeightTexture(tex) {
    this.uniforms.uHeight.value = tex;
    this.uniforms.uHasHeight.value = 1;
  }
  update(dt, windSpeed, cam) {
    this.uniforms.uTime.value += dt;
    this.uniforms.uChop.value = 0.35 + Math.min(1.2, windSpeed / 16);
    // keep the ocean centred under the camera horizontally (it is huge; avoids precision issues)
    this.ocean.position.set(Math.round(cam.x / 1000) * 1000, 0, Math.round(cam.z / 1000) * 1000);
  }
  dispose() {
    this.scene.remove(this.ocean);
    for (const l of this.lakes) this.scene.remove(l);
    this.material.dispose();
  }
}

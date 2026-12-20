// Airport, city and the building collision index (oriented boxes).
import * as THREE from 'three';
import { textures } from '../core/textures.js';
import { mulberry32, smoothstep, clamp } from '../core/math.js';

// ------------------------------------------------------------ obstacle index
export class ObstacleIndex {
  constructor() { this.cells = new Map(); this.list = []; this.maxHeight = 0; }
  add(b) {
    // b: {cx, cy (base), cz, hx, hy, hz, ang, alive}
    b.cos = Math.cos(b.ang); b.sin = Math.sin(b.ang);
    const r = Math.hypot(b.hx, b.hz);
    for (let x = Math.floor((b.cx - r) / 100); x <= Math.floor((b.cx + r) / 100); x++)
      for (let z = Math.floor((b.cz - r) / 100); z <= Math.floor((b.cz + r) / 100); z++) {
        const k = x + ',' + z;
        let c = this.cells.get(k);
        if (!c) this.cells.set(k, (c = []));
        c.push(b);
      }
    this.list.push(b);
    this.maxHeight = Math.max(this.maxHeight, b.hy * 2);
  }
  query(x, y, z, out) {
    const c = this.cells.get(Math.floor(x / 100) + ',' + Math.floor(z / 100));
    if (!c) return null;
    for (const b of c) {
      if (!b.alive) continue;
      const ly = y - b.cy;
      if (ly < 0 || ly > b.hy * 2) continue;
      const dx = x - b.cx, dz = z - b.cz;
      const lx = dx * b.cos - dz * b.sin, lz = dx * b.sin + dz * b.cos;
      if (Math.abs(lx) > b.hx || Math.abs(lz) > b.hz) continue;
      // penetration along the smallest axis
      const px = b.hx - Math.abs(lx), pz = b.hz - Math.abs(lz), py = b.hy * 2 - ly;
      let nlx = 0, nlz = 0, ny = 0, pen;
      if (py < px && py < pz) { ny = 1; pen = py; }
      else if (px < pz) { nlx = Math.sign(lx) || 1; pen = px; }
      else { nlz = Math.sign(lz) || 1; pen = pz; }
      // rotate normal back to world
      out.kind = 'building';
      out.nx = nlx * b.cos + nlz * b.sin;
      out.nz = -nlx * b.sin + nlz * b.cos;
      out.ny = ny;
      out.pen = pen;
      out.ref = b;
      return out;
    }
    return null;
  }
}

function facadeMaterial(roofColor) {
  const f = textures.facade();
  const m = new THREE.MeshStandardMaterial({ map: f.map, emissiveMap: f.emissive, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.75, metalness: 0.15 });
  m.userData.nightUniform = { value: 0 };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = m.userData.nightUniform;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFUv; varying float vRoof;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        #ifdef USE_INSTANCING
          vec3 isc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        #else
          vec3 isc = vec3(1.0);
        #endif
        vec3 lp = position * isc;
        vRoof = step(0.5, normal.y);
        vFUv = (abs(normal.x) > 0.5 ? vec2(lp.z, lp.y) : vec2(lp.x, lp.y)) / vec2(26.0, 28.0);
        `);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vFUv; varying float vRoof; uniform float uNight;`)
      .replace('#include <map_fragment>', `
        vec4 fcol = texture2D(map, vFUv);
        diffuseColor.rgb *= mix(fcol.rgb, vec3(${roofColor}), vRoof);`)
      .replace('#include <emissivemap_fragment>', `
        vec3 em = texture2D(emissiveMap, vFUv).rgb * (1.0 - vRoof) * uNight;
        totalEmissiveRadiance = em * 1.6;`);
  };
  return m;
}

// ------------------------------------------------------------ airport
export class Airport {
  constructor(scene, map, T, obstacles) {
    this.scene = scene;
    const ap = map.airport, af = T.airportFrame;
    this.ap = ap; this.af = af;
    const g = new THREE.Group();
    g.position.set(ap.x, ap.elev, ap.z);
    g.rotation.y = -ap.heading * Math.PI / 180;
    this.group = g;
    scene.add(g);
    const L = ap.length, W = ap.width;
    const det = textures.terrainDetail();
    // local: x = across (v), -z = along (u)
    const flat = (w, l, x, z, mat, y = 0.08) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2), mat);
      m.position.set(x, y, z);
      m.receiveShadow = true;
      g.add(m);
      return m;
    };
    const rwMat = new THREE.MeshStandardMaterial({ map: textures.runway(ap), roughness: 0.85, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    flat(W + 6, L + 60, 0, 0, rwMat, 0.12);
    const asphalt = new THREE.MeshStandardMaterial({ color: 0x3a3b3d, roughness: 0.9, map: det, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    asphalt.map = det.clone(); asphalt.map.repeat.set(20, 20); asphalt.map.needsUpdate = true;
    flat(23, L - 40, 180, 0, asphalt, 0.1);
    for (const u of [L / 2 - 160, -(L / 2 - 160), 0]) flat(22, 1, 105, -u, asphalt, 0.1).scale.set(1, 1, 1) && null;
    // connectors (oriented across)
    for (const u of [L / 2 - 160, -(L / 2 - 160), 0]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(150, 22).rotateX(-Math.PI / 2), asphalt);
      m.position.set(100, 0.1, -u);
      m.receiveShadow = true;
      g.add(m);
    }
    const concrete = new THREE.MeshStandardMaterial({ color: 0x8e8e8a, roughness: 0.92, map: det, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    flat(265, 1300, 337, 0, concrete, 0.1);
    // stand markings (yellow lead-in lines)
    const yellow = new THREE.MeshBasicMaterial({ color: 0xc9a227, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    for (let i = -4; i <= 4; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 120).rotateX(-Math.PI / 2).rotateY(Math.PI / 2), yellow);
      m.position.set(400, 0.15, i * 120);
      g.add(m);
    }
    // terminal
    const term = new THREE.Mesh(new THREE.BoxGeometry(46, 20, 520), new THREE.MeshStandardMaterial({ color: 0x9fb4c4, roughness: 0.15, metalness: 0.6, envMapIntensity: 1.2 }));
    term.position.set(505, 10, 0);
    term.castShadow = term.receiveShadow = true;
    g.add(term);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(54, 2.5, 540), new THREE.MeshStandardMaterial({ color: 0xd0d0cc, roughness: 0.6 }));
    roof.position.set(505, 21, 0);
    roof.castShadow = true;
    g.add(roof);
    const local = (x, z) => {
      const v = x, u = -z;
      return [ap.x + u * af.dx + v * af.px, ap.z + u * af.dz + v * af.pz];
    };
    const addObs = (x, z, hx, hy, hz) => {
      const [wx, wz] = local(x, z);
      obstacles.add({ cx: wx, cy: ap.elev, cz: wz, hx, hy, hz, ang: g.rotation.y, alive: true, kind: 'static' });
    };
    addObs(505, 0, 27, 11.5, 270);
    // jet bridges
    const bridgeMat = new THREE.MeshStandardMaterial({ color: 0xb8bcbf, roughness: 0.5, metalness: 0.4 });
    for (let i = -3; i <= 3; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(34, 3.5, 3.5), bridgeMat);
      b.position.set(466, 5.5, i * 120 + 30);
      b.castShadow = true;
      g.add(b);
    }
    // control tower
    const tMat = new THREE.MeshStandardMaterial({ color: 0xcfcac0, roughness: 0.7 });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 5, 48, 16), tMat);
    shaft.position.set(560, 24, -330);
    shaft.castShadow = true;
    g.add(shaft);
    const cab = new THREE.Mesh(new THREE.CylinderGeometry(8, 6.5, 7, 12), new THREE.MeshStandardMaterial({ color: 0x2b3b48, roughness: 0.1, metalness: 0.8 }));
    cab.position.set(560, 51.5, -330);
    cab.castShadow = true;
    g.add(cab);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 1.5, 12), tMat);
    cap.position.set(560, 55.7, -330);
    g.add(cap);
    addObs(560, -330, 8, 28, 8);
    // hangars
    const hMat = new THREE.MeshStandardMaterial({ color: 0x8c949a, roughness: 0.45, metalness: 0.55, side: THREE.DoubleSide });
    for (let i = 0; i < 3; i++) {
      const h = new THREE.Mesh(new THREE.CylinderGeometry(30, 30, 70, 24, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(Math.PI / 2), hMat);
      h.rotation.y = Math.PI / 2;
      h.position.set(500, 0, 380 + i * 90);
      h.castShadow = h.receiveShadow = true;
      g.add(h);
      addObs(500, 380 + i * 90, 35, 15, 30);
    }
    // ------------------------------------------------ lights
    const pts = [], cols = [], sizes = [];
    const light = (x, z, c, s = 1, y = 0.5) => { pts.push(x, y, z); cols.push(...c); sizes.push(s); };
    const white = [1, 0.95, 0.85], green = [0.3, 1, 0.4], red = [1, 0.15, 0.1], blue = [0.25, 0.45, 1], amber = [1, 0.75, 0.3];
    for (let u = -L / 2; u <= L / 2; u += 60) {
      const c = Math.abs(u) > L / 2 - 600 ? amber : white;
      light(-W / 2 - 1.5, -u, white); light(W / 2 + 1.5, -u, c === amber && u > 0 ? amber : white);
    }
    for (let v = -W / 2; v <= W / 2; v += 4) {
      light(v, L / 2 + 2, green, 1.2); light(v, L / 2 - 2 + 0, red, 0.0); // start end: green threshold
      light(v, -L / 2 - 2, red, 1.2); // far end: red
    }
    // centreline lights
    for (let u = -L / 2 + 30; u < L / 2; u += 30) light(0, -u, Math.abs(u) > L / 2 - 900 ? (Math.floor(u / 30) % 2 ? red : white) : white, 0.6, 0.2);
    // approach lighting (both ends)
    for (const s of [1, -1]) {
      for (let d = 60; d <= 900; d += 30) {
        const z = s * (L / 2 + d);
        for (let k = -2; k <= 2; k++) light(k * 1.2, z, white, 1.1, 1 + d * 0.002);
        if (d % 150 === 0) for (let k = -7; k <= 7; k++) light(k * 1.5, z, white, 0.9, 1 + d * 0.002);
      }
    }
    // taxiway edge lights
    for (let u = -L / 2 + 30; u < L / 2 - 20; u += 45) { light(168, -u, blue, 0.7); light(192, -u, blue, 0.7); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    geo.setAttribute('size', new THREE.Float32BufferAttribute(sizes, 1));
    this.lightMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uI: { value: 1 }, uScale: { value: 400 } },
      vertexShader: `#include <common>
        #include <logdepthbuf_pars_vertex>
        attribute float size; attribute vec3 color; varying vec3 vC; uniform float uScale;
        void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix*mv;
          vC = color * clamp(700.0 / -mv.z, 0.07, 1.0);
          gl_PointSize = clamp(size * uScale / -mv.z, 1.0, 22.0);
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `#include <common>
        #include <logdepthbuf_pars_fragment>
        uniform float uI; varying vec3 vC;
        void main(){
          #include <logdepthbuf_fragment>
          float d = length(gl_PointCoord-0.5)*2.0; if(d>1.0) discard;
          float a = pow(1.0-d, 2.0); gl_FragColor = vec4(vC*a*uI*2.2, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const lights = new THREE.Points(geo, this.lightMat);
    lights.frustumCulled = false;
    g.add(lights);
    // PAPI (left of runway, 300 m past each threshold)
    this.papi = [];
    const papiGeo = new THREE.BufferGeometry();
    const pp = [], pc = [], ps = [];
    for (const s of [1, -1]) for (let i = 0; i < 4; i++) {
      const x = s > 0 ? -W / 2 - 15 - i * 9 : W / 2 + 15 + i * 9;
      const z = s * (L / 2 - 300);
      pp.push(x, 1, z); pc.push(1, 1, 1); ps.push(2.2);
      this.papi.push({ x, z, s, i });
    }
    papiGeo.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3));
    papiGeo.setAttribute('color', new THREE.Float32BufferAttribute(pc, 3));
    papiGeo.setAttribute('size', new THREE.Float32BufferAttribute(ps, 1));
    this.papiPts = new THREE.Points(papiGeo, this.lightMat);
    this.papiPts.frustumCulled = false;
    g.add(this.papiPts);
    this._v = new THREE.Vector3();
  }
  update(camPos, night) {
    this.lightMat.uniforms.uI.value = 0.25 + night * 1.0;
    // PAPI: each unit shows white above its angle and red below
    const loc = this.group.worldToLocal(this._v.copy(camPos));
    const col = this.papiPts.geometry.attributes.color;
    const th = [3.5, 3.17, 2.83, 2.5];
    for (let k = 0; k < this.papi.length; k++) {
      const p = this.papi[k];
      const dz = (loc.z - p.z) * p.s; // distance in front of the threshold
      const ang = Math.atan2(loc.y - 1, Math.max(1, dz)) * 180 / Math.PI;
      const white = dz > 0 && ang > th[p.i];
      col.setXYZ(k, 1, white ? 1 : 0.1, white ? 1 : 0.08);
    }
    col.needsUpdate = true;
  }
  // start positions
  threshold(end = 0) {
    const ap = this.ap, af = this.af;
    const u = end === 0 ? -ap.length / 2 + 60 : ap.length / 2 - 60;
    return { x: ap.x + u * af.dx, z: ap.z + u * af.dz, heading: end === 0 ? ap.heading : (ap.heading + 180) % 360 };
  }
  dispose() { this.scene.remove(this.group); }
}

// ------------------------------------------------------------ city
export class City {
  constructor(scene, map, T, obstacles, quality) {
    this.scene = scene;
    const c = map.city;
    const rnd = mulberry32(map.seed + 5);
    const ang = (map.airport.heading % 90) * Math.PI / 180 * 0.5;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const block = 120, street = 22;
    const n = Math.ceil(c.r / block);
    this.grid = { c, ang, ca, sa, block, street, n };
    this.collapsing = [];
    const B = [];
    const af = T.airportFrame;
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const bx = i * block, bz = j * block;
      const d0 = Math.hypot(bx, bz) / c.r;
      if (d0 > 1) continue;
      const lots = d0 < 0.3 ? 1 + Math.floor(rnd() * 2) : 2 + Math.floor(rnd() * 3);
      const inner = block - street;
      for (let l = 0; l < lots; l++) for (let m = 0; m < lots; m++) {
        if (rnd() < 0.08 + d0 * 0.25) continue;
        const lw = inner / lots;
        const lx = bx - inner / 2 + lw * (l + 0.5), lz = bz - inner / 2 + lw * (m + 0.5);
        const wx = c.x + lx * ca - lz * sa, wz = c.z + lx * sa + lz * ca;
        // keep clear of the airport flattened area
        const ux = wx - map.airport.x, uz = wz - map.airport.z;
        const u = ux * af.dx + uz * af.dz, v = ux * af.px + uz * af.pz;
        if (Math.abs(u) < map.airport.length / 2 + 900 && v > -700 && v < 900) continue;
        const d = Math.hypot(lx, lz) / c.r;
        const tall = Math.pow(1 - smoothstep(0, 0.65, d), 2);
        let h = 8 + rnd() * 14 + tall * (40 + rnd() * 150);
        if (d > 0.7) h = 5 + rnd() * 8;
        const fw = lw * (0.55 + rnd() * 0.35), fd = lw * (0.55 + rnd() * 0.35);
        const gy = T.height(wx, wz);
        if (gy < T.waterLevel(wx, wz) + 1) continue;
        B.push({ x: wx, z: wz, y: gy - 2, w: fw, d: fd, h: h + 2, ang, tone: rnd() });
      }
    }
    const maxB = { low: 700, medium: 1200, high: 2000, ultra: 3000 }[quality] || 1500;
    // keep the downtown when trimming to the quality budget
    if (B.length > maxB) { B.sort((p, q) => Math.hypot(p.x - c.x, p.z - c.z) - Math.hypot(q.x - c.x, q.z - c.z)); B.length = maxB; }
    const mat = facadeMaterial('0.38, 0.38, 0.4');
    this.material = mat;
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), mat, B.length);
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), Sv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    this.buildings = [];
    B.forEach((b, i) => {
      Q.setFromAxisAngle(up, -b.ang);
      P.set(b.x, b.y, b.z);
      Sv.set(b.w, b.h, b.d);
      M.compose(P, Q, Sv);
      im.setMatrixAt(i, M);
      const t = b.tone;
      if (b.h > 50) col.setRGB(0.62 + t * 0.2, 0.7 + t * 0.15, 0.78 + t * 0.1);
      else col.setRGB(0.75 + t * 0.2, 0.7 + t * 0.18, 0.62 + t * 0.15);
      im.setColorAt(i, col);
      const ob = { cx: b.x, cy: b.y, cz: b.z, hx: b.w / 2, hy: b.h / 2, hz: b.d / 2, ang: b.ang, alive: true, kind: 'building', index: i, mesh: im, id: 'b' + i, h: b.h };
      obstacles.add(ob);
      this.buildings.push(ob);
    });
    im.castShadow = true;
    im.receiveShadow = true;
    im.instanceMatrix.needsUpdate = true;
    this.mesh = im;
    scene.add(im);
    this.savedMatrices = im.instanceMatrix.array.slice();
    // street lights
    const sp = [];
    for (let i = -n; i <= n; i++) for (let k = -n * 2; k <= n * 2; k++) {
      const lx = i * block + block / 2, lz = k * block / 2;
      if (Math.hypot(lx, lz) > c.r) continue;
      for (const [ax, az] of [[lx, lz], [lz, lx]]) {
        const wx = c.x + ax * ca - az * sa, wz = c.z + ax * sa + az * ca;
        sp.push(wx, T.height(wx, wz) + 7, wz);
      }
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    const sc = new Float32Array(sp.length).fill(0);
    for (let i = 0; i < sc.length; i += 3) { sc[i] = 1; sc[i + 1] = 0.62; sc[i + 2] = 0.28; }
    sg.setAttribute('color', new THREE.BufferAttribute(sc, 3));
    sg.setAttribute('size', new THREE.BufferAttribute(new Float32Array(sp.length / 3).fill(1.4), 1));
    this.streetMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uI: { value: 0 }, uScale: { value: 500 } },
      vertexShader: `#include <common>
        #include <logdepthbuf_pars_vertex>
        attribute float size; attribute vec3 color; varying vec3 vC; uniform float uScale;
        void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix*mv;
          vC = color * clamp(700.0 / -mv.z, 0.12, 1.0);
          gl_PointSize = clamp(size * uScale / -mv.z, 1.0, 12.0);
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `#include <common>
        #include <logdepthbuf_pars_fragment>
        uniform float uI; varying vec3 vC;
        void main(){
          #include <logdepthbuf_fragment>
          float d = length(gl_PointCoord-0.5)*2.0; if(d>1.0) discard;
          gl_FragColor = vec4(vC*pow(1.0-d,2.0)*uI*1.6, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.street = new THREE.Points(sg, this.streetMat);
    this.street.frustumCulled = false;
    scene.add(this.street);
  }
  // a building gives way: instant=true squashes it straight to rubble (replays),
  // otherwise it crumbles over a few seconds, shedding chunks and dust
  destroy(b, instant) {
    if (!b.alive) return;
    b.alive = false;
    const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3();
    this.mesh.getMatrixAt(b.index, M);
    M.decompose(P, Q, S);
    const rubble = Math.min(S.y, 3 + Math.random() * 3 + S.y * 0.04);
    if (instant) {
      S.y = rubble; S.x *= 1.15; S.z *= 1.15;
      M.compose(P, Q, S);
      this.mesh.setMatrixAt(b.index, M);
      this.mesh.instanceMatrix.needsUpdate = true;
      return;
    }
    const tilt = new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
    this.collapsing.push({ b, P: P.clone(), Q: Q.clone(), S: S.clone(), rubble, t: 0, dur: 2.2 + Math.min(5, S.y / 30), tilt, lean: (Math.random() * 0.12 + 0.04) * (S.y > 40 ? 1 : 0.5), emit: 0 });
  }
  // advance crumbling buildings (called every frame with the sim time step)
  animate(dt, fx, fragments, time) {
    if (!this.collapsing.length) return;
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3();
    for (let i = this.collapsing.length - 1; i >= 0; i--) {
      const c = this.collapsing[i];
      c.t += dt;
      const k = Math.min(1, c.t / c.dur);
      const e = k * k * (3 - 2 * k);
      const h = c.S.y + (c.rubble - c.S.y) * e;
      const w = 1 + 0.18 * e;
      // lean over as it goes, with a little shake
      Q.copy(c.Q).premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(c.tilt.z, 0, -c.tilt.x), c.lean * Math.sin(Math.PI * k)));
      P.copy(c.P).add(new THREE.Vector3((Math.random() - 0.5) * 0.4 * (1 - k), 0, (Math.random() - 0.5) * 0.4 * (1 - k)));
      M.compose(P, Q, S.set(c.S.x * w, h, c.S.z * w));
      this.mesh.setMatrixAt(c.b.index, M);
      this.mesh.instanceMatrix.needsUpdate = true;
      if (fx) {
        c.emit += dt;
        const top = c.P.y + h;
        while (c.emit > 0.06) {
          c.emit -= 0.06;
          const rx = (Math.random() - 0.5) * c.S.x, rz = (Math.random() - 0.5) * c.S.z;
          // chunks falling off the crumbling top, dust boiling out at street level
          fx.chunks.add(c.P.x + rx, top - Math.random() * 3, c.P.z + rz, rx * 0.6 + (Math.random() - 0.5) * 6, Math.random() * 4, rz * 0.6 + (Math.random() - 0.5) * 6, 0.5 + Math.random() * 1.6, 0x8a8780, 25);
          const a = Math.random() * Math.PI * 2, rr = Math.max(c.S.x, c.S.z) * (0.5 + Math.random() * 0.4);
          fx.smokePuff(c.P.x + Math.cos(a) * rr, c.P.y + 2 + Math.random() * 6, c.P.z + Math.sin(a) * rr, Math.cos(a) * 6, 1 + Math.random() * 2, Math.sin(a) * 6, 6 + Math.random() * 6, 3, 8 + Math.random() * 8, [0.62, 0.6, 0.56], 0.75);
        }
      }
      if (fragments && c.t < dt * 1.5) {
        // big slabs that tumble away
        fragments.rubble(new THREE.Vector3(c.P.x, c.P.y + c.S.y * 0.6, c.P.z), c.S.x, c.S.y, c.S.z, Math.min(22, 6 + Math.round(c.S.y / 8)), time);
      }
      if (k >= 1) this.collapsing.splice(i, 1);
    }
  }
  restore() {
    this.collapsing.length = 0;
    this.mesh.instanceMatrix.array.set(this.savedMatrices);
    this.mesh.instanceMatrix.needsUpdate = true;
    for (const b of this.buildings) b.alive = true;
  }
  update(night) {
    this.material.userData.nightUniform.value = night;
    this.streetMat.uniforms.uI.value = night;
  }
  dispose() { this.scene.remove(this.mesh); this.scene.remove(this.street); this.mesh.dispose(); }
}

// Procedural terrain: shared by the main thread (collision fallback) and the
// terrain worker (tile generation). No three.js dependency.
import { Simplex, clamp, smoothstep, lerp } from '../core/math.js';

export const SURF = ['water', 'sand', 'grass', 'forest', 'rock', 'snow', 'asphalt', 'concrete', 'urban', 'dirt'];
export const S = { water: 0, sand: 1, grass: 2, forest: 3, rock: 4, snow: 5, asphalt: 6, concrete: 7, urban: 8, dirt: 9 };

export function airportFrame(ap) {
  const h = (ap.heading * Math.PI) / 180;
  return { dx: Math.sin(h), dz: -Math.cos(h), px: Math.cos(h), pz: Math.sin(h) };
}

export function makeTerrain(map) {
  const n1 = new Simplex(map.seed), n2 = new Simplex(map.seed + 1), n3 = new Simplex(map.seed + 2), n4 = new Simplex(map.seed + 3);
  const ap = map.airport, af = airportFrame(ap);
  const half = ap.length / 2;
  const city = map.city;
  const fbm = (x, z, oct) => {
    let a = 1, f = 1, s = 0, t = 0;
    for (let i = 0; i < oct; i++) { s += a * n1.noise2(x * f, z * f); t += a; a *= 0.5; f *= 2.03; }
    return s / t;
  };
  const ridged = (x, z, oct) => {
    let a = 1, f = 1, s = 0, t = 0, w = 1;
    for (let i = 0; i < oct; i++) {
      let v = 1 - Math.abs(n2.noise2(x * f + i * 3.1, z * f - i * 1.7));
      v *= v; v *= w; w = clamp(v * 1.6, 0, 1);
      s += v * a; t += a; a *= 0.5; f *= 2.1;
    }
    return s / t;
  };
  const apLocal = (x, z) => {
    const rx = x - ap.x, rz = z - ap.z;
    return [rx * af.dx + rz * af.dz, rx * af.px + rz * af.pz];
  };
  // distance outside the flattened airport rectangle (runway, taxiway, apron)
  const apDist = (u, v) => {
    const du = Math.max(0, Math.abs(u) - (half + 350));
    const dv = Math.max(0, Math.abs(v - 90) - 430); // includes the military base across the runway
    return Math.hypot(du, dv);
  };

  function natural(x, z) {
    const wx = x + 1600 * n3.noise2(x / 9000, z / 9000);
    const wz = z + 1600 * n3.noise2(x / 9000 + 5.2, z / 9000 + 1.3);
    let land;
    if (map.shape === 'island') {
      const d = Math.hypot(wx, wz) / map.islandRadius;
      land = 1 - smoothstep(0.74, 1.0, d + 0.08 * n4.noise2(x / 2500, z / 2500));
    } else if (map.shape === 'coast') {
      land = 1 - smoothstep(-2600, 1800, wx - map.coastX + 900 * n4.noise2(x / 4000, z / 4000));
      land *= 1 - smoothstep(0.86, 1.0, Math.max(Math.abs(wx), Math.abs(wz)) / map.islandRadius);
    } else {
      land = 1 - smoothstep(0.82, 1.0, Math.max(Math.abs(wx), Math.abs(wz)) / map.islandRadius);
    }
    const hills = (fbm(wx / 3600, wz / 3600, 5) * 0.5 + 0.5) * map.hillAmp;
    const mc = map.mtnCenter;
    let mask = 1 - smoothstep(0.15, 1.0, Math.hypot(wx - mc[0], wz - mc[1]) / map.mtnRadius);
    if (map.valley) {
      const vd = Math.hypot(x - map.valley.x, z - map.valley.z);
      mask *= smoothstep(map.valley.r * 0.55, map.valley.r * 1.7, vd);
    }
    let mtn = ridged(wx / map.mtnScale, wz / map.mtnScale, 6);
    mtn = Math.pow(mtn, 1.7) * map.mtnAmp * mask;
    let h = map.base + hills + mtn;
    if (map.terrace) {
      const t = map.terrace, k = h / t, f = k - Math.floor(k);
      const tf = (Math.floor(k) + smoothstep(0.42, 0.62, f)) * t;
      h = lerp(h, tf, 0.85 * smoothstep(map.base + 30, map.base + 140, h));
    }
    const s = smoothstep(0.0, 0.5, land);
    h = lerp(-50 - 160 * (1 - land) + 20 * n4.noise2(x / 900, z / 900), h * (0.4 + 0.6 * s), s);
    return h;
  }

  function height(x, z) {
    const [u, v] = apLocal(x, z);
    const dA = apDist(u, v);
    if (dA <= 0) return ap.elev;
    let h = natural(x, z);
    for (const L of map.lakes) {
      const dl = Math.hypot(x - L.x, z - L.z) / L.r;
      if (dl < 1.8) {
        const bed = L.level - 45 * (1 - Math.min(1, dl * dl)) - 2;
        const wIn = 1 - smoothstep(0.8, 1.02, dl);
        const rim = L.level + 3 + 25 * (1 - smoothstep(1.0, 1.8, dl));
        if (dl > 0.95) h = Math.max(h, lerp(rim, h, smoothstep(1.0, 1.8, dl)));
        h = lerp(h, bed, wIn);
      }
    }
    if (city) {
      const dc = Math.hypot(x - city.x, z - city.z);
      const wc = 1 - smoothstep(city.r * 0.75, city.r * 1.5, dc);
      if (wc > 0) h = lerp(h, city.elev + 4 * n4.noise2(x / 700, z / 700), wc * 0.96);
    }
    const wA = 1 - smoothstep(0, 1100, dA);
    if (wA > 0) h = lerp(h, ap.elev, smoothstep(0, 1, wA));
    return h;
  }

  function waterLevel(x, z) {
    for (const L of map.lakes) if (Math.hypot(x - L.x, z - L.z) < L.r * 1.25) return L.level;
    return 0;
  }

  // surface class for a point with known height and normal-y
  function classify(x, z, h, ny) {
    const wl = waterLevel(x, z);
    if (h < wl - 0.3) return S.water;
    const [u, v] = apLocal(x, z);
    if (Math.abs(u) < half && Math.abs(v) < ap.width / 2 + 3) return S.asphalt;
    if (Math.abs(u) < half - 20 && Math.abs(v - 180) < 13) return S.asphalt;
    if (Math.abs(v - 110) < 88 && (Math.abs(u - half + 160) < 11 || Math.abs(u + half - 160) < 11 || Math.abs(u) < 11)) return S.asphalt;
    if (v > 205 && v < 470 && Math.abs(u) < 650) return S.concrete;
    // military base apron and its taxiway links
    if (v < -63 && v > -337 && Math.abs(u) < 652) return S.concrete;
    if (v <= -22 && v >= -75 && (Math.abs(u) < 12 || Math.abs(u - 450) < 12 || Math.abs(u + 450) < 12)) return S.asphalt;
    if (apDist(u, v) <= 0) return S.grass;
    if (city && Math.hypot(x - city.x, z - city.z) < city.r * 0.92) return S.urban;
    const nn = n4.noise2(x / 300, z / 300);
    if (h > map.snowLine + 140 * nn && ny > 0.55) return S.snow;
    if (ny < 0.74 || h > map.treeLine + 180 + 120 * nn) return S.rock;
    if (h < wl + 3.5 + 2.5 * nn && wl === 0) return S.sand;
    const fn = fbm(x / 1700 + 40, z / 1700 - 20, 3) + 0.25 * n3.noise2(x / 260, z / 260);
    if (fn > 0.62 - map.forest && h < map.treeLine && ny > 0.8) return S.forest;
    if (map.forest < 0.1 && n3.noise2(x / 600, z / 600) > 0.55) return S.dirt;
    return S.grass;
  }

  return { height, classify, waterLevel, natural, apLocal, airportFrame: af, map };
}

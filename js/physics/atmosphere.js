// ISA atmosphere and a spatially varying wind/turbulence field.
import { Simplex, clamp } from '../core/math.js';

export function airDensity(h) {
  h = clamp(h, -500, 20000);
  if (h < 11000) return 1.225 * Math.pow(1 - 2.25577e-5 * h, 4.25588);
  return 0.36392 * Math.exp(-(h - 11000) / 6341.6);
}
export function speedOfSound(h) {
  const T = h < 11000 ? 288.15 - 0.0065 * h : 216.65;
  return Math.sqrt(1.4 * 287.05 * T);
}

export class WindField {
  constructor(seed = 7) {
    this.noise = new Simplex(seed);
    this.speed = 0; // m/s at 10 m reference, grows with altitude
    this.dirDeg = 270; // direction wind comes FROM (meteorological)
    this.turbulence = 0; // 0..1 intensity
    this.gustiness = 0; // 0..1
    this.time = 0;
    this._gust = 0;
    this._gustTarget = 0;
    this._gustTimer = 0;
  }
  update(dt, rnd = Math.random) {
    this.time += dt;
    this._gustTimer -= dt;
    if (this._gustTimer <= 0) {
      this._gustTimer = 2 + rnd() * 6;
      this._gustTarget = this.gustiness * (rnd() * 1.6 - 0.3) * (4 + this.speed * 0.6);
    }
    this._gust += (this._gustTarget - this._gust) * Math.min(1, dt * 0.8);
  }
  // Writes the wind velocity (world frame, m/s, direction air moves TO) into out.
  sample(x, y, z, agl, out) {
    const d = (this.dirDeg * Math.PI) / 180;
    // Heading convention: 0 = north (-Z), 90 = east (+X). Wind FROM dir blows toward dir+180.
    const toX = -Math.sin(d), toZ = Math.cos(d);
    const hf = clamp(Math.log(Math.max(agl, 0.5) / 0.05) / Math.log(10 / 0.05), 0.1, 1.0) *
      (1 + Math.min(y, 9000) / 6000);
    const base = this.speed * hf + this._gust;
    let tx = 0, ty = 0, tz = 0;
    if (this.turbulence > 0.001) {
      const n = this.noise, t = this.time * 0.35, s = 1 / 90;
      const amp = this.turbulence * (3 + this.speed * 0.25) * (agl < 300 ? 0.6 + agl / 750 : 1);
      tx = n.noise3(x * s, y * s + 11.3, z * s + t) * amp;
      ty = n.noise3(x * s + 31.7, y * s, z * s - t) * amp * 0.8;
      tz = n.noise3(x * s - 17.1, y * s + t, z * s + 5.5) * amp;
      // smaller, faster eddies
      const s2 = 1 / 22, t2 = this.time * 1.3;
      tx += n.noise3(x * s2, y * s2, z * s2 + t2) * amp * 0.35;
      ty += n.noise3(x * s2 + 9, y * s2 + t2, z * s2) * amp * 0.45;
      tz += n.noise3(x * s2 + t2, y * s2 - 4, z * s2) * amp * 0.35;
    }
    out.set(toX * base + tx, ty, toZ * base + tz);
    return out;
  }
}

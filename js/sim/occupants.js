// People on board: a realistic load per aircraft, spread over the cabin
// sections, and a simple injury model driven by what each section goes
// through in a crash (impact severity, break-up, fire, water).
export class Occupants {
  constructor(def) {
    this.def = def;
    const pax = def.pax ?? 0, crew = def.crew ?? 1;
    this.total = pax + crew;
    const F = def.model.fuselage;
    // cabin sections weighted by how much of the passenger cabin they hold
    const w = [];
    const z0 = F.windows ? F.windows.z0 : -1, z1 = F.windows ? F.windows.z1 : 1;
    for (const s of F.sections) {
      const len = Math.max(0, Math.min(s.z1, z1) - Math.max(s.z0, z0));
      w.push({ part: s.part, w: len });
    }
    const sum = w.reduce((a, b) => a + b.w, 0) || 1;
    this.groups = [];
    let left = pax;
    w.forEach((g, i) => {
      const n = i === w.length - 1 ? left : Math.round((pax * g.w) / sum);
      left -= n;
      this.groups.push({ part: g.part, n, maxS: 0, broken: 0, fire: 0, water: 0 });
    });
    // flight crew sit up front
    const deck = this.groups.find((g) => g.part === 'nose') || this.groups[0];
    deck.n += crew;
    this.byPart = Object.fromEntries(this.groups.map((g) => [g.part, g]));
    this.crashed = false;
  }
  // a hard contact on a structural part (normal impact speed s, m/s)
  impact(part, s) {
    const g = this.byPart[part] || (part === 'center' ? this.byPart.center : null);
    if (g) g.maxS = Math.max(g.maxS, s);
    else if (/^wing/.test(part)) for (const k of ['center']) if (this.byPart[k]) this.byPart[k].maxS = Math.max(this.byPart[k].maxS, s * 0.5);
    if (s > 9) this.crashed = true;
  }
  // a section torn apart into small pieces
  shattered(parts, severity) {
    for (const id of parts) {
      const g = this.byPart[id];
      if (g) g.broken = Math.max(g.broken, Math.min(0.97, 0.55 + severity / 90));
    }
    this.crashed = true;
  }
  // a section ripped off the airframe (open to the elements, people thrown about)
  separated(parts, severity) {
    for (const id of parts) {
      const g = this.byPart[id];
      if (g) g.broken = Math.max(g.broken, Math.min(0.6, 0.05 + severity / 120));
    }
    this.crashed = true;
  }
  hullLoss() { this.crashed = true; }
  // the whole aircraft blew up: nobody on board survives
  blownUp() { for (const g of this.groups) { g.broken = 1; g.maxS = Math.max(g.maxS, 100); } this.crashed = true; }
  // everyone still alive has left the aircraft: the count no longer changes
  evacuate(n) { this.out = n; }
  // per-second effects of fire and water while people are still inside
  step(dt, { burning, inWater, evacuated }) {
    if (!this.crashed || this.out !== undefined) return;
    const k = evacuated ? 0.15 : 1;
    for (const g of this.groups) {
      if (burning) g.fire = Math.min(0.7, g.fire + dt * 0.004 * k);
      // in the water people are only at risk once the cabin floods (inWater = flooding 0..1)
      if (inWater) g.water = Math.min(0.6, g.water + dt * 0.03 * Math.max(0, inWater - 0.2) * k);
    }
  }
  static impactLoss(s) {
    if (s < 11) return 0;
    return Math.min(1, Math.pow((s - 11) / 42, 1.5));
  }
  get alive() {
    if (this.out !== undefined) return this.out;
    let a = 0;
    for (const g of this.groups) {
      let surv = (1 - Occupants.impactLoss(g.maxS)) * (1 - g.broken) * (1 - g.fire) * (1 - g.water);
      a += Math.round(g.n * Math.max(0, surv));
    }
    return Math.min(this.total, a);
  }
}

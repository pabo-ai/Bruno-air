// Airliners parked at the terminal gates. They can be shot up, blown apart,
// rammed (they break up like the player's aircraft), or boarded and flown.
import * as THREE from 'three';
import { buildAircraftModel, bakeStatic } from '../aircraft/builder.js';
import { AIRCRAFT } from '../aircraft/definitions.js';

const V3 = THREE.Vector3;
const GATES = ['ct72', 'mj200', 'mj350', 'mj200', 'mj900', 'mj200', 'mj350'];

export class ParkedPlanes {
  constructor(scene, map, combat, obstacles) {
    this.scene = scene;
    this.combat = combat;
    this.world = null; // set by the World
    const ap = map.airport;
    const g = new THREE.Group();
    g.position.set(ap.x, ap.elev, ap.z);
    g.rotation.y = -ap.heading * Math.PI / 180;
    g.updateMatrixWorld(true);
    scene.add(g);
    this.group = g;
    const L = (x, z, y = 0) => g.localToWorld(new V3(x, y, z));
    const o = L(0, 0), ex = L(1, 0).sub(o);
    this.hdg = (Math.atan2(ex.x, -ex.z) * 180 / Math.PI + 360) % 360; // nose toward the terminal
    const ang = Math.atan2(-ex.z, ex.x); // obstacle boxes: local x along the fuselage
    this.elev = ap.elev;
    this._undo = [];
    // one merged model per type, shared by every plane of that type
    const templates = {};
    const tpl = (id) => {
      if (!templates[id]) {
        const raw = buildAircraftModel(AIRCRAFT[id], { lite: true }).root;
        raw.traverse((ob) => { if (ob.isSprite || ob.isLight) ob.visible = false; });
        templates[id] = bakeStatic(raw);
      }
      return templates[id];
    };
    this.planes = [];
    GATES.forEach((id, i) => {
      const def = AIRCRAFT[id];
      const st = def.model.fuselage.stations;
      const noseZ = st[0][0], tailZ = st[st.length - 1][0];
      const R = st.reduce((m, q) => Math.max(m, q[2]), 0);
      const z = (i - 3) * 120 + 30;
      const x = 445 + noseZ; // nose stops at the jet bridge
      const gd = def.gears[1];
      const y = -(gd.attach[1] - gd.ext - gd.r) - 0.08;
      const m = tpl(id).clone();
      m.rotation.y = -Math.PI / 2;
      m.position.set(x, y, z);
      g.add(m);
      const size = def.size || 30;
      const t = combat.register({ kind: 'airliner', pos: L(x, z, y), r: size * 0.3, hp: 200 + size * 6, lockable: true, surface: 'metal', name: 'Parked ' + def.name });
      // solid hull for collisions: fuselage and wings
      const wing = def.model.wings[0];
      const semi = wing.stations[wing.stations.length - 1][0];
      const midX = x - (noseZ + tailZ) / 2;
      const fus = L(midX, z), wingC = L(x, z);
      const boxes = [
        { cx: fus.x, cz: fus.z, cy: ap.elev, hx: Math.abs(tailZ - noseZ) / 2, hy: (y + R * 1.05) / 2, hz: R * 1.02, ang, alive: true, kind: 'parked' },
        { cx: wingC.x, cz: wingC.z, cy: ap.elev + Math.max(0.5, y - R * 0.8), hx: size * 0.09, hy: R * 0.35, hz: semi, ang, alive: true, kind: 'parked' },
      ];
      for (const b of boxes) obstacles.add(b);
      const plane = { def, id, mesh: m, t, x, z, y, boxes, world: L(x, z, 0), out: L(x - size * 0.6, z, 0), taken: false, broken: false };
      for (const b of boxes) b.plane = plane;
      t.onKill = (p, dir, ctx) => this._breakUp(plane, ctx, { point: p, blast: true });
      this.planes.push(plane);
    });
  }

  // the player's aircraft ran into a parked one
  smash(plane, point, vel, ctx) {
    if (plane.broken || plane.taken) return;
    this._breakUp(plane, ctx, { point, vel, blast: false });
  }

  // break the airliner into big tumbling chunks, with fire where the tanks were
  _breakUp(plane, ctx, o) {
    if (plane.broken) return;
    plane.broken = true;
    plane.t.alive = false;
    for (const b of plane.boxes) b.alive = false;
    const { mesh, def } = plane;
    const size = def.size || 30, S = size / 40;
    const fx = ctx.fx, frags = ctx.fragments || (this.world && this.world.fragments);
    const centre = plane.t.pos.clone();
    const hit = (o.point || centre).clone();
    if (fx) {
      fx.explosion(hit, (o.blast ? 1.4 : 1.1) + 1.1 * S, null);
      fx.explosion(centre, 1 + 0.9 * S, null);
      fx.shards(hit, o.vel ? o.vel.clone().multiplyScalar(0.3) : new V3(0, 8, 0), 30, [0xf2f2f0, 0xc8ccd0, 0x9aa0a6]);
    }
    ctx.audio && ctx.audio.explosion(1 + S * 0.5);
    ctx.camera && ctx.camera.shake && ctx.camera.shake(1.2);
    if (frags) {
      mesh.updateMatrixWorld(true);
      const v = o.vel ? o.vel.clone() : null;
      const reach = size * 0.35;
      const velAt = (p, out) => {
        out.set(0, 0, 0);
        // pieces near the point of impact are carried along, far ones barely move
        if (v) out.copy(v).multiplyScalar(0.55 * Math.exp(-p.distanceTo(hit) / reach));
        return out;
      };
      const pieces = frags.shatter(mesh.children, {
        cell: Math.max(1.6, size * (o.blast ? 0.075 : 0.065)),
        maxPieces: Math.round(46 + 34 * Math.sqrt(S)), minPieces: 12,
        velAt, center: hit, spread: o.blast ? 7 + 4 * S : 3 + (v ? Math.min(10, v.length() * 0.06) : 0),
        t: ctx.time || 0, density: 16,
      });
      if (pieces.length) {
        mesh.visible = false;
        this._undo.push(() => { mesh.visible = true; });
      }
    }
    // fuel fires on the ground where the wings were
    if (fx) {
      const g = this.group;
      const span = def.model.wings[0].stations[def.model.wings[0].stations.length - 1][0];
      for (const [dx, dz] of [[0, 0], [0, span * 0.4], [0, -span * 0.4], [-size * 0.25, 0]]) {
        const fp = g.localToWorld(new V3(plane.x + dx, 0.6, plane.z + dz));
        fx.addEmitter({ kind: 'fire', getPos: (out) => out.copy(fp), rate: 40, intensity: 1, size: 2.4 * Math.sqrt(S), duration: 200 });
        fx.addEmitter({ kind: 'smoke', getPos: (out) => out.copy(fp), rate: 7, intensity: 1, size: 5 * Math.sqrt(S), color: [0.05, 0.05, 0.05], alpha: 0.85, grow: 6, duration: 220 });
      }
    }
    if (ctx.scars && ctx.world) ctx.scars.burn(centre.clone().setY(this.elev), 12 * S, ctx.time || 0, ctx.world.env);
    if (this.world && this.world.alarm) this.world.alarm(centre, 250);
  }

  update() {}

  nearest(p) {
    let best = null, bd = 1e9;
    for (const pl of this.planes) {
      if (pl.taken || pl.broken) continue;
      const d = Math.hypot(pl.world.x - p.x, pl.world.z - p.z);
      const reach = (pl.def.size || 30) * 0.45 + 5;
      if (d < reach && d < bd) { bd = d; best = pl; }
    }
    return best;
  }
  // standing on the apron between two gates, facing out across the parked jets
  spawnFoot() {
    const g = this.group;
    const p = g.localToWorld(new V3(482, 0, 90));
    const d = g.localToWorld(new V3(481, 0, 90)).sub(p);
    return { pos: p, yaw: Math.atan2(-d.x, -d.z) };
  }
  take(pl) {
    pl.taken = true; pl.mesh.visible = false; pl.t.alive = false;
    for (const b of pl.boxes) b.alive = false;
  }
  reset() {
    for (const u of this._undo.splice(0)) u();
    for (const pl of this.planes) {
      pl.taken = false; pl.broken = false; pl.mesh.visible = true; pl.t.alive = true; pl.t.hp = pl.t.maxHp;
      for (const b of pl.boxes) b.alive = true;
    }
  }
  dispose() { this.scene.remove(this.group); }
}

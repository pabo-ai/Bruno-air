// Airliners parked at the terminal gates. They can be shot up and blown
// apart, or boarded and flown away.
import * as THREE from 'three';
import { buildAircraftModel } from '../aircraft/builder.js';
import { AIRCRAFT } from '../aircraft/definitions.js';

const V3 = THREE.Vector3;
const GATES = ['ct72', 'mj200', 'mj350', 'mj200', 'mj900', 'mj200', 'mj350'];

export class ParkedPlanes {
  constructor(scene, map, combat) {
    this.scene = scene;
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
    this.charred = new THREE.MeshStandardMaterial({ color: 0x171514, roughness: 1 });
    this._undo = [];
    const templates = {};
    const tpl = (id) => {
      if (!templates[id]) {
        const t = buildAircraftModel(AIRCRAFT[id], { lite: true }).root;
        t.traverse((ob) => { if (ob.isSprite || ob.isLight) ob.visible = false; });
        templates[id] = t;
      }
      return templates[id];
    };
    this.planes = [];
    GATES.forEach((id, i) => {
      const def = AIRCRAFT[id];
      const st = def.model.fuselage.stations;
      const noseZ = st[0][0];
      const z = (i - 3) * 120 + 30;
      const x = 446 + noseZ - 1; // nose stops at the jet bridge
      const gd = def.gears[1];
      const y = -(gd.attach[1] - gd.ext - gd.r) - 0.08;
      const m = tpl(id).clone(true);
      m.rotation.y = -Math.PI / 2;
      m.position.set(x, y, z);
      g.add(m);
      const size = def.size || 30;
      const t = combat.register({ kind: 'airliner', pos: L(x, z, 2 + size * 0.06), r: size * 0.3, hp: 200 + size * 6, lockable: true, surface: 'metal', name: 'Parked ' + def.name });
      const plane = { def, id, mesh: m, t, x, z, world: L(x, z, 0), out: L(x - (def.size || 30) * 0.6, z, 0), taken: false };
      t.onKill = (p, dir, ctx) => this._blowUp(plane, ctx);
      this.planes.push(plane);
    });
  }

  _blowUp(plane, ctx) {
    const { mesh, def } = plane;
    const S = (def.size || 30) / 40;
    ctx.fx.explosion(plane.t.pos, 1.6 + 1.2 * S, null);
    ctx.audio && ctx.audio.explosion(1 + S * 0.5);
    ctx.camera && ctx.camera.shake && ctx.camera.shake(1.2);
    const saved = [];
    mesh.traverse((ob) => { if (ob.isMesh) { saved.push([ob, ob.material]); ob.material = this.charred; } });
    const pos = mesh.position.clone(), rot = mesh.rotation.clone();
    // the gear gives way and the hull settles, broken
    mesh.position.y -= 1.4 * Math.sqrt(S);
    mesh.rotation.z = (Math.random() - 0.5) * 0.12;
    mesh.rotation.x = (Math.random() - 0.5) * 0.06;
    this._undo.push(() => { for (const [ob, mt] of saved) ob.material = mt; mesh.position.copy(pos); mesh.rotation.copy(rot); });
    // fuel fires along the wings and fuselage
    const g = this.group;
    const span = def.model.wings[0].stations[def.model.wings[0].stations.length - 1][0];
    for (const [dx, dz] of [[0, 0], [0, span * 0.45], [0, -span * 0.45], [-(def.size || 30) * 0.25, 0]]) {
      const fp = g.localToWorld(new V3(plane.x + dx, 1.5, plane.z + dz));
      ctx.fx.addEmitter({ kind: 'fire', getPos: (out) => out.copy(fp), rate: 50, intensity: 1, size: 2.5 * Math.sqrt(S), duration: 200 });
      ctx.fx.addEmitter({ kind: 'smoke', getPos: (out) => out.copy(fp), rate: 9, intensity: 1, size: 5 * Math.sqrt(S), color: [0.05, 0.05, 0.05], alpha: 0.85, grow: 6, duration: 220 });
    }
    ctx.fx.shards(plane.t.pos, new V3(0, 8, 0), 30, [0xf2f2f0, 0xc8ccd0, 0x9aa0a6]);
    if (ctx.world && ctx.world.alarm) ctx.world.alarm(plane.t.pos, 250);
  }

  // the player's aircraft ploughing into a parked one: both go up
  update(dt, ctx) {
    const ac = ctx.ac;
    if (!ac || ac.fm.vel.length() < 8) return;
    const fm = ac.fm, R = (ac.def.size || 20) * 0.3;
    for (const pl of this.planes) {
      if (!pl.t.alive || pl.taken) continue;
      const d = fm.pos.distanceTo(pl.t.pos);
      if (d < pl.t.r + R) {
        ctx.combat._damage(pl.t, 1e5, pl.t.pos.clone(), fm.vel.clone().normalize(), ctx);
        ctx.combat.explode(pl.t.pos.clone().setY(pl.t.pos.y + 2), 30, 120, 'parked', ctx, 1.4);
      }
    }
  }

  nearest(p) {
    let best = null, bd = 1e9;
    for (const pl of this.planes) {
      if (pl.taken || !pl.t.alive) continue;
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
  take(pl) { pl.taken = true; pl.mesh.visible = false; pl.t.alive = false; }
  reset() {
    for (const u of this._undo.splice(0)) u();
    for (const pl of this.planes) { pl.taken = false; pl.mesh.visible = true; pl.t.alive = true; pl.t.hp = pl.t.maxHp; }
  }
  dispose() { this.scene.remove(this.group); }
}

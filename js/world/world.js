// World: composes terrain, water, sky, clouds, weather, airport and city and
// exposes the environment interface used by the physics (ground, obstacles, wind).
import * as THREE from 'three';
import { Terrain } from './terrain.js';
import { Water } from './water.js';
import { SkySystem } from './sky.js';
import { Clouds } from './clouds.js';
import { Weather, WEATHER } from './weather.js';
import { Airport, City, ObstacleIndex } from './structures.js';
import { WindField } from '../physics/atmosphere.js';
import { MilitaryBase } from './base.js';
import { Combat } from '../combat/combat.js';
import { ParkedPlanes } from './apron.js';
import { CityLife } from './traffic.js';

export class World {
  constructor(renderer, scene, map, quality, audio) {
    this.renderer = renderer;
    this.scene = scene;
    this.map = map;
    this.quality = quality;
    this.terrain = new Terrain(scene, map, quality);
    this.water = new Water(scene, map);
    this.terrain.onHeightmap = (t) => this.water.setHeightTexture(t);
    this.sky = new SkySystem(renderer, scene);
    this.sky.setShadowQuality(quality);
    this.clouds = new Clouds(scene);
    this.weather = new Weather(scene, audio);
    this.obstacles = new ObstacleIndex();
    this.airport = new Airport(scene, map, this.terrain.fn, this.obstacles);
    this.city = new City(scene, map, this.terrain.fn, this.obstacles, quality);
    this.combat = new Combat(scene, quality);
    this.base = new MilitaryBase(scene, map, this.obstacles, this.combat, quality);
    this.parked = new ParkedPlanes(scene, map, this.combat, this.obstacles);
    this.parked.world = this;
    this.life = new CityLife(scene, map, this.city, this.combat, quality, (x, z) => { const f = this.terrain.fn; return f.height(x, z) < f.waterLevel(x, z) + 0.3; });
    this.fragments = null;
    this.wind = new WindField(map.seed + 4);
    this.hours = 10;
    this.cycle = 0; // hours per real minute
    this.preset = WEATHER.clear;
    this.cloudDensity = 0;
    this.fx = null;
    this._g = { h: 0, nx: 0, ny: 1, nz: 0, surface: 'grass', wl: 0 };
    this._o = {};
    this._w = new THREE.Vector3();
    this.destroyedBuildings = new Set();
    // physics environment
    const self = this;
    this.env = {
      wind: this.wind,
      ground: (x, z, out) => self.terrain.ground(x, z, out),
      obstacle: (x, y, z, out) => self.obstacle(x, y, z, out || {}),
      get obstacleHeight() { return Math.min(220, self.obstacles.maxHeight + 25); },
      groundHeight: (x, z) => { const g = self.terrain.ground(x, z, self._g); return Math.max(g.h, g.surface === 'water' ? g.wl : -1e9); },
      isWater: (x, z) => self.terrain.ground(x, z, self._g).surface === 'water',
      windAt: (p) => self.wind.sample(p.x, p.y, p.z, 100, self._w),
    };
  }

  obstacle(x, y, z, out) {
    const b = this.obstacles.query(x, y, z, out);
    if (b) return b;
    const t = this.terrain.treeAt(x, y, z);
    if (t) { out.kind = 'tree'; out.ref = t; out.size = t.type === 2 ? 0.3 : t.type === 0 ? 1 : 0.8; out.nx = 0; out.ny = 1; out.nz = 0; out.pen = 0; return out; }
    return null;
  }

  setWeather(preset, overrides = {}) {
    this.preset = preset;
    this.weather.set(preset);
    this.clouds.build(preset.clouds, this.quality, this.map.seed);
    this.wind.speed = overrides.wind ?? preset.wind;
    this.wind.dirDeg = overrides.windDir ?? this.wind.dirDeg;
    this.wind.turbulence = overrides.turbulence ?? preset.turbulence;
    this.wind.gustiness = preset.gust;
  }

  destroyBuilding(b, pos, vel, silent) {
    if (!b.alive || b.kind !== 'building') return;
    this.destroyedBuildings.add(b.id);
    this.city.destroy(b, silent || !this.fx);
    if (silent || !this.fx) return;
    this.alarm(new THREE.Vector3(b.cx, b.cy, b.cz), 220);
    const fx = this.fx;
    const p = new THREE.Vector3(b.cx, b.cy + Math.min(b.h, 30) * 0.5, b.cz);
    const k = Math.min(3, b.h / 30 + 0.6);
    for (let i = 0; i < 40 * k; i++) fx.smokePuff(p.x + (Math.random() - 0.5) * b.hx * 2, b.cy + Math.random() * b.h * 0.7, p.z + (Math.random() - 0.5) * b.hz * 2, (Math.random() - 0.5) * 8 + (vel ? vel.x * 0.1 : 0), Math.random() * 6, (Math.random() - 0.5) * 8 + (vel ? vel.z * 0.1 : 0), 5 + Math.random() * 8, 3, 8 + Math.random() * 10, [0.6, 0.58, 0.55], 0.8);
    for (let i = 0; i < 30 * k; i++) fx.chunks.add(p.x + (Math.random() - 0.5) * b.hx, b.cy + Math.random() * b.h * 0.5, p.z + (Math.random() - 0.5) * b.hz, (Math.random() - 0.5) * 18 + (vel ? vel.x * 0.25 : 0), Math.random() * 12, (Math.random() - 0.5) * 18 + (vel ? vel.z * 0.25 : 0), 0.4 + Math.random() * 1.4, 0x8a8a85, 25);
  }
  // something loud or dangerous happened at p: people within r run
  alarm(p, r) { if (this.life) this.life.alarm(p, r); }
  // per-frame city life and crumbling buildings (sim time step)
  updateLife(dt, ctx) {
    this.city.animate(dt, this.fx, this.fragments, ctx.time);
    this.life.update(dt, ctx);
  }
  resetLife() { this.parked.reset(); this.life.reset(); }
  destroyBuildingById(id, silent) {
    const b = this.city.buildings.find((x) => x.id === id);
    if (b) this.destroyBuilding(b, null, null, silent);
  }
  destroyTree(t, pos, vel, silent) {
    if (!t || !t.alive) return;
    this.terrain.destroyTree(t);
    if (silent || !this.fx) return;
    const fx = this.fx;
    for (let i = 0; i < 10; i++) fx.chunks.add(t.x + (Math.random() - 0.5) * 2, t.y + Math.random() * t.h, t.z + (Math.random() - 0.5) * 2, (vel ? vel.x * 0.3 : 0) + (Math.random() - 0.5) * 8, Math.random() * 6, (vel ? vel.z * 0.3 : 0) + (Math.random() - 0.5) * 8, 0.3 + Math.random() * 0.6, i % 2 ? 0x2d4a1e : 0x4a3520, 15);
    for (let i = 0; i < 6; i++) fx.smokePuff(t.x, t.y + t.h * 0.6, t.z, (Math.random() - 0.5) * 4, Math.random() * 2, (Math.random() - 0.5) * 4, 2 + Math.random() * 2, 3, 3 + Math.random() * 3, [0.3, 0.42, 0.2], 0.6);
  }
  restoreDestruction() {
    if (this.destroyedBuildings.size) { this.city.restore(); this.destroyedBuildings.clear(); }
    this.terrain.restoreTrees();
  }

  update(dt, simDt, camera, camVel, focus, shadowSize, paused) {
    if (!paused) this.hours = (this.hours + (this.cycle * simDt) / 60 + 24) % 24;
    this.wind.update(simDt);
    this.terrain.update(camera.position, focus);
    const flash = this.weather.flash;
    this.sky._camPos = camera.position;
    this.sky.flash = flash;
    this.sky.update(this.hours, this.preset.overcast, this.preset.visibility * (1 - this.cloudDensity * 0.985), focus, shadowSize, dt);
    const windV = this.wind.sample(camera.position.x, camera.position.y, camera.position.z, 300, this._w);
    this.clouds.update(simDt, camera, windV, this.sky, this.preset.overcast * 0.7 + (this.preset.clouds.type === 'storm' ? 0.3 : 0), flash);
    this.cloudDensity = this.clouds.density(camera.position);
    this.weather.update(simDt, camera, camVel, windV);
    this.water.update(simDt, this.wind.speed, camera.position);
    const night = 1 - this.sky.daylight;
    this.airport.update(camera.position, Math.max(night, this.preset.visibility < 5000 ? 0.7 : 0));
    this.city.update(Math.max(0, night * 1.1 - 0.1));
    this.renderer.toneMappingExposure = this.sky.exposure;
    return { night, flash };
  }

  dispose() {
    this.terrain.dispose();
    this.water.dispose();
    this.clouds.dispose();
    this.airport.dispose();
    this.city.dispose();
    this.base.dispose();
    this.parked.dispose();
    this.life.dispose();
    this.combat.clear();
  }
}

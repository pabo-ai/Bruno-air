// Bruno Air — main orchestrator: renderer, fixed-step physics,
// spawning, scenarios, warnings, cameras, replay and UI wiring.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { AIRCRAFT } from './aircraft/definitions.js';
import { Aircraft } from './aircraft/aircraft.js';
import { MAPS } from './world/maps.js';
import { World } from './world/world.js';
import { WEATHER } from './world/weather.js';
import { Effects } from './fx/particles.js';
import { DebrisManager } from './fx/debris.js';
import { Fragments } from './fx/fragments.js';
import { Scars } from './fx/scars.js';
import { Emergency } from './emergency/emergency.js';
import { Soldier } from './player/soldier.js';
import { Audio } from './fx/audio.js';
import { CameraRig, CAMERA_LABELS } from './camera/cameras.js';
import { Replay } from './replay/replay.js';
import { HUD } from './ui/hud.js';
import { Input } from './ui/input.js';
import { UI } from './ui/ui.js';
import { MALFUNCTIONS, SCENARIOS } from './sim/scenarios.js';
import { setAnisotropy } from './core/textures.js';
import { clamp, DEG, KT, FT } from './core/math.js';

const PHYS_HZ = 120;
const H = 1 / PHYS_HZ;
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const DEFAULTS = {
  aircraft: 'mj200', map: 'calder', spawn: 'runway', scenario: 'free', weather: 'scattered', time: 9.5, cycle: 0,
  wind: 5, windDir: 100, turbulence: 0.22, quality: isIOS ? 'medium' : 'high', assist: true, mouseYoke: false, hud: true,
  sound: true, voice: true, volume: 0.8, touch: 'auto', autoDispatch: true, autoEvacuate: true, airDefence: 'fighters',
};

class Game {
  constructor() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem('altus.settings') || '{}'); } catch (e) { saved = {}; }
    this.settings = { ...DEFAULTS, ...saved };
    if (!AIRCRAFT[this.settings.aircraft]) this.settings.aircraft = 'mj200';
    if (!MAPS[this.settings.map]) this.settings.map = 'calder';
    if (!['low', 'medium', 'high', 'ultra'].includes(this.settings.quality)) this.settings.quality = DEFAULTS.quality;
    if (!MAPS[this.settings.map].spawns[this.settings.spawn]) this.settings.spawn = 'runway';
    this.simSpeed = 1;
    this.paused = false;
    this.menuOpen = false;
    this.replayMode = false;
    this.replaySpeed = 0.5;
    this.simTime = 0;
    this.acc = 0;
    this.malState = {};
    this.triggers = [];
    this.warnings = [];
    this.calloutsDone = new Set();
    this.airTime = 0;
    this.foot = null;      // on-foot soldier (null while flying)
    this.gunAcc = 0;

    this.canvas = document.getElementById('view');
    this._initRenderer();
    this.camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.2, 95000);
    this.rig = new CameraRig(this.camera);
    this.audio = new Audio();
    this.audio.enabled = this.settings.sound; this.audio.voice = this.settings.voice; this.audio.volume = this.settings.volume;
    this.input = new Input(this.canvas);
    this.hud = new HUD(document.getElementById('hud'));
    this.hud.visible = this.settings.hud;
    this.replay = new Replay();
    this.ui = new UI(this);
    this.input.bindTouchControls(document.getElementById('touch'));
    this._applyTouchVisibility();
    this._bindInput();
    addEventListener('resize', () => this._resize());
    this._buildWorld();
    this.spawn();
    this.last = performance.now();
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
    // first gesture starts audio (browser policy)
    const startAudio = () => { if (this.settings.sound) this.audio.init(); };
    for (const ev of ['pointerdown', 'touchend', 'click', 'keydown']) addEventListener(ev, startAudio, { passive: true });
  }

  save() { try { localStorage.setItem('altus.settings', JSON.stringify(this.settings)); } catch (e) { /* storage unavailable */ } }

  _initRenderer() {
    const q = this.settings.quality;
    const r = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
    // a tablet that runs out of graphics memory drops the WebGL context: say so,
    // and come back at lower quality instead of a frozen or black screen
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      const order = ['low', 'medium', 'high', 'ultra'];
      const q = order[Math.max(0, order.indexOf(this.settings.quality) - 1)];
      this.settings.quality = q; this.save();
      if (window.__brunoFail) window.__brunoFail('The graphics memory ran out. Tap Reload to restart at ' + q + ' quality.', true);
    }, false);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    const pr = { low: 1, medium: Math.min(devicePixelRatio, 1.5), high: Math.min(devicePixelRatio, 1.5), ultra: Math.min(devicePixelRatio, 2) }[q];
    r.setPixelRatio(pr);
    r.setSize(innerWidth, innerHeight);
    setAnisotropy(Math.min(r.capabilities.getMaxAnisotropy(), q === 'low' ? 2 : 8));
    this.renderer = r;
    this.composer = null;
  }
  _initComposer() {
    const q = this.settings.quality;
    if (this.composer) { this.composer.dispose && this.composer.dispose(); this.composer = null; }
    if (q !== 'high' && q !== 'ultra') return;
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    const c = new EffectComposer(this.renderer, rt);
    c.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.22, 0.4, 3.2);
    c.addPass(this.bloom);
    c.addPass(new OutputPass());
    this.composer = c;
  }
  // Keep the frame rate up on slower devices: render at a lower resolution
  // while frames are slow, and creep back up when there is headroom.
  _adaptResolution(dt) {
    if (this.loadingWorld || document.hidden) return;
    const P = (this._perf ||= { ema: 1 / 60, t: 0, scale: 1 });
    P.ema += (dt - P.ema) * 0.05;
    P.t += dt;
    if (P.t < 2) return;
    P.t = 0;
    const base = { low: 1, medium: Math.min(devicePixelRatio, 1.5), high: Math.min(devicePixelRatio, 1.5), ultra: Math.min(devicePixelRatio, 2) }[this.settings.quality] || 1;
    let s = P.scale;
    if (P.ema > 1 / 27) s = Math.max(0.55, s - 0.12);
    else if (P.ema < 1 / 52) s = Math.min(1, s + 0.08);
    if (Math.abs(s - P.scale) < 1e-3) return;
    P.scale = s;
    this.renderer.setPixelRatio(Math.max(0.6, base * s));
    this.renderer.setSize(innerWidth, innerHeight);
    if (this.composer) this._initComposer();
  }
  _resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight);
    if (this.composer) this._initComposer();
    this.hud.resize();
  }

  _buildWorld() {
    if (this.emergency) this.emergency.dispose();
    if (this.fragments) this.fragments.clear();
    if (this.world) this.world.dispose();
    if (this.fx) this.fx.clear();
    this.scene = new THREE.Scene();
    this.scene.add(this.camera);
    const S = this.settings;
    this.map = MAPS[S.map];
    this.world = new World(this.renderer, this.scene, this.map, S.quality, this.audio);
    this.fx = new Effects(this.scene, S.quality);
    this.world.fx = this.fx;
    this.debris = new DebrisManager(this.scene);
    this.fragments = new Fragments(this.scene, S.quality);
    this.world.fragments = this.fragments;
    this.scars = new Scars(this.scene, S.quality);
    this.emergency = new Emergency(this.scene, this.world, this.fx, this.audio, S.quality);
    this.emergency.autoDispatch = S.autoDispatch;
    this.emergency.autoEvacuate = S.autoEvacuate;
    this.emergency.onMessage = (t) => this.ui.toast(t, 'info', 3200);
    this.world.hours = S.time;
    this.world.base.airDefence = S.airDefence;
    this.world.combat.onKill = (t) => { if (t.name && t.kind !== 'board') this.ui.toast(t.name + ' destroyed', 'info', 1600); };
    this.world.cycle = S.cycle;
    this.world.setWeather(WEATHER[S.weather], { wind: S.wind, windDir: S.windDir, turbulence: S.turbulence });
    this.env = this.world.env;
    this.loadingWorld = true;
    this._initComposer();
    this.ui.loading(0, 'Generating terrain');
  }

  // ---------------------------------------------------------------- spawning
  spawn(opts = {}) {
    const S = this.settings;
    if (this.ac) { this.ac.dispose(); this.ac = null; }
    if (!opts.keepFoot) this._removeFoot();
    if (!opts.keepWorld) {
      this.world.combat.clear();
      this.world.base.reset();
      this.world.resetLife();
      this.world.base.airDefence = S.airDefence;
    }
    this.gunAcc = 0; this.lockTarget = null;
    this.debris.clear();
    this.fx.clear();
    this.fragments.clear();
    this.scars.clear();
    this.emergency.reset();
    this.world.restoreDestruction();
    this.replay.reset();
    this.replayMode = false;
    this.ui.showReplay(false);
    this.simTime = 0;
    this.acc = 0;
    this._paxShown = undefined; this._evacT = 0;
    this.airTime = 0;
    this.calloutsDone.clear();
    this.triggers = [];
    this.lastWarnSpoken = {};
    const def = AIRCRAFT[opts.defId || S.aircraft];
    const ac = (this.ac = new Aircraft(def, this.scene));
    ac.ammo = def.armament ? { gun: def.armament.gun.rounds, missiles: def.armament.missiles.pylons.length } : null;
    const fm = ac.fm;
    fm.ctl.assist = S.assist;
    const scen = SCENARIOS.find((x) => x.id === S.scenario) || SCENARIOS[0];
    let spawnKey = S.spawn;
    const sp = this.map.spawns[spawnKey] || this.map.spawns.runway;
    const ap = this.world.airport;
    const gearH = -(def.gears[1].attach[1] - def.gears[1].ext - def.gears[1].r) - 0.12;
    const big = !!def.big, SP = def.spawn;
    const vref = def.vspeeds.vref / KT;
    let pos, hdg, speed, onGround = false;
    fm.ctl.flapIndex = 0; fm.ctl.gearDown = true;
    const B = this.world.base;
    if (opts.at || spawnKey === 'shelter' || spawnKey === 'base') {
      // parked at the military base (fighters roll out of a shelter, others park on the apron)
      const at = opts.at || (spawnKey === 'shelter' && def.military ? B.spawnShelter() : B.spawnApron());
      pos = at.pos.clone(); pos.y = this.map.airport.elev + gearH;
      hdg = at.hdg; speed = 0; onGround = true;
      fm.ctl.flapIndex = SP.toFlaps;
      fm.ctl.throttle = 0;
    } else if (spawnKey === 'runway' || spawnKey === 'terminal') {
      const th = ap.threshold(0);
      pos = new THREE.Vector3(th.x, this.map.airport.elev + gearH, th.z);
      hdg = th.heading; speed = 0; onGround = true;
      fm.ctl.flapIndex = SP.toFlaps;
      fm.ctl.throttle = 0;
    } else if (spawnKey === 'final' || spawnKey === 'pattern') {
      const th = ap.threshold(0);
      const af = ap.af;
      if (spawnKey === 'final') {
        const d = sp.dist;
        pos = new THREE.Vector3(th.x - af.dx * d, this.map.airport.elev + gearH + 15 + d * Math.tan(3 * DEG), th.z - af.dz * d);
        hdg = th.heading; speed = vref * 1.04;
        fm.ctl.flapIndex = def.flaps.detents.length - 1;
        fm.ctl.throttle = SP.finalThrottle;
        fm.fbw.gammaHold = -3 * DEG;
      } else {
        pos = new THREE.Vector3(th.x + af.px * 3200 + af.dx * 2500, sp.alt, th.z + af.pz * 3200 + af.dz * 2500);
        hdg = (th.heading + 180) % 360; speed = SP.patternSpeed;
        fm.ctl.flapIndex = 1;
        fm.ctl.gearDown = !!def.fixedGear;
        fm.ctl.throttle = SP.patternThrottle;
      }
    } else {
      pos = new THREE.Vector3(...sp.pos);
      hdg = sp.hdg; speed = SP.cruiseSpeed;
      fm.ctl.gearDown = !!def.fixedGear;
      fm.ctl.throttle = SP.cruiseThrottle;
    }
    if (scen.gearUp) fm.ctl.gearDown = false;
    // keep airborne spawns clear of terrain along the first few km of the flight path
    if (!onGround && spawnKey !== 'final') {
      const h = hdg * DEG;
      let need = 0;
      for (let d = -500; d <= 5000; d += 250) need = Math.max(need, this.env.groundHeight(pos.x + Math.sin(h) * d, pos.z - Math.cos(h) * d));
      pos.y = Math.max(pos.y, need + (spawnKey === 'mountains' ? 160 : 250));
    }
    if (scen.weather) { S.weather = scen.weather; this.world.setWeather(WEATHER[scen.weather], { windDir: S.windDir }); S.wind = this.world.wind.speed; S.turbulence = this.world.wind.turbulence; }
    if (scen.time !== undefined) { S.time = scen.time; this.world.hours = scen.time; }
    fm.act.flaps = def.flaps.detents[fm.ctl.flapIndex];
    if (scen.id === 'storm') { S.windDir = (this.map.airport.heading + 20) % 360; this.world.wind.dirDeg = S.windDir; }
    fm.spawn(pos, hdg, speed, onGround);
    // airborne: the selected speed is airspeed, so add the wind
    if (!onGround) fm.vel.add(this.world.wind.sample(pos.x, pos.y, pos.z, 300, new THREE.Vector3()).setY(0));
    fm.act.gear = fm.ctl.gearDown ? 1 : 0;
    if (spawnKey === 'final') fm.fbw.gammaHold = -3 * DEG;
    if (!onGround) {
      // pre-spool engines to the selected throttle
      for (const e of fm.engines) e.n1 = e.idle + (1 - e.idle) * fm.ctl.throttle;
    }
    this.input.throttle = fm.ctl.throttle;
    this.input.pitch = this.input.roll = this.input.yaw = 0;
    // malfunctions
    this.clearMalfunctions(true);
    for (const k of scen.set || []) this.setMalfunction(k, true, true);
    for (const t of scen.triggers || []) this.triggers.push({ ...t, done: false });
    ac.sync();
    ac.captureVisual();
    ac.animate(0);
    this.rig.initialized = false;
    if (this.rig.mode === 'free' || this.rig.mode === 'cinematic') this.rig.setMode('chase');
    this.ui.setCameraLabel(this.rig.mode);
    ac.setCockpitView(this.rig.mode === 'cockpit');
    this.paused = false;
    this.ui.setPaused(false);
    if (scen.id !== 'free') this.ui.toast(scen.label + ': ' + scen.desc, 'info', 5000);
    document.body.classList.toggle('armed', !!def.armament);
    if (!opts.at && spawnKey === 'base') { fm.ctl.parkBrake = true; const f = B.spawnFoot(); this._makeFoot(f.pos, f.yaw); }
    if (!opts.at && spawnKey === 'terminal') { fm.ctl.parkBrake = true; const f = this.world.parked.spawnFoot(); f.pos.y = this.env.groundHeight(f.pos.x, f.pos.z); this._makeFoot(f.pos, f.yaw); this.ui.toast(isTouch ? 'Airliners at the gates: shoot them, swap to the rocket launcher, or walk up and press ENTER to fly one' : 'Airliners at the gates: shoot them, 3 = rocket launcher, or walk up and press F to fly one', 'info', 5000); }
    this._footUI();
  }

  // ---------------------------------------------------------------- on foot
  _makeFoot(pos, yaw) {
    this._removeFoot();
    this.foot = new Soldier(this.scene, pos, yaw);
    if (this.ac) this.ac.setCockpitView(false);
    this._footUI();
  }
  _removeFoot() {
    if (this.foot) { this.foot.dispose(); this.foot = null; }
    this.input.unlockPointer && this.input.unlockPointer();
    this._footUI();
  }
  _footUI() {
    const on = !!this.foot;
    document.body.classList.toggle('onfoot', on);
    const xh = document.getElementById('xhair'); if (xh) xh.hidden = !on;
    const lb = document.getElementById('bFootLabel'); if (lb) lb.textContent = on ? 'Get in' : 'Get out';
    if (this.ui && this.ui.setCameraLabel) this.ui.setCameraLabel(on ? 'foot' : this.rig.mode);
  }
  // climb out of the aircraft (must be stopped on the ground), or back in
  toggleFoot() {
    if (this.replayMode || !this.ac) return;
    if (this.foot) { this.enterNearest(); return; }
    const fm = this.ac.fm;
    if (!fm.tel.onGround && !fm.destroyed || fm.tel.gs > 2) { this.ui.toast('Stop on the ground first', 'warn', 1600); return; }
    fm.ctl.throttle = 0; this.input.throttle = 0; fm.ctl.parkBrake = true;
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(fm.q); right.y = 0; right.normalize();
    const st = this.ac.def.model.fuselage.stations;
    const half = st.reduce((m, q) => Math.max(m, q[2]), 0);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(fm.q); fwd.y = 0; fwd.normalize();
    const p = fm.pos.clone().addScaledVector(right, -(half + 2.2)).addScaledVector(fwd, (this.ac.def.size || 20) * 0.18);
    p.y = this.env.groundHeight(p.x, p.z);
    this._makeFoot(p, Math.atan2(-fwd.x, -fwd.z));
    if (this.rig.mode === 'cockpit') this.rig.setMode('chase');
    this.ui.toast(isTouch ? 'On foot: left stick to walk, drag to look, FIRE to shoot' : 'On foot: WASD walk, mouse look (click to lock), click fire, R reload, Q swap, 1-3 weapons, F get in', 'info', 4200);
  }
  enterNearest() {
    const s = this.foot;
    if (!s) return;
    // parked jets at the base first, then our own aircraft
    const j = this.world.base.nearestJet(s.pos, 10);
    if (j) {
      this.world.base.takeJet(j);
      const at = { pos: j.world.clone(), hdg: this.world.base.hdgOut };
      this.spawn({ keepWorld: true, at, defId: 'af9' });
      this.ui.toast('You climbed into an AF-9 Stinger. Space: gun, Enter: missile', 'info', 3500);
      return;
    }
    // airliners parked at the gates: pushed back and ready to taxi
    const P = this.world.parked, pl = P.nearest(s.pos);
    if (pl) {
      P.take(pl);
      this.spawn({ keepWorld: true, at: { pos: pl.out.clone(), hdg: (P.hdg + 180) % 360 }, defId: pl.id });
      this.ui.toast('You took the parked ' + pl.def.name, 'info', 3000);
      return;
    }
    const ac = this.ac, fm = ac.fm;
    const d = Math.hypot(fm.pos.x - s.pos.x, fm.pos.z - s.pos.z);
    if (d < (ac.def.size || 20) * 0.55 + 4) {
      this._removeFoot();
      fm.ctl.parkBrake = false;
      this.rig.initialized = false;
      this.ui.toast('Back in the ' + ac.def.name, 'info', 1500);
      return;
    }
    this.ui.toast('Walk up to an aircraft to get in', 'warn', 1500);
  }
  // fighter weapons
  fireMissile() {
    const ac = this.ac;
    if (!ac || !ac.ammo || ac.fm.destroyed || this.foot) return;
    if (ac.ammo.missiles <= 0) { this.ui.toast('No missiles left', 'warn', 1200); return; }
    const m = ac.model.missiles.find((x) => !x.fired && this.ac.fm.parts[x.part] && this.ac.fm.parts[x.part].attached);
    if (!m) return;
    m.fired = true; m.mesh.visible = false; ac.ammo.missiles--;
    const fm = ac.fm;
    const p = m.pos.clone().sub(fm.cgOffset).applyQuaternion(fm.q).add(fm.pos);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(fm.q);
    const C = this.world.combat;
    const target = this.lockTarget && this.lockTarget.alive ? this.lockTarget : C.pickTarget(fm.pos, fwd);
    C.launchMissile(p, fm.vel, fwd, target, 'ac', this.fx);
    this.audio.gun('missile', 0);
    this.ui.toast(target ? 'Fox two: ' + target.name : 'Missile away (no lock)', 'info', 1400);
  }
  respawn() { this.spawn(); this.ui.toast('Flight reset'); }

  applyAndSpawn() {
    const S = this.settings;
    const needWorld = !this.map || this.map.id !== S.map || this.world.quality !== S.quality;
    if (this.world.quality !== S.quality) {
      const pr = { low: 1, medium: Math.min(devicePixelRatio, 1.5), high: Math.min(devicePixelRatio, 1.5), ultra: Math.min(devicePixelRatio, 2) }[S.quality];
      this.renderer.setPixelRatio(pr);
      this.renderer.setSize(innerWidth, innerHeight);
    }
    if (needWorld) this._buildWorld();
    this.spawn();
  }

  // ---------------------------------------------------------------- settings
  setSetting(k, v) {
    const S = this.settings;
    S[k] = v;
    this.save();
    const W = this.world;
    switch (k) {
      case 'weather': {
        const p = WEATHER[v];
        S.wind = p.wind; S.turbulence = p.turbulence;
        W.setWeather(p, { wind: S.wind, windDir: S.windDir, turbulence: S.turbulence });
        break;
      }
      case 'time': W.hours = v; break;
      case 'map': S.windDir = (MAPS[v].airport.heading + 10) % 360; break;
      case 'cycle': W.cycle = v; break;
      case 'wind': W.wind.speed = v; break;
      case 'windDir': W.wind.dirDeg = v; break;
      case 'turbulence': W.wind.turbulence = v; break;
      case 'simSpeed': this.simSpeed = v; break;
      case 'assist': if (this.ac) this.ac.fm.ctl.assist = v; break;
      case 'mouseYoke': this.input.mouseYoke = v; break;
      case 'hud': this.hud.visible = v; break;
      case 'sound': this.audio.enabled = v; if (v) this.audio.init(); break;
      case 'voice': this.audio.voice = v; break;
      case 'volume': this.audio.setVolume(v); break;
      case 'touch': this._applyTouchVisibility(); break;
      case 'autoDispatch': this.emergency.autoDispatch = v; break;
      case 'autoEvacuate': this.emergency.autoEvacuate = v; break;
      case 'airDefence': this.world.base.airDefence = v; break;
    }
  }
  _applyTouchVisibility() {
    const t = this.settings.touch;
    const show = t === 'on' || (t === 'auto' && isTouch);
    document.getElementById('touch').hidden = !show;
    this.touchShown = show;
  }
  setMenuOpen(o) { this.menuOpen = o; }

  setMalfunction(key, on, silent) {
    const m = MALFUNCTIONS.find((x) => x.key === key);
    if (!m || !this.ac) return;
    this.malState[key] = on;
    m.apply(this.ac.fm.mal, on);
    const fm = this.ac.fm;
    if (!on && key.startsWith('engFail')) { const i = +key.slice(-1); if (fm.engines[i] && fm.engines[i].alive && fm.engines[i].health > 0.35 && !fm.engines[i].fire) fm.engines[i].failed = false; }
    if (!silent && on) this.ui.toast(m.label, 'warn');
  }
  clearMalfunctions(silent) {
    for (const m of MALFUNCTIONS) if (this.malState[m.key]) this.setMalfunction(m.key, false, true);
    this.malState = {};
    if (this.ac) for (const e of this.ac.fm.engines) if (e.alive && e.health > 0.35 && !e.fire) e.failed = false;
    if (!silent) this.ui.toast('Malfunctions cleared');
  }
  randomFailure() {
    const twin = this.ac.fm.engines.length > 1;
    const opts = MALFUNCTIONS.filter((m) => (!m.twin || twin) && (!m.quad || this.ac.fm.engines.length > 2) && m.key !== 'electrical');
    const m = opts[Math.floor(Math.random() * opts.length)];
    this.triggers.push({ at: this.simTime + 10 + Math.random() * 110, set: [m.key], done: false, announce: true });
  }
  extinguish() {
    const fm = this.ac.fm;
    let any = false;
    fm.engines.forEach((e, i) => { if (e.fire) { any = true; const ok = fm.extinguish(i); this.ui.toast(ok ? `Engine ${i + 1} fire bottle discharged` : `Engine ${i + 1}: no bottles left`, ok ? 'info' : 'warn'); } });
    if (!any) this.ui.toast('No engine fire');
  }

  // ---------------------------------------------------------------- emergency services
  emergencyAction(a) {
    const E = this.emergency, ac = this.ac;
    const at = ac.group.position.clone();
    if (a === 'all') E.dispatchAll(at, { big: ac.big });
    else if (a === 'evacuate' || a === 'evacuateWater') {
      // on the water the slide-rafts come out instead of slides
      const wet = ac._inWater();
      if (a === 'evacuateWater' && !wet) { this.ui.toast('The aircraft is not on the water', 'warn'); return; }
      const ok = wet ? E.evacuateWater(ac) : E.evacuate(ac);
      if (!ok) this.ui.toast(E._evacuated ? 'Already evacuated' : ac.fm.tel.gs > (wet ? 4 : 1.5) ? 'The aircraft must be stopped to evacuate' : 'Evacuation not possible here', 'warn');
    }
    else if (a === 'clear') E.clearScene();
    else E.dispatchOne(a, at);
  }
  toggleSound() {
    const on = !(this.settings.sound && this.audio.running);
    this.setSetting('sound', on);
    if (on) { this.audio.init(); this.audio.radio(0.6); }
    this.ui.setSound(on);
    this.ui.toast(on ? 'Sound on' : 'Sound off', 'info', 1000);
  }

  // ---------------------------------------------------------------- camera / pause / replay
  setCamera(m) {
    this.rig.setMode(m, this._target());
    this.ac.setCockpitView(m === 'cockpit');
    this.ui.setCameraLabel(m);
  }
  cycleCamera() {
    this.rig.cycle(this._target());
    this.ac.setCockpitView(this.rig.mode === 'cockpit');
    this.ui.setCameraLabel(this.rig.mode);
    this.ui.toast(CAMERA_LABELS[this.rig.mode], 'info', 1200);
  }
  togglePause() {
    if (this.replayMode) { this.replayTogglePlay(); return; }
    this.paused = !this.paused;
    this.ui.setPaused(this.paused);
    if (this.paused && this.rig.mode === 'chase') this.ui.toast('Paused. Drag to look around, press O to orbit and inspect.', 'info', 2500);
  }
  // Sandbox button: roll the aircraft onto its back. On the ground it is
  // thrown up first so it lands upside down (and the crash physics take over).
  flipPlane() {
    if (this.replayMode || !this.ac || this.loadingWorld || this.foot) return;
    const ac = this.ac, fm = ac.fm;
    if (fm._roll) return;
    if (this.paused) { this.paused = false; this.ui.setPaused(false); }
    const low = fm.tel.onGround || fm.tel.agl < 8;
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(fm.q);
    // roll toward the side that is already low (left if level, like the 2009 MD-11 accident)
    const dir = right.y > 0.02 ? -1 : 1;
    if (!low) {
      fm.flip(Math.PI, 3.2, dir, null, true);
      this.ui.toast('Rolling inverted…', 'info', 1500);
      return;
    }
    // On the ground: the gear on one side gives way, that wing digs in and
    // breaks at the root, and the airliner rolls over it onto its back while
    // it keeps sliding down the runway.
    const ctx = { fx: this.fx, debris: this.debris, fragments: this.fragments, scars: this.scars, env: this.env, audio: this.audio, world: this.world, replay: this.replay, camera: this.rig, time: this.simTime };
    const L = dir > 0 ? 'L' : 'R';
    for (const g of fm.gears) if (g.id && g.id.includes(L)) {
      g.alive = false; g.contact = false;
      if (g.part.startsWith('gear') && fm.parts[g.part] && fm.parts[g.part].attached) fm.detach(g.part, 'impact');
    }
    fm._lastImpactSeverity = 0.6;
    const wingId = Object.keys(fm.parts).find((id) => id === 'wing' + L + 'I' && fm.parts[id].attached) || Object.keys(fm.parts).find((id) => id === 'wing' + L + 'O' && fm.parts[id].attached);
    if (wingId) {
      const bp = ac._breakPoint(wingId);
      if (bp) ac._tear(wingId, bp, (ac.big ? 1.6 : 0.5) * ac.S, ctx, fm.vel, 'impact');
      fm.detach(wingId, 'impact');
      for (const sf of fm.surfaces) if (!fm.parts[sf.part] || !fm.parts[sf.part].attached) sf.eff = 0;
    }
    // pivot: the lower edge of the fuselage on the rolling side
    const st = ac.def.model.fuselage.stations;
    const R = st.reduce((m, q) => Math.max(m, q[2]), 0);
    const gear = ac.def.gears[1];
    const belly = Math.max(R, gear.attach[1] * -1);
    const pivot = new THREE.Vector3(-dir * R * 0.95, -belly, 0);
    // slow at first as the wing digs in and the fuselage starts to lean,
    // then faster as it goes past vertical, like a real roll-over
    fm.flip(Math.PI, 5 + (ac.def.size || 40) / 40, dir, pivot, true);
    this._flushEvents(ctx);
    // the ruptured wing tank lights up as it rolls
    if (ac._wreckFire) ac._wreckFire(ctx);
    this.audio.crunch && this.audio.crunch(1.4);
    this.audio.tear && this.audio.tear();
    this.rig.shake && this.rig.shake(1.6);
    this.ui.toast('Gear collapsed: it\'s rolling over!', 'bad', 2200);
  }
  // sandbox actions change the airframe outside the physics step: turn the
  // resulting events (parts torn off etc.) into debris right away, because the
  // next step starts with a clean event list
  _flushEvents(ctx) {
    if (!this.ac || !this.ac.fm.events.length) return;
    this.ac.handleEvents(ctx);
    this.ac.fm.events.length = 0;
  }
  // Sandbox button: the aircraft blows up. A fireball, every section torn
  // off and thrown outward, the pieces breaking up and burning.
  explodePlane() {
    if (this.replayMode || !this.ac || this.loadingWorld || this.foot) return;
    const ac = this.ac, fm = ac.fm;
    if (ac._exploded) return;
    if (this.paused) { this.paused = false; this.ui.setPaused(false); }
    ac._exploded = true;
    fm._roll = null;
    const ctx = { fx: this.fx, debris: this.debris, fragments: this.fragments, scars: this.scars, env: this.env, audio: this.audio, world: this.world, replay: this.replay, camera: this.rig, time: this.simTime };
    const S = ac.S, size = ac.def.size || 30;
    const c = fm.pos.clone();
    ac._blast = { center: c.clone(), power: ac.big ? 16 + 4 * Math.sqrt(S) : 12, t: this.simTime };
    // the fireball: one big blast and several from the tanks and engines
    this.fx.explosion(c, (ac.big ? 2.0 : 1.2) * Math.sqrt(S) + 0.5, null);
    for (let i = 0; i < (ac.big ? 3 : 2); i++) {
      const p = c.clone().add(new THREE.Vector3((Math.random() - 0.5) * size * 0.6, (Math.random() - 0.3) * size * 0.1, (Math.random() - 0.5) * size * 0.6));
      this.fx.explosion(p, (ac.big ? 1.6 : 0.9) * Math.sqrt(S), null);
    }
    this.fx.shards(c, fm.vel, 60, ac.shardColors);
    // tear everything apart
    fm._lastImpactSeverity = 32;
    fm._hullLoss(40);
    for (const p of Object.values(fm.parts)) if (p.attached && p.parent !== null && Math.random() < 0.85) fm.detach(p.id, 'breakup');
    for (const e of fm.engines) e.failed = true;
    for (const sf of fm.surfaces) if (!fm.parts[sf.part] || !fm.parts[sf.part].attached) sf.eff = 0;
    this._flushEvents(ctx);
    if (ac.occupants) ac.occupants.blownUp();
    if (ac._wreckFire) ac._wreckFire(ctx);
    if (this.scars && fm.tel.agl < 20) this.scars.burn(c.clone().setY(this.env.groundHeight(c.x, c.z)), 14 * S, this.simTime, this.env);
    this.audio.explosion && this.audio.explosion(2);
    this.rig.shake && this.rig.shake(2.5);
    this.world.alarm && this.world.alarm(c, 800);
    if (this.rig.mode === 'cockpit') this.rig.setMode('chase');
    this.ui.toast('BOOM!', 'bad', 1800);
  }
  // Sandbox button: both wings break off at the root, fold up and fly away
  snapWings() {
    if (this.replayMode || !this.ac || this.loadingWorld) return;
    const ac = this.ac, fm = ac.fm;
    const roots = Object.values(fm.parts).filter((p) => p.attached && /^wing[LR]I$/.test(p.id));
    const list = roots.length ? roots : Object.values(fm.parts).filter((p) => p.attached && /^wing[LR]O$/.test(p.id));
    if (!list.length) { this.ui.toast('No wings left to snap', 'warn'); return; }
    if (this.paused) { this.paused = false; this.ui.setPaused(false); }
    const ctx = { fx: this.fx, debris: this.debris, fragments: this.fragments, scars: this.scars, env: this.env, audio: this.audio, world: this.world, replay: this.replay, camera: this.rig, time: this.simTime };
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(fm.q);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(fm.q);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(fm.q);
    const speed = fm.vel.length();
    fm._lastImpactSeverity = 0; // break cleanly, the pieces stay whole
    for (const p of list) {
      const side = p.id.includes('R') ? 1 : -1;
      // tear the skin at the wing root before it goes
      const bp = ac._breakPoint(p.id);
      if (bp) ac._tear(p.id, bp, (ac.big ? 1.4 : 0.35) * ac.S, ctx, fm.vel, 'snap');
      const n = fm.events.length;
      fm.detach(p.id, 'snap');
      const ev = fm.events.slice(n).find((e) => e.type === 'detach');
      if (ev) {
        // airborne wings keep their lift for a moment: they fold upward, roll outward and fall behind
        const k = Math.min(1, 0.25 + speed / 120);
        ev.vel.addScaledVector(up, (4 + 10 * k) * (fm.tel.onGround ? 0.4 : 1)).addScaledVector(right, side * (3 + 5 * k)).addScaledVector(fwd, -2 * k);
        ev.w.addScaledVector(fwd, side * (1.2 + 2.5 * k)).addScaledVector(up, side * 0.6 * k);
      }
    }
    for (const sf of fm.surfaces) if (!fm.parts[sf.part] || !fm.parts[sf.part].attached) sf.eff = 0;
    this._flushEvents(ctx);
    this.audio.crunch && this.audio.crunch(1.2);
    this.audio.tear && this.audio.tear();
    this.rig.shake && this.rig.shake(1.4);
    this.ui.toast('Wings snapped off!', 'bad', 2200);
  }

  toggleReplay() {
    if (!this.replayMode) {
      if (this.replay.frames.length < 10) { this.ui.toast('Nothing recorded yet'); return; }
      this.replayMode = true;
      this.replay.paused = false;
      const imp = this.replay.firstImpact();
      this.replay.time = imp !== null ? Math.max(this.replay.start, imp - 6) : Math.max(this.replay.start, this.replay.end - 20);
      this.replay._appliedUntil = 1e9; // force a rebuild on first apply
      this.replay._fxUntil = this.replay.time;
      this.fx.clear();
      this._preReplayCam = this.rig.mode;
      this.setCamera('cinematic');
      this.ui.showReplay(true);
    } else {
      // jump to the live state
      this.replay.apply(this.replay.end, this.ac, this.world, null);
      this.replayMode = false;
      this.ac.sync();
      for (const d of this.debris.list) { d.sync(); d.group.visible = !d.shattered; }
      this.fragments.syncLive();
      this.scars.syncLive();
      this.replay.restoreHidden();
      this.emergency.restoreLive();
      this.setCamera(this._preReplayCam && this._preReplayCam !== 'cinematic' ? this._preReplayCam : 'chase');
      this.ui.showReplay(false);
      this.fx.clear();
    }
  }
  replayTogglePlay() { this.replay.paused = !this.replay.paused; this.ui.updateReplay(); }
  replaySeek(t) { this.replay.time = clamp(t, this.replay.start, this.replay.end); this.replay._fxUntil = this.replay.time; }
  replayJumpImpact() { const t = this.replay.firstImpact(); this.replaySeek(t !== null ? t - 3 : this.replay.start); this.fx.clear(); }

  // ---------------------------------------------------------------- input
  _bindInput() {
    const I = this.input;
    I.on('toast', (t) => this.ui.toast(t));
    I.on('mousedown', () => { if (this.foot && !this.menuOpen && !isTouch) I.lockPointer(); });
    I.on('key', (key, e) => {
      if (this.menuOpen && key !== 'Escape') return;
      const fm = this.ac && this.ac.fm;
      if (!fm) return;
      if (this.replayMode) {
        if (key === ' ') { this.replayTogglePlay(); return; }
        if (key === 'ArrowLeft') { this.replaySeek(this.replay.time - 2); this.fx.clear(); return; }
        if (key === 'ArrowRight') { this.replaySeek(this.replay.time + 2); return; }
        if (key === 'ArrowUp' || key === 'ArrowDown') {
          const sp = [0.1, 0.25, 0.5, 1];
          const i = sp.indexOf(this.replaySpeed);
          this.replaySpeed = sp[clamp(i + (key === 'ArrowUp' ? 1 : -1), 0, sp.length - 1)];
          this.ui.updateReplay();
          return;
        }
      }
      const free = this.rig.mode === 'free';
      if (this.foot && !this.replayMode) {
        const s = this.foot;
        switch (key) {
          case 'r': s.reload(this.audio); return;
          case '1': s.select('rifle', this.audio); return;
          case '2': s.select('pistol', this.audio); return;
          case '3': s.select('rocket', this.audio); return;
          case 'q': s.swap(this.audio); return;
          case 'f': case 'i': case 'e': this.toggleFoot(); return;
          case 'p': case 'Escape': case 'u': case 'k': case 'j': case 'Backspace': case 'h': break;
          default: return;
        }
      }
      switch (key) {
        case 'i': this.toggleFoot(); break;
        case 'Enter': this.fireMissile(); break;
        case 'l': fm.ctl.parkBrake = !fm.ctl.parkBrake; this.ui.toast('Parking brake ' + (fm.ctl.parkBrake ? 'set' : 'released'), 'info', 900); break;
        case 'g': if (!fm.def.fixedGear) { fm.ctl.gearDown = !fm.ctl.gearDown; this.ui.toast('Gear ' + (fm.ctl.gearDown ? 'down' : 'up'), 'info', 1000); } break;
        case 'f': fm.ctl.flapIndex = Math.min(fm.def.flaps.detents.length - 1, fm.ctl.flapIndex + 1); this.ui.toast('Flaps ' + fm.def.flaps.labels[fm.ctl.flapIndex], 'info', 900); break;
        case 'v': fm.ctl.flapIndex = Math.max(0, fm.ctl.flapIndex - 1); this.ui.toast('Flaps ' + fm.def.flaps.labels[fm.ctl.flapIndex], 'info', 900); break;
        case ' ': if (!free && !fm.def.armament) { fm.ctl.spoiler = fm.ctl.spoiler > 0 ? 0 : 1; this.ui.toast('Speed brakes ' + (fm.ctl.spoiler ? 'extended' : 'retracted'), 'info', 900); } break;
        case 't': fm.ctl.assist = !fm.ctl.assist; this.settings.assist = fm.ctl.assist; this.save(); this.ui.toast(fm.ctl.assist ? 'Fly-by-wire assist on' : 'Direct control law (no protections)', 'info', 1600); break;
        case '[': fm.ctl.trim = clamp(fm.ctl.trim - 0.02, -0.5, 0.5); break;
        case ']': fm.ctl.trim = clamp(fm.ctl.trim + 0.02, -0.5, 0.5); break;
        case 'x': this.extinguish(); break;
        case 'c': if (!free) this.cycleCamera(); break;
        case 'o': this.setCamera(this.rig.mode === 'orbit' ? 'chase' : 'orbit'); break;
        case 'm': this.input.mouseYoke = !this.input.mouseYoke; this.settings.mouseYoke = this.input.mouseYoke; this.ui.toast('Mouse yoke ' + (this.input.mouseYoke ? 'on' : 'off'), 'info', 1200); break;
        case 'p': this.togglePause(); break;
        case 'r': this.toggleReplay(); break;
        case 'h': this.hud.visible = !this.hud.visible; break;
        case 'k': this.emergencyAction('all'); break;
        case 'j': this.emergencyAction('evacuate'); break;
        case 'n': this.snapWings(); break;
        case 'y': this.flipPlane(); break;
        case '0': this.explodePlane(); break;
        case 'u': this.toggleSound(); break;
        case 'Backspace': this.respawn(); break;
        case 'Escape': this.ui.toggleMenu(); break;
        case '1': case '2': case '3': case '4': case '5': case '6': {
          const v = [0.1, 0.25, 0.5, 1, 2, 4][+key - 1];
          this.simSpeed = v; this.ui.toast('Simulation speed ' + v + '×', 'info', 1000); break;
        }
      }
    });
    I.on('action', (a) => {
      const fm = this.ac.fm;
      if (a === 'missile') { this.fireMissile(); return; }
      if (a === 'enter') { this.toggleFoot(); return; }
      if (this.foot) {
        if (a === 'reload') this.foot.reload(this.audio);
        else if (a === 'swap') this.foot.swap(this.audio);
        return;
      }
      if (a === 'spoiler' && fm && fm.def.armament) { fm.ctl.spoiler = fm.ctl.spoiler > 0 ? 0 : 1; this.ui.toast('Speed brake ' + (fm.ctl.spoiler ? 'out' : 'in'), 'info', 900); return; }
      const map = { gear: 'g', flapsDown: 'f', flapsUp: 'v', spoiler: ' ', camera: 'c', pause: 'p', replay: 'r', snapWings: 'n', flip: 'y', explode: '0' };
      if (map[a]) I.emit('key', map[a]);
    });
  }

  // ---------------------------------------------------------------- per-frame helpers
  _target() {
    const ac = this.ac, fm = ac.fm;
    const big = ac.big;
    const tipX = this.ac.def.model.wings[0].stations[this.ac.def.model.wings[0].stations.length - 1];
    const self = this;
    return {
      pos: ac.group.position, q: ac.group.quaternion,
      vel: this.replayMode ? (this._replayVel || new THREE.Vector3()) : fm.vel,
      size: ac.def.size || (big ? 40 : 11),
      chase: ac.def.chase,
      nz: fm.tel.nz,
      eyeWorld(out) { ac.model.root.updateWorldMatrix(true, false); return out.copy(ac.model.eye).applyMatrix4(ac.model.root.matrixWorld); },
      wingtipWorld(out, side) { ac.model.root.updateWorldMatrix(true, false); return out.set(side * (tipX[0] + 1.5), 0.6, tipX[1] + 1).applyMatrix4(ac.model.root.matrixWorld); },
      groundAt: (x, z) => self.env.groundHeight(x, z),
    };
  }

  // weapons, the base (guards, AA guns, drones) and the on-foot player
  _combat(dt, ctx) {
    const ac = this.ac, fm = ac.fm, I = this.input, C = this.world.combat;
    const cctx = { ...ctx, ac, listener: this.camera.position, time: this.simTime };
    // fighter cannon
    if (!this.foot && ac.ammo && !fm.destroyed && ac.ammo.gun > 0 && (I.keys.has('Space') || I.held.gun)) {
      const G = ac.def.armament.gun;
      this.gunAcc += dt * G.rate;
      const fwd = new THREE.Vector3(0, 0.026, -1).normalize().applyQuaternion(fm.q);
      const mz = new THREE.Vector3(...G.muzzle).sub(fm.cgOffset).applyQuaternion(fm.q).add(fm.pos);
      while (this.gunAcc >= 1 && ac.ammo.gun > 0) {
        this.gunAcc -= 1;
        ac.ammo.gun--;
        const d = fwd.clone(); d.x += (Math.random() - 0.5) * 0.006; d.y += (Math.random() - 0.5) * 0.006; d.z += (Math.random() - 0.5) * 0.006;
        C.fire({ owner: 'ac', p: mz, v: d.normalize().multiplyScalar(G.speed).add(fm.vel), dmg: G.dmg, life: 3, tracer: ac.ammo.gun % 3 === 0, color: [1, 0.85, 0.4], size: 1.1 });
        this.audio.gun('cannon', 0);
      }
      this.fx.spark(mz.x, mz.y, mz.z, fm.vel.x, fm.vel.y, fm.vel.z, 0.06);
    } else this.gunAcc = 0;
    // missile seeker
    if (ac.ammo && !this.foot) {
      this._lockT = (this._lockT || 0) - dt;
      if (this._lockT <= 0) { this._lockT = 0.25; this.lockTarget = ac.ammo.missiles > 0 ? C.pickTarget(fm.pos, new THREE.Vector3(0, 0, -1).applyQuaternion(fm.q), 7000, 0.93) : null; }
    } else this.lockTarget = null;
    // on foot
    if (this.foot) {
      const k = I.keys, T = I.touch;
      const st = T.active ? T.stickVal : { x: 0, y: 0 };
      const ctl = {
        f: clamp((k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - st.y, -1, 1),
        r: clamp((k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) + st.x, -1, 1),
        run: k.has('ShiftLeft') || k.has('ShiftRight') || Math.hypot(st.x, st.y) > 0.92,
        jump: k.has('Space') || !!I.held.jump,
        fire: (I.mouseDown && (I.pointerLocked || !isTouch)) || !!I.held.fire,
      };
      this.foot.update(dt, ctl, { env: this.env, combat: C, audio: this.audio, camera: this.camera, fx: this.fx });
    }
    this.world.base.update(dt, cctx);
    cctx.combat = C;
    this.world.parked.update(dt, cctx);
    this.world.updateLife(dt, cctx);
    C.step(dt, cctx);
  }
  simSpeedFactor() { return this.paused ? 0 : (this.simSpeed || 1); }
  // survivors: fire / water exposure while people are still aboard, and the top-bar counter
  _occupants(dt) {
    const ac = this.ac, O = ac.occupants;
    const E = this.emergency;
    const burning = ac.wreckFires || ac.fm.engines.some((e) => e.fire) && ac.fm.destroyed;
    if (E._evacuated && !this._evacT) this._evacT = this.simTime;
    if (!E._evacuated) this._evacT = 0;
    const evacuated = !!this._evacT && this.simTime - this._evacT > 30;
    O.step(dt, { burning, inWater: ac._inWater() ? ac.fm.flood : 0, evacuated });
    this._paxClock = (this._paxClock || 0) + dt;
    if (this._paxClock > 0.25 || this._paxShown === undefined) {
      this._paxClock = 0;
      const a = O.alive;
      const key = a + '/' + O.total + (O.crashed ? 'c' : '');
      if (key !== this._paxShown) { this._paxShown = key; this.ui.setPax(a, O.total, O.crashed); }
    }
  }
  _warnings(dt) {
    const fm = this.ac.fm, t = fm.tel, W = [];
    if (this.world.base.alert && !this.foot) W.push({ text: 'AA FIRE · BREAK', level: 'red' });
    const big = this.ac.big;
    const speak = (txt, key, gap) => this.audio.speak(txt, key, gap);
    if (fm.destroyed) { this.warnings = [{ text: 'HULL LOSS', level: 'red' }]; return; }
    if (t.stall && !t.onGround) { W.push({ text: 'STALL', level: 'red' }); speak('Stall, stall', 'stall', 2.5); }
    // terrain closure: look ahead along the velocity vector
    if (!t.onGround && t.agl < 900 && !fm.destroyed) {
      const look = 9;
      const px = fm.pos.x + fm.vel.x * look, pz = fm.pos.z + fm.vel.z * look, py = fm.pos.y + fm.vel.y * look;
      const gh = this.env.groundHeight(px, pz);
      const landing = fm.act.gear > 0.9 && fm.ctl.flapIndex >= 2 && t.vs > -9;
      if (!landing && (py < gh + 25 || (t.vs < -12 && t.agl / -t.vs < 9))) { W.push({ text: 'PULL UP', level: 'red' }); speak('Terrain, pull up', 'pullup', 3); }
      else if (t.vs * FT * 60 < -2000 && t.agl * FT < 2500) { W.push({ text: 'SINK RATE', level: 'amber' }); speak('Sink rate', 'sink', 4); }
      if (big && fm.act.gear < 0.9 && t.agl * FT < 500 && t.vs < -1 && t.ias * KT < 190) { W.push({ text: 'TOO LOW · GEAR', level: 'red' }); speak('Too low, gear', 'gear', 4); }
    }
    if (Math.abs(t.bank) > 45 && !t.onGround) { W.push({ text: 'BANK ANGLE', level: 'amber' }); speak('Bank angle, bank angle', 'bank', 5); }
    if (t.ias * KT > fm.def.vspeeds.vmo) { W.push({ text: 'OVERSPEED', level: 'red' }); speak('Overspeed', 'ovsp', 4); }
    fm.engines.forEach((e, i) => {
      const n = fm.engines.length > 1 ? ' ' + (i + 1) : '';
      if (!e.alive) W.push({ text: 'ENGINE' + n + ' LOST', level: 'red' });
      else if (e.fire) { W.push({ text: 'ENG' + n + ' FIRE · X', level: 'red' }); speak('Engine' + n + ' fire', 'fire' + i, 8); }
      else if (e.failed) W.push({ text: 'ENG' + n + ' FAIL', level: 'amber' });
    });
    const m = fm.mal;
    if (m.hydraulics) W.push({ text: 'HYD PRESS LO', level: 'amber' });
    if (m.gearJam && !fm.def.fixedGear) W.push({ text: 'GEAR DISAGREE', level: 'amber' });
    if (m.icing) W.push({ text: 'WING ICE', level: 'amber' });
    if (m.fuelLeak || fm.fuel < fm.def.maxFuel * 0.06) W.push({ text: m.fuelLeak ? 'FUEL LEAK' : 'FUEL LOW', level: 'amber' });
    if (m.rudderHardover) W.push({ text: 'RUDDER JAM', level: 'amber' });
    const lost = Object.values(fm.parts).filter((p) => !p.attached).length;
    if (lost && !fm.destroyed) W.push({ text: 'STRUCTURAL DAMAGE', level: 'red' });
    // radio altitude call-outs on landing
    if (!t.onGround && t.vs < -0.5 && fm.act.gear > 0.9) {
      const ft = t.agl * FT;
      for (const c of [1000, 500, 100, 50, 40, 30, 20, 10]) {
        if (ft < c && ft > c - 25 && !this.calloutsDone.has(c)) { this.calloutsDone.add(c); speak(c === 1000 ? 'One thousand' : c === 500 ? 'Five hundred' : String(c), 'co' + c, 0.5); }
      }
    }
    if (t.agl * FT > 1200) this.calloutsDone.clear();
    this.warnings = W;
  }

  _handleSimEvents() {
    const fm = this.ac.fm;
    for (const e of fm.events) {
      if (e.type === 'detach') {
        const names = { wingLO: 'Left outer wing', wingRO: 'Right outer wing', wingLI: 'Left wing', wingRI: 'Right wing', engL: 'Engine 1', engR: 'Engine 2', vfin: 'Vertical fin', hstabL: 'Left stabiliser', hstabR: 'Right stabiliser', tail: 'Tail section', cabinA: 'Aft fuselage', cabinF: 'Forward fuselage', nose: 'Nose section', gearN: 'Nose gear', gearL: 'Left main gear', gearR: 'Right main gear' };
        this.ui.toast((names[e.part] || e.part) + ' separated', 'bad', 2600);
      } else if (e.type === 'engineFire') this.ui.toast(`Engine ${e.engine + 1} fire — press X to discharge`, 'bad', 4000);
      else if (e.type === 'fireOut') this.ui.toast(`Engine ${e.engine + 1} fire out`, 'info');
      else if (e.type === 'hullLoss') this.ui.toast('Hull loss', 'bad', 4000);
      else if (e.type === 'overstress') { this.ui.toast(`Structural overload ${e.nz.toFixed(1)} g`, 'bad', 1500); this.audio.tear(); this.rig.shake(0.5); }
      else if (e.type === 'flutter') { this.ui.toast('Flutter: exceeding never-exceed speed', 'bad', 1500); this.rig.shake(0.8); }
      else if (e.type === 'touchdown' && e.gear !== 'N' && this.airTime > 8) {
        const fpm = Math.round(e.rate * FT * 60);
        const grade = fpm < 180 ? 'smooth' : fpm < 360 ? 'firm' : fpm < 600 ? 'hard' : 'very hard';
        this.ui.toast(`Touchdown ${fpm} fpm · ${grade}`, fpm < 600 ? 'info' : 'warn', 3500);
        this.airTime = 0;
      }
    }
  }


  _physics(simDt, ctx) {
    const ac = this.ac, fm = ac.fm;
    this.acc += simDt;
    let n = 0;
    const maxSteps = Math.ceil(0.1 * PHYS_HZ * Math.max(1, this.simSpeed));
    while (this.acc >= H && n < maxSteps) {
      this.acc -= H; n++;
      this.simTime += H;
      ctx.time = this.simTime;
      fm.step(H, this.env);
      ac.handleEvents(ctx);
      this._handleSimEvents();
      this.debris.step(H, this.env, (d, c, s, vt) => ac.onDebrisImpact(d, c, s, vt, ctx));
      this.fragments.step(H, this.env);
      for (const tr of this.triggers) {
        if (tr.done) continue;
        const fire = (tr.agl !== undefined && fm.tel.agl > tr.agl && !fm.tel.onGround) || (tr.delay !== undefined && this.simTime > tr.delay) || (tr.at !== undefined && this.simTime > tr.at);
        if (fire) { tr.done = true; for (const k of tr.set) this.setMalfunction(k, true, !tr.announce); if (tr.announce) this.ui.toast('Malfunction!', 'bad'); }
      }
    }
    if (n >= maxSteps) this.acc = 0;
  }

  // testing / automation helper: advance the simulation without rendering
  advance(seconds, controls = {}) {
    const ctx = { fx: this.fx, debris: this.debris, fragments: this.fragments, scars: this.scars, env: this.env, audio: this.audio, world: this.world, replay: this.replay, camera: this.rig, time: this.simTime };
    const fm = this.ac.fm;
    const dt = 1 / 30;
    for (let t = 0; t < seconds; t += dt) {
      Object.assign(fm.ctl, controls);
      this.world.wind.update(dt);
      this._physics(dt, ctx);
      this.ac.sync();
      this.emergency.update(dt, { time: this.simTime, ac: this.ac });
      this.fx.update(dt, this.env, new THREE.Vector3(), this.camera.position, this.simTime);
      this.replay.record(dt, this.simTime, this.ac, this.debris.list);
      this.fragments.record(this.simTime);
      this.emergency.record(this.simTime);
      this.ac.flushDeform();
      this._combat(dt, ctx);
      this._occupants(dt);
    }
    this.ac.sync(); this.ac.captureVisual();
    for (const d of this.debris.list) d.sync();
    return { t: this.simTime, ias: fm.tel.ias * KT, alt: fm.tel.alt, agl: fm.tel.agl, pitch: fm.tel.pitch, bank: fm.tel.bank, gs: fm.tel.gs, destroyed: fm.destroyed, debris: this.debris.list.length, lost: Object.values(fm.parts).filter((p) => !p.attached).map((p) => p.id) };
  }

  // ---------------------------------------------------------------- loop
  _loop(now) {
    requestAnimationFrame(this._loop);
    const dtReal = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (!this.ac) return;
    this._adaptResolution(dtReal);
    const ac = this.ac, fm = ac.fm, I = this.input;
    const inp = I.update(dtReal, this.foot ? 'free' : this.rig.mode);
    if (this.foot) { if (inp.dx || inp.dy) this.foot.look(inp.dx, inp.dy); }
    else {
      if (inp.dx || inp.dy) this.rig.drag(inp.dx, inp.dy);
      if (inp.wheel) this.rig.wheel(inp.wheel);
    }
    // terrain loading gate
    if (this.loadingWorld) {
      const p = this.world.terrain.update(ac.group.position, ac.group.position);
      this.ui.loading(p * 0.98, 'Generating terrain ' + Math.round(p * 100) + '%');
      const near = this.world.terrain.tileAt(fm.pos.x, fm.pos.z);
      if (p > 0.97 && near && near.col) { this.loadingWorld = false; this.ui.loading(1); }
    }
    const ctx = { fx: this.fx, debris: this.debris, fragments: this.fragments, scars: this.scars, env: this.env, audio: this.audio, world: this.world, replay: this.replay, camera: this.rig, time: this.simTime };
    let simDt = 0;
    const running = !this.paused && !this.replayMode && !this.menuOpen && !this.loadingWorld;
    if (running) {
      if (this.foot) { fm.ctl.pitch = 0; fm.ctl.roll = 0; fm.ctl.yaw = 0; fm.ctl.throttle = 0; I.throttle = 0; fm.ctl.brake = 1; }
      else { fm.ctl.pitch = I.pitch; fm.ctl.roll = I.roll; fm.ctl.yaw = I.yaw; fm.ctl.throttle = I.throttle; fm.ctl.brake = I.brake; }
      simDt = dtReal * this.simSpeed;
      this._physics(simDt, ctx);
      this._combat(simDt, ctx);
      if (!fm.tel.onGround) this.airTime += simDt;
      this.emergency.update(simDt, { time: this.simTime, ac });
      this.replay.record(simDt, this.simTime, ac, this.debris.list);
      this.fragments.record(this.simTime);
      this.emergency.record(this.simTime);
      ac.sync();
      ac.captureVisual();
      this._warnings(dtReal);
      this._occupants(dtReal * this.simSpeedFactor());
    } else if (this.replayMode) {
      const R = this.replay;
      if (!R.paused) R.time = Math.min(R.end, R.time + dtReal * this.replaySpeed);
      if (R.time >= R.end) R.paused = true;
      const prev = ac.group.position.clone();
      const res = R.apply(R.time, ac, this.world, this.fx);
      this.fragments.applyReplay(R.time);
      this.scars.applyReplay(R.time);
      this.emergency.applyReplay(R.time, !R.paused, dtReal * this.replaySpeed);
      this._replayVel = ac.group.position.clone().sub(prev).divideScalar(Math.max(1e-4, dtReal * this.replaySpeed));
      simDt = R.paused ? 0 : dtReal * this.replaySpeed;
      this.ui.updateReplay();
      this.warnings = [];
      void res;
    }
    ac.flushDeform();
    ac.night = 1 - this.world.sky.daylight;
    ac.animate(simDt, ac.visual);
    // camera
    const target = this._target();
    if (this.foot) this.foot.updateCamera(this.camera, this.env, dtReal);
    else this.rig.update(dtReal, target, I.free);
    this.world.combat.draw(this.camera);
    if (this.rig.mode === 'free' && running === false && !this.replayMode) { /* free camera keeps working while paused */ }
    // world
    const big = ac.big;
    const SZ = ac.def.size || 40;
    const shadowSize = this.rig.mode === 'cockpit' ? SZ : this.rig.mode === 'chase' || this.rig.mode === 'orbit' ? SZ * 1.9 : SZ * 3;
    const focus = this.foot ? this.foot.pos : this.rig.mode === 'free' || this.rig.mode === 'tower' || this.rig.mode === 'cinematic' ? ac.group.position.clone().lerp(this.camera.position, 0.3) : ac.group.position;
    if (!running && !this.replayMode) this.emergency.crowd.draw();
    const { night } = this.world.update(dtReal, simDt, this.camera, this.rig.vel, focus, shadowSize, !running && !this.replayMode);
    const sky = this.world.sky;
    const amb = new THREE.Color().copy(sky.hemi.color).multiplyScalar(0.5 + 0.6 * sky.daylight).add(new THREE.Color(sky.sun.color).multiplyScalar(sky.sun.intensity * 0.12));
    this.fx.setAmbient(amb, sky.fogColor, sky.fog.density);
    const windV = this.world.wind.sample(this.camera.position.x, this.camera.position.y, this.camera.position.z, 100, new THREE.Vector3());
    this.fx.update(simDt, this.env, windV, this.camera.position, this.replayMode ? this.replay.time : this.simTime);
    // audio
    const v = ac.visual;
    const n1 = Math.max(...v.n1, 0);
    this.emergency.setNight(night);
    this.audio.updateEmergency(this.emergency.audioInfo(this.camera.position), this.rig.mode === 'cockpit', !running && !(this.replayMode && !this.replay.paused));
    this.audio.update({
      jet: ac.def.sound.type === 'jet', n1, dist: this.camera.position.distanceTo(ac.group.position), airspeed: this.replayMode ? this._replayVel.length() : fm.tel.tas,
      cockpit: this.rig.mode === 'cockpit', rolling: fm.tel.onGround && !this.replayMode, gs: fm.tel.gs, stall: running && fm.tel.stall && !fm.tel.onGround,
      paused: !running && !(this.replayMode && !this.replay.paused), slowmo: this.replayMode ? Math.max(0.35, this.replaySpeed) : 1, dt: dtReal,
      camRel: 1,
    });
    this.ui.setEmergencyLive(this.emergency.active);
    // in-cloud whiteout
    document.getElementById('cloudfx').style.opacity = (this.world.cloudDensity * 0.85).toFixed(2);
    // HUD
    if (this.rig.mode === 'cockpit' && ((this._dispT = (this._dispT || 0) + dtReal) > 0.1)) {
      this._dispT = 0;
      this.hud.drawCockpitDisplay(ac.model.cockpitDisplay.canvas, fm.tel, fm);
      ac.model.cockpitDisplay.tex.needsUpdate = true;
    }
    if (this.foot && !this.replayMode) {
      const s = this.foot, a = s.ammo[s.weapon];
      const near = this.world.base.nearestJet(s.pos, 10);
      const pl = !near && this.world.parked.nearest(s.pos);
      const ownD = Math.hypot(fm.pos.x - s.pos.x, fm.pos.z - s.pos.z);
      const hint = near ? (isTouch ? 'ENTER: climb into the fighter' : 'F: climb into the fighter') : pl ? (isTouch ? 'ENTER: board the ' : 'F: board the ') + pl.def.name : ownD < (ac.def.size || 20) * 0.55 + 4 ? (isTouch ? 'ENTER: get back in' : 'F: get back in') : '';
      this.hud.drawFoot(dtReal, { weapon: s.W.name, mag: a.mag, res: a.res, reloading: s.reloadT > 0, hint, touch: this.touchShown, score: this.world.base.score, warnings: [] });
      if (this.loadingWorld) return;
      if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
      return;
    }
    const vs = fm.def.vspeeds;
    const flapIdx = fm.ctl.flapIndex;
    this.hud.draw(dtReal, this.replayMode ? null : {
      weapons: ac.ammo ? { gun: ac.ammo.gun, missiles: ac.ammo.missiles, lock: this.lockTarget && this.lockTarget.alive ? this.lockTarget : null } : null,
      tel: fm.tel, fm, ac, camera: this.camera, cameraMode: this.rig.mode, warnings: this.warnings, simSpeed: this.simSpeed, paused: this.paused,
      touch: this.touchShown,
      vspeeds: { vs0: vs.vs0, vr: vs.vr, vref: vs.vref, vfe: vs.vfe[flapIdx] || vs.vmo, stallNow: vs.vs0 * (1 + (1 - fm.act.flaps) * 0.32) },
    });
    // render (skipped while the loading screen covers the view, so terrain generation gets the CPU)
    if (this.loadingWorld) return;
    if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  try {
    window.game = new Game();
  } catch (e) {
    console.error(e);
    const L = document.getElementById('loadText');
    if (L) L.textContent = 'Could not start WebGL: ' + e.message;
  }
});

// Sandbox menus, top bar, replay bar and toasts (DOM).
import { AIRCRAFT_LIST } from '../aircraft/definitions.js';
import { MAP_LIST, MAPS } from '../world/maps.js';
import { WEATHER } from '../world/weather.js';
import { MALFUNCTIONS, SCENARIOS } from '../sim/scenarios.js';
import { CAMERA_LABELS } from '../camera/cameras.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class UI {
  constructor(game) {
    this.game = game;
    this.menu = $('#menu');
    this.tab = 'flight';
    this._bindTop();
    this._bindReplay();
    this.renderMenu();
    $('#menuTabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tab]');
      if (!b) return;
      this.tab = b.dataset.tab;
      this.renderMenu();
    });
  }

  _bindTop() {
    const G = this.game;
    $('#bMenu').onclick = () => this.toggleMenu();
    $('#bCam').onclick = () => G.cycleCamera();
    $('#bReplay').onclick = () => G.toggleReplay();
    $('#bPause').onclick = () => G.togglePause();
    $('#bReset').onclick = () => G.respawn();
    $('#bSnap').onclick = () => G.snapWings();
    $('#bFlip').onclick = () => G.flipPlane();
    $('#bBoom').onclick = () => G.explodePlane();
    $('#bFoot').onclick = () => G.toggleFoot();
    $('#bFull').onclick = () => this.fullscreen();
    $('#bSound').onclick = () => G.toggleSound();
    this.setSound(G.settings.sound);
    const sos = $('#sos');
    $('#bSOS').onclick = () => {
      sos.hidden = !sos.hidden;
      $('#sAutoD').checked = G.settings.autoDispatch; $('#sAutoE').checked = G.settings.autoEvacuate;
    };
    sos.querySelectorAll('[data-sos]').forEach((b) => b.addEventListener('click', () => { G.emergencyAction(b.dataset.sos); if (b.dataset.sos === 'all' || b.dataset.sos === 'clear') sos.hidden = true; }));
    $('#sAutoD').addEventListener('change', (e) => G.setSetting('autoDispatch', e.target.checked));
    $('#sAutoE').addEventListener('change', (e) => G.setSetting('autoEvacuate', e.target.checked));
    $('#bHelp').onclick = () => { this.tab = 'controls'; this.openMenu(); };
    $('#mClose').onclick = () => this.closeMenu();
    $('#mFly').onclick = () => { this.closeMenu(); G.applyAndSpawn(); };
  }
  fullscreen() {
    const el = document.documentElement;
    try {
      if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else {
        const r = (el.requestFullscreen || el.webkitRequestFullscreen);
        if (r) { const p = r.call(el); if (p && p.catch) p.catch(() => this.toast('Fullscreen is not available here')); }
        else this.toast('Fullscreen is not available here');
      }
    } catch (e) { this.toast('Fullscreen is not available here'); }
  }
  openMenu() { this.menu.hidden = false; this.renderMenu(); this.game.setMenuOpen(true); }
  closeMenu() { this.menu.hidden = true; this.game.setMenuOpen(false); }
  toggleMenu() { if (this.menu.hidden) this.openMenu(); else this.closeMenu(); }

  setSound(on) { $('#bSound').classList.toggle('off', !on); }
  // people on board / survivors counter in the top bar
  setPax(alive, total, crashed) {
    const el = $('#pax');
    if (!el) return;
    $('#paxN').textContent = crashed ? `${alive} / ${total}` : String(total);
    $('#paxL').textContent = crashed ? 'survivors' : 'on board';
    el.classList.toggle('crash', crashed);
    el.classList.toggle('bad', crashed && alive < total * 0.5);
    el.classList.toggle('ok', crashed && alive === total);
  }
  setEmergencyLive(on) { $('#bSOS').classList.toggle('live', on); }
  setCameraLabel(m) { $('#bCamLabel').textContent = CAMERA_LABELS[m] || m; }
  setPaused(p) { $('#bPause').classList.toggle('on', p); $('#bPause').querySelector('span').textContent = p ? 'Paused' : 'Pause'; }

  toast(text, level = 'info', ms = 3200) {
    const box = $('#toasts');
    const d = document.createElement('div');
    d.className = 'toast ' + level;
    d.textContent = text;
    box.appendChild(d);
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => { d.classList.add('out'); setTimeout(() => d.remove(), 400); }, ms);
  }

  loading(p, text) {
    const L = $('#loading');
    if (p >= 1) { L.classList.add('done'); setTimeout(() => (L.hidden = true), 600); return; }
    L.hidden = false; L.classList.remove('done');
    $('#loadBar').style.width = Math.round(p * 100) + '%';
    if (text) $('#loadText').textContent = text;
  }

  // ---------------------------------------------------------------- menu
  renderMenu() {
    const S = this.game.settings;
    document.querySelectorAll('#menuTabs [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === this.tab));
    const body = $('#menuBody');
    let h = '';
    const chip = (group, val, label, on, extra = '') => `<button class="chip${on ? ' on' : ''}" data-set="${group}" data-val="${esc(val)}" ${extra}>${esc(label)}</button>`;
    if (this.tab === 'flight') {
      h += '<h3>Aircraft</h3><div class="cards">';
      for (const a of AIRCRAFT_LIST) h += `<button class="card${S.aircraft === a.id ? ' on' : ''}" data-set="aircraft" data-val="${a.id}"><b>${esc(a.name)}</b><small>${esc(a.role)}</small><span>${esc(a.blurb)}</span></button>`;
      h += '</div><h3>Environment</h3><div class="cards">';
      for (const m of MAP_LIST) h += `<button class="card${S.map === m.id ? ' on' : ''}" data-set="map" data-val="${m.id}"><b>${esc(m.name)}</b><span>${esc(m.blurb)}</span></button>`;
      h += '</div><h3>Start position</h3><div class="chips">';
      const map = MAPS[S.map];
      for (const [k, v] of Object.entries(map.spawns)) h += chip('spawn', k, v.label, S.spawn === k);
      h += '</div><h3>Scenario</h3><div class="list">';
      for (const sc of SCENARIOS) h += `<button class="row${S.scenario === sc.id ? ' on' : ''}" data-set="scenario" data-val="${sc.id}"><b>${esc(sc.label)}</b><span>${esc(sc.desc)}</span></button>`;
      h += '</div>';
    } else if (this.tab === 'weather') {
      h += '<h3>Conditions</h3><div class="chips">';
      for (const [k, w] of Object.entries(WEATHER)) h += chip('weather', k, w.label, S.weather === k);
      const hh = Math.floor(S.time), mm = Math.round((S.time - hh) * 60);
      h += `</div><h3>Time of day <em id="tLabel">${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}</em></h3>
        <input type="range" id="sTime" min="0" max="24" step="0.25" value="${S.time}">
        <h3>Day / night cycle</h3><div class="chips">`;
      for (const [v, l] of [[0, 'Off'], [1, '1 h per min'], [6, '6 h per min'], [24, '24 h per min']]) h += chip('cycle', v, l, S.cycle === v);
      h += `</div><h3>Wind <em id="wLabel">${Math.round(S.wind * 1.944)} kt from ${String(Math.round(S.windDir)).padStart(3, '0')}°</em></h3>
        <label class="sl">Speed<input type="range" id="sWind" min="0" max="25" step="0.5" value="${S.wind}"></label>
        <label class="sl">Direction<input type="range" id="sWindDir" min="0" max="355" step="5" value="${S.windDir}"></label>
        <h3>Turbulence <em id="trLabel">${Math.round(S.turbulence * 100)}%</em></h3>
        <input type="range" id="sTurb" min="0" max="1" step="0.05" value="${S.turbulence}">
        <p class="note">Weather and time apply immediately. Choosing a preset resets wind and turbulence to that preset.</p>`;
    } else if (this.tab === 'failures') {
      const fm = this.game.ac ? this.game.ac.fm : null;
      const twin = fm && fm.engines.length > 1;
      h += '<h3>Live malfunctions</h3><div class="toggles">';
      for (const m of MALFUNCTIONS) {
        if (m.twin && !twin) continue;
        if (m.quad && !(fm && fm.engines.length > 2)) continue;
        const on = this.game.malState[m.key] || false;
        h += `<label class="tg"><input type="checkbox" data-mal="${m.key}" ${on ? 'checked' : ''}><span>${esc(m.label)}</span></label>`;
      }
      h += `</div><div class="chips"><button class="chip" id="bRandomFail">Random failure within 2 min</button><button class="chip" id="bExt">Fire extinguisher (X)</button><button class="chip" id="bClearFail">Clear all</button></div>
        <p class="note">Failures take effect immediately on the current flight. Scenarios on the Flight tab arm failures automatically.</p>`;
    } else if (this.tab === 'settings') {
      h += '<h3>Graphics quality</h3><div class="chips">';
      for (const [k, l] of [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']]) h += chip('quality', k, l, S.quality === k);
      h += '</div><p class="note">Low and Medium suit iPads and laptops. Changing quality rebuilds the world.</p><h3>Simulation speed</h3><div class="chips">';
      for (const v of [0.1, 0.25, 0.5, 1, 2, 4]) h += chip('simSpeed', v, v + '×', this.game.simSpeed === v);
      h += '</div><h3>Flying</h3><div class="toggles">';
      const tg = (k, l) => `<label class="tg"><input type="checkbox" data-opt="${k}" ${S[k] ? 'checked' : ''}><span>${esc(l)}</span></label>`;
      h += tg('assist', 'Fly-by-wire assist (attitude hold, protections)') + tg('mouseYoke', 'Mouse yoke (mouse position = stick)') + tg('hud', 'Show HUD');
      h += '</div><h3>Emergency services</h3><div class="toggles">' + tg('autoDispatch', 'Dispatch automatically after a crash') + tg('autoEvacuate', 'Evacuate passengers automatically') + '</div>';
      h += '<h3>Military base air defence</h3><div class="chips">';
      for (const [k, l] of [['off', 'Off'], ['fighters', 'Fire at fighter jets'], ['all', 'Fire at every aircraft']]) h += chip('airDefence', k, l, S.airDefence === k);
      h += '</div><p class="note">Anti-aircraft guns at the base shoot at you inside about 2.4 km once you are airborne. You can destroy them.</p>';
      h += '<h3>Sound</h3><div class="toggles">' + tg('sound', 'Sound effects') + tg('voice', 'Voice call-outs') + '</div>';
      h += `<label class="sl">Volume<input type="range" id="sVol" min="0" max="1" step="0.05" value="${S.volume}"></label>`;
      h += '<h3>Touch controls</h3><div class="chips">';
      for (const [k, l] of [['auto', 'Automatic'], ['on', 'Always'], ['off', 'Hidden']]) h += chip('touch', k, l, S.touch === k);
      h += '</div>';
    } else if (this.tab === 'controls') {
      const rows = [
        ['W / S or ↑ / ↓', 'Pitch down / up'], ['A / D or ← / →', 'Roll'], ['Q / E', 'Rudder'], ['Shift / Z (or + / −)', 'Throttle up / down'],
        ['F / V', 'Flaps extend / retract'], ['G', 'Landing gear'], ['B (hold)', 'Wheel brakes'], ['L', 'Parking brake'], ['Space', 'Speed brakes (fighter: fire gun)'],
        ['Enter', 'Fighter: fire missile at the locked target'], ['I', 'Get out of / into the aircraft'],
        ['T', 'Toggle fly-by-wire assist'], ['[ / ]', 'Pitch trim (direct mode)'], ['X', 'Fire extinguisher'], ['C', 'Cycle camera'], ['O', 'Orbit / inspect camera'],
        ['Mouse drag / wheel', 'Look around / zoom'], ['M', 'Mouse yoke'], ['P', 'Pause'], ['R', 'Replay'], ['Backspace', 'Reset flight'],
        ['1 – 6', 'Simulation speed 0.1× – 4×'], ['H', 'Hide HUD'], ['Esc', 'Sandbox menu'],
        ['N', 'Snap the wings off'], ['K', 'Call emergency services'], ['J', 'Evacuate (deploy slides)'], ['U', 'Sound on / off'],
        ['On foot: WASD / Shift / Space', 'Walk / run / jump'], ['On foot: mouse (click to lock)', 'Look, left click fires'], ['Y', 'Flip the aircraft onto its back'],
      ['0', 'Blow the aircraft up'],
      ['On foot: R / Q / 1 / 2 / 3', 'Reload / swap / rifle / pistol / rocket launcher'], ['On foot: F', 'Climb into a jet or your aircraft'],
        ['Replay: Space', 'Play / pause'], ['Replay: ← / →', 'Scrub 2 s'], ['Replay: ↑ / ↓', 'Playback speed'],
      ];
      h += '<h3>Keyboard and mouse</h3><table class="keys">' + rows.map(([k, v]) => `<tr><td><kbd>${esc(k)}</kbd></td><td>${esc(v)}</td></tr>`).join('') + '</table>';
      h += '<h3>Touch (iPad)</h3><p class="note">Left pad flies the aircraft, right slider sets throttle, bottom slider is the rudder. Drag on the scene to look around and pinch to zoom. Gamepads are supported: left stick flies, triggers set throttle, A gear, X/Y flaps. Fighter: GUN (hold) and MSL buttons. On foot: left pad walks, drag the scene to aim, FIRE / JUMP / RELOAD / SWAP / ENTER buttons.</p>';
    }
    body.innerHTML = h;
    this._bindMenu(body);
  }

  _bindMenu(body) {
    const G = this.game, S = G.settings;
    body.querySelectorAll('[data-set]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.set;
      let v = b.dataset.val;
      if (['cycle', 'simSpeed'].includes(k)) v = +v;
      if (k === 'map' && v !== S.map) { S.spawn = 'runway'; }
      if (k === 'scenario') { const sc = SCENARIOS.find((x) => x.id === v); if (sc && sc.spawn) S.spawn = sc.spawn; }
      G.setSetting(k, v);
      this.renderMenu();
    }));
    body.querySelectorAll('[data-mal]').forEach((c) => c.addEventListener('change', () => G.setMalfunction(c.dataset.mal, c.checked)));
    body.querySelectorAll('[data-opt]').forEach((c) => c.addEventListener('change', () => G.setSetting(c.dataset.opt, c.checked)));
    const bind = (id, fn) => { const e = $('#' + id, body); if (e) e.addEventListener('input', () => fn(+e.value)); };
    bind('sTime', (v) => { G.setSetting('time', v); const hh = Math.floor(v), mm = Math.round((v - hh) * 60); $('#tLabel').textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`; });
    const wl = () => { $('#wLabel').textContent = `${Math.round(S.wind * 1.944)} kt from ${String(Math.round(S.windDir)).padStart(3, '0')}°`; };
    bind('sWind', (v) => { G.setSetting('wind', v); wl(); });
    bind('sWindDir', (v) => { G.setSetting('windDir', v); wl(); });
    bind('sTurb', (v) => { G.setSetting('turbulence', v); $('#trLabel').textContent = Math.round(v * 100) + '%'; });
    bind('sVol', (v) => G.setSetting('volume', v));
    const rf = $('#bRandomFail', body); if (rf) rf.onclick = () => { G.randomFailure(); this.toast('A random failure is armed'); };
    const ex = $('#bExt', body); if (ex) ex.onclick = () => G.extinguish();
    const cf = $('#bClearFail', body); if (cf) cf.onclick = () => { G.clearMalfunctions(); this.renderMenu(); };
  }

  // ---------------------------------------------------------------- replay bar
  _bindReplay() {
    const G = this.game;
    const bar = $('#replayBar');
    $('#rPlay').onclick = () => G.replayTogglePlay();
    $('#rExit').onclick = () => G.toggleReplay();
    $('#rImpact').onclick = () => G.replayJumpImpact();
    $('#rScrub').addEventListener('input', (e) => G.replaySeek(+e.target.value));
    bar.querySelectorAll('[data-rs]').forEach((b) => b.onclick = () => { G.replaySpeed = +b.dataset.rs; this.updateReplay(); });
    bar.querySelectorAll('[data-rc]').forEach((b) => b.onclick = () => { G.setCamera(b.dataset.rc); this.updateReplay(); });
  }
  showReplay(on) { $('#replayBar').hidden = !on; document.body.classList.toggle('replaying', on); }
  updateReplay() {
    const G = this.game, R = G.replay;
    const s = $('#rScrub');
    s.min = R.start; s.max = R.end; s.step = 0.01;
    if (document.activeElement !== s) s.value = R.time;
    const t = R.time - R.start, d = R.end - R.start;
    $('#rTime').textContent = `${t.toFixed(1)} / ${d.toFixed(1)} s`;
    $('#rPlay').textContent = R.paused ? 'Play' : 'Pause';
    $('#replayBar').querySelectorAll('[data-rs]').forEach((b) => b.classList.toggle('on', +b.dataset.rs === G.replaySpeed));
    $('#replayBar').querySelectorAll('[data-rc]').forEach((b) => b.classList.toggle('on', b.dataset.rc === G.rig.mode));
  }
}

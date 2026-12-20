// Keyboard, mouse, gamepad and touch input -> smoothed flight controls.
import { clamp } from '../core/math.js';

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.pitch = 0; this.roll = 0; this.yaw = 0; this.throttle = 0; this.brake = 0;
    this.throttleRate = 0;
    this.mouseYoke = false;
    this.mouse = { x: 0, y: 0 };
    this.touch = { stick: null, stickVal: { x: 0, y: 0 }, rudder: 0, throttle: null, cam: new Map(), pinch: 0, active: false };
    this.handlers = {};
    this.drag = { active: false, x: 0, y: 0, dx: 0, dy: 0 };
    this.wheel = 0;
    this.gamepad = null;
    this.enabled = true;
    this.free = { f: 0, r: 0, u: 0 };
    this.held = {};        // touch buttons held down (fire, gun, jump)
    this.mouseDown = false; // left mouse button
    this.pointerLocked = false;
    this._bind();
  }
  on(name, fn) { this.handlers[name] = fn; }
  emit(name, ...a) { if (this.handlers[name]) this.handlers[name](...a); }

  _bind() {
    const isField = (e) => /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target.type !== 'range';
    addEventListener('keydown', (e) => {
      if (isField(e)) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Tab', 'Backspace'].includes(e.key)) e.preventDefault();
      if (!e.repeat) this.emit('key', e.key.length === 1 ? e.key.toLowerCase() : e.key, e);
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      if (e.button === 0) this.mouseDown = true;
      this.emit('mousedown', e);
      this.drag.active = true; this.drag.x = e.clientX; this.drag.y = e.clientY;
      c.setPointerCapture(e.pointerId);
      this.emit('pointerdown');
    });
    c.addEventListener('pointermove', (e) => {
      this.mouse.x = (e.clientX / innerWidth) * 2 - 1;
      this.mouse.y = (e.clientY / innerHeight) * 2 - 1;
      if (e.pointerType === 'touch') return;
      if (this.pointerLocked) { this.drag.dx += e.movementX || 0; this.drag.dy += e.movementY || 0; return; }
      if (this.drag.active) { this.drag.dx += e.clientX - this.drag.x; this.drag.dy += e.clientY - this.drag.y; this.drag.x = e.clientX; this.drag.y = e.clientY; }
    });
    c.addEventListener('pointerup', (e) => { if (e.pointerType !== 'touch') { this.drag.active = false; if (e.button === 0) this.mouseDown = false; } });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.mouseDown = false; });
    document.addEventListener('pointerlockchange', () => { this.pointerLocked = document.pointerLockElement === c; if (!this.pointerLocked) this.mouseDown = false; });
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.wheel += Math.sign(e.deltaY); }, { passive: false });
    // touch on the 3D view: one finger orbits the camera, two fingers zoom
    c.addEventListener('touchstart', (e) => { e.preventDefault(); for (const t of e.changedTouches) this.touch.cam.set(t.identifier, { x: t.clientX, y: t.clientY }); this._pinch(e); }, { passive: false });
    c.addEventListener('touchmove', (e) => {
      e.preventDefault();
      if (e.touches.length >= 2) { const d = this._pinchDist(e); if (this.touch.pinch) this.wheel += (this.touch.pinch - d) * 0.02; this.touch.pinch = d; return; }
      for (const t of e.changedTouches) {
        const p = this.touch.cam.get(t.identifier);
        if (!p) continue;
        this.drag.dx += t.clientX - p.x; this.drag.dy += t.clientY - p.y;
        p.x = t.clientX; p.y = t.clientY;
      }
    }, { passive: false });
    const end = (e) => { for (const t of e.changedTouches) this.touch.cam.delete(t.identifier); if (e.touches.length < 2) this.touch.pinch = 0; };
    c.addEventListener('touchend', end); c.addEventListener('touchcancel', end);
    addEventListener('gamepadconnected', (e) => { this.gamepad = e.gamepad.index; this.emit('toast', 'Gamepad connected'); });
  }
  _pinchDist(e) { const a = e.touches[0], b = e.touches[1]; return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); }
  _pinch(e) { if (e.touches.length >= 2) this.touch.pinch = this._pinchDist(e); }

  // wire up the on-screen touch controls
  bindTouchControls(root) {
    const stick = root.querySelector('#tStick'), knob = root.querySelector('#tKnob');
    const thr = root.querySelector('#tThr'), thrFill = root.querySelector('#tThrFill');
    const rud = root.querySelector('#tRud'), rudKnob = root.querySelector('#tRudKnob');
    const T = this.touch;
    const track = (el, fn, up) => {
      let id = null;
      el.addEventListener('pointerdown', (e) => { id = e.pointerId; el.setPointerCapture(id); fn(e); e.preventDefault(); T.active = true; });
      el.addEventListener('pointermove', (e) => { if (e.pointerId === id) fn(e); });
      const u = (e) => { if (e.pointerId === id) { id = null; up && up(); } };
      el.addEventListener('pointerup', u); el.addEventListener('pointercancel', u);
    };
    track(stick, (e) => {
      const r = stick.getBoundingClientRect();
      let x = ((e.clientX - r.left) / r.width) * 2 - 1, y = ((e.clientY - r.top) / r.height) * 2 - 1;
      const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
      T.stickVal.x = x; T.stickVal.y = y;
      knob.style.transform = `translate(${x * 38}px, ${y * 38}px)`;
    }, () => { T.stickVal.x = 0; T.stickVal.y = 0; knob.style.transform = ''; });
    track(thr, (e) => {
      const r = thr.getBoundingClientRect();
      const v = clamp(1 - (e.clientY - r.top) / r.height, 0, 1);
      T.throttle = v;
      this.throttle = v;
    });
    this._thrFill = thrFill;
    track(rud, (e) => {
      const r = rud.getBoundingClientRect();
      const v = clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1);
      T.rudder = v;
      rudKnob.style.transform = `translateX(${v * (r.width / 2 - 18)}px)`;
    }, () => { T.rudder = 0; rudKnob.style.transform = ''; });
    root.querySelectorAll('[data-hold]').forEach((b) => {
      const k = b.dataset.hold;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); T.active = true; this.held[k] = true; });
      const up = () => { this.held[k] = false; };
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up);
    });
    root.querySelectorAll('[data-act]').forEach((b) => {
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); T.active = true; const a = b.dataset.act; if (a === 'brake') this.brakeHeld = true; else this.emit('action', a); });
      const up = () => { if (b.dataset.act === 'brake') this.brakeHeld = false; };
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up);
    });
  }

  lockPointer() { try { if (!this.pointerLocked && this.canvas.requestPointerLock) this.canvas.requestPointerLock(); } catch (e) { /* not available (iPad) */ } }
  unlockPointer() { try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) { /* ignore */ } }
  // returns consumed camera drag/zoom and updates controls
  update(dt, mode) {
    const k = this.keys;
    const has = (...c) => c.some((x) => k.has(x));
    const ramp = (cur, target, up, down) => {
      const r = (Math.abs(target) > Math.abs(cur) && Math.sign(target) === Math.sign(cur || target)) ? up : down;
      return cur + clamp(target - cur, -r * dt, r * dt);
    };
    let tp = 0, tr = 0, ty = 0;
    if (mode !== 'free') {
      if (has('KeyS', 'ArrowDown')) tp += 1;
      if (has('KeyW', 'ArrowUp')) tp -= 1;
      if (has('KeyD', 'ArrowRight')) tr += 1;
      if (has('KeyA', 'ArrowLeft')) tr -= 1;
    }
    if (has('KeyE', 'Period')) ty += 1;
    if (has('KeyQ', 'Comma')) ty -= 1;
    // throttle
    let thr = 0;
    if (has('ShiftLeft', 'ShiftRight', 'Equal', 'NumpadAdd', 'PageUp')) thr += 1;
    if (has('KeyZ', 'Minus', 'NumpadSubtract', 'PageDown')) thr -= 1;
    this.throttle = clamp(this.throttle + thr * dt * 0.45, 0, 1);
    this.brake = has('KeyB') || this.brakeHeld ? 1 : 0;
    // mouse yoke
    if (this.mouseYoke && mode !== 'free') {
      const dz = (v) => (Math.abs(v) < 0.04 ? 0 : (v - Math.sign(v) * 0.04) / 0.96);
      tr += clamp(dz(this.mouse.x) * 1.6, -1, 1);
      tp += clamp(dz(this.mouse.y) * 1.6, -1, 1);
    }
    // touch
    const T = this.touch;
    if (T.active) { tr += T.stickVal.x; tp += T.stickVal.y; ty += T.rudder; }
    // gamepad
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads && [...pads].find((p) => p && p.connected);
    if (gp) {
      const ax = (i) => (Math.abs(gp.axes[i] || 0) < 0.08 ? 0 : gp.axes[i]);
      tr += ax(0); tp += ax(1); ty += ax(2);
      const rt = gp.buttons[7] ? gp.buttons[7].value : 0, lt = gp.buttons[6] ? gp.buttons[6].value : 0;
      this.throttle = clamp(this.throttle + (rt - lt) * dt * 0.6, 0, 1);
      if (gp.buttons[1] && gp.buttons[1].pressed) this.brake = 1;
      const edge = (i, name) => { const p = gp.buttons[i] && gp.buttons[i].pressed; if (p && !this['_gp' + i]) this.emit('action', name); this['_gp' + i] = p; };
      edge(0, 'gear'); edge(2, 'flapsDown'); edge(3, 'flapsUp'); edge(4, 'camera'); edge(5, 'spoiler'); edge(9, 'pause'); edge(8, 'replay');
    }
    const analog = this.mouseYoke || T.active || gp;
    const ktr = clamp(tr, -1, 1), ktp = clamp(tp, -1, 1), kty = clamp(ty, -1, 1);
    if (analog) { this.roll = ktr; this.pitch = ktp; this.yaw = kty; }
    else {
      this.roll = ramp(this.roll, ktr, 2.2, 4);
      this.pitch = ramp(this.pitch, ktp, 1.6, 3.5);
      this.yaw = ramp(this.yaw, kty, 2, 4);
    }
    if (this._thrFill) this._thrFill.style.height = (this.throttle * 100).toFixed(0) + '%';
    // free camera movement
    const f = this.free;
    f.f = (has('KeyW', 'ArrowUp') ? 1 : 0) - (has('KeyS', 'ArrowDown') ? 1 : 0);
    f.r = (has('KeyD', 'ArrowRight') ? 1 : 0) - (has('KeyA', 'ArrowLeft') ? 1 : 0);
    f.u = (has('KeyE', 'Space') ? 1 : 0) - (has('KeyQ', 'KeyC') ? 0 : 0) - (has('KeyQ') ? 1 : 0);
    if (mode === 'free' && T.active) { f.f -= T.stickVal.y; f.r += T.stickVal.x; f.u += T.rudder; }
    const out = { dx: this.drag.dx, dy: this.drag.dy, wheel: this.wheel };
    this.drag.dx = 0; this.drag.dy = 0; this.wheel = 0;
    return out;
  }
}

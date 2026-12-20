// Canvas HUD: pitch ladder, flight path marker, speed/altitude/heading tapes,
// engine and configuration status, warnings and a structural damage diagram.
import { clamp, KT, FT, DEG } from '../core/math.js';

const C = { ink: 'rgba(236,244,255,0.95)', dim: 'rgba(236,244,255,0.55)', faint: 'rgba(236,244,255,0.22)', ok: '#3ddc97', amber: '#ffb020', red: '#ff4d4d', cyan: '#5ad1ff', panel: 'rgba(10,14,20,0.32)' };

export class HUD {
  constructor(canvas) {
    this.c = canvas;
    this.g = canvas.getContext('2d');
    this.visible = true;
    this.blink = 0;
    this.font = '"Inter", system-ui, -apple-system, Segoe UI, sans-serif';
    this.mono = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
    this.resize();
  }
  resize() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.dpr = dpr;
    this.c.width = innerWidth * dpr; this.c.height = innerHeight * dpr;
    this.c.style.width = innerWidth + 'px'; this.c.style.height = innerHeight + 'px';
  }

  // s: {tel, fm, ac, camera, warnings[], simSpeed, paused, replay, cockpit, touch}
  draw(dt, s) {
    const g = this.g, W = innerWidth, H = innerHeight;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    if (!this.visible || !s) return;
    this.blink += dt;
    const t = s.tel, fm = s.fm;
    const elecFail = fm.mal.electrical && Math.sin(this.blink * 23) > 0.6;
    if (elecFail) return;
    if (s.weapons) this._weapons(s);
    const compact = W < 760;
    const cx = W / 2, cy = H * 0.46;
    const scale = Math.min(W, H) / 900;
    const pxPerDeg = (H / s.camera.fov) * (s.cameraMode === 'cockpit' ? 1 : 0.9);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.shadowColor = 'rgba(0,0,0,0.55)';
    g.shadowBlur = 3;
    // ---------------------------------------------------------------- attitude
    if (s.cameraMode === 'cockpit') {
      g.save();
      g.translate(cx, cy);
      g.rotate(-t.bank * DEG);
      const R = Math.min(W, H) * 0.24;
      g.beginPath(); g.rect(-R * 1.2, -R, R * 2.4, R * 2); g.clip();
      g.strokeStyle = C.ink; g.fillStyle = C.ink; g.lineWidth = 1.5;
      g.font = `600 ${11 * Math.max(1, scale)}px ${this.font}`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      for (let p = -90; p <= 90; p += 5) {
        const y = (t.pitch - p) * pxPerDeg;
        if (Math.abs(y) > R) continue;
        const w = p === 0 ? R * 1.25 : p % 10 === 0 ? R * 0.42 : R * 0.2;
        g.setLineDash(p < 0 ? [6, 5] : []);
        g.beginPath();
        if (p === 0) { g.moveTo(-w, y); g.lineTo(-R * 0.18, y); g.moveTo(R * 0.18, y); g.lineTo(w, y); }
        else { g.moveTo(-w, y + (p > 0 ? 6 : -6)); g.lineTo(-w, y); g.lineTo(-R * 0.14, y); g.moveTo(R * 0.14, y); g.lineTo(w, y); g.lineTo(w, y + (p > 0 ? 6 : -6)); }
        g.stroke();
        g.setLineDash([]);
        if (p !== 0 && p % 10 === 0) { g.fillText(Math.abs(p), -w - 16, y); g.fillText(Math.abs(p), w + 16, y); }
      }
      g.restore();
      // bank scale
      g.save();
      g.translate(cx, cy);
      const BR = Math.min(W, H) * 0.27;
      g.strokeStyle = C.dim; g.lineWidth = 1.5;
      g.beginPath(); g.arc(0, 0, BR, -Math.PI / 2 - 60 * DEG, -Math.PI / 2 + 60 * DEG); g.stroke();
      for (const a of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
        const r1 = BR, r2 = BR + (a % 30 === 0 ? 12 : 7);
        const an = -Math.PI / 2 + a * DEG;
        g.beginPath(); g.moveTo(Math.cos(an) * r1, Math.sin(an) * r1); g.lineTo(Math.cos(an) * r2, Math.sin(an) * r2); g.stroke();
      }
      g.rotate(-t.bank * DEG);
      g.fillStyle = Math.abs(t.bank) > 45 ? C.amber : C.ink;
      g.beginPath(); g.moveTo(0, -BR + 2); g.lineTo(-7, -BR + 14); g.lineTo(7, -BR + 14); g.closePath(); g.fill();
      g.restore();
      // aircraft reference (waterline)
      g.strokeStyle = C.amber; g.lineWidth = 3;
      g.beginPath(); g.moveTo(cx - 60, cy); g.lineTo(cx - 22, cy); g.lineTo(cx - 12, cy + 9); g.moveTo(cx + 60, cy); g.lineTo(cx + 22, cy); g.lineTo(cx + 12, cy + 9); g.stroke();
      g.fillStyle = C.amber; g.fillRect(cx - 2, cy - 2, 4, 4);
      // flight path marker
      if (t.tas > 15) {
        const fpy = cy + (t.alpha) * pxPerDeg * Math.cos(t.bank * DEG) - 0;
        const fpx = cx + (-t.beta) * pxPerDeg;
        const yy = cy + (t.pitch - t.gamma) * pxPerDeg;
        const xx = cx + (t.track - t.heading + 540) % 360 * 0 - t.beta * pxPerDeg;
        const px = clamp(xx, cx - 200, cx + 200), py = clamp(yy, cy - 200, cy + 200);
        g.strokeStyle = C.ok; g.lineWidth = 2;
        g.beginPath(); g.arc(px, py, 8, 0, Math.PI * 2);
        g.moveTo(px - 8, py); g.lineTo(px - 20, py); g.moveTo(px + 8, py); g.lineTo(px + 20, py); g.moveTo(px, py - 8); g.lineTo(px, py - 16); g.stroke();
        void fpx; void fpy;
      }
    }
    // scene cameras: keep the view clean, show only warnings and damage
    if (s.cameraMode !== 'cockpit' && s.cameraMode !== 'chase') { this._damage(s, compact); this._warnings(s, compact); return; }
    // ---------------------------------------------------------------- tapes
    const tapeH = Math.min(H * 0.42, 300), tapeW = compact ? 58 : 66;
    const tx = compact ? 12 : Math.max(18, cx - Math.min(W, H) * 0.42 - tapeW);
    const ax = compact ? W - tapeW - 12 : Math.min(W - tapeW - 18, cx + Math.min(W, H) * 0.42);
    const ias = t.ias * KT;
    const vs = s.vspeeds;
    this._tape(tx, cy - tapeH / 2, tapeW, tapeH, ias, 10, 4, (v) => (v < 0 ? '' : v.toFixed(0)), 'left', [
      { v: vs.vs0, col: C.red, band: [0, vs.stallNow] },
      { v: vs.vr, col: C.cyan, label: 'R' },
      { v: vs.vref, col: C.ok, label: 'REF' },
      { v: vs.vfe, col: C.amber, band: [vs.vfe, 999] },
    ]);
    this._label(tx + tapeW / 2, cy - tapeH / 2 - 14, t.mach > 0.4 ? 'M ' + t.mach.toFixed(2) : 'IAS kt', C.dim);
    const altFt = t.alt * FT;
    this._tape(ax, cy - tapeH / 2, tapeW, tapeH, altFt, 100, 0.4, (v) => v.toFixed(0), 'right', []);
    this._label(ax + tapeW / 2, cy - tapeH / 2 - 14, 'ALT ft', C.dim);
    // vertical speed
    const vsFpm = t.vs * FT * 60;
    const vx = ax + tapeW + 8;
    if (!compact) {
      g.strokeStyle = C.faint; g.lineWidth = 2;
      g.beginPath(); g.moveTo(vx, cy - tapeH * 0.4); g.lineTo(vx, cy + tapeH * 0.4); g.stroke();
      const vy = cy - clamp(Math.sign(vsFpm) * Math.sqrt(Math.abs(vsFpm) / 6000), -1, 1) * tapeH * 0.4;
      g.strokeStyle = Math.abs(vsFpm) > 3000 && vsFpm < 0 ? C.red : C.ink; g.lineWidth = 3;
      g.beginPath(); g.moveTo(vx, cy); g.lineTo(vx + 12, vy); g.stroke();
    }
    this._label(ax + tapeW / 2, cy + tapeH / 2 + 16, (vsFpm >= 0 ? '+' : '') + (Math.round(vsFpm / 50) * 50).toFixed(0) + ' fpm', Math.abs(vsFpm) > 2500 && vsFpm < 0 ? C.amber : C.ink);
    // radar altitude
    if (t.agl * FT < 2500) this._label(cx, cy + Math.min(W, H) * 0.3, 'RA ' + Math.max(0, Math.round(t.agl * FT / 5) * 5), t.agl * FT < 200 ? C.amber : C.ink, 16, true);
    // heading tape
    const strip = s.touch && (H < 560 || W < 760);
    this._heading(cx, strip ? 92 : 60, Math.min(W * 0.5, 420), t.heading, t.track);
    // ---------------------------------------------------------------- status panels
    this._status(s, compact);
    this._damage(s, compact);
    this._warnings(s, compact);
  }

  _label(x, y, text, col, size = 12, bold = false) {
    const g = this.g;
    g.fillStyle = col;
    g.font = `${bold ? 700 : 600} ${size}px ${this.font}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, x, y);
  }

  _tape(x, y, w, h, val, step, pxPerUnit, fmt, side, bugs) {
    const g = this.g;
    g.save();
    g.fillStyle = C.panel;
    g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, 8) : g.rect(x, y, w, h); g.fill();
    g.beginPath(); g.rect(x, y, w, h); g.clip();
    const cy = y + h / 2;
    const ppu = pxPerUnit;
    // bands
    for (const b of bugs) {
      if (!b.band) continue;
      const y1 = cy - (b.band[0] - val) * ppu, y2 = cy - (b.band[1] - val) * ppu;
      g.fillStyle = b.col === C.red ? 'rgba(255,77,77,0.55)' : 'rgba(255,176,32,0.5)';
      g.fillRect(side === 'left' ? x + w - 6 : x, Math.min(y1, y2), 6, Math.abs(y2 - y1));
    }
    g.strokeStyle = C.dim; g.fillStyle = C.ink; g.lineWidth = 1.2;
    g.font = `500 12px ${this.mono}`;
    g.textBaseline = 'middle';
    const range = h / 2 / ppu;
    const start = Math.floor((val - range) / step) * step;
    for (let v = start; v <= val + range; v += step) {
      const yy = cy - (v - val) * ppu;
      const major = Math.round(v / step) % (side === 'left' ? 2 : 5) === 0;
      g.beginPath();
      if (side === 'left') { g.moveTo(x + w, yy); g.lineTo(x + w - (major ? 12 : 6), yy); }
      else { g.moveTo(x, yy); g.lineTo(x + (major ? 12 : 6), yy); }
      g.stroke();
      if (major) { g.textAlign = side === 'left' ? 'right' : 'left'; g.fillText(fmt(v), side === 'left' ? x + w - 16 : x + 16, yy); }
    }
    for (const b of bugs) {
      if (!b.label) continue;
      const yy = cy - (b.v - val) * ppu;
      g.fillStyle = b.col; g.font = `700 10px ${this.font}`; g.textAlign = 'left';
      g.fillText(b.label, x + 4, yy);
    }
    g.restore();
    // readout box
    g.fillStyle = 'rgba(6,9,14,0.9)';
    g.strokeStyle = C.ink; g.lineWidth = 1.5;
    const bx = x - 4, bw = w + 8, bh = 30;
    g.beginPath(); g.roundRect ? g.roundRect(bx, cy - bh / 2, bw, bh, 6) : g.rect(bx, cy - bh / 2, bw, bh); g.fill(); g.stroke();
    g.fillStyle = C.ink; g.font = `700 16px ${this.mono}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(fmt(Math.round(val)), x + w / 2, cy + 1);
  }

  _heading(cx, y, w, hdg, trk) {
    const g = this.g;
    g.save();
    g.fillStyle = C.panel;
    g.beginPath(); g.roundRect ? g.roundRect(cx - w / 2, y, w, 30, 8) : g.rect(cx - w / 2, y, w, 30); g.fill();
    g.beginPath(); g.rect(cx - w / 2, y, w, 30); g.clip();
    const ppd = w / 70;
    g.strokeStyle = C.dim; g.fillStyle = C.ink; g.lineWidth = 1.2;
    g.font = `600 11px ${this.font}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let d = Math.floor(hdg - 40); d <= hdg + 40; d++) {
      if (d % 5) continue;
      const xx = cx + (d - hdg) * ppd;
      const dd = ((d % 360) + 360) % 360;
      g.beginPath(); g.moveTo(xx, y + 30); g.lineTo(xx, y + 30 - (d % 10 === 0 ? 9 : 5)); g.stroke();
      if (d % 10 === 0) {
        const lbl = dd === 0 ? 'N' : dd === 90 ? 'E' : dd === 180 ? 'S' : dd === 270 ? 'W' : String(dd / 10).padStart(2, '0');
        g.fillStyle = /[NESW]/.test(lbl) ? C.amber : C.ink;
        g.fillText(lbl, xx, y + 12);
      }
    }
    // track diamond
    const dt = ((trk - hdg + 540) % 360) - 180;
    g.fillStyle = C.ok;
    const tx = cx + dt * ppd;
    g.beginPath(); g.moveTo(tx, y + 30); g.lineTo(tx - 5, y + 24); g.lineTo(tx, y + 18); g.lineTo(tx + 5, y + 24); g.closePath(); g.fill();
    g.restore();
    g.fillStyle = 'rgba(6,9,14,0.9)'; g.strokeStyle = C.ink;
    g.beginPath(); g.roundRect ? g.roundRect(cx - 24, y + 30, 48, 22, 5) : g.rect(cx - 24, y + 30, 48, 22); g.fill(); g.stroke();
    this._label(cx, y + 41, String(Math.round(hdg) % 360).padStart(3, '0') + '°', C.ink, 13, true);
  }

  _status(s, compact) {
    const g = this.g, fm = s.fm, t = s.tel;
    const H = innerHeight;
    if (s.touch && (H < 560 || innerWidth < 760)) {
      // compact one-line strip for small touch screens
      const gp = fm.act.gear;
      const parts = [
        ['THR', Math.round(fm.ctl.throttle * 100) + '%', C.ink],
        [fm.engines.length > 1 ? 'N1' : 'RPM', fm.engines.map((e) => (e.alive ? Math.round(e.n1 * 100) : '--')).join('/'), fm.engines.some((e) => e.fire || !e.alive) ? C.red : fm.engines.some((e) => e.failed) ? C.amber : C.ink],
        ['GEAR', fm.def.fixedGear ? 'FIX' : gp > 0.99 ? 'DN' : gp < 0.01 ? 'UP' : '··', gp > 0.99 ? C.ok : gp < 0.01 ? C.ink : C.amber],
        ['FLAP', fm.def.flaps.labels[fm.ctl.flapIndex], C.ink],
        ['G', t.nz.toFixed(1), t.nz > 2.5 ? C.amber : C.ink],
      ];
      g.font = `700 11px ${this.mono}`;
      let w = 16;
      for (const [k, v] of parts) w += g.measureText(k + ' ' + v).width + 14;
      const x = 10, y = 60;
      g.fillStyle = C.panel;
      g.beginPath(); g.roundRect ? g.roundRect(x, y, w, 24, 8) : g.rect(x, y, w, 24); g.fill();
      let xx = x + 10;
      g.textAlign = 'left'; g.textBaseline = 'middle';
      for (const [k, v, col] of parts) {
        g.fillStyle = C.dim; g.fillText(k, xx, y + 12); xx += g.measureText(k + ' ').width;
        g.fillStyle = col; g.fillText(v, xx, y + 12); xx += g.measureText(v).width + 14;
      }
      return;
    }
    const x = 16, w = compact ? 150 : 196;
    const rows = [];
    const y0 = H - (s.touch ? 260 : 18);
    // engines
    const ne = fm.engines.length;
    const rh = ne > 2 ? 22 : 30;
    const ph = 22 + ne * rh + 92;
    const y = y0 - ph;
    g.fillStyle = C.panel;
    g.beginPath(); g.roundRect ? g.roundRect(x, y, w, ph, 10) : g.rect(x, y, w, ph); g.fill();
    g.font = `600 11px ${this.font}`; g.textBaseline = 'middle'; g.textAlign = 'left';
    g.fillStyle = C.dim;
    g.fillText('THROTTLE ' + Math.round(fm.ctl.throttle * 100) + '%', x + 10, y + 13);
    fm.engines.forEach((e, i) => {
      const yy = y + 26 + i * rh;
      const lbl = ne > 1 ? 'ENG ' + (i + 1) : 'ENG';
      const bad = !e.alive || e.failed;
      g.fillStyle = e.fire ? C.red : bad ? C.amber : C.ink;
      g.font = `700 11px ${this.font}`;
      g.fillText(lbl, x + 10, yy + 8);
      const bx = x + 56, bw = w - 66;
      g.fillStyle = 'rgba(255,255,255,0.1)'; g.fillRect(bx, yy + 2, bw, 12);
      g.fillStyle = e.fire ? C.red : bad ? C.amber : C.ok;
      g.fillRect(bx, yy + 2, bw * clamp(e.n1, 0, 1), 12);
      g.fillStyle = C.ink; g.font = `600 10px ${this.mono}`; g.textAlign = 'right';
      g.fillText(!e.alive ? 'LOST' : e.fire ? 'FIRE' : (e.type === 'prop' ? 'RPM ' : 'N1 ') + Math.round(e.n1 * 100), x + w - 10, ne > 2 ? yy + 8 : yy + 22);
      g.textAlign = 'left';
    });
    let yy = y + 26 + ne * rh + 4;
    const row = (k, v, col = C.ink) => {
      g.font = `600 11px ${this.font}`; g.fillStyle = C.dim; g.textAlign = 'left'; g.fillText(k, x + 10, yy);
      g.font = `700 12px ${this.mono}`; g.fillStyle = col; g.textAlign = 'right'; g.fillText(v, x + w - 10, yy);
      yy += 17;
    };
    const gp = fm.act.gear;
    row('GEAR', fm.def.fixedGear ? 'FIXED' : gp > 0.99 ? 'DOWN' : gp < 0.01 ? 'UP' : 'TRANSIT', fm.def.fixedGear || gp > 0.99 ? C.ok : gp < 0.01 ? C.ink : C.amber);
    row('FLAPS', fm.def.flaps.labels[fm.ctl.flapIndex] + (fm.mal.flapJam ? ' JAM' : ''), fm.mal.flapJam ? C.amber : C.ink);
    row('SPOILERS', fm.act.spoiler > 0.05 ? (fm.ctl.spoiler > 0 ? 'EXT' : 'GND') : 'RET', fm.act.spoiler > 0.05 ? C.amber : C.ink);
    row('BRAKES', fm.ctl.parkBrake ? 'PARK' : fm.ctl.brake > 0 ? 'ON' : 'OFF', fm.ctl.parkBrake || fm.ctl.brake ? C.amber : C.ink);
    row('FUEL', fm.def.maxFuel > 2000 ? (fm.fuel / 1000).toFixed(1) + ' t' : Math.round(fm.fuel) + ' kg', fm.fuel < fm.def.maxFuel * 0.08 ? C.amber : C.ink);
    void rows;
    // right side: load factor, AoA, mode
    if (!compact) {
      const rx = innerWidth - 16 - 150, ry = y0 - 92;
      g.fillStyle = C.panel;
      g.beginPath(); g.roundRect ? g.roundRect(rx, ry, 150, 92, 10) : g.rect(rx, ry, 150, 92); g.fill();
      yy = ry + 14;
      const xr = (k, v, col = C.ink) => {
        g.font = `600 11px ${this.font}`; g.fillStyle = C.dim; g.textAlign = 'left'; g.fillText(k, rx + 10, yy);
        g.font = `700 12px ${this.mono}`; g.fillStyle = col; g.textAlign = 'right'; g.fillText(v, rx + 140, yy);
        yy += 16;
      };
      xr('G LOAD', t.nz.toFixed(2), t.nz > 2.5 || t.nz < -0.5 ? C.amber : C.ink);
      xr('AOA', t.tas > 20 ? t.alpha.toFixed(1) + '°' : '—', t.stall ? C.red : C.ink);
      xr('GS', Math.round(t.gs * KT) + ' kt');
      xr('MODE', fm.ctl.assist ? 'FBW ASSIST' : 'DIRECT', fm.ctl.assist ? C.cyan : C.amber);
      xr('SIM', (s.simSpeed !== 1 ? s.simSpeed + '×' : 'REAL TIME') + (s.paused ? ' · PAUSED' : ''), s.simSpeed !== 1 || s.paused ? C.amber : C.ink);
    }
  }

  _damage(s, compact) {
    const fm = s.fm;
    const parts = fm.parts;
    const any = Object.values(parts).some((p) => !p.attached || p.health < p.maxHealth * 0.98);
    if (!any && !s.showDamage) return;
    const g = this.g;
    const W = innerWidth;
    const w = compact ? 110 : 150, h = compact ? 110 : 150;
    const x = compact ? W - w - 12 : W - w - 16, y = compact ? 96 : 80;
    g.fillStyle = C.panel;
    g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h + 22, 10) : g.rect(x, y, w, h + 22); g.fill();
    this._label(x + w / 2, y + 12, 'STRUCTURE', C.dim, 11);
    // top-view: x right -> screen x, z forward -> screen up
    const big = true; // the diagram is drawn from each aircraft's own geometry
    const M = fm.def.model;
    const len = M.fuselage.stations[M.fuselage.stations.length - 1][0] - M.fuselage.stations[0][0];
    const W0 = M.wings[0], spanR = W0.stations[W0.stations.length - 1][0];
    const sc = big ? Math.min((w - 16) / (spanR * 2), (h - 6) / len) : 12 * (compact ? 0.73 : 1);
    const ox = x + w / 2, oy = y + 22 + h / 2 - (big ? (M.fuselage.stations[0][0] + len / 2) * sc : 0);
    const col = (p) => {
      if (!p.attached) return 'rgba(255,77,77,0.25)';
      const f = clamp(p.health / p.maxHealth, 0, 1);
      return f > 0.75 ? 'rgba(61,220,151,0.85)' : f > 0.4 ? 'rgba(255,176,32,0.9)' : 'rgba(255,77,77,0.95)';
    };
    const draw = (id, shape) => {
      const p = parts[id];
      if (!p) return;
      g.fillStyle = col(p);
      g.strokeStyle = p.attached ? 'rgba(0,0,0,0.4)' : 'rgba(255,77,77,0.8)';
      g.lineWidth = 1;
      g.beginPath();
      shape.forEach(([sx, sz], i) => { const X = ox + sx * sc, Y = oy + sz * sc; if (i) g.lineTo(X, Y); else g.moveTo(X, Y); });
      g.closePath(); g.fill(); g.stroke();
    };
    const fus = (z0, z1, r) => [[-r, z0], [r, z0], [r, z1], [-r, z1]];
    if (big) {
      // drawn from the aircraft's own geometry so every type gets an accurate diagram
      const F = M.fuselage;
      const rAt = (z) => { const st = F.stations; for (let i = 1; i < st.length; i++) if (z <= st[i][0]) { const k = (z - st[i - 1][0]) / Math.max(1e-6, st[i][0] - st[i - 1][0]); return st[i - 1][2] + (st[i][2] - st[i - 1][2]) * k; } return 0; };
      for (const sec of F.sections) {
        const pts = [];
        for (let k = 0; k <= 6; k++) { const z = sec.z0 + (sec.z1 - sec.z0) * k / 6; pts.push([rAt(z), z]); }
        for (let k = 6; k >= 0; k--) { const z = sec.z0 + (sec.z1 - sec.z0) * k / 6; pts.push([-rAt(z), z]); }
        draw(sec.part, pts);
      }
      const ws = W0.stations, split = W0.split;
      const at = (st, x) => { for (let i = 1; i < st.length; i++) if (x <= st[i][0] + 1e-6) { const k = (x - st[i - 1][0]) / (st[i][0] - st[i - 1][0]); return [st[i - 1][1] + (st[i][1] - st[i - 1][1]) * k, st[i - 1][2] + (st[i][2] - st[i - 1][2]) * k]; } const l = st[st.length - 1]; return [l[1], l[2]]; };
      const panel = (st, x0, x1, sx) => { const a = at(st, x0), b = at(st, x1); return [[sx * x0, a[0]], [sx * x1, b[0]], [sx * x1, b[0] + b[1]], [sx * x0, a[0] + a[1]]]; };
      for (const s2 of [1, -1]) {
        const S = s2 > 0 ? 'R' : 'L';
        draw('wing' + S + 'I', panel(ws, ws[0][0], split, s2));
        draw('wing' + S + 'O', panel(ws, split, ws[ws.length - 1][0], s2));
        const H = M.hstab;
        draw('hstab' + S, panel(H.stations, H.stations[0][0], H.stations[H.stations.length - 1][0], s2));
      }
      for (const E of M.engines) {
        if (E.kind === 'internal' || (E.kind === 'prop' && !E.nacelle)) continue;
        const r = E.nacelle ? E.nacelle.r : E.r, L = E.nacelle ? E.nacelle.len : E.len;
        const z0 = E.nacelle ? E.pos[2] - 0.2 : E.pos[2] - L * 0.45;
        draw(E.part, [[E.pos[0] - r, z0], [E.pos[0] + r, z0], [E.pos[0] + r * 0.8, z0 + L], [E.pos[0] - r * 0.8, z0 + L]]);
      }
      const V = M.vfin.stations;
      draw('vfin', [[-0.4, V[0][1]], [0.4, V[0][1]], [0.4, V[0][1] + V[0][2]], [-0.4, V[0][1] + V[0][2]]]);
    } else {
      draw('nose', [[0, -4.05], [0.55, -3], [0.58, -1.4], [-0.58, -1.4], [-0.55, -3]]);
      draw('center', fus(-1.4, 1.2, 0.6)); draw('tail', [[-0.5, 1.2], [0.5, 1.2], [0.1, 4.9], [-0.1, 4.9]]);
      for (const s2 of [1, -1]) {
        const S = s2 > 0 ? 'R' : 'L';
        draw('wing' + S + 'I', [[s2 * 0.5, -0.45], [s2 * 2.6, -0.45], [s2 * 2.6, 1.15], [s2 * 0.5, 1.15]]);
        draw('wing' + S + 'O', [[s2 * 2.6, -0.45], [s2 * 5.2, -0.3], [s2 * 5.2, 0.8], [s2 * 2.6, 1.15]]);
        draw('hstab' + S, [[s2 * 0.1, 3.55], [s2 * 1.75, 3.95], [s2 * 1.75, 4.65], [s2 * 0.1, 4.6]]);
      }
      draw('vfin', [[-0.08, 3.3], [0.08, 3.3], [0.08, 4.8], [-0.08, 4.8]]);
    }
  }

  // fighter: ammo readout and the missile seeker's lock box
  _weapons(s) {
    const g = this.g, W = innerWidth, H = innerHeight, w = s.weapons;
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 3;
    g.font = `800 15px ${this.mono}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = w.gun > 0 ? C.ok : C.red;
    g.fillText(`GUN ${w.gun}   MSL ${w.missiles}`, W / 2, H - (s.touch ? 250 : 70));
    if (w.lock) {
      const p = w.lock.pos.clone().project(s.camera);
      if (p.z < 1 && Math.abs(p.x) < 1.2 && Math.abs(p.y) < 1.2) {
        const x = (p.x * 0.5 + 0.5) * W, y = (-p.y * 0.5 + 0.5) * H;
        const on = Math.floor(this.blink * 6) % 2 === 0;
        g.strokeStyle = on ? C.red : C.amber; g.lineWidth = 2;
        const r = 18;
        g.beginPath();
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { g.moveTo(x + sx * r, y + sy * r * 0.45); g.lineTo(x + sx * r, y + sy * r); g.lineTo(x + sx * r * 0.45, y + sy * r); }
        g.stroke();
        g.fillStyle = C.red; g.font = `800 11px ${this.font}`;
        g.fillText('LOCK ' + (w.lock.name || ''), x, y + r + 12);
      }
    }
    g.restore();
  }
  // on foot: weapon, ammo, prompts
  drawFoot(dt, s) {
    const g = this.g, W = innerWidth, H = innerHeight;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    if (!this.visible) return;
    this.blink += dt;
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 3;
    const x = s.touch ? 200 : 20, y = H - 92;
    g.fillStyle = C.panel;
    g.beginPath(); g.roundRect ? g.roundRect(x, y, 200, 72, 12) : g.rect(x, y, 200, 72); g.fill();
    g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillStyle = C.dim; g.font = `700 12px ${this.font}`;
    g.fillText(s.weapon, x + 14, y + 18);
    g.fillStyle = s.mag === 0 ? C.red : C.ink; g.font = `800 28px ${this.mono}`;
    g.fillText(String(s.mag), x + 14, y + 48);
    g.fillStyle = C.dim; g.font = `600 15px ${this.mono}`;
    g.fillText('/ ' + s.res, x + 70, y + 51);
    if (s.reloading) { g.fillStyle = C.amber; g.font = `800 12px ${this.font}`; g.fillText('RELOADING', x + 120, y + 18); }
    if (s.hint) {
      g.textAlign = 'center'; g.font = `700 15px ${this.font}`;
      const tw = g.measureText(s.hint).width + 28;
      g.fillStyle = C.panel;
      g.beginPath(); g.roundRect ? g.roundRect(W / 2 - tw / 2, H * 0.62, tw, 32, 8) : g.rect(W / 2 - tw / 2, H * 0.62, tw, 32); g.fill();
      g.fillStyle = C.ink; g.fillText(s.hint, W / 2, H * 0.62 + 16);
    }
    if (s.score) { g.textAlign = 'right'; g.fillStyle = C.ink; g.font = `700 13px ${this.font}`; g.fillText('Targets hit: ' + s.score, W - 20, 80); }
    g.restore();
    if (s.warnings && s.warnings.length) this._warnings(s, W < 760);
  }
  _warnings(s, compact) {
    const g = this.g, W = innerWidth;
    const list = s.warnings;
    if (!list.length) return;
    const on = Math.floor(this.blink * 3) % 2 === 0;
    let y = compact ? 150 : 124;
    for (const w of list.slice(0, 4)) {
      const red = w.level === 'red';
      g.font = `800 ${compact ? 14 : 17}px ${this.font}`;
      const tw = g.measureText(w.text).width + 28;
      g.fillStyle = red ? (on ? 'rgba(255,40,40,0.92)' : 'rgba(120,10,10,0.85)') : 'rgba(255,176,32,0.92)';
      g.beginPath(); g.roundRect ? g.roundRect(W / 2 - tw / 2, y, tw, 28, 6) : g.rect(W / 2 - tw / 2, y, tw, 28); g.fill();
      g.fillStyle = red ? '#fff' : '#1a1206';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(w.text, W / 2, y + 14);
      y += 34;
    }
  }

  // small PFD/EICAS strip on the cockpit panel
  drawCockpitDisplay(cv, tel, fm) {
    const g = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    g.fillStyle = '#05070a'; g.fillRect(0, 0, W, H);
    const panel = (x, w) => { g.fillStyle = '#0a0f15'; g.fillRect(x + 6, 6, w - 12, H - 12); };
    const q = W / 4;
    for (let i = 0; i < 4; i++) panel(i * q, q);
    // PFD: attitude
    g.save();
    g.beginPath(); g.rect(12, 12, q - 24, H - 24); g.clip();
    g.translate(q / 2, H / 2);
    g.rotate(-tel.bank * DEG);
    const p = tel.pitch * 4;
    g.fillStyle = '#2a72c9'; g.fillRect(-q, -H * 2 + p, q * 2, H * 2);
    g.fillStyle = '#7a4a22'; g.fillRect(-q, p, q * 2, H * 2);
    g.strokeStyle = '#fff'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(-q, p); g.lineTo(q, p); g.stroke();
    for (let k = -30; k <= 30; k += 10) if (k) { g.beginPath(); g.moveTo(-18, p - k * 4); g.lineTo(18, p - k * 4); g.stroke(); }
    g.restore();
    g.strokeStyle = '#ffcc33'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(q / 2 - 40, H / 2); g.lineTo(q / 2 - 12, H / 2); g.moveTo(q / 2 + 12, H / 2); g.lineTo(q / 2 + 40, H / 2); g.stroke();
    // speed / alt
    g.fillStyle = '#e8f0ff'; g.font = 'bold 30px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(Math.round(tel.ias * KT) + ' KT', q + q / 2, H * 0.32);
    g.fillText(Math.round(tel.alt * FT) + ' FT', q + q / 2, H * 0.55);
    g.font = '22px monospace'; g.fillStyle = '#8fd3ff';
    g.fillText('HDG ' + String(Math.round(tel.heading)).padStart(3, '0'), q + q / 2, H * 0.78);
    // ND: simple compass rose
    g.save(); g.translate(2 * q + q / 2, H / 2 + 30);
    g.strokeStyle = '#e8f0ff'; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 90, Math.PI, 2 * Math.PI); g.stroke();
    for (let d = 0; d < 360; d += 30) { const a = (d - tel.heading - 90) * DEG; g.beginPath(); g.moveTo(Math.cos(a) * 82, Math.sin(a) * 82); g.lineTo(Math.cos(a) * 92, Math.sin(a) * 92); g.stroke(); }
    g.fillStyle = '#ffcc33'; g.beginPath(); g.moveTo(0, -10); g.lineTo(-8, 10); g.lineTo(8, 10); g.closePath(); g.fill();
    g.restore();
    // EICAS
    g.font = 'bold 22px monospace'; g.textAlign = 'left';
    fm.engines.forEach((e, i) => {
      g.fillStyle = !e.alive ? '#ff4d4d' : e.fire ? '#ff4d4d' : e.failed ? '#ffb020' : '#3ddc97';
      g.fillText((fm.engines.length > 1 ? 'ENG' + (i + 1) : 'ENG') + ' ' + (e.alive ? Math.round(e.n1 * 100) : '--') + (e.fire ? ' FIRE' : e.failed ? ' FAIL' : ''), 3 * q + 20, 40 + i * (fm.engines.length > 2 ? 22 : 34));
    });
    g.fillStyle = '#e8f0ff';
    g.fillText('FLAP ' + fm.def.flaps.labels[fm.ctl.flapIndex], 3 * q + 20, 130);
    g.fillText('GEAR ' + (fm.act.gear > 0.99 ? 'DN' : fm.act.gear < 0.01 ? 'UP' : '--'), 3 * q + 20, 164);
    g.fillText('FUEL ' + Math.round(fm.fuel), 3 * q + 20, 198);
  }
}

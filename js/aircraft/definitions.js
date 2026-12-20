// Aircraft registry. Every aircraft is plain data: geometry for the procedural
// model builder, aerodynamic surfaces, engines, gear, structural parts.
// Body frame: +X right wing, +Y up, -Z forward (nose). Origin = centre of gravity.
// All aircraft are fictional.

const D = Math.PI / 180;

// ---------------------------------------------------------------- MJ-200
const MJ200 = {
  id: 'mj200',
  name: 'Meridian MJ-200',
  role: 'Twin-jet narrowbody airliner',
  blurb: '64 t, two high-bypass turbofans, fly-by-wire. Heavy, stable, slow to respond.',
  livery: { base: '#f4f5f7', stripe: '#0f4c81', accent: '#e0a526', tail: '#0f4c81', name: 'AEROVALE', reg: 'MV-2026' },
  fuel: 11000,
  maxFuel: 18000,
  inertia: [3.0e6, 4.2e6, 1.5e6], // pitch(X), yaw(Y), roll(Z) for intact aircraft
  vspeeds: { vs0: 107, vr: 140, vref: 133, vmo: 350, vfe: [350, 230, 215, 195, 180] },
  maxBank: 67,
  limits: { pos: 3.75, neg: -1.5 }, // ultimate load factors
  fbw: { maxP: 0.26, maxQ: 0.11, qRef: 3000, alphaProt: 13 * D, kp: 3.2, ki: 2.2, rollKp: 2.6 },
  flaps: { detents: [0, 0.25, 0.5, 0.75, 1], labels: ['UP', '1', '2', '3', 'FULL'], rate: 0.09 },
  gearTime: 7,
  chase: { dist: 52, height: 11 },
  cockpitEye: [-0.55, 0.62, -16.55],
  sound: { type: 'jet' },
  model: {
    fuselage: {
      segments: 40,
      // [z, half-height, half-width, centre y]
      stations: [
        [-19.6, 0.0, 0.0, -0.42], [-19.45, 0.34, 0.36, -0.40], [-19.2, 0.68, 0.7, -0.36],
        [-18.8, 1.02, 1.04, -0.3], [-18.2, 1.36, 1.38, -0.22], [-17.4, 1.64, 1.64, -0.13],
        [-16.4, 1.84, 1.84, -0.06], [-15.3, 1.95, 1.95, -0.02], [-14.0, 2.0, 2.0, 0],
        [-11, 2.0, 2.0, 0], [-8, 2.0, 2.0, 0], [-5, 2.0, 2.0, 0], [-2, 2.0, 2.0, 0],
        [1, 2.0, 2.0, 0], [4, 2.0, 2.0, 0], [6.5, 2.0, 2.0, 0], [8.5, 1.98, 1.98, 0.03],
        [10.5, 1.88, 1.86, 0.14], [12.5, 1.68, 1.64, 0.32], [14.5, 1.42, 1.36, 0.52],
        [16.5, 1.12, 1.04, 0.74], [18.5, 0.78, 0.7, 0.96], [19.9, 0.48, 0.42, 1.1],
        [20.6, 0.24, 0.22, 1.16], [20.9, 0.0, 0.0, 1.18],
      ],
      sections: [
        { part: 'nose', z0: -19.6, z1: -13 },
        { part: 'cabinF', z0: -13, z1: -2 },
        { part: 'center', z0: -2, z1: 6.5 },
        { part: 'cabinA', z0: 6.5, z1: 12.5 },
        { part: 'tail', z0: 12.5, z1: 20.9 },
      ],
      windows: { z0: -12.4, z1: 15.2, pitch: 0.53, y: 0.42, h: 0.36, w: 0.24 },
      doors: [-14.6, 10.8],
    },
    wings: [
      {
        side: 1, y0: -1.2, dihedral: 5.2 * D, thick: [0.15, 0.11, 0.09],
        // spanwise stations: x, leading-edge z, chord
        stations: [[1.4, -3.55, 6.9], [6.5, -1.25, 4.6], [17.0, 4.05, 1.55]],
        split: 7.4, // inner/outer part boundary (x)
        winglet: { h: 2.3, sweep: 1.6, chordTop: 0.6 },
        flaps: [[2.2, 6.4, 0.72], [7.6, 11.6, 0.74]],
        ailerons: [[11.8, 15.6, 0.72]],
        spoilers: [[3.2, 6.3], [7.8, 11.3]],
      },
    ],
    hstab: { y0: 0.95, dihedral: 6 * D, stations: [[0.3, 15.0, 3.7], [6.3, 18.0, 1.45]], elevFrac: 0.68, thick: 0.1 },
    vfin: { stations: [[1.45, 13.4, 5.6], [8.2, 18.95, 2.0]], rudFrac: 0.66, thick: 0.1 },
    engines: [
      { part: 'engL', kind: 'turbofan', pos: [-5.9, -2.05, -3.75], r: 1.07, len: 4.3, pylon: true },
      { part: 'engR', kind: 'turbofan', pos: [5.9, -2.05, -3.75], r: 1.07, len: 4.3, pylon: true },
    ],
  },
  parts: [
    { id: 'center', parent: null, mass: 17000, c: [0, -0.4, 1], health: 260, crush: 3.5, fragility: 0.9 },
    { id: 'cabinF', parent: 'center', mass: 6500, c: [0, 0, -7.5], health: 160, crush: 3.0, fragility: 1.0 },
    { id: 'nose', parent: 'cabinF', mass: 2600, c: [0, -0.2, -16.5], health: 90, crush: 2.5, fragility: 1.2 },
    { id: 'cabinA', parent: 'center', mass: 5200, c: [0, 0.1, 9.5], health: 150, crush: 3.0, fragility: 1.0 },
    { id: 'tail', parent: 'cabinA', mass: 2300, c: [0, 0.7, 16.5], health: 110, crush: 3.0, fragility: 1.0 },
    { id: 'vfin', parent: 'tail', mass: 900, c: [0, 4.5, 17], health: 70, crush: 2, fragility: 1.5 },
    { id: 'hstabL', parent: 'tail', mass: 550, c: [-3, 1.1, 17], health: 55, crush: 2, fragility: 1.6 },
    { id: 'hstabR', parent: 'tail', mass: 550, c: [3, 1.1, 17], health: 55, crush: 2, fragility: 1.6 },
    { id: 'wingLI', parent: 'center', mass: 4200, c: [-4.4, -0.85, -0.4], health: 140, crush: 3, fragility: 1.0, fuel: 0.6 },
    { id: 'wingRI', parent: 'center', mass: 4200, c: [4.4, -0.85, -0.4], health: 140, crush: 3, fragility: 1.0, fuel: 0.6 },
    { id: 'wingLO', parent: 'wingLI', mass: 1900, c: [-12, -0.15, 2.4], health: 80, crush: 2.2, fragility: 1.4, fuel: 0.4 },
    { id: 'wingRO', parent: 'wingRI', mass: 1900, c: [12, -0.15, 2.4], health: 80, crush: 2.2, fragility: 1.4, fuel: 0.4 },
    { id: 'engL', parent: 'wingLI', mass: 2400, c: [-5.9, -2.05, -3.75], health: 70, crush: 2.5, fragility: 1.3 },
    { id: 'engR', parent: 'wingRI', mass: 2400, c: [5.9, -2.05, -3.75], health: 70, crush: 2.5, fragility: 1.3 },
    { id: 'gearN', parent: 'cabinF', mass: 250, c: [0, -2.6, -14.5], health: 40, crush: 7, fragility: 0.8, gear: true },
    { id: 'gearL', parent: 'wingLI', mass: 900, c: [-3.6, -2.6, 1.6], health: 60, crush: 7, fragility: 0.8, gear: true },
    { id: 'gearR', parent: 'wingRI', mass: 900, c: [3.6, -2.6, 1.6], health: 60, crush: 7, fragility: 0.8, gear: true },
  ],
  surfaces: [
    { id: 'wLI', part: 'wingLI', pos: [-4.4, -0.72, -0.82], span: [Math.cos(5.2 * D), -Math.sin(5.2 * D), 0], area: 40, cla: 5.0, cl0: 0.28, stall: 15 * D, cd0: 0.0068, k: 0.044, cm0: -0.05, chord: 5.5, ge: true, wing: true,
      ctl: [{ ch: 'flaps', g: 0.24, st: 0.26, cd: 0.07, cm: -0.09 }, { ch: 'spoiler', cl: 0.55, cd: 0.08 }, { ch: 'aileron', g: 0.025 }] },
    { id: 'wRI', part: 'wingRI', pos: [4.4, -0.72, -0.82], span: [Math.cos(5.2 * D), Math.sin(5.2 * D), 0], area: 40, cla: 5.0, cl0: 0.28, stall: 15 * D, cd0: 0.0068, k: 0.044, cm0: -0.05, chord: 5.5, ge: true, wing: true,
      ctl: [{ ch: 'flaps', g: 0.24, st: 0.26, cd: 0.07, cm: -0.09 }, { ch: 'spoiler', cl: 0.55, cd: 0.08 }, { ch: 'aileron', g: -0.025 }] },
    { id: 'wLO', part: 'wingLO', pos: [-12.2, -0.03, 2.38], span: [Math.cos(5.2 * D), -Math.sin(5.2 * D), 0], area: 25, cla: 4.6, cl0: 0.18, stall: 16 * D, cd0: 0.0072, k: 0.046, cm0: -0.04, chord: 3.0, ge: true, wing: true,
      ctl: [{ ch: 'flaps', g: 0.12, st: 0.2, cd: 0.04, cm: -0.05 }, { ch: 'spoiler', cl: 0.4, cd: 0.05 }, { ch: 'aileron', g: 0.13, cd: 0.01 }] },
    { id: 'wRO', part: 'wingRO', pos: [12.2, -0.03, 2.38], span: [Math.cos(5.2 * D), Math.sin(5.2 * D), 0], area: 25, cla: 4.6, cl0: 0.18, stall: 16 * D, cd0: 0.0072, k: 0.046, cm0: -0.04, chord: 3.0, ge: true, wing: true,
      ctl: [{ ch: 'flaps', g: 0.12, st: 0.2, cd: 0.04, cm: -0.05 }, { ch: 'spoiler', cl: 0.4, cd: 0.05 }, { ch: 'aileron', g: -0.13, cd: 0.01 }] },
    { id: 'hL', part: 'hstabL', pos: [-3.1, 1.25, 17.1], span: [1, 0, 0], area: 15.5, cla: 3.6, cl0: -0.05, stall: 17 * D, cd0: 0.008, k: 0.07, chord: 2.5, tail: true,
      ctl: [{ ch: 'elevator', g: -0.24, cd: 0.01 }] },
    { id: 'hR', part: 'hstabR', pos: [3.1, 1.25, 17.1], span: [1, 0, 0], area: 15.5, cla: 3.6, cl0: -0.05, stall: 17 * D, cd0: 0.008, k: 0.07, chord: 2.5, tail: true,
      ctl: [{ ch: 'elevator', g: -0.24, cd: 0.01 }] },
    { id: 'v', part: 'vfin', pos: [0, 4.8, 17.2], span: [0, 1, 0], area: 22.5, cla: 3.0, cl0: 0, stall: 18 * D, cd0: 0.008, k: 0.08, chord: 3.5,
      ctl: [{ ch: 'rudder', g: 0.3, cd: 0.01 }] },
  ],
  // fuselage drag areas (m^2 equivalent CdA) along body axes
  bodyDrag: { fwd: 1.6, side: 55, vert: 70, part: 'center' },
  engines: [
    { id: 'L', part: 'engL', pos: [-5.9, -2.05, -3.75], type: 'jet', maxThrust: 120000, idle: 0.22, spool: 0.32, fuelFlow: 1.1 },
    { id: 'R', part: 'engR', pos: [5.9, -2.05, -3.75], type: 'jet', maxThrust: 120000, idle: 0.22, spool: 0.32, fuelFlow: 1.1 },
  ],
  gears: [
    { id: 'N', part: 'gearN', attach: [0, -1.3, -14.5], ext: 2.15, travel: 0.42, r: 0.42, k: 4.2e5, c: 6.5e4, steer: 70 * D, brake: false, maxSink: 3.6, width: 0.32, twin: 0.42 },
    { id: 'L', part: 'gearL', attach: [-3.6, -1.3, 1.6], ext: 1.95, travel: 0.48, r: 0.62, k: 1.25e6, c: 1.6e5, steer: 0, brake: true, maxSink: 3.8, width: 0.42, twin: 0.55 },
    { id: 'R', part: 'gearR', attach: [3.6, -1.3, 1.6], ext: 1.95, travel: 0.48, r: 0.62, k: 1.25e6, c: 1.6e5, steer: 0, brake: true, maxSink: 3.8, width: 0.42, twin: 0.55 },
  ],
};

// ---------------------------------------------------------------- K-1
const K1 = {
  id: 'k1',
  name: 'Kestrel K-1',
  role: 'Single-engine light trainer',
  blurb: '1.05 t, 160 hp piston, fixed gear. Light, agile, easy to stall and spin.',
  livery: { base: '#f7f7f2', stripe: '#c2361f', accent: '#1d2a3a', tail: '#c2361f', name: 'KESTREL', reg: 'K-ARLO' },
  fuel: 110,
  maxFuel: 150,
  inertia: [1400, 2050, 1150],
  vspeeds: { vs0: 47, vr: 58, vref: 63, vmo: 165, vfe: [165, 110, 95, 85] },
  maxBank: 60,
  limits: { pos: 5.7, neg: -2.3 },
  fbw: { maxP: 1.2, maxQ: 0.45, qRef: 700, alphaProt: 14 * D, kp: 1.6, ki: 1.4, rollKp: 1.2 },
  flaps: { detents: [0, 0.33, 0.66, 1], labels: ['UP', '10', '20', '30'], rate: 0.25 },
  gearTime: 0,
  fixedGear: true,
  chase: { dist: 15, height: 3.6 },
  cockpitEye: [-0.28, 0.5, -0.55],
  sound: { type: 'prop' },
  model: {
    fuselage: {
      segments: 28,
      stations: [
        [-4.05, 0.0, 0.0, 0.02], [-3.95, 0.16, 0.16, 0.02], [-3.75, 0.3, 0.3, 0.0], [-3.5, 0.44, 0.42, -0.02],
        [-3.0, 0.55, 0.48, 0.0], [-2.2, 0.62, 0.53, 0.02], [-1.4, 0.68, 0.58, 0.08], [-0.5, 0.72, 0.6, 0.12],
        [0.4, 0.68, 0.58, 0.12], [1.2, 0.58, 0.5, 0.15], [2.2, 0.44, 0.38, 0.18], [3.2, 0.32, 0.26, 0.21],
        [4.2, 0.2, 0.16, 0.24], [4.75, 0.12, 0.1, 0.26], [4.95, 0.0, 0.0, 0.26],
      ],
      sections: [
        { part: 'nose', z0: -4.05, z1: -1.4 },
        { part: 'center', z0: -1.4, z1: 1.2 },
        { part: 'tail', z0: 1.2, z1: 4.95 },
      ],
      windows: null,
      canopy: { z0: -1.55, z1: 0.6, y: 0.42, w: 0.5, h: 0.42 },
      doors: [],
    },
    wings: [
      {
        side: 1, y0: -0.48, dihedral: 6 * D, thick: [0.15, 0.13, 0.11],
        stations: [[0.45, -0.45, 1.6], [2.6, -0.45, 1.6], [5.2, -0.3, 1.1]],
        split: 2.6,
        winglet: null,
        flaps: [[0.6, 2.5, 0.74]],
        ailerons: [[2.8, 4.9, 0.72]],
        spoilers: [],
      },
    ],
    hstab: { y0: 0.24, dihedral: 0, stations: [[0.12, 3.55, 1.05], [1.75, 3.95, 0.7]], elevFrac: 0.6, thick: 0.1 },
    vfin: { stations: [[0.3, 3.3, 1.5], [1.55, 4.1, 0.8]], rudFrac: 0.6, thick: 0.1 },
    engines: [{ part: 'nose', kind: 'prop', pos: [0, 0.02, -4.1], r: 0.95 }],
  },
  parts: [
    { id: 'center', parent: null, mass: 520, c: [0, 0.0, -0.3], health: 120, crush: 3.0, fragility: 1.0 },
    { id: 'nose', parent: 'center', mass: 230, c: [0, 0.0, -2.8], health: 70, crush: 2.5, fragility: 1.1 },
    { id: 'tail', parent: 'center', mass: 45, c: [0, 0.18, 2.8], health: 45, crush: 2, fragility: 1.3 },
    { id: 'vfin', parent: 'tail', mass: 8, c: [0, 0.9, 3.9], health: 20, crush: 1.5, fragility: 1.8 },
    { id: 'hstabL', parent: 'tail', mass: 7, c: [-0.9, 0.24, 3.85], health: 20, crush: 1.5, fragility: 1.8 },
    { id: 'hstabR', parent: 'tail', mass: 7, c: [0.9, 0.24, 3.85], health: 20, crush: 1.5, fragility: 1.8 },
    { id: 'wingLI', parent: 'center', mass: 40, c: [-1.5, -0.38, 0.35], health: 50, crush: 2.5, fragility: 1.1, fuel: 0.5 },
    { id: 'wingRI', parent: 'center', mass: 40, c: [1.5, -0.38, 0.35], health: 50, crush: 2.5, fragility: 1.1, fuel: 0.5 },
    { id: 'wingLO', parent: 'wingLI', mass: 22, c: [-3.9, -0.12, 0.25], health: 35, crush: 2, fragility: 1.4 },
    { id: 'wingRO', parent: 'wingRI', mass: 22, c: [3.9, -0.12, 0.25], health: 35, crush: 2, fragility: 1.4 },
    { id: 'gearN', parent: 'nose', mass: 12, c: [0, -0.9, -2.6], health: 22, crush: 4.5, fragility: 0.9, gear: true },
    { id: 'gearL', parent: 'center', mass: 15, c: [-1.15, -0.85, 0.45], health: 25, crush: 4.5, fragility: 0.9, gear: true },
    { id: 'gearR', parent: 'center', mass: 15, c: [1.15, -0.85, 0.45], health: 25, crush: 4.5, fragility: 0.9, gear: true },
  ],
  surfaces: [
    { id: 'wLI', part: 'wingLI', pos: [-1.5, -0.37, -0.05], span: [Math.cos(6 * D), -Math.sin(6 * D), 0], area: 4.4, cla: 4.8, cl0: 0.3, stall: 16 * D, cd0: 0.009, k: 0.055, cm0: -0.05, chord: 1.6, ge: true, wing: true,
      ctl: [{ ch: 'flaps', g: 0.17, st: 0.1, cd: 0.06, cm: -0.06 }, { ch: 'aileron', g: 0.02 }] },
    { id: 'wRI', part: 'wingRI', pos: [1.5, -0.37, -0.05], span: [Math.cos(6 * D), Math.sin(6 * D), 0], area: 4.4, cla: 4.8, cl0: 0.3, stall: 16 * D, cd0: 0.009, k: 0.055, cm0: -0.05, chord: 1.6, ge: true, wing: true,
      ctl: [{ ch: 'flaps', g: 0.17, st: 0.1, cd: 0.06, cm: -0.06 }, { ch: 'aileron', g: -0.02 }] },
    { id: 'wLO', part: 'wingLO', pos: [-3.9, -0.1, -0.07], span: [Math.cos(6 * D), -Math.sin(6 * D), 0], area: 3.4, cla: 4.5, cl0: 0.24, stall: 16.5 * D, cd0: 0.009, k: 0.058, cm0: -0.04, chord: 1.3, ge: true, wing: true,
      ctl: [{ ch: 'aileron', g: 0.2, cd: 0.01 }] },
    { id: 'wRO', part: 'wingRO', pos: [3.9, -0.1, -0.07], span: [Math.cos(6 * D), Math.sin(6 * D), 0], area: 3.4, cla: 4.5, cl0: 0.24, stall: 16.5 * D, cd0: 0.009, k: 0.058, cm0: -0.04, chord: 1.3, ge: true, wing: true,
      ctl: [{ ch: 'aileron', g: -0.2, cd: 0.01 }] },
    { id: 'hL', part: 'hstabL', pos: [-0.9, 0.24, 3.95], span: [1, 0, 0], area: 1.25, cla: 3.8, cl0: -0.04, stall: 18 * D, cd0: 0.01, k: 0.08, chord: 0.88, tail: true,
      ctl: [{ ch: 'elevator', g: -0.32, cd: 0.01 }] },
    { id: 'hR', part: 'hstabR', pos: [0.9, 0.24, 3.95], span: [1, 0, 0], area: 1.25, cla: 3.8, cl0: -0.04, stall: 18 * D, cd0: 0.01, k: 0.08, chord: 0.88, tail: true,
      ctl: [{ ch: 'elevator', g: -0.32, cd: 0.01 }] },
    { id: 'v', part: 'vfin', pos: [0, 0.95, 4.0], span: [0, 1, 0], area: 1.35, cla: 3.2, cl0: 0, stall: 20 * D, cd0: 0.01, k: 0.09, chord: 1.1,
      ctl: [{ ch: 'rudder', g: 0.34, cd: 0.01 }] },
  ],
  bodyDrag: { fwd: 0.38, side: 5.5, vert: 6.5, part: 'center' },
  engines: [
    { id: 'P', part: 'nose', pos: [0, 0.02, -4.0], type: 'prop', power: 120000, staticThrust: 3300, idle: 0.18, spool: 2.5, fuelFlow: 0.012, torque: 0.06 },
  ],
  gears: [
    { id: 'N', part: 'gearN', attach: [0, -0.5, -2.6], ext: 0.55, travel: 0.16, r: 0.19, k: 4.0e4, c: 2.4e3, steer: 30 * D, brake: false, maxSink: 3.2, width: 0.12 },
    { id: 'L', part: 'gearL', attach: [-1.15, -0.55, 0.45], ext: 0.45, travel: 0.14, r: 0.22, k: 6.5e4, c: 3.8e3, steer: 0, brake: true, maxSink: 3.4, width: 0.14 },
    { id: 'R', part: 'gearR', attach: [1.15, -0.55, 0.45], ext: 0.45, travel: 0.14, r: 0.22, k: 6.5e4, c: 3.8e3, steer: 0, brake: true, maxSink: 3.4, width: 0.14 },
  ],
};

export const AIRCRAFT = { mj200: MJ200, k1: K1 };
export const AIRCRAFT_LIST = [MJ200, K1];

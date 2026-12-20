// Aircraft registry. Every aircraft is plain data: geometry for the procedural
// model builder, aerodynamic surfaces, engines, gear, structural parts.
// Body frame: +X right wing, +Y up, -Z forward (nose). Origin = centre of gravity.
// All aircraft are fictional.

const D = Math.PI / 180;

// ---------------------------------------------------------------- MJ-200
const MJ200 = {
  id: 'mj200',
  pax: 180, crew: 6,
  big: true, scale: 1, size: 40,
  spawn: { toFlaps: 1, finalThrottle: 0.5, patternSpeed: 95, patternThrottle: 0.55, cruiseSpeed: 125, cruiseThrottle: 0.58 },
  name: 'Meridian MJ-200',
  role: 'Twin-jet narrowbody airliner',
  blurb: '64 t, two high-bypass turbofans, fly-by-wire. Heavy, stable, slow to respond.',
  livery: { base: '#f4f5f7', stripe: '#0f4c81', accent: '#e0a526', tail: '#0f4c81', name: 'BrunoAir', logo: 'B', reg: 'MV-2026' },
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
      windscreen: { z: [-18.05, -16.2], y: [0.45, 1.15] },
      doors: [-14.6, 10.8],
    },
    fairings: [{ part: 'center', c: [0, -1.5, -0.3], r: [1.75, 0.8, 5.6], mat: 'belly' }],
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
      { part: 'engL', kind: 'turbofan', pos: [-5.9, -2.05, -3.75], r: 1.07, len: 4.3, pylon: true, pylonH: 1.3 },
      { part: 'engR', kind: 'turbofan', pos: [5.9, -2.05, -3.75], r: 1.07, len: 4.3, pylon: true, pylonH: 1.3 },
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
  pax: 1, crew: 1,
  big: false, scale: 0.28, size: 11,
  spawn: { toFlaps: 0, finalThrottle: 0.42, patternSpeed: 48, patternThrottle: 0.6, cruiseSpeed: 52, cruiseThrottle: 0.65 },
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

// ---------------------------------------------------------------- shared helpers
// Fuselage stations from a normalised airliner profile: [z, half-height, half-width, centre y]
function tube(z0, z1, a, b, noseLen, tailLen, tailRise, noseDrop = 0.21, noseShape = null) {
  const nose = noseShape ? noseShape.prof : [[0, 0], [0.027, 0.17], [0.071, 0.34], [0.143, 0.51], [0.25, 0.68], [0.393, 0.82], [0.571, 0.92], [0.768, 0.975], [1, 1]];
  const tail = [[0, 1, 0], [0.139, 0.99, 0.025], [0.278, 0.94, 0.12], [0.417, 0.84, 0.27], [0.556, 0.71, 0.44], [0.694, 0.56, 0.62], [0.833, 0.39, 0.8], [0.93, 0.24, 0.93], [0.979, 0.12, 0.98], [1, 0, 1]];
  const st = [];
  if (noseShape) {
    // blunt "dolphin" nose: the chin stays full almost to the tip while the
    // crown slopes down in one long curve from the cabin roof
    for (const [t, r] of nose) {
      const rv = r, rw = Math.pow(r, noseShape.wExp || 1);
      st.push([z0 + t * noseLen, a * rv, b * rw, -a * noseShape.drop * (1 - rv)]);
    }
  } else for (const [t, r] of nose) st.push([z0 + t * noseLen, a * r, b * r, -a * noseDrop * (1 - t) * (1 - t)]);
  const zs = z0 + noseLen, ze = z1 - tailLen;
  for (let z = zs + 3; z < ze - 1; z += 3) st.push([z, a, b, 0]);
  for (const [t, r, y] of tail) st.push([ze + t * tailLen, a * r, b * r * (t > 0.5 ? 0.95 : 1), y * tailRise]);
  return st;
}
const D2 = Math.PI / 180;
const span = (dh, side) => [Math.cos(dh * D2), side * Math.sin(dh * D2), 0];
// four wing surfaces (inner/outer, left/right) with flaps, slats, spoilers and ailerons
function wingSurf(o) {
  const out = [];
  for (const [side, S] of [[-1, 'L'], [1, 'R']]) {
    out.push({ id: 'w' + S + 'I', part: 'wing' + S + 'I', pos: [side * o.ix, o.iy, o.iz], span: span(o.dh, side > 0 ? 1 : -1), area: o.ia, cla: o.cla || 5.0, cl0: o.cl0 ?? 0.28, stall: (o.stall || 15) * D2, cd0: 0.0068, k: o.k || 0.044, cm0: -0.05, chord: o.ic, ge: true, wing: true,
      ctl: [{ ch: 'flaps', g: o.fg ?? 0.24, st: o.fst ?? 0.26, cd: 0.07, cm: -0.09 }, { ch: 'spoiler', cl: 0.55, cd: 0.08 }, { ch: 'aileron', g: -side * 0.025 }] });
    out.push({ id: 'w' + S + 'O', part: 'wing' + S + 'O', pos: [side * o.ox, o.oy, o.oz], span: span(o.dh, side > 0 ? 1 : -1), area: o.oa, cla: (o.cla || 5.0) - 0.4, cl0: (o.cl0 ?? 0.28) - 0.1, stall: ((o.stall || 15) + 1) * D2, cd0: 0.0072, k: (o.k || 0.044) + 0.002, cm0: -0.04, chord: o.oc, ge: true, wing: true,
      ctl: [{ ch: 'flaps', g: o.ofg ?? 0.12, st: o.ofst ?? 0.2, cd: 0.04, cm: -0.05 }, { ch: 'spoiler', cl: 0.4, cd: 0.05 }, { ch: 'aileron', g: -side * (o.ag || 0.13), cd: 0.01 }] });
  }
  return out;
}
function tailSurf(o) {
  return [
    { id: 'hL', part: 'hstabL', pos: [-o.hx, o.hy, o.hz], span: [1, 0, 0], area: o.ha, cla: 3.6, cl0: o.hcl0 ?? -0.05, stall: 17 * D2, cd0: 0.008, k: 0.07, chord: o.hc, tail: true, ctl: [{ ch: 'elevator', g: o.eg ?? -0.24, cd: 0.01 }] },
    { id: 'hR', part: 'hstabR', pos: [o.hx, o.hy, o.hz], span: [1, 0, 0], area: o.ha, cla: 3.6, cl0: o.hcl0 ?? -0.05, stall: 17 * D2, cd0: 0.008, k: 0.07, chord: o.hc, tail: true, ctl: [{ ch: 'elevator', g: o.eg ?? -0.24, cd: 0.01 }] },
    { id: 'v', part: 'vfin', pos: [0, o.vy, o.vz], span: [0, 1, 0], area: o.va, cla: 3.0, cl0: 0, stall: 18 * D2, cd0: 0.008, k: 0.08, chord: o.vc, ctl: [{ ch: 'rudder', g: o.rg ?? 0.3, cd: 0.01 }] },
  ];
}

// ---------------------------------------------------------------- MJ-900 Atlas
// Fictional double-deck, four-engine very large airliner (superjumbo class).
const MJ900 = {
  id: 'mj900',
  pax: 520, crew: 22,
  big: true, scale: 1.9, size: 75,
  spawn: { toFlaps: 1, finalThrottle: 0.5, patternSpeed: 100, patternThrottle: 0.55, cruiseSpeed: 135, cruiseThrottle: 0.55 },
  name: 'Meridian MJ-900 Atlas',
  role: 'Double-deck four-engine superjumbo',
  blurb: '420 t, four turbofans, two full passenger decks, 80 m span. Enormous inertia; plan everything early.',
  livery: { base: '#f4f5f7', stripe: '#0f4c81', accent: '#e0a526', tail: '#0f4c81', name: 'BrunoAir', logo: 'B', reg: 'MV-9001' },
  fuel: 100000, maxFuel: 250000,
  inertia: [4.8e7, 8.8e7, 4.3e7],
  vspeeds: { vs0: 118, vr: 150, vref: 140, vmo: 340, vfe: [340, 263, 222, 196, 182] },
  maxBank: 67,
  limits: { pos: 3.75, neg: -1.5 },
  fbw: { maxP: 0.17, maxQ: 0.08, qRef: 3000, alphaProt: 13 * D2, kp: 3.2, ki: 2.2, rollKp: 2.6 },
  flaps: { detents: [0, 0.25, 0.5, 0.75, 1], labels: ['UP', '1', '2', '3', 'FULL'], rate: 0.07 },
  gearTime: 10,
  chase: { dist: 100, height: 20 },
  cockpitEye: [-0.6, 0.45, -34.3],
  sound: { type: 'jet' },
  model: {
    fuselage: {
      segments: 44,
      stations: tube(-36.4, 36.8, 4.2, 3.57, 10.5, 25, 2.6, 0, {
        prof: [[0, 0], [0.012, 0.2], [0.035, 0.36], [0.075, 0.5], [0.13, 0.62], [0.2, 0.72], [0.29, 0.81], [0.4, 0.88], [0.53, 0.935], [0.68, 0.97], [0.84, 0.99], [1, 1]],
        drop: 0.42, wExp: 0.8,
      }),
      sections: [
        { part: 'nose', z0: -36.4, z1: -27 }, { part: 'cabinF', z0: -27, z1: -10 }, { part: 'center', z0: -10, z1: 8 },
        { part: 'cabinA', z0: 8, z1: 22 }, { part: 'tail', z0: 22, z1: 36.8 },
      ],
      windows: { z0: -26, z1: 24, pitch: 0.55, y: -1.0, rows: [-1.0, 2.15], h: 0.4, w: 0.26 },
      windscreen: { z: [-34.6, -32.2], y: [0.1, 1.15] },
      windscreenStyle: 'narrow',
      doors: [-26.2, -14, 1.5, 16],
      doorDecks: [-2.3, 0.95],
    },
    fairings: [{ part: 'center', c: [0, -2.85, -1.8], r: [3.05, 1.45, 13.5], mat: 'belly' }],
    wings: [{
      side: 1, y0: -2.6, dihedral: 5.6 * D2, thick: [0.14, 0.105, 0.085],
      stations: [[2.4, -11.2, 18.2], [15.0, -3.0, 10.5], [39.9, 13.7, 4.0]],
      split: 15.0,
      winglet: { h: 3.2, sweep: 2.2, chordTop: 1.0 },
      flaps: [[4.0, 14.5, 0.75], [15.5, 30, 0.76]],
      ailerons: [[31, 38, 0.74]],
      spoilers: [[5.0, 14.0], [16.0, 29.0]],
    }],
    hstab: { y0: 2.6, dihedral: 7 * D2, stations: [[0.5, 24.5, 10.5], [15.2, 31.5, 3.2]], elevFrac: 0.7, thick: 0.1 },
    vfin: { stations: [[4.0, 21.0, 13.0], [18.2, 31.0, 4.5]], rudFrac: 0.68, thick: 0.1 },
    engines: [
      { part: 'engL2', kind: 'turbofan', pos: [-25.7, -2.6, 0.5], r: 1.55, len: 6.6, pylonH: 1.2 },
      { part: 'engL1', kind: 'turbofan', pos: [-15.0, -3.8, -7.0], r: 1.55, len: 6.6, pylonH: 1.6 },
      { part: 'engR1', kind: 'turbofan', pos: [15.0, -3.8, -7.0], r: 1.55, len: 6.6, pylonH: 1.6 },
      { part: 'engR2', kind: 'turbofan', pos: [25.7, -2.6, 0.5], r: 1.55, len: 6.6, pylonH: 1.2 },
    ],
  },
  parts: [
    { id: 'center', parent: null, mass: 100000, c: [0, -0.5, 0], health: 700, crush: 3.5, fragility: 0.9 },
    { id: 'cabinF', parent: 'center', mass: 28000, c: [0, 0, -18], health: 380, crush: 3.0, fragility: 1.0 },
    { id: 'nose', parent: 'cabinF', mass: 9000, c: [0, -0.2, -32], health: 200, crush: 2.5, fragility: 1.2 },
    { id: 'cabinA', parent: 'center', mass: 24000, c: [0, 0.2, 15], health: 330, crush: 3.0, fragility: 1.0 },
    { id: 'tail', parent: 'cabinA', mass: 10000, c: [0, 1.4, 29], health: 220, crush: 3.0, fragility: 1.0 },
    { id: 'vfin', parent: 'tail', mass: 5000, c: [0, 11, 28], health: 150, crush: 2, fragility: 1.4 },
    { id: 'hstabL', parent: 'tail', mass: 4000, c: [-7.5, 3.2, 29.5], health: 120, crush: 2, fragility: 1.5 },
    { id: 'hstabR', parent: 'tail', mass: 4000, c: [7.5, 3.2, 29.5], health: 120, crush: 2, fragility: 1.5 },
    { id: 'wingLI', parent: 'center', mass: 30000, c: [-9, -1.9, -3.4], health: 320, crush: 3, fragility: 1.0, fuel: 0.6 },
    { id: 'wingRI', parent: 'center', mass: 30000, c: [9, -1.9, -3.4], health: 320, crush: 3, fragility: 1.0, fuel: 0.6 },
    { id: 'wingLO', parent: 'wingLI', mass: 14000, c: [-27, -0.1, 6.9], health: 190, crush: 2.2, fragility: 1.3, fuel: 0.4 },
    { id: 'wingRO', parent: 'wingRI', mass: 14000, c: [27, -0.1, 6.9], health: 190, crush: 2.2, fragility: 1.3, fuel: 0.4 },
    { id: 'engL1', parent: 'wingLI', mass: 6500, c: [-15, -3.8, -7], health: 130, crush: 2.5, fragility: 1.3 },
    { id: 'engR1', parent: 'wingRI', mass: 6500, c: [15, -3.8, -7], health: 130, crush: 2.5, fragility: 1.3 },
    { id: 'engL2', parent: 'wingLO', mass: 6500, c: [-25.7, -2.6, 0.5], health: 130, crush: 2.5, fragility: 1.3 },
    { id: 'engR2', parent: 'wingRO', mass: 6500, c: [25.7, -2.6, 0.5], health: 130, crush: 2.5, fragility: 1.3 },
    { id: 'gearN', parent: 'cabinF', mass: 2000, c: [0, -5, -29], health: 80, crush: 7, fragility: 0.8, gear: true },
    { id: 'gearWL', parent: 'wingLI', mass: 4000, c: [-6, -5, 2], health: 110, crush: 7, fragility: 0.8, gear: true },
    { id: 'gearWR', parent: 'wingRI', mass: 4000, c: [6, -5, 2], health: 110, crush: 7, fragility: 0.8, gear: true },
    { id: 'gearBL', parent: 'center', mass: 5000, c: [-2.1, -5, 5.5], health: 120, crush: 7, fragility: 0.8, gear: true },
    { id: 'gearBR', parent: 'center', mass: 5000, c: [2.1, -5, 5.5], health: 120, crush: 7, fragility: 0.8, gear: true },
  ],
  surfaces: [
    ...wingSurf({ ix: 9, iy: -2.0, iz: -3.4, ia: 230, ic: 14.1, ox: 27, oy: -0.1, oz: 6.86, oa: 192, oc: 7.3, dh: 5.6 }),
    ...tailSurf({ hx: 7.8, hy: 3.5, hz: 29.7, ha: 102, hc: 6.9, vy: 11.1, vz: 28.2, va: 123, vc: 8.75 }),
  ],
  bodyDrag: { fwd: 4.0, side: 230, vert: 300, part: 'center' },
  engines: [
    { id: 'L1', part: 'engL2', pos: [-25.7, -2.6, 0.5], type: 'jet', maxThrust: 310000, idle: 0.22, spool: 0.26, fuelFlow: 3.0 },
    { id: 'L2', part: 'engL1', pos: [-15.0, -3.8, -7.0], type: 'jet', maxThrust: 310000, idle: 0.22, spool: 0.26, fuelFlow: 3.0 },
    { id: 'R1', part: 'engR1', pos: [15.0, -3.8, -7.0], type: 'jet', maxThrust: 310000, idle: 0.22, spool: 0.26, fuelFlow: 3.0 },
    { id: 'R2', part: 'engR2', pos: [25.7, -2.6, 0.5], type: 'jet', maxThrust: 310000, idle: 0.22, spool: 0.26, fuelFlow: 3.0 },
  ],
  gears: [
    { id: 'N', part: 'gearN', attach: [0, -3.4, -29], ext: 2.55, travel: 0.5, r: 0.65, k: 7.0e5, c: 1.1e5, steer: 70 * D2, brake: false, maxSink: 3.6, width: 0.45, twin: 0.55 },
    { id: 'WL', part: 'gearWL', attach: [-6.0, -3.05, 2.0], ext: 2.85, travel: 0.55, r: 0.7, k: 3.4e6, c: 4.8e5, steer: 0, brake: true, maxSink: 3.8, width: 0.5, twin: 1.2, rows: 2 },
    { id: 'WR', part: 'gearWR', attach: [6.0, -3.05, 2.0], ext: 2.85, travel: 0.55, r: 0.7, k: 3.4e6, c: 4.8e5, steer: 0, brake: true, maxSink: 3.8, width: 0.5, twin: 1.2, rows: 2 },
    { id: 'BL', part: 'gearBL', attach: [-2.1, -3.4, 5.5], ext: 2.5, travel: 0.55, r: 0.7, k: 3.4e6, c: 4.8e5, steer: 0, brake: true, maxSink: 3.8, width: 0.5, twin: 1.2, rows: 3 },
    { id: 'BR', part: 'gearBR', attach: [2.1, -3.4, 5.5], ext: 2.5, travel: 0.55, r: 0.7, k: 3.4e6, c: 4.8e5, steer: 0, brake: true, maxSink: 3.8, width: 0.5, twin: 1.2, rows: 3 },
  ],
};

// ---------------------------------------------------------------- MJ-350
// Fictional long-haul widebody twin.
const MJ350 = {
  id: 'mj350',
  pax: 330, crew: 12,
  big: true, scale: 1.6, size: 64,
  spawn: { toFlaps: 1, finalThrottle: 0.48, patternSpeed: 98, patternThrottle: 0.55, cruiseSpeed: 132, cruiseThrottle: 0.53 },
  name: 'Meridian MJ-350',
  role: 'Long-haul widebody twin',
  blurb: '230 t, two very large turbofans, 65 m span. Lots of thrust; an engine failure needs a big rudder input.',
  livery: { base: '#f7f7f9', stripe: '#7a1f2b', accent: '#c9a227', tail: '#7a1f2b', name: 'BrunoAir', logo: 'B', reg: 'MV-3502' },
  fuel: 45000, maxFuel: 140000,
  inertia: [2.4e7, 3.5e7, 1.2e7],
  vspeeds: { vs0: 113, vr: 150, vref: 140, vmo: 330, vfe: [330, 255, 235, 215, 185] },
  maxBank: 67,
  limits: { pos: 3.75, neg: -1.5 },
  fbw: { maxP: 0.2, maxQ: 0.09, qRef: 3000, alphaProt: 13 * D2, kp: 3.2, ki: 2.2, rollKp: 2.6 },
  flaps: { detents: [0, 0.25, 0.5, 0.75, 1], labels: ['UP', '1', '5', '20', '30'], rate: 0.08 },
  gearTime: 9,
  chase: { dist: 86, height: 17 },
  cockpitEye: [-0.6, 0.9, -29.9],
  sound: { type: 'jet' },
  model: {
    fuselage: {
      segments: 44,
      stations: tube(-33.4, 33.4, 3.05, 3.0, 7.5, 19, 1.8),
      sections: [
        { part: 'nose', z0: -33.4, z1: -25 }, { part: 'cabinF', z0: -25, z1: -8 }, { part: 'center', z0: -8, z1: 8 },
        { part: 'cabinA', z0: 8, z1: 20 }, { part: 'tail', z0: 20, z1: 33.4 },
      ],
      windows: { z0: -24, z1: 24, pitch: 0.6, y: 0.55, h: 0.48, w: 0.32 },
      windscreen: { z: [-31.5, -29.0], y: [0.55, 1.65] },
      doors: [-24.3, -10.5, 6, 22.5],
    },
    fairings: [{ part: 'center', c: [0, -2.15, -1.6], r: [2.45, 1.15, 10], mat: 'belly' }],
    wings: [{
      side: 1, y0: -1.9, dihedral: 6 * D2, thick: [0.14, 0.11, 0.09],
      stations: [[2.0, -8.3, 13.6], [11.0, -2.7, 8.0], [32.4, 10.3, 2.6]],
      split: 11.0,
      winglet: { h: 2.6, sweep: 1.8, chordTop: 0.8 },
      flaps: [[3.4, 10.6, 0.74], [11.4, 22, 0.76]],
      ailerons: [[23, 30.5, 0.73]],
      spoilers: [[4.0, 10.4], [11.8, 21.5]],
    }],
    hstab: { y0: 1.6, dihedral: 7 * D2, stations: [[0.4, 22.0, 7.0], [10.7, 27.5, 2.4]], elevFrac: 0.7, thick: 0.1 },
    vfin: { stations: [[3.0, 20.5, 8.6], [11.2, 27.5, 3.0]], rudFrac: 0.66, thick: 0.1 },
    engines: [
      { part: 'engL', kind: 'turbofan', pos: [-9.7, -2.9, -6.8], r: 1.8, len: 7.0, pylonH: 1.0 },
      { part: 'engR', kind: 'turbofan', pos: [9.7, -2.9, -6.8], r: 1.8, len: 7.0, pylonH: 1.0 },
    ],
  },
  parts: [
    { id: 'center', parent: null, mass: 60000, c: [0, -0.4, 0], health: 520, crush: 3.5, fragility: 0.9 },
    { id: 'cabinF', parent: 'center', mass: 18000, c: [0, 0, -16], health: 300, crush: 3.0, fragility: 1.0 },
    { id: 'nose', parent: 'cabinF', mass: 5000, c: [0, -0.2, -29.5], health: 170, crush: 2.5, fragility: 1.2 },
    { id: 'cabinA', parent: 'center', mass: 15000, c: [0, 0.1, 14], health: 270, crush: 3.0, fragility: 1.0 },
    { id: 'tail', parent: 'cabinA', mass: 6000, c: [0, 1, 26.5], health: 190, crush: 3.0, fragility: 1.0 },
    { id: 'vfin', parent: 'tail', mass: 2500, c: [0, 7, 25], health: 120, crush: 2, fragility: 1.4 },
    { id: 'hstabL', parent: 'tail', mass: 2000, c: [-5.3, 2.2, 25.8], health: 100, crush: 2, fragility: 1.5 },
    { id: 'hstabR', parent: 'tail', mass: 2000, c: [5.3, 2.2, 25.8], health: 100, crush: 2, fragility: 1.5 },
    { id: 'wingLI', parent: 'center', mass: 16000, c: [-6.9, -1.4, -2.6], health: 260, crush: 3, fragility: 1.0, fuel: 0.6 },
    { id: 'wingRI', parent: 'center', mass: 16000, c: [6.9, -1.4, -2.6], health: 260, crush: 3, fragility: 1.0, fuel: 0.6 },
    { id: 'wingLO', parent: 'wingLI', mass: 7000, c: [-21.7, 0.2, 5.1], health: 160, crush: 2.2, fragility: 1.3, fuel: 0.4 },
    { id: 'wingRO', parent: 'wingRI', mass: 7000, c: [21.7, 0.2, 5.1], health: 160, crush: 2.2, fragility: 1.3, fuel: 0.4 },
    { id: 'engL', parent: 'wingLI', mass: 8000, c: [-9.7, -2.9, -6.8], health: 140, crush: 2.5, fragility: 1.3 },
    { id: 'engR', parent: 'wingRI', mass: 8000, c: [9.7, -2.9, -6.8], health: 140, crush: 2.5, fragility: 1.3 },
    { id: 'gearN', parent: 'cabinF', mass: 1200, c: [0, -4, -27], health: 70, crush: 7, fragility: 0.8, gear: true },
    { id: 'gearL', parent: 'wingLI', mass: 6000, c: [-5.5, -4, 1.8], health: 110, crush: 7, fragility: 0.8, gear: true },
    { id: 'gearR', parent: 'wingRI', mass: 6000, c: [5.5, -4, 1.8], health: 110, crush: 7, fragility: 0.8, gear: true },
  ],
  surfaces: [
    ...wingSurf({ ix: 6.9, iy: -1.35, iz: -2.6, ia: 122, ic: 10.5, ox: 21.7, oy: 0.4, oz: 5.1, oa: 100, oc: 5.3, dh: 6 }),
    ...tailSurf({ hx: 5.5, hy: 2.2, hz: 25.9, ha: 48, hc: 4.7, vy: 7.1, vz: 25.45, va: 53, vc: 5.8 }),
  ],
  bodyDrag: { fwd: 2.9, side: 170, vert: 220, part: 'center' },
  engines: [
    { id: 'L', part: 'engL', pos: [-9.7, -2.9, -6.8], type: 'jet', maxThrust: 400000, idle: 0.22, spool: 0.26, fuelFlow: 3.4 },
    { id: 'R', part: 'engR', pos: [9.7, -2.9, -6.8], type: 'jet', maxThrust: 400000, idle: 0.22, spool: 0.26, fuelFlow: 3.4 },
  ],
  gears: [
    { id: 'N', part: 'gearN', attach: [0, -2.4, -27], ext: 2.3, travel: 0.48, r: 0.6, k: 6.0e5, c: 9.0e4, steer: 70 * D2, brake: false, maxSink: 3.6, width: 0.42, twin: 0.55 },
    { id: 'L', part: 'gearL', attach: [-5.5, -1.95, 1.8], ext: 2.75, travel: 0.52, r: 0.65, k: 3.0e6, c: 4.4e5, steer: 0, brake: true, maxSink: 3.8, width: 0.48, twin: 1.1, rows: 3 },
    { id: 'R', part: 'gearR', attach: [5.5, -1.95, 1.8], ext: 2.75, travel: 0.52, r: 0.65, k: 3.0e6, c: 4.4e5, steer: 0, brake: true, maxSink: 3.8, width: 0.48, twin: 1.1, rows: 3 },
  ],
};

// ---------------------------------------------------------------- CT-72
// Fictional high-wing regional turboprop with a T-tail.
const CT72 = {
  id: 'ct72',
  pax: 68, crew: 4,
  big: true, scale: 0.7, size: 28,
  spawn: { toFlaps: 1, finalThrottle: 0.5, patternSpeed: 65, patternThrottle: 0.6, cruiseSpeed: 120, cruiseThrottle: 0.8 },
  name: 'Corvid CT-72',
  role: 'High-wing regional turboprop',
  blurb: '20 t, two six-blade turboprops, T-tail, 70 seats. Short field, slow and steady, punchy prop wash.',
  livery: { base: '#f7f7f4', stripe: '#1f6f7a', accent: '#e07a26', tail: '#1f6f7a', name: 'BrunoAir', logo: 'B', reg: 'MV-7203' },
  fuel: 2500, maxFuel: 5000,
  inertia: [4.5e5, 7.5e5, 4.0e5],
  vspeeds: { vs0: 85, vr: 105, vref: 110, vmo: 250, vfe: [250, 185, 150] },
  maxBank: 60,
  limits: { pos: 3.8, neg: -1.5 },
  fbw: { maxP: 0.4, maxQ: 0.16, qRef: 1800, alphaProt: 14 * D2, kp: 2.4, ki: 1.8, rollKp: 2.0 },
  flaps: { detents: [0, 0.5, 1], labels: ['UP', '15', '30'], rate: 0.15 },
  gearTime: 7,
  chase: { dist: 40, height: 8 },
  cockpitEye: [-0.45, 0.55, -11.3],
  cockpitScale: 0.72,
  sound: { type: 'prop' },
  model: {
    fuselage: {
      segments: 32,
      stations: tube(-13.6, 13.6, 1.4, 1.38, 3.6, 9, 1.0),
      sections: [
        { part: 'nose', z0: -13.6, z1: -9 }, { part: 'cabinF', z0: -9, z1: -2 }, { part: 'center', z0: -2, z1: 3 },
        { part: 'cabinA', z0: 3, z1: 8 }, { part: 'tail', z0: 8, z1: 13.6 },
      ],
      windows: { z0: -8.6, z1: 6.5, pitch: 0.76, y: 0.25, h: 0.36, w: 0.28 },
      windscreen: { z: [-12.4, -11.2], y: [0.25, 0.85] },
      doors: [-8.9, 6.9],
    },
    fairings: [
      { part: 'center', c: [0, 1.2, 1.0], r: [1.2, 0.5, 3.4], mat: 'paint' },
      { part: 'center', c: [-1.3, -0.9, 0.9], r: [0.52, 0.55, 2.4], mat: 'paint' },
      { part: 'center', c: [1.3, -0.9, 0.9], r: [0.52, 0.55, 2.4], mat: 'paint' },
    ],
    wings: [{
      side: 1, y0: 1.4, dihedral: 2 * D2, thick: [0.15, 0.14, 0.12],
      stations: [[0.3, 0.0, 2.57], [8.0, 0.0, 2.57], [13.5, 0.4, 1.4]],
      split: 8.0,
      winglet: null,
      flaps: [[1.4, 7.8, 0.72]],
      ailerons: [[8.6, 12.8, 0.72]],
      spoilers: [],
    }],
    hstab: { y0: 6.4, dihedral: 0, stations: [[0.3, 11.0, 2.2], [3.65, 11.8, 1.3]], elevFrac: 0.62, thick: 0.1 },
    vfin: { stations: [[1.3, 7.5, 4.5], [6.35, 10.6, 2.4]], rudFrac: 0.62, thick: 0.11 },
    engines: [
      { part: 'engL', kind: 'turboprop', pos: [-4.1, 1.15, -3.3], r: 1.96, blades: 6, nacelle: { r: 0.62, len: 6.4 } },
      { part: 'engR', kind: 'turboprop', pos: [4.1, 1.15, -3.3], r: 1.96, blades: 6, nacelle: { r: 0.62, len: 6.4 } },
    ],
  },
  parts: [
    { id: 'center', parent: null, mass: 5000, c: [0, 0.3, 0.3], health: 200, crush: 3.2, fragility: 1.0 },
    { id: 'cabinF', parent: 'center', mass: 2200, c: [0, 0, -5.5], health: 130, crush: 3.0, fragility: 1.0 },
    { id: 'nose', parent: 'cabinF', mass: 900, c: [0, -0.1, -11.5], health: 80, crush: 2.5, fragility: 1.2 },
    { id: 'cabinA', parent: 'center', mass: 1800, c: [0, 0.1, 5.5], health: 120, crush: 3.0, fragility: 1.0 },
    { id: 'tail', parent: 'cabinA', mass: 800, c: [0, 0.6, 10.8], health: 80, crush: 2.8, fragility: 1.1 },
    { id: 'vfin', parent: 'tail', mass: 350, c: [0, 3.8, 10], health: 60, crush: 2, fragility: 1.4 },
    { id: 'hstabL', parent: 'vfin', mass: 150, c: [-1.9, 6.4, 11.8], health: 40, crush: 2, fragility: 1.5 },
    { id: 'hstabR', parent: 'vfin', mass: 150, c: [1.9, 6.4, 11.8], health: 40, crush: 2, fragility: 1.5 },
    { id: 'wingLI', parent: 'center', mass: 1200, c: [-4.5, 1.6, 1.0], health: 110, crush: 3, fragility: 1.0, fuel: 0.7 },
    { id: 'wingRI', parent: 'center', mass: 1200, c: [4.5, 1.6, 1.0], health: 110, crush: 3, fragility: 1.0, fuel: 0.7 },
    { id: 'wingLO', parent: 'wingLI', mass: 500, c: [-10.7, 1.8, 0.9], health: 70, crush: 2.2, fragility: 1.3, fuel: 0.3 },
    { id: 'wingRO', parent: 'wingRI', mass: 500, c: [10.7, 1.8, 0.9], health: 70, crush: 2.2, fragility: 1.3, fuel: 0.3 },
    { id: 'engL', parent: 'wingLI', mass: 900, c: [-4.1, 1.1, -1], health: 70, crush: 2.5, fragility: 1.3 },
    { id: 'engR', parent: 'wingRI', mass: 900, c: [4.1, 1.1, -1], health: 70, crush: 2.5, fragility: 1.3 },
    { id: 'gearN', parent: 'cabinF', mass: 120, c: [0, -1.6, -9], health: 35, crush: 6, fragility: 0.8, gear: true },
    { id: 'gearL', parent: 'center', mass: 350, c: [-1.45, -1.6, 0.9], health: 50, crush: 6, fragility: 0.8, gear: true },
    { id: 'gearR', parent: 'center', mass: 350, c: [1.45, -1.6, 0.9], health: 50, crush: 6, fragility: 0.8, gear: true },
  ],
  surfaces: [
    ...wingSurf({ ix: 4.5, iy: 1.6, iz: 0.64, ia: 20.6, ic: 2.57, ox: 10.75, oy: 1.85, oz: 0.7, oa: 10.9, oc: 1.98, dh: 2, cla: 5.2, cl0: 0.32, stall: 15, fg: 0.2, fst: 0.16, ofg: 0.05, ofst: 0.05, ag: 0.17 }),
    ...tailSurf({ hx: 1.9, hy: 6.4, hz: 11.85, ha: 5.85, hc: 1.75, eg: -0.3, vy: 3.8, vz: 9.6, va: 17, vc: 3.4 }),
  ],
  bodyDrag: { fwd: 0.9, side: 30, vert: 40, part: 'center' },
  engines: [
    { id: 'L', part: 'engL', pos: [-4.1, 1.15, -3.3], type: 'prop', power: 2050000, staticThrust: 33000, idle: 0.2, spool: 1.2, fuelFlow: 0.17, torque: 0 },
    { id: 'R', part: 'engR', pos: [4.1, 1.15, -3.3], type: 'prop', power: 2050000, staticThrust: 33000, idle: 0.2, spool: 1.2, fuelFlow: 0.17, torque: 0 },
  ],
  gears: [
    { id: 'N', part: 'gearN', attach: [0, -0.9, -9.0], ext: 0.95, travel: 0.22, r: 0.36, k: 1.0e5, c: 1.0e4, steer: 60 * D2, brake: false, maxSink: 3.4, width: 0.22, twin: 0.4 },
    { id: 'L', part: 'gearL', attach: [-1.45, -1.05, 0.9], ext: 0.65, travel: 0.25, r: 0.45, k: 5.7e5, c: 5.6e4, steer: 0, brake: true, maxSink: 3.6, width: 0.28, twin: 0.62 },
    { id: 'R', part: 'gearR', attach: [1.45, -1.05, 0.9], ext: 0.65, travel: 0.25, r: 0.45, k: 5.7e5, c: 5.6e4, steer: 0, brake: true, maxSink: 3.6, width: 0.28, twin: 0.62 },
  ],
};

// ---------------------------------------------------------------- VX-7
// Fictional midsize business jet: rear-mounted engines, T-tail, 9 seats.
const VX7 = {
  id: 'vx7',
  big: true, scale: 0.5, size: 20,
  pax: 9, crew: 2,
  spawn: { toFlaps: 1, finalThrottle: 0.45, patternSpeed: 75, patternThrottle: 0.5, cruiseSpeed: 140, cruiseThrottle: 0.6 },
  name: 'Vireo VX-7',
  role: 'Private business jet',
  blurb: '16 t, two rear-mounted turbofans, T-tail, 9 leather seats. Fast and nimble; floats in the flare.',
  livery: { base: '#f6f6f4', stripe: '#1c1c22', accent: '#b8945a', tail: '#1c1c22', name: 'VIREO', reg: 'N-VX07' },
  fuel: 3000, maxFuel: 6500,
  inertia: [1.9e5, 2.6e5, 1.0e5],
  vspeeds: { vs0: 95, vr: 115, vref: 120, vmo: 340, vfe: [340, 200, 175] },
  maxBank: 67,
  limits: { pos: 3.5, neg: -1.4 },
  fbw: { maxP: 0.5, maxQ: 0.18, qRef: 2000, alphaProt: 14 * D2, kp: 2.6, ki: 1.8, rollKp: 2.0 },
  flaps: { detents: [0, 0.45, 1], labels: ['UP', '15', '39'], rate: 0.16 },
  gearTime: 6,
  chase: { dist: 30, height: 6 },
  cockpitEye: [-0.38, 0.32, -8.35],
  cockpitScale: 0.62,
  sound: { type: 'jet' },
  model: {
    fuselage: {
      segments: 36,
      stations: tube(-10, 10, 1.0, 0.98, 3.4, 6.6, 0.55),
      sections: [
        { part: 'nose', z0: -10, z1: -6.6 }, { part: 'cabinF', z0: -6.6, z1: -1.6 }, { part: 'center', z0: -1.6, z1: 2.4 },
        { part: 'cabinA', z0: 2.4, z1: 5.0 }, { part: 'tail', z0: 5.0, z1: 10 },
      ],
      windows: { z0: -5.6, z1: 3.0, pitch: 0.92, y: 0.2, h: 0.36, w: 0.34 },
      windscreen: { z: [-9.0, -8.2], y: [0.0, 0.6] },
      doors: [-6.1],
    },
    fairings: [{ part: 'center', c: [0, -0.72, 0.2], r: [0.95, 0.42, 3.6], mat: 'belly' }],
    wings: [{
      side: 1, y0: -0.55, dihedral: 3 * D2, thick: [0.13, 0.11, 0.09],
      stations: [[0.6, -2.0, 3.5], [3.6, -0.6, 2.4], [9.4, 2.3, 1.0]],
      split: 3.6,
      winglet: { h: 1.1, sweep: 0.8, chordTop: 0.35 },
      flaps: [[0.9, 3.4, 0.72], [3.8, 6.4, 0.74]],
      ailerons: [[6.6, 8.9, 0.72]],
      spoilers: [[3.9, 6.2]],
    }],
    hstab: { y0: 4.05, dihedral: 2 * D2, stations: [[0.15, 8.55, 1.85], [3.5, 9.75, 0.95]], elevFrac: 0.68, thick: 0.1 },
    vfin: { stations: [[0.9, 6.3, 3.4], [4.05, 8.45, 1.95]], rudFrac: 0.64, thick: 0.11 },
    engines: [
      { part: 'engL', kind: 'turbofan', pos: [-1.65, 0.5, 6.4], r: 0.52, len: 3.1, mount: 'fuselage' },
      { part: 'engR', kind: 'turbofan', pos: [1.65, 0.5, 6.4], r: 0.52, len: 3.1, mount: 'fuselage' },
    ],
  },
  parts: [
    { id: 'center', parent: null, mass: 4300, c: [0, -0.35, 0.3], health: 130, crush: 3.2, fragility: 1.0 },
    { id: 'cabinF', parent: 'center', mass: 1500, c: [0, 0, -4], health: 90, crush: 3.0, fragility: 1.0 },
    { id: 'nose', parent: 'cabinF', mass: 600, c: [0, -0.1, -8.4], health: 60, crush: 2.5, fragility: 1.2 },
    { id: 'cabinA', parent: 'center', mass: 900, c: [0, 0.05, 3.7], health: 80, crush: 3.0, fragility: 1.0 },
    { id: 'tail', parent: 'cabinA', mass: 900, c: [0, 0.4, 7.0], health: 80, crush: 2.8, fragility: 1.1 },
    { id: 'vfin', parent: 'tail', mass: 300, c: [0, 2.6, 8.0], health: 45, crush: 2, fragility: 1.4 },
    { id: 'hstabL', parent: 'vfin', mass: 140, c: [-1.8, 4.1, 9.3], health: 30, crush: 2, fragility: 1.5 },
    { id: 'hstabR', parent: 'vfin', mass: 140, c: [1.8, 4.1, 9.3], health: 30, crush: 2, fragility: 1.5 },
    { id: 'wingLI', parent: 'center', mass: 1100, c: [-2.0, -0.5, -0.6], health: 80, crush: 3, fragility: 1.0, fuel: 0.7 },
    { id: 'wingRI', parent: 'center', mass: 1100, c: [2.0, -0.5, -0.6], health: 80, crush: 3, fragility: 1.0, fuel: 0.7 },
    { id: 'wingLO', parent: 'wingLI', mass: 450, c: [-6.4, -0.3, 1.0], health: 55, crush: 2.2, fragility: 1.3, fuel: 0.3 },
    { id: 'wingRO', parent: 'wingRI', mass: 450, c: [6.4, -0.3, 1.0], health: 55, crush: 2.2, fragility: 1.3, fuel: 0.3 },
    { id: 'engL', parent: 'tail', mass: 750, c: [-1.65, 0.5, 6.4], health: 50, crush: 2.5, fragility: 1.3 },
    { id: 'engR', parent: 'tail', mass: 750, c: [1.65, 0.5, 6.4], health: 50, crush: 2.5, fragility: 1.3 },
    { id: 'gearN', parent: 'cabinF', mass: 60, c: [0, -1.4, -6.6], health: 25, crush: 6, fragility: 0.8, gear: true },
    { id: 'gearL', parent: 'wingLI', mass: 220, c: [-1.75, -1.4, 0.3], health: 40, crush: 6, fragility: 0.8, gear: true },
    { id: 'gearR', parent: 'wingRI', mass: 220, c: [1.75, -1.4, 0.3], health: 40, crush: 6, fragility: 0.8, gear: true },
  ],
  surfaces: [
    ...wingSurf({ ix: 2.1, iy: -0.5, iz: -0.6, ia: 14.5, ic: 2.95, ox: 6.5, oy: -0.32, oz: 1.0, oa: 10.0, oc: 1.7, dh: 3, cla: 5.0, cl0: 0.26, stall: 15, ag: 0.15 }),
    ...tailSurf({ hx: 1.8, hy: 4.05, hz: 9.3, ha: 4.4, hc: 1.4, eg: -0.28, vy: 2.5, vz: 7.6, va: 7.0, vc: 2.6 }),
  ],
  bodyDrag: { fwd: 0.6, side: 22, vert: 28, part: 'center' },
  engines: [
    { id: 'L', part: 'engL', pos: [-1.65, 0.5, 6.4], type: 'jet', maxThrust: 32000, idle: 0.22, spool: 0.45, fuelFlow: 0.25 },
    { id: 'R', part: 'engR', pos: [1.65, 0.5, 6.4], type: 'jet', maxThrust: 32000, idle: 0.22, spool: 0.45, fuelFlow: 0.25 },
  ],
  gears: [
    { id: 'N', part: 'gearN', attach: [0, -0.62, -6.6], ext: 0.93, travel: 0.2, r: 0.25, k: 6.0e4, c: 7.0e3, steer: 60 * D2, brake: false, maxSink: 3.4, width: 0.16, twin: 0.3 },
    { id: 'L', part: 'gearL', attach: [-1.75, -0.72, 0.3], ext: 0.78, travel: 0.25, r: 0.33, k: 3.3e5, c: 3.4e4, steer: 0, brake: true, maxSink: 3.6, width: 0.22, twin: 0.34 },
    { id: 'R', part: 'gearR', attach: [1.75, -0.72, 0.3], ext: 0.78, travel: 0.25, r: 0.33, k: 3.3e5, c: 3.4e4, steer: 0, brake: true, maxSink: 3.6, width: 0.22, twin: 0.34 },
  ],
};

// ---------------------------------------------------------------- CT-10
// Fictional single-engine turboprop utility / executive aircraft.
const CT10 = {
  id: 'ct10',
  big: true, scale: 0.36, size: 15,
  pax: 8, crew: 1,
  spawn: { toFlaps: 1, finalThrottle: 0.4, patternSpeed: 55, patternThrottle: 0.55, cruiseSpeed: 120, cruiseThrottle: 0.8 },
  name: 'Corvid CT-10',
  role: 'Single-engine turboprop',
  blurb: '4.7 t, 1,200 hp turbine, five-blade prop, 8 seats. Strong torque on take-off; lands short on rough strips.',
  livery: { base: '#f5f5f2', stripe: '#c2361f', accent: '#1d2a3a', tail: '#c2361f', name: 'CORVID', reg: 'HB-CTX' },
  fuel: 700, maxFuel: 1200,
  inertia: [1.8e4, 2.6e4, 1.5e4],
  vspeeds: { vs0: 67, vr: 85, vref: 85, vmo: 240, vfe: [240, 165, 130] },
  maxBank: 60,
  limits: { pos: 4.4, neg: -1.8 },
  fbw: { maxP: 0.9, maxQ: 0.32, qRef: 900, alphaProt: 14 * D2, kp: 1.8, ki: 1.5, rollKp: 1.4 },
  flaps: { detents: [0, 0.4, 1], labels: ['UP', '15', '40'], rate: 0.2 },
  gearTime: 5,
  chase: { dist: 22, height: 5 },
  cockpitEye: [-0.32, 0.32, -4.3],
  cockpitScale: 0.52,
  sound: { type: 'prop' },
  model: {
    fuselage: {
      segments: 32,
      stations: tube(-7.0, 7.4, 0.82, 0.78, 2.6, 5.0, 0.55, 0.12),
      sections: [
        { part: 'nose', z0: -7.0, z1: -3.6 }, { part: 'cabinF', z0: -3.6, z1: -0.8 }, { part: 'center', z0: -0.8, z1: 1.6 },
        { part: 'cabinA', z0: 1.6, z1: 3.6 }, { part: 'tail', z0: 3.6, z1: 7.4 },
      ],
      windows: { z0: -2.6, z1: 2.4, pitch: 0.78, y: 0.12, h: 0.32, w: 0.34 },
      windscreen: { z: [-5.0, -4.3], y: [0.0, 0.55] },
      doors: [2.9],
    },
    wings: [{
      side: 1, y0: -0.5, dihedral: 6 * D2, thick: [0.15, 0.13, 0.11],
      stations: [[0.45, -1.0, 2.25], [4.0, -0.75, 1.9], [8.1, -0.2, 1.1]],
      split: 4.0,
      winglet: { h: 0.45, sweep: 0.35, chordTop: 0.35 },
      flaps: [[0.7, 3.8, 0.7], [4.2, 5.6, 0.72]],
      ailerons: [[5.8, 7.8, 0.7]],
      spoilers: [],
    }],
    hstab: { y0: 0.35, dihedral: 0, stations: [[0.2, 5.4, 1.45], [2.6, 6.0, 0.85]], elevFrac: 0.62, thick: 0.1 },
    vfin: { stations: [[0.55, 4.6, 2.4], [2.3, 6.0, 1.25]], rudFrac: 0.6, thick: 0.11 },
    engines: [{ part: 'nose', kind: 'prop', pos: [0, -0.02, -7.08], r: 1.3, blades: 5, spinner: 0.21 }],
  },
  parts: [
    { id: 'center', parent: null, mass: 1300, c: [0, -0.2, 0.2], health: 80, crush: 3.0, fragility: 1.0 },
    { id: 'cabinF', parent: 'center', mass: 450, c: [0, 0, -2.2], health: 55, crush: 3.0, fragility: 1.0 },
    { id: 'nose', parent: 'cabinF', mass: 700, c: [0, -0.05, -5.6], health: 55, crush: 2.5, fragility: 1.1 },
    { id: 'cabinA', parent: 'center', mass: 300, c: [0, 0.05, 2.6], health: 45, crush: 3.0, fragility: 1.0 },
    { id: 'tail', parent: 'cabinA', mass: 250, c: [0, 0.2, 5.4], health: 40, crush: 2.8, fragility: 1.1 },
    { id: 'vfin', parent: 'tail', mass: 70, c: [0, 1.4, 5.6], health: 28, crush: 2, fragility: 1.4 },
    { id: 'hstabL', parent: 'tail', mass: 55, c: [-1.3, 0.35, 6.0], health: 25, crush: 2, fragility: 1.5 },
    { id: 'hstabR', parent: 'tail', mass: 55, c: [1.3, 0.35, 6.0], health: 25, crush: 2, fragility: 1.5 },
    { id: 'wingLI', parent: 'center', mass: 320, c: [-2.2, -0.4, -0.1], health: 50, crush: 3, fragility: 1.0, fuel: 0.75 },
    { id: 'wingRI', parent: 'center', mass: 320, c: [2.2, -0.4, -0.1], health: 50, crush: 3, fragility: 1.0, fuel: 0.75 },
    { id: 'wingLO', parent: 'wingLI', mass: 130, c: [-6.0, -0.15, 0.0], health: 35, crush: 2.2, fragility: 1.3, fuel: 0.25 },
    { id: 'wingRO', parent: 'wingRI', mass: 130, c: [6.0, -0.15, 0.0], health: 35, crush: 2.2, fragility: 1.3, fuel: 0.25 },
    { id: 'gearN', parent: 'nose', mass: 35, c: [0, -1.2, -5.2], health: 20, crush: 6, fragility: 0.8, gear: true },
    { id: 'gearL', parent: 'wingLI', mass: 70, c: [-2.0, -1.2, 0.4], health: 28, crush: 6, fragility: 0.8, gear: true },
    { id: 'gearR', parent: 'wingRI', mass: 70, c: [2.0, -1.2, 0.4], health: 28, crush: 6, fragility: 0.8, gear: true },
  ],
  surfaces: [
    ...wingSurf({ ix: 2.2, iy: -0.42, iz: -0.15, ia: 7.8, ic: 2.05, ox: 6.0, oy: -0.18, oz: 0.0, oa: 4.8, oc: 1.5, dh: 6, cla: 5.2, cl0: 0.3, stall: 16, fg: 0.2, fst: 0.18, ofg: 0.06, ofst: 0.06, ag: 0.17 }),
    ...tailSurf({ hx: 1.3, hy: 0.35, hz: 5.95, ha: 2.2, hc: 1.15, eg: -0.3, vy: 1.4, vz: 5.3, va: 3.0, vc: 1.8 }),
  ],
  bodyDrag: { fwd: 0.42, side: 11, vert: 15, part: 'center' },
  engines: [
    { id: 'P', part: 'nose', pos: [0, -0.02, -7.0], type: 'prop', power: 900000, staticThrust: 14500, idle: 0.2, spool: 1.4, fuelFlow: 0.07, torque: 0.035 },
  ],
  gears: [
    { id: 'N', part: 'gearN', attach: [0, -0.55, -5.2], ext: 0.9, travel: 0.2, r: 0.22, k: 2.4e4, c: 3.0e3, steer: 50 * D2, brake: false, maxSink: 3.4, width: 0.14 },
    { id: 'L', part: 'gearL', attach: [-2.0, -0.72, 0.4], ext: 0.73, travel: 0.22, r: 0.3, k: 1.0e5, c: 1.1e4, steer: 0, brake: true, maxSink: 3.6, width: 0.17 },
    { id: 'R', part: 'gearR', attach: [2.0, -0.72, 0.4], ext: 0.73, travel: 0.22, r: 0.3, k: 1.0e5, c: 1.1e4, steer: 0, brake: true, maxSink: 3.6, width: 0.17 },
  ],
};

// ---------------------------------------------------------------- AF-9 Stinger
// Fictional single-engine multirole fighter (lightweight fighter class).
const AF9 = {
  id: 'af9',
  big: false, scale: 0.4, size: 16, military: true,
  pax: 0, crew: 1,
  spawn: { toFlaps: 1, finalThrottle: 0.55, patternSpeed: 110, patternThrottle: 0.62, cruiseSpeed: 230, cruiseThrottle: 0.72 },
  name: 'Aerodyne AF-9 Stinger',
  role: 'Single-engine fighter jet',
  blurb: '12 t, afterburning turbofan, 9 g, 20 mm cannon and four missiles. Space: gun, Enter: missile.',
  livery: { base: '#8c949b', stripe: '#8c949b', accent: '#6c747b', tail: '#7a8289', name: '', reg: 'AF-0921', military: true },
  fuel: 3000, maxFuel: 3200,
  inertia: [7.6e4, 8.6e4, 1.3e4],
  vspeeds: { vs0: 115, vr: 150, vref: 145, vmo: 800, vfe: [800, 400] },
  maxBank: 400,
  limits: { pos: 9.5, neg: -3.5 },
  fbw: { maxP: 4.0, maxQ: 0.5, qRef: 3500, alphaProt: 25 * D2, kp: 2.2, ki: 1.6, rollKp: 1.6, fighter: true },
  flaps: { detents: [0, 1], labels: ['UP', 'DN'], rate: 0.6 },
  gearTime: 4,
  chase: { dist: 22, height: 4.5 },
  cockpitEye: [0, 0.72, -3.95],
  sound: { type: 'jet' },
  armament: {
    gun: { rounds: 510, rate: 100, speed: 1050, dmg: 10, muzzle: [-0.7, 0.32, -3.4] },
    missiles: { pylons: [[-4.78, -0.05, 2.45], [4.78, -0.05, 2.45], [-3.2, -0.45, 1.05], [3.2, -0.45, 1.05]] },
  },
  model: {
    fuselage: {
      segments: 28,
      stations: tube(-7.6, 7.4, 0.66, 0.76, 4.6, 3.2, 0.12, 0, {
        prof: [[0, 0], [0.05, 0.12], [0.14, 0.28], [0.28, 0.46], [0.45, 0.63], [0.64, 0.79], [0.82, 0.92], [1, 1]],
        drop: 0.08, wExp: 1.05,
      }),
      sections: [
        { part: 'nose', z0: -7.6, z1: -5.2 }, { part: 'center', z0: -5.2, z1: 2.6 }, { part: 'tail', z0: 2.6, z1: 7.4 },
      ],
      windows: null,
      canopy: { z0: -5.1, z1: -2.1, y: 0.5, w: 0.44, h: 0.56 },
      doors: [],
    },
    fairings: [
      { part: 'center', c: [0, -0.6, -1.4], r: [0.58, 0.48, 4.2], mat: 'belly' },
      { part: 'center', c: [0, 0.05, 0.4], r: [1.25, 0.32, 3.6], mat: 'paint' },
    ],
    wings: [{
      side: 1, y0: -0.12, dihedral: -1 * D2, thick: [0.05, 0.045, 0.04],
      stations: [[0.6, -2.85, 5.6], [2.3, -0.15, 3.0], [4.75, 2.1, 1.15]],
      split: 2.3,
      winglet: null,
      flaps: [[0.9, 2.2, 0.76]],
      ailerons: [[2.5, 4.4, 0.74]],
      spoilers: [],
    }],
    hstab: { y0: -0.1, dihedral: -6 * D2, stations: [[0.6, 5.2, 2.2], [2.9, 6.6, 0.85]], elevFrac: 0.92, thick: 0.05 },
    vfin: { stations: [[0.55, 3.4, 3.4], [3.4, 6.0, 1.2]], rudFrac: 0.33, thick: 0.05 },
    engines: [{ part: 'tail', kind: 'internal', pos: [0, 0.02, 7.4], r: 0.5, len: 1.4 }],
  },
  parts: [
    { id: 'center', parent: null, mass: 4300, c: [0, -0.1, -1.4], health: 110, crush: 3.0, fragility: 1.0 },
    { id: 'nose', parent: 'center', mass: 450, c: [0, -0.05, -6.2], health: 45, crush: 2.5, fragility: 1.2 },
    { id: 'tail', parent: 'center', mass: 2300, c: [0, 0.0, 4.6], health: 80, crush: 2.8, fragility: 1.1 },
    { id: 'vfin', parent: 'tail', mass: 180, c: [0, 2.0, 5.2], health: 35, crush: 2, fragility: 1.4 },
    { id: 'hstabL', parent: 'tail', mass: 140, c: [-1.8, -0.2, 6.1], health: 30, crush: 2, fragility: 1.5 },
    { id: 'hstabR', parent: 'tail', mass: 140, c: [1.8, -0.2, 6.1], health: 30, crush: 2, fragility: 1.5 },
    { id: 'wingLI', parent: 'center', mass: 380, c: [-1.5, -0.12, -0.05], health: 70, crush: 3, fragility: 1.0, fuel: 0.7 },
    { id: 'wingRI', parent: 'center', mass: 380, c: [1.5, -0.12, -0.05], health: 70, crush: 3, fragility: 1.0, fuel: 0.7 },
    { id: 'wingLO', parent: 'wingLI', mass: 160, c: [-3.5, -0.15, 1.75], health: 45, crush: 2.2, fragility: 1.3, fuel: 0.3 },
    { id: 'wingRO', parent: 'wingRI', mass: 160, c: [3.5, -0.15, 1.75], health: 45, crush: 2.2, fragility: 1.3, fuel: 0.3 },
    { id: 'gearN', parent: 'center', mass: 80, c: [0, -1.3, -4.6], health: 28, crush: 6, fragility: 0.8, gear: true },
    { id: 'gearL', parent: 'center', mass: 140, c: [-1.15, -1.3, 0.5], health: 35, crush: 6, fragility: 0.8, gear: true },
    { id: 'gearR', parent: 'center', mass: 140, c: [1.15, -1.3, 0.5], health: 35, crush: 6, fragility: 0.8, gear: true },
  ],
  surfaces: [
    ...wingSurf({ ix: 1.45, iy: -0.12, iz: -0.4, ia: 8.5, ic: 3.9, ox: 3.5, oy: -0.15, oz: 1.3, oa: 5.5, oc: 2.0, dh: -1, cla: 3.9, cl0: 0.04, stall: 24, k: 0.12, fg: 0.12, fst: 0.1, ofg: 0.06, ofst: 0.05, ag: 0.12 }),
    ...tailSurf({ hx: 1.8, hy: -0.15, hz: 6.0, ha: 3.0, hc: 1.5, hcl0: 0, eg: -0.55, vy: 1.9, vz: 5.1, va: 5.2, vc: 2.3, rg: 0.25 }),
  ],
  bodyDrag: { fwd: 0.85, side: 14, vert: 18, part: 'center' },
  engines: [
    { id: 'E', part: 'tail', pos: [0, 0.02, 6.6], type: 'jet', maxThrust: 76000, abThrust: 127000, idle: 0.2, spool: 0.9, fuelFlow: 0.9 },
  ],
  gears: [
    { id: 'N', part: 'gearN', attach: [0, -0.55, -4.8], ext: 1.25, travel: 0.2, r: 0.3, k: 1.4e5, c: 1.4e4, steer: 55 * D2, brake: false, maxSink: 6.5, width: 0.2 },
    { id: 'L', part: 'gearL', attach: [-1.2, -0.6, 0.45], ext: 1.15, travel: 0.25, r: 0.36, k: 3.2e5, c: 2.8e4, steer: 0, brake: true, maxSink: 6.5, width: 0.24 },
    { id: 'R', part: 'gearR', attach: [1.2, -0.6, 0.45], ext: 1.15, travel: 0.25, r: 0.36, k: 3.2e5, c: 2.8e4, steer: 0, brake: true, maxSink: 6.5, width: 0.24 },
  ],
};

export const AIRCRAFT = { mj200: MJ200, mj900: MJ900, mj350: MJ350, ct72: CT72, vx7: VX7, ct10: CT10, af9: AF9, k1: K1 };
export const AIRCRAFT_LIST = [MJ200, MJ350, MJ900, CT72, VX7, CT10, AF9, K1];


// Generic malfunction scenarios. Each sets spawn/weather and arms triggers.
export const MALFUNCTIONS = [
  { key: 'engFail0', label: 'Engine 1 failure', apply: (m, on) => { m.engFail[0] = on; } },
  { key: 'engFail1', label: 'Engine 2 failure', twin: true, apply: (m, on) => { m.engFail[1] = on; } },
  { key: 'engFail2', label: 'Engine 3 failure', quad: true, apply: (m, on) => { m.engFail[2] = on; } },
  { key: 'engFail3', label: 'Engine 4 failure', quad: true, apply: (m, on) => { m.engFail[3] = on; } },
  { key: 'engFire0', label: 'Engine 1 fire', apply: (m, on) => { m.engFire[0] = on; } },
  { key: 'engFire1', label: 'Engine 2 fire', twin: true, apply: (m, on) => { m.engFire[1] = on; } },
  { key: 'engFire2', label: 'Engine 3 fire', quad: true, apply: (m, on) => { m.engFire[2] = on; } },
  { key: 'engFire3', label: 'Engine 4 fire', quad: true, apply: (m, on) => { m.engFire[3] = on; } },
  { key: 'hydraulics', label: 'Hydraulic failure', apply: (m, on) => { m.hydraulics = on; } },
  { key: 'gearJam', label: 'Landing gear jammed', apply: (m, on) => { m.gearJam = on; } },
  { key: 'flapJam', label: 'Flaps jammed', apply: (m, on) => { m.flapJam = on; } },
  { key: 'elevatorJam', label: 'Elevator jammed', apply: (m, on) => { m.elevatorJam = on; } },
  { key: 'rudderHardover', label: 'Rudder hard-over', apply: (m, on) => { m.rudderHardover = on; } },
  { key: 'fuelLeak', label: 'Fuel leak', apply: (m, on) => { m.fuelLeak = on; } },
  { key: 'icing', label: 'Severe wing icing', apply: (m, on) => { m.icing = on; } },
  { key: 'electrical', label: 'Electrical (instrument) failure', apply: (m, on) => { m.electrical = on; } },
];

export const SCENARIOS = [
  { id: 'free', label: 'Free flight', desc: 'No failures. Fly anywhere.', spawn: null },
  { id: 'eft', label: 'Engine failure after takeoff', desc: 'Engine 1 quits passing 400 ft.', spawn: 'runway', triggers: [{ agl: 120, set: ['engFail0'] }] },
  { id: 'glide', label: 'All engines flame out', desc: 'Every engine quits at cruise. Find somewhere to land.', spawn: 'cruise', set: ['engFail0', 'engFail1', 'engFail2', 'engFail3'] },
  { id: 'belly', label: 'Gear will not extend', desc: 'Gear stuck up on final. Belly landing.', spawn: 'final', gearUp: true, set: ['gearJam'] },
  { id: 'hyd', label: 'Hydraulic failure on approach', desc: 'Sluggish controls, flaps stuck.', spawn: 'final', set: ['hydraulics', 'flapJam'] },
  { id: 'fire', label: 'Engine fire', desc: 'Engine 1 on fire. Press X to discharge the bottle.', spawn: 'pattern', set: ['engFire0'] },
  { id: 'ditch', label: 'Ditching', desc: 'All engines out over the sea, 3,000 ft.', spawn: 'ocean', set: ['engFail0', 'engFail1', 'engFail2', 'engFail3'] },
  { id: 'storm', label: 'Thunderstorm approach', desc: 'Night, heavy rain, strong turbulence and gusts.', spawn: 'final', weather: 'storm', time: 22.5 },
  { id: 'fog', label: 'Zero-visibility landing', desc: 'Dense fog. Follow the PAPI and runway lights.', spawn: 'final', weather: 'fog', time: 7 },
  { id: 'cfit', label: 'Mountain encounter', desc: 'Low in the mountains with icing.', spawn: 'mountains', set: ['icing'], weather: 'overcast' },
  { id: 'rudder', label: 'Rudder hard-over', desc: 'Rudder jams to the stop at cruise.', spawn: 'cruise', triggers: [{ delay: 5, set: ['rudderHardover'] }] },
];

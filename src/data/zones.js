// Scene coordinates are three.js (Y-up). Blender (x, y, z) -> three (x, z, -y).
export const b2t = ([x, y, z]) => [x, z, -y];

export const ZONES = {
  entrance: {
    label: { hu: 'Bejárat', en: 'Entrance' },
    hint: { hu: 'Vendégváró pult, hirdetőtáblák, növények, dekoráció', en: 'Welcome desk, signage, plants, decor' },
    floor: { x0: -6.2, x1: 6.4, z0: -13.2, z1: -6.86 },
    view: { eye: [1.6, 1.65, -15.8], target: [-0.3, 1.35, -6.7] },
    env: 'sky',
  },
  lobby: {
    label: { hu: 'Előtér', en: 'Lobby' },
    hint: { hu: 'Kanapé, kiosk, TV-tartalom, kiállító- és catering asztalok', en: 'Sofa, kiosk, TV content, display & catering tables' },
    floor: { x0: -5.45, x1: 1.38, z0: -6.62, z1: -1.42 },
    view: { eye: [1.0, 1.6, -6.25], target: [-4.6, 1.35, -3.4] },
    env: 'room',
  },
  room: {
    label: { hu: 'Vetítőterem', en: 'Projection room' },
    hint: { hu: '3 fal + padló vetítés, székek, asztalok, jógamatracok, termékbemutatók', en: '3 walls + floor projection, seating, tables, yoga mats, product displays' },
    floor: { x0: -5.58, x1: 5.18, z0: -0.52, z1: 9.52 },
    view: { eye: [0, 1.6, -0.35], target: [0, 1.35, 8] },
    env: 'room',
  },
};

export const ZONE_ORDER = ['entrance', 'lobby', 'room'];

// walkable area for the first-person camera (union of rectangles)
export const WALKABLE = [
  { x0: -12, x1: 17, z0: -19.5, z1: -6.85 },
  { x0: -5.5, x1: 1.4, z0: -6.9, z1: -1.4 },
  { x0: -5.5, x1: 5.1, z0: -1.45, z1: 9.4 },
];

export function zoneAt(x, z) {
  for (const k of ZONE_ORDER) {
    const f = ZONES[k].floor;
    if (x >= f.x0 && x <= f.x1 && z >= f.z0 && z <= f.z1) return k;
  }
  return null;
}

export function nearestZonePoint(x, z, zone) {
  const f = ZONES[zone].floor;
  return [Math.min(f.x1, Math.max(f.x0, x)), Math.min(f.z1, Math.max(f.z0, z))];
}

/** Clamp a point into the nearest zone floor. Returns [x, z, zone]. */
export function clampToZones(x, z) {
  const z0 = zoneAt(x, z);
  if (z0) return [x, z, z0];
  let best = null;
  for (const k of ZONE_ORDER) {
    const [px, pz] = nearestZonePoint(x, z, k);
    const d = (px - x) ** 2 + (pz - z) ** 2;
    if (!best || d < best[3]) best = [px, pz, k, d];
  }
  return best.slice(0, 3);
}

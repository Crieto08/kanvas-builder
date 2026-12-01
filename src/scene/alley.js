import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MOBILE } from '../device.js';

// The real Kanvas is the last unit of a long, narrow pedestrian street. Three.js coordinates:
// Kanvas' facade is at z = -6.8 facing -z; the street runs along x (towards +x), the opposite row
// of shops faces it. On the -x side of Kanvas a narrow passage leads in, then the street ends in a wall.
export const STREET = {
  zK: -6.8,        // Kanvas-side building line
  zO: -16.5,       // opposite building line
  xEnd: -9.4,      // end wall (inner face)
  xFar: 70,        // far end of the modelled street
  passZ: 4,        // passage depth (its back wall)
};
const PAVE = { x0: 12, z0: -18, p: 2.8055 };   // world-aligned tile of the baked plaza paving (tools: _pipeline/glbfix/pave.mjs)

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
function noise(g, w, h, a) {
  const img = g.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * a; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(img, 0, 0);
}

// deterministic pseudo-random so the street looks the same on every load
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

export function buildStreet(scene, texLoader, asset) {
  const grp = new THREE.Group();
  grp.name = 'STREET';
  const S = STREET;

  const mats = {
    stucco: new THREE.MeshStandardMaterial({ map: canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#dbd1bf'; g.fillRect(0, 0, w, h); noise(g, w, h, 10); }), roughness: 0.92 }),
    clad: new THREE.MeshStandardMaterial({ map: canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = '#e4e3e0'; g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(0, 0, w, 3); g.fillRect(0, 0, 3, h);
    }), roughness: 0.8 }),
    coping: new THREE.MeshStandardMaterial({ color: 0xebe6dc, roughness: 0.85 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x1b2024, roughness: 0.12, metalness: 0.4 }),
    frame: new THREE.MeshStandardMaterial({ color: 0x18191a, roughness: 0.5, metalness: 0.3 }),
    sign: new THREE.MeshStandardMaterial({ color: 0x2a2826, roughness: 0.6 }),
    plinth: new THREE.MeshStandardMaterial({ color: 0xb9b2a6, roughness: 0.95 }),
  };
  const parts = Object.fromEntries(Object.keys(mats).map((k) => [k, []]));
  // box from min/max corners; uv scaled to ~ metres / tile
  const box = (mat, x0, x1, y0, y1, z0, z1, tile = 0) => {
    const g = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
    if (tile) {
      // per-face uv: use the two face dimensions so the texture density is constant
      const dims = [[Math.abs(z1 - z0), Math.abs(y1 - y0)], [Math.abs(z1 - z0), Math.abs(y1 - y0)], [Math.abs(x1 - x0), Math.abs(z1 - z0)],
        [Math.abs(x1 - x0), Math.abs(z1 - z0)], [Math.abs(x1 - x0), Math.abs(y1 - y0)], [Math.abs(x1 - x0), Math.abs(y1 - y0)]];
      const uv = g.attributes.uv;
      for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * dims[f][0] / tile[0], uv.getY(i) * dims[f][1] / tile[1]); }
    }
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    parts[mat].push(g);
  };

  // one shop unit. zf = building line, s = direction the facade faces (-1: -z, +1: +z)
  const unit = (x0, x1, zf, s, h, mat) => {
    const depth = 8, w = x1 - x0, xc = (x0 + x1) / 2;
    const tile = mat === 'clad' ? [2.4, 1.6] : [3, 3];
    box(mat, x0, x1, 0, h, zf, zf - s * depth, tile);
    box('coping', x0 - 0.02, x1 + 0.02, h, h + 0.2, zf + s * 0.12, zf - s * depth);
    box('plinth', x0, x1, 0, 0.25, zf, zf + s * 0.03);
    const f = zf + s * 0.02;   // just proud of the wall
    // shop front
    const gw = Math.min(w - 1.4, 6.5), gx0 = xc - gw / 2, gx1 = xc + gw / 2;
    box('glass', gx0, gx1, 0.25, 3.1, zf, f);
    const nm = Math.max(2, Math.round(gw / 1.6));
    for (let i = 0; i <= nm; i++) { const x = gx0 + (gw * i) / nm; box('frame', x - 0.035, x + 0.035, 0.25, 3.1, zf, f + s * 0.03); }
    box('frame', gx0 - 0.035, gx1 + 0.035, 3.1, 3.18, zf, f + s * 0.03);
    const sw = Math.min(2.4, gw * 0.5);
    box('sign', xc - sw / 2, xc + sw / 2, 3.45, 3.9, zf, f + s * 0.04);
    // upper windows
    if (h > 6.2) {
      const n = Math.max(1, Math.floor((w - 1) / 2.6));
      for (let i = 0; i < n; i++) {
        const x = x0 + (w * (i + 0.5)) / n;
        box('glass', x - 0.6, x + 0.6, 4.45, 5.75, zf, f);
        box('coping', x - 0.68, x + 0.68, 4.37, 4.45, zf, f + s * 0.06);
      }
    }
  };

  // a row of units from xa to xb along the building line zf
  const row = (xa, xb, zf, s, startMat) => {
    let x = xa, k = 0;
    const W = [7.5, 6, 9, 6.5, 8, 7, 5.5, 8.5], H = [6.8, 7.4, 6.4, 7.7, 6.6, 7.1];
    while (x < xb - 0.5) {
      const w = Math.min(W[k % W.length] + Math.round(rnd() * 2) * 0.5, xb - x);
      unit(x, x + w, zf, s, H[(k + (s > 0 ? 3 : 0)) % H.length], (k + startMat) % 2 ? 'stucco' : 'clad');
      x += w; k++;
    }
  };

  // Kanvas' own right-hand side wall (the model was cut there), white cladding like its facade
  box('clad', -6.42, -6.27, 0, 7.8, -6.79, 10.28, [2.4, 1.6]);
  // Kanvas side: Kanvas is the last unit, the row continues towards +x
  row(5.96, S.xFar, S.zK, -1, 1);
  // opposite side, from the end wall to the far end
  row(S.xEnd, S.xFar, S.zO, 1, 0);
  // end wall closing the street (with the narrow passage beside Kanvas)
  box('stucco', S.xEnd - 6, S.xEnd, 0, 6.6, S.zO - 8, S.passZ + 6, [3, 3]);
  box('coping', S.xEnd - 6, S.xEnd + 0.12, 6.6, 6.8, S.zO - 8, S.passZ + 6);
  box('plinth', S.xEnd, S.xEnd + 0.03, 0, 0.25, S.zO, S.passZ);
  // back of the passage
  box('stucco', S.xEnd, -6.42, 0, 3.4, S.passZ, S.passZ + 0.3, [3, 3]);
  box('coping', S.xEnd, -6.42, 3.4, 3.5, S.passZ - 0.05, S.passZ + 0.3);
  // far end of the street
  box('stucco', S.xFar, S.xFar + 6, 0, 7.2, S.zO - 8, S.zK + 8, [3, 3]);

  for (const [k, list] of Object.entries(parts)) {
    if (!list.length) continue;
    const m = new THREE.Mesh(mergeGeometries(list), mats[k]);
    m.castShadow = k !== 'glass' && k !== 'frame' && k !== 'sign';
    m.receiveShadow = true;
    grp.add(m);
    list.forEach((g) => g.dispose());
  }

  // paving beyond the baked plaza (x > 17.8), same pattern, world-aligned so the seam disappears
  const pv = texLoader.load(asset('textures/paving.jpg'));
  pv.colorSpace = THREE.SRGBColorSpace;
  pv.wrapS = pv.wrapT = THREE.RepeatWrapping;
  pv.anisotropy = MOBILE ? 4 : 8;
  const pvMat = new THREE.MeshBasicMaterial({ map: pv, toneMapped: false });
  const pave = (gx0, gx1, gz0, gz1, y) => {
    const pg = new THREE.BufferGeometry();
    const P = [[gx0, gz0], [gx1, gz0], [gx1, gz1], [gx0, gz1]];
    pg.setAttribute('position', new THREE.Float32BufferAttribute(P.flatMap(([x, z]) => [x, y, z]), 3));
    pg.setAttribute('uv', new THREE.Float32BufferAttribute(P.flatMap(([x, z]) => [(x - PAVE.x0) / PAVE.p, -(z - PAVE.z0) / PAVE.p]), 2));
    pg.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    pg.setIndex([0, 2, 1, 0, 3, 2]);
    const m = new THREE.Mesh(pg, pvMat);
    m.name = 'street_paving';
    grp.add(m);
  };
  pave(17.79, S.xFar, S.zO, S.zK, 0);
  pave(S.xEnd, -6.27, S.zK + 0.02, S.passZ, 0.004);   // the passage (the bake has bare ground there)

  // festoon lights strung across the street
  const bulbs = [], wires = [];
  const sag = 0.45, yTop = 5.9, za = S.zK - 0.1, zb = S.zO + 0.1;
  for (let x = S.xEnd + 0.6; x < S.xFar - 0.5; x += 1.3) {
    const pts = [];
    const n = 30;
    for (let i = 0; i <= n; i++) {
      const u = i / n, z = za + (zb - za) * u, y = yTop - sag * 4 * u * (1 - u);
      pts.push(new THREE.Vector3(x, y, z));
      if (i % 2 === 1) bulbs.push(new THREE.Vector3(x, y - 0.07, z));
    }
    for (let i = 0; i < n; i++) wires.push(pts[i], pts[i + 1]);
  }
  grp.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(wires), new THREE.LineBasicMaterial({ color: 0x222222 })));
  const inst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.05, MOBILE ? 6 : 10, MOBILE ? 4 : 8),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.86, 0.6).multiplyScalar(1.25), toneMapped: false }), bulbs.length);
  const M = new THREE.Matrix4();
  bulbs.forEach((p, i) => inst.setMatrixAt(i, M.makeTranslation(p.x, p.y, p.z)));
  grp.add(inst);

  scene.add(grp);
  return grp;
}

import * as THREE from 'three';
import { MOBILE } from '../device.js';

// The real Kanvas sits in a pedestrian alley: neighbour units flush with its facade, two rows of
// low shop buildings closing the plaza on both sides, and festoon lights strung across.
// Three.js coordinates: the facade is at z = -6.8, the plaza runs towards -z.
export const ALLEY = { xIn: 10, zFront: -6.8, zEnd: -19.6, h: 6.6 };

function canvasTex(w, h, draw, rx = 1, ry = 1) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = 4;
  return t;
}

function noise(g, w, h, a) {
  const img = g.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * a; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(img, 0, 0);
}

export function buildAlley(scene) {
  const grp = new THREE.Group();
  grp.name = 'ALLEY';
  const { xIn, zFront, zEnd, h } = ALLEY;
  const len = zFront - zEnd;

  const stucco = canvasTex(256, 256, (g, w, hh) => { g.fillStyle = '#d9cfbd'; g.fillRect(0, 0, w, hh); noise(g, w, hh, 10); });
  const matStucco = new THREE.MeshStandardMaterial({ map: stucco, roughness: 0.92 });
  const matCoping = new THREE.MeshStandardMaterial({ color: 0xe9e4da, roughness: 0.85 });
  const matGlass = new THREE.MeshStandardMaterial({ color: 0x1b2024, roughness: 0.12, metalness: 0.4 });
  const matFrame = new THREE.MeshStandardMaterial({ color: 0x18191a, roughness: 0.5, metalness: 0.3 });
  const matSign = new THREE.MeshStandardMaterial({ color: 0x2a2826, roughness: 0.6 });

  const box = (w, hh, d, mat, x, y, z, shadow = true) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), mat);
    m.position.set(x, y, z);
    m.castShadow = shadow; m.receiveShadow = true;
    grp.add(m);
    return m;
  };
  const uvScale = (m, sx, sy) => { // world-ish texel density on the big boxes
    const uv = m.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * sx, uv.getY(i) * sy);
  };

  for (const s of [1, -1]) {   // s = +1: +x side (screen left from the entrance), -1: the other side
    const inner = s * xIn;
    // neighbour unit flush with the Kanvas facade
    // (starts a few mm inside the Kanvas outline so no sliver of the baked wall shows between them)
    const nx0 = s > 0 ? 5.96 : -6.24, nW = Math.abs(inner - nx0);
    const nb = box(nW, h, 5.8, matStucco, (nx0 + inner) / 2, h / 2, zFront + 2.9);
    uvScale(nb, nW / 3, h / 3);
    box(nW, 0.22, 6.1, matCoping, (nx0 + inner) / 2, h + 0.11, zFront + 2.9 - 0.15);
    // its shop front (dark glass + frame) and sign band
    const sw = nW - 1.1, sx = (nx0 + inner) / 2;
    box(sw, 3.1, 0.06, matGlass, sx, 1.55, zFront - 0.03, false);
    for (const k of [-0.5, -0.17, 0.17, 0.5]) box(0.06, 3.1, 0.09, matFrame, sx + k * sw, 1.55, zFront - 0.05, false);
    box(sw + 0.06, 0.08, 0.09, matFrame, sx, 3.1, zFront - 0.05, false);
    box(1.6, 0.42, 0.06, matSign, sx, 3.75, zFront - 0.04, false);

    // the shop row closing the plaza
    const depth = 6;
    const row = box(depth, h, len, matStucco, inner + s * depth / 2, h / 2, (zFront + zEnd) / 2);
    uvScale(row, len / 3, h / 3);
    box(depth + 0.3, 0.22, len + 0.3, matCoping, inner + s * depth / 2 - s * 0.15, h + 0.11, (zFront + zEnd) / 2);
    box(0.12, 0.08, len, matCoping, inner - s * 0.04, 3.55, (zFront + zEnd) / 2, false);   // floor line
    const face = inner - s * 0.02;
    // ground-floor shop fronts and upper windows
    for (let z = zFront - 3.2; z > zEnd + 2; z -= 5.2) {
      const w = 3.2;
      box(0.05, 2.9, w, matGlass, face, 1.45, z, false);
      for (const k of [-0.5, 0, 0.5]) box(0.08, 2.9, 0.06, matFrame, face - s * 0.02, 1.45, z + k * w, false);
      box(0.08, 0.06, w, matFrame, face - s * 0.02, 2.9, z, false);
      box(0.05, 0.36, 1.3, matSign, face - s * 0.01, 3.2, z, false);
      for (const dz of [-1.3, 1.3]) {
        box(0.05, 1.35, 1.1, matGlass, face, 5.0, z + dz, false);
        box(0.07, 0.06, 1.2, matCoping, face - s * 0.02, 4.29, z + dz, false);
      }
    }
    // short return at the open end so the row reads as a solid building
    box(depth, h, 0.2, matStucco, inner + s * depth / 2, h / 2, zEnd + 0.1);
  }

  // festoon lights across the alley
  const bulbs = [], wires = [];
  const sag = 0.55, yTop = 6.0;
  for (let z = zFront - 0.9; z > zEnd + 0.4; z -= 1.25) {
    const pts = [];
    for (let i = 0; i <= 40; i++) {
      const u = i / 40, x = -xIn + 2 * xIn * u;
      const y = yTop - sag * 4 * u * (1 - u);
      pts.push(new THREE.Vector3(x, y, z));
      if (i % 1 === 0 && i > 0 && i < 40) bulbs.push(new THREE.Vector3(x, y - 0.07, z));
    }
    wires.push(...pts.slice(0, -1).flatMap((p, i) => [p, pts[i + 1]]));
  }
  const wire = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(wires), new THREE.LineBasicMaterial({ color: 0x222222 }));
  grp.add(wire);
  const bulbGeo = new THREE.SphereGeometry(0.05, MOBILE ? 6 : 10, MOBILE ? 4 : 8);
  const bulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.86, 0.6).multiplyScalar(1.25), toneMapped: false });
  const inst = new THREE.InstancedMesh(bulbGeo, bulbMat, bulbs.length);
  const M = new THREE.Matrix4();
  bulbs.forEach((p, i) => inst.setMatrixAt(i, M.makeTranslation(p.x, p.y, p.z)));
  grp.add(inst);

  scene.add(grp);
  return grp;
}

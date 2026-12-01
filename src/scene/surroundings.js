// Closes off the street around the venue: hedges, clipped trees, lamp posts and a ring of
// low-detail city blocks, all fading into the fog. Cheap procedural geometry, no downloads.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

function canvasTex(w, h, draw, repeat = [1, 1]) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  t.anisotropy = 4;
  return t;
}

let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function leafTexture() {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#3d5a2e'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) {
      const v = 40 + rnd() * 70;
      g.fillStyle = `rgb(${v * 0.62 | 0},${v * 1.05 | 0},${v * 0.48 | 0})`;
      g.beginPath();
      g.ellipse(rnd() * w, rnd() * h, 2 + rnd() * 4, 1.5 + rnd() * 2.5, rnd() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
  });
}

function facadeTexture(variant) {
  const base = ['#d9d6d0', '#c9c6c0', '#b9bcc0', '#e2ddd4'][variant % 4];
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    // one storey (3.2 m) x two bays (3 m) per tile
    const win = variant % 2 ? '#2f3a44' : '#3b4650';
    for (const x of [24, 152]) {
      g.fillStyle = win; g.fillRect(x, 60, 80, 120);
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x, 60, 80, 22);
      g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x - 4, 180, 88, 6);
    }
    g.fillStyle = 'rgba(0,0,0,0.06)'; g.fillRect(0, 250, w, 6);
  });
}

export function buildSurroundings(scene) {
  const root = new THREE.Group();
  root.name = 'SURROUNDINGS';
  const leaf = new THREE.MeshStandardMaterial({ map: leafTexture(), roughness: 0.95 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a4a3c, roughness: 0.9 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x2b2d30, roughness: 0.45, metalness: 0.6 });
  const curb = new THREE.MeshStandardMaterial({ color: 0xbdbab3, roughness: 0.85 });
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff1d6, toneMapped: false });

  // ---- hedges with a stone curb, framing the plaza (x -11.8..17.6, z -19.3..-6.9)
  const hedge = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(x1 - x0, z1 - z0);
    const g = new THREE.Group();
    const h = new THREE.Mesh(new RoundedBoxGeometry(1.0, 1.25, len, 3, 0.18), leaf.clone());
    h.material.map = leaf.map.clone(); h.material.map.repeat.set(1, len / 2); h.material.map.needsUpdate = true;
    h.position.y = 0.78;
    const c = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.18, len + 0.25), curb);
    c.position.y = 0.09;
    h.castShadow = c.receiveShadow = true;
    g.add(c, h);
    g.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2);
    g.rotation.y = ang;
    root.add(g);
  };
  hedge(-11.8, -19.3, -11.8, -6.9);          // left
  hedge(-11.8, -19.3, -2.0, -19.3);          // front, left of the gap
  hedge(3.6, -19.3, 17.6, -19.3);            // front, right of the gap (opening = way in)

  // ---- clipped (box-crowned) trees along the hedges
  const tree = (x, z, s = 1) => {
    const g = new THREE.Group();
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.09 * s, 0.12 * s, 2.4 * s, 10), trunkMat);
    t.position.y = 1.2 * s;
    const crown = new THREE.Mesh(new RoundedBoxGeometry(1.7 * s, 1.5 * s, 1.7 * s, 3, 0.45 * s), leaf);
    crown.position.y = 2.9 * s;
    t.castShadow = crown.castShadow = true;
    g.add(t, crown);
    g.position.set(x, 0, z);
    g.rotation.y = rnd() * Math.PI;
    root.add(g);
  };
  for (let z = -17.8; z <= -8; z += 3.3) tree(-10.6, z, 0.95 + rnd() * 0.12);
  for (let x = -9.5; x <= 16.5; x += 3.4) if (x < -2.6 || x > 4.2) tree(x, -18.1, 0.95 + rnd() * 0.12);

  // ---- lamp posts
  const lamp = (x, z) => {
    const g = new THREE.Group();
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 4.2, 10), metal);
    p.position.y = 2.1;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.1, 0.22), metal);
    head.position.set(0.22, 4.2, 0);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.16), lampMat);
    glow.rotation.x = Math.PI / 2; glow.position.set(0.22, 4.145, 0);
    p.castShadow = true;
    g.add(p, head, glow);
    g.position.set(x, 0, z);
    g.rotation.y = Math.atan2(-x, -z) - Math.PI / 2;
    root.add(g);
  };
  [[-8.2, -16.5], [-8.2, -10.5], [9.5, -16.8], [14.8, -11.5], [-2.6, -17.6], [4.4, -17.6]].forEach(([x, z]) => lamp(x, z));

  // ---- city blocks behind the hedges (fog softens them into a backdrop)
  const block = (x, z, w, d, h, v) => {
    const tex = facadeTexture(v);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
    tex.repeat.set(w / 6, h / 3.2);
    const side = new THREE.MeshStandardMaterial({ map: tex.clone(), roughness: 0.85 });
    side.map.repeat.set(d / 6, h / 3.2); side.map.needsUpdate = true;
    const roof = new THREE.MeshStandardMaterial({ color: 0x6f6e6b, roughness: 0.9 });
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [side, side, roof, roof, mat, mat]);
    m.position.set(x, h / 2, z);
    root.add(m);
  };
  // across the street (front)
  let x = -30;
  let v = 0;
  while (x < 40) {
    const w = 10 + rnd() * 9, h = 9 + rnd() * 13;
    block(x + w / 2, -31 - rnd() * 4, w, 12, h, v++);
    x += w + 2 + rnd() * 3;
  }
  // left side street
  for (let z = -22; z < 16; z += 14) block(-24 - rnd() * 3, z, 12, 12, 8 + rnd() * 10, v++);
  // right: neighbour building in the same white cladding as Kanvas (replaces the overlapping model unit)
  const clad = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#e4e3e0'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(0, 0, w, 3); g.fillRect(0, 0, 3, h);
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${rnd() * 0.035})`; g.fillRect(rnd() * w, rnd() * h, 2, 2); }
  });
  const nb = (x0, x1, h) => {
    const w = x1 - x0, d = 17;
    const front = new THREE.MeshStandardMaterial({ map: clad.clone(), roughness: 0.8 });
    front.map.repeat.set(w / 2.4, h / 1.6); front.map.needsUpdate = true;
    const side = new THREE.MeshStandardMaterial({ map: clad.clone(), roughness: 0.8 });
    side.map.repeat.set(d / 2.4, h / 1.6); side.map.needsUpdate = true;
    const roof = new THREE.MeshStandardMaterial({ color: 0x6f6e6b, roughness: 0.9 });
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [side, side, roof, roof, side, front]);
    m.position.set((x0 + x1) / 2, h / 2, -6.8 + d / 2);
    m.castShadow = m.receiveShadow = true;
    root.add(m);
    // dark glazing band + entrance, like a real unit
    const glass = new THREE.MeshStandardMaterial({ color: 0x1d2329, roughness: 0.15, metalness: 0.3 });
    const band = new THREE.Mesh(new THREE.BoxGeometry(w - 1.2, 0.9, 0.05), glass);
    band.position.set((x0 + x1) / 2, h - 1.6, -6.82);
    const door = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.4, 0.05), glass);
    door.position.set((x0 + x1) / 2, 1.7, -6.82);
    root.add(band, door);
  };
  nb(6.0, 18.0, 7.8);
  nb(18.0, 30.0, 7.8);
  block(40, -2, 14, 22, 10, 2);

  // asphalt street + pavement edge between plaza and blocks
  const road = new THREE.Mesh(new THREE.PlaneGeometry(140, 9), new THREE.MeshStandardMaterial({ color: 0x4a4c4f, roughness: 0.95 }));
  road.rotation.x = -Math.PI / 2;
  road.position.set(5, -0.01, -24.5);
  road.receiveShadow = true;
  root.add(road);
  const road2 = road.clone();
  road2.rotation.z = Math.PI / 2;
  road2.position.set(-17, -0.012, 0);
  root.add(road2);

  scene.add(root);
  return root;
}

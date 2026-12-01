// Procedural placeholder items. Units: metres. Origin = floor centre, front faces +Z.
// Every builder returns a THREE.Group. Meshes listed in group.userData.print accept a custom print
// (image), meshes in group.userData.screen accept image or video (unlit). group.userData.tint lists
// materials whose colour the visitor may change.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const M = {
  white: () => new THREE.MeshStandardMaterial({ color: 0xf2f1ee, roughness: 0.55 }),
  offwhite: () => new THREE.MeshStandardMaterial({ color: 0xe6e2da, roughness: 0.8 }),
  black: () => new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.45 }),
  satinBlack: () => new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.25, metalness: 0.1 }),
  alu: () => new THREE.MeshStandardMaterial({ color: 0xc9ccd1, roughness: 0.28, metalness: 1 }),
  chrome: () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.06, metalness: 1 }),
  wood: () => new THREE.MeshStandardMaterial({ color: 0xb08a5e, roughness: 0.6 }),
  fabric: (c = 0x8a8f96) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 }),
  cloth: () => new THREE.MeshStandardMaterial({ color: 0xfafafa, roughness: 0.92, side: THREE.DoubleSide }),
  print: (c = 0xdedbd5) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 }),
  screen: () => new THREE.MeshBasicMaterial({ color: 0x0d0f12, toneMapped: false }),
  glass: () => new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.02, metalness: 0, transmission: 0, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }),
  choco: () => new THREE.MeshPhysicalMaterial({ color: 0x3b1f12, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.1 }),
};
export { M as Materials };

function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
const rbox = (w, h, d, r = 0.01) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2));
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt, rb, h, s = 32) => new THREE.CylinderGeometry(rt, rb, h, s);

/** A print/screen plane facing +Z with clean 0..1 UVs. */
function plane(w, h, mat) {
  const m = mesh(new THREE.PlaneGeometry(w, h), mat);
  m.castShadow = false;
  m.userData.aspect = w / h;
  return m;
}

function group(...children) {
  const g = new THREE.Group();
  children.flat().forEach((c) => c && g.add(c));
  g.userData.print = [];
  g.userData.screen = [];
  g.userData.tint = [];
  return g;
}

// ------------------------------------------------------------------------------------------------
const B = {};

B.reception_counter = () => {
  const body = mesh(rbox(1.8, 1.02, 0.62, 0.02), M.white(), 0, 0.51, 0);
  const top = mesh(rbox(1.92, 0.04, 0.72, 0.012), M.wood(), 0, 1.04, -0.02);
  const plinth = mesh(box(1.76, 0.06, 0.58), M.satinBlack(), 0, 0.03, 0);
  const pr = plane(1.72, 0.88, M.print(0xefece6)); pr.position.set(0, 0.55, 0.3115);
  const g = group(body, top, plinth, pr);
  g.userData.print.push(pr);
  return g;
};

B.rollup = () => {
  const base = mesh(rbox(0.88, 0.08, 0.22, 0.03), M.alu(), 0, 0.04, 0);
  const pole = mesh(cyl(0.008, 0.008, 2.05), M.alu(), 0, 1.06, -0.06);
  const bar = mesh(cyl(0.012, 0.012, 0.86), M.alu(), 0, 2.09, 0.0); bar.rotation.z = Math.PI / 2;
  const back = mesh(box(0.85, 2.0, 0.004), M.print(0xbfbfbf), 0, 1.08, -0.003);
  const pr = plane(0.85, 2.0, M.print(0xf3f1ec)); pr.position.set(0, 1.08, 0.0001);
  const g = group(base, pole, bar, back, pr);
  g.userData.print.push(pr);
  return g;
};

B.beach_flag = () => {
  const s = new THREE.Shape();
  s.moveTo(0, 0); s.lineTo(0, 3.0);
  s.bezierCurveTo(0.35, 3.05, 0.75, 2.75, 0.78, 2.2);
  s.bezierCurveTo(0.8, 1.4, 0.62, 0.6, 0.55, 0); s.lineTo(0, 0);
  const geo = new THREE.ShapeGeometry(s, 24);
  // normalise uv to the shape bounding box
  geo.computeBoundingBox();
  const bb = geo.boundingBox, uv = geo.attributes.uv, pos = geo.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) - bb.min.x) / (bb.max.x - bb.min.x), (pos.getY(i) - bb.min.y) / (bb.max.y - bb.min.y));
  const mat = M.print(0xf3f1ec); mat.side = THREE.DoubleSide;
  const sail = mesh(geo, mat, 0.02, 0.35, 0); sail.userData.aspect = 0.78 / 3.0;
  const pole = mesh(cyl(0.012, 0.014, 3.4), M.alu(), 0, 1.7, 0);
  const cross = group(mesh(box(0.7, 0.03, 0.04), M.black(), 0, 0.02, 0), mesh(box(0.04, 0.03, 0.7), M.black(), 0, 0.02, 0));
  const g = group(sail, pole, cross);
  g.userData.print.push(sail);
  return g;
};

B.red_carpet = () => {
  const mat = new THREE.MeshStandardMaterial({ color: 0x8e1018, roughness: 1 });
  const c = mesh(box(1.5, 0.012, 6), mat, 0, 0.006, 0);
  c.castShadow = false;
  const top = mesh(new THREE.PlaneGeometry(1.5, 6), mat.clone(), 0, 0.0125, 0);
  top.rotation.x = -Math.PI / 2; top.castShadow = false; top.userData.aspect = 1.5 / 6;
  const g = group(c, top);
  g.userData.print.push(top);
  g.userData.tint.push(mat, top.material);
  return g;
};

B.stanchion = () => {
  const post = (x) => group(
    mesh(cyl(0.16, 0.17, 0.03, 40), M.chrome(), x, 0.015, 0),
    mesh(cyl(0.028, 0.028, 0.98), M.chrome(), x, 0.5, 0),
    mesh(new THREE.SphereGeometry(0.04, 20, 14), M.chrome(), x, 1.0, 0),
  );
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-0.75, 0.93, 0), new THREE.Vector3(0, 0.62, 0), new THREE.Vector3(0.75, 0.93, 0));
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0x7d0c14, roughness: 0.7 });
  const rope = mesh(new THREE.TubeGeometry(curve, 30, 0.018, 10), ropeMat);
  const g = group(post(-0.75), post(0.75), rope);
  g.userData.tint.push(ropeMat);
  return g;
};

B.armchair = () => {
  const mat = M.fabric(0x5c6670);
  const g = group(
    mesh(rbox(0.78, 0.16, 0.72, 0.06), mat, 0, 0.38, 0.02),
    mesh(rbox(0.78, 0.5, 0.16, 0.06), mat, 0, 0.66, -0.3),
    mesh(rbox(0.12, 0.3, 0.72, 0.05), mat, -0.39, 0.52, 0.0),
    mesh(rbox(0.12, 0.3, 0.72, 0.05), mat, 0.39, 0.52, 0.0),
    ...[[-0.33, -0.28], [0.33, -0.28], [-0.33, 0.3], [0.33, 0.3]].map(([x, z]) => mesh(cyl(0.018, 0.012, 0.3, 12), M.wood(), x, 0.15, z)),
  );
  g.userData.tint.push(mat);
  return g;
};

B.tv_stand = () => {
  const w = 1.45, h = 0.82;
  const bez = mesh(rbox(w + 0.03, h + 0.03, 0.05, 0.01), M.satinBlack(), 0, 1.45, 0);
  const sc = plane(w, h, M.screen()); sc.position.set(0, 1.45, 0.0256);
  const pole = mesh(box(0.1, 1.45, 0.06), M.alu(), 0, 0.75, -0.06);
  const base = mesh(rbox(0.8, 0.04, 0.55, 0.015), M.satinBlack(), 0, 0.02, -0.04);
  const g = group(bez, sc, pole, base);
  g.userData.screen.push(sc);
  return g;
};

B.display_table = () => {
  const cab = mesh(rbox(1.2, 0.9, 0.6, 0.01), M.white(), 0, 0.45, 0);
  const pr = plane(1.12, 0.78, M.print(0xefece6)); pr.position.set(0, 0.47, 0.3011);
  const glass = mesh(box(1.18, 0.42, 0.58), M.glass(), 0, 1.11, 0); glass.castShadow = false;
  const shelf = mesh(box(1.16, 0.012, 0.56), M.white(), 0, 0.906, 0);
  const products = [-0.4, -0.1, 0.22, 0.45].map((x, i) => mesh(rbox(0.14 + i * 0.02, 0.16 + (i % 2) * 0.12, 0.14, 0.02),
    new THREE.MeshStandardMaterial({ color: [0x2b2d42, 0xd8b26e, 0xe05a47, 0x355c7d][i], roughness: 0.35 }), x, 0.99 + (i % 2) * 0.06, 0));
  const g = group(cab, pr, glass, shelf, products);
  g.userData.print.push(pr);
  return g;
};

B.chocolate_fountain = () => {
  const table = buildClothTable(0.45, 0.76, true);
  const choco = M.choco();
  const pts = [];
  // tiered lathe profile
  const prof = [[0, 0], [0.2, 0], [0.2, 0.05], [0.16, 0.08], [0.05, 0.1], [0.05, 0.25], [0.15, 0.27], [0.14, 0.29], [0.04, 0.3], [0.04, 0.45], [0.1, 0.47], [0.09, 0.49], [0.03, 0.5], [0.03, 0.62], [0.06, 0.63], [0.0, 0.66]];
  prof.forEach(([r, y]) => pts.push(new THREE.Vector2(r, y)));
  const tower = mesh(new THREE.LatheGeometry(pts, 48), choco, 0, 0.77, 0);
  const steel = mesh(cyl(0.22, 0.24, 0.12, 48), M.chrome(), 0, 0.82, 0);
  const fruits = [];
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2, r = 0.33 + (i % 2) * 0.04;
    fruits.push(mesh(new THREE.SphereGeometry(0.022, 10, 8), new THREE.MeshStandardMaterial({ color: [0xd7263d, 0xf4d35e, 0x89c35c][i % 3], roughness: 0.5 }), Math.cos(a) * r, 0.79, Math.sin(a) * r));
  }
  return group(table, steel, tower, fruits);
};

function buildClothTable(radiusOrW, height, round, depth = 0.8) {
  const cloth = M.cloth();
  if (round) {
    const g = group(mesh(cyl(radiusOrW, radiusOrW + 0.06, height, 48), cloth, 0, height / 2, 0));
    return g;
  }
  return group(mesh(rbox(radiusOrW, height, depth, 0.015), cloth, 0, height / 2, 0));
}

B.snack_table = () => {
  const t = buildClothTable(2.0, 0.76, false, 0.8);
  const items = [];
  const platter = (x, z, col) => {
    items.push(mesh(cyl(0.17, 0.15, 0.02, 32), M.white(), x, 0.77, z));
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9, r = (i % 3) * 0.05;
      items.push(mesh(new THREE.SphereGeometry(0.028, 10, 8), new THREE.MeshStandardMaterial({ color: col, roughness: 0.6 }), x + Math.cos(a) * r, 0.795, z + Math.sin(a) * r));
    }
  };
  platter(-0.65, 0.1, 0xc48a3f); platter(0, -0.1, 0xe7c07a); platter(0.65, 0.1, 0x8c3b2a);
  items.push(mesh(cyl(0.11, 0.07, 0.09, 24), M.chrome(), -0.3, 0.81, -0.2), mesh(cyl(0.11, 0.07, 0.09, 24), M.chrome(), 0.35, 0.81, -0.22));
  for (let i = 0; i < 6; i++) items.push(mesh(cyl(0.03, 0.025, 0.12, 12), M.glass(), 0.6 + (i % 3) * 0.08, 0.82, -0.25 + Math.floor(i / 3) * 0.08));
  return group(t, items);
};

B.cocktail_table = () => {
  const pts = [[0, 1.1], [0.3, 1.1], [0.3, 1.07], [0.16, 0.95], [0.1, 0.6], [0.16, 0.2], [0.3, 0.02], [0.3, 0], [0, 0]].map(([r, y]) => new THREE.Vector2(r, y)).reverse();
  const mat = M.cloth();
  const g = group(mesh(new THREE.LatheGeometry(pts, 48), mat));
  g.userData.tint.push(mat);
  return g;
};

B.poster_frame = () => {
  const w = 0.84, h = 1.19;
  const fr = mesh(rbox(w + 0.04, h + 0.04, 0.025, 0.004), M.satinBlack(), 0, 0, 0.0125);
  const pr = plane(w, h, M.print(0xf3f1ec)); pr.position.set(0, 0, 0.0256);
  const g = group(fr, pr);
  g.userData.print.push(pr);
  g.userData.wallHeight = 1.55;
  return g;
};

B.yoga_mat = () => {
  const mat = new THREE.MeshStandardMaterial({ color: 0x6b8f71, roughness: 0.9 });
  const m = mesh(rbox(0.61, 0.006, 1.83, 0.003), mat, 0, 0.003, 0);
  const top = mesh(new THREE.PlaneGeometry(0.6, 1.82), mat.clone(), 0, 0.0062, 0);
  top.rotation.x = -Math.PI / 2; top.castShadow = false; top.userData.aspect = 0.6 / 1.82;
  const g = group(m, top);
  g.userData.print.push(top);
  g.userData.tint.push(mat, top.material);
  return g;
};

function chair(color = 0x26292e) {
  const seatMat = new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
  const leg = M.alu();
  return group(
    mesh(rbox(0.46, 0.05, 0.46, 0.02), seatMat, 0, 0.46, 0),
    mesh(rbox(0.46, 0.38, 0.04, 0.02), seatMat, 0, 0.7, -0.22),
    ...[[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]].map(([x, z]) => mesh(cyl(0.012, 0.012, 0.45, 10), leg, x, 0.225, z)),
    mesh(cyl(0.01, 0.01, 0.3, 8), leg, -0.2, 0.62, -0.21), mesh(cyl(0.01, 0.01, 0.3, 8), leg, 0.2, 0.62, -0.21),
  );
}
B.chair = () => {
  const g = chair();
  g.userData.tint.push(g.children[0].material);
  g.children[1].material = g.children[0].material;
  return g;
};
B.chair_row = () => {
  const mat = new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.7 });
  const g = group();
  for (let i = 0; i < 6; i++) {
    const c = chair(); c.position.x = (i - 2.5) * 0.56;
    c.children[0].material = mat; c.children[1].material = mat;
    g.add(c);
  }
  g.userData.tint.push(mat);
  return g;
};

B.banquet_round = () => {
  const t = buildClothTable(0.9, 0.76, true);
  const g = group(t);
  const mat = new THREE.MeshStandardMaterial({ color: 0xd9d4cb, roughness: 0.7 });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const c = chair(); c.children[0].material = mat; c.children[1].material = mat;
    c.position.set(Math.sin(a) * 1.25, 0, Math.cos(a) * 1.25);
    c.rotation.y = a + Math.PI;
    g.add(c);
  }
  g.add(mesh(cyl(0.06, 0.08, 0.25, 20), M.glass(), 0, 0.89, 0));
  g.add(mesh(new THREE.SphereGeometry(0.1, 16, 12), new THREE.MeshStandardMaterial({ color: 0xe9d8a6, roughness: 0.8 }), 0, 1.05, 0));
  g.userData.tint.push(mat);
  return g;
};

B.long_table = () => group(buildClothTable(2.4, 0.76, false, 0.8));

B.pedestal = () => {
  const p = mesh(rbox(0.4, 1.0, 0.4, 0.006), M.white(), 0, 0.5, 0);
  const pr = plane(0.38, 0.6, M.print(0xf1efea)); pr.position.set(0, 0.45, 0.2011);
  const prodMat = new THREE.MeshPhysicalMaterial({ color: 0xc8a165, roughness: 0.25, metalness: 0.6, clearcoat: 0.6 });
  const prod = mesh(rbox(0.16, 0.24, 0.16, 0.03), prodMat, 0, 1.12, 0);
  const g = group(p, pr, prod);
  g.userData.print.push(pr);
  g.userData.tint.push(prodMat);
  return g;
};

B.pedestal_set = () => {
  const g = group();
  [[-0.5, 0.6], [0, 0.9], [0.5, 1.2]].forEach(([x, h], i) => {
    g.add(mesh(rbox(0.4, h, 0.4, 0.006), M.white(), x, h / 2, 0));
    g.add(mesh(i === 1 ? new THREE.SphereGeometry(0.09, 32, 20) : rbox(0.14, 0.2, 0.14, 0.02),
      new THREE.MeshPhysicalMaterial({ color: [0x1d3557, 0xe63946, 0xf1c453][i], roughness: 0.3, clearcoat: 0.5 }), x, h + 0.1, 0));
  });
  return g;
};

B.podium_round = () => {
  const ledMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const g = group(
    mesh(cyl(1.5, 1.5, 0.2, 96), M.satinBlack(), 0, 0.1, 0),
    mesh(new THREE.TorusGeometry(1.48, 0.008, 6, 128), ledMat, 0, 0.015, 0),
  );
  g.children[1].rotation.x = Math.PI / 2;
  g.userData.tint.push(ledMat);
  return g;
};

function car(paint) {
  const g = new THREE.Group();
  // side silhouette extruded across the width
  const s = new THREE.Shape();
  s.moveTo(-2.3, 0.32);
  s.bezierCurveTo(-2.35, 0.55, -2.3, 0.7, -2.05, 0.74);
  s.lineTo(-0.95, 0.82);
  s.bezierCurveTo(-0.6, 1.25, 0.35, 1.32, 0.75, 1.12);
  s.lineTo(1.55, 0.86);
  s.bezierCurveTo(2.15, 0.8, 2.32, 0.68, 2.33, 0.48);
  s.lineTo(2.3, 0.32);
  s.lineTo(-2.3, 0.32);
  const body = new THREE.ExtrudeGeometry(s, { depth: 1.7, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.06, bevelSegments: 6, curveSegments: 24 });
  body.translate(0, 0, -0.85);
  const bm = new THREE.Mesh(body, paint); bm.castShadow = true; g.add(bm);
  // glasshouse
  const w = new THREE.Shape();
  w.moveTo(-0.82, 0.86); w.bezierCurveTo(-0.52, 1.2, 0.3, 1.26, 0.66, 1.1); w.lineTo(1.25, 0.9); w.lineTo(-0.82, 0.86);
  const wg = new THREE.ExtrudeGeometry(w, { depth: 1.72, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.02, bevelSegments: 3 });
  wg.translate(0, 0.02, -0.86);
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0c1116, roughness: 0.05, metalness: 0.2, clearcoat: 1 });
  const wm = new THREE.Mesh(wg, glass); g.add(wm);
  const tyre = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 });
  const rim = M.chrome();
  for (const [x, z] of [[-1.45, 0.8], [1.45, 0.8], [-1.45, -0.8], [1.45, -0.8]]) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.26, 40), tyre);
    t.rotation.x = Math.PI / 2; t.position.set(x, 0.36, z); t.castShadow = true; g.add(t);
    const r = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.27, 24), rim);
    r.rotation.x = Math.PI / 2; r.position.set(x, 0.36, z); g.add(r);
  }
  const lightMat = new THREE.MeshBasicMaterial({ color: 0xfff6e0, toneMapped: false });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2030, toneMapped: false });
  for (const z of [-0.6, 0.6]) {
    const hl = new THREE.Mesh(rbox(0.05, 0.08, 0.38, 0.02), lightMat); hl.position.set(2.36, 0.62, z); g.add(hl);
    const tl = new THREE.Mesh(rbox(0.05, 0.07, 0.4, 0.02), tailMat); tl.position.set(-2.36, 0.68, z); g.add(tl);
  }
  return g;
}
B.car_podium = () => {
  const paint = new THREE.MeshPhysicalMaterial({ color: 0xb3121d, roughness: 0.25, metalness: 0.6, clearcoat: 1, clearcoatRoughness: 0.05 });
  const pod = B.podium_round();
  pod.scale.set(1.55, 1.25, 1.55);
  const c = car(paint); c.position.y = 0.25; c.rotation.y = -0.5;
  const g = group(pod, c);
  g.userData.tint.push(paint);
  g.userData.spin = c; // slowly rotating turntable
  return g;
};

B.stage = () => {
  const top = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.95 });
  const riser = mesh(box(4, 0.4, 2), M.satinBlack(), 0, 0.2, 0);
  const deck = mesh(box(4.02, 0.012, 2.02), top, 0, 0.406, 0);
  const pr = plane(3.96, 0.36, M.print(0x222222)); pr.position.set(0, 0.2, 1.0011);
  const steps = mesh(box(0.9, 0.2, 0.35), M.satinBlack(), 1.4, 0.1, 1.18);
  const g = group(riser, deck, pr, steps);
  g.userData.print.push(pr);
  return g;
};

B.lectern = () => {
  const body = mesh(rbox(0.6, 1.1, 0.42, 0.01), M.white(), 0, 0.55, 0);
  const top = mesh(box(0.66, 0.03, 0.5), M.wood(), 0, 1.15, -0.02); top.rotation.x = -0.18;
  const pr = plane(0.56, 0.9, M.print(0xf1efea)); pr.position.set(0, 0.56, 0.2111);
  const mic = mesh(cyl(0.004, 0.004, 0.35, 8), M.black(), 0.18, 1.32, 0.1); mic.rotation.x = 0.5;
  const g = group(body, top, pr, mic);
  g.userData.print.push(pr);
  return g;
};

B.bean_bag = () => {
  const geo = new THREE.SphereGeometry(0.45, 40, 28);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let y = p.getY(i);
    const k = y < 0 ? 1.15 : 0.95;
    p.setXYZ(i, p.getX(i) * k, Math.max(y * 0.7, -0.29), p.getZ(i) * k);
  }
  geo.computeVertexNormals();
  const mat = M.fabric(0xd27d2d);
  const m = mesh(geo, mat, 0, 0.3, 0);
  const g = group(m);
  g.userData.tint.push(mat);
  return g;
};

B.led_letters = () => {
  // free-standing illuminated sign box with print, e.g. logo light box
  const frame = mesh(rbox(1.6, 0.9, 0.12, 0.02), M.satinBlack(), 0, 1.6, 0);
  const sc = plane(1.5, 0.8, new THREE.MeshBasicMaterial({ color: 0xf5f3ee, toneMapped: false })); sc.position.set(0, 1.6, 0.061);
  const legs = [-0.6, 0.6].map((x) => mesh(box(0.05, 1.15, 0.05), M.satinBlack(), x, 0.58, -0.02));
  const feet = [-0.6, 0.6].map((x) => mesh(box(0.08, 0.03, 0.5), M.satinBlack(), x, 0.015, 0));
  const g = group(frame, sc, legs, feet);
  g.userData.screen.push(sc);
  return g;
};

export const Builders = B;

/** Build a procedural item by key. */
export function buildProcedural(key) {
  const f = B[key];
  if (!f) throw new Error('Unknown procedural item ' + key);
  const g = f();
  g.userData.print ??= [];
  g.userData.screen ??= [];
  g.userData.tint ??= [];
  return g;
}

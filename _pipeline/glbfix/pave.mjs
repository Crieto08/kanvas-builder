// Bake a world-aligned patch of the baked plaza (lightmap) into a tile for the street extension.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import jpeg from 'jpeg-js';
import fs from 'fs';
const [,, glb, lm, out, X0s, Z0s, SIZEs, PXs] = process.argv;
const X0 = +X0s, Z0 = +Z0s, SIZE = +SIZEs, PX = +PXs;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() });
const doc = await io.read(glb);
const img = jpeg.decode(fs.readFileSync(lm), { useTArray: true, maxMemoryUsageInMB: 2048 });
const tris = [];
for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
  const node = doc.getRoot().listNodes().find(n => n.getMesh() === mesh); const M = node.getWorldMatrix();
  const P = prim.getAttribute('POSITION'), UV = prim.getAttribute('TEXCOORD_0'), I = prim.getIndices();
  const W = (i) => { const p = P.getElement(i, []); return [0, 1, 2].map(r => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r]); };
  for (let t = 0; t < I.getCount() / 3; t++) {
    const ids = [0, 1, 2].map(k => I.getScalar(t * 3 + k)); const w = ids.map(W);
    const mnx = Math.min(...w.map(p => p[0])), mxx = Math.max(...w.map(p => p[0])), mnz = Math.min(...w.map(p => p[2])), mxz = Math.max(...w.map(p => p[2]));
    if (mxx < X0 || mnx > X0 + SIZE || mxz < Z0 || mnz > Z0 + SIZE) continue;
    if (Math.max(...w.map(p => p[1])) > 0.05) continue;
    tris.push({ w, uv: ids.map(i => UV.getElement(i, [])) });
  }
}
console.log('tris', tris.length);
const N = Math.round(SIZE * PX), data = Buffer.alloc(N * N * 4);
let miss = 0;
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const x = X0 + (i + 0.5) / PX, z = Z0 + (j + 0.5) / PX;
  let col = null;
  for (const T of tris) {
    const [a, b, c] = T.w; const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]); if (!d) continue;
    const l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d, l3 = 1 - l1 - l2;
    if (l1 < -1e-5 || l2 < -1e-5 || l3 < -1e-5) continue;
    const u = l1 * T.uv[0][0] + l2 * T.uv[1][0] + l3 * T.uv[2][0], v = l1 * T.uv[0][1] + l2 * T.uv[1][1] + l3 * T.uv[2][1];
    // bilinear
    const fx = u * img.width - 0.5, fy = v * img.height - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy), ax = fx - x0, ay = fy - y0;
    const g = (xx, yy) => { xx = Math.min(img.width - 1, Math.max(0, xx)); yy = Math.min(img.height - 1, Math.max(0, yy)); const k = (yy * img.width + xx) * 4; return [img.data[k], img.data[k + 1], img.data[k + 2]]; };
    const p00 = g(x0, y0), p10 = g(x0 + 1, y0), p01 = g(x0, y0 + 1), p11 = g(x0 + 1, y0 + 1);
    col = [0, 1, 2].map(k => (p00[k] * (1 - ax) + p10[k] * ax) * (1 - ay) + (p01[k] * (1 - ax) + p11[k] * ax) * ay);
    break;
  }
  if (!col) { miss++; col = [128, 128, 128]; }
  const o = (j * N + i) * 4; data[o] = col[0]; data[o + 1] = col[1]; data[o + 2] = col[2]; data[o + 3] = 255;
}
console.log('miss', miss, 'N', N);
// row 0 of the image = smallest z
fs.writeFileSync(out, jpeg.encode({ data, width: N, height: N }, 90).data);

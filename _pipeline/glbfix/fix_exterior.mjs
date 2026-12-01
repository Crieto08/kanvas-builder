// Clean the baked exterior GLB:
//  1) drop the inward-facing sheet in front of the facade top band (baked black, seen from outside)
//  2) coplanar overlapping triangles z-fight (dithered black streaks): push the darker-baked copy 4 mm back
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import jpeg from 'jpeg-js';
import fs from 'fs';
const [,, inGlb, lmJpg, outGlb] = process.argv;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(), 'draco3d.encoder': await draco3d.createEncoderModule() });
const doc = await io.read(inGlb);
const img = jpeg.decode(fs.readFileSync(lmJpg), { useTArray: true, maxMemoryUsageInMB: 2048 });
const lumUV = (u, v) => { const x = Math.min(img.width - 1, Math.max(0, Math.floor(u * img.width))), y = Math.min(img.height - 1, Math.max(0, Math.floor(v * img.height))); const i = (y * img.width + x) * 4; return img.data[i] * 0.3 + img.data[i + 1] * 0.59 + img.data[i + 2] * 0.11; };
let st = { tris: 0, inward: 0, pushed: 0, pairs: 0 };
for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
  const node = doc.getRoot().listNodes().find(n => n.getMesh() === mesh);
  const M = node.getWorldMatrix();
  const Minv = (() => { // inverse of affine (uniform scale assumed, from node TRS)
    const s = node.getScale(), r = node.getRotation(), t = node.getTranslation();
    return { s, r, t };
  })();
  const P = prim.getAttribute('POSITION'), UV = prim.getAttribute('TEXCOORD_0'), I = prim.getIndices();
  const W = (i) => { const p = P.getElement(i, []); return [0, 1, 2].map(r => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r]); };
  const nT = I.getCount() / 3; st.tris += nT;
  const T = [];
  for (let t = 0; t < nT; t++) {
    const ids = [0, 1, 2].map(k => I.getScalar(t * 3 + k));
    const w = ids.map(W);
    const e1 = w[1].map((x, i) => x - w[0][i]), e2 = w[2].map((x, i) => x - w[0][i]);
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const L = Math.hypot(...n); const area = L / 2;
    T.push({ t, ids, w, n: L ? n.map(x => x / L) : [0, 0, 0], area, uv: ids.map(i => UV.getElement(i, [])), keep: true });
  }
  // 1) inward sheet
  for (const o of T) {
    const c = [0, 1, 2].map(i => (o.w[0][i] + o.w[1][i] + o.w[2][i]) / 3);
    if (o.n[2] > 0.5 && c[2] < -6.74 && c[2] > -6.95 && c[0] > -6.5 && c[0] < 6.2 && c[1] > 0.2) { o.keep = false; st.inward++; }
  }
  // 2) coplanar overlaps on axis-aligned planes
  const groups = new Map();
  for (const o of T) {
    if (!o.keep || o.area < 0.01) continue;
    const ax = o.n.findIndex(v => Math.abs(v) > 0.995); if (ax < 0) continue;
    const d = o.w[0][ax];
    const key = ax + (o.n[ax] > 0 ? '+' : '-') + Math.round(d / 0.004);
    for (const k of [key, ax + (o.n[ax] > 0 ? '+' : '-') + (Math.round(d / 0.004) + 1)]) { if (!groups.has(k)) groups.set(k, []); }
    groups.get(key).push(o); o.ax = ax;
  }
  const bary = (o, a, b, p, q) => { // 2D in plane axes a,b
    const A = o.w[0], B = o.w[1], C = o.w[2];
    const d = (B[b] - C[b]) * (A[a] - C[a]) + (C[a] - B[a]) * (A[b] - C[b]); if (Math.abs(d) < 1e-12) return null;
    const l1 = ((B[b] - C[b]) * (p - C[a]) + (C[a] - B[a]) * (q - C[b])) / d, l2 = ((C[b] - A[b]) * (p - C[a]) + (A[a] - C[a]) * (q - C[b])) / d, l3 = 1 - l1 - l2;
    return (l1 > 0.002 && l2 > 0.002 && l3 > 0.002) ? [l1, l2, l3] : null;
  };
  const lumAt = (o, l) => lumUV(l[0] * o.uv[0][0] + l[1] * o.uv[1][0] + l[2] * o.uv[2][0], l[0] * o.uv[0][1] + l[1] * o.uv[1][1] + l[2] * o.uv[2][1]);
  const keys = [...groups.keys()];
  const merged = new Map();
  for (const k of keys) { const [axs, n] = [k.slice(0, 2), +k.slice(2)]; const base = axs + Math.floor(n / 2); if (!merged.has(base)) merged.set(base, []); merged.get(base).push(...groups.get(k)); }
  for (const list of merged.values()) {
    if (list.length < 2) continue;
    const ax = list[0].ax, a = (ax + 1) % 3, b = (ax + 2) % 3;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const o1 = list[i], o2 = list[j];
      if (Math.abs(o1.w[0][ax] - o2.w[0][ax]) > 0.004) continue;
      const bb = (o) => [Math.min(...o.w.map(p => p[a])), Math.max(...o.w.map(p => p[a])), Math.min(...o.w.map(p => p[b])), Math.max(...o.w.map(p => p[b]))];
      const B1 = bb(o1), B2 = bb(o2);
      const x0 = Math.max(B1[0], B2[0]), x1 = Math.min(B1[1], B2[1]), y0 = Math.max(B1[2], B2[2]), y1 = Math.min(B1[3], B2[3]);
      if (x1 - x0 < 0.01 || y1 - y0 < 0.01) continue;
      let s1 = 0, s2 = 0, n = 0;
      for (let u = 0; u <= 6; u++) for (let v = 0; v <= 6; v++) {
        const p = x0 + (x1 - x0) * (u + 0.5) / 7.5, q = y0 + (y1 - y0) * (v + 0.5) / 7.5;
        const l1 = bary(o1, a, b, p, q), l2 = bary(o2, a, b, p, q);
        if (l1 && l2) { s1 += lumAt(o1, l1); s2 += lumAt(o2, l2); n++; }
      }
      if (n < 2) continue;
      st.pairs++;
      const dark = s1 < s2 ? o1 : o2;
      if (Math.abs(s1 - s2) / n < 8) continue;
      if (!dark.pushed) { dark.pushed = true; st.pushed++; if (process.env.V) console.log('push', ax, dark.w.map(p => p.map(x => x.toFixed(2)).join(',')).join(' | '), (s1 / n).toFixed(0), (s2 / n).toFixed(0)); }
    }
  }
  // rebuild non-indexed so pushed triangles get their own vertices
  const m = [[M[0], M[4], M[8]], [M[1], M[5], M[9]], [M[2], M[6], M[10]]];
  const det = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const inv = [
    [(m[1][1] * m[2][2] - m[1][2] * m[2][1]) / det, (m[0][2] * m[2][1] - m[0][1] * m[2][2]) / det, (m[0][1] * m[1][2] - m[0][2] * m[1][1]) / det],
    [(m[1][2] * m[2][0] - m[1][0] * m[2][2]) / det, (m[0][0] * m[2][2] - m[0][2] * m[2][0]) / det, (m[0][2] * m[1][0] - m[0][0] * m[1][2]) / det],
    [(m[1][0] * m[2][1] - m[1][1] * m[2][0]) / det, (m[0][1] * m[2][0] - m[0][0] * m[2][1]) / det, (m[0][0] * m[1][1] - m[0][1] * m[1][0]) / det]];
  const kept = T.filter(o => o.keep);
  for (const sem of prim.listSemantics()) {
    const A = prim.getAttribute(sem), sz = A.getElementSize();
    const arr = new Float32Array(kept.length * 3 * sz); let k = 0;
    for (const o of kept) for (const id of o.ids) {
      const e = A.getElement(id, []);
      if (sem === 'POSITION' && o.pushed) {
        const dw = o.n.map(x => -x * 0.004);
        const dl = inv.map(r => r[0] * dw[0] + r[1] * dw[1] + r[2] * dw[2]);
        e[0] += dl[0]; e[1] += dl[1]; e[2] += dl[2];
      }
      arr.set(e, k); k += sz;
    }
    A.setArray(arr);
    A.setNormalized(false);
  }
  I.setArray(new Uint32Array(kept.length * 3).map((_, i) => i));
}
console.log(st);
if (outGlb) await io.write(outGlb, doc);

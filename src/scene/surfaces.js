import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { fittedTexture } from './content.js';

/**
 * Fixed venue surfaces that show content: projection walls + floor, lobby TV and kiosk,
 * and the lobby wall slot (banner / nothing / two framed pictures).
 * Each starts with a ready-made graphic (free); custom uploads are charged in the quote.
 */
export class Surfaces extends EventTarget {
  constructor(viewer) {
    super();
    this.v = viewer;
    this.list = {};
    this.group = new THREE.Group();
    viewer.scene.add(this.group);
    this.wallMode = 'banner';
    const defs = viewer.surfaceDefs || {};
    for (const [key, d] of Object.entries(defs)) {
      const n = new THREE.Vector3(...d.normal).normalize();
      const up = new THREE.Vector3(...d.up).normalize();
      const right = new THREE.Vector3().crossVectors(up, n).normalize();
      const geo = new THREE.PlaneGeometry(d.width, d.height);
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.matrix.makeBasis(right, up, n).setPosition(...d.center);
      mesh.matrixAutoUpdate = false;
      mesh.visible = false;
      mesh.renderOrder = 2;
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineDashedMaterial({ color: 0xff5a1f, dashSize: 0.12, gapSize: 0.08, toneMapped: false, depthTest: false }));
      edges.computeLineDistances();
      edges.matrix.copy(mesh.matrix);
      edges.matrixAutoUpdate = false;
      edges.visible = false;
      edges.renderOrder = 20;
      this.group.add(mesh, edges);
      this.list[key] = { key, def: d, mesh, edges, kind: d.kind, zone: d.zone, label: d.label, aspect: d.width / d.height, content: null, fit: 'cover' };
    }
    this.buildWallSlot(viewer.specials?.banner);
  }

  /** Lobby wall: the existing banner, or two framed pictures in its place. */
  buildWallSlot(bannerRoot) {
    if (!bannerRoot) return;
    const meshes = [];
    bannerRoot.traverse((o) => { if (o.isMesh) { o.userData.origMat = o.material; meshes.push(o); } });
    this.bannerRoot = bannerRoot;
    this.list.banner_lobby = { key: 'banner_lobby', meshes, kind: 'print', zone: 'lobby', label: 'Lobby wall banner', aspect: null, content: null, fit: 'stretch', special: true, slot: 'banner' };

    const bb = new THREE.Box3().setFromObject(bannerRoot);
    const c = bb.getCenter(new THREE.Vector3());
    this.frames = new THREE.Group();
    const W = 1.0, H = 1.32;
    [-0.62, 0.62].forEach((dz, i) => {
      const g = new THREE.Group();
      const frame = new THREE.Mesh(new RoundedBoxGeometry(W + 0.06, H + 0.06, 0.03, 2, 0.006), new THREE.MeshStandardMaterial({ color: 0x111112, roughness: 0.35 }));
      frame.position.z = 0.015;
      frame.castShadow = true;
      const mat = new THREE.MeshBasicMaterial({ color: 0xe9e7e2, toneMapped: false });
      const pic = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat);
      pic.position.z = 0.0315;
      g.add(frame, pic);
      g.position.set(bb.min.x - 0.004, c.y + 0.05, c.z + dz);
      g.rotation.y = -Math.PI / 2;
      this.frames.add(g);
      const key = `frame_${i + 1}`;
      this.list[key] = { key, pic, kind: 'print', zone: 'lobby', label: `Framed picture ${i + 1}`, aspect: W / H, content: null, fit: 'cover', slot: 'frames' };
    });
    this.frames.visible = false;
    this.v.scene.add(this.frames);
  }

  keys() { return Object.keys(this.list); }

  /** Surfaces that currently exist in the venue (depends on the lobby wall choice). */
  active() {
    return Object.values(this.list).filter((s) => !s.slot || s.slot === this.wallMode);
  }

  setWallMode(mode) {
    this.wallMode = mode;
    if (this.bannerRoot) this.bannerRoot.visible = mode === 'banner';
    if (this.frames) this.frames.visible = mode === 'frames';
    this.dispatchEvent(new Event('change'));
  }

  set(key, content, fit) {
    const s = this.list[key];
    if (!s) return;
    if (fit) s.fit = fit;
    s.content = content;
    if (s.meshes) {
      s.meshes.forEach((m) => {
        if (!content) { m.material = m.userData.origMat; return; }
        const t = fittedTexture(content, null, 'stretch');
        t.flipY = false;
        m.material = new THREE.MeshStandardMaterial({ map: t, roughness: 0.7, side: THREE.DoubleSide });
      });
    } else if (s.pic) {
      const m = s.pic.material;
      m.map = content ? fittedTexture(content, s.aspect, s.fit) : null;
      m.color.set(content ? 0xffffff : 0xe9e7e2);
      m.needsUpdate = true;
    } else {
      const m = s.mesh.material;
      m.map = content ? fittedTexture(content, s.aspect, s.fit) : null;
      m.needsUpdate = true;
      s.mesh.visible = !!content;
    }
    this.dispatchEvent(new Event('change'));
  }

  setFit(key, fit) {
    const s = this.list[key];
    if (s?.content) this.set(key, s.content, fit);
  }

  hasProjection() {
    return Object.values(this.list).some((s) => s.kind === 'projection' && s.content);
  }

  highlight(keys) {
    for (const s of Object.values(this.list)) if (s.edges) s.edges.visible = keys.includes(s.key);
  }

  syncVideos() {
    const vids = new Set();
    for (const s of Object.values(this.list)) if (s.content?.video) vids.add(s.content.video);
    vids.forEach((v) => { v.currentTime = 0; v.play().catch(() => {}); });
  }

  focusView(key) {
    const s = this.list[key];
    let c, n, w;
    if (s?.def) { c = new THREE.Vector3(...s.def.center); n = new THREE.Vector3(...s.def.normal); w = s.def.width; }
    else if (s?.slot && this.bannerRoot) {
      const bb = new THREE.Box3().setFromObject(this.bannerRoot);
      c = bb.getCenter(new THREE.Vector3()); n = new THREE.Vector3(-1, 0, 0); w = 2.4;
    } else return null;
    if (Math.abs(n.y) > 0.9) return { eye: [c.x, 1.65, c.z - 4.8], target: [c.x, 0, c.z + 1.5] };
    const eye = c.clone().addScaledVector(n, Math.min(7.5, Math.max(1.8, w * 0.6)));
    eye.y = 1.6;
    return { eye: eye.toArray(), target: c.toArray() };
  }

  serialize() {
    const out = { wall: this.wallMode, s: {} };
    for (const s of Object.values(this.list)) out.s[s.key] = s.content?.preset ? { p: s.content.preset, f: s.fit } : s.content ? { custom: true } : null;
    return out;
  }
}

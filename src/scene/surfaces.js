import * as THREE from 'three';
import { fittedTexture } from './content.js';

/** Fixed venue surfaces that accept custom content (projection walls, floor, screens, prints). */
export class Surfaces extends EventTarget {
  constructor(viewer) {
    super();
    this.v = viewer;
    this.list = {};
    this.group = new THREE.Group();
    viewer.scene.add(this.group);
    const defs = viewer.surfaceDefs || {};
    for (const [key, d] of Object.entries(defs)) {
      const n = new THREE.Vector3(...d.normal).normalize();
      const up = new THREE.Vector3(...d.up).normalize();
      const right = new THREE.Vector3().crossVectors(up, n).normalize();
      const geo = new THREE.PlaneGeometry(d.width, d.height);
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, side: THREE.FrontSide });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.matrix.makeBasis(right, up, n).setPosition(...d.center);
      mesh.matrixAutoUpdate = false;
      mesh.visible = false;
      mesh.renderOrder = 2;
      // dashed outline shown while choosing content
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineDashedMaterial({ color: 0xff5a1f, dashSize: 0.12, gapSize: 0.08, toneMapped: false, depthTest: false }));
      edges.computeLineDistances();
      edges.matrix.copy(mesh.matrix);
      edges.matrixAutoUpdate = false;
      edges.visible = false;
      edges.renderOrder = 20;
      this.group.add(mesh, edges);
      this.list[key] = { key, def: d, mesh, edges, kind: d.kind, zone: d.zone, label: d.label, aspect: d.width / d.height, content: null, fit: 'cover' };
    }
    // prints on special venue objects (exported separately from Blender)
    const sp = viewer.specials || {};
    const addSpecial = (key, root, matName, label, zone) => {
      if (!root) return;
      const meshes = [];
      root.traverse((o) => { if (o.isMesh && (o.material.name === matName || !matName)) meshes.push(o); });
      if (!meshes.length) return;
      meshes.forEach((m) => { m.userData.origMat = m.material; });
      this.list[key] = { key, meshes, kind: 'print', zone, label, aspect: null, content: null, fit: 'stretch', special: true };
    };
    addSpecial('banner_lobby', sp.banner, null, { hu: 'Előtéri molinó (falon)', en: 'Lobby banner (wall)' }, 'lobby');
    addSpecial('bframe_entrance', sp.bframe_entrance, 'Material #86', { hu: 'Bejárati B-Frame tábla', en: 'Entrance B-Frame sign' }, 'entrance');
  }

  keys() { return Object.keys(this.list); }

  set(key, content, fit) {
    const s = this.list[key];
    if (!s) return;
    if (fit) s.fit = fit;
    s.content = content;
    if (s.special) {
      s.meshes.forEach((m) => {
        if (!content) { m.material = m.userData.origMat; return; }
        const t = fittedTexture(content, null, 'stretch');
        t.flipY = false;
        m.material = content.kind === 'video'
          ? new THREE.MeshBasicMaterial({ map: t, toneMapped: false, side: THREE.DoubleSide })
          : new THREE.MeshStandardMaterial({ map: t, roughness: 0.65, side: THREE.DoubleSide });
      });
    } else {
      const m = s.mesh.material;
      m.map?.dispose();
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

  highlight(keys) {
    for (const s of Object.values(this.list)) if (s.edges) s.edges.visible = keys.includes(s.key);
  }

  /** Re-start every playing video at frame 0 so walls run in sync. */
  syncVideos() {
    const vids = new Set();
    for (const s of Object.values(this.list)) if (s.content?.video) vids.add(s.content.video);
    vids.forEach((v) => { v.currentTime = 0; v.play().catch(() => {}); });
  }

  focusView(key) {
    const s = this.list[key];
    if (!s?.def) return null;
    const c = new THREE.Vector3(...s.def.center), n = new THREE.Vector3(...s.def.normal);
    if (Math.abs(n.y) > 0.9) return { eye: [c.x, 1.65, c.z - 4.8], target: [c.x, 0, c.z + 1.5] };
    const dist = Math.min(7.5, Math.max(1.6, s.def.width * 0.55));
    const eye = c.clone().addScaledVector(n, dist);
    eye.y = Math.max(1.5, Math.min(1.7, c.y));
    return { eye: eye.toArray(), target: c.toArray() };
  }
}

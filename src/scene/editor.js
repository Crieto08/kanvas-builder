import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { buildProcedural } from './items.js';
import { clampToZones, zoneAt } from '../data/zones.js';
import { fittedTexture } from './content.js';
import { MOBILE, MAX_MODEL_TEX, limitImage } from '../device.js';

const isTyping = () => ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);

/** Places, selects and transforms the visitor's own items. Venue geometry is never editable. */
export class Editor extends EventTarget {
  constructor(viewer, catalog) {
    super();
    this.v = viewer;
    this.defs = new Map(catalog.items.map((d) => [d.id, d]));
    this.items = [];
    this.selected = null;
    this.placing = null;
    this.uid = 1;
    this.root = new THREE.Group();
    this.root.name = 'USER_ITEMS';
    viewer.scene.add(this.root);
    this.templates = new Map();
    this.lastNdc = new THREE.Vector2(0, -0.2);

    const tc = (this.tc = new TransformControls(viewer.camera, viewer.renderer.domElement));
    tc.setSize(0.85);
    tc.setRotationSnap(THREE.MathUtils.degToRad(15));
    viewer.scene.add(tc.getHelper());
    tc.addEventListener('dragging-changed', (e) => {
      this.dragging = e.value;
      if (!e.value) this.emit('change');
    });
    tc.addEventListener('objectChange', () => this.constrain(this.selected));
    viewer.isGizmoBusy = () => this.dragging || (!!tc.object && tc.axis !== null);
    viewer.addEventListener('mode', () => { tc.camera = viewer.activeCamera; });
    viewer.addEventListener('tap', (e) => this.onTap(e.detail.ndc));

    const el = viewer.renderer.domElement;
    el.addEventListener('pointermove', (e) => {
      this.lastNdc = viewer.ndcFromEvent(e);
      if (this.placing) this.updateGhost(this.lastNdc);
    });
    window.addEventListener('keydown', (e) => this.onKey(e));
    viewer.tickers.add((dt) => {
      for (const it of this.items) if (it.obj.userData.spin && it.spin !== false) it.obj.userData.spin.rotation.y += dt * 0.25;
    });
  }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }

  // ------------------------------------------------------------------ model creation
  async template(path) {
    if (!this.templates.has(path)) {
      this.templates.set(path, this.v.loadGLB(path).then((g) => {
        if (MOBILE) {
          // phones: shrink model textures so the GPU memory budget holds
          const seen = new Set();
          g.scene.traverse((o) => {
            if (!o.isMesh) return;
            for (const m of [].concat(o.material)) {
              for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap']) {
                const t = m[k];
                if (!t || seen.has(t) || !t.image) continue;
                seen.add(t);
                const img = limitImage(t.image, MAX_MODEL_TEX);
                if (img !== t.image) { t.image = img; t.needsUpdate = true; }
              }
              // normal/roughness detail is invisible at phone size: skip those uploads entirely
              if (m.normalMap) { m.normalMap = null; m.needsUpdate = true; }
            }
          });
        }
        return g.scene;
      }));
    }
    return this.templates.get(path);
  }

  async instantiate(def) {
    let inner;
    const targets = { print: [], screen: [] };
    if (def.model.startsWith('proc:')) {
      inner = buildProcedural(def.model.slice(5));
      targets.print = inner.userData.print;
      targets.screen = inner.userData.screen;
    } else {
      const tpl = await this.template((MOBILE && def.modelMobile ? def.modelMobile : def.model).slice(4));
      inner = tpl.clone(true);
      inner.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true;
        o.receiveShadow = true;
        o.material = o.material.clone();
        const n = o.material.name;
        if (def.print?.includes(n)) targets.print.push(o);
        if (def.screen?.includes(n)) targets.screen.push(o);
        // only real cut-out foliage gets alpha testing (fabrics flagged as BLEND get holes otherwise)
        if (o.material.transparent && o.material.map && /leaf|leaves|plant|palm|pritch|dracaena|calathea|tree|bark|branch|la(\.|$)/i.test(o.material.name)) {
          o.material.transparent = false; o.material.alphaTest = 0.45; o.material.side = THREE.DoubleSide;
        } else if (o.material.transparent && o.material.opacity >= 0.99) {
          o.material.transparent = false;
        }
      });
      if (def.mount === 'wall') this.orientWall(inner, targets.print[0]);
    }
    // normalise pivot: floor items -> bottom centre, wall items -> back centre
    const holder = new THREE.Group();
    holder.add(inner);
    inner.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(inner);
    const c = bb.getCenter(new THREE.Vector3());
    if (def.mount === 'wall') {
      if (!def.model.startsWith('proc:')) inner.position.sub(new THREE.Vector3(c.x, c.y, bb.min.z));
      holder.userData.wallHeight = inner.userData.wallHeight || 1.5;
    } else if (!def.model.startsWith('proc:')) {
      inner.position.sub(new THREE.Vector3(c.x, bb.min.y, c.z));
    }
    // GLB items that should carry a graphic but have no printable material get a back panel
    if (def.model.startsWith('glb:') && def.print?.length && !targets.print.length) {
      const b2 = new THREE.Box3().setFromObject(holder);
      const s = b2.getSize(new THREE.Vector3()), c = b2.getCenter(new THREE.Vector3());
      const w = Math.max(0.2, s.x - 0.07), h = Math.max(0.2, s.y - 0.09);
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ color: 0xeceae5, roughness: 0.75, side: THREE.DoubleSide }));
      panel.position.set(c.x, b2.min.y + 0.045 + h / 2, b2.min.z + 0.03);
      panel.userData.aspect = w / h;
      panel.userData.planeUV = true;
      panel.receiveShadow = true;
      holder.add(panel);
      targets.print.push(panel);
    }
    holder.userData.spin = inner.userData.spin;
    holder.userData.tint = inner.userData.tint || [];
    holder.userData.targets = targets;
    return holder;
  }

  /** Rotate a GLB wall item so its printed face points +Z. */
  orientWall(inner, printMesh) {
    inner.updateMatrixWorld(true);
    let n = new THREE.Vector3(0, 0, 1);
    if (printMesh) {
      const g = printMesh.geometry, nrm = g.attributes.normal;
      const acc = new THREE.Vector3();
      for (let i = 0; i < nrm.count; i++) acc.add(new THREE.Vector3().fromBufferAttribute(nrm, i));
      acc.transformDirection(printMesh.matrixWorld);
      if (acc.lengthSq() > 1e-6) n = acc.normalize();
    } else {
      const s = new THREE.Box3().setFromObject(inner).getSize(new THREE.Vector3());
      n = s.x < s.z ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    }
    const yaw = Math.atan2(n.x, n.z);
    inner.rotation.y -= yaw;
    inner.updateMatrixWorld(true);
  }

  // ------------------------------------------------------------------ placement
  async startPlacing(id) {
    this.cancelPlacing();
    const def = this.defs.get(id);
    if (!def) return;
    this.select(null);
    const token = Symbol();
    this.placingToken = token;
    this.emit('busy', true);
    const obj = await this.instantiate(def);
    this.emit('busy', false);
    if (this.placingToken !== token) return;
    this.root.add(obj);
    this.placing = { def, obj };
    const ndc = this.v.mode === 'map' ? new THREE.Vector2(0, 0) : new THREE.Vector2(0, -0.25);
    if (!this.updateGhost(ndc, true)) this.dropAtZone(obj, def, this.v.currentZone);
    this.emit('placing', def);
  }

  dropAtZone(obj, def, zone) {
    const view = this.v.nav.pos;
    const [x, z] = clampToZones(view.x, view.z + 2);
    obj.position.set(x, 0, z);
  }

  updateGhost(ndc, initial = false) {
    const P = this.placing;
    if (!P) return false;
    const { obj, def } = P;
    if (def.mount === 'wall') {
      const hit = this.v.envHit(ndc, 25);
      if (!hit || !hit.face) return false;
      const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
      if (Math.abs(n.y) > 0.35) return false;
      if (this.v.mode === '3d' && n.dot(this.v.camera.getWorldDirection(new THREE.Vector3())) > 0) n.negate();
      n.y = 0; n.normalize();
      const p = hit.point.clone().addScaledVector(n, 0.004);
      if (this.v.mode === 'map' || initial) p.y = obj.userData.wallHeight || 1.5;
      p.y = THREE.MathUtils.clamp(p.y, 0.6, 3.2);
      obj.position.copy(p);
      obj.rotation.set(0, Math.atan2(n.x, n.z), 0);
      obj.userData.wallNormal = n.toArray();
      return true;
    }
    const p = this.v.floorPoint(ndc);
    if (!p) return false;
    const [x, z] = clampToZones(p.x, p.z);
    obj.position.set(x, 0, z);
    if (this.v.mode === '3d') {
      const c = this.v.camera.position;
      obj.rotation.y = Math.atan2(c.x - x, c.z - z);
    }
    return true;
  }

  commitPlacing() {
    const P = this.placing;
    if (!P) return;
    const it = this.register(P.def, P.obj);
    this.placing = null;
    this.emit('placing', null);
    this.select(it);
    this.emit('change');
  }

  cancelPlacing() {
    this.placingToken = null;
    if (this.placing) {
      this.root.remove(this.placing.obj);
      this.placing = null;
      this.emit('placing', null);
    }
  }

  register(def, obj, extra = {}) {
    const it = { uid: this.uid++, def, obj, print: null, screen: null, tint: null, included: false, ...extra };
    obj.userData.itemUid = it.uid;
    it.zone = zoneAt(obj.position.x, obj.position.z) || this.v.currentZone;
    this.items.push(it);
    // ready-made graphic on signs and screens so nothing starts blank
    if (this.preset) {
      const pr = extra.printPreset || def.defaultPrint, sc = extra.screenPreset || def.defaultScreen;
      if (pr && obj.userData.targets.print.length) this.preset(pr).then((c) => c && !it.print && this.setContent(it, 'print', c));
      if (sc && obj.userData.targets.screen.length) this.preset(sc).then((c) => c && !it.screen && this.setContent(it, 'screen', c));
    }
    return it;
  }

  // ------------------------------------------------------------------ selection & transform
  onTap(ndc) {
    if (this.placing) {
      this.updateGhost(ndc);
      this.commitPlacing();
      return;
    }
    const rc = this.v.rayFrom(ndc);
    const hits = rc.intersectObjects(this.root.children, true);
    let it = null;
    for (const h of hits) {
      let o = h.object;
      while (o && o.userData.itemUid === undefined) o = o.parent;
      if (o) { it = this.items.find((i) => i.uid === o.userData.itemUid); break; }
    }
    this.select(it);
  }

  select(it) {
    this.selected = it || null;
    if (it) {
      this.tc.attach(it.obj);
      this.setMode(this.mode || 'translate');
    } else {
      this.tc.detach();
    }
    this.emit('select', this.selected);
  }

  setMode(mode) {
    this.mode = mode;
    const tc = this.tc, it = this.selected;
    if (!it) return;
    const wall = it.def.mount === 'wall';
    if (wall) mode = 'translate';
    tc.setMode(mode);
    tc.setSpace(wall ? 'local' : 'world');
    tc.showX = mode === 'translate';
    tc.showY = mode === 'rotate' || wall;
    tc.showZ = mode === 'translate' && !wall;
    this.emit('mode', mode);
  }

  constrain(it) {
    if (!it) return;
    const o = it.obj;
    if (it.def.mount === 'wall') {
      o.position.y = THREE.MathUtils.clamp(o.position.y, 0.4, 3.4);
    } else {
      o.position.y = it.included ? o.position.y : 0;
      const [x, z, zone] = clampToZones(o.position.x, o.position.z);
      o.position.x = x; o.position.z = z;
      it.zone = zone;
    }
  }

  rotateSelected(deg) {
    const it = this.selected;
    if (!it || it.def.mount === 'wall') return;
    it.obj.rotation.y += THREE.MathUtils.degToRad(deg);
    this.emit('change');
  }

  remove(it = this.selected) {
    if (!it) return;
    if (this.selected === it) this.select(null);
    this.root.remove(it.obj);
    this.items = this.items.filter((i) => i !== it);
    this.emit('change');
  }

  async duplicate(it = this.selected) {
    if (!it) return;
    const obj = await this.instantiate(it.def);
    obj.position.copy(it.obj.position);
    obj.rotation.copy(it.obj.rotation);
    if (it.def.mount === 'wall') {
      const right = new THREE.Vector3(1, 0, 0).applyEuler(obj.rotation);
      obj.position.addScaledVector(right, 1.1);
    } else {
      obj.position.x += 0.8; obj.position.z += 0.4;
    }
    this.root.add(obj);
    const n = this.register(it.def, obj);
    this.constrain(n);
    if (it.tint) this.setTint(n, it.tint);
    if (it.print) this.setContent(n, 'print', it.print);
    if (it.screen) this.setContent(n, 'screen', it.screen);
    this.select(n);
    this.emit('change');
  }

  setTint(it, color) {
    it.tint = color;
    it.obj.userData.tint.forEach((m) => m.color.set(color));
    this.emit('change');
  }

  setContent(it, slot, content) {
    it[slot] = content;
    const meshes = it.obj.userData.targets[slot];
    for (const m of meshes) {
      m.userData.origMat ??= m.material;
      if (!content) { m.material = m.userData.origMat; continue; }
      const planar = it.def.model.startsWith('proc:') || m.userData.planeUV;
      const t = fittedTexture(content, planar ? m.userData.aspect : null, planar ? 'cover' : 'stretch');
      if (!planar) t.flipY = false;
      m.material = slot === 'screen' || content.kind === 'video'
        ? new THREE.MeshBasicMaterial({ map: t, toneMapped: false })
        : new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 });
      if (slot === 'print' && it.def.model.startsWith('glb:')) m.material.side = THREE.DoubleSide;
      m.material.name = slot;
    }
    this.emit('change');
  }

  onKey(e) {
    if (isTyping()) return;
    if (e.key === 'Escape') { this.cancelPlacing(); this.select(null); }
    if (!this.selected) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.remove(); }
    else if (e.key === 'r' || e.key === 'R') this.rotateSelected(e.shiftKey ? -45 : 45);
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); this.duplicate(); }
    else if (e.key === 'g' || e.key === 'G') this.setMode('translate');
    else if (e.key === 'e' || e.key === 'E') this.setMode('rotate');
  }

  // ------------------------------------------------------------------ persistence
  serialize() {
    return this.items.map((it) => ({
      id: it.def.id,
      p: it.obj.position.toArray().map((v) => +v.toFixed(3)),
      r: +it.obj.rotation.y.toFixed(4),
      t: it.tint || undefined,
      inc: it.included || undefined,
      pp: it.print?.preset || undefined,
      sp: it.screen?.preset || undefined,
    }));
  }

  async restore(list = []) {
    for (const s of list) {
      const def = this.defs.get(s.id);
      if (!def) continue;
      const obj = await this.instantiate(def);
      obj.position.fromArray(s.p);
      obj.rotation.y = s.r || 0;
      this.root.add(obj);
      const it = this.register(def, obj, { included: !!s.inc, printPreset: s.pp, screenPreset: s.sp });
      if (s.t) this.setTint(it, s.t);
    }
    this.emit('change');
  }

  clear() {
    this.select(null);
    this.items.forEach((it) => this.root.remove(it.obj));
    this.items = [];
    this.emit('change');
  }
}

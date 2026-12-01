import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import { ZONES, ZONE_ORDER, zoneAt } from '../data/zones.js';
import { FirstPersonNav, MapNav } from './navigation.js';
import { GroundedSkybox } from 'three/addons/objects/GroundedSkybox.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { buildAlley } from './alley.js';
import { MOBILE } from '../device.js';

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

const BASE = import.meta.env.BASE_URL;
/** Rotation of the HDRI around the vertical axis (radians) – turn to choose what sits behind the venue. */
const SKY_YAW = 0;
export const asset = (p) => BASE + p;

export class Viewer extends EventTarget {
  constructor(host) {
    super();
    this.host = host;
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: MOBILE ? 'default' : 'high-performance', preserveDrawingBuffer: false }));
    r.setPixelRatio(Math.min(window.devicePixelRatio, MOBILE ? 1.5 : 1.75));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.AgXToneMapping;
    r.toneMappingExposure = 1.15;
    r.shadowMap.enabled = true;
    r.shadowMap.type = MOBILE ? THREE.PCFSoftShadowMap : THREE.VSMShadowMap;
    r.localClippingEnabled = true;
    host.appendChild(r.domElement);
    r.domElement.classList.add('viewport');

    this.scene = new THREE.Scene();
    this.fogColor = new THREE.Color(0xd5dbe0);
    this.scene.background = this.fogColor.clone();
    this.roomLight = 1;
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.05, 500);
    this.mapCamera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 200);
    this.mode = '3d';
    this.envMeshes = [];     // baked architecture (raycast targets for wall items / teleport)
    this.zoneGroups = {};
    this.mapClip = new THREE.Plane(new THREE.Vector3(0, -1, 0), 3.0);
    this.tickers = new Set();
    this.clock = new THREE.Clock();
    this.currentZone = 'entrance';

    this.loaders();
    this.lights();
    this.nav = new FirstPersonNav(this);
    this.mapNav = new MapNav(this);
    this.resize();
    window.addEventListener('resize', () => this.resize());
    r.setAnimationLoop(() => this.frame());
  }

  loaders() {
    const draco = new DRACOLoader();
    draco.setDecoderPath(asset('draco/'));
    this.gltf = new GLTFLoader();
    this.gltf.setDRACOLoader(draco);
    this.texLoader = new THREE.TextureLoader();
  }

  lights() {
    const s = this.scene;
    this.hemi = new THREE.HemisphereLight(0xf4f1ea, 0x5a554e, 0.55);
    s.add(this.hemi);
    const d = (this.sun = new THREE.DirectionalLight(0xfff3e2, 1.7));
    d.position.set(5, 16, -9);
    d.target.position.set(0, 0, -1);
    d.castShadow = true;
    d.shadow.mapSize.set(MOBILE ? 1024 : 4096, MOBILE ? 1024 : 4096);
    const c = d.shadow.camera;
    c.left = -16; c.right = 16; c.top = 16; c.bottom = -16; c.near = 1; c.far = 40;
    d.shadow.bias = -0.0006;
    d.shadow.normalBias = 0.02;
    d.shadow.radius = 9;
    d.shadow.blurSamples = 16;
    s.add(d, d.target);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRoom = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.envSky = this.envRoom;
    this.pmrem = pmrem;
    this.scene.environment = this.envRoom;

    // invisible floors that only catch the shadows of placed items
    this.shadowCatchers = [];
    const mat = new THREE.ShadowMaterial({ opacity: 0.26, depthWrite: false });
    for (const k of ZONE_ORDER) {
      const f = ZONES[k].floor;
      const pad = k === 'entrance' ? 3 : 0;
      const g = new THREE.PlaneGeometry(f.x1 - f.x0 + pad * 2, f.z1 - f.z0 + pad * 2);
      const m = new THREE.Mesh(g, mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set((f.x0 + f.x1) / 2, 0.003, (f.z0 + f.z1) / 2);
      m.receiveShadow = true;
      m.renderOrder = 1;
      this.scene.add(m);
      this.shadowCatchers.push(m);
    }
  }

  /** Low concrete curb along the open edges of the baked plaza, so it sits cleanly in the HDRI ground. */
  addPlazaEdge(ground) {
    ground.updateMatrixWorld(true);
    const count = new Map(), seg = new Map();
    const v = new THREE.Vector3(), w = new THREE.Vector3();
    ground.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry, pos = g.attributes.position, idx = g.index;
      const n = idx ? idx.count : pos.count;
      const key = (i) => { v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); return `${v.x.toFixed(2)},${v.z.toFixed(2)}`; };
      for (let t = 0; t < n; t += 3) {
        const ids = [0, 1, 2].map((k) => (idx ? idx.getX(t + k) : t + k));
        const ks = ids.map(key);
        for (let e = 0; e < 3; e++) {
          const a = ks[e], b = ks[(e + 1) % 3];
          const k = a < b ? a + '|' + b : b + '|' + a;
          count.set(k, (count.get(k) || 0) + 1);
          seg.set(k, [a, b]);
        }
      }
    });
    const mat = new THREE.MeshStandardMaterial({ color: 0xc9c6bf, roughness: 0.9 });
    const inBuilding = (x, z) => x > -6.4 && x < 6.1 && z > -6.9 && z < 10.4;
    for (const [k, c] of count) {
      if (c !== 1) continue;
      const [a, b] = seg.get(k).map((s) => s.split(',').map(Number));
      v.set(a[0], 0, a[1]); w.set(b[0], 0, b[1]);
      const len = v.distanceTo(w);
      if (len < 0.05 || inBuilding((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) continue;
      const m = new THREE.Mesh(new THREE.BoxGeometry(len + 0.24, 0.07, 0.24), mat);
      m.position.set((a[0] + b[0]) / 2, 0.035, (a[1] + b[1]) / 2);
      m.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]);
      m.receiveShadow = true;
      this.scene.add(m);
    }
  }

  /** The strip above the upper windows baked black (a back-facing panel sat in front of it in the source
   *  scene); cover it with a strip of the facade's own baked tone. */
  addFacadeBand() {
    const t = this.texLoader.load(asset('textures/facade_band.jpg'));
    t.colorSpace = THREE.SRGBColorSpace;
    t.repeat.x = -1; t.offset.x = 1;   // texture runs from x=-6.25 to 5.95, the plane is turned to face -z
    const x0 = -6.25, x1 = 5.95, y0 = 6.93, y1 = 7.765;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0), new THREE.MeshBasicMaterial({ map: t, toneMapped: false }));
    m.rotation.y = Math.PI;
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, -6.825);   // in front of the fin ends (-6.818)
    this.scene.add(m);
    // clean coping over the roof edge (the baked edge faces flicker when seen from below)
    const cap = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0 + 0.04, 0.16, 0.26), new THREE.MeshBasicMaterial({ color: 0xd9d9d9, toneMapped: false }));
    cap.position.set((x0 + x1) / 2, 7.78, -6.71);   // front face at -6.84
    this.scene.add(cap);
  }

  /** The neighbouring unit was cut off the model: close that side with the same white cladding. */
  addSideWall() {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#e4e3e0'; g.fillRect(0, 0, 256, 256);
    g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(0, 0, 256, 3); g.fillRect(0, 0, 3, 256);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    const x0 = 5.95, z0 = -6.8, z1 = 10.28, h = 7.8, d = z1 - z0;
    t.repeat.set(d / 2.4, h / 1.6);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.12, h, d), new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }));
    wall.position.set(x0 + 0.06, h / 2, (z0 + z1) / 2);
    wall.castShadow = wall.receiveShadow = true;
    this.scene.add(wall);
  }

  async loadGLB(path) {
    return new Promise((res, rej) => this.gltf.load(asset(path), res, undefined, rej));
  }

  loadTexture(path) {
    return new Promise((res, rej) => this.texLoader.load(asset(path), res, undefined, rej));
  }

  /** Load the baked venue. onProgress(fraction, label). */
  async loadVenue(onProgress = () => {}) {
    const zones = ['ground', 'exterior', 'lobby', 'room', 'upper'];
    const steps = zones.length + 4;
    let done = 0;
    const tick = (label) => onProgress(++done / steps, label);

    // HDRI surroundings (Circus Maximus, Poly Haven): projected onto the ground so the plaza
    // continues into the photo; a small Radiance HDR of the same panorama lights the real-time items.
    const [sky, hdr] = await Promise.all([
      this.loadTexture(MOBILE ? 'textures/sky_m.jpg' : 'textures/sky.jpg').catch(() => null),
      new RGBELoader().loadAsync(asset('textures/sky_env.hdr')).catch(() => null),
    ]);
    if (sky) {
      sky.colorSpace = THREE.SRGBColorSpace;
      sky.mapping = THREE.EquirectangularReflectionMapping;
      const H = 4.5;   // projection height: bigger = larger-looking ground detail
      const box = new GroundedSkybox(sky, H, 260, MOBILE ? 64 : 128);
      box.position.y = H - 0.04;
      box.rotation.y = SKY_YAW;
      box.material.toneMapped = false;
      box.material.depthWrite = false;
      box.renderOrder = -10;
      this.scene.add(box);
      this.skyDome = box;
    }
    if (hdr) {
      hdr.mapping = THREE.EquirectangularReflectionMapping;
      this.envSky = this.pmrem.fromEquirectangular(hdr).texture;
      hdr.dispose();
    }
    tick('sky');

    await Promise.all(zones.map(async (z) => {
      try {
        const [gltf, tex] = await Promise.all([this.loadGLB(`models/env_${z}.glb`), this.loadTexture(`textures/lm_${z}${MOBILE ? '_m' : ''}.jpg`)]);
        tex.flipY = false;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = MOBILE ? 4 : this.renderer.capabilities.getMaxAnisotropy();
        const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, side: THREE.DoubleSide });
        if (z === 'room') this.roomMat = mat;
        gltf.scene.traverse((o) => {
          if (o.isMesh) {
            o.material = mat;
            o.geometry.computeBoundsTree();
            o.userData.env = z;
            this.envMeshes.push(o);
          }
        });
        gltf.scene.name = 'ENV_' + z;
        this.zoneGroups[z] = gltf.scene;
        if (z === 'ground') this.addPlazaEdge(gltf.scene);
        if (z === 'exterior') this.addFacadeBand();
        this.scene.add(gltf.scene);
      } catch (e) {
        console.warn('env missing', z, e);
      }
      tick(z);
    }));

    try {
      const g = await this.loadGLB('models/glass.glb');
      const glass = new THREE.MeshPhysicalMaterial({ color: 0xf4f8fa, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.2 });
      g.scene.traverse((o) => { if (o.isMesh) { o.material = glass; o.renderOrder = 5; } });
      this.glass = g.scene;
      this.scene.add(g.scene);
    } catch (e) { console.warn('glass', e); }
    tick('glass');

    try {
      const g = await this.loadGLB('models/foliage.glb');
      g.scene.traverse((o) => {
        if (o.isMesh) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach((m) => {
            if (m.transparent || m.alphaMap || (m.map && m.alphaTest > 0)) { m.transparent = false; m.alphaTest = 0.45; }
            m.side = THREE.DoubleSide;
            m.envMapIntensity = 0.7;
          });
        }
      });
      this.foliage = g.scene;
      this.scene.add(g.scene);
    } catch (e) { console.warn('foliage', e); }
    tick('foliage');

    try {
      const g = await this.loadGLB('models/projectors.glb');
      g.scene.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.material.envMapIntensity = 0.6; } });
      this.projectors = g.scene;
      this.scene.add(g.scene);
    } catch (e) { console.warn('projectors', e); }
    this.addSideWall();
    this.alley = buildAlley(this.scene);
    // blackout-curtain hem: hides the ragged bottom edge of the curtain line between lobby and projection room
    const hem = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.52, 0.5), new THREE.MeshBasicMaterial({ color: 0x060606, toneMapped: false }));
    hem.position.set(-0.2, 0.26, -0.95);
    this.scene.add(hem);
    this.specials = {};
    for (const s of ['banner']) {
      try {
        const g = await this.loadGLB(`models/special_${s}.glb`);
        g.scene.traverse((o) => { if (o.isMesh) { o.castShadow = false; } });
        this.specials[s] = g.scene;
        this.scene.add(g.scene);
      } catch (e) { console.warn('special', s, e); }
    }
    tick('specials');
    try {
      const r = await fetch(asset('data/surfaces.json'));
      this.surfaceDefs = await r.json();
    } catch (e) { this.surfaceDefs = {}; }
    try {
      const r = await fetch(asset('data/camera_path.json'));
      this.cameraPath = await r.json();
    } catch (e) { this.cameraPath = null; }
    tick('data');
  }

  /** 1 = lights on, lower = dimmed projection room (projection stays full brightness). */
  setRoomLight(level) {
    this.roomLight = level;
    this.dispatchEvent(new CustomEvent('roomlight', { detail: level }));
  }

  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.mapNav?.resize(w, h);
  }

  get activeCamera() {
    return this.mode === 'map' ? this.mapCamera : this.camera;
  }

  setMode(mode) {
    this.mode = mode;
    const map = mode === 'map';
    this.renderer.clippingPlanes = map ? [this.mapClip] : [];
    if (this.zoneGroups.upper) this.zoneGroups.upper.visible = !map;
    if (this.skyDome) this.skyDome.visible = !map;
    this.scene.background = map ? new THREE.Color(0xe9e7e2) : this.fogColor.clone();
    if (map) this.mapNav.fit();
    this.dispatchEvent(new CustomEvent('mode', { detail: mode }));
  }

  /** Raycast helpers. ndc: THREE.Vector2 in -1..1 */
  rayFrom(ndc) {
    const rc = new THREE.Raycaster();
    rc.firstHitOnly = true;
    rc.setFromCamera(ndc, this.activeCamera);
    return rc;
  }

  floorPoint(ndc, y = 0) {
    const rc = this.rayFrom(ndc);
    const p = new THREE.Vector3();
    return rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), p) ? p : null;
  }

  envHit(ndc, maxDist = 30) {
    const rc = this.rayFrom(ndc);
    rc.far = maxDist;
    const meshes = this.envMeshes.filter((m) => m.visible && m.parent?.visible !== false);
    const hits = rc.intersectObjects(meshes, false);
    if (this.mode === 'map') return hits.find((h) => h.point.y < this.mapClip.constant) || null;
    return hits[0] || null;
  }

  ndcFromEvent(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  frame() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.elapsedTime;
    if (this.mode === '3d') this.nav.update(dt);
    for (const f of this.tickers) f(dt, t);
    const p = this.camera.position;
    const z = zoneAt(p.x, p.z) || (p.z < -6.8 ? 'entrance' : this.currentZone);
    if (z !== this.currentZone) {
      this.currentZone = z;
      this.dispatchEvent(new CustomEvent('zone', { detail: z }));
    }
    const outside = this.mode === '3d' && ZONES[this.currentZone]?.env === 'sky';
    this.scene.environment = outside ? this.envSky : this.envRoom;
    const dim = this.mode === '3d' && this.currentZone === 'room' ? this.roomLight : 1;
    this.scene.environmentIntensity = (outside ? 0.9 : 0.75) * dim;
    if (this.roomMat) this.roomMat.color.setScalar(this.mode === 'map' ? 1 : dim);
    this.sun.intensity = 1.7 * dim;
    this.hemi.intensity = 0.55 * dim;
    this.renderer.render(this.scene, this.activeCamera);
  }

  screenshot() {
    this.renderer.render(this.scene, this.activeCamera);
    return this.renderer.domElement.toDataURL('image/jpeg', 0.92);
  }
}

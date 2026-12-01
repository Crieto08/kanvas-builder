import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import { ZONES, ZONE_ORDER, zoneAt } from '../data/zones.js';
import { FirstPersonNav, MapNav } from './navigation.js';
import { buildSurroundings } from './surroundings.js';
import { MOBILE } from '../device.js';

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

const BASE = import.meta.env.BASE_URL;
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
    this.scene.fog = new THREE.Fog(this.fogColor, 24, 62);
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
    // endless ground beyond the baked street, fading into the fog
    const far = new THREE.Mesh(new THREE.CircleGeometry(220, 64), new THREE.MeshBasicMaterial({ color: 0x7d8084, toneMapped: false }));
    far.rotation.x = -Math.PI / 2;
    far.position.set(0, -0.03, -8);
    far.renderOrder = -5;
    s.add(far);
    this.farGround = far;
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

    const sky = await this.loadTexture(MOBILE ? 'textures/sky_m.jpg' : 'textures/sky.jpg').catch(() => null);
    if (sky) {
      sky.colorSpace = THREE.SRGBColorSpace;
      const dome = new THREE.Mesh(new THREE.SphereGeometry(200, 48, 24), new THREE.ShaderMaterial({
        uniforms: { map: { value: sky }, fogC: { value: this.fogColor } },
        vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: `uniform sampler2D map; uniform vec3 fogC; varying vec3 vDir;
          void main(){ vec3 d = normalize(vDir);
            vec2 uv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
            vec4 c = texture2D(map, uv);
            // hide the far landscape: horizon dissolves into the fog colour
            float h = smoothstep(-0.02, 0.32, d.y);
            gl_FragColor = vec4(mix(fogC, c.rgb, h), 1.0);
            #include <colorspace_fragment>
          }`,
        side: THREE.BackSide, depthWrite: false, toneMapped: false,
      }));
      dome.renderOrder = -10;
      dome.frustumCulled = false;
      this.scene.add(dome);
      this.skyDome = dome;
      const envTex = sky.clone();
      envTex.mapping = THREE.EquirectangularReflectionMapping;
      envTex.needsUpdate = true;
      this.envSky = this.pmrem.fromEquirectangular(envTex).texture;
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
    this.surroundings = buildSurroundings(this.scene);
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
    this.scene.fog = map ? null : new THREE.Fog(this.fogColor, 24, 62);
    if (this.farGround) this.farGround.visible = !map;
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
    if (this.skyDome) this.skyDome.position.copy(this.activeCamera.position);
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

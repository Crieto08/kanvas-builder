import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MOBILE } from '../device.js';

const BASE = import.meta.env.BASE_URL;

/** Renders small catalog thumbnails off-screen, one at a time. */
export class ThumbRenderer {
  constructor(editor, size = 220) {
    this.editor = editor;
    this.size = size;
    this.cache = new Map();
    this.queue = [];
    this.busy = false;
  }

  init() {
    if (this.r) return;
    const r = (this.r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }));
    r.setSize(this.size, this.size);
    r.setPixelRatio(1);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.AgXToneMapping;
    r.toneMappingExposure = 1.2;
    this.scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    const d = new THREE.DirectionalLight(0xffffff, 1.4);
    d.position.set(3, 6, 4);
    this.scene.add(d, new THREE.HemisphereLight(0xffffff, 0x888888, 0.6));
    this.cam = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
  }

  /** Pre-rendered thumbnails (public/thumbs/<id>.webp) are used first; only missing ones are
   *  rendered live (desktop only, phones skip the second WebGL context to save memory). */
  request(def, cb) {
    if (this.cache.has(def.id)) return cb(this.cache.get(def.id));
    if (this.static !== false) {
      const url = `${BASE}thumbs/${def.id}.webp`;
      const img = new Image();
      img.onload = () => { this.cache.set(def.id, url); cb(url); };
      img.onerror = () => { if (!MOBILE) { this.queue.push({ def, cb }); this.pump(); } };
      img.src = url;
      return;
    }
    this.queue.push({ def, cb });
    this.pump();
  }

  async pump() {
    if (this.busy || !this.queue.length) return;
    this.busy = true;
    const { def, cb } = this.queue.shift();
    try {
      this.init();
      const obj = await this.editor.instantiate(def);
      this.scene.add(obj);
      const box = new THREE.Box3().setFromObject(obj);
      const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
      const r = Math.max(s.x, s.y, s.z) * 0.62;
      const dist = r / Math.sin(THREE.MathUtils.degToRad(15)) * 0.98;
      const dir = def.mount === 'wall' ? new THREE.Vector3(0.35, 0.12, 1).normalize() : new THREE.Vector3(0.85, 0.55, 1).normalize();
      this.cam.position.copy(c).addScaledVector(dir, dist);
      this.cam.lookAt(c);
      this.r.render(this.scene, this.cam);
      const url = this.r.domElement.toDataURL(this.format || 'image/png', 0.86);
      this.scene.remove(obj);
      this.cache.set(def.id, url);
      cb(url);
    } catch (e) {
      console.warn('thumb', def.id, e);
    }
    this.busy = false;
    setTimeout(() => this.pump(), 16);
  }
}

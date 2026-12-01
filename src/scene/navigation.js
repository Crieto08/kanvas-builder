import * as THREE from 'three';
import { WALKABLE } from '../data/zones.js';

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const inWalkable = (x, z) => WALKABLE.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);
const isTyping = () => ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);

/** Shared pointer logic: drag vs tap detection. */
function attachPointer(viewer, handlers) {
  const el = viewer.renderer.domElement;
  let start = null, last = null, moved = false, pid = null;
  el.addEventListener('pointerdown', (e) => {
    if (!handlers.active()) return;
    if (viewer.isGizmoBusy?.()) return;
    start = last = { x: e.clientX, y: e.clientY };
    moved = false; pid = e.pointerId;
    el.setPointerCapture(e.pointerId);
    handlers.down?.(e);
  });
  el.addEventListener('pointermove', (e) => {
    if (!start || e.pointerId !== pid) return;
    const dx = e.clientX - last.x, dy = e.clientY - last.y;
    last = { x: e.clientX, y: e.clientY };
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5) moved = true;
    if (moved) handlers.drag?.(dx, dy, e);
  });
  const up = (e) => {
    if (!start || e.pointerId !== pid) return;
    if (!moved) viewer.dispatchEvent(new CustomEvent('tap', { detail: { ndc: viewer.ndcFromEvent(e), event: e } }));
    start = null; pid = null;
    handlers.up?.(e, moved);
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
}

export class FirstPersonNav {
  constructor(viewer) {
    this.v = viewer;
    this.cam = viewer.camera;
    this.pos = new THREE.Vector3(0, 1.6, -15);
    this.yaw = 0; this.pitch = 0;
    this.keys = new Set();
    this.anim = null;
    this.eye = 1.6;
    const el = viewer.renderer.domElement;
    attachPointer(viewer, {
      active: () => viewer.mode === '3d',
      down: () => this.stopTour(),
      drag: (dx, dy) => {
        this.anim = null;
        this.yaw += dx * 0.0032;
        this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.0032, -1.25, 1.25);
      },
    });
    el.addEventListener('dblclick', (e) => {
      if (viewer.mode !== '3d') return;
      const p = viewer.floorPoint(viewer.ndcFromEvent(e));
      if (p && p.distanceTo(this.pos) < 25 && inWalkable(p.x, p.z)) this.walkTo(p);
    });
    el.addEventListener('wheel', (e) => {
      if (viewer.mode !== '3d') return;
      e.preventDefault();
      this.stopTour(); this.anim = null;
      this.move(-Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY) * 0.004, 0.6), 0);
    }, { passive: false });
    // Held-key movement. Browsers drop the keyup when a modifier is involved (Cmd/Ctrl+D on macOS),
    // when the context menu or a dialog steals focus, or the tab is hidden — so the key used to stay
    // "pressed" forever. Ignore chorded keys, clear on every focus loss, and expire keys that stopped
    // auto-repeating.
    const MOVE = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight']);
    this.lastKey = 0;
    const clear = () => this.keys.clear();
    this.clearKeys = clear;
    window.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) { clear(); return; }
      if (isTyping() || !MOVE.has(e.code)) return;
      this.keys.add(e.code);
      this.lastKey = performance.now();
    });
    window.addEventListener('keyup', (e) => {
      if (['MetaLeft', 'MetaRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight'].includes(e.code)) clear();
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', clear);
    window.addEventListener('contextmenu', clear);
    window.addEventListener('focusin', () => { if (isTyping()) clear(); });
    document.addEventListener('visibilitychange', clear);

  }

  get dir() {
    return new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
  }

  static anglesFrom(dir) {
    const d = dir.clone().normalize();
    return { yaw: Math.atan2(-d.x, -d.z), pitch: Math.asin(THREE.MathUtils.clamp(d.y, -1, 1)) };
  }

  setView(eye, target) {
    this.pos.set(...eye);
    const a = FirstPersonNav.anglesFrom(new THREE.Vector3(...target).sub(this.pos));
    this.yaw = a.yaw; this.pitch = a.pitch;
    this.anim = null;
  }

  flyTo(eye, target, dur = 1.8) {
    this.stopTour();
    const to = new THREE.Vector3(...eye);
    const a = FirstPersonNav.anglesFrom(new THREE.Vector3(...target).sub(to));
    let dy = a.yaw - this.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.anim = { t: 0, dur, from: this.pos.clone(), to, y0: this.yaw, y1: this.yaw + dy, p0: this.pitch, p1: a.pitch };
  }

  walkTo(p) {
    const to = new THREE.Vector3(p.x, this.eye, p.z);
    const d = to.distanceTo(this.pos);
    this.anim = { t: 0, dur: Math.min(2.2, 0.5 + d * 0.18), from: this.pos.clone(), to, y0: this.yaw, y1: this.yaw, p0: this.pitch, p1: this.pitch };
  }

  move(fwd, strafe) {
    const f = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const r = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const n = this.pos.clone().addScaledVector(f, fwd).addScaledVector(r, strafe);
    if (inWalkable(n.x, this.pos.z)) this.pos.x = n.x;
    if (inWalkable(this.pos.x, n.z)) this.pos.z = n.z;
  }

  /** Guided walk along the camera path exported from Blender. */
  playTour(path, onEnd) {
    if (!path?.points?.length) return;
    const pts = path.points.map((p) => new THREE.Vector3(...p.p));
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const dirs = path.points.map((p) => new THREE.Vector3(...p.d));
    this.tour = { t: 0, dur: path.duration || 26, curve, dirs, onEnd };
    this.anim = null;
  }

  stopTour() {
    if (this.tour) { const cb = this.tour.onEnd; this.tour = null; cb?.(false); }
  }

  update(dt) {
    if (this.tour) {
      const T = this.tour;
      T.t += dt / T.dur;
      const u = Math.min(1, T.t);
      this.pos.copy(T.curve.getPointAt(u));
      const fi = u * (T.dirs.length - 1), i = Math.floor(fi), k = fi - i;
      const d = T.dirs[i].clone().lerp(T.dirs[Math.min(i + 1, T.dirs.length - 1)], k);
      const a = FirstPersonNav.anglesFrom(d);
      // smooth heading
      let dy = a.yaw - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.yaw += dy * Math.min(1, dt * 4);
      this.pitch += (a.pitch - this.pitch) * Math.min(1, dt * 4);
      if (u >= 1) { const cb = T.onEnd; this.tour = null; cb?.(true); }
    } else if (this.anim) {
      const A = this.anim;
      A.t += dt / A.dur;
      const k = ease(Math.min(1, A.t));
      this.pos.lerpVectors(A.from, A.to, k);
      this.yaw = A.y0 + (A.y1 - A.y0) * k;
      this.pitch = A.p0 + (A.p1 - A.p0) * k;
      if (A.t >= 1) this.anim = null;
    } else if (!isTyping()) {
      // a held key auto-repeats keydown; if nothing has arrived for a while the keyup was lost
      if (this.keys.size && performance.now() - this.lastKey > 1500) this.keys.clear();
      const K = this.keys, sp = ((K.has('ShiftLeft') || K.has('ShiftRight')) ? 4.5 : 2.2) * dt;
      let f = 0, s = 0;
      if (K.has('KeyW') || K.has('ArrowUp')) f += sp;
      if (K.has('KeyS') || K.has('ArrowDown')) f -= sp;
      if (K.has('KeyA')) s -= sp;
      if (K.has('KeyD')) s += sp;
      if (K.has('ArrowLeft')) this.yaw += 1.6 * dt;
      if (K.has('ArrowRight')) this.yaw -= 1.6 * dt;
      if (f || s) this.move(f, s);
    }
    this.cam.position.copy(this.pos);
    this.cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
}

export class MapNav {
  constructor(viewer) {
    this.v = viewer;
    this.cam = viewer.mapCamera;
    this.center = new THREE.Vector2(0, -3.2);
    this.half = 11.5; // half visible height in metres
    this.w = 1; this.h = 1;
    this.cam.up.set(0, 0, 1);
    const el = viewer.renderer.domElement;
    attachPointer(viewer, {
      active: () => viewer.mode === 'map',
      drag: (dx, dy) => {
        const k = (2 * this.half) / this.h;
        this.center.x += dx * k;   // screen right = -x because camera up is +z
        this.center.y += dy * k;
        this.apply();
      },
    });
    el.addEventListener('wheel', (e) => {
      if (viewer.mode !== 'map') return;
      e.preventDefault();
      this.half = THREE.MathUtils.clamp(this.half * Math.exp(e.deltaY * 0.001), 3, 30);
      this.apply();
    }, { passive: false });
  }

  resize(w, h) { this.w = w; this.h = h; this.apply(); }

  fit() {
    this.center.set(0, -3.2);
    const aspect = this.w / this.h;
    this.half = Math.max(11.5, 9 / aspect);
    this.apply();
  }

  apply() {
    const a = this.w / this.h;
    const c = this.cam;
    c.left = -this.half * a; c.right = this.half * a; c.top = this.half; c.bottom = -this.half;
    c.position.set(this.center.x, 60, this.center.y);
    c.lookAt(this.center.x, 0, this.center.y);
    c.updateProjectionMatrix();
  }
}

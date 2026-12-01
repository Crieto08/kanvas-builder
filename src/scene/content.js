import * as THREE from 'three';
import { limitImage, MOBILE } from '../device.js';

/** Load an uploaded image/video File into a texture. */
export async function contentFromFile(file) {
  const url = URL.createObjectURL(file);
  const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(file.name);
  if (isVideo) {
    const video = document.createElement('video');
    Object.assign(video, { src: url, muted: true, loop: true, playsInline: true, autoplay: true, crossOrigin: 'anonymous' });
    video.setAttribute('playsinline', '');
    await new Promise((res, rej) => {
      video.addEventListener('loadeddata', res, { once: true });
      video.addEventListener('error', () => rej(new Error('video')), { once: true });
    });
    video.play().catch(() => {});
    const texture = new THREE.VideoTexture(video);
    texture.colorSpace = THREE.SRGBColorSpace;
    return { kind: 'video', url, name: file.name, video, texture, aspect: video.videoWidth / video.videoHeight };
  }
  const img = await new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = url;
  });
  const texture = new THREE.Texture(limitImage(img));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = MOBILE ? 4 : 8;
  texture.needsUpdate = true;
  return { kind: 'image', url, name: file.name, texture, aspect: img.naturalWidth / img.naturalHeight };
}

/** Clone the content texture and fit it onto a surface of the given aspect. mode: cover | stretch | contain */
export function fittedTexture(content, surfaceAspect, mode = 'cover') {
  const t = content.texture.clone();
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  if (mode === 'stretch' || !surfaceAspect || !content.aspect) return t;
  const r = surfaceAspect / content.aspect;
  if (mode === 'cover') {
    if (r < 1) { t.repeat.set(r, 1); t.offset.set((1 - r) / 2, 0); }
    else { t.repeat.set(1, 1 / r); t.offset.set(0, (1 - 1 / r) / 2); }
  } else if (mode === 'contain') {
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    if (r > 1) { t.repeat.set(r, 1); t.offset.set((1 - r) / 2, 0); }
    else { t.repeat.set(1, 1 / r); t.offset.set(0, (1 - 1 / r) / 2); }
  }
  return t;
}

/** A tiny generated thumbnail (data URL) for UI lists. */
export function thumbOf(content) {
  if (content.thumb) return content.thumb;
  if (content.kind === 'image') return content.url;
  try {
    const c = document.createElement('canvas');
    c.width = 160; c.height = 90;
    c.getContext('2d').drawImage(content.video, 0, 0, 160, 90);
    return c.toDataURL('image/jpeg', 0.7);
  } catch { return ''; }
}

const presetCache = new Map();
/** Load a ready-made graphic (public/presets) as content. Cached; marked preset = no custom-graphic fee. */
export function contentFromPreset(p, url) {
  if (!presetCache.has(p.id)) {
    presetCache.set(p.id, new Promise((res, rej) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const texture = new THREE.Texture(limitImage(img));
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = MOBILE ? 4 : 8;
        texture.needsUpdate = true;
        res({ kind: 'image', url, name: p.name, texture, aspect: img.naturalWidth / img.naturalHeight, preset: p.id, thumb: url.replace(/\.jpg$/, '_t.jpg') });
      };
      img.onerror = rej;
      img.src = url;
    }));
  }
  return presetCache.get(p.id);
}

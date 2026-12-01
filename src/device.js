// Phones and small tablets get a memory-light version of the venue (smaller lightmaps,
// smaller shadow map, downscaled textures, pre-rendered thumbnails). iOS kills a tab that
// uses more than a few hundred MB of GPU memory, which the full-quality build exceeds.
const ua = navigator.userAgent || '';
const touchMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1; // iPadOS reports as Mac
const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
const small = Math.min(screen.width, screen.height) <= 900;
const forced = new URLSearchParams(location.search).get('quality');

export const MOBILE = forced ? forced === 'low' : (/iPhone|iPad|iPod|Android|Mobile/i.test(ua) || touchMac || (coarse && small));

/** Largest texture edge we upload for photos, graphics and model textures. */
export const MAX_TEX = MOBILE ? 1536 : 4096;
export const MAX_MODEL_TEX = MOBILE ? 512 : 2048;

/** Returns the image itself, or a downscaled canvas copy when it is larger than `max`. */
export function limitImage(img, max = MAX_TEX) {
  const w = img.naturalWidth || img.videoWidth || img.width, h = img.naturalHeight || img.videoHeight || img.height;
  if (!w || !h || Math.max(w, h) <= max) return img;
  const k = max / Math.max(w, h);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  if (img.close) try { img.close(); } catch {}
  return c;
}

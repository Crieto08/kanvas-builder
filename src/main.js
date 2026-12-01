import './style.css';
import { Viewer, asset } from './scene/viewer.js';
import { Editor } from './scene/editor.js';
import { Surfaces } from './scene/surfaces.js';
import { UI } from './ui/ui.js';
import { ZONES } from './data/zones.js';
import { t } from './i18n.js';
import { contentFromPreset } from './scene/content.js';
import { MOBILE } from './device.js';

const KEY = 'kanvas-builder-v3';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const getJSON = (p) => fetch(asset(p), { cache: 'no-cache' }).then((r) => r.json());

async function boot() {
  const loaderText = document.getElementById('loader-text');
  const bar = document.querySelector('#loader .bar i');
  loaderText.textContent = t('loading');

  const [catalog, pricing, availability, presetCfg, defaults] = await Promise.all([
    getJSON('config/catalog.json'), getJSON('config/pricing.json'), getJSON('config/availability.json'),
    getJSON('config/presets.json'), getJSON('data/defaults.json').catch(() => []),
  ]);
  const presets = presetCfg.presets;
  const presetContent = (id) => {
    const p = presets.find((x) => x.id === id);
    return p ? contentFromPreset(p, asset(p.file)).catch(() => null) : Promise.resolve(null);
  };

  const viewer = new Viewer(document.getElementById('stage'));
  viewer.renderer.domElement.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    console.error('[gl] context lost');
    const n = document.createElement('div');
    n.className = 'gl-lost';
    n.innerHTML = 'The 3D view ran out of graphics memory. <button onclick="location.reload()">Reload</button>';
    document.body.appendChild(n);
  });
  const z = ZONES.entrance.view;
  viewer.nav.setView(z.eye, z.target);
  await viewer.loadVenue((f) => { bar.style.width = Math.round(f * 100) + '%'; });

  console.info('[boot] venue loaded', MOBILE ? '(mobile quality)' : '');
  const surfaces = new Surfaces(viewer);
  const editor = new Editor(viewer, catalog);
  editor.preset = presetContent;
  const saved = load();
  const slot = (b, hours) => ({ date: b?.date || null, start: b?.start ?? null, hours: b?.hours || hours });
  const state = {
    event: slot(saved.event, Math.max(pricing.venue.minHours || 1, 4)),
    rehearsal: slot(saved.rehearsal, Math.max(pricing.rehearsal.minHours || 1, 2)),
    contact: saved.contact || {},
    roomLight: saved.roomLight || 'auto',
  };
  let saveTimer;
  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { localStorage.setItem(KEY, JSON.stringify({ ...state, items: editor.serialize(), surfaces: surfaces.serialize() })); } catch {}
    }, 300);
  };
  const ui = new UI({ viewer, editor, surfaces, catalog, pricing, availability, presets, specs: presetCfg.specs, defaults, state, save });

  // venue surfaces start with the ready-made graphics (or what the visitor picked last time)
  const ss = saved.surfaces;
  if (ss?.wall) surfaces.setWallMode(ss.wall);
  await Promise.all(surfaces.keys().map(async (k) => {
    const pick = ss ? ss.s?.[k] : undefined;
    const id = pick === undefined || pick?.custom ? presetCfg.defaults[k] : pick?.p;
    if (id) surfaces.set(k, await presetContent(id), pick?.f);
  }));
  console.info('[boot] surfaces ready');
  if (saved.items) await editor.restore(saved.items);
  else await ui.resetDefaults();
  ui.updateRoomLight();
  console.info('[boot] items ready');

  document.getElementById('loader').classList.add('done');
  setTimeout(() => document.getElementById('loader').remove(), 900);
  // gentle intro move towards the entrance
  viewer.nav.setView([z.eye[0] + 2.5, 1.7, z.eye[2] - 4], z.target);
  viewer.nav.flyTo(z.eye, z.target, 2.6);
  window.kanvas = { viewer, editor, surfaces, ui }; // handy for debugging
}

boot().catch((e) => {
  console.error(e);
  document.getElementById('loader-text').textContent = 'Error: ' + e.message;
});

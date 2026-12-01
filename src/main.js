import './style.css';
import { Viewer, asset } from './scene/viewer.js';
import { Editor } from './scene/editor.js';
import { Surfaces } from './scene/surfaces.js';
import { UI } from './ui/ui.js';
import { ZONES } from './data/zones.js';
import { t } from './i18n.js';

const KEY = 'kanvas-builder-v2';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const getJSON = (p) => fetch(asset(p), { cache: 'no-cache' }).then((r) => r.json());

async function boot() {
  const loaderText = document.getElementById('loader-text');
  const bar = document.querySelector('#loader .bar i');
  loaderText.textContent = t('loading');

  const [catalog, pricing, availability] = await Promise.all([
    getJSON('config/catalog.json'), getJSON('config/pricing.json'), getJSON('config/availability.json'),
  ]);

  const viewer = new Viewer(document.getElementById('stage'));
  const z = ZONES.entrance.view;
  viewer.nav.setView(z.eye, z.target);
  await viewer.loadVenue((f) => { bar.style.width = Math.round(f * 100) + '%'; });

  const surfaces = new Surfaces(viewer);
  const editor = new Editor(viewer, catalog);
  const saved = load();
  const slot = (b, hours) => ({ date: b?.date || null, start: b?.start ?? null, hours: b?.hours || hours });
  const state = {
    event: slot(saved.event, Math.max(pricing.venue.minHours || 1, 4)),
    rehearsal: slot(saved.rehearsal, Math.max(pricing.rehearsal.minHours || 1, 2)),
    contact: saved.contact || {},
  };
  let saveTimer;
  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { localStorage.setItem(KEY, JSON.stringify({ ...state, items: editor.serialize() })); } catch {}
    }, 300);
  };
  const ui = new UI({ viewer, editor, surfaces, catalog, pricing, availability, state, save });
  if (saved.items?.length) await editor.restore(saved.items);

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

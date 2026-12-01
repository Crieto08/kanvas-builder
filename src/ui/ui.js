import * as THREE from 'three';
import { t, L } from '../i18n.js';
import { icon } from './icons.js';
import { computeQuote, money, surfaceKind } from './quote.js';
import { Calendar, Availability, fmtBooking } from './calendar.js';
import { ZONES, ZONE_ORDER } from '../data/zones.js';
import { contentFromFile, contentFromPreset, thumbOf } from '../scene/content.js';
import { asset } from '../scene/viewer.js';
import { ThumbRenderer } from './thumbs.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TINTS = ['#f2f1ee', '#1b1b1d', '#8e1018', '#d27d2d', '#e9c46a', '#6b8f71', '#355c7d', '#5c6670', '#b3121d', '#7b2cbf'];

export class UI {
  constructor({ viewer, editor, surfaces, catalog, pricing, availability, presets, specs, defaults, state, save }) {
    Object.assign(this, { viewer, editor, surfaces, catalog, pricing, availability, presets, specs, defaults, state, save });
    this.root = $('#ui');
    this.tab = 'items';
    this.filterZone = true;
    this.cat = 'all';
    this.query = '';
    this.thumbs = new ThumbRenderer(editor);
    this.av = new Availability(availability);
    this.shell();
    this.bind();
    this.renderAll();
    viewer.tickers.add(() => this.updateMapPins());
  }

  // ---------------------------------------------------------------- shell
  shell() {
    this.root.innerHTML = `
      <header class="topbar glass">
        <div class="brand"><img src="${asset('kanvas_logo.svg')}" alt="Kanvas"/><span>${t('tagline')}</span></div>
        <nav class="zones" id="zone-nav"></nav>
        <div class="top-actions">
          <button class="pill-btn" id="btn-tour">${icon('play', 16)}<span>${t('tour')}</span></button>
          <div class="seg" id="view-seg">
            <button data-view="3d" class="on">${icon('cube', 16)}<span>${t('view3d')}</span></button>
            <button data-view="map">${icon('map', 16)}<span>${t('viewMap')}</span></button>
          </div>
          <button class="icon-btn" id="btn-shot" title="${t('shot')}">${icon('camera')}</button>
        </div>
      </header>
      <aside class="panel glass ${window.innerWidth <= 900 ? 'collapsed' : ''}" id="panel">
        <div class="tabs" id="tabs">
          <button data-tab="items">${t('tabItems')}</button>
          <button data-tab="graphics">${t('tabGraphics')}</button>
          <button data-tab="layout">${t('tabLayout')}<b id="count-badge"></b></button>
        </div>
        <div class="panel-body" id="panel-body"></div>
      </aside>
      <section class="inspector glass" id="inspector" hidden></section>
      <div class="placing-hint" id="placing-hint" hidden></div>
      <div class="help glass" id="help">${icon('help', 16)}<span id="help-text">${t('help')}</span></div>
      <section class="dock glass" id="dock"></section>
      <div class="modal" id="modal" hidden></div>
      <div class="toast" id="toast" hidden></div>
      <input type="file" id="file-in" accept="image/*,video/mp4,video/webm,video/quicktime" hidden />
      <input type="file" id="json-in" accept="application/json,.json" hidden />`;
  }

  bind() {
    const v = this.viewer, ed = this.editor;
    $('#view-seg').addEventListener('click', (e) => {
      const b = e.target.closest('[data-view]');
      if (b) this.setView(b.dataset.view);
    });
    $('#btn-tour').addEventListener('click', () => this.toggleTour());
    $('#btn-shot').addEventListener('click', () => this.snapshot());
    $('#tabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tab]');
      if (!b) return;
      const panel = $('#panel');
      if (window.innerWidth <= 900 && b.dataset.tab === this.tab) panel.classList.toggle('collapsed');
      else panel.classList.remove('collapsed');
      this.tab = b.dataset.tab; this.renderPanel();
    });
    $('#zone-nav').addEventListener('click', (e) => {
      const b = e.target.closest('[data-zone]');
      if (b) this.goZone(b.dataset.zone);
    });
    if (this._bound) return;
    this._bound = true;
    v.addEventListener('zone', () => { this.renderZones(); if (this.tab === 'items' && this.filterZone) this.renderPanel(); });
    v.addEventListener('mode', () => this.renderMapLabels());
    ed.addEventListener('select', () => this.renderInspector());
    ed.addEventListener('change', () => { this.renderDock(); this.renderInspector(); if (this.tab === 'layout') this.renderPanel(); this.renderCount(); this.save(); });
    ed.addEventListener('placing', (e) => { this.renderPlacing(e.detail); if (e.detail && window.innerWidth <= 900) $('#panel').classList.add('collapsed'); });
    ed.addEventListener('busy', (e) => document.body.classList.toggle('busy', e.detail));
    this.surfaces.addEventListener('change', () => { this.updateRoomLight(); this.renderDock(); if (this.tab === 'graphics') this.renderPanel(); this.save(); });
    window.addEventListener('resize', () => this.renderMapLabels());
  }

  renderAll() {
    this.renderZones();
    this.renderPanel();
    this.renderInspector();
    this.renderDock();
    this.renderCount();
    this.renderMapLabels();
    $('#help-text').textContent = this.viewer.mode === 'map' ? t('helpMap') : t('help');
  }

  toast(msg, ms = 2600) {
    const el = $('#toast');
    el.textContent = msg; el.hidden = false;
    clearTimeout(this._toast);
    this._toast = setTimeout(() => { el.hidden = true; }, ms);
  }

  // ---------------------------------------------------------------- navigation
  renderZones() {
    const cur = this.viewer.currentZone;
    $('#zone-nav').innerHTML = ZONE_ORDER.map((k, i) => `
      <button data-zone="${k}" class="${k === cur ? 'on' : ''}"><i>${i + 1}</i><span>${L(ZONES[k].label)}</span></button>`).join('');
  }

  goZone(k) {
    if (this.viewer.mode === 'map') this.setView('3d');
    const z = ZONES[k];
    this.viewer.nav.flyTo(z.view.eye, z.view.target);
  }

  setView(mode) {
    this.viewer.setMode(mode);
    this.root.querySelectorAll('#view-seg button').forEach((b) => b.classList.toggle('on', b.dataset.view === mode));
    $('#help-text').textContent = mode === 'map' ? t('helpMap') : t('help');
    this.renderMapLabels();
  }

  renderMapLabels() {
    const host = $('#map-labels');
    if (this.viewer.mode !== 'map') { host.innerHTML = ''; return; }
    host.innerHTML = ZONE_ORDER.map((k) => `<button class="map-pin" data-zone="${k}">${icon('pin', 14)}${L(ZONES[k].label)}<small>${t('goZone')} →</small></button>`).join('');
    host.querySelectorAll('[data-zone]').forEach((b) => b.addEventListener('click', () => this.goZone(b.dataset.zone)));
    this.updateMapPins();
  }

  updateMapPins() {
    if (this.viewer.mode !== 'map') return;
    const cam = this.viewer.mapCamera;
    const rect = this.viewer.renderer.domElement.getBoundingClientRect();
    document.querySelectorAll('#map-labels [data-zone]').forEach((b) => {
      const k = b.dataset.zone, f = ZONES[k].floor;
      const p = new THREE.Vector3((f.x0 + f.x1) / 2, 0, k === 'entrance' ? f.z0 + 1.2 : (f.z0 + f.z1) / 2).project(cam);
      b.style.left = (p.x * 0.5 + 0.5) * rect.width + 'px';
      b.style.top = (-p.y * 0.5 + 0.5) * rect.height + 'px';
    });
  }

  toggleTour() {
    const nav = this.viewer.nav, btn = $('#btn-tour');
    if (nav.tour) { nav.stopTour(); return; }
    if (this.viewer.mode === 'map') this.setView('3d');
    this.editor.select(null);
    btn.innerHTML = `${icon('stop', 16)}<span>${t('tourStop')}</span>`;
    btn.classList.add('on');
    const reset = () => { btn.innerHTML = `${icon('play', 16)}<span>${t('tour')}</span>`; btn.classList.remove('on'); };
    const z = ZONES.entrance.view;
    nav.flyTo(z.eye, z.target, 1.0);
    setTimeout(() => nav.playTour(this.viewer.cameraPath, (finished) => {
      reset();
      if (finished) nav.flyTo(ZONES.room.view.eye, ZONES.room.view.target, 2.4);
    }), 1050);
  }

  snapshot() {
    this.editor.tc.getHelper().visible = false;
    const url = this.viewer.screenshot();
    this.editor.tc.getHelper().visible = true;
    const a = document.createElement('a');
    a.href = url; a.download = `kanvas-plan-${Date.now()}.jpg`;
    a.click();
  }

  // ---------------------------------------------------------------- left panel
  unit() { return this.pricing.itemPricing === 'perHour' ? t('perHour') : t('perEvent'); }

  renderCount() {
    const n = this.editor.items.length;
    const b = $('#count-badge');
    if (b) b.textContent = n ? n : '';
  }

  renderPanel() {
    this.root.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === this.tab));
    const body = $('#panel-body');
    this.surfaces.highlight(this.tab === 'graphics' ? this.surfaces.keys().filter((k) => !this.surfaces.list[k].content) : []);
    if (this.tab === 'items') this.renderCatalog(body);
    else if (this.tab === 'graphics') this.renderGraphics(body);
    else this.renderLayout(body);
  }

  renderCatalog(body) {
    const zone = this.viewer.currentZone;
    const cats = this.catalog.categories;
    const q = this.query.trim().toLowerCase();
    const items = this.catalog.items.filter((d) =>
      (!this.filterZone || d.zones.includes(zone)) &&
      (this.cat === 'all' || d.cat === this.cat) &&
      (!q || L(d.name).toLowerCase().includes(q)));
    body.innerHTML = `
      <div class="filter-row">
        <div class="seg small">
          <button data-fz="1" class="${this.filterZone ? 'on' : ''}">${t('recommended')}: ${L(ZONES[zone].label)}</button>
          <button data-fz="0" class="${!this.filterZone ? 'on' : ''}">${t('all')}</button>
        </div>
      </div>
      <input class="search" id="search" placeholder="${t('search')}" value="${esc(this.query)}" />
      <div class="chips">
        <button data-cat="all" class="${this.cat === 'all' ? 'on' : ''}">${t('all')}</button>
        ${Object.entries(cats).map(([k, v]) => `<button data-cat="${k}" class="${this.cat === k ? 'on' : ''}">${L(v)}</button>`).join('')}
      </div>
      <p class="zone-hint">${L(ZONES[zone].hint)}</p>
      <div class="grid">
        ${items.map((d) => `
          <button class="card" data-add="${d.id}">
            <span class="thumb"><img data-thumb="${d.id}" alt="" ${this.thumbs.cache.has(d.id) ? `src="${this.thumbs.cache.get(d.id)}"` : ''}/></span>
            <span class="card-name">${esc(L(d.name))}</span>
            <span class="card-price">${money(d.price, this.pricing)} <small>${this.unit()}</small></span>
            ${d.print || d.screen ? `<span class="tag">${icon('image', 12)}</span>` : ''}
            ${d.mount === 'wall' ? '<span class="tag wall">⟂</span>' : ''}
          </button>`).join('') || `<p class="empty">—</p>`}
      </div>`;
    body.querySelectorAll('[data-fz]').forEach((b) => b.addEventListener('click', () => { this.filterZone = b.dataset.fz === '1'; this.renderPanel(); }));
    body.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => { this.cat = b.dataset.cat; this.renderPanel(); }));
    const s = $('#search', body);
    s.addEventListener('input', () => { this.query = s.value; const pos = s.selectionStart; this.renderPanel(); const n = $('#search'); n.focus(); n.setSelectionRange(pos, pos); });
    body.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => this.editor.startPlacing(b.dataset.add)));
    for (const d of items) {
      if (!this.thumbs.cache.has(d.id)) this.thumbs.request(d, (url) => { const img = $(`[data-thumb="${d.id}"]`); if (img) img.src = url; });
    }
  }

  /** "Recommended 3322 × 1200 px · 2.77:1 · JPG/PNG or MP4" */
  specHtml(px, video = true) {
    if (!px) return '';
    const [w, h] = px, r = w / h;
    const ratio = Math.abs(r - 16 / 9) < 0.02 ? '16:9' : Math.abs(r - 9 / 16) < 0.02 ? '9:16' : r >= 1 ? `${r.toFixed(2)}:1` : `1:${(1 / r).toFixed(2)}`;
    return `<span class="spec">${icon('image', 12)} ${t('recommended2')} <b>${w} × ${h} px</b> · ${ratio} · ${video ? 'JPG/PNG/MP4' : 'JPG/PNG'}</span>`;
  }

  itemSpec(it, slot) {
    const m = it.obj.userData.targets[slot]?.[0];
    const fixed = { bf_entrance: [1000, 2000], bf_one: [1000, 2000], bf_wall: [2000, 2000], kiosk: [1000, 1690] }[it.def.id];
    if (fixed) return fixed;
    const a = m?.userData.aspect;
    if (!a) return null;
    return a >= 1 ? [2000, Math.round(2000 / a)] : [Math.round(2000 * a), 2000];
  }

  presetStrip(attr, key, current) {
    return `<div class="presets">${this.presets.map((p) => `<button class="pthumb ${current === p.id ? 'on' : ''}" ${attr}="${key}" data-preset="${p.id}" title="${esc(p.name)}"><img src="${asset(p.thumb)}" alt="${esc(p.name)}" loading="lazy"/></button>`).join('')}</div>`;
  }

  async applyPreset(id) {
    const p = this.presets.find((x) => x.id === id);
    return p ? contentFromPreset(p, asset(p.file)) : null;
  }

  renderGraphics(body) {
    const S = this.surfaces;
    const byZone = {};
    for (const s of S.active()) (byZone[s.zone] ||= []).push(s);
    const fee = (s) => this.pricing.surfaces[surfaceKind(s)].setup;
    const row = (s) => `
        <div class="surf ${s.content && !s.content.preset ? 'has' : ''}">
          <div class="surf-top">
            <div class="surf-thumb">${s.content ? `<img src="${thumbOf(s.content)}" alt=""/>` : icon('image', 20)}${s.content?.kind === 'video' ? '<b>▶</b>' : ''}</div>
            <div class="surf-main">
              <strong>${esc(L(s.label))}</strong>
              <small>${s.content ? esc(s.content.name) + (s.content.preset ? ` · ${t('freeGfx')}` : ` · ${money(fee(s), this.pricing)}`) : t('noContent')}</small>
              ${this.specHtml(this.specs?.[s.key], s.content?.kind === 'video' || s.kind !== 'print')}
              <div class="surf-actions">
                <button class="mini" data-up="${s.key}">${icon('upload', 14)}${t('uploadOwn')}</button>
                ${s.content && !s.meshes ? `<select class="mini" data-fit="${s.key}"><option value="cover" ${s.fit === 'cover' ? 'selected' : ''}>${t('fitCover')}</option><option value="stretch" ${s.fit === 'stretch' ? 'selected' : ''}>${t('fitStretch')}</option></select>` : ''}
                <button class="mini" data-look="${s.key}" title="${t('focus')}">${icon('eye', 14)}</button>
                ${s.content ? `<button class="mini danger" data-clear="${s.key}" title="${t('clear')}">${icon('x', 14)}</button>` : ''}
              </div>
            </div>
          </div>
          ${this.presetStrip('data-sp', s.key, s.content?.preset)}
        </div>`;
    const light = this.state.roomLight || 'auto';
    body.innerHTML = `<p class="intro">${t('graphicsIntro')}</p>` + ['room', 'lobby', 'entrance'].filter((z) => byZone[z] || z === 'lobby').map((z) => `
      <h4 class="group-title">${L(ZONES[z].label)}</h4>
      ${z === 'room' ? `
        <div class="opt-row"><label>${t('roomLights')}</label>
          <div class="seg small">${['auto', 'on', 'dim', 'off'].map((k) => `<button data-light="${k}" class="${light === k ? 'on' : ''}">${t('light_' + k)}</button>`).join('')}</div></div>
        <div class="row-actions"><button class="ghost-btn" data-allwalls>${icon('upload', 15)}${t('applyAllWalls')}</button><button class="ghost-btn" data-sync>${icon('sync', 15)}${t('syncVideos')}</button></div>` : ''}
      ${z === 'lobby' ? `
        <div class="opt-row"><label>${t('lobbyWall')}</label>
          <div class="seg small">${['banner', 'none', 'frames'].map((k) => `<button data-wall="${k}" class="${S.wallMode === k ? 'on' : ''}">${t('wall_' + k)}</button>`).join('')}</div></div>` : ''}
      ${(byZone[z] || []).map(row).join('')}`).join('') + `<p class="muted small">${t('entranceHint')}</p>`;

    body.querySelectorAll('[data-up]').forEach((b) => b.addEventListener('click', () => this.pickFile((c) => { S.set(b.dataset.up, c); this.lookAtSurface(b.dataset.up); })));
    body.querySelectorAll('[data-sp]').forEach((b) => b.addEventListener('click', async () => { S.set(b.dataset.sp, await this.applyPreset(b.dataset.preset)); }));
    body.querySelectorAll('[data-fit]').forEach((x) => x.addEventListener('change', () => S.setFit(x.dataset.fit, x.value)));
    body.querySelectorAll('[data-look]').forEach((b) => b.addEventListener('click', () => this.lookAtSurface(b.dataset.look)));
    body.querySelectorAll('[data-clear]').forEach((b) => b.addEventListener('click', () => S.set(b.dataset.clear, null)));
    body.querySelectorAll('[data-light]').forEach((b) => b.addEventListener('click', () => { this.state.roomLight = b.dataset.light; this.updateRoomLight(); this.renderPanel(); this.save(); }));
    body.querySelectorAll('[data-wall]').forEach((b) => b.addEventListener('click', () => { S.setWallMode(b.dataset.wall); this.lookAtSurface('banner_lobby'); this.save(); }));
    body.querySelector('[data-allwalls]')?.addEventListener('click', () => this.pickFile((c) => {
      ['wall_left', 'wall_back', 'wall_right', 'floor'].forEach((k) => S.list[k] && S.set(k, c));
      this.lookAtSurface('wall_back');
    }));
    body.querySelector('[data-sync]')?.addEventListener('click', () => S.syncVideos());
  }

  /** Projection reads best in a dark room: 'auto' dims the room whenever something is projected. */
  updateRoomLight() {
    const m = this.state.roomLight || 'auto';
    const lv = { on: 1, dim: 0.45, off: 0.14 }[m] ?? (this.surfaces.hasProjection() ? 0.2 : 1);
    this.viewer.setRoomLight(lv);
  }

  lookAtSurface(key) {
    const s = this.surfaces.list[key];
    if (this.viewer.mode === 'map') this.setView('3d');
    const f = this.surfaces.focusView(key);
    if (f) this.viewer.nav.flyTo(f.eye, f.target);
    else if (s?.zone) this.goZone(s.zone);
  }

  renderLayout(body) {
    const items = this.editor.items;
    if (!items.length) {
      body.innerHTML = `<p class="empty big">${t('emptyLayout')}</p><button class="ghost-btn wide" id="btn-defaults">${icon('reset', 15)}${t('resetDefaults')}</button>`;
      $('#btn-defaults', body).addEventListener('click', () => this.resetDefaults());
      return;
    }
    body.innerHTML = ZONE_ORDER.map((z) => {
      const list = items.filter((i) => i.zone === z);
      if (!list.length) return '';
      return `<h4 class="group-title">${L(ZONES[z].label)} <small>${list.length}</small></h4>` + list.map((it) => `
        <div class="lrow ${this.editor.selected === it ? 'on' : ''}" data-sel="${it.uid}">
          <span class="lthumb"><img src="${this.thumbs.cache.get(it.def.id) || ''}" alt=""/></span>
          <span class="lname">${esc(L(it.def.name))}${it.print || it.screen ? ' ' + icon('image', 12) : ''}</span>
          <span class="lprice">${it.included ? `<span class="inc-badge">${t('included')}</span>` : money(it.def.price, this.pricing)}</span>
          <button class="mini danger" data-del="${it.uid}">${icon('trash', 14)}</button>
        </div>`).join('');
    }).join('') + `<div class="row-actions wide"><button class="ghost-btn" id="btn-defaults">${icon('reset', 15)}${t('resetDefaults')}</button><button class="ghost-btn danger" id="btn-reset">${icon('trash', 15)}${t('reset')}</button></div>`;
    body.querySelectorAll('[data-sel]').forEach((r) => r.addEventListener('click', (e) => {
      if (e.target.closest('[data-del]')) return;
      const it = items.find((i) => i.uid === +r.dataset.sel);
      this.editor.select(it);
      this.focusItem(it);
      this.renderPanel();
    }));
    body.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => this.editor.remove(items.find((i) => i.uid === +b.dataset.del))));
    $('#btn-reset', body).addEventListener('click', () => { if (confirm(t('resetConfirm'))) this.editor.clear(); });
    $('#btn-defaults', body).addEventListener('click', () => this.resetDefaults());
  }

  /** Put the venue's own décor (trees, B-Frame, sofa, plants…) back in its original place. */
  async resetDefaults() {
    this.editor.clear();
    await this.editor.restore((this.defaults || []).map((d) => ({ id: d.id, p: d.p, r: d.r || 0, inc: true })));
  }

  focusItem(it) {
    if (this.viewer.mode === 'map') return;
    const p = it.obj.position;
    const nav = this.viewer.nav;
    const dir = new THREE.Vector3(nav.pos.x - p.x, 0, nav.pos.z - p.z);
    if (dir.length() < 0.1) dir.set(0, 0, -1);
    dir.normalize();
    const eye = p.clone().addScaledVector(dir, 3.2);
    eye.y = 1.6;
    nav.flyTo(eye.toArray(), [p.x, 0.9, p.z], 1.2);
  }

  // ---------------------------------------------------------------- inspector
  renderInspector() {
    const it = this.editor.selected, el = $('#inspector');
    if (!it) { el.hidden = true; return; }
    el.hidden = false;
    const d = it.def, wall = d.mount === 'wall';
    const tg = it.obj.userData.targets;
    const tintable = it.obj.userData.tint?.length;
    el.innerHTML = `
      <div class="insp-head">
        <div><small>${L(ZONES[it.zone]?.label || {})}</small><strong>${esc(L(d.name))}</strong></div>
        <button class="icon-btn" data-act="close">${icon('x')}</button>
      </div>
      ${d.desc ? `<p class="insp-desc">${esc(L(d.desc))}</p>` : ''}
      <div class="insp-price">${it.included ? `<span class="inc-badge">${t('included')}</span> ${t('includedHint')}` : `<b>${money(d.price, this.pricing)}</b> ${this.unit()} · ${money(d.setup || 0, this.pricing)} ${t('setup')}`}</div>
      <div class="insp-tools">
        <button data-act="translate" class="${this.editor.mode !== 'rotate' || wall ? 'on' : ''}">${icon('move', 16)}${t('move')}</button>
        ${wall ? '' : `<button data-act="rotate" class="${this.editor.mode === 'rotate' ? 'on' : ''}">${icon('rotate', 16)}${t('rotate')}</button>
        <button data-act="ccw" title="-45°">${icon('ccw', 16)}</button><button data-act="cw" title="+45°">${icon('cw', 16)}</button>`}
      </div>
      ${tintable ? `<div class="insp-sec"><label>${t('color')}</label><div class="swatches">${TINTS.map((c) => `<button data-tint="${c}" style="--c:${c}" class="${it.tint === c ? 'on' : ''}"></button>`).join('')}<input type="color" data-tintc value="${it.tint || '#ffffff'}"/></div></div>` : ''}
      ${tg.print.length ? this.slotHtml(it, 'print', t('printUpload')) : ''}
      ${tg.screen.length ? this.slotHtml(it, 'screen', t('screenUpload')) : ''}
      <div class="insp-foot">
        <button class="ghost-btn" data-act="dup">${icon('copy', 15)}${t('duplicate')}</button>
        <button class="ghost-btn danger" data-act="del">${icon('trash', 15)}${t('remove')}</button>
      </div>`;
    el.onclick = (e) => {
      const b = e.target.closest('[data-act],[data-tint],[data-slot],[data-slotclear],[data-ipreset]');
      if (!b) return;
      const a = b.dataset.act;
      if (a === 'close') this.editor.select(null);
      else if (a === 'translate' || a === 'rotate') { this.editor.setMode(a); this.renderInspector(); }
      else if (a === 'ccw') this.editor.rotateSelected(-45);
      else if (a === 'cw') this.editor.rotateSelected(45);
      else if (a === 'dup') this.editor.duplicate();
      else if (a === 'del') this.editor.remove();
      else if (b.dataset.tint) this.editor.setTint(it, b.dataset.tint);
      else if (b.dataset.slot) this.pickFile((c) => this.editor.setContent(it, b.dataset.slot, c), b.dataset.slot === 'print' ? 'image/*' : undefined);
      else if (b.dataset.slotclear) this.editor.setContent(it, b.dataset.slotclear, null);
      else if (b.dataset.ipreset) this.applyPreset(b.dataset.preset).then((c) => this.editor.setContent(it, b.dataset.ipreset, c));
    };
    $('[data-tintc]', el)?.addEventListener('input', (e) => this.editor.setTint(it, e.target.value));
  }

  slotHtml(it, slot, label) {
    const c = it[slot];
    return `<div class="insp-sec"><label>${label} <small>${t('customFee')} +${money(this.pricing.itemPrintFee || 0, this.pricing)}</small></label>
      ${this.specHtml(this.itemSpec(it, slot), slot === 'screen')}
      <div class="slot">${c ? `<img src="${thumbOf(c)}" alt=""/><span>${esc(c.name)}</span>` : `<span class="muted">${t('noContent')}</span>`}
      <button class="mini" data-slot="${slot}">${icon('upload', 14)}${t('uploadOwn')}</button>
      ${c ? `<button class="mini danger" data-slotclear="${slot}">${icon('x', 14)}</button>` : ''}</div>
      ${this.presetStrip('data-ipreset', slot, c?.preset)}</div>`;
  }

  pickFile(cb, accept) {
    const inp = $('#file-in');
    inp.accept = accept || 'image/*,video/mp4,video/webm,video/quicktime';
    inp.value = '';
    inp.onchange = async () => {
      const f = inp.files[0];
      if (!f) return;
      try { cb(await contentFromFile(f)); } catch (e) { this.toast('⚠ ' + (e.message || e)); }
    };
    inp.click();
  }

  renderPlacing(def) {
    const el = $('#placing-hint');
    if (!def) { el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = `<strong>${esc(L(def.name))}</strong> · ${def.mount === 'wall' ? t('placingWall') : t('placing')} <kbd>${t('esc')}</kbd>`;
  }

  // ---------------------------------------------------------------- quote dock + modal
  limits() {
    const V = this.pricing.venue, R = this.pricing.rehearsal;
    return { event: { min: V.minHours || 1, max: V.maxHours || 16 }, rehearsal: { min: R.minHours || 1, max: R.maxHours || 8 } };
  }

  quote() {
    return computeQuote({ pricing: this.pricing, items: this.editor.items, surfaces: this.surfaces.active(), booking: this.state });
  }

  changeHours(delta) {
    const L = this.limits().event, e = this.state.event;
    e.hours = Math.min(L.max, Math.max(L.min, e.hours + delta));
    this.renderDock(); this.save();
    if (this.cal) { this.cal.render(); this.renderQuoteSide(); }
  }

  renderDock() {
    const q = this.quote(), P = this.pricing, s = this.state;
    $('#dock').innerHTML = `
      <div class="dock-days">
        <label>${t('duration')}</label>
        <div class="stepper">
          <button data-d="-1" aria-label="Fewer hours">${icon('minus', 16)}</button>
          <span><b>${s.event.hours}</b> ${t('hourUnit')}</span>
          <button data-d="1" aria-label="More hours">${icon('plus', 16)}</button>
        </div>
      </div>
      <div class="dock-total">
        <label>${t('total')} <small>(${t('net')})</small></label>
        <strong>${money(q.net, P)}</strong>
        <small>${s.event.start != null ? fmtBooking(s.event) : t('placeholderNote')}</small>
      </div>
      <button class="cta" id="btn-quote">${icon('calendar', 18)}${t('toQuote')}</button>`;
    $('#dock').querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => this.changeHours(Number(b.dataset.d))));
    $('#btn-quote').addEventListener('click', () => this.openQuote());
  }

  openQuote() {
    const m = $('#modal');
    m.hidden = false;
    m.innerHTML = `
      <div class="modal-card">
        <header><h2>${t('quoteTitle')}</h2><button class="icon-btn" data-close aria-label="${t('close')}">${icon('x')}</button></header>
        <div class="modal-grid">
          <div class="modal-left">
            <p class="muted">${t('calHint')}</p>
            <div id="cal"></div>
            <div id="date-summary"></div>
          </div>
          <div class="modal-right" id="quote-side"></div>
        </div>
      </div>`;
    m.querySelector('[data-close]').addEventListener('click', () => this.closeQuote());
    m.onclick = (e) => { if (e.target === m) this.closeQuote(); };
    this.cal = new Calendar($('#cal'), this.av, this.state, this.limits(), () => { this.renderQuoteSide(); this.renderDock(); this.save(); });
    this.renderQuoteSide();
  }

  closeQuote() { $('#modal').hidden = true; this.cal = null; }

  renderQuoteSide() {
    const q = this.quote(), P = this.pricing, s = this.state;
    const errs = this.cal ? this.cal.validate() : [];
    $('#date-summary').innerHTML = `
      <div class="dates">
        <div><i class="dot ev"></i><label>${t('eventDates')}</label><b>${fmtBooking(s.event)}</b></div>
        <div><i class="dot reh"></i><label>${t('rehearsalDate')}</label><b>${fmtBooking(s.rehearsal)}</b></div>
      </div>
      ${errs.map((e) => `<p class="err">${e}</p>`).join('')}`;
    const c = s.contact ||= {};
    $('#quote-side').innerHTML = `
      <h3>${t('lines')}</h3>
      <div class="lines">
        ${q.lines.map((l) => `<div class="line"><span>${esc(l.label)}${l.note ? `<small>${esc(l.note)}</small>` : ''}</span><b>${money(l.amount, P)}</b></div>`).join('')}
      </div>
      <div class="sums">
        <div><span>${t('subtotal')} (${t('net')})</span><b>${money(q.net, P)}</b></div>
        <div><span>${t('vat')} ${Math.round((P.vatRate || 0) * 100)}%</span><b>${money(q.vat, P)}</b></div>
        <div class="grand"><span>${t('grandTotal')} (${t('gross')})</span><b>${money(q.gross, P)}</b></div>
      </div>
      <p class="muted small">${t('placeholderNote')}</p>
      <h3>${t('contact')}</h3>
      <div class="form">
        ${['name', 'company', 'email', 'phone'].map((k) => `<input data-c="${k}" placeholder="${t(k)}" value="${esc(c[k] || '')}" ${k === 'email' ? 'type="email"' : ''}/>`).join('')}
        <textarea data-c="note" placeholder="${t('note')}" rows="2">${esc(c.note || '')}</textarea>
      </div>
      <div class="actions">
        <button class="cta" id="btn-send" ${errs.length ? 'disabled' : ''}>${icon('send', 17)}${t('send')}</button>
        <button class="ghost-btn" id="btn-pdf">${icon('download', 15)}${t('download')}</button>
        <button class="ghost-btn" id="btn-save">${icon('save', 15)}${t('saveJson')}</button>
        <button class="ghost-btn" id="btn-load">${icon('folder', 15)}${t('loadJson')}</button>
      </div>`;
    const side = $('#quote-side');
    side.querySelectorAll('[data-c]').forEach((i) => i.addEventListener('input', () => { c[i.dataset.c] = i.value; this.save(); }));
    $('#btn-send').addEventListener('click', () => this.sendRequest(q));
    $('#btn-pdf').addEventListener('click', () => this.printQuote(q));
    $('#btn-save').addEventListener('click', () => this.exportPlan());
    $('#btn-load').addEventListener('click', () => this.importPlan());
  }

  planText(q) {
    const P = this.pricing, s = this.state, c = s.contact || {};
    const lines = q.lines.map((l) => `- ${l.label}${l.note ? ` (${l.note})` : ''}: ${money(l.amount, P)}`).join('\n');
    return `${t('quoteTitle')} – Kanvas\n\n${t('eventDates')}: ${fmtBooking(s.event)}\n${t('rehearsalDate')}: ${fmtBooking(s.rehearsal)}\n\n${lines}\n\n${t('subtotal')}: ${money(q.net, P)}\n${t('vat')}: ${money(q.vat, P)}\n${t('grandTotal')}: ${money(q.gross, P)}\n\n${t('name')}: ${c.name || ''}\n${t('company')}: ${c.company || ''}\n${t('email')}: ${c.email || ''}\n${t('phone')}: ${c.phone || ''}\n${t('note')}: ${c.note || ''}`;
  }

  sendRequest(q) {
    const s = this.state;
    if (s.event.start == null || s.rehearsal.start == null) { this.toast(t('needDates')); return; }
    const to = this.pricing.contactEmail || '';
    const body = this.planText(q) + `\n\n---\n${JSON.stringify(this.planJson())}`;
    window.location.href = `mailto:${to}?subject=${encodeURIComponent('Kanvas – ' + t('quoteTitle'))}&body=${encodeURIComponent(body).slice(0, 1800)}`;
  }

  printQuote(q) {
    const P = this.pricing, s = this.state, c = s.contact || {};
    this.editor.tc.getHelper().visible = false;
    const img = this.viewer.screenshot();
    this.editor.tc.getHelper().visible = true;
    $('#print-root').innerHTML = `
      <div class="pq">
        <div class="pq-head"><div class="brand-xl"><img src="${asset('kanvas_logo.svg')}" alt="Kanvas" style="margin:0"/><span>${t('tagline')}</span></div><div>${new Date().toLocaleDateString('en-GB')}</div></div>
        <h1>${t('quoteTitle')}</h1>
        <img src="${img}" alt=""/>
        <table class="pq-meta">
          <tr><th>${t('eventDates')}</th><td>${fmtBooking(s.event)}</td></tr>
          <tr><th>${t('rehearsalDate')}</th><td>${fmtBooking(s.rehearsal)}</td></tr>
          <tr><th>${t('contact')}</th><td>${esc([c.name, c.company, c.email, c.phone].filter(Boolean).join(' · '))}</td></tr>
        </table>
        <table class="pq-lines">
          ${q.lines.map((l) => `<tr><td>${esc(l.label)}<small>${esc(l.note || '')}</small></td><td>${money(l.amount, P)}</td></tr>`).join('')}
          <tr class="sum"><td>${t('subtotal')} (${t('net')})</td><td>${money(q.net, P)}</td></tr>
          <tr class="sum"><td>${t('vat')} ${Math.round((P.vatRate || 0) * 100)}%</td><td>${money(q.vat, P)}</td></tr>
          <tr class="grand"><td>${t('grandTotal')}</td><td>${money(q.gross, P)}</td></tr>
        </table>
        <p class="small">${t('placeholderNote')}</p>
      </div>`;
    setTimeout(() => window.print(), 120);
  }

  planJson() {
    const s = this.state;
    return { v: 2, event: s.event, rehearsal: s.rehearsal, items: this.editor.serialize() };
  }

  exportPlan() {
    const blob = new Blob([JSON.stringify(this.planJson(), null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'kanvas-plan.json';
    a.click();
  }

  importPlan() {
    const inp = $('#json-in');
    inp.value = '';
    inp.onchange = async () => {
      try {
        const j = JSON.parse(await inp.files[0].text());
        this.editor.clear();
        if (j.event) Object.assign(this.state.event, j.event);
        if (j.rehearsal) Object.assign(this.state.rehearsal, j.rehearsal);
        await this.editor.restore(j.items || []);
        this.renderAll();
        if (this.cal) { this.cal.render(); this.renderQuoteSide(); }
      } catch (e) { this.toast('⚠ Could not read plan file'); }
    };
    inp.click();
  }
}

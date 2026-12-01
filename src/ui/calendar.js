import { getLang, t } from '../i18n.js';

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };

/** Two-date picker: exhibition (start + N days) and rehearsal (single day, before the exhibition). */
export class Calendar {
  constructor(el, availability, state, onChange) {
    this.el = el;
    this.av = availability;
    this.state = state; // { eventStart, rehearsal, days }
    this.onChange = onChange;
    this.pick = state.eventStart ? (state.rehearsal ? 'event' : 'rehearsal') : 'event';
    const today = new Date();
    this.minDay = iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() + (availability.leadDays || 0)));
    this.maxDay = iso(new Date(today.getFullYear(), today.getMonth() + (availability.monthsAhead || 12), today.getDate()));
    const start = state.eventStart ? parse(state.eventStart) : parse(this.minDay);
    this.month = new Date(start.getFullYear(), start.getMonth(), 1);
    this.booked = new Set(availability.booked || []);
    this.render();
  }

  isFree(s) {
    if (s < this.minDay || s > this.maxDay) return false;
    if (this.booked.has(s)) return false;
    if ((this.av.closedWeekdays || []).includes(parse(s).getDay())) return false;
    return true;
  }

  rangeFree(start, days) {
    for (let i = 0; i < days; i++) if (!this.isFree(addDays(start, i))) return false;
    return true;
  }

  eventDays() {
    const s = this.state;
    if (!s.eventStart) return [];
    return Array.from({ length: s.days }, (_, i) => addDays(s.eventStart, i));
  }

  validate() {
    const s = this.state;
    const errs = [];
    if (s.eventStart && !this.rangeFree(s.eventStart, s.days)) errs.push(t('errRange'));
    if (s.rehearsal && (!this.isFree(s.rehearsal) || (s.eventStart && s.rehearsal >= s.eventStart))) errs.push(t('errRehearsal'));
    return errs;
  }

  click(day) {
    const s = this.state;
    if (this.pick === 'event') {
      s.eventStart = day;
      if (s.rehearsal && s.rehearsal >= day) s.rehearsal = null;
      this.pick = 'rehearsal';
    } else {
      if (s.eventStart && day >= s.eventStart) { s.eventStart = day; s.rehearsal = null; this.pick = 'rehearsal'; }
      else { s.rehearsal = day; this.pick = 'event'; }
    }
    this.onChange();
    this.render();
  }

  render() {
    const lang = getLang();
    const locale = lang === 'hu' ? 'hu-HU' : 'en-GB';
    const m = this.month;
    const title = m.toLocaleDateString(locale, { year: 'numeric', month: 'long' });
    const first = (new Date(m.getFullYear(), m.getMonth(), 1).getDay() + 6) % 7; // Monday first
    const n = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
    const wd = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(locale, { weekday: 'short' }));
    const ev = new Set(this.eventDays());
    const s = this.state;
    let cells = '';
    for (let i = 0; i < first; i++) cells += '<span class="cal-cell empty"></span>';
    for (let d = 1; d <= n; d++) {
      const day = iso(new Date(m.getFullYear(), m.getMonth(), d));
      const free = this.isFree(day);
      const cls = ['cal-cell'];
      if (!free) cls.push(this.booked.has(day) ? 'booked' : 'off');
      if (ev.has(day)) cls.push('ev', !free ? 'conflict' : '');
      if (day === s.eventStart) cls.push('ev-start');
      if (day === s.rehearsal) cls.push('reh');
      cells += `<button type="button" class="${cls.join(' ')}" data-day="${day}" ${free || ev.has(day) ? '' : 'disabled'}>${d}</button>`;
    }
    const canPrev = new Date(m.getFullYear(), m.getMonth(), 0) >= parse(this.minDay.slice(0, 8) + '01');
    this.el.innerHTML = `
      <div class="cal-modes" role="tablist">
        <button type="button" class="cal-mode ${this.pick === 'event' ? 'on' : ''}" data-mode="event"><i class="dot ev"></i>${t('pickEvent')}</button>
        <button type="button" class="cal-mode ${this.pick === 'rehearsal' ? 'on' : ''}" data-mode="rehearsal"><i class="dot reh"></i>${t('pickRehearsal')}</button>
      </div>
      <div class="cal-head">
        <button type="button" class="icon-btn" data-nav="-1" ${canPrev ? '' : 'disabled'} aria-label="prev">‹</button>
        <strong>${title}</strong>
        <button type="button" class="icon-btn" data-nav="1" aria-label="next">›</button>
      </div>
      <div class="cal-grid">${wd.map((w) => `<span class="cal-wd">${w}</span>`).join('')}${cells}</div>
      <div class="cal-legend"><span><i class="dot free"></i>${t('free')}</span><span><i class="dot booked"></i>${t('booked')}</span><span><i class="dot ev"></i>${t('pickEvent')}</span><span><i class="dot reh"></i>${t('pickRehearsal')}</span></div>`;
    this.el.querySelectorAll('[data-day]').forEach((b) => b.addEventListener('click', () => this.click(b.dataset.day)));
    this.el.querySelectorAll('[data-nav]').forEach((b) => b.addEventListener('click', () => {
      this.month = new Date(m.getFullYear(), m.getMonth() + Number(b.dataset.nav), 1);
      this.render();
    }));
    this.el.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { this.pick = b.dataset.mode; this.render(); }));
  }
}

export const fmtDate = (s) => {
  if (!s) return t('notSelected');
  return parse(s).toLocaleDateString(getLang() === 'hu' ? 'hu-HU' : 'en-GB', { year: 'numeric', month: 'short', day: 'numeric', weekday: 'short' });
};
export { addDays };

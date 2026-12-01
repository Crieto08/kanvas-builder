import { t } from '../i18n.js';

// ---------------------------------------------------------------- time helpers
const pad = (n) => String(n).padStart(2, '0');
export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + (m || 0); };
export const fmtTime = (min) => `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`;
export const fmtDate = (s) => (s ? parse(s).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : t('notSelected'));

/** "Fri 4 Dec 2026, 10:00 – 16:00 (6 h)" */
export function fmtBooking(b) {
  if (!b?.date || b.start == null) return t('notSelected');
  return `${fmtDate(b.date)}, ${fmtTime(b.start)} – ${fmtTime(b.start + b.hours * 60)} (${b.hours} h)`;
}

/** Availability rules: opening hours, booked time ranges per day, lead time. */
export class Availability {
  constructor(cfg) {
    this.cfg = cfg;
    this.open = toMin(cfg.openFrom || '08:00');
    this.close = toMin(cfg.openTo || '22:00');
    this.step = cfg.slotMinutes || 60;
    const today = new Date();
    this.minDay = iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() + (cfg.leadDays || 0)));
    this.maxDay = iso(new Date(today.getFullYear(), today.getMonth() + (cfg.monthsAhead || 12), today.getDate()));
  }

  dayOpen(date) {
    return date >= this.minDay && date <= this.maxDay && !(this.cfg.closedWeekdays || []).includes(parse(date).getDay());
  }

  booked(date) {
    return (this.cfg.booked?.[date] || []).map(([a, b]) => [toMin(a), toMin(b)]);
  }

  /** Is [start, start+hours) inside opening hours and clear of bookings (and of `extra` ranges)? */
  free(date, start, hours, extra = []) {
    if (!this.dayOpen(date)) return false;
    const end = start + hours * 60;
    if (start < this.open || end > this.close) return false;
    return [...this.booked(date), ...extra].every(([a, b]) => end <= a || start >= b);
  }

  slotBooked(date, min) {
    return this.booked(date).some(([a, b]) => min >= a && min < b);
  }

  /** 'off' | 'full' | 'partial' | 'free' for the month grid. */
  dayStatus(date, minHours = 1) {
    if (!this.dayOpen(date)) return 'off';
    const b = this.booked(date);
    if (!b.length) return 'free';
    for (let s = this.open; s + minHours * 60 <= this.close; s += this.step) if (this.free(date, s, minHours)) return 'partial';
    return 'full';
  }
}

const stamp = (b) => (b?.date && b.start != null ? parse(b.date).getTime() + b.start * 60000 : null);

/** Booking picker: exhibition and rehearsal, each = day + start time + number of hours. */
export class Calendar {
  constructor(el, av, state, limits, onChange) {
    this.el = el;
    this.av = av;
    this.s = state;            // { event:{date,start,hours}, rehearsal:{...} }
    this.lim = limits;         // { event:{min,max}, rehearsal:{min,max} }
    this.onChange = onChange;
    this.mode = state.event.start != null && state.rehearsal.start == null ? 'rehearsal' : 'event';
    this.day = state[this.mode].date || state.event.date || av.minDay;
    const d = parse(this.day);
    this.month = new Date(d.getFullYear(), d.getMonth(), 1);
    this.render();
  }

  validate() {
    const { event: e, rehearsal: r } = this.s, errs = [];
    const sameDay = (a, b) => a.date && a.date === b.date && a.start != null && b.start != null;
    if (e.start != null && !this.av.free(e.date, e.start, e.hours)) errs.push(t('errEvent'));
    if (r.start != null) {
      const clash = sameDay(e, r) ? [[e.start, e.start + e.hours * 60]] : [];
      if (!this.av.free(r.date, r.start, r.hours, clash)) errs.push(t('errRehearsalSlot'));
      else if (e.start != null && stamp(r) + r.hours * 3600000 > stamp(e)) errs.push(t('errRehearsal'));
    }
    return errs;
  }

  pickSlot(min) {
    const b = this.s[this.mode];
    b.date = this.day;
    b.start = min;
    if (this.mode === 'event' && this.s.rehearsal.start == null) this.mode = 'rehearsal';
    this.onChange();
    this.render();
  }

  setHours(delta) {
    const b = this.s[this.mode], L = this.lim[this.mode];
    b.hours = Math.min(L.max, Math.max(L.min, b.hours + delta));
    this.onChange();
    this.render();
  }

  render() {
    const av = this.av, m = this.month, s = this.s;
    const title = m.toLocaleDateString('en-GB', { year: 'numeric', month: 'long' });
    const first = (new Date(m.getFullYear(), m.getMonth(), 1).getDay() + 6) % 7;
    const n = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
    const wd = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const cur = s[this.mode];
    let cells = '';
    for (let i = 0; i < first; i++) cells += '<span class="cal-cell empty"></span>';
    for (let d = 1; d <= n; d++) {
      const day = iso(new Date(m.getFullYear(), m.getMonth(), d));
      const st = av.dayStatus(day, this.lim[this.mode].min);
      const cls = ['cal-cell', st];
      if (day === this.day) cls.push('sel');
      if (day === s.event.date && s.event.start != null) cls.push('has-ev');
      if (day === s.rehearsal.date && s.rehearsal.start != null) cls.push('has-reh');
      cells += `<button type="button" class="${cls.join(' ')}" data-day="${day}" ${st === 'off' || st === 'full' ? 'disabled' : ''}>${d}<i></i></button>`;
    }
    const minMonth = parse(av.minDay);
    const canPrev = m > new Date(minMonth.getFullYear(), minMonth.getMonth(), 1);

    // hour slots for the selected day
    const inRange = (b, min) => b.date === this.day && b.start != null && min >= b.start && min < b.start + b.hours * 60;
    let slots = '';
    if (av.dayOpen(this.day)) {
      for (let min = av.open; min < av.close; min += av.step) {
        const booked = av.slotBooked(this.day, min);
        const fits = av.free(this.day, min, cur.hours);
        const cls = ['slot-btn'];
        if (booked) cls.push('booked');
        else if (!fits) cls.push('nofit');
        if (inRange(s.event, min)) cls.push('ev');
        if (inRange(s.rehearsal, min)) cls.push('reh');
        slots += `<button type="button" class="${cls.join(' ')}" data-min="${min}" ${booked || !fits ? 'disabled' : ''}>${fmtTime(min)}</button>`;
      }
    }
    this.el.innerHTML = `
      <div class="cal-modes" role="tablist">
        <button type="button" class="cal-mode ${this.mode === 'event' ? 'on' : ''}" data-mode="event"><i class="dot ev"></i>${t('pickEvent')}</button>
        <button type="button" class="cal-mode ${this.mode === 'rehearsal' ? 'on' : ''}" data-mode="rehearsal"><i class="dot reh"></i>${t('pickRehearsal')}</button>
      </div>
      <div class="cal-head">
        <button type="button" class="icon-btn" data-nav="-1" ${canPrev ? '' : 'disabled'} aria-label="Previous month">‹</button>
        <strong>${title}</strong>
        <button type="button" class="icon-btn" data-nav="1" aria-label="Next month">›</button>
      </div>
      <div class="cal-grid">${wd.map((w) => `<span class="cal-wd">${w}</span>`).join('')}${cells}</div>
      <div class="cal-legend"><span><i class="dot free"></i>${t('free')}</span><span><i class="dot partial"></i>${t('partial')}</span><span><i class="dot booked"></i>${t('booked')}</span></div>
      <div class="slots-head">
        <strong>${fmtDate(this.day)}</strong>
        <div class="stepper"><button type="button" data-h="-1" aria-label="Fewer hours">−</button><span><b>${cur.hours}</b> h</span><button type="button" data-h="1" aria-label="More hours">+</button></div>
      </div>
      <p class="muted small">${this.mode === 'event' ? t('slotHintEvent') : t('slotHintRehearsal')}</p>
      <div class="slots">${slots || `<p class="muted">${t('closedDay')}</p>`}</div>`;

    this.el.querySelectorAll('[data-day]').forEach((b) => b.addEventListener('click', () => { this.day = b.dataset.day; this.render(); }));
    this.el.querySelectorAll('[data-nav]').forEach((b) => b.addEventListener('click', () => {
      this.month = new Date(m.getFullYear(), m.getMonth() + Number(b.dataset.nav), 1);
      this.render();
    }));
    this.el.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
      this.mode = b.dataset.mode;
      if (s[this.mode].date) {
        this.day = s[this.mode].date;
        const d = parse(this.day);
        this.month = new Date(d.getFullYear(), d.getMonth(), 1);
      }
      this.render();
    }));
    this.el.querySelectorAll('[data-min]').forEach((b) => b.addEventListener('click', () => this.pickSlot(Number(b.dataset.min))));
    this.el.querySelectorAll('[data-h]').forEach((b) => b.addEventListener('click', () => this.setHours(Number(b.dataset.h))));
  }
}

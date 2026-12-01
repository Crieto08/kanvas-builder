import { L, t } from '../i18n.js';

/** Price breakdown for the current plan. Venue and rehearsal are charged per hour. */
export function computeQuote({ pricing, items, surfaces, booking }) {
  const lines = [];
  const V = pricing.venue, R = pricing.rehearsal;
  const h = Math.max(V.minHours || 1, booking.event.hours);
  const rh = Math.max(R.minHours || 1, booking.rehearsal.hours);
  const perHourItems = pricing.itemPricing === 'perHour';
  lines.push({ key: 'venue', label: L(V.label), amount: h * V.hourlyRate, note: `${h} h × ${money(V.hourlyRate, pricing)}` });
  lines.push({ key: 'rehearsal', label: L(R.label), amount: rh * R.hourlyRate, note: `${rh} h × ${money(R.hourlyRate, pricing)}` });

  const groups = new Map();
  for (const it of items) {
    const g = groups.get(it.def.id) || { def: it.def, qty: 0, prints: 0 };
    if (!it.included) g.qty++;   // venue's own décor is free (but still removable)
    if ((it.print && !it.print.preset) || (it.screen && !it.screen.preset)) g.prints++;
    groups.set(it.def.id, g);
  }
  for (const g of groups.values()) {
    if (g.qty) {
    const rent = g.def.price * g.qty * (perHourItems ? h : 1);
    const setup = (g.def.setup || 0) * g.qty;
    lines.push({ key: 'item:' + g.def.id, label: L(g.def.name), amount: rent + setup,
      note: `${g.qty} ${t('qty')} × ${money(g.def.price, pricing)}${perHourItems ? ` × ${h} h` : ''} ${t('rental')}${setup ? ` + ${t('setup')}` : ''}` });
    }
    const fee = (pricing.itemPrintFee || 0) * g.prints;
    if (fee) lines.push({ key: 'print:' + g.def.id, label: `${L(g.def.name)} – ${t('printFee')}`, amount: fee, note: `${g.prints} ${t('qty')}` });
  }
  for (const s of surfaces) {
    if (!s.content || s.content.preset || (s.slot && s.inactive)) continue;   // ready-made graphics are free
    const p = pricing.surfaces[surfaceKind(s)];
    lines.push({ key: 'surf:' + s.key, label: `${L(s.label)} – ${L(p.label)}`, amount: p.setup });
  }
  const net = lines.reduce((a, l) => a + l.amount, 0);
  const vat = Math.round(net * (pricing.vatRate || 0));
  return { lines, net, vat, gross: net + vat, hours: h };
}

export const surfaceKind = (s) => (s.kind === 'projection' ? 'projection' : s.kind === 'screen' ? 'screen' : 'print');

export function money(v, pricing) {
  try {
    return new Intl.NumberFormat(pricing.locale || 'en-GB', { style: 'currency', currency: pricing.currency || 'EUR', maximumFractionDigits: 0 }).format(v);
  } catch {
    return `${Math.round(v).toLocaleString('en-GB')} ${pricing.currency || ''}`;
  }
}

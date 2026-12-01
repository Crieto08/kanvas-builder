import { L, t } from '../i18n.js';

/** Build the price breakdown from the current plan. */
export function computeQuote({ pricing, items, surfaces, days }) {
  const lines = [];
  const d = Math.max(pricing.venue.minDays || 1, days);
  lines.push({ key: 'venue', label: L(pricing.venue.label), qty: d, unit: pricing.venue.dailyRate, amount: d * pricing.venue.dailyRate, note: `${d} ${t('dayUnit')}` });
  lines.push({ key: 'rehearsal', label: L(pricing.rehearsal.label), qty: 1, unit: pricing.rehearsal.price, amount: pricing.rehearsal.price });

  // items grouped by catalog id
  const groups = new Map();
  for (const it of items) {
    const g = groups.get(it.def.id) || { def: it.def, qty: 0, prints: 0 };
    g.qty++;
    if (it.print || it.screen) g.prints++;
    groups.set(it.def.id, g);
  }
  for (const g of groups.values()) {
    const rent = g.def.price * d * g.qty;
    const setup = (g.def.setup || 0) * g.qty;
    lines.push({ key: 'item:' + g.def.id, label: L(g.def.name), qty: g.qty, unit: g.def.price, amount: rent + setup, note: `${g.qty} ${t('qty')} × ${d} ${t('dayUnit')} ${t('rent')}${setup ? ` + ${t('setup')}` : ''}` });
    if (g.prints) {
      const fee = (pricing.itemPrintFee || 0) * g.prints;
      if (fee) lines.push({ key: 'print:' + g.def.id, label: `${L(g.def.name)} – ${t('printFee')}`, qty: g.prints, unit: pricing.itemPrintFee, amount: fee });
    }
  }
  // venue surfaces with content
  for (const s of surfaces) {
    if (!s.content) continue;
    const kind = s.kind === 'projection' ? 'projection' : s.kind === 'screen' ? 'screen' : 'print';
    const p = pricing.surfaces[kind];
    lines.push({ key: 'surf:' + s.key, label: `${L(s.label)} – ${L(p.label)}`, qty: 1, unit: p.setup, amount: p.setup });
  }
  const net = lines.reduce((a, l) => a + l.amount, 0);
  const vat = Math.round(net * (pricing.vatRate || 0));
  return { lines, net, vat, gross: net + vat, days: d };
}

export function money(v, pricing) {
  try {
    return new Intl.NumberFormat(pricing.locale || 'hu-HU', { style: 'currency', currency: pricing.currency || 'HUF', maximumFractionDigits: 0 }).format(v);
  } catch {
    return `${Math.round(v).toLocaleString()} ${pricing.currency || ''}`;
  }
}

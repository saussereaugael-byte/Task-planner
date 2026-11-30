import {
  addDays,
  dateISO,
  nextBusinessDayISO,
  toISODate,
} from './dates.js';

export function zoneForDept(dept) {
  const s = String(dept || '').trim();
  if (/^2[AB]$/i.test(s)) return 2;
  const n = parseInt(s, 10);
  if (!Number.isFinite(n)) return 1;
  if (n >= 1 && n <= 19) return 1;
  if (n >= 20 && n <= 54) return 2;
  return 3;
}

const IR_DATES = {
  2025: { 1: '2025-05-22', 2: '2025-05-29', 3: '2025-06-05' },
  2026: { 1: '2026-05-21', 2: '2026-05-28', 3: '2026-06-04' },
};

function firstThursdayOfJune(year) {
  let d = new Date(year, 5, 1);
  while (d.getDay() !== 4) d = addDays(d, 1);
  return d;
}

export function irDueDate(year, dept) {
  const zone = zoneForDept(dept);
  const table = IR_DATES[year];
  if (table) return table[zone];
  const t3 = firstThursdayOfJune(year);
  if (zone === 3) return toISODate(t3);
  if (zone === 2) return toISODate(addDays(t3, -7));
  return toISODate(addDays(t3, -14));
}

export function personalTaxSuggestions({ year, dept = '75' }) {
  const y = year;
  const prev = y - 1;
  const zone = zoneForDept(dept);
  const out = [];
  const push = (key, title, due, note) =>
    out.push({ key, title, due, note, board: 'maison', source: 'impots' });

  push(
    `tax-ir-${prev}`,
    `Déclaration de revenus ${prev} en ligne (formulaire 2042)`,
    irDueDate(y, dept),
    `Date limite zone ${zone} (département ${dept}). Déclaration papier : 19 mai ${y}.`,
  );

  for (const m of [2, 5, 9, 11]) {
    push(
      `tax-ir-acompte-${y}-${String(m).padStart(2, '0')}`,
      `Acompte provisionnel IR ${y} (revenus fonciers de la SCI) — échéance du 15/${String(m).padStart(2, '0')}`,
      nextBusinessDayISO(dateISO(y, m, 15)),
      'Revenus sans collecteur : acomptes les 15 février, mai, septembre et novembre.',
    );
  }

  push(
    `tax-tf-${y}`,
    `Paiement de la taxe foncière ${y}`,
    nextBusinessDayISO(dateISO(y, 10, 15)),
    'Avis disponibles fin août. Paiement en ligne possible jusqu’au 20/10.',
  );
  push(
    `tax-ifi-${y}`,
    `Déclaration et paiement de l'IFI ${y} (si patrimoine immobilier > 1,3 M€)`,
    nextBusinessDayISO(dateISO(y, 11, 15)),
    'Paiement en ligne possible jusqu’au 20/11.',
  );
  push(
    `tax-th-${y}`,
    `Paiement de la taxe d'habitation ${y} (résidence secondaire / logement vacant)`,
    nextBusinessDayISO(dateISO(y, 12, 15)),
    'Avis disponibles début novembre. Paiement en ligne possible jusqu’au 20/12.',
  );

  return out;
}

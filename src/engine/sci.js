import {
  addDays,
  dateISO,
  nextBusinessDayISO,
  secondBusinessDayAfterMay1,
  toISODate,
} from './dates.js';

export function teledeclarationDue(year) {
  return toISODate(addDays(secondBusinessDayAfterMay1(year), 15));
}

export function sciSuggestions({ year, regime = 'IR' }) {
  const y = year;
  const prev = y - 1;
  const out = [];
  const push = (key, title, due, note) =>
    out.push({ key, title, due, note, board: 'professionnel', source: 'sci' });

  push(
    `sci-cloture-${prev}`,
    `SCI — Arrêter les comptes annuels (bilan, compte de résultat) exercice ${prev}`,
    dateISO(y, 4, 30),
    "Clôture des comptes dans les 4 mois suivant la clôture du 31/12.",
  );
  push(
    `sci-decl-${prev}`,
    `SCI — Télédéclaration des résultats exercice ${prev} (${
      regime === 'IS' ? 'liasse 2065 + annexes' : 'formulaire 2072-S / 2072-C'
    })`,
    teledeclarationDue(y),
    '2e jour ouvré suivant le 1er mai + 15 jours calendaires (téléprocédure).',
  );
  push(
    `sci-ag-${prev}`,
    `SCI — Assemblée générale d'approbation des comptes exercice ${prev}`,
    dateISO(y, 6, 30),
    "Approbation des comptes dans les 6 mois de la clôture.",
  );
  push(
    `sci-gmbi-${y}`,
    "SCI — Déclaration d'occupation des biens immobiliers (GMBI)",
    dateISO(y, 6, 30),
    'Obligation annuelle via « Gérer mes biens immobiliers » sur impots.gouv.fr.',
  );
  push(
    `sci-cfe-decl-${y}`,
    'SCI — Déclaration CFE (formulaire 1447-M-SD)',
    teledeclarationDue(y),
    'À déposer en même temps que la déclaration de résultats.',
  );
  push(
    `sci-cfe-${y}`,
    `SCI — Paiement du solde de CFE ${y}`,
    nextBusinessDayISO(dateISO(y, 12, 15)),
    'CFE payable par télépaiement au plus tard le 15 décembre.',
  );

  if (regime === 'IS') {
    const labels = ['1er', '2e', '3e', '4e'];
    [3, 6, 9, 12].forEach((m, i) => {
      push(
        `sci-is-acompte-${y}-${String(m).padStart(2, '0')}`,
        `SCI — Acompte d'IS ${labels[i]} (relevé 2571-SD)`,
        nextBusinessDayISO(dateISO(y, m, 15)),
        `Acompte exigible le 15/${String(m).padStart(2, '0')} (dispense si IS de référence < 3 000 €).`,
      );
    });
    push(
      `sci-is-solde-${prev}`,
      `SCI — Paiement du solde d'IS exercice ${prev} (relevé 2572-SD)`,
      nextBusinessDayISO(dateISO(y, 5, 15)),
      "Solde dû au plus tard le 15 mai (15 du 4e mois suivant la clôture au 31/12).",
    );
  }

  for (let m = 1; m <= 12; m += 1) {
    push(
      `sci-tva-${y}-${String(m).padStart(2, '0')}`,
      `SCI — Déclaration de TVA CA3 du mois ${String(m).padStart(2, '0')}/${y}`,
      nextBusinessDayISO(dateISO(y, m, 20)),
      'Échéance mensuelle située entre le 15 et le 24 du mois suivant.',
    );
  }

  return out;
}

import {
  MONTHS_FR,
  addDays,
  addDaysISO,
  norm,
  parseISODate,
  toISODate,
} from './dates.js';

const TRAVEL_HINT =
  /vol|billet d'avion|e-?billet|boarding|hôtel|hotel|séjour|sejour|voyage|croisière|croisiere|confirmation de (?:réservation|reservation|vol)|réservation de vol/;

export function detectTrips(messages, now = new Date()) {
  const trips = [];
  for (const m of messages) {
    const text = `${m.subject || ''} ${m.snippet || ''}`;
    if (!TRAVEL_HINT.test(norm(text))) continue;

    const CITY = "[A-ZÀ-Þ][\\p{L}]*(?:\\s+[A-ZÀ-Þ][\\p{L}]*)*";
    let dest = null;
    let mm = text.match(
      new RegExp(`(?:vol|séjour|sejour|voyage|hôtel|hotel|croisière|croisiere)\\s+(?:à|a|pour|vers|en)\\s+(${CITY})`, 'u'),
    );
    if (mm) dest = mm[1].trim();
    if (!dest) {
      mm = text.match(
        new RegExp(`\\b(${CITY})\\s*(?:-|–|—|→|->)\\s*(${CITY})\\b`, 'u'),
      );
      if (mm) dest = mm[2].trim();
    }
    if (!dest) {
      mm = text.match(new RegExp(`(?:destination|arrivée|arrivee)\\s*:?\\s*(${CITY})`, 'iu'));
      if (mm) dest = mm[1].trim();
    }

    let start = null;
    let end = null;
    mm = text.match(/du\s+(\d{1,2})\s+(?:au|jusqu'au)\s+(\d{1,2})\s+(\p{L}+)\s+(\d{4})/iu);
    if (mm) {
      const month = MONTHS_FR[norm(mm[3])];
      if (month) {
        start = toISODate(new Date(Number(mm[4]), month - 1, Number(mm[1])));
        end = toISODate(new Date(Number(mm[4]), month - 1, Number(mm[2])));
      }
    }
    if (!start) {
      mm = text.match(
        /(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})\s*(?:au|-|–)\s*(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})/,
      );
      if (mm) {
        start = toISODate(new Date(Number(mm[3]), Number(mm[2]) - 1, Number(mm[1])));
        end = toISODate(new Date(Number(mm[6]), Number(mm[5]) - 1, Number(mm[4])));
      }
    }
    if (!start) {
      mm = text.match(/(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})/);
      if (mm) start = toISODate(new Date(Number(mm[3]), Number(mm[2]) - 1, Number(mm[1])));
    }
    if (!start) continue;
    if (parseISODate(start) < addDays(now, -1)) continue;

    trips.push({
      destination: dest || 'votre destination',
      start,
      end: end || addDaysISO(start, 3),
      source: m.subject || m.from || 'mail',
    });
  }

  const seen = new Set();
  return trips.filter((t) => {
    const k = `${t.destination}|${t.start}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function travelSuggestions(trips) {
  const out = [];
  for (const trip of trips) {
    const d = trip.destination;
    const s = trip.start;
    const slug = norm(d).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const push = (key, title, due, note) =>
      out.push({ key, title, due, note, board: 'voyage', source: 'voyage' });

    push(
      `voyage-valise-${s}-${slug}`,
      `Préparer la valise pour ${d}`,
      addDaysISO(s, -3),
      `Départ le ${s}${trip.end ? `, retour le ${trip.end}` : ''}.`,
    );
    push(
      `voyage-docs-${s}-${slug}`,
      `Vérifier passeport / visa pour ${d}`,
      addDaysISO(s, -7),
      'Contrôler la validité du passeport (6 mois après le retour selon les destinations).',
    );
    push(
      `voyage-repas-${s}-${slug}`,
      `Réserver les repas à ${d}`,
      addDaysISO(s, -7),
      `Voyage détecté via mail : ${trip.source}.`,
    );
    push(
      `voyage-activite-${s}-${slug}`,
      `Réserver une activité à ${d}`,
      addDaysISO(s, -7),
      `Voyage détecté via mail : ${trip.source}.`,
    );
    push(
      `voyage-billets-${s}-${slug}`,
      `Télécharger / imprimer les billets (${d})`,
      addDaysISO(s, -2),
      'Billets, vouchers hôtel et assurance voyage.',
    );
    push(
      `voyage-checkin-${s}-${slug}`,
      `Check-in en ligne pour ${d}`,
      addDaysISO(s, -1),
      'Check-in généralement ouvert 48h (voire 24h) avant le vol.',
    );
  }
  return out;
}

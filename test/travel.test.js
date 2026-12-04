import test from 'node:test';
import assert from 'node:assert/strict';
import { detectTrips, travelSuggestions } from '../src/engine/travel.js';

const now = new Date();

test('détection d’un voyage à venir depuis un mail de confirmation de vol', () => {
  const year =
    now > new Date(now.getFullYear(), 11, 29)
      ? now.getFullYear() + 1
      : now.getFullYear();
  const d1 = new Date(year, 11, 24);
  const d2 = new Date(year, 11, 29);
  const months = ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
  const msg = {
    id: 'm1',
    from: 'Air France',
    subject: `Confirmation de votre vol Paris – Venise du ${d1.getDate()} au ${d2.getDate()} ${months[d1.getMonth()]} ${d1.getFullYear()}`,
    snippet: 'Vol AF1234 Paris CDG → Venise VCE.',
  };
  const trips = detectTrips([msg], now);
  assert.equal(trips.length, 1);
  assert.equal(trips[0].destination, 'Venise');
  assert.equal(trips[0].start, `${year}-12-24`);
  assert.equal(trips[0].end, `${year}-12-29`);
});

test('un voyage passé est ignoré', () => {
  const past = new Date(now.getFullYear() - 1, 5, 10);
  const msg = {
    id: 'm2',
    subject: `Votre vol Paris – Lisbonne du ${past.getDate()} au ${past.getDate() + 5} juin ${past.getFullYear()}`,
    snippet: 'billet d’avion',
  };
  assert.equal(detectTrips([msg], now).length, 0);
});

test('suggestions voyage : repas, activité, check-in, valise, papiers, billets', () => {
  const trips = [{ destination: 'Venise', start: '2026-12-24', end: '2026-12-29', source: 'mail vol' }];
  const s = travelSuggestions(trips);
  const titles = s.map((x) => x.title);
  assert.ok(titles.some((t) => /Réserver les repas à Venise/.test(t)));
  assert.ok(titles.some((t) => /Réserver une activité à Venise/.test(t)));
  assert.ok(titles.some((t) => /Check-in en ligne pour Venise/.test(t)));
  assert.ok(titles.some((t) => /valise pour Venise/.test(t)));
  assert.ok(titles.some((t) => /passeport \/ visa pour Venise/.test(t)));
  assert.ok(s.every((x) => x.board === 'voyage'));
  const repas = s.find((x) => /repas/.test(x.title));
  assert.equal(repas.due, '2026-12-17');
  const checkin = s.find((x) => /Check-in/.test(x.title));
  assert.equal(checkin.due, '2026-12-23');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { detectTrips, travelSuggestions } from '../src/engine/travel.js';

const now = new Date();

test('détection d’un voyage à venir depuis un mail de confirmation de vol', () => {
  const d1 = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 20);
  const d2 = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 27);
  const months = ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
  const msg = {
    id: 'm1',
    from: 'Air France',
    subject: `Confirmation de votre vol Paris – Rome du ${d1.getDate()} au ${d2.getDate()} ${months[d1.getMonth()]} ${d1.getFullYear()}`,
    snippet: 'Vol AF1234 Paris CDG → Rome FCO.',
  };
  const trips = detectTrips([msg], now);
  assert.equal(trips.length, 1);
  assert.equal(trips[0].destination, 'Rome');
  const y = d1.getFullYear();
  const m = String(d1.getMonth() + 1).padStart(2, '0');
  const d = String(d1.getDate()).padStart(2, '0');
  assert.equal(trips[0].start, `${y}-${m}-${d}`);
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
  const trips = [{ destination: 'Rome', start: '2026-06-12', end: '2026-06-19', source: 'mail vol' }];
  const s = travelSuggestions(trips);
  const titles = s.map((x) => x.title);
  assert.ok(titles.some((t) => /Réserver les repas à Rome/.test(t)));
  assert.ok(titles.some((t) => /Réserver une activité à Rome/.test(t)));
  assert.ok(titles.some((t) => /Check-in en ligne pour Rome/.test(t)));
  assert.ok(titles.some((t) => /valise pour Rome/.test(t)));
  assert.ok(titles.some((t) => /passeport \/ visa pour Rome/.test(t)));
  assert.ok(s.every((x) => x.board === 'voyage'));
  const repas = s.find((x) => /repas/.test(x.title));
  assert.equal(repas.due, '2026-06-05');
  const checkin = s.find((x) => /Check-in/.test(x.title));
  assert.equal(checkin.due, '2026-06-11');
});

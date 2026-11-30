import test from 'node:test';
import assert from 'node:assert/strict';
import { sciSuggestions } from '../src/engine/sci.js';

const regimeIS = sciSuggestions({ year: 2026, regime: 'IS' });
const regimeIR = sciSuggestions({ year: 2026, regime: 'IR' });

test('SCI IS 2026 : déclaration 2065 exercice 2025 due le 20/05/2026', () => {
  const s = regimeIS.find((x) => x.key === 'sci-decl-2025');
  assert.equal(s.due, '2026-05-20');
  assert.match(s.title, /2065/);
  assert.equal(s.board, 'professionnel');
});

test('SCI IR 2026 : déclaration 2072 exercice 2025 due le 20/05/2026', () => {
  const s = regimeIR.find((x) => x.key === 'sci-decl-2025');
  assert.equal(s.due, '2026-05-20');
  assert.match(s.title, /2072/);
});

test('SCI IS : 4 acomptes 2571 aux 15/03, 15/06, 15/09, 15/12 (jours ouvrés)', () => {
  const keys = ['sci-is-acompte-2026-03', 'sci-is-acompte-2026-06', 'sci-is-acompte-2026-09', 'sci-is-acompte-2026-12'];
  const dues = keys.map((k) => regimeIS.find((x) => x.key === k)?.due);
  assert.deepEqual(dues, ['2026-03-16', '2026-06-15', '2026-09-15', '2026-12-15']);
});

test('SCI IS : solde IS exercice 2025 (2572) au 15/05/2026', () => {
  const s = regimeIS.find((x) => x.key === 'sci-is-solde-2025');
  assert.equal(s.due, '2026-05-15');
});

test('SCI IR : pas d’acompte IS généré', () => {
  assert.equal(regimeIR.filter((x) => x.key.startsWith('sci-is-')).length, 0);
});

test('SCI : bilan arrêté au 30/04, AG au 30/06, GMBI au 30/06, CFE au 15/12', () => {
  assert.equal(regimeIR.find((x) => x.key === 'sci-cloture-2025').due, '2026-04-30');
  assert.equal(regimeIR.find((x) => x.key === 'sci-ag-2025').due, '2026-06-30');
  assert.equal(regimeIR.find((x) => x.key === 'sci-gmbi-2026').due, '2026-06-30');
  assert.equal(regimeIR.find((x) => x.key === 'sci-cfe-2026').due, '2026-12-15');
});

test('SCI : 12 déclarations de TVA mensuelles générées', () => {
  assert.equal(regimeIR.filter((x) => x.key.startsWith('sci-tva-2026-')).length, 12);
});

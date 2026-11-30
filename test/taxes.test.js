import test from 'node:test';
import assert from 'node:assert/strict';
import { irDueDate, personalTaxSuggestions, zoneForDept } from '../src/engine/taxes.js';

test('zones par département', () => {
  assert.equal(zoneForDept('01'), 1);
  assert.equal(zoneForDept('75'), 3);
  assert.equal(zoneForDept('2A'), 2);
  assert.equal(zoneForDept('54'), 2);
  assert.equal(zoneForDept('974'), 3);
});

test('déclaration de revenus 2026 : zone 1 = 21/05, zone 2 = 28/05, zone 3 = 04/06', () => {
  assert.equal(irDueDate(2026, '01'), '2026-05-21');
  assert.equal(irDueDate(2026, '33'), '2026-05-28');
  assert.equal(irDueDate(2026, '75'), '2026-06-04');
});

test('suggestions impôts particuliers 2026 (dept 75)', () => {
  const list = personalTaxSuggestions({ year: 2026, dept: '75' });
  const ir = list.find((x) => x.key === 'tax-ir-2025');
  assert.equal(ir.due, '2026-06-04');
  assert.equal(ir.board, 'maison');
  assert.equal(list.find((x) => x.key === 'tax-tf-2026').due, '2026-10-15');
  assert.equal(list.find((x) => x.key === 'tax-th-2026').due, '2026-12-15');
  assert.equal(list.find((x) => x.key === 'tax-ifi-2026').due, '2026-11-16');
  const acomptes = list.filter((x) => x.key.startsWith('tax-ir-acompte-2026-')).map((x) => x.due);
  assert.deepEqual(acomptes, ['2026-02-16', '2026-05-15', '2026-09-15', '2026-11-16']);
});

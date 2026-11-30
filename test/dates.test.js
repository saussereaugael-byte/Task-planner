import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dateISO,
  nextBusinessDayISO,
  secondBusinessDayAfterMay1,
} from '../src/engine/dates.js';
import { teledeclarationDue } from '../src/engine/sci.js';

test('2e jour ouvré après le 1er mai 2026 = 5 mai 2026', () => {
  assert.equal(secondBusinessDayAfterMay1(2026).getFullYear(), 2026);
  assert.equal(dateISO(2026, 5, 5), '2026-05-05');
  const d = secondBusinessDayAfterMay1(2026);
  assert.equal(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, '2026-05-05');
});

test('télédeclaration 2026 = 2e jour ouvré après le 1er mai + 15 jours = 20 mai 2026', () => {
  assert.equal(teledeclarationDue(2026), '2026-05-20');
});

test('15 mars 2026 (dimanche) reporté au lundi 16 mars', () => {
  assert.equal(nextBusinessDayISO('2026-03-15'), '2026-03-16');
});

test('15 mai 2026 (vendredi ouvré) inchangé', () => {
  assert.equal(nextBusinessDayISO('2026-05-15'), '2026-05-15');
});

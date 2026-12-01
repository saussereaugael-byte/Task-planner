import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDueDate, suggestionsFromMail } from '../src/engine/mail.js';

const now = new Date(2026, 4, 10); // 10 mai 2026
const settings = { enfants: ['Armand'], defaultBoard: 'maison' };

test('extraction d’échéance « avant le 12 juin »', () => {
  assert.equal(parseDueDate('Merci de payer avant le 12 juin', now), '2026-06-12');
});

test('extraction d’échéance « avant le 03/06/2026 »', () => {
  assert.equal(parseDueDate('à renvoyer avant le 03/06/2026', now), '2026-06-03');
});

test('avant le 15/05 sans annee en decembre 2026 -> 15/05/2027 (annee suivante)', () => {
  const dec2026 = new Date(2026, 11, 1); // 1er décembre 2026
  assert.equal(parseDueDate('Merci de payer avant le 15/05', dec2026), '2027-05-15');
  assert.equal(parseDueDate('Merci de payer avant le 15/05/2026', dec2026), '2026-05-15');
  assert.equal(parseDueDate('Merci de payer avant le 15/01', dec2026), '2027-01-15');
});

test('extraction « pour vendredi » = prochain vendredi', () => {
  assert.equal(parseDueDate('à faire pour vendredi', now), '2026-05-15');
});

test('extraction « dans 3 jours »', () => {
  assert.equal(parseDueDate('dans 3 jours svp', now), '2026-05-13');
});

test('mail actionnable « merci de m’envoyer le devis signé » → suggestion pro avec échéance', () => {
  const out = suggestionsFromMail([
    { id: 'a', from: 'Client Dupont', subject: "Merci de m'envoyer le devis signé avant le 15 mai 2026", snippet: 'Cordialement' },
  ], settings, now);
  assert.equal(out.length, 1);
  assert.equal(out[0].board, 'professionnel');
  assert.equal(out[0].due, '2026-05-15');
  assert.equal(out[0].source, 'mail');
});

test('mail syndic « merci de voter avant le … » → maison', () => {
  const out = suggestionsFromMail([
    { id: 'b', from: 'Syndic', subject: 'AG copropriété — merci de voter le budget travaux avant le 20 mai 2026', snippet: '' },
  ], settings, now);
  assert.equal(out.length, 1);
  assert.equal(out[0].board, 'maison');
});

test('newsletter et facture EDF sans action → ignorées', () => {
  const out = suggestionsFromMail([
    { id: 'c', from: 'Shop', subject: 'Newsletter : nos promotions de la semaine', snippet: 'désinscription' },
    { id: 'd', from: 'EDF', subject: 'Votre facture est disponible', snippet: 'montant prélevé' },
  ], settings, now);
  assert.equal(out.length, 0);
});

test('mail actionnable SCI → suggestion perso (personal = true)', () => {
  const out = suggestionsFromMail([
    { id: 'sci', from: 'Impots.gouv.fr', subject: 'Télédéclaration des résultats de la SCI — merci de signer la liasse 2065 avant le 15 mai 2026', snippet: 'Liasse 2065 à télédéclarer' },
  ], settings, now);
  assert.equal(out.length, 1);
  assert.equal(out[0].personal, true);
  assert.equal(out[0].board, 'professionnel');
});

test('mail actionnable non SCI → personal = false', () => {
  const out = suggestionsFromMail([
    { id: 'b2', from: 'Syndic', subject: 'AG copropriété — merci de voter avant le 20 mai 2026', snippet: '' },
  ], settings, now);
  assert.equal(out[0].personal, false);
});

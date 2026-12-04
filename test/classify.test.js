import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, isPersonal } from '../src/engine/classify.js';

const settings = { enfants: ['Armand', 'Léa'], defaultBoard: 'maison' };

test('Rdv Dentiste Armand → enfants (prénom d’enfant détecté)', () => {
  assert.equal(classify('Rdv Dentiste Armand', settings), 'enfants');
});

test('Réunion de parents à l’école → enfants', () => {
  assert.equal(classify("Réunion de parents à l'école primaire", settings), 'enfants');
});

test('Vol Paris – Venise → voyage', () => {
  assert.equal(classify('Confirmation de votre vol Paris – Venise', settings), 'voyage');
});

test('Réserver une activité à Venise → voyage', () => {
  assert.equal(classify('Réserver une activité à Venise', settings), 'voyage');
});

test('Travaux de rénovation de la cuisine → maison', () => {
  assert.equal(classify('Travaux de rénovation de la cuisine', settings), 'maison');
});

test('Paiement de la taxe foncière → maison', () => {
  assert.equal(classify('Paiement de la taxe foncière 2026', settings), 'maison');
});

test('Déclaration de revenus en ligne → maison', () => {
  assert.equal(classify('Déclaration de revenus 2025 en ligne', settings), 'maison');
});

test('Envoyer le devis signé au client Dupont → professionnel', () => {
  assert.equal(classify("Merci de m'envoyer le devis signé au client Dupont", settings), 'professionnel');
});

test('Télédéclaration des résultats de la SCI (liasse 2065) → professionnel', () => {
  assert.equal(classify('Télédéclaration des résultats de la SCI — liasse 2065', settings), 'professionnel');
});

test('Acompte IS de la SCI → professionnel', () => {
  assert.equal(classify("Acompte d'IS de la SCI (relevé 2571-SD)", settings), 'professionnel');
});

test('Contrôle technique voiture → maison', () => {
  assert.equal(classify('Contrôle technique voiture', settings), 'maison');
});

test('Texte sans indice → fenêtre par défaut (maison)', () => {
  assert.equal(classify('Faire quelque chose un jour', settings), 'maison');
});

test('isPersonal : les tâches relatives à la SCI sont perso', () => {
  assert.equal(isPersonal('Télédéclaration des résultats de la SCI — liasse 2065'), true);
  assert.equal(isPersonal("Acompte d'IS de la SCI (relevé 2571-SD)"), true);
  assert.equal(isPersonal('Assemblée générale de la société civile immobilière'), true);
  assert.equal(isPersonal('Liasse 2072 de la SCI'), true);
});

test('isPersonal : le reste n\'est pas perso', () => {
  assert.equal(isPersonal('Rdv Dentiste Armand'), false);
  assert.equal(isPersonal('AG de la copropriété — voter le budget'), false);
  assert.equal(isPersonal('Déclaration de revenus 2025'), false);
  assert.equal(isPersonal(''), false);
});

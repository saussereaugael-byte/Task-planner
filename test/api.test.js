import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../src/server.js';

let server;
let base;

test.before(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-data-'));
  server = createServer({ dataDir });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server.close());

async function call(p, options = {}) {
  const res = await fetch(base + p, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

test('GET /api/state expose 4 fenêtres et 4 colonnes', async () => {
  const { status, body } = await call('/api/state');
  assert.equal(status, 200);
  assert.deepEqual(body.boards.map((b) => b.id), ['maison', 'enfants', 'voyage', 'professionnel']);
  assert.equal(body.columns.length, 4);
  assert.ok(Array.isArray(body.tasks));
  assert.ok(Array.isArray(body.suggestions));
  assert.equal(body.settings.enfants.includes('Armand'), true);
});

test('CRUD tâches : création, déplacement de colonne, suppression', async () => {
  const created = await call('/api/tasks', {
    method: 'POST',
    body: JSON.stringify({ title: 'Appeler le plombier', board: 'maison', column: 'todo' }),
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.column, 'todo');

  const moved = await call(`/api/tasks/${created.body.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ column: 'doing' }),
  });
  assert.equal(moved.body.column, 'doing');

  const del = await call(`/api/tasks/${created.body.id}`, { method: 'DELETE' });
  assert.equal(del.status, 200);

  const after = await call('/api/state');
  assert.equal(after.body.tasks.find((t) => t.id === created.body.id), undefined);
});

test('POST /api/sync génère des suggestions classées (calendrier, mail, SCI, impôts, voyage)', async () => {
  const { status, body } = await call('/api/sync', { method: 'POST', body: '{}' });
  assert.equal(status, 200);
  assert.ok(body.added > 0);

  const state = await call('/api/state');
  const s = state.body.suggestions;

  const dentiste = s.find((x) => x.key === 'cal-evt-dentiste-armand');
  assert.ok(dentiste, 'suggestion calendrier dentiste Armand présente');
  assert.equal(dentiste.board, 'enfants');
  assert.match(dentiste.title, /Dentiste Armand/);

  const reunion = s.find((x) => x.key === 'cal-evt-reunion-acme');
  assert.equal(reunion.board, 'professionnel');

  const syndic = s.find((x) => x.key === 'mail-mail-syndic');
  assert.ok(syndic, 'suggestion mail syndic présente');
  assert.equal(syndic.board, 'maison');
  assert.ok(syndic.due, 'échéance extraite du mail');

  const devis = s.find((x) => x.key === 'mail-mail-client-dupont');
  assert.equal(devis.board, 'professionnel');

  assert.ok(!s.some((x) => x.source === 'sci' || x.source === 'impots'), 'aucune suggestion inventée (SCI/impôts) dans le flux');
  assert.ok(s.every((x) => ['calendrier', 'mail', 'voyage'].includes(x.source)), 'suggestions = connecteurs uniquement');
  assert.ok(s.some((x) => x.source === 'voyage' && /repas/i.test(x.title)), 'suggestion voyage (repas) présente (voyage détecté dans un mail)');
  assert.ok(s.some((x) => x.source === 'voyage' && /activité/i.test(x.title)), 'suggestion voyage (activité) présente');
});

test('acceptation d’une suggestion crée une tâche dans la bonne fenêtre', async () => {
  const before = await call('/api/state');
  const s = before.body.suggestions.find((x) => x.key === 'cal-evt-dentiste-armand');
  const res = await call(`/api/suggestions/${encodeURIComponent(s.key)}/accept`, {
    method: 'POST',
    body: JSON.stringify({ board: 'enfants' }),
  });
  assert.equal(res.status, 200);
  assert.ok(res.body.task);
  assert.equal(res.body.task.board, 'enfants');

  const after = await call('/api/state');
  assert.ok(after.body.tasks.some((t) => t.id === res.body.task.id && t.source === 'calendrier'));
  assert.equal(after.body.suggestions.find((x) => x.key === s.key), undefined);
});

test('refus d’une suggestion la retire de la liste', async () => {
  const before = await call('/api/state');
  const s = before.body.suggestions.find((x) => x.source === 'mail');
  const res = await call(`/api/suggestions/${encodeURIComponent(s.key)}/dismiss`, { method: 'POST' });
  assert.equal(res.status, 200);
  const after = await call('/api/state');
  assert.equal(after.body.suggestions.find((x) => x.key === s.key), undefined);
});

test('une suggestion refusée ne réapparaît pas au sync suivant', async () => {
  await call('/api/sync', { method: 'POST', body: '{}' });
  const state = await call('/api/state');
  const dismissed = Object.values(server.store.data.suggestions).filter((x) => x.status === 'dismissed');
  for (const d of dismissed) {
    assert.equal(state.body.suggestions.find((x) => x.key === d.key), undefined);
  }
});

test('PATCH /api/settings enregistre les prénoms des enfants', async () => {
  const res = await call('/api/settings', {
    method: 'PATCH',
    body: JSON.stringify({ enfants: 'Armand, Léa' }),
  });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.enfants, ['Armand', 'Léa']);
});

test('le serveur sert le frontend (GET /)', async () => {
  const res = await fetch(base + '/');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /Task Planner/);
});

test('route API inconnue → 404 JSON', async () => {
  const { status, body } = await call('/api/nope');
  assert.equal(status, 404);
  assert.ok(body.error);
});

test('POST /api/sync renvoie sources + warnings (démonstration sans connecteur réel)', async () => {
  const { status, body } = await call('/api/sync', { method: 'POST', body: '{}' });
  assert.equal(status, 200);
  assert.equal(body.sources.calendar, 'simulation');
  assert.equal(body.sources.mail, 'simulation');
  assert.deepEqual(body.warnings, []);
  const ids = body.connectors.map((c) => c.id);
  assert.ok(ids.includes('google-calendar') && ids.includes('gmail'));
  assert.ok(ids.includes('outlook-calendar') && ids.includes('outlook-mail'));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../src/server.js';

let server;
let base;

test.before(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-share-'));
  server = createServer({ dataDir });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server.close());

async function call(p, { device = 'anon', network, method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json', 'x-device-id': device };
  if (network) headers['x-network'] = network;
  const res = await fetch(base + p, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

const A = { device: 'tel-gael', network: 'vpn-maison' };
const B = { device: 'tel-partenaire', network: 'vpn-maison' };
const C = { device: 'tel-etranger', network: 'vpn-autre' };

test('tâche partagée 👫 : visible par les appareils du même réseau VPN, pas par les autres', async () => {
  const created = await call('/api/tasks', {
    ...A, method: 'POST',
    body: { title: 'Courses pour le couple', board: 'maison', shared: true },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.shared, true);
  assert.equal(created.body.ownerId, 'tel-gael');
  assert.equal(created.body.network, 'vpn-maison');

  const stateA = await call('/api/state', A);
  const stateB = await call('/api/state', B);
  const stateC = await call('/api/state', C);
  assert.ok(stateA.body.tasks.some((t) => t.id === created.body.id));
  assert.ok(stateB.body.tasks.some((t) => t.id === created.body.id && t.shared), 'B voit la tâche partagée');
  assert.equal(stateC.body.tasks.find((t) => t.id === created.body.id), undefined, 'C (autre réseau) ne la voit pas');
});

test('tâche privée : visible uniquement par son propriétaire', async () => {
  const created = await call('/api/tasks', {
    ...A, method: 'POST',
    body: { title: 'Note perso privée', board: 'maison', shared: false },
  });
  const stateA = await call('/api/state', A);
  const stateB = await call('/api/state', B);
  assert.ok(stateA.body.tasks.some((t) => t.id === created.body.id));
  assert.equal(stateB.body.tasks.find((t) => t.id === created.body.id), undefined);
});

test('un appareil du même réseau peut déplacer la tâche partagée ; un autre réseau → 403', async () => {
  const created = await call('/api/tasks', {
    ...A, method: 'POST',
    body: { title: 'Rdv dentiste Armand', board: 'enfants', shared: true },
  });
  const moved = await call(`/api/tasks/${created.body.id}`, {
    ...B, method: 'PATCH', body: { column: 'done' },
  });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.column, 'done');

  const forbidden = await call(`/api/tasks/${created.body.id}`, {
    ...C, method: 'PATCH', body: { column: 'todo' },
  });
  assert.equal(forbidden.status, 403);

  const stateC = await call('/api/state', C);
  assert.equal(stateC.body.tasks.find((t) => t.id === created.body.id), undefined);
});

test('acceptation d’une suggestion en tâche partagée 👫 : visible par le partenaire', async () => {
  await call('/api/sync', { ...A, method: 'POST', body: {} });
  const stateB = await call('/api/state', B);
  const s = stateB.body.suggestions.find((x) => x.key === 'cal-evt-dentiste-armand');
  assert.ok(s, 'suggestion présente pour B');
  const acc = await call(`/api/suggestions/${encodeURIComponent(s.key)}/accept`, {
    ...B, method: 'POST', body: { board: 'enfants', shared: true },
  });
  assert.equal(acc.status, 200);
  assert.equal(acc.body.task.shared, true);
  const stateA = await call('/api/state', A);
  assert.ok(stateA.body.tasks.some((t) => t.id === acc.body.task.id), 'A voit la tâche acceptée par B');
});

test('SSE : B reçoit en temps réel la création d’une tâche par A sur le même réseau', async () => {
  const ac = new AbortController();
  const res = await fetch(`${base}/api/events`, {
    headers: { 'x-device-id': B.device, 'x-network': B.network },
    signal: ac.signal,
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/event-stream/);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();

  await call('/api/tasks', {
    ...A, method: 'POST',
    body: { title: 'Tâche temps réel', board: 'voyage', shared: true },
  });

  let buf = '';
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline && !buf.includes('event: update')) {
    const { value, done } = await Promise.race([
      reader.read(),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout SSE')), 5000)),
    ]);
    if (done) break;
    buf += decoder.decode(value, { stream: true });
  }
  ac.abort();
  assert.match(buf, /event: update/);
  assert.match(buf, /"op":"create"/);
});

test('SSE : un appareil d’un autre réseau ne reçoit pas l’événement', async () => {
  const ac = new AbortController();
  const res = await fetch(`${base}/api/events`, {
    headers: { 'x-device-id': C.device, 'x-network': C.network },
    signal: ac.signal,
  });
  const reader = res.body.getReader();
  const decoder = new TextDecoder();

  await call('/api/tasks', {
    ...A, method: 'POST',
    body: { title: 'Tâche réseau A uniquement', board: 'maison', shared: true },
  });

  let buf = '';
  try {
    const { value } = await Promise.race([
      reader.read(),
      new Promise((_, rej) => setTimeout(() => rej(new Error('pas d’événement attendu')), 1500)),
    ]);
    buf = decoder.decode(value, { stream: true });
  } catch { /* timeout = OK */ }
  ac.abort();
  assert.doesNotMatch(buf, /event: update/);
});

test('PATCH /api/me enregistre le nom de l’appareil et la liste des appareils du réseau', async () => {
  await call('/api/me', { ...A, method: 'PATCH', body: { name: 'Téléphone de Gaël' } });
  await call('/api/me', { ...B, method: 'PATCH', body: { name: 'Téléphone du couple' } });
  const state = await call('/api/state', A);
  const names = state.body.devices.map((d) => d.name).sort();
  assert.deepEqual(names, ['Téléphone de Gaël', 'Téléphone du couple']);
  assert.equal(state.body.me.name, 'Téléphone de Gaël');
});

test('tâche SCI (perso) : jamais visible par le partenaire du même réseau, même si shared=true demandé', async () => {
  const created = await call('/api/tasks', {
    ...A, method: 'POST',
    body: { title: 'Acompte IS de la SCI — relevé 2571-SD', board: 'professionnel', shared: true },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.personal, true);
  assert.equal(created.body.shared, false);

  const stateA = await call('/api/state', A);
  const stateB = await call('/api/state', B);
  assert.ok(stateA.body.tasks.some((t) => t.id === created.body.id), 'le propriétaire voit sa tâche SCI');
  assert.equal(stateB.body.tasks.find((t) => t.id === created.body.id), undefined, 'le partenaire ne voit pas la tâche SCI');
});

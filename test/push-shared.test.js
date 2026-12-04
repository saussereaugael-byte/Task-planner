import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../src/server.js';

let server;
let base;

test.before(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-push-'));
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

const A = { device: 'tel-a', network: 'vpn-maison' };
const B = { device: 'tel-b', network: 'vpn-maison' };
const C = { device: 'tel-c', network: 'vpn-autre' };

test('POST /api/tasks/push-shared : envoie uniquement les tâches partagées du même réseau', async () => {
  const sharedAB = await call('/api/tasks', { ...A, method: 'POST', body: { title: 'Courses couple', board: 'maison', shared: true } });
  const sharedC = await call('/api/tasks', { ...C, method: 'POST', body: { title: 'Tâche autre réseau', board: 'maison', shared: true } });
  const privA = await call('/api/tasks', { ...A, method: 'POST', body: { title: 'Note perso', board: 'maison', shared: false } });
  assert.equal(sharedAB.status, 201);
  assert.equal(sharedC.status, 201);
  assert.equal(privA.status, 201);

  const push = await call('/api/tasks/push-shared', { ...B, method: 'POST', body: {} });
  assert.equal(push.status, 200);
  assert.equal(push.body.sent, 1);
  assert.deepEqual(push.body.taskIds, [sharedAB.body.id]);
  assert.equal(push.body.from, 'tel-b');
});

test('POST /api/sync accepte un paramètre device (appareil choisi pour la synchro)', async () => {
  const res = await call('/api/sync', { ...A, method: 'POST', body: { device: 'tel-b' } });
  assert.equal(res.status, 200);
  assert.ok(res.body.sources);
  const resDefault = await call('/api/sync', { ...A, method: 'POST', body: {} });
  assert.equal(resDefault.status, 200);
});

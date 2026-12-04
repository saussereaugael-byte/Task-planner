import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

process.env.MISTRAL_API_KEY = 'test-mistral-key';

const mistral = await import('../src/connectors/mistral.js');
const { connectorStatus, createConnectorContext, fetchCalendarEvents } = await import('../src/connectors/index.js');
const { createServer } = await import('../src/server.js');

function stubGateway(payload, calls) {
  return async (url, opts) => {
    calls.push({ url, opts });
    return {
      ok: true,
      status: 200,
      json: async () => payload,
    };
  };
}

test('callCalendarTool : POST /v1/connectors/google_calendar/tools/list_events/call avec bearer', async () => {
  const calls = [];
  const stub = stubGateway({ content: [{ type: 'text', text: JSON.stringify({ events: [] }) }] }, calls);
  await mistral.callCalendarTool('list_events', { pageSize: 10 }, stub);
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    'https://api.mistral.ai/v1/connectors/google_calendar/tools/list_events/call',
  );
  assert.equal(calls[0].opts.method, 'POST');
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer test-mistral-key');
  assert.deepEqual(JSON.parse(calls[0].opts.body), { arguments: { pageSize: 10 } });
});

test('listMistralCalendarEvents : fenetre temporelle et mapping vers le format app', async () => {
  const payload = {
    summary: 'saussereau.gael@gmail.com',
    events: [
      {
        id: 'evt1',
        summary: 'Rdv dentiste Armand',
        start: { dateTime: '2026-12-10T09:00:00+01:00' },
        location: 'Cabinet',
        description: 'détartrage',
      },
      {
        id: 'evt2',
        summary: 'Anniversaire',
        start: { date: '2026-12-25' },
      },
    ],
  };
  const calls = [];
  const stub = stubGateway({ content: [{ type: 'text', text: JSON.stringify(payload) }] }, calls);
  const now = new Date('2026-12-04T12:00:00Z');
  const events = await mistral.listMistralCalendarEvents(now, stub);
  const args = JSON.parse(calls[0].opts.body).arguments;
  assert.equal(args.startTime, new Date(now.getTime() - 45 * 86400000).toISOString());
  assert.equal(args.endTime, new Date(now.getTime() + 400 * 86400000).toISOString());
  assert.equal(events.length, 2);
  assert.deepEqual(events[0], {
    id: 'evt1',
    summary: 'Rdv dentiste Armand',
    start: '2026-12-10T09:00:00+01:00',
    location: 'Cabinet',
    description: 'détartrage',
    calendar: 'saussereau.gael@gmail.com',
  });
  assert.equal(events[1].start, '2026-12-25');
  assert.equal(events[1].summary, 'Anniversaire');
});

test('callCalendarTool : erreur HTTP propagée avec le détail', async () => {
  const stub = async () => ({
    ok: false,
    status: 401,
    json: async () => ({ detail: 'clé API invalide' }),
  });
  await assert.rejects(
    () => mistral.callCalendarTool('list_events', {}, stub),
    /clé API invalide/,
  );
});

test('saveStoredKey : clé stockée en 0600 dans dataDir, utilisée sans variable d\u2019environnement', async () => {
  const saved = process.env.MISTRAL_API_KEY;
  delete process.env.MISTRAL_API_KEY;
  try {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-mistral-key-'));
    assert.equal(mistral.mistralAuthorized(dataDir), false);
    mistral.saveStoredKey(dataDir, 'cle-depuis-ui');
    const file = path.join(dataDir, 'mistral-key.json');
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(mistral.loadStoredKey(dataDir), 'cle-depuis-ui');
    assert.equal(mistral.mistralAuthorized(dataDir), true);
    assert.equal(mistral.apiKey(dataDir), 'cle-depuis-ui');
    assert.equal(mistral.deleteStoredKey(dataDir), true);
    assert.equal(mistral.mistralAuthorized(dataDir), false);
    process.env.MISTRAL_API_KEY = 'cle-env';
    mistral.saveStoredKey(dataDir, 'cle-fichier');
    assert.equal(mistral.apiKey(dataDir), 'cle-env', 'la variable d\u2019environnement a priorit\u00e9');
  } finally {
    if (saved === undefined) delete process.env.MISTRAL_API_KEY;
    else process.env.MISTRAL_API_KEY = saved;
  }
});

test('API : PUT /api/connectors/mistral/key active le connecteur, DELETE le d\u00e9sactive', async () => {
  const saved = process.env.MISTRAL_API_KEY;
  delete process.env.MISTRAL_API_KEY;
  try {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-mistral-key-api-'));
    const server = createServer({ dataDir });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const call = async (p, o = {}) => {
      const res = await fetch(base + p, {
        method: o.method || 'GET',
        headers: { 'Content-Type': 'application/json', 'x-device-id': 't1' },
        body: o.body ? JSON.stringify(o.body) : undefined,
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    };

    let state = await call('/api/state');
    assert.equal(state.body.connectors.find((c) => c.id === 'mistral-google-calendar').status, 'not-configured');

    const bad = await call('/api/connectors/mistral/key', { method: 'PUT', body: {} });
    assert.equal(bad.status, 400);

    const put = await call('/api/connectors/mistral/key', { method: 'PUT', body: { key: 'cle-ui' } });
    assert.equal(put.status, 200);
    assert.equal(put.body.authorized, true);

    state = await call('/api/state');
    const mc = state.body.connectors.find((c) => c.id === 'mistral-google-calendar');
    assert.equal(mc.status, 'authorized');

    const del = await call('/api/connectors/mistral/key', { method: 'DELETE' });
    assert.equal(del.status, 200);
    assert.equal(del.body.authorized, false);
    state = await call('/api/state');
    assert.equal(state.body.connectors.find((c) => c.id === 'mistral-google-calendar').status, 'not-configured');

    server.close();
  } finally {
    if (saved === undefined) delete process.env.MISTRAL_API_KEY;
    else process.env.MISTRAL_API_KEY = saved;
  }
});

test('sans MISTRAL_API_KEY, le connecteur est not-configured et la synchro retombe en simulation', async () => {
  const saved = process.env.MISTRAL_API_KEY;
  delete process.env.MISTRAL_API_KEY;
  try {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-mistral-'));
    const ctx = createConnectorContext({ dataDir });
    const status = connectorStatus(ctx).find((c) => c.id === 'mistral-google-calendar');
    assert.equal(status.status, 'not-configured');
    assert.match(status.hint, /MISTRAL_API_KEY/);
    const cal = await fetchCalendarEvents(ctx, new Date());
    assert.equal(cal.source, 'simulation');
  } finally {
    process.env.MISTRAL_API_KEY = saved;
  }
});

test('avec MISTRAL_API_KEY, le statut est authorized et la synchro agrège la source mistral', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-mistral-api-'));
  const payload = { summary: 'cal', events: [{ id: 'e1', summary: 'Réunion', start: { dateTime: '2026-12-11T10:00:00+01:00' } }] };
  const stub = stubGateway({ content: [{ type: 'text', text: JSON.stringify(payload) }] }, []);
  const ctx = createConnectorContext({ dataDir });
  ctx.fetchImpl = stub;
  const status = connectorStatus(ctx).find((c) => c.id === 'mistral-google-calendar');
  assert.equal(status.status, 'authorized');
  const cal = await fetchCalendarEvents(ctx, new Date('2026-12-04T12:00:00Z'));
  assert.equal(cal.source, 'mistral');
  assert.equal(cal.events.length, 1);
  assert.equal(cal.events[0].summary, 'Réunion');
});

test('API : /api/state expose le connecteur mistral et /api/sync l\u2019utilise', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-mistral-srv-'));
  const payload = { summary: 'cal', events: [{ id: 'e9', summary: 'Sync Mistral', start: { dateTime: '2026-12-12T08:00:00+01:00' } }] };
  const gatewayCalls = [];
  const gateway = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      gatewayCalls.push({ url: req.url, body: JSON.parse(body || '{}') });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(payload) }] }));
    });
  });
  await new Promise((r) => gateway.listen(0, '127.0.0.1', r));
  const savedBase = process.env.MISTRAL_API_BASE_URL;
  process.env.MISTRAL_API_BASE_URL = `http://127.0.0.1:${gateway.address().port}`;
  const server = createServer({ dataDir });
  try {
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const state = await (await fetch(`${base}/api/state`, { headers: { 'x-device-id': 't1' } })).json();
    const mc = state.connectors.find((c) => c.id === 'mistral-google-calendar');
    assert.equal(mc.status, 'authorized');
    assert.equal(mc.provider, 'mistral');

    const syncRes = await fetch(`${base}/api/sync`, { method: 'POST', headers: { 'x-device-id': 't1' } });
    const sync = await syncRes.json();
    assert.equal(sync.sources.calendar, 'mistral');
    assert.ok(sync.added >= 0);
    assert.ok(gatewayCalls[0].url.includes('/v1/connectors/google_calendar/tools/list_events/call'));
  } finally {
    if (savedBase === undefined) delete process.env.MISTRAL_API_BASE_URL;
    else process.env.MISTRAL_API_BASE_URL = savedBase;
    server.close();
    gateway.close();
  }
});

test('listMistralGmailMessages : search_threads in:inbox newer_than:60d, mapping des messages', async () => {
  const payload = {
    threads: [
      { id: 't1', messages: [{ id: 'm1', sender: 'a@b.com', subject: 'Devis', snippet: 'Merci de...' }] },
      { id: 't2', messages: [{ id: 'm2', sender: 'c@d.com', subject: 'Vol Venise', snippet: 'confirmation' }] },
    ],
  };
  const calls = [];
  const stub = stubGateway({ content: [{ type: 'text', text: JSON.stringify(payload) }] }, calls);
  const messages = await mistral.listMistralGmailMessages(stub);
  assert.equal(calls[0].url, 'https://api.mistral.ai/v1/connectors/gmail/tools/search_threads/call');
  const args = JSON.parse(calls[0].opts.body).arguments;
  assert.equal(args.query, 'in:inbox newer_than:60d');
  assert.deepEqual(messages, [
    { id: 'm1', from: 'a@b.com', subject: 'Devis', snippet: 'Merci de...' },
    { id: 'm2', from: 'c@d.com', subject: 'Vol Venise', snippet: 'confirmation' },
  ]);
});

test('listMistralOutlookMessages : search_outlook inbox, parsing Subject/From des snippets', async () => {
  const payload = {
    results: {
      k1: { title: null, snippets: ['Subject: Réunion client\nFrom: client@x.fr\nDate: 2026-12-01T10:00:00Z\nBonjour, on se voit mardi ?'], metadata: { message_id: 'MSG1' } },
      k2: { title: 'Facture', snippets: [], description: 'desc', metadata: { message_id: 'MSG2' } },
    },
  };
  const calls = [];
  const stub = stubGateway({ content: [{ type: 'text', text: JSON.stringify(payload) }] }, calls);
  const messages = await mistral.listMistralOutlookMessages(stub);
  assert.equal(calls[0].url, 'https://api.mistral.ai/v1/connectors/outlook/tools/search_outlook/call');
  const args = JSON.parse(calls[0].opts.body).arguments;
  assert.equal(args.folder_id, 'inbox');
  assert.match(args.after, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(messages[0], { id: 'MSG1', from: 'client@x.fr', subject: 'Réunion client', snippet: 'Bonjour, on se voit mardi ?' });
  assert.equal(messages[1].subject, 'Facture');
});

test('la synchro mail agrège les sources mistral-gmail et mistral-outlook', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-mistral-mail-'));
  const ctx = createConnectorContext({ dataDir });
  const calls = [];
  ctx.fetchImpl = async (url, opts) => {
    calls.push(url);
    const isGmail = String(url).includes('/connectors/gmail/');
    const payload = isGmail
      ? { threads: [{ id: 't1', messages: [{ id: 'm1', sender: 'a@b.com', subject: 'S', snippet: 'x' }] }] }
      : { results: { k1: { snippets: ['Subject: T\nFrom: f@g.h\nbody'], metadata: { message_id: 'O1' } } } };
    return { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: JSON.stringify(payload) }] }) };
  };
  const { fetchMailMessages } = await import('../src/connectors/index.js');
  const mail = await fetchMailMessages(ctx, new Date());
  assert.equal(mail.source, 'mistral-gmail+mistral-outlook');
  assert.equal(mail.messages.length, 2);
});

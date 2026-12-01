import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

process.env.MICROSOFT_CLIENT_ID = 'ms-client-id-1234';
process.env.MICROSOFT_CLIENT_SECRET = 'ms-secret';
process.env.MICROSOFT_OAUTH_PORT = '18788';

const microsoft = await import('../src/connectors/microsoft.js');
const { createServer } = await import('../src/server.js');

test('buildAuthUrl : consent Microsoft v2.0 avec les bons scopes et redirect loopback', () => {
  const url = microsoft.buildAuthUrl('state-123');
  const u = new URL(url);
  assert.equal(u.origin + u.pathname, 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize');
  assert.equal(u.searchParams.get('client_id'), 'ms-client-id-1234');
  assert.equal(u.searchParams.get('response_type'), 'code');
  assert.equal(u.searchParams.get('response_mode'), 'query');
  assert.equal(u.searchParams.get('state'), 'state-123');
  assert.equal(u.searchParams.get('redirect_uri'), 'http://127.0.0.1:18788/callback');
  const scope = u.searchParams.get('scope');
  assert.ok(scope.includes('Calendars.Read'));
  assert.ok(scope.includes('Mail.Read'));
  assert.ok(scope.includes('offline_access'));
});

test('exchangeCode échange le code et stocke les tokens en 0600', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-ms-'));
  const calls = [];
  const stubFetch = async (url, opts) => {
    calls.push({ url, body: opts.body });
    return {
      ok: true,
      status: 200,
      json: async () => ({ access_token: 'AT', refresh_token: 'RT', expires_in: 3600, token_type: 'Bearer' }),
    };
  };
  const res = await microsoft.exchangeCode(dataDir, 'code-abc', stubFetch);
  assert.equal(res.ok, true);
  assert.equal(calls[0].body.includes('grant_type=authorization_code'), true);
  assert.equal(calls[0].body.includes('code=code-abc'), true);
  const file = path.join(dataDir, 'microsoft-tokens.json');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(saved.refresh_token, 'RT');
  assert.ok(saved.expiry_date > Date.now(), 'expiry_date calculée depuis expires_in');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(microsoft.microsoftAuthorized(dataDir), true);
});

test('getAccessToken : réutilise le token valide, rafraîchit sinon et conserve le refresh_token', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-ms-'));
  microsoft.saveTokens(dataDir, {
    access_token: 'VALID',
    refresh_token: 'RT',
    expiry_date: Date.now() + 3600e3,
  });
  const noFetch = async () => { throw new Error('ne doit pas être appelé'); };
  assert.equal(await microsoft.getAccessToken(dataDir, noFetch), 'VALID');

  microsoft.saveTokens(dataDir, {
    access_token: 'OLD',
    refresh_token: 'RT',
    expiry_date: Date.now() - 1000,
  });
  const calls = [];
  const stubFetch = async (url, opts) => {
    calls.push(opts.body);
    return { ok: true, status: 200, json: async () => ({ access_token: 'NEW', expires_in: 3600 }) };
  };
  assert.equal(await microsoft.getAccessToken(dataDir, stubFetch), 'NEW');
  assert.ok(calls[0].includes('grant_type=refresh_token'));
  assert.ok(calls[0].includes('refresh_token=RT'));
  const saved = microsoft.loadTokens(dataDir);
  assert.equal(saved.access_token, 'NEW');
  assert.equal(saved.refresh_token, 'RT', 'le refresh_token est conservé');
});

test('listMicrosoftCalendarEvents / listMicrosoftMailMessages : mapping Graph -> moteur', async () => {
  const calls = [];
  const stubFetch = async (url, opts = {}) => {
    calls.push({ url, headers: opts.headers || {} });
    if (url.includes('/me/calendar/calendarView')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          value: [
            {
              id: 'ms-evt-1',
              subject: 'Rdv médecin',
              start: { dateTime: '2030-01-10T09:30:00.0000000', timeZone: 'UTC' },
              location: { displayName: 'Cabinet' },
              bodyPreview: 'Apporter la carte vitale',
            },
            {
              id: 'ms-evt-2',
              subject: 'Journée télétravail',
              start: { date: '2030-01-12', timeZone: 'UTC' },
              location: { displayName: '' },
              bodyPreview: '',
            },
          ],
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        value: [
          {
            id: 'ms-msg-1',
            subject: 'Merci de renvoyer le dossier avant le 15/03/2030',
            from: { emailAddress: { name: 'Client Dupont', address: 'dupont@entreprise.fr' } },
            bodyPreview: 'Pourriez-vous nous renvoyer le dossier signé ?',
          },
        ],
      }),
    };
  };
  const events = await microsoft.listMicrosoftCalendarEvents('AT', new Date('2030-01-01T00:00:00Z'), stubFetch);
  assert.equal(events.length, 2);
  assert.equal(events[0].summary, 'Rdv médecin');
  assert.equal(events[0].start, '2030-01-10T09:30:00.0000000Z', 'dateTime UTC normalisée avec Z');
  assert.equal(events[0].location, 'Cabinet');
  assert.equal(events[0].calendar, 'Outlook');
  assert.equal(events[1].start, '2030-01-12', 'événement journée entière : date conservée');
  assert.equal(calls[0].headers.Prefer, 'outlook.timezone="UTC"');

  const messages = await microsoft.listMicrosoftMailMessages('AT', stubFetch);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].from, 'Client Dupont <dupont@entreprise.fr>');
  assert.match(messages[0].subject, /dossier/);
});

test('routes API : auth URL Microsoft, échange de code via endpoint stub, statut authorized', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-ms-api-'));

  const tokenStub = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ access_token: 'AT', refresh_token: 'RT', expires_in: 3600 }));
  });
  await new Promise((r) => tokenStub.listen(0, '127.0.0.1', r));
  process.env.MICROSOFT_TOKEN_URL = `http://127.0.0.1:${tokenStub.address().port}/token`;

  const server = createServer({ dataDir });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (p, o = {}) => {
    const res = await fetch(base + p, {
      method: o.method || 'GET',
      headers: { 'Content-Type': 'application/json', ...(o.headers || {}) },
      body: o.body ? JSON.stringify(o.body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };

  const auth = await call('/api/connectors/microsoft/auth');
  assert.equal(auth.status, 200);
  assert.ok(auth.body.url.startsWith('https://login.microsoftonline.com/common/oauth2/v2.0/authorize'));
  assert.equal(auth.body.redirectUri, 'http://127.0.0.1:18788/callback');

  const before = await call('/api/state');
  const ocBefore = before.body.connectors.find((c) => c.id === 'outlook-calendar');
  assert.equal(ocBefore.status, 'awaiting-auth');

  const code = await call('/api/connectors/microsoft/code', { method: 'POST', body: { code: 'code-xyz' } });
  assert.equal(code.status, 200);
  assert.equal(code.body.ok, true);

  const after = await call('/api/state');
  assert.equal(after.body.connectors.find((c) => c.id === 'outlook-calendar').status, 'authorized');
  assert.equal(after.body.connectors.find((c) => c.id === 'outlook-mail').status, 'authorized');
  assert.equal(after.body.connectors.find((c) => c.id === 'calendar-sim').status, 'disabled');

  const bad = await call('/api/connectors/microsoft/code', { method: 'POST', body: {} });
  assert.equal(bad.status, 400);

  server.close();
  tokenStub.close();
  delete process.env.MICROSOFT_TOKEN_URL;
});

test('sans MICROSOFT_CLIENT_ID/SECRET, la route auth renvoie 503 avec une aide', async () => {
  const savedId = process.env.MICROSOFT_CLIENT_ID;
  const savedSecret = process.env.MICROSOFT_CLIENT_SECRET;
  delete process.env.MICROSOFT_CLIENT_ID;
  delete process.env.MICROSOFT_CLIENT_SECRET;
  try {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-ms-none-'));
    const server = createServer({ dataDir });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/connectors/microsoft/auth`);
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.match(body.error, /MICROSOFT_CLIENT_ID/);
    server.close();
  } finally {
    process.env.MICROSOFT_CLIENT_ID = savedId;
    process.env.MICROSOFT_CLIENT_SECRET = savedSecret;
  }
});

test('sync avec tokens Microsoft invalides : warning explicite + repli sur la démonstration', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-ms-sync-'));
  microsoft.saveTokens(dataDir, { access_token: 'OLD', refresh_token: 'BAD', expiry_date: 0 });

  const tokenStub = http.createServer((req, res) => {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'invalid_grant', error_description: 'refresh token expiré' }));
  });
  await new Promise((r) => tokenStub.listen(0, '127.0.0.1', r));
  process.env.MICROSOFT_TOKEN_URL = `http://127.0.0.1:${tokenStub.address().port}/token`;

  const server = createServer({ dataDir });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  const res = await fetch(`${base}/api/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.sources.calendar, 'simulation', 'repli démo si le fournisseur réel échoue');
  assert.equal(body.sources.mail, 'simulation');
  assert.ok(body.warnings.length >= 2, 'un warning par source (calendrier + mail)');
  assert.ok(body.warnings.some((w) => /Outlook Calendar/.test(w) && /invalid_grant|400/.test(w)));
  assert.ok(body.warnings.some((w) => /Outlook Mail/.test(w)));
  assert.ok(body.pending > 0, 'les suggestions de démonstration sont bien poussées');

  server.close();
  tokenStub.close();
  delete process.env.MICROSOFT_TOKEN_URL;
});

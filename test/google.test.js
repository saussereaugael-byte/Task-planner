import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
process.env.GOOGLE_OAUTH_PORT = '18787';

const google = await import('../src/connectors/google.js');
const { createServer } = await import('../src/server.js');

test('buildAuthUrl : consent Google avec les bons scopes, offline, redirect loopback', () => {
  const url = google.buildAuthUrl('state-123');
  const u = new URL(url);
  assert.equal(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(u.searchParams.get('client_id'), 'test-client-id.apps.googleusercontent.com');
  assert.equal(u.searchParams.get('response_type'), 'code');
  assert.equal(u.searchParams.get('access_type'), 'offline');
  assert.equal(u.searchParams.get('prompt'), 'consent');
  assert.equal(u.searchParams.get('state'), 'state-123');
  assert.equal(u.searchParams.get('redirect_uri'), 'http://127.0.0.1:18787/callback');
  const scope = u.searchParams.get('scope');
  assert.ok(scope.includes('https://www.googleapis.com/auth/calendar.readonly'));
  assert.ok(scope.includes('https://www.googleapis.com/auth/gmail.readonly'));
});

test('exchangeCode échange le code et stocke les tokens en 0600', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-google-'));
  const calls = [];
  const stubFetch = async (url, opts) => {
    calls.push({ url, body: opts.body });
    return {
      ok: true,
      status: 200,
      json: async () => ({ access_token: 'AT', refresh_token: 'RT', expires_in: 3600, token_type: 'Bearer' }),
    };
  };
  const res = await google.exchangeCode(dataDir, 'code-abc', stubFetch);
  assert.equal(res.ok, true);
  assert.equal(calls[0].body.includes('grant_type=authorization_code'), true);
  assert.equal(calls[0].body.includes('code=code-abc'), true);
  const file = path.join(dataDir, 'google-tokens.json');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(saved.refresh_token, 'RT');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(google.googleAuthorized(dataDir), true);
});

test('getAccessToken : réutilise le token valide, rafraîchit sinon', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-google-'));
  google.saveTokens(dataDir, {
    access_token: 'VALID',
    refresh_token: 'RT',
    expiry_date: Date.now() + 3600e3,
  });
  const noFetch = async () => { throw new Error('ne doit pas être appelé'); };
  assert.equal(await google.getAccessToken(dataDir, noFetch), 'VALID');

  google.saveTokens(dataDir, {
    access_token: 'OLD',
    refresh_token: 'RT',
    expiry_date: Date.now() - 1000,
  });
  const calls = [];
  const stubFetch = async (url, opts) => {
    calls.push(opts.body);
    return { ok: true, status: 200, json: async () => ({ access_token: 'NEW', expires_in: 3600 }) };
  };
  assert.equal(await google.getAccessToken(dataDir, stubFetch), 'NEW');
  assert.ok(calls[0].includes('grant_type=refresh_token'));
  assert.ok(calls[0].includes('refresh_token=RT'));
  const saved = google.loadTokens(dataDir);
  assert.equal(saved.access_token, 'NEW');
  assert.equal(saved.refresh_token, 'RT', 'le refresh_token est conservé');
});

test('routes API : auth URL, échange de code via endpoint stub, statut authorized', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-google-api-'));

  const tokenStub = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ access_token: 'AT', refresh_token: 'RT', expires_in: 3600 }));
  });
  await new Promise((r) => tokenStub.listen(0, '127.0.0.1', r));
  process.env.GOOGLE_TOKEN_URL = `http://127.0.0.1:${tokenStub.address().port}/token`;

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

  const auth = await call('/api/connectors/google/auth');
  assert.equal(auth.status, 200);
  assert.ok(auth.body.url.startsWith('https://accounts.google.com/o/oauth2/v2/auth'));
  assert.equal(auth.body.redirectUri, 'http://127.0.0.1:18787/callback');

  const before = await call('/api/state');
  const gBefore = before.body.connectors.find((c) => c.id === 'google-calendar');
  assert.equal(gBefore.status, 'awaiting-auth');

  const code = await call('/api/connectors/google/code', { method: 'POST', body: { code: 'code-xyz' } });
  assert.equal(code.status, 200);
  assert.equal(code.body.ok, true);

  const after = await call('/api/state');
  const gAfter = after.body.connectors.find((c) => c.id === 'google-calendar');
  assert.equal(gAfter.status, 'authorized');
  const gm = after.body.connectors.find((c) => c.id === 'gmail');
  assert.equal(gm.status, 'authorized');

  const bad = await call('/api/connectors/google/code', { method: 'POST', body: {} });
  assert.equal(bad.status, 400);

  server.close();
  tokenStub.close();
});

test('sans GOOGLE_CLIENT_ID/SECRET, la route auth renvoie 503 avec une aide', async () => {
  const savedId = process.env.GOOGLE_CLIENT_ID;
  const savedSecret = process.env.GOOGLE_CLIENT_SECRET;
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_SECRET;
  try {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-google-none-'));
    const server = createServer({ dataDir });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/connectors/google/auth`);
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.match(body.error, /GOOGLE_CLIENT_ID/);
    server.close();
  } finally {
    process.env.GOOGLE_CLIENT_ID = savedId;
    process.env.GOOGLE_CLIENT_SECRET = savedSecret;
  }
});

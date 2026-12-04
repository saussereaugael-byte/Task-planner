import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BOARDS, COLUMNS } from './engine/boards.js';
import { buildSuggestions } from './engine/suggestions.js';
import {
  connectorStatus,
  createConnectorContext,
  fetchCalendarEvents,
  fetchMailMessages,
} from './connectors/index.js';
import * as google from './connectors/google.js';
import * as microsoft from './connectors/microsoft.js';
import * as mistral from './connectors/mistral.js';
import { Store, httpError } from './store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const STANDALONE_DIR = path.join(__dirname, '..', 'standalone');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1e6) reject(httpError(413, 'Corps trop volumineux'));
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch {
        reject(httpError(400, 'JSON invalide'));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath.split('?')[0]);
  if (rel === '/') rel = '/index.html';
  let filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  let base = PUBLIC_DIR;
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end('Interdit');
    return;
  }
  if (!fs.existsSync(filePath) && rel.startsWith('/standalone/')) {
    filePath = path.normalize(path.join(STANDALONE_DIR, rel.replace(/^\/standalone/, '')));
    base = STANDALONE_DIR;
    if (!filePath.startsWith(STANDALONE_DIR)) {
      res.writeHead(403).end('Interdit');
      return;
    }
  }
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Introuvable');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(content);
  });
}

// Identité de l'appelant : appareil (x-device-id) + réseau (VPN/WiFi).
// Le réseau est soit explicitement déclaré (x-network / ?network=, ex. nom du VPN),
// soit déduit du sous-réseau /24 de l'IP du client (même WiFi / même VPN).
function getCaller(req, url) {
  const deviceId = req.headers['x-device-id'] || url.searchParams.get('device') || 'anon';
  const explicit = req.headers['x-network'] || url.searchParams.get('network');
  const ip = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  const network = explicit
    || (net.isIPv4(ip) ? `${ip.split('.').slice(0, 3).join('.')}.0/24` : ip || 'local');
  return { deviceId, network };
}

export function createServer({ dataDir = DATA_DIR, publicDir = PUBLIC_DIR } = {}) {
  const store = new Store(dataDir);
  const ctx = createConnectorContext({ dataDir });
  const sseClients = new Set();
  const pendingStates = { google: new Set(), microsoft: new Set() };
  const oauthListeners = { google: null, microsoft: null };

  const OAUTH_PROVIDERS = {
    google: {
      label: 'Google',
      envHint: 'GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET non définis (voir README, section Google)',
      configured: () => google.googleConfigured(),
      port: () => google.OAUTH_PORT,
      redirectUri: () => google.redirectUri(),
      buildAuthUrl: (state) => google.buildAuthUrl(state),
      exchangeCode: (code) => google.exchangeCode(dataDir, code),
      successMsg: 'Calendar (lecture) et Gmail (lecture) sont autorisés. Lance une synchronisation 🔄.',
    },
    microsoft: {
      label: 'Microsoft / Outlook',
      envHint: 'MICROSOFT_CLIENT_ID / MICROSOFT_CLIENT_SECRET non définis (voir README, section Microsoft)',
      configured: () => microsoft.microsoftConfigured(),
      port: () => microsoft.OAUTH_PORT,
      redirectUri: () => microsoft.redirectUri(),
      buildAuthUrl: (state) => microsoft.buildAuthUrl(state),
      exchangeCode: (code) => microsoft.exchangeCode(dataDir, code),
      successMsg: 'Outlook Calendar et Outlook Mail (lecture) sont autorisés. Lance une synchronisation 🔄.',
    },
  };

  function ensureOauthListener(kind) {
    const prov = OAUTH_PROVIDERS[kind];
    if (oauthListeners[kind] || !prov.configured()) return oauthListeners[kind];
    const pending = pendingStates[kind];
    const listener = http.createServer(async (req, res) => {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname !== '/callback') {
        res.writeHead(404).end('not found');
        return;
      }
      const code = url.searchParams.get('code');
      const state = url.searchParams.get('state') || '';
      const error = url.searchParams.get('error');
      const html = (title, msg) => {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
          <body style="font-family:sans-serif;background:#0b1220;color:#e6edf7;padding:24px">
          <h1>${title}</h1><p>${msg}</p><p>Tu peux fermer cet onglet et retourner dans Task Planner.</p></body>`);
      };
      if (error) {
        html('Autorisation refusée', error);
        return;
      }
      if (!code || !pending.has(state)) {
        html('Code invalide', 'Le code ou l’état est invalide. Relance l’autorisation depuis Task Planner.');
        return;
      }
      pending.delete(state);
      try {
        await prov.exchangeCode(code);
        html(`✅ ${prov.label} connecté`, prov.successMsg);
      } catch (err) {
        html('❌ Échec de l’échange du code', String(err.message));
      }
    });
    listener.unref();
    listener.listen(prov.port(), '127.0.0.1', () => {
      console.log(`[oauth] callback ${kind} sur http://127.0.0.1:${prov.port()}/callback`);
    });
    oauthListeners[kind] = listener;
    return listener;
  }

  const ping = setInterval(() => {
    for (const c of sseClients) {
      try {
        c.res.write(': ping\n\n');
      } catch { /* ignoré */ }
    }
  }, 25000);
  ping.unref();

  function broadcast(network, data) {
    const payload = `event: update\ndata: ${JSON.stringify(data)}\n\n`;
    for (const c of sseClients) {
      if (c.network === network) {
        try {
          c.res.write(payload);
        } catch { /* ignoré */ }
      }
    }
  }

  function handleSse(req, res, caller) {
    store.registerDevice({ deviceId: caller.deviceId, network: caller.network });
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 3000\n\n');
    const client = { res, network: caller.network, deviceId: caller.deviceId };
    sseClients.add(client);
    req.on('close', () => sseClients.delete(client));
  }

  async function sync(caller, { fromDevice } = {}) {
    const now = new Date();
    const cal = await fetchCalendarEvents(ctx, now);
    const mail = await fetchMailMessages(ctx, now);
    const suggestions = buildSuggestions({
      now,
      events: cal.events,
      messages: mail.messages,
      settings: store.settings,
    });
    const added = store.upsertSuggestions(suggestions);
    store.markSynced();
    broadcast(caller.network, { type: 'sync', added, from: fromDevice || caller.deviceId, at: now.toISOString() });
    return {
      added,
      pending: store.listSuggestions('pending').length,
      lastSync: store.data.meta.lastSync,
      connectors: connectorStatus(ctx),
      sources: { calendar: cal.source, mail: mail.source },
      warnings: [...cal.warnings, ...mail.warnings],
    };
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    const caller = getCaller(req, url);
    try {
      if (p === '/api/health') {
        return sendJson(res, 200, { ok: true });
      }

      if (p === '/api/events' && req.method === 'GET') {
        return handleSse(req, res, caller);
      }

      if (p === '/api/state' && req.method === 'GET') {
        const me = store.registerDevice({
          deviceId: caller.deviceId,
          name: req.headers['x-device-name'] || undefined,
          network: caller.network,
        });
        return sendJson(res, 200, {
          boards: BOARDS,
          columns: COLUMNS,
          tasks: store.listTasks(caller),
          suggestions: store.listSuggestions('pending'),
          settings: store.settings,
          connectors: connectorStatus(ctx),
          me,
          devices: store.devicesOnNetwork(caller.network),
          lastSync: store.data.meta.lastSync,
        });
      }

      if (p === '/api/me' && req.method === 'PATCH') {
        const body = await readBody(req);
        const me = store.registerDevice({ deviceId: caller.deviceId, network: caller.network });
        if (body.name) store.setDeviceName(caller.deviceId, String(body.name));
        broadcast(caller.network, { type: 'devices', at: new Date().toISOString() });
        return sendJson(res, 200, { ...me, name: body.name || me.name });
      }

      if (p === '/api/connectors' && req.method === 'GET') {
        return sendJson(res, 200, { connectors: connectorStatus(ctx) });
      }

      if (p === '/api/connectors/mistral/key' && req.method === 'PUT') {
        const body = await readBody(req);
        const key = String(body.key || '').trim();
        if (!key) throw httpError(400, 'Paramètre "key" requis');
        mistral.saveStoredKey(dataDir, key);
        broadcast(caller.network, { type: 'connectors', at: new Date().toISOString() });
        return sendJson(res, 200, { ok: true, authorized: true });
      }
      if (p === '/api/connectors/mistral/key' && req.method === 'DELETE') {
        mistral.deleteStoredKey(dataDir);
        broadcast(caller.network, { type: 'connectors', at: new Date().toISOString() });
        return sendJson(res, 200, { ok: true, authorized: mistral.mistralAuthorized(dataDir) });
      }

      const connectorMatch = p.match(/^\/api\/connectors\/(google|microsoft)\/(auth|code)$/);
      if (connectorMatch) {
        const [, kind, action] = connectorMatch;
        const prov = OAUTH_PROVIDERS[kind];
        if (!prov.configured()) {
          throw httpError(503, prov.envHint);
        }
        if (action === 'auth' && req.method === 'GET') {
          ensureOauthListener(kind);
          const state = crypto.randomUUID();
          pendingStates[kind].add(state);
          return sendJson(res, 200, {
            url: prov.buildAuthUrl(state),
            redirectUri: prov.redirectUri(),
            note: 'Ouvre cette URL dans le navigateur DU MÊME appareil que le serveur (callback 127.0.0.1). '
              + 'Sur un autre appareil, colle le paramètre ?code= de l’URL affichée dans « Coller le code ».',
          });
        }
        if (action === 'code' && req.method === 'POST') {
          const body = await readBody(req);
          const code = String(body.code || '').trim();
          if (!code) throw httpError(400, 'Paramètre "code" requis');
          await prov.exchangeCode(code);
          broadcast(caller.network, { type: 'connectors', at: new Date().toISOString() });
          return sendJson(res, 200, { ok: true, authorized: true });
        }
      }

      if (p === '/api/sync' && req.method === 'POST') {
        const body = await readBody(req);
        const fromDevice = body && typeof body.device === 'string' && body.device.trim() ? body.device.trim() : null;
        return sendJson(res, 200, await sync(caller, { fromDevice }));
      }

      if (p === '/api/tasks/push-shared' && req.method === 'POST') {
        const shared = store.listSharedOnNetwork(caller.network);
        broadcast(caller.network, {
          type: 'push-shared',
          from: caller.deviceId,
          taskIds: shared.map((t) => t.id),
          at: new Date().toISOString(),
        });
        return sendJson(res, 200, { sent: shared.length, taskIds: shared.map((t) => t.id), from: caller.deviceId });
      }

      if (p === '/api/tasks' && req.method === 'POST') {
        const body = await readBody(req);
        const task = store.createTask(body, caller);
        broadcast(caller.network, { type: 'task', op: 'create', id: task.id, at: task.updatedAt });
        return sendJson(res, 201, task);
      }

      const taskMatch = p.match(/^\/api\/tasks\/([\w-]+)$/);
      if (taskMatch && req.method === 'PATCH') {
        const body = await readBody(req);
        const task = store.updateTask(taskMatch[1], body, caller);
        broadcast(caller.network, { type: 'task', op: 'update', id: task.id, at: task.updatedAt });
        return sendJson(res, 200, task);
      }
      if (taskMatch && req.method === 'DELETE') {
        const removed = store.deleteTask(taskMatch[1], caller);
        broadcast(caller.network, { type: 'task', op: 'delete', id: removed.id, at: new Date().toISOString() });
        return sendJson(res, 200, removed);
      }

      const acceptMatch = p.match(/^\/api\/suggestions\/(.+)\/accept$/);
      if (acceptMatch && req.method === 'POST') {
        const body = await readBody(req);
        const key = decodeURIComponent(acceptMatch[1]);
        const result = store.acceptSuggestion(key, body, caller);
        broadcast(caller.network, { type: 'suggestion', op: 'accept', key, at: new Date().toISOString() });
        return sendJson(res, 200, result);
      }

      const dismissMatch = p.match(/^\/api\/suggestions\/(.+)\/dismiss$/);
      if (dismissMatch && req.method === 'POST') {
        const key = decodeURIComponent(dismissMatch[1]);
        const s = store.dismissSuggestion(key);
        broadcast(caller.network, { type: 'suggestion', op: 'dismiss', key, at: new Date().toISOString() });
        return sendJson(res, 200, s);
      }

      if (p === '/api/settings' && req.method === 'PATCH') {
        const body = await readBody(req);
        const settings = store.patchSettings(body);
        broadcast(caller.network, { type: 'settings', at: new Date().toISOString() });
        return sendJson(res, 200, settings);
      }

      if (p.startsWith('/api/')) {
        return sendJson(res, 404, { error: 'Route API inconnue' });
      }

      return serveStatic(req, res, p);
    } catch (err) {
      const status = err.status || 500;
      if (status === 500) console.error(err);
      return sendJson(res, status, { error: err.message || 'Erreur serveur' });
    }
  });

  server.store = store;
  server.sync = (caller = { deviceId: 'anon', network: 'local' }) => sync(caller);
  server.broadcast = broadcast;
  server.sseClients = sseClients;
  return server;
}

function loadEnvFile(file) {
  try {
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch { /* pas de .env : on utilise les variables d'environnement */ }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  loadEnvFile(path.join(__dirname, '..', '.env'));
  const port = Number(process.env.PORT || 4173);
  // Par défaut, écoute uniquement en local. Pour le partage entre deux mobiles sur
  // le même WiFi/VPN, lancer avec HOST=0.0.0.0 (réseau privé uniquement).
  const host = process.env.HOST || '127.0.0.1';
  const server = createServer();
  server.sync().catch((err) => console.error('[sync initiale]', err.message));
  server.listen(port, host, () => {
    console.log(`Task Planner démarré sur http://${host}:${port}`);
    console.log('Partage multi-utilisateurs : mêmes réseau VPN/WiFi requis (HOST=0.0.0.0 sur réseau privé pour y accéder depuis un autre appareil).');
  });
}

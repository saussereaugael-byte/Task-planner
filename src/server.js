import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BOARDS, COLUMNS } from './engine/boards.js';
import { buildSuggestions } from './engine/suggestions.js';
import { connectorStatus, fetchCalendarEvents, fetchMailMessages } from './connectors/index.js';
import { Store, httpError } from './store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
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
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end('Interdit');
    return;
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
  const sseClients = new Set();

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

  async function sync(caller) {
    const now = new Date();
    const events = await fetchCalendarEvents(now);
    const messages = await fetchMailMessages(now);
    const suggestions = buildSuggestions({
      now,
      events,
      messages,
      settings: store.settings,
    });
    const added = store.upsertSuggestions(suggestions);
    store.markSynced();
    broadcast(caller.network, { type: 'sync', added, at: now.toISOString() });
    return {
      added,
      pending: store.listSuggestions('pending').length,
      lastSync: store.data.meta.lastSync,
      connectors: connectorStatus(),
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
          connectors: connectorStatus(),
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
        return sendJson(res, 200, { connectors: connectorStatus() });
      }

      if (p === '/api/sync' && req.method === 'POST') {
        return sendJson(res, 200, await sync(caller));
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

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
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

import fs from 'node:fs';
import http from 'node:http';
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

export function createServer({ dataDir = DATA_DIR, publicDir = PUBLIC_DIR } = {}) {
  const store = new Store(dataDir);

  async function sync() {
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
    try {
      if (p === '/api/health') {
        return sendJson(res, 200, { ok: true });
      }

      if (p === '/api/state' && req.method === 'GET') {
        return sendJson(res, 200, {
          boards: BOARDS,
          columns: COLUMNS,
          tasks: store.listTasks(),
          suggestions: store.listSuggestions('pending'),
          settings: store.settings,
          connectors: connectorStatus(),
          lastSync: store.data.meta.lastSync,
        });
      }

      if (p === '/api/connectors' && req.method === 'GET') {
        return sendJson(res, 200, { connectors: connectorStatus() });
      }

      if (p === '/api/sync' && req.method === 'POST') {
        return sendJson(res, 200, await sync());
      }

      if (p === '/api/tasks' && req.method === 'POST') {
        const body = await readBody(req);
        return sendJson(res, 201, store.createTask(body));
      }

      const taskMatch = p.match(/^\/api\/tasks\/([\w-]+)$/);
      if (taskMatch && req.method === 'PATCH') {
        const body = await readBody(req);
        return sendJson(res, 200, store.updateTask(taskMatch[1], body));
      }
      if (taskMatch && req.method === 'DELETE') {
        return sendJson(res, 200, store.deleteTask(taskMatch[1]));
      }

      const acceptMatch = p.match(/^\/api\/suggestions\/(.+)\/accept$/);
      if (acceptMatch && req.method === 'POST') {
        const body = await readBody(req);
        const key = decodeURIComponent(acceptMatch[1]);
        return sendJson(res, 200, store.acceptSuggestion(key, body));
      }

      const dismissMatch = p.match(/^\/api\/suggestions\/(.+)\/dismiss$/);
      if (dismissMatch && req.method === 'POST') {
        const key = decodeURIComponent(dismissMatch[1]);
        return sendJson(res, 200, store.dismissSuggestion(key));
      }

      if (p === '/api/settings' && req.method === 'PATCH') {
        const body = await readBody(req);
        return sendJson(res, 200, store.patchSettings(body));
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
  server.sync = sync;
  return server;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const port = Number(process.env.PORT || 4173);
  const host = process.env.HOST || '127.0.0.1';
  const server = createServer();
  server.sync().catch((err) => console.error('[sync initiale]', err.message));
  server.listen(port, host, () => {
    console.log(`Task Planner démarré sur http://${host}:${port}`);
  });
}

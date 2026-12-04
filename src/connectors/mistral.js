import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_BASE_URL = 'https://api.mistral.ai';
const DEFAULT_CALENDAR_CONNECTOR = 'google_calendar';

export function keyPath(dataDir) {
  return path.join(dataDir, 'mistral-key.json');
}

export function loadStoredKey(dataDir) {
  try {
    return JSON.parse(fs.readFileSync(keyPath(dataDir), 'utf8')).key || '';
  } catch {
    return '';
  }
}

export function saveStoredKey(dataDir, key) {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = keyPath(dataDir);
  fs.writeFileSync(file, JSON.stringify({ key, savedAt: new Date().toISOString() }, null, 2), { mode: 0o600 });
  try {
    fs.chmodSync(file, 0o600);
  } catch { /* best effort */ }
}

export function deleteStoredKey(dataDir) {
  try {
    fs.unlinkSync(keyPath(dataDir));
    return true;
  } catch {
    return false;
  }
}

export function apiKey(dataDir) {
  return process.env.MISTRAL_API_KEY || (dataDir ? loadStoredKey(dataDir) : '');
}

export function baseUrl() {
  return process.env.MISTRAL_API_BASE_URL || DEFAULT_BASE_URL;
}

export function calendarConnectorName() {
  return process.env.MISTRAL_CALENDAR_CONNECTOR || DEFAULT_CALENDAR_CONNECTOR;
}

export function mistralConfigured(dataDir) {
  return Boolean(apiKey(dataDir));
}

export function mistralAuthorized(dataDir) {
  return mistralConfigured(dataDir);
}

function parseToolResult(body) {
  if (body && Array.isArray(body.content)) {
    const texts = body.content
      .filter((part) => part && part.type === 'text' && typeof part.text === 'string')
      .map((part) => part.text);
    if (texts.length === 1) {
      try {
        return JSON.parse(texts[0]);
      } catch {
        return texts[0];
      }
    }
    if (texts.length > 1) return texts.join('\n');
    return null;
  }
  return body;
}

export async function callCalendarTool(toolName, args, fetchImpl, dataDir) {
  if (!mistralConfigured(dataDir)) {
    throw new Error('MISTRAL_API_KEY non d\u00e9fini : saisis-la dans R\u00e9glages \u2699\ufe0f ou d\u00e9finis-la dans .env');
  }
  const doFetch = fetchImpl || fetch;
  const url = `${baseUrl()}/v1/connectors/${encodeURIComponent(calendarConnectorName())}/tools/${encodeURIComponent(toolName)}/call`;
  const res = await doFetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey(dataDir)}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ arguments: args }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = body?.detail || body?.error || body?.message || `HTTP ${res.status}`;
    throw new Error(`Connecteur Mistral ${calendarConnectorName()}.${toolName} : ${message}`);
  }
  return parseToolResult(body);
}

export async function listMistralCalendarEvents(now = new Date(), fetchImpl, dataDir) {
  const startTime = new Date(now.getTime() - 45 * 86400000).toISOString();
  const endTime = new Date(now.getTime() + 400 * 86400000).toISOString();
  const data = await callCalendarTool('list_events', {
    startTime,
    endTime,
    pageSize: 100,
    orderBy: 'startTime',
  }, fetchImpl, dataDir);
  const events = Array.isArray(data?.events) ? data.events : [];
  return events.map((e) => ({
    id: e.id,
    summary: e.summary || '(Sans titre)',
    start: e.start?.dateTime || e.start?.date || null,
    location: e.location || '',
    description: e.description || '',
    calendar: data?.summary || calendarConnectorName(),
  }));
}

export async function createMistralCalendarEvent({ summary, description = '', startTime, endTime, timeZone = 'Europe/Paris' }, fetchImpl, dataDir) {
  return callCalendarTool('create_event', {
    summary,
    description,
    startTime,
    endTime,
    timeZone,
  }, fetchImpl, dataDir);
}

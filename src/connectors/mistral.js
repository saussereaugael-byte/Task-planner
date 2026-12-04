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

export function gmailConnectorName() {
  return process.env.MISTRAL_GMAIL_CONNECTOR || 'gmail';
}

export function outlookConnectorName() {
  return process.env.MISTRAL_OUTLOOK_CONNECTOR || 'outlook';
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

export async function callMistralTool(connectorName, toolName, args, fetchImpl, dataDir) {
  if (!mistralConfigured(dataDir)) {
    throw new Error('MISTRAL_API_KEY non défini : saisis-la dans Réglages ⚙️ ou définis-la dans .env');
  }
  const doFetch = fetchImpl || fetch;
  const url = `${baseUrl()}/v1/connectors/${encodeURIComponent(connectorName)}/tools/${encodeURIComponent(toolName)}/call`;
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
    throw new Error(`Connecteur Mistral ${connectorName}.${toolName} : ${message}`);
  }
  return parseToolResult(body);
}

export async function callCalendarTool(toolName, args, fetchImpl, dataDir) {
  return callMistralTool(calendarConnectorName(), toolName, args, fetchImpl, dataDir);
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

export async function listMistralGmailMessages(fetchImpl, dataDir) {
  const data = await callMistralTool(gmailConnectorName(), 'search_threads', {
    query: 'in:inbox newer_than:60d',
    pageSize: 25,
  }, fetchImpl, dataDir);
  const messages = [];
  for (const thread of data?.threads || []) {
    for (const m of thread.messages || []) {
      messages.push({
        id: m.id,
        from: m.sender || '',
        subject: m.subject || '',
        snippet: m.snippet || '',
      });
    }
  }
  return messages.slice(0, 25);
}

function parseOutlookSnippet(text) {
  const subject = (text.match(/^Subject:\s*(.+)$/m) || [])[1] || '';
  const from = (text.match(/^From:\s*(.+)$/m) || [])[1] || '';
  return {
    subject: subject.trim(),
    from: from.trim(),
    snippet: text.replace(/^(Subject|From|To|Date):.*$/gm, '').trim().slice(0, 500),
  };
}

export async function listMistralOutlookMessages(fetchImpl, dataDir) {
  const after = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
  const data = await callMistralTool(outlookConnectorName(), 'search_outlook', {
    folder_id: 'inbox',
    after,
    limit: 25,
  }, fetchImpl, dataDir);
  const results = data?.results || {};
  const items = Array.isArray(results) ? results : Object.values(results);
  return items.map((r) => {
    const parsed = parseOutlookSnippet((r.snippets || []).join('\n') || r.description || '');
    return {
      id: r.metadata?.message_id,
      from: parsed.from,
      subject: r.title || parsed.subject,
      snippet: parsed.snippet,
    };
  }).filter((m) => m.id);
}

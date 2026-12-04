const DEFAULT_BASE_URL = 'https://api.mistral.ai';
const DEFAULT_CALENDAR_CONNECTOR = 'google_calendar';

export function apiKey() {
  return process.env.MISTRAL_API_KEY || '';
}

export function baseUrl() {
  return process.env.MISTRAL_API_BASE_URL || DEFAULT_BASE_URL;
}

export function calendarConnectorName() {
  return process.env.MISTRAL_CALENDAR_CONNECTOR || DEFAULT_CALENDAR_CONNECTOR;
}

export function mistralConfigured() {
  return Boolean(apiKey());
}

export function mistralAuthorized() {
  return mistralConfigured();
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

export async function callCalendarTool(toolName, args, fetchImpl) {
  if (!mistralConfigured()) {
    throw new Error('MISTRAL_API_KEY non d\u00e9fini : impossible d\u2019appeler le connecteur Mistral');
  }
  const doFetch = fetchImpl || fetch;
  const url = `${baseUrl()}/v1/connectors/${encodeURIComponent(calendarConnectorName())}/tools/${encodeURIComponent(toolName)}/call`;
  const res = await doFetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey()}`,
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

export async function listMistralCalendarEvents(now = new Date(), fetchImpl) {
  const startTime = new Date(now.getTime() - 45 * 86400000).toISOString();
  const endTime = new Date(now.getTime() + 400 * 86400000).toISOString();
  const data = await callCalendarTool('list_events', {
    startTime,
    endTime,
    pageSize: 100,
    orderBy: 'startTime',
  }, fetchImpl);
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

export async function createMistralCalendarEvent({ summary, description = '', startTime, endTime, timeZone = 'Europe/Paris' }, fetchImpl) {
  return callCalendarTool('create_event', {
    summary,
    description,
    startTime,
    endTime,
    timeZone,
  }, fetchImpl);
}

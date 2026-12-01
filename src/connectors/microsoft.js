import fs from 'node:fs';
import path from 'node:path';

const AUTH_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize';
const DEFAULT_TOKEN_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
const GRAPH_API = 'https://graph.microsoft.com/v1.0';

export const SCOPES = [
  'Calendars.Read',
  'Mail.Read',
  'User.Read',
  'offline_access',
];

export const OAUTH_PORT = Number(process.env.MICROSOFT_OAUTH_PORT || 8788);

export function redirectUri() {
  return process.env.MICROSOFT_REDIRECT_URI || `http://127.0.0.1:${OAUTH_PORT}/callback`;
}

function tokenUrl() {
  return process.env.MICROSOFT_TOKEN_URL || DEFAULT_TOKEN_URL;
}

export function clientId() {
  return process.env.MICROSOFT_CLIENT_ID || '';
}

export function clientSecret() {
  return process.env.MICROSOFT_CLIENT_SECRET || '';
}

export function microsoftConfigured() {
  return Boolean(clientId() && clientSecret());
}

export function tokensPath(dataDir) {
  return path.join(dataDir, 'microsoft-tokens.json');
}

export function loadTokens(dataDir) {
  try {
    return JSON.parse(fs.readFileSync(tokensPath(dataDir), 'utf8'));
  } catch {
    return null;
  }
}

export function saveTokens(dataDir, tokens) {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = tokensPath(dataDir);
  fs.writeFileSync(file, JSON.stringify(tokens, null, 2), { mode: 0o600 });
  try {
    fs.chmodSync(file, 0o600);
  } catch { /* best effort */ }
}

export function microsoftAuthorized(dataDir) {
  const t = loadTokens(dataDir);
  return Boolean(t && t.refresh_token);
}

export function buildAuthUrl(state) {
  const params = new URLSearchParams({
    client_id: clientId(),
    redirect_uri: redirectUri(),
    response_type: 'code',
    response_mode: 'query',
    scope: SCOPES.join(' '),
    state,
  });
  return `${AUTH_URL}?${params.toString()}`;
}

async function postForm(url, params, fetchImpl) {
  const doFetch = fetchImpl || fetch;
  const res = await doFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const desc = body.error_description || body.error?.message || body.error || 'erreur inconnue';
    throw new Error(`Microsoft OAuth ${res.status}: ${desc}`);
  }
  return body;
}

export async function exchangeCode(dataDir, code, fetchImpl) {
  const tokens = await postForm(tokenUrl(), {
    client_id: clientId(),
    client_secret: clientSecret(),
    code,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri(),
    scope: SCOPES.join(' '),
  }, fetchImpl);
  const merged = {
    ...(loadTokens(dataDir) || {}),
    ...tokens,
    expiry_date: Date.now() + (Number(tokens.expires_in) || 3600) * 1000,
    savedAt: new Date().toISOString(),
  };
  saveTokens(dataDir, merged);
  return { ok: true };
}

export async function getAccessToken(dataDir, fetchImpl) {
  const tokens = loadTokens(dataDir);
  if (!tokens) throw new Error('Microsoft non autorisé : lance d’abord l’autorisation OAuth');
  const exp = tokens.expiry_date ? Number(tokens.expiry_date) : 0;
  if (tokens.access_token && Date.now() < exp - 60000) return tokens.access_token;
  if (!tokens.refresh_token) throw new Error('refresh_token manquant : réautorise Microsoft/Outlook');
  const res = await postForm(tokenUrl(), {
    client_id: clientId(),
    client_secret: clientSecret(),
    refresh_token: tokens.refresh_token,
    grant_type: 'refresh_token',
    scope: SCOPES.join(' '),
  }, fetchImpl);
  const merged = {
    ...tokens,
    access_token: res.access_token,
    ...(res.refresh_token ? { refresh_token: res.refresh_token } : {}),
    expiry_date: Date.now() + (Number(res.expires_in) || 3600) * 1000,
  };
  saveTokens(dataDir, merged);
  return merged.access_token;
}

async function getJson(url, token, fetchImpl, extraHeaders = {}) {
  const doFetch = fetchImpl || fetch;
  const res = await doFetch(url, {
    headers: { Authorization: `Bearer ${token}`, ...extraHeaders },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const msg = body?.error?.message || `HTTP ${res.status}`;
    throw new Error(`Microsoft Graph ${res.status}: ${msg}`);
  }
  return res.json();
}

function graphStart(s) {
  if (!s) return undefined;
  if (s.date) return s.date;
  if (!s.dateTime) return undefined;
  return /[zZ]$|[+-]\d{2}:?\d{2}$/.test(s.dateTime) ? s.dateTime : `${s.dateTime}Z`;
}

export async function listMicrosoftCalendarEvents(accessToken, now = new Date(), fetchImpl) {
  const timeMin = new Date(now.getTime() - 45 * 86400000).toISOString();
  const timeMax = new Date(now.getTime() + 400 * 86400000).toISOString();
  const url = `${GRAPH_API}/me/calendar/calendarView`
    + `?startDateTime=${encodeURIComponent(timeMin)}&endDateTime=${encodeURIComponent(timeMax)}&$top=100`;
  const data = await getJson(url, accessToken, fetchImpl, { Prefer: 'outlook.timezone="UTC"' });
  return (data.value || []).map((e) => ({
    id: e.id,
    summary: e.subject || '(Sans titre)',
    start: graphStart(e.start),
    location: e.location?.displayName || '',
    description: e.bodyPreview || '',
    calendar: 'Outlook',
  }));
}

export async function listMicrosoftMailMessages(accessToken, fetchImpl) {
  const url = `${GRAPH_API}/me/messages?$top=25&$orderby=receivedDateTime%20desc&$select=id,subject,from,bodyPreview`;
  const data = await getJson(url, accessToken, fetchImpl);
  return (data.value || []).map((m) => {
    const ea = m.from?.emailAddress || {};
    return {
      id: m.id,
      from: [ea.name, ea.address ? `<${ea.address}>` : ''].filter(Boolean).join(' '),
      subject: m.subject || '',
      snippet: m.bodyPreview || '',
    };
  });
}

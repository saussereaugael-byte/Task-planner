import fs from 'node:fs';
import path from 'node:path';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const DEFAULT_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const CALENDAR_API = 'https://www.googleapis.com/calendar/v3';
const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1';

export const SCOPES = [
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/gmail.readonly',
];

export const OAUTH_PORT = Number(process.env.GOOGLE_OAUTH_PORT || 8787);

export function redirectUri() {
  return process.env.GOOGLE_REDIRECT_URI || `http://127.0.0.1:${OAUTH_PORT}/callback`;
}

function tokenUrl() {
  return process.env.GOOGLE_TOKEN_URL || DEFAULT_TOKEN_URL;
}

export function clientId() {
  return process.env.GOOGLE_CLIENT_ID || '';
}

export function clientSecret() {
  return process.env.GOOGLE_CLIENT_SECRET || '';
}

export function googleConfigured() {
  return Boolean(clientId() && clientSecret());
}

export function tokensPath(dataDir) {
  return path.join(dataDir, 'google-tokens.json');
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

export function googleAuthorized(dataDir) {
  const t = loadTokens(dataDir);
  return Boolean(t && t.refresh_token);
}

export function buildAuthUrl(state) {
  const params = new URLSearchParams({
    client_id: clientId(),
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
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
    throw new Error(`Google OAuth ${res.status}: ${body.error_description || body.error || 'erreur inconnue'}`);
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
  }, fetchImpl);
  const merged = { ...(loadTokens(dataDir) || {}), ...tokens, savedAt: new Date().toISOString() };
  saveTokens(dataDir, merged);
  return { ok: true };
}

export async function getAccessToken(dataDir, fetchImpl) {
  const tokens = loadTokens(dataDir);
  if (!tokens) throw new Error('Google non autorisé : lance d’abord l’autorisation OAuth');
  const exp = tokens.expiry_date ? Number(tokens.expiry_date) : 0;
  if (tokens.access_token && Date.now() < exp - 60000) return tokens.access_token;
  if (!tokens.refresh_token) throw new Error('refresh_token manquant : réautorise Google');
  const res = await postForm(tokenUrl(), {
    client_id: clientId(),
    client_secret: clientSecret(),
    refresh_token: tokens.refresh_token,
    grant_type: 'refresh_token',
  }, fetchImpl);
  const merged = {
    ...tokens,
    access_token: res.access_token,
    expiry_date: Date.now() + (Number(res.expires_in) || 3600) * 1000,
  };
  saveTokens(dataDir, merged);
  return merged.access_token;
}

async function getJson(url, token, fetchImpl) {
  const doFetch = fetchImpl || fetch;
  const res = await doFetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Google API ${res.status}`);
  return res.json();
}

export async function listGoogleCalendarEvents(accessToken, now = new Date(), fetchImpl) {
  const calendarId = process.env.GOOGLE_CALENDAR_ID || 'primary';
  const timeMin = new Date(now.getTime() - 45 * 86400000).toISOString();
  const timeMax = new Date(now.getTime() + 400 * 86400000).toISOString();
  const url = `${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events`
    + `?timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}`
    + '&singleEvents=true&orderBy=startTime&maxResults=100';
  const data = await getJson(url, accessToken, fetchImpl);
  return (data.items || []).map((e) => ({
    id: e.id,
    summary: e.summary || '(Sans titre)',
    start: e.start?.dateTime || e.start?.date,
    location: e.location || '',
    description: e.description || '',
    calendar: calendarId,
  }));
}

export async function listGmailMessages(accessToken, fetchImpl) {
  const query = encodeURIComponent('in:inbox newer_than:60d');
  const list = await getJson(`${GMAIL_API}/users/me/messages?q=${query}&maxResults=25`, accessToken, fetchImpl);
  const messages = [];
  for (const item of list.messages || []) {
    const full = await getJson(`${GMAIL_API}/users/me/messages/${item.id}?format=full`, accessToken, fetchImpl);
    const headers = Object.fromEntries(
      (full.payload?.headers || []).map((h) => [h.name.toLowerCase(), h.value]),
    );
    messages.push({
      id: full.id,
      from: headers.from || '',
      subject: headers.subject || '',
      snippet: full.snippet || '',
    });
  }
  return messages;
}

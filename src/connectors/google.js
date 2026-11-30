const CALENDAR_API = 'https://www.googleapis.com/calendar/v3';
const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1';

export function googleCalendarConfigured() {
  return Boolean(process.env.GOOGLE_ACCESS_TOKEN);
}

export function gmailConfigured() {
  return Boolean(process.env.GMAIL_ACCESS_TOKEN || process.env.GOOGLE_ACCESS_TOKEN);
}

async function getJson(url, token) {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Google API ${res.status}: ${await res.text()}`);
  }
  return res.json();
}

export async function listGoogleCalendarEvents(now = new Date()) {
  const token = process.env.GOOGLE_ACCESS_TOKEN;
  const calendarId = process.env.GOOGLE_CALENDAR_ID || 'primary';
  const timeMin = new Date(now.getTime() - 45 * 86400000).toISOString();
  const timeMax = new Date(now.getTime() + 400 * 86400000).toISOString();
  const url = `${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events`
    + `?timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}`
    + '&singleEvents=true&orderBy=startTime&maxResults=100';
  const data = await getJson(url, token);
  return (data.items || []).map((e) => ({
    id: e.id,
    summary: e.summary || '(Sans titre)',
    start: e.start?.dateTime || e.start?.date,
    location: e.location || '',
    description: e.description || '',
    calendar: calendarId,
  }));
}

export async function listGmailMessages(now = new Date()) {
  const token = process.env.GMAIL_ACCESS_TOKEN || process.env.GOOGLE_ACCESS_TOKEN;
  const query = encodeURIComponent('in:inbox newer_than:60d');
  const list = await getJson(
    `${GMAIL_API}/users/me/messages?q=${query}&maxResults=25`,
    token,
  );
  const messages = [];
  for (const item of list.messages || []) {
    const full = await getJson(
      `${GMAIL_API}/users/me/messages/${item.id}?format=full`,
      token,
    );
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

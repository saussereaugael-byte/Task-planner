import {
  googleCalendarConfigured,
  gmailConfigured,
  listGmailMessages,
  listGoogleCalendarEvents,
} from './google.js';
import { simulatedEvents, simulatedMessages } from './simulated.js';

export function connectorStatus() {
  return [
    {
      id: 'calendar-sim',
      type: 'calendar',
      label: 'Calendrier (données de démonstration)',
      provider: 'simulation',
      status: 'active',
    },
    {
      id: 'mail-sim',
      type: 'mail',
      label: 'Boîte mail (données de démonstration)',
      provider: 'simulation',
      status: 'active',
    },
    {
      id: 'google-calendar',
      type: 'calendar',
      label: 'Google Calendar',
      provider: 'google',
      status: googleCalendarConfigured() ? 'active' : 'not-configured',
      hint: googleCalendarConfigured()
        ? null
        : 'Définir GOOGLE_ACCESS_TOKEN (et GOOGLE_CALENDAR_ID) pour activer.',
    },
    {
      id: 'gmail',
      type: 'mail',
      label: 'Gmail',
      provider: 'google',
      status: gmailConfigured() ? 'active' : 'not-configured',
      hint: gmailConfigured()
        ? null
        : 'Définir GMAIL_ACCESS_TOKEN (ou GOOGLE_ACCESS_TOKEN) pour activer.',
    },
  ];
}

export async function fetchCalendarEvents(now = new Date()) {
  const events = [...simulatedEvents(now)];
  if (googleCalendarConfigured()) {
    try {
      events.push(...(await listGoogleCalendarEvents(now)));
    } catch (err) {
      console.error('[connecteur] Google Calendar:', err.message);
    }
  }
  return events;
}

export async function fetchMailMessages(now = new Date()) {
  const messages = [...simulatedMessages(now)];
  if (gmailConfigured()) {
    try {
      messages.push(...(await listGmailMessages(now)));
    } catch (err) {
      console.error('[connecteur] Gmail:', err.message);
    }
  }
  return messages;
}

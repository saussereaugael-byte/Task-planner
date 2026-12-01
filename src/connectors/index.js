import * as google from './google.js';
import { simulatedEvents, simulatedMessages } from './simulated.js';

export function createConnectorContext({ dataDir }) {
  return { dataDir, fetchImpl: fetch };
}

function useSimulated(ctx) {
  return process.env.TP_USE_SIMULATED === '1' || !google.googleAuthorized(ctx.dataDir);
}

export function connectorStatus(ctx) {
  const configured = google.googleConfigured();
  const authorized = configured && google.googleAuthorized(ctx.dataDir);
  const simulated = useSimulated(ctx);
  const googleEntry = (id, type, label, scope) => ({
    id,
    type,
    label,
    provider: 'google',
    status: authorized ? 'authorized' : configured ? 'awaiting-auth' : 'not-configured',
    hint: authorized
      ? `connecté (scope ${scope})`
      : configured
        ? 'autorise via GET /api/connectors/google/auth (à ouvrir sur cet appareil) ou colle un code'
        : 'définir GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET (voir README)',
  });
  return [
    {
      id: 'calendar-sim',
      type: 'calendar',
      label: 'Calendrier (données de démonstration)',
      provider: 'simulation',
      status: simulated ? 'active' : 'disabled',
      hint: simulated ? null : 'désactivé : Google Calendar est connecté',
    },
    {
      id: 'mail-sim',
      type: 'mail',
      label: 'Boîte mail (données de démonstration)',
      provider: 'simulation',
      status: simulated ? 'active' : 'disabled',
      hint: simulated ? null : 'désactivé : Gmail est connecté',
    },
    googleEntry('google-calendar', 'calendar', 'Google Calendar', 'calendar.readonly'),
    googleEntry('gmail', 'mail', 'Gmail', 'gmail.readonly'),
  ];
}

export async function fetchCalendarEvents(ctx, now = new Date()) {
  if (!useSimulated(ctx)) {
    try {
      const token = await google.getAccessToken(ctx.dataDir, ctx.fetchImpl);
      return await google.listGoogleCalendarEvents(token, now, ctx.fetchImpl);
    } catch (err) {
      console.error('[connecteur] Google Calendar indisponible, repli sur la démo :', err.message);
    }
  }
  return simulatedEvents(now);
}

export async function fetchMailMessages(ctx, now = new Date()) {
  if (!useSimulated(ctx)) {
    try {
      const token = await google.getAccessToken(ctx.dataDir, ctx.fetchImpl);
      return await google.listGmailMessages(token, ctx.fetchImpl);
    } catch (err) {
      console.error('[connecteur] Gmail indisponible, repli sur la démo :', err.message);
    }
  }
  return simulatedMessages(now);
}

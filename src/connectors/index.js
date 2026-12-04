import * as google from './google.js';
import * as microsoft from './microsoft.js';
import * as mistral from './mistral.js';
import { simulatedEvents, simulatedMessages } from './simulated.js';

export function createConnectorContext({ dataDir }) {
  return { dataDir, fetchImpl: fetch };
}

function useSimulated(ctx) {
  return process.env.TP_USE_SIMULATED === '1'
    || !(google.googleAuthorized(ctx.dataDir)
      || microsoft.microsoftAuthorized(ctx.dataDir)
      || mistral.mistralAuthorized(ctx.dataDir));
}

export function connectorStatus(ctx) {
  const googleConfigured = google.googleConfigured();
  const googleAuthorized = googleConfigured && google.googleAuthorized(ctx.dataDir);
  const msConfigured = microsoft.microsoftConfigured();
  const msAuthorized = msConfigured && microsoft.microsoftAuthorized(ctx.dataDir);
  const mistralAuthorized = mistral.mistralAuthorized(ctx.dataDir);
  const simulated = useSimulated(ctx);
  const realEntry = (id, type, label, provider, configured, authorized, scope, envHint) => ({
    id,
    type,
    label,
    provider,
    status: authorized ? 'authorized' : configured ? 'awaiting-auth' : 'not-configured',
    hint: authorized
      ? `connecté (scope ${scope})`
      : configured
        ? `autorise via GET /api/connectors/${provider}/auth (à ouvrir sur cet appareil) ou colle un code`
        : envHint,
  });
  return [
    {
      id: 'calendar-sim',
      type: 'calendar',
      label: 'Calendrier (données de démonstration)',
      provider: 'simulation',
      status: simulated ? 'active' : 'disabled',
      hint: simulated ? null : 'désactivé : un connecteur réel (Google/Outlook) est connecté',
    },
    {
      id: 'mail-sim',
      type: 'mail',
      label: 'Boîte mail (données de démonstration)',
      provider: 'simulation',
      status: simulated ? 'active' : 'disabled',
      hint: simulated ? null : 'désactivé : un connecteur réel (Gmail/Outlook) est connecté',
    },
    realEntry('google-calendar', 'calendar', 'Google Calendar', 'google', googleConfigured, googleAuthorized,
      'calendar.readonly', 'définir GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET (voir README)'),
    realEntry('gmail', 'mail', 'Gmail', 'google', googleConfigured, googleAuthorized,
      'gmail.readonly', 'définir GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET (voir README)'),
    realEntry('outlook-calendar', 'calendar', 'Outlook Calendar', 'microsoft', msConfigured, msAuthorized,
      'Calendars.Read', 'définir MICROSOFT_CLIENT_ID et MICROSOFT_CLIENT_SECRET (voir README)'),
    realEntry('outlook-mail', 'mail', 'Outlook Mail', 'microsoft', msConfigured, msAuthorized,
      'Mail.Read', 'définir MICROSOFT_CLIENT_ID et MICROSOFT_CLIENT_SECRET (voir README)'),
    {
      id: 'mistral-google-calendar',
      type: 'calendar',
      label: 'Google Calendar (connecteur Mistral)',
      provider: 'mistral',
      status: mistralAuthorized ? 'authorized' : 'not-configured',
      hint: mistralAuthorized
        ? `connecté via le connecteur ${mistral.calendarConnectorName()}`
        : 'définir MISTRAL_API_KEY (voir README, section Connecteur Mistral)',
    },
    {
      id: 'mistral-gmail',
      type: 'mail',
      label: 'Gmail (connecteur Mistral)',
      provider: 'mistral',
      status: mistralAuthorized ? 'authorized' : 'not-configured',
      hint: mistralAuthorized
        ? `connecté via le connecteur ${mistral.gmailConnectorName()}`
        : 'définir MISTRAL_API_KEY (voir README, section Connecteur Mistral)',
    },
    {
      id: 'mistral-outlook-mail',
      type: 'mail',
      label: 'Outlook Mail (connecteur Mistral)',
      provider: 'mistral',
      status: mistralAuthorized ? 'authorized' : 'not-configured',
      hint: mistralAuthorized
        ? `connecté via le connecteur ${mistral.outlookConnectorName()}`
        : 'définir MISTRAL_API_KEY (voir README, section Connecteur Mistral)',
    },
  ];
}

async function fetchFromRealProviders(ctx, now, kind) {
  const items = [];
  const sources = [];
  const warnings = [];
  const providers = [
    {
      authorized: google.googleAuthorized(ctx.dataDir),
      label: kind === 'calendar' ? 'Google Calendar' : 'Gmail',
      getToken: () => google.getAccessToken(ctx.dataDir, ctx.fetchImpl),
      list: async (token) => (kind === 'calendar'
        ? google.listGoogleCalendarEvents(token, now, ctx.fetchImpl)
        : google.listGmailMessages(token, ctx.fetchImpl)),
      source: 'google',
    },
    {
      authorized: microsoft.microsoftAuthorized(ctx.dataDir),
      label: kind === 'calendar' ? 'Outlook Calendar' : 'Outlook Mail',
      getToken: () => microsoft.getAccessToken(ctx.dataDir, ctx.fetchImpl),
      list: async (token) => (kind === 'calendar'
        ? microsoft.listMicrosoftCalendarEvents(token, now, ctx.fetchImpl)
        : microsoft.listMicrosoftMailMessages(token, ctx.fetchImpl)),
      source: 'microsoft',
    },
    {
      authorized: kind === 'calendar' && mistral.mistralAuthorized(ctx.dataDir),
      label: 'Google Calendar (Mistral)',
      getToken: async () => null,
      list: async () => mistral.listMistralCalendarEvents(now, ctx.fetchImpl, ctx.dataDir),
      source: 'mistral',
    },
    {
      authorized: kind === 'mail' && mistral.mistralAuthorized(ctx.dataDir),
      label: 'Gmail (Mistral)',
      getToken: async () => null,
      list: async () => mistral.listMistralGmailMessages(ctx.fetchImpl, ctx.dataDir),
      source: 'mistral-gmail',
    },
    {
      authorized: kind === 'mail' && mistral.mistralAuthorized(ctx.dataDir),
      label: 'Outlook Mail (Mistral)',
      getToken: async () => null,
      list: async () => mistral.listMistralOutlookMessages(ctx.fetchImpl, ctx.dataDir),
      source: 'mistral-outlook',
    },
  ];
  for (const prov of providers) {
    if (!prov.authorized) continue;
    try {
      const token = await prov.getToken();
      items.push(...await prov.list(token));
      sources.push(prov.source);
    } catch (err) {
      console.error(`[connecteur] ${prov.label} indisponible :`, err.message);
      warnings.push(`${prov.label} : ${err.message}`);
    }
  }
  return { items, sources, warnings };
}

export async function fetchCalendarEvents(ctx, now = new Date()) {
  if (!useSimulated(ctx)) {
    const { items, sources, warnings } = await fetchFromRealProviders(ctx, now, 'calendar');
    if (sources.length) return { events: items, source: sources.join('+'), warnings };
    return { events: simulatedEvents(now), source: 'simulation', warnings };
  }
  return { events: simulatedEvents(now), source: 'simulation', warnings: [] };
}

export async function fetchMailMessages(ctx, now = new Date()) {
  if (!useSimulated(ctx)) {
    const { items, sources, warnings } = await fetchFromRealProviders(ctx, now, 'mail');
    if (sources.length) return { messages: items, source: sources.join('+'), warnings };
    return { messages: simulatedMessages(now), source: 'simulation', warnings };
  }
  return { messages: simulatedMessages(now), source: 'simulation', warnings: [] };
}

import { addDays, parseISODate } from './dates.js';
import { suggestionsFromCalendar } from './calendar.js';
import { suggestionsFromMail } from './mail.js';
import { detectTrips, travelSuggestions } from './travel.js';

// Suggestions = UNIQUEMENT des insights issus des connecteurs :
// événements du calendrier, mails actionnables, voyages détectés dans les mails.
// Aucune suggestion générée de toutes pièces par l'application.
export function buildSuggestions({
  now = new Date(),
  events = [],
  messages = [],
  settings = {},
}) {
  const all = [
    ...suggestionsFromCalendar(events, settings),
    ...suggestionsFromMail(messages, settings, now),
    ...travelSuggestions(detectTrips(messages, now)),
  ];

  const cutoff = addDays(now, -45);
  const seen = new Set();
  const out = [];
  for (const s of all) {
    if (seen.has(s.key)) continue;
    seen.add(s.key);
    if (s.due && parseISODate(s.due) < cutoff) continue;
    out.push({ ...s, status: 'pending' });
  }
  out.sort((a, b) => (a.due || '9999-99-99').localeCompare(b.due || '9999-99-99'));
  return out;
}

import { addDays, parseISODate } from './dates.js';
import { suggestionsFromCalendar } from './calendar.js';
import { suggestionsFromMail } from './mail.js';
import { sciSuggestions } from './sci.js';
import { personalTaxSuggestions } from './taxes.js';
import { detectTrips, travelSuggestions } from './travel.js';

export function buildSuggestions({
  now = new Date(),
  events = [],
  messages = [],
  settings = {},
}) {
  const year = now.getFullYear();
  const regime = settings.sciRegime || 'IR';
  const dept = settings.departement || '75';

  const all = [
    ...sciSuggestions({ year, regime }),
    ...sciSuggestions({ year: year + 1, regime }),
    ...personalTaxSuggestions({ year, dept }),
    ...personalTaxSuggestions({ year: year + 1, dept }),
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

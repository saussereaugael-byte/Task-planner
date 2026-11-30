import { toISODate } from './dates.js';
import { classify } from './classify.js';

export function suggestionsFromCalendar(events, settings = {}) {
  return events.map((ev) => {
    const start = ev.start ? toISODate(new Date(ev.start)) : null;
    return {
      key: `cal-${ev.id}`,
      title: ev.summary || 'Rendez-vous',
      note: [ev.location, ev.description].filter(Boolean).join(' — '),
      due: start,
      board: classify(`${ev.summary || ''} ${ev.description || ''}`, settings),
      source: 'calendrier',
      origin: ev.calendar || 'Calendrier',
    };
  });
}

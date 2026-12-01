import { toISODate } from './dates.js';
import { classify, isPersonal } from './classify.js';

export function suggestionsFromCalendar(events, settings = {}) {
  return events.map((ev) => {
    const start = ev.start ? toISODate(new Date(ev.start)) : null;
    const text = `${ev.summary || ''} ${ev.description || ''}`;
    return {
      key: `cal-${ev.id}`,
      title: ev.summary || 'Rendez-vous',
      note: [ev.location, ev.description].filter(Boolean).join(' — '),
      due: start,
      board: classify(text, settings),
      personal: isPersonal(text),
      source: 'calendrier',
      origin: ev.calendar || 'Calendrier',
    };
  });
}

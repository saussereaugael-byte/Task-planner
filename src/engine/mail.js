import { MONTHS_FR, addDays, norm, toISODate } from './dates.js';
import { classify, isPersonal } from './classify.js';

const ACTION_PATTERNS = [
  /merci de (?:m'|me |nous )?(?:envoyer|faire|préparer|preparer|réserver|reserver|payer|relancer|confirmer|transmettre|signer|vérifier|verifier|compléter|completer|remplir|organiser)/i,
  /pouvez-vous|pouvons-nous|pourriez-vous/i,
  /il faudrait/i,
  /pense[rtz]? à/i,
  /n'oublie[sz]? pas/i,
  /à faire/i,
  /\burgent\b/i,
  /\bdeadline\b/i,
  /\béchéance\b/i,
  /\bdate butoir\b/i,
  /action requise/i,
  /à traiter/i,
  /avant le /i,
  /pour (lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)/i,
];

const SKIP = /newsletter|désinscription|desinscription|unsubscribe|catalogue|promotions? de la semaine/i;

const WEEKDAYS = {
  lundi: 1, mardi: 2, mercredi: 3, jeudi: 4, vendredi: 5, samedi: 6, dimanche: 0,
};

export function parseDueDate(text, now = new Date()) {
  let m = text.match(/avant le (\d{1,2})\s+(\p{L}+)\s*(\d{4})?/iu);
  if (m) {
    const month = MONTHS_FR[norm(m[2])];
    if (month) {
      let year = m[3] ? Number(m[3]) : now.getFullYear();
      let d = new Date(year, month - 1, Number(m[1]));
      if (!m[3] && d < now) d = new Date(year + 1, month - 1, Number(m[1]));
      return toISODate(d);
    }
  }
  m = text.match(/avant le (\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{4}))?/);
  if (m) {
    const hasYear = Boolean(m[3]);
    const year = hasYear ? Number(m[3]) : now.getFullYear();
    let d = new Date(year, Number(m[2]) - 1, Number(m[1]));
    if (!hasYear && d < now) d = new Date(year + 1, Number(m[2]) - 1, Number(m[1]));
    return toISODate(d);
  }
  m = text.match(/\b(?:le|pour le) (\d{1,2})[\/.](\d{1,2})[\/.](\d{4})\b/);
  if (m) return toISODate(new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])));
  m = text.match(/pour (lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)( prochain)?/i);
  if (m) {
    const target = WEEKDAYS[norm(m[1])];
    let d = addDays(now, 1);
    while (d.getDay() !== target) d = addDays(d, 1);
    if (m[2] && d <= addDays(now, 2)) d = addDays(d, 7);
    return toISODate(d);
  }
  m = text.match(/dans (\d{1,3}) jours?/i);
  if (m) return toISODate(addDays(now, Number(m[1])));
  return null;
}

export function suggestionsFromMail(messages, settings = {}, now = new Date()) {
  const out = [];
  for (const m of messages) {
    const text = `${m.subject || ''} ${m.snippet || ''}`;
    const strong = /urgent|action requise|deadline/i.test(text);
    if (SKIP.test(text) && !strong) continue;
    if (!ACTION_PATTERNS.some((p) => p.test(text))) continue;
    const cleanSubject = (m.subject || '')
      .replace(/^(re|fwd?|tr)\s*:\s*/i, '')
      .trim();
    const title = cleanSubject || text.trim().slice(0, 80);
    out.push({
      key: `mail-${m.id}`,
      title,
      note: m.snippet ? m.snippet.slice(0, 200) : '',
      due: parseDueDate(text, now),
      board: classify(text, settings),
      personal: isPersonal(text),
      source: 'mail',
      origin: m.from || '',
    });
  }
  return out;
}

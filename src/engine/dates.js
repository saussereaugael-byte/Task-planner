export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function toISODate(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function todayISO(now = new Date()) {
  return toISODate(now);
}

export function parseISODate(s) {
  const [y, m, d] = String(s).split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export function addDaysISO(s, n) {
  return toISODate(addDays(parseISODate(s), n));
}

export function dateISO(year, month, day) {
  return toISODate(new Date(year, month - 1, day));
}

export function isWeekend(d) {
  const day = d.getDay();
  return day === 0 || day === 6;
}

export function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

export function holidaysFR(year) {
  const easter = easterSunday(year);
  const fixed = [
    [1, 1], [5, 1], [5, 8], [7, 14], [8, 15],
    [11, 1], [11, 11], [12, 25],
  ];
  const list = fixed.map(([m, d]) => new Date(year, m - 1, d));
  list.push(addDays(easter, 1));
  list.push(addDays(easter, 39));
  list.push(addDays(easter, 50));
  return list.map(toISODate);
}

export function isBusinessDay(d) {
  return !isWeekend(d) && !holidaysFR(d.getFullYear()).includes(toISODate(d));
}

export function nextBusinessDay(d) {
  let x = new Date(d);
  while (!isBusinessDay(x)) x = addDays(x, 1);
  return x;
}

export function nextBusinessDayISO(s) {
  return toISODate(nextBusinessDay(parseISODate(s)));
}

export function secondBusinessDayAfterMay1(year) {
  let d = new Date(year, 4, 2);
  let count = 0;
  while (true) {
    if (isBusinessDay(d)) {
      count += 1;
      if (count === 2) return d;
    }
    d = addDays(d, 1);
  }
}

export const MONTHS_FR = {
  janvier: 1, février: 2, fevrier: 2, mars: 3, avril: 4, mai: 5,
  juin: 6, juillet: 7, août: 8, aout: 8, septembre: 9, octobre: 10,
  novembre: 11, décembre: 12, decembre: 12,
};

export const norm = (s = '') =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'standalone');

const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

function toClassic(src) {
  return src
    .replace(/import[\s\S]*?from\s*['"][^'"]+['"];?/g, '')
    .replace(/import\s*['"][^'"]+['"];?/g, '')
    .replace(/^export\s+(?=(async\s+)?(function|const|let|class))/gm, '');
}

const engineFiles = [
  'src/engine/dates.js',
  'src/engine/boards.js',
  'src/engine/classify.js',
  'src/engine/tasks.js',
  'src/engine/calendar.js',
  'src/engine/mail.js',
  'src/engine/travel.js',
  'src/engine/suggestions.js',
  'src/connectors/simulated.js',
];

const engineBundle = `(function () {
${engineFiles.map((f) => `\n/* ${f} */\n${toClassic(read(f))}`).join('\n')}
window.TPEngine = {
  BOARDS, COLUMNS, DEFAULT_BOARD, boardById, columnById,
  classify, isPersonal,
  sortTasks, compareTasks,
  suggestionsFromCalendar, suggestionsFromMail,
  detectTrips, travelSuggestions, buildSuggestions,
  simulatedEvents, simulatedMessages,
  addDays, toISODate, parseISODate, todayISO, norm, MONTHS_FR,
};
})();
`;

let html = read('public/index.html');
// NB : on passe des fonctions de remplacement pour que les "$&", "$'" etc. présents
// dans le code source ne soient pas interprétés par String.replace.
html = html.replace('<link rel="stylesheet" href="/styles.css">', () => `<style>\n${read('public/styles.css')}\n</style>`);
html = html.replace(
  '<script src="/local-mode.js"></script>\n  <script type="module" src="/app.js"></script>',
  () => `<script>\n${read('public/local-mode.js')}\n</script>\n<script>\n${engineBundle}\n</script>\n<script>\n${read('public/app.js')}\n</script>`,
);

for (const needle of ['</script>', '</style>']) {
  for (const part of [read('public/local-mode.js'), engineBundle, read('public/app.js')]) {
    if (part.includes(needle)) throw new Error(`Le build standalone ne peut pas inliner un bloc contenant ${needle}`);
  }
}

fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, 'task-planner.html');
fs.writeFileSync(out, html);
console.log(`Fichier autonome généré : ${path.relative(root, out)} (${Math.round(html.length / 1024)} Ko)`);

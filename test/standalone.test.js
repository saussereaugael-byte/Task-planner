import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('npm run build génère un fichier HTML autonome sans import/export', () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-standalone-'));
  execFileSync('node', [path.join(root, 'scripts/build-standalone.js'), outDir], { cwd: root });
  const html = fs.readFileSync(path.join(outDir, 'task-planner.html'), 'utf8');
  assert.ok(html.includes('window.TPEngine'), 'moteur embarqué présent');
  assert.ok(html.includes('window.LocalMode'), 'mode local embarqué présent');
  assert.ok(!/^\s*import\s/m.test(html), 'aucun import ES restant');
  assert.ok(!html.includes("from './"), 'aucune dépendance de module restante');
  assert.ok(html.includes('Task Planner'), 'page complète');
});

test('le moteur embarqué du fichier autonome produit des suggestions connecteurs uniquement', () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-standalone-'));
  execFileSync('node', [path.join(root, 'scripts/build-standalone.js'), outDir], { cwd: root });
  const html = fs.readFileSync(path.join(outDir, 'task-planner.html'), 'utf8');
  const scripts = [...html.matchAll(/<script>\n([\s\S]*?)\n<\/script>/g)].map((m) => m[1]);
  const engineScript = scripts.find((s) => s.includes('window.TPEngine ='));
  assert.ok(engineScript, 'script du moteur trouvé dans le HTML');

  const sandbox = { console, window: null, Date, JSON, Math, RegExp, URL, URLSearchParams };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(engineScript, sandbox);

  const E = sandbox.window.TPEngine;
  assert.equal(typeof E.buildSuggestions, 'function');
  const now = new Date();
  const events = E.simulatedEvents(now);
  const messages = E.simulatedMessages(now);
  const suggestions = E.buildSuggestions({ now, events, messages, settings: { enfants: ['Armand'] } });
  assert.ok(suggestions.length > 0);
  assert.ok(suggestions.every((s) => ['calendrier', 'mail', 'voyage'].includes(s.source)), 'sources connecteurs uniquement');
  const dentiste = suggestions.find((s) => s.key === 'cal-evt-dentiste-armand');
  assert.equal(dentiste.board, 'enfants');
  assert.ok(suggestions.some((s) => s.source === 'voyage' && /repas/i.test(s.title)), 'voyage détecté depuis un mail');
});

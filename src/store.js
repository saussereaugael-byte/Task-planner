import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { BOARDS, COLUMNS, DEFAULT_BOARD } from './engine/boards.js';

const DEFAULT_SETTINGS = {
  departement: '75',
  enfants: ['Armand'],
  sciRegime: 'IR',
  defaultBoard: DEFAULT_BOARD,
};

export class Store {
  constructor(dataDir) {
    this.dir = dataDir;
    this.file = path.join(dataDir, 'db.json');
    this.data = this.load();
  }

  load() {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      return {
        tasks: [],
        suggestions: {},
        settings: { ...DEFAULT_SETTINGS },
        meta: { lastSync: null },
      };
    }
  }

  save() {
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  get settings() {
    return { ...DEFAULT_SETTINGS, ...(this.data.settings || {}) };
  }

  patchSettings(patch) {
    const allowed = ['departement', 'enfants', 'sciRegime', 'defaultBoard'];
    const next = { ...this.settings };
    for (const k of allowed) {
      if (patch[k] !== undefined) next[k] = patch[k];
    }
    if (typeof next.enfants === 'string') {
      next.enfants = next.enfants.split(',').map((s) => s.trim()).filter(Boolean);
    }
    if (!['IR', 'IS'].includes(next.sciRegime)) next.sciRegime = 'IR';
    if (!BOARDS.some((b) => b.id === next.defaultBoard)) next.defaultBoard = DEFAULT_BOARD;
    this.data.settings = next;
    this.save();
    return next;
  }

  listTasks(filter = {}) {
    return this.data.tasks.filter(
      (t) => (!filter.board || t.board === filter.board),
    );
  }

  createTask(input) {
    const task = {
      id: crypto.randomUUID(),
      title: String(input.title || '').trim(),
      note: input.note || '',
      board: BOARDS.some((b) => b.id === input.board) ? input.board : DEFAULT_BOARD,
      column: COLUMNS.some((c) => c.id === input.column) ? input.column : 'todo',
      due: input.due || null,
      source: input.source || 'manuel',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    if (!task.title) throw httpError(400, 'Le titre est obligatoire');
    this.data.tasks.push(task);
    this.save();
    return task;
  }

  updateTask(id, patch) {
    const task = this.data.tasks.find((t) => t.id === id);
    if (!task) throw httpError(404, 'Tâche introuvable');
    if (patch.title !== undefined) {
      const title = String(patch.title).trim();
      if (!title) throw httpError(400, 'Le titre est obligatoire');
      task.title = title;
    }
    if (patch.note !== undefined) task.note = String(patch.note);
    if (patch.board !== undefined) {
      if (!BOARDS.some((b) => b.id === patch.board)) throw httpError(400, 'Fenêtre inconnue');
      task.board = patch.board;
    }
    if (patch.column !== undefined) {
      if (!COLUMNS.some((c) => c.id === patch.column)) throw httpError(400, 'Colonne inconnue');
      task.column = patch.column;
    }
    if (patch.due !== undefined) task.due = patch.due || null;
    task.updatedAt = new Date().toISOString();
    this.save();
    return task;
  }

  deleteTask(id) {
    const i = this.data.tasks.findIndex((t) => t.id === id);
    if (i === -1) throw httpError(404, 'Tâche introuvable');
    const [removed] = this.data.tasks.splice(i, 1);
    this.save();
    return removed;
  }

  upsertSuggestions(list) {
    let added = 0;
    for (const s of list) {
      const existing = this.data.suggestions[s.key];
      if (existing && existing.status !== 'pending') continue;
      if (existing) {
        Object.assign(existing, s, { status: 'pending' });
      } else {
        this.data.suggestions[s.key] = { ...s, status: 'pending' };
        added += 1;
      }
    }
    this.save();
    return added;
  }

  listSuggestions(status = 'pending') {
    return Object.values(this.data.suggestions).filter((s) => s.status === status);
  }

  acceptSuggestion(key, overrides = {}) {
    const s = this.data.suggestions[key];
    if (!s) throw httpError(404, 'Suggestion introuvable');
    if (s.status === 'accepted') return { suggestion: s, task: null };
    const task = this.createTask({
      title: s.title,
      note: s.note,
      board: overrides.board || s.board,
      column: overrides.column || 'todo',
      due: s.due || null,
      source: s.source,
    });
    s.status = 'accepted';
    s.taskId = task.id;
    this.save();
    return { suggestion: s, task };
  }

  dismissSuggestion(key) {
    const s = this.data.suggestions[key];
    if (!s) throw httpError(404, 'Suggestion introuvable');
    s.status = 'dismissed';
    this.save();
    return s;
  }

  markSynced() {
    this.data.meta.lastSync = new Date().toISOString();
    this.save();
  }
}

export function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

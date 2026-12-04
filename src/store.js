import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { BOARDS, COLUMNS, DEFAULT_BOARD } from './engine/boards.js';
import { isPersonal } from './engine/classify.js';
import { sortTasks } from './engine/tasks.js';

const DEFAULT_SETTINGS = {
  enfants: ['Armand'],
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
      const d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return {
        tasks: [],
        suggestions: {},
        devices: {},
        settings: { ...DEFAULT_SETTINGS },
        meta: { lastSync: null },
        ...d,
      };
    } catch {
      return {
        tasks: [],
        suggestions: {},
        devices: {},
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
    const allowed = ['enfants', 'defaultBoard'];
    const next = { ...this.settings };
    for (const k of allowed) {
      if (patch[k] !== undefined) next[k] = patch[k];
    }
    if (typeof next.enfants === 'string') {
      next.enfants = next.enfants.split(',').map((s) => s.trim()).filter(Boolean);
    }
    if (!BOARDS.some((b) => b.id === next.defaultBoard)) next.defaultBoard = DEFAULT_BOARD;
    this.data.settings = next;
    this.save();
    return next;
  }

  registerDevice({ deviceId, name, network }) {
    const existing = this.data.devices[deviceId] || {};
    const next = {
      id: deviceId,
      name: name || existing.name || deviceId.slice(0, 8),
      network: network || existing.network || 'local',
      lastSeen: new Date().toISOString(),
    };
    if (JSON.stringify(existing) !== JSON.stringify(next)) {
      this.data.devices[deviceId] = next;
      this.save();
    }
    return next;
  }

  setDeviceName(deviceId, name) {
    const d = this.data.devices[deviceId];
    if (d && name) {
      d.name = name;
      this.save();
    }
    return d;
  }

  devicesOnNetwork(network) {
    return Object.values(this.data.devices).filter((d) => d.network === network);
  }

  canSee(task, caller) {
    if (!task.ownerId) return true;
    if (task.ownerId === caller.deviceId) return true;
    return Boolean(task.shared) && task.network === caller.network;
  }

  canModify(task, caller) {
    return this.canSee(task, caller);
  }

  listTasks(caller) {
    return sortTasks(this.data.tasks.filter((t) => this.canSee(t, caller)));
  }

  listSharedOnNetwork(network) {
    return sortTasks(this.data.tasks.filter((t) => t.shared && t.network === network));
  }

  createTask(input, caller = { deviceId: 'anon', network: 'local' }) {
    const task = {
      id: crypto.randomUUID(),
      title: String(input.title || '').trim(),
      note: input.note || '',
      board: BOARDS.some((b) => b.id === input.board) ? input.board : DEFAULT_BOARD,
      column: COLUMNS.some((c) => c.id === input.column) ? input.column : 'todo',
      due: input.due || null,
      source: input.source || 'manuel',
      shared: Boolean(input.shared),
      ownerId: caller.deviceId,
      network: caller.network,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    if (!task.title) throw httpError(400, 'Le titre est obligatoire');
    task.personal = isPersonal(`${task.title} ${task.note}`);
    if (task.personal) task.shared = false;
    this.data.tasks.push(task);
    this.save();
    return task;
  }

  updateTask(id, patch, caller = { deviceId: 'anon', network: 'local' }) {
    const task = this.data.tasks.find((t) => t.id === id);
    if (!task) throw httpError(404, 'Tâche introuvable');
    if (!this.canModify(task, caller)) throw httpError(403, 'Tâche non partagée avec votre réseau');
    if (patch.title !== undefined) {
      const title = String(patch.title).trim();
      if (!title) throw httpError(400, 'Le titre est obligatoire');
      task.title = title;
    }
    if (patch.note !== undefined) task.note = String(patch.note);
    if (patch.shared !== undefined) task.shared = Boolean(patch.shared);
    task.personal = isPersonal(`${task.title} ${task.note}`);
    if (task.personal) task.shared = false;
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

  deleteTask(id, caller = { deviceId: 'anon', network: 'local' }) {
    const task = this.data.tasks.find((t) => t.id === id);
    if (!task) throw httpError(404, 'Tâche introuvable');
    if (!this.canModify(task, caller)) throw httpError(403, 'Tâche non partagée avec votre réseau');
    const i = this.data.tasks.indexOf(task);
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

  acceptSuggestion(key, overrides = {}, caller = { deviceId: 'anon', network: 'local' }) {
    const s = this.data.suggestions[key];
    if (!s) throw httpError(404, 'Suggestion introuvable');
    if (s.status === 'accepted') return { suggestion: s, task: null };
    const task = this.createTask(
      {
        title: s.title,
        note: s.note,
        board: overrides.board || s.board,
        column: overrides.column || 'todo',
        due: s.due || null,
        source: s.source,
        shared: overrides.shared !== undefined ? Boolean(overrides.shared) : true,
      },
      caller,
    );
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

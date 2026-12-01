import test from 'node:test';
import assert from 'node:assert/strict';
import { compareTasks, sortTasks } from '../src/engine/tasks.js';

test('tri par échéance : l\'année est prise en compte (décembre 2026 avant janvier 2027)', () => {
  const tasks = [
    { id: 'a', due: '2027-01-05', createdAt: '2026-01-01T00:00:00Z' },
    { id: 'b', due: '2026-12-31', createdAt: '2026-01-01T00:00:00Z' },
    { id: 'c', due: '2026-06-15', createdAt: '2026-01-01T00:00:00Z' },
  ];
  assert.deepEqual(sortTasks(tasks).map((t) => t.id), ['c', 'b', 'a']);
});

test('les tâches en retard (date passée) arrivent en haut, avant toute échéance future', () => {
  const tasks = [
    { id: 'future', due: '2027-03-01', createdAt: '2026-01-01T00:00:00Z' },
    { id: 'overdue', due: '2025-12-24', createdAt: '2026-01-01T00:00:00Z' },
    { id: 'today', due: '2026-12-01', createdAt: '2026-01-01T00:00:00Z' },
  ];
  assert.deepEqual(sortTasks(tasks).map((t) => t.id), ['overdue', 'today', 'future']);
});

test('les tâches sans échéance restent en bas, dans l\'ordre de création', () => {
  const tasks = [
    { id: 'nodue-2', due: null, createdAt: '2026-02-01T00:00:00Z' },
    { id: 'due', due: '2026-12-05', createdAt: '2026-03-01T00:00:00Z' },
    { id: 'nodue-1', due: null, createdAt: '2026-01-01T00:00:00Z' },
  ];
  assert.deepEqual(sortTasks(tasks).map((t) => t.id), ['due', 'nodue-1', 'nodue-2']);
});

test('égalité d\'échéance : ordre de création (tri stable)', () => {
  const tasks = [
    { id: 'second', due: '2026-12-01', createdAt: '2026-02-01T00:00:00Z' },
    { id: 'first', due: '2026-12-01', createdAt: '2026-01-01T00:00:00Z' },
  ];
  assert.deepEqual(sortTasks(tasks).map((t) => t.id), ['first', 'second']);
  assert.ok(compareTasks(tasks[0], tasks[1]) > 0);
});

test('sortTasks ne modifie pas le tableau d\'entrée', () => {
  const tasks = [
    { id: 'b', due: '2027-01-01', createdAt: '' },
    { id: 'a', due: '2026-01-01', createdAt: '' },
  ];
  const copy = [...tasks];
  sortTasks(tasks);
  assert.deepEqual(tasks.map((t) => t.id), copy.map((t) => t.id));
});

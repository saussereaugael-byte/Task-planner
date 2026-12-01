export const BOARDS = [
  { id: 'maison', label: 'Maisons', emoji: '🏠', color: '#f59e0b' },
  { id: 'enfants', label: 'Enfants', emoji: '🧒', color: '#38bdf8' },
  { id: 'voyage', label: 'Voyage', emoji: '✈️', color: '#a78bfa' },
  { id: 'professionnel', label: 'Professionnel', emoji: '💼', color: '#34d399' },
];

export const COLUMNS = [
  { id: 'todo', label: 'À faire' },
  { id: 'doing', label: 'En cours' },
  { id: 'waiting', label: 'En attente' },
  { id: 'done', label: 'Terminé' },
];

export const DEFAULT_BOARD = 'maison';

export const boardById = (id) => BOARDS.find((b) => b.id === id);
export const columnById = (id) => COLUMNS.find((c) => c.id === id);

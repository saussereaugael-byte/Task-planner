// Ordre d'affichage des tâches : les plus prioritaires en haut.
// Priorité = échéance la plus proche, en comparant la date complète au format
// ISO AAAA-MM-JJ (l'année est prise en compte) : les tâches en retard arrivent
// donc en premier. Les tâches sans échéance restent en bas, ordre de création.
export function compareTasks(a, b) {
  const da = a.due || '';
  const db = b.due || '';
  if (da && db) {
    if (da !== db) return da < db ? -1 : 1;
  } else if (da) {
    return -1;
  } else if (db) {
    return 1;
  }
  const ca = a.createdAt || '';
  const cb = b.createdAt || '';
  if (ca !== cb) return ca < cb ? -1 : 1;
  return 0;
}

export function sortTasks(tasks) {
  return [...tasks].sort(compareTasks);
}

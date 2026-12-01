/* Mode local (sans serveur) : émule l'API REST en localStorage.
   Utilise le moteur embarqué window.TPEngine (build standalone) ou, en mode HTTP
   avec serveur, ce fichier n'est pas appelé (MODE === 'server'). */
(function () {
  const KEY = 'tp-local-db';

  function defaultDb() {
    return {
      tasks: [],
      suggestions: {},
      settings: { enfants: ['Armand'], defaultBoard: 'maison' },
      meta: { lastSync: null },
    };
  }

  function load() {
    try {
      return JSON.parse(localStorage.getItem(KEY)) || defaultDb();
    } catch {
      return defaultDb();
    }
  }

  function save(db) {
    localStorage.setItem(KEY, JSON.stringify(db));
  }

  function uid() {
    return crypto.randomUUID ? crypto.randomUUID() : `id-${Math.random().toString(36).slice(2)}`;
  }

  function httpish(status, message) {
    const e = new Error(message);
    e.status = status;
    return e;
  }

  function connectors() {
    return [
      { id: 'calendar-sim', type: 'calendar', label: 'Calendrier (démonstration embarquée)', provider: 'simulation', status: 'active' },
      { id: 'mail-sim', type: 'mail', label: 'Boîte mail (démonstration embarquée)', provider: 'simulation', status: 'active' },
      { id: 'google-calendar', type: 'calendar', label: 'Google Calendar', provider: 'google', status: 'not-configured', hint: 'mode local : la connexion Google nécessite le serveur (npm start)' },
      { id: 'gmail', type: 'mail', label: 'Gmail', provider: 'google', status: 'not-configured', hint: 'mode local : la connexion Gmail nécessite le serveur (npm start)' },
      { id: 'outlook-calendar', type: 'calendar', label: 'Outlook Calendar', provider: 'microsoft', status: 'not-configured', hint: 'mode local : la connexion Outlook nécessite le serveur (npm start)' },
      { id: 'outlook-mail', type: 'mail', label: 'Outlook Mail', provider: 'microsoft', status: 'not-configured', hint: 'mode local : la connexion Outlook Mail nécessite le serveur (npm start)' },
    ];
  }

  async function handle(path, options = {}) {
    const method = options.method || 'GET';
    const body = options.body ? JSON.parse(options.body) : {};
    const db = load();
    const me = { id: 'local', name: localStorage.getItem('tp-device-name') || 'Cet appareil', network: 'local' };

    if (path === '/api/health') return { ok: true };

    if (path === '/api/state') {
      return {
        boards: window.TPEngine.BOARDS,
        columns: window.TPEngine.COLUMNS,
        tasks: window.TPEngine.sortTasks(db.tasks),
        suggestions: Object.values(db.suggestions).filter((s) => s.status === 'pending'),
        settings: db.settings,
        connectors: connectors(),
        me,
        devices: [me],
        lastSync: db.meta.lastSync,
      };
    }

    if (path === '/api/sync' && method === 'POST') {
      const now = new Date();
      const events = window.TPEngine.simulatedEvents(now);
      const messages = window.TPEngine.simulatedMessages(now);
      const list = window.TPEngine.buildSuggestions({ now, events, messages, settings: db.settings });
      let added = 0;
      for (const s of list) {
        const existing = db.suggestions[s.key];
        if (existing && existing.status !== 'pending') continue;
        if (!existing) added += 1;
        db.suggestions[s.key] = { ...s, status: 'pending' };
      }
      db.meta.lastSync = new Date().toISOString();
      save(db);
      return {
        added,
        pending: Object.values(db.suggestions).filter((s) => s.status === 'pending').length,
        lastSync: db.meta.lastSync,
        connectors: connectors(),
      };
    }

    if (path === '/api/tasks' && method === 'POST') {
      const title = String(body.title || '').trim();
      if (!title) throw httpish(400, 'Le titre est obligatoire');
      const personal = window.TPEngine.isPersonal(`${title} ${body.note || ''}`);
      const t = {
        id: uid(),
        title,
        note: body.note || '',
        board: body.board || db.settings.defaultBoard || 'maison',
        column: body.column || 'todo',
        due: body.due || null,
        source: 'manuel',
        personal,
        shared: personal ? false : Boolean(body.shared),
        ownerId: 'local',
        network: 'local',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      db.tasks.push(t);
      save(db);
      return t;
    }

    const taskMatch = path.match(/^\/api\/tasks\/([\w-]+)$/);
    if (taskMatch && method === 'PATCH') {
      const t = db.tasks.find((x) => x.id === taskMatch[1]);
      if (!t) throw httpish(404, 'Tâche introuvable');
      Object.assign(t, {
        ...(body.title !== undefined ? { title: String(body.title).trim() } : {}),
        ...(body.note !== undefined ? { note: String(body.note) } : {}),
        ...(body.board !== undefined ? { board: body.board } : {}),
        ...(body.column !== undefined ? { column: body.column } : {}),
        ...(body.due !== undefined ? { due: body.due || null } : {}),
        ...(body.shared !== undefined ? { shared: Boolean(body.shared) } : {}),
        updatedAt: new Date().toISOString(),
      });
      if (!t.title) throw httpish(400, 'Le titre est obligatoire');
      t.personal = window.TPEngine.isPersonal(`${t.title} ${t.note || ''}`);
      if (t.personal) t.shared = false;
      save(db);
      return t;
    }
    if (taskMatch && method === 'DELETE') {
      const i = db.tasks.findIndex((x) => x.id === taskMatch[1]);
      if (i === -1) throw httpish(404, 'Tâche introuvable');
      const [removed] = db.tasks.splice(i, 1);
      save(db);
      return removed;
    }

    const acceptMatch = path.match(/^\/api\/suggestions\/(.+)\/accept$/);
    if (acceptMatch && method === 'POST') {
      const key = decodeURIComponent(acceptMatch[1]);
      const s = db.suggestions[key];
      if (!s) throw httpish(404, 'Suggestion introuvable');
      if (s.status === 'accepted') return { suggestion: s, task: null };
      const personal = window.TPEngine.isPersonal(`${s.title} ${s.note || ''}`);
      const t = {
        id: uid(),
        title: s.title,
        note: s.note || '',
        board: body.board || s.board,
        column: body.column || 'todo',
        due: s.due || null,
        source: s.source,
        personal,
        shared: personal ? false : (body.shared !== undefined ? Boolean(body.shared) : true),
        ownerId: 'local',
        network: 'local',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      db.tasks.push(t);
      s.status = 'accepted';
      s.taskId = t.id;
      save(db);
      return { suggestion: s, task: t };
    }

    const dismissMatch = path.match(/^\/api\/suggestions\/(.+)\/dismiss$/);
    if (dismissMatch && method === 'POST') {
      const key = decodeURIComponent(dismissMatch[1]);
      const s = db.suggestions[key];
      if (!s) throw httpish(404, 'Suggestion introuvable');
      s.status = 'dismissed';
      save(db);
      return s;
    }

    if (path === '/api/settings' && method === 'PATCH') {
      if (body.enfants !== undefined) {
        db.settings.enfants = typeof body.enfants === 'string'
          ? body.enfants.split(',').map((s) => s.trim()).filter(Boolean)
          : body.enfants;
      }
      if (body.defaultBoard !== undefined) db.settings.defaultBoard = body.defaultBoard;
      save(db);
      return db.settings;
    }

    if (path === '/api/me' && method === 'PATCH') {
      if (body.name) localStorage.setItem('tp-device-name', String(body.name));
      return { ...me, name: body.name || me.name };
    }

    if (path.startsWith('/api/connectors/google') || path.startsWith('/api/connectors/microsoft')) {
      throw httpish(503, 'Mode local : la connexion Google/Outlook (Calendar + Mail) nécessite le serveur (npm start dans Termux)');
    }

    throw httpish(404, 'Route inconnue en mode local');
  }

  window.LocalMode = { handle };
})();

const state = {
  boards: [],
  columns: [],
  tasks: [],
  suggestions: [],
  settings: {},
  connectors: [],
  lastSync: null,
  activeBoard: localStorage.getItem('tp-board') || 'maison',
};

const $ = (sel) => document.querySelector(sel);

const deviceId = (() => {
  let id = localStorage.getItem('tp-device-id');
  if (!id) {
    id = (crypto.randomUUID ? crypto.randomUUID() : `dev-${Math.random().toString(36).slice(2)}`);
    localStorage.setItem('tp-device-id', id);
  }
  return id;
})();
let networkName = localStorage.getItem('tp-network') || '';

function callerHeaders() {
  return {
    'Content-Type': 'application/json',
    'x-device-id': deviceId,
    'x-device-name': localStorage.getItem('tp-device-name') || '',
    ...(networkName ? { 'x-network': networkName } : {}),
  };
}

let MODE = 'server';

async function api(path, options = {}) {
  if (MODE === 'local') return window.LocalMode.handle(path, options);
  const res = await fetch(path, {
    ...options,
    headers: { ...callerHeaders(), ...(options.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Erreur ${res.status}`);
  return body;
}

let sseTimer = null;
function connectEvents() {
  const q = `device=${encodeURIComponent(deviceId)}${networkName ? `&network=${encodeURIComponent(networkName)}` : ''}`;
  const es = new EventSource(`/api/events?${q}`);
  es.addEventListener('update', () => {
    if (document.querySelector('.modal-backdrop') || state.dragging) return;
    clearTimeout(sseTimer);
    sseTimer = setTimeout(() => refresh().catch(() => {}), 250);
  });
}

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), 2200);
}

function fmtDue(due) {
  if (!due) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(due + 'T00:00:00');
  const diff = Math.round((d - today) / 86400000);
  const label = d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  if (diff < 0) return { label: `${label} · en retard`, cls: 'overdue' };
  if (diff === 0) return { label: `aujourd'hui`, cls: 'due' };
  if (diff === 1) return { label: 'demain', cls: 'due' };
  if (diff <= 7) return { label: `dans ${diff} j`, cls: 'due' };
  return { label, cls: '' };
}

const SOURCE_LABEL = {
  calendrier: '📅 calendrier',
  mail: '✉️ mail',
  sci: '🏢 SCI',
  impots: '🧾 impôts',
  voyage: '✈️ voyage',
  manuel: '',
};

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function boardById(id) {
  return state.boards.find((b) => b.id === id);
}

function renderTabs() {
  const nav = $('#board-tabs');
  nav.innerHTML = state.boards.map((b) => {
    const count = state.tasks.filter((t) => t.board === b.id && t.column !== 'done').length;
    return `<button class="board-tab ${state.activeBoard === b.id ? 'active' : ''}"
      style="--tab-color:${b.color}" data-board="${b.id}">
      <span>${b.emoji}</span><span>${esc(b.label)}</span><span class="count">${count}</span>
    </button>`;
  }).join('');
  nav.querySelectorAll('.board-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeBoard = btn.dataset.board;
      localStorage.setItem('tp-board', state.activeBoard);
      render();
    });
  });
}

const PERSONAL_RE = /\bsci\b|soci[eé]t[eé] civile immobili[eè]re|imp[oô]t sur les soci[eé]t[eé]s|2065|2072/i;

function isPersonalText(s) {
  return PERSONAL_RE.test(s || '');
}

function cardHtml(t) {
  const board = boardById(t.board);
  const due = fmtDue(t.due);
  const src = SOURCE_LABEL[t.source] || '';
  return `<div class="card" data-id="${t.id}" style="border-left-color:${board ? board.color : '#6366f1'}">
    <div class="title">${esc(t.title)}</div>
    ${t.note ? `<div class="note">${esc(t.note)}</div>` : ''}
    <div class="meta">
      ${t.personal ? '<span class="chip perso" title="Tâche perso (ex : SCI) : visible uniquement sur cet appareil">🔒 perso</span>' : (t.shared ? '<span class="chip shared" title="Tâche partagée avec les appareils du même réseau VPN/WiFi">👫 partagée</span>' : '')}
      ${due ? `<span class="chip due ${due.cls}">${due.label}</span>` : ''}
      ${src ? `<span class="chip src-${esc(t.source)}">${src}</span>` : ''}
    </div>
    <div class="row">
      <button class="mini-btn" data-act="left" title="Colonne précédente">◀</button>
      <button class="mini-btn" data-act="right" title="Colonne suivante">▶</button>
      <button class="mini-btn" data-act="edit" title="Modifier">✎</button>
      <button class="mini-btn" data-act="del" title="Supprimer">🗑</button>
    </div>
  </div>`;
}

function renderKanban() {
  const main = $('#kanban');
  const board = boardById(state.activeBoard);
  main.innerHTML = state.columns.map((col) => {
    const tasks = state.tasks.filter((t) => t.board === state.activeBoard && t.column === col.id);
    return `<section class="column" data-column="${col.id}">
      <div class="column-head"><span>${esc(col.label)}</span><span class="count">${tasks.length}</span></div>
      <div class="column-body" data-column="${col.id}">
        ${tasks.map(cardHtml).join('')}
      </div>
    </section>`;
  }).join('');
  main.querySelectorAll('.card').forEach(bindCard);
  const net = $('#net-info');
  if (net && state.me) {
    const others = (state.devices || []).filter((d) => d.id !== deviceId).length;
    net.textContent = `🌐 ${state.me.network} · 👥 ${others + 1} appareil(s)`;
    net.title = `Réseau VPN/WiFi : ${state.me.network}\nAppareils : ${(state.devices || []).map((d) => d.name).join(', ')}`;
  }
  main.querySelectorAll('.column-body').forEach((body) => {
    body.addEventListener('dragover', (e) => e.preventDefault());
  });
  if (board) document.title = `Task Planner — ${board.label}`;
}

function renderBadge() {
  const badge = $('#badge-suggestions');
  const n = state.suggestions.length;
  badge.textContent = n;
  badge.classList.toggle('hidden', n === 0);
}

function render() {
  renderTabs();
  renderKanban();
  renderBadge();
  renderSuggestions();
}

async function refresh() {
  const data = await api('/api/state');
  Object.assign(state, data);
  render();
}

function bindCard(card) {
  card.addEventListener('click', (e) => {
    const act = e.target.dataset.act;
    if (!act) return;
    e.stopPropagation();
    const id = card.dataset.id;
    const task = state.tasks.find((t) => t.id === id);
    if (!task) return;
    if (act === 'del') return removeTask(task);
    if (act === 'edit') return openTaskModal(task);
    if (act === 'left' || act === 'right') return moveTask(task, act);
  });
  bindDrag(card);
}

async function moveTask(task, dir) {
  const idx = state.columns.findIndex((c) => c.id === task.column);
  const next = state.columns[Math.min(state.columns.length - 1, Math.max(0, idx + (dir === 'right' ? 1 : -1)))];
  if (next.id === task.column) return;
  await api(`/api/tasks/${task.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ column: next.id }),
  });
  await refresh();
}

async function removeTask(task) {
  if (!confirm(`Supprimer « ${task.title} » ?`)) return;
  await api(`/api/tasks/${task.id}`, { method: 'DELETE' });
  await refresh();
  toast('Tâche supprimée');
}

function bindDrag(card) {
  let startX = 0;
  let startY = 0;
  let dragging = false;
  let targetBody = null;

  card.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.mini-btn')) return;
    startX = e.clientX;
    startY = e.clientY;
    dragging = false;
    state.dragging = true;
    card.setPointerCapture(e.pointerId);
  });

  card.addEventListener('pointermove', (e) => {
    if (!card.hasPointerCapture(e.pointerId)) return;
    if (!dragging && Math.hypot(e.clientX - startX, e.clientY - startY) > 12) {
      dragging = true;
      card.classList.add('dragging');
    }
    if (!dragging) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const body = el && el.closest('.column-body');
    if (targetBody && targetBody !== body) targetBody.querySelector('.drop-hint')?.remove();
    targetBody = body;
    if (body) {
      let hint = body.querySelector('.drop-hint');
      if (!hint) {
        hint = document.createElement('div');
        hint.className = 'drop-hint';
        body.appendChild(hint);
      }
    }
  });

  card.addEventListener('pointerup', async (e) => {
    if (!dragging) return;
    card.classList.remove('dragging');
    state.dragging = false;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const body = el && el.closest('.column-body');
    targetBody?.querySelector('.drop-hint')?.remove();
    targetBody = null;
    if (body && body.dataset.column) {
      const column = body.dataset.column;
      const task = state.tasks.find((t) => t.id === card.dataset.id);
      if (task && task.column !== column) {
        await api(`/api/tasks/${task.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ column }),
        });
        await refresh();
      }
    }
  });

  card.addEventListener('pointercancel', () => {
    card.classList.remove('dragging');
    state.dragging = false;
    targetBody?.querySelector('.drop-hint')?.remove();
  });
}

function openModal(html) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="modal-backdrop"><div class="modal">${html}</div></div>`;
  root.querySelector('.modal-backdrop').addEventListener('click', (e) => {
    if (e.target.classList.contains('modal-backdrop')) closeModal();
  });
  return root.querySelector('.modal');
}

function closeModal() {
  $('#modal-root').innerHTML = '';
}

function openTaskModal(task = null) {
  const isEdit = Boolean(task);
  const modal = openModal(`
    <h2>${isEdit ? 'Modifier la tâche' : 'Nouvelle tâche'}</h2>
    <div class="field"><label>Titre</label>
      <input id="f-title" value="${esc(task?.title || '')}" placeholder="Ex : Rdv dentiste Armand"></div>
    <div class="field"><label>Note</label>
      <textarea id="f-note" placeholder="Détails…">${esc(task?.note || '')}</textarea></div>
    <div class="field"><label>Échéance</label>
      <input id="f-due" type="date" value="${esc(task?.due || '')}"></div>
    <div class="field"><label>Fenêtre</label>
      <select id="f-board">
        ${state.boards.map((b) => `<option value="${b.id}" ${task && task.board === b.id || (!task && b.id === state.activeBoard) ? 'selected' : ''}>${b.emoji} ${esc(b.label)}</option>`).join('')}
      </select></div>
    <div class="field"><label class="check">
      <input type="checkbox" id="f-shared" ${task?.shared ? 'checked' : ''}>
      👫 Partager avec le couple (visible par les appareils sur le même réseau VPN/WiFi)
    </label></div>
    <div class="row">
      <button class="btn btn-ghost" id="f-cancel">Annuler</button>
      <button class="btn btn-primary" id="f-save">${isEdit ? 'Enregistrer' : 'Ajouter'}</button>
    </div>
  `);
  modal.querySelector('#f-cancel').addEventListener('click', closeModal);
  const syncSharedBox = () => {
    const txt = `${modal.querySelector('#f-title').value} ${modal.querySelector('#f-note').value}`;
    if (isPersonalText(txt)) modal.querySelector('#f-shared').checked = false;
  };
  modal.querySelector('#f-title').addEventListener('input', syncSharedBox);
  modal.querySelector('#f-note').addEventListener('input', syncSharedBox);
  modal.querySelector('#f-save').addEventListener('click', async () => {
    const payload = {
      title: modal.querySelector('#f-title').value,
      note: modal.querySelector('#f-note').value,
      due: modal.querySelector('#f-due').value || null,
      board: modal.querySelector('#f-board').value,
      shared: modal.querySelector('#f-shared').checked,
    };
    if (isPersonalText(`${payload.title} ${payload.note}`)) payload.shared = false;
    try {
      if (isEdit) {
        await api(`/api/tasks/${task.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      } else {
        await api('/api/tasks', { method: 'POST', body: JSON.stringify(payload) });
      }
      closeModal();
      await refresh();
      toast(isEdit ? 'Tâche mise à jour' : 'Tâche ajoutée');
    } catch (err) {
      alert(err.message);
    }
  });
}

const PROVIDERS = {
  google: { label: 'Google', scopes: 'calendar.readonly + gmail.readonly', title: 'Google Calendar &amp; Gmail' },
  microsoft: { label: 'Outlook', scopes: 'Calendars.Read + Mail.Read', title: 'Outlook Calendar &amp; Outlook Mail' },
};

function providerStatusText(provider) {
  const c = (state.connectors || []).find((x) => x.provider === provider);
  if (!c) return '';
  if (c.status === 'authorized') return `✅ Connecté (${PROVIDERS[provider].scopes})`;
  if (c.status === 'awaiting-auth') return '⏳ Client OAuth configuré — autorisation en attente';
  return `⚠️ Non configuré : définis les identifiants ${provider === 'google' ? 'GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET' : 'MICROSOFT_CLIENT_ID / MICROSOFT_CLIENT_SECRET'} (voir README)`;
}

function providerBlock(provider) {
  const p = PROVIDERS[provider];
  return `
    <div class="field">
      <label>${p.title} (lecture seule)</label>
      <div id="${provider}-status" style="font-size:0.8rem;color:var(--muted);margin-bottom:6px">${providerStatusText(provider)}</div>
      <div class="row" style="margin-bottom:6px">
        <button class="btn btn-ghost" id="btn-${provider}-auth">🔗 Autoriser ${p.label} sur cet appareil</button>
      </div>
      <div class="row">
        <input id="${provider}-code" placeholder="ou coller ici le ?code=… (autre appareil)" style="flex:1;background:var(--panel-2);border:1px solid var(--border);color:var(--text);border-radius:10px;padding:8px;font-size:0.8rem">
        <button class="btn btn-primary" id="btn-${provider}-code">Enregistrer</button>
      </div>
      <small style="color:var(--muted)">L'URL d'autorisation doit être ouverte dans le navigateur du même appareil que le serveur (callback 127.0.0.1). Sinon, colle le code.</small>
    </div>`;
}

function mistralBlock() {
  const c = (state.connectors || []).find((x) => x.provider === 'mistral');
  const status = c && c.status === 'authorized' ? '\u2705 Connect\u00e9' : '\u26a0\ufe0f Non configur\u00e9';
  return `
    <div class="field">
      <label>Google Calendar (connecteur Mistral) — clé API Mistral</label>
      <div id="mistral-status" style="font-size:0.8rem;color:var(--muted);margin-bottom:6px">${status}</div>
      <div class="row">
        <input id="mistral-key" type="password" placeholder="MISTRAL_API_KEY…" style="flex:1;background:var(--panel-2);border:1px solid var(--border);color:var(--text);border-radius:10px;padding:8px;font-size:0.8rem">
        <button class="btn btn-primary" id="btn-mistral-key">Enregistrer</button>
      </div>
      <small style="color:var(--muted)">Clé API Mistral (console.mistral.ai → API keys). Stockée uniquement sur le serveur (fichier 0600), utilisée si aucun MISTRAL_API_KEY n'est défini dans .env.</small>
    </div>`;
}

function openSettingsModal() {
  const s = state.settings;
  const modal = openModal(`
    <h2>⚙️ Réglages</h2>
    <div class="field"><label>Nom de cet appareil (vu par les autres sur le même réseau)</label>
      <input id="s-devname" value="${esc(localStorage.getItem('tp-device-name') || '')}" placeholder="Téléphone de Gaël"></div>
    <div class="field"><label>Nom du réseau partagé VPN/WiFi (laisser vide pour détection auto par sous-réseau IP)</label>
      <input id="s-network" value="${esc(networkName)}" placeholder="ex : VPN-Maison ou WiFi-Box"></div>
    <div class="field"><label>Prénoms des enfants (séparés par des virgules — ex : Armand)</label>
      <input id="s-kids" value="${esc((s.enfants || []).join(', '))}" placeholder="Armand, Léa"></div>
    <div class="row">
      <button class="btn btn-ghost" id="s-cancel">Annuler</button>
      <button class="btn btn-primary" id="s-save">Enregistrer</button>
    </div>
    ${providerBlock('google')}
    ${providerBlock('microsoft')}
    ${mistralBlock()}
    <ul class="connectors">
      <strong>Appareils sur ce réseau (${esc(state.me?.network || '')})</strong>
      ${(state.devices || []).map((d) => `<li>${d.id === deviceId ? '📱' : '👤'} ${esc(d.name)} ${d.id === deviceId ? '(vous)' : ''}</li>`).join('') || '<li>vous seul pour le moment</li>'}
    </ul>
    <ul class="connectors">
      <strong>Connecteurs</strong>
      ${state.connectors.map((c) => `<li>${esc(c.label)} — <span class="status-${esc(c.status)}">${c.status === 'active' ? 'connecté' : 'non configuré'}</span>${c.hint ? `<br><small>${esc(c.hint)}</small>` : ''}</li>`).join('')}
    </ul>
    ${state.lastSync ? `<p style="color:var(--muted);font-size:0.75rem">Dernière synchronisation : ${new Date(state.lastSync).toLocaleString('fr-FR')}</p>` : ''}
  `);
  modal.querySelector('#s-cancel').addEventListener('click', closeModal);
  for (const provider of Object.keys(PROVIDERS)) {
    modal.querySelector(`#btn-${provider}-auth`).addEventListener('click', async () => {
      try {
        const r = await api(`/api/connectors/${provider}/auth`);
        window.open(r.url, '_blank');
        toast(`Autorise ${PROVIDERS[provider].label} dans l’onglet ouvert, puis reviens ici et fais 🔄`);
      } catch (err) {
        alert(err.message);
      }
    });
    modal.querySelector(`#btn-${provider}-code`).addEventListener('click', async () => {
      const code = modal.querySelector(`#${provider}-code`).value.trim();
      try {
        await api(`/api/connectors/${provider}/code`, { method: 'POST', body: JSON.stringify({ code }) });
        toast(`✅ ${PROVIDERS[provider].label} connecté`);
        closeModal();
        await refresh();
        await syncNow();
      } catch (err) {
        alert(err.message);
      }
    });
  }
  modal.querySelector('#btn-mistral-key').addEventListener('click', async () => {
    const key = modal.querySelector('#mistral-key').value.trim();
    try {
      await api('/api/connectors/mistral/key', { method: 'PUT', body: JSON.stringify({ key }) });
      toast('✅ Clé API Mistral enregistrée — connecteur connecté');
      closeModal();
      await refresh();
      await syncNow();
    } catch (err) {
      alert(err.message);
    }
  });
  modal.querySelector('#s-save').addEventListener('click', async () => {
    const devName = modal.querySelector('#s-devname').value.trim();
    networkName = modal.querySelector('#s-network').value.trim();
    localStorage.setItem('tp-device-name', devName);
    localStorage.setItem('tp-network', networkName);
    await api('/api/me', { method: 'PATCH', body: JSON.stringify({ name: devName }) });
    await api('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify({
        enfants: modal.querySelector('#s-kids').value,
      }),
    });
    closeModal();
    await refresh();
    await syncNow();
    toast('Réglages enregistrés');
  });
}

function renderSuggestions() {
  const list = $('#suggestions-list');
  if (!state.suggestions.length) {
    list.innerHTML = '<p style="color:var(--muted);font-size:0.85rem">Aucune suggestion pour le moment. Lancez une synchronisation 🔄</p>';
    return;
  }
  list.innerHTML = state.suggestions.map((s) => {
    const due = fmtDue(s.due);
    return `<div class="suggestion" data-key="${esc(s.key)}">
      <div class="title">${esc(s.title)}</div>
      ${s.note ? `<div class="note">${esc(s.note)}</div>` : ''}
      <div class="meta">
        <span class="chip src-${esc(s.source)}">${SOURCE_LABEL[s.source] || esc(s.source)}</span>
        ${s.personal ? '<span class="chip perso">🔒 perso</span>' : ''}
        ${due ? `<span class="chip due ${due.cls}">${due.label}</span>` : ''}
        <select class="s-board">
          ${state.boards.map((b) => `<option value="${b.id}" ${b.id === s.board ? 'selected' : ''}>${b.emoji} ${esc(b.label)}</option>`).join('')}
        </select>
        <label class="check" style="font-size:0.75rem;color:var(--muted)">
          <input type="checkbox" class="s-shared" ${s.personal ? '' : 'checked'}> 👫 partagée
        </label>
      </div>
      <div class="row">
        <button class="btn btn-primary" data-act="accept">Ajouter</button>
        <button class="btn btn-ghost" data-act="dismiss">Ignorer</button>
      </div>
    </div>`;
  }).join('');
  list.querySelectorAll('.suggestion').forEach((el) => {
    el.querySelector('[data-act="accept"]').addEventListener('click', async () => {
      const board = el.querySelector('.s-board').value;
      const shared = el.querySelector('.s-shared').checked;
      await api(`/api/suggestions/${encodeURIComponent(el.dataset.key)}/accept`, {
        method: 'POST',
        body: JSON.stringify({ board, shared }),
      });
      await refresh();
      toast('Suggestion ajoutée au tableau');
    });
    el.querySelector('[data-act="dismiss"]').addEventListener('click', async () => {
      await api(`/api/suggestions/${encodeURIComponent(el.dataset.key)}/dismiss`, { method: 'POST' });
      await refresh();
    });
  });
}

async function syncNow() {
  const btn = $('#btn-sync');
  btn.disabled = true;
  try {
    const res = await api('/api/sync', { method: 'POST', body: '{}' });
    await refresh();
    if (res.warnings && res.warnings.length) {
      toast(`⚠️ ${res.warnings.join(' · ')} — repli sur les données de démonstration`);
    } else {
      const src = res.sources ? ` (${res.sources.calendar} / ${res.sources.mail})` : '';
      toast(res.added > 0 ? `${res.added} nouvelle(s) suggestion(s)${src}` : `Déjà à jour${src}`);
    }
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
  }
}

$('#btn-sync').addEventListener('click', syncNow);
$('#btn-settings').addEventListener('click', openSettingsModal);
$('#fab').addEventListener('click', () => openTaskModal());
$('#btn-suggestions').addEventListener('click', () => $('#drawer').classList.remove('hidden'));
$('#btn-close-drawer').addEventListener('click', () => $('#drawer').classList.add('hidden'));

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

async function boot() {
  try {
    const r = await fetch('/api/health', { signal: AbortSignal.timeout(1500) });
    MODE = r.ok ? 'server' : 'local';
  } catch {
    MODE = 'local';
  }
  await refresh();
  if (MODE === 'server') {
    connectEvents();
  } else {
    toast('Mode local sans serveur : données sur cet appareil (pas de partage 👫 ni Google)');
  }
}

boot().catch((err) => toast(err.message));

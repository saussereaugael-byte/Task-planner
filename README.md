# Task-planner

Application permettant d'organiser ses tâches. Elles consolident mes informations, rendez-vous issus des mails, du calendrier, des notes de l'utilisateur, dans un planification de tâches Kanban.

Application **mobile** (PWA installable sur Android/iOS, utilisable hors-ligne) composée de :

- **4 fenêtres Kanban** : 🏠 **Maisons**, 🧒 **Enfants**, ✈️ **Voyage**, 💼 **Professionnel**, chacune avec 4 colonnes (*À faire → En cours → En attente → Terminé*), glisser-déposer tactile des cartes.
- **Saisie manuelle** des tâches (titre, note, échéance, fenêtre).
- **Connecteur calendrier** : les rendez-vous à venir deviennent des tâches suggérées (ex : *Rdv Dentiste Armand* → fenêtre **Enfants** grâce à la liste des prénoms des enfants).
- **Connecteur mail** : les mails contenant une action (« merci de… », « avant le… », « urgent », « deadline »…) proposent des tâches avec échéance extraite, et la détection d'un **voyage à venir** (vol/hôtel confirmé dans un mail) génère des tâches voyage : réservation de repas, d'activités, check-in, valise, passeport/visa, billets.
- **Suggestions 💡 = connecteurs uniquement** : le panneau de suggestions ne contient que des insights réellement récupérés (événements du calendrier, mails actionnables, voyage détecté dans un mail). L'application n'invente aucune suggestion (pas de tâches générées de toutes pièces).
- **Classement automatique** des tâches dans les 4 fenêtres par règles de mots-clés + prénoms des enfants.

## Démarrage

```bash
npm start          # http://127.0.0.1:4173  (aucune dépendance à installer)
npm run build      # génère standalone/task-planner.html (mode 100 % sans serveur, voir ci-dessous)
npm test           # tests unitaires + API (node --test)
```

Ouvrir http://127.0.0.1:4173 sur téléphone (même réseau) ou dans le navigateur, puis « Ajouter à l'écran d'accueil » pour installer la PWA. Le serveur écoute par défaut sur `127.0.0.1` uniquement (`HOST`/`PORT` configurables).

## Mode 100 % sans serveur (fichier unique)

```bash
npm run build      # produit standalone/task-planner.html (≈ 54 Ko, autonome)
```

Transférer ce fichier sur le téléphone (téléchargement, cloud, mail…) et **l'ouvrir dans Chrome** : l'appli fonctionne immédiatement, sans Termux ni serveur. Le moteur de suggestions (connecteurs de démonstration embarqués : calendrier + mails, dont détection de voyage) tourne dans le navigateur, et les tâches/suggestions sont enregistrées dans le `localStorage` de l'appareil.

- ✅ 4 fenêtres Kanban, saisie/déplacement des tâches, suggestions 💡 (démo), classement automatique
- ❌ pas de partage 👫 entre deux téléphones, pas de SSE temps réel, pas de vrais connecteurs Google Calendar/Gmail (ils nécessitent le serveur, à cause d'OAuth) — ces fonctions affichent un message explicatif en mode local
- Le fichier est aussi servi tel quel par le serveur (`/standalone/task-planner.html`) et commité dans le dépôt ; il est régénéré par `npm run build`

## Partage entre deux utilisateurs mobiles (couple) 👫

- Chaque appareil a une **identité persistante** (générée au premier lancement, nom personnalisable dans ⚙️ « Nom de cet appareil »).
- Une tâche créée avec la case **👫 Partager avec le couple** est marquée du symbole **👫 partagée** et devient visible/modifiable par tous les appareils **appartenant au même réseau VPN ou WiFi** au moment de la synchronisation.
- Le **réseau** d'un appareil est déterminé automatiquement (sous-réseau /24 de son IP : même WiFi LAN ou même plage VPN), ou explicitement via le champ « Nom du réseau partagé VPN/WiFi » dans ⚙️ (utile si le VPN attribue des plages différentes).
- **Synchronisation temps réel** : canal SSE (`GET /api/events`) — quand un utilisateur déplace/modifie/supprime une tâche (ou accepte une suggestion), les autres appareils du même réseau rafraîchissent leur Kanban instantanément. Les événements ne sont diffusés qu'aux appareils du même réseau.
- **Droits** : tâche privée → propriétaire uniquement ; tâche partagée → tous les appareils du même réseau peuvent la modifier (sinon `403`).
- Pour deux mobiles sur le même WiFi/VPN : lancer le serveur sur le réseau privé, ex. `HOST=0.0.0.0 PORT=4173 npm start` (à n'exposer que sur un réseau de confiance), puis ouvrir `http://<IP-du-serveur>:4173` sur chaque téléphone. En VPN, même principe via l'IP VPN du serveur.

## Connecteurs

| Connecteur | Statut par défaut | Activation réelle |
|---|---|---|
| Calendrier (démonstration) | actif | données d'exemple générées à chaque synchro |
| Mail (démonstration) | actif | idem |
| Google Calendar | voir ci-dessous | OAuth 2.0 réel (lecture seule) |
| Gmail | voir ci-dessous | OAuth 2.0 réel (lecture seule) |
| Outlook Calendar | voir ci-dessous | OAuth 2.0 Microsoft (lecture seule) |
| Outlook Mail | voir ci-dessous | OAuth 2.0 Microsoft (lecture seule) |
| Google Calendar (connecteur Mistral) | voir ci-dessous | clé API Mistral (`MISTRAL_API_KEY`) |
| Gmail (connecteur Mistral) | voir ci-dessous | idem — connecteur `gmail` connecté dans Studio |
| Outlook Mail (connecteur Mistral) | voir ci-dessous | idem — connecteur `outlook` connecté dans Studio |

Si au moins un connecteur réel (Google, Outlook et/ou Mistral) est autorisé, la synchro 🔄 agrège **tous** les fournisseurs autorisés (calendriers et/ou mails). Sinon, elle retombe sur les données de démonstration. `POST /api/sync` renvoie désormais `sources: {calendar, mail}` (ex : `google`, `microsoft`, `google+microsoft`, `simulation`) et `warnings` : si un fournisseur autorisé échoue (token expiré, API désactivée…), la synchro le signale explicitement et retombe sur la démonstration pour cette source — plus de repli silencieux.

Les connecteurs de démonstration injectent : *Rdv Dentiste Armand*, réunion client, contrôle technique, réunion de parents, rdv banque, un mail de confirmation de **vol Paris – Venise** (détecté comme voyage à venir), un mail de syndic et un devis client avec échéance.

Bouton **🔄** (ou `POST /api/sync`) : récupère les événements calendrier et les mails des connecteurs actifs, en extrait les suggestions (et rien d'autre), et les pousse dans la liste 💡. Une suggestion refusée ne réapparaît pas.

## Connecteurs Google réels (Calendar + Gmail, lecture seule)

1. **Google Cloud Console** (console.cloud.google.com) : créer un projet → activer **Google Calendar API** et **Gmail API** → « Écran de consentement OAuth » (mode **Test**, ajouter ton adresse Gmail comme utilisateur de test) → « Identifiants » → créer un client OAuth de type **Application web** → ajouter l'URI de redirection autorisée : `http://127.0.0.1:8787/callback`.
2. Copier `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET` dans un fichier `.env` à la racine (voir `.env.example`, déjà ignoré par git) ou en variables d'environnement, puis relancer `npm start`.
3. Dans l'app : ⚙️ → **« 🔗 Autoriser Google sur cet appareil »** → ouvrir l'URL dans le navigateur **du même appareil que le serveur** (le callback revient en loopback `127.0.0.1:8787`) → autoriser (scopes `calendar.readonly` + `gmail.readonly`) → l'app affiche « Google connecté ».
   - Si l'autorisation est faite depuis un **autre appareil**, colle le paramètre `?code=…` de l'URL affichée dans le champ prévu (échange via `POST /api/connectors/google/code`).
4. **🔄 Synchroniser** : les vrais événements Calendar et les vrais mails Gmail alimentent alors les suggestions (plus de données de démo : forcer avec `TP_USE_SIMULATED=1`).

Les tokens sont stockés dans `data/google-tokens.json` (permissions `0600`, ignoré par git, jamais journalisés). Routes : `GET /api/connectors/google/auth`, `POST /api/connectors/google/code`.

## Connecteurs Microsoft / Outlook réels (Calendar + Mail, lecture seule)

Pour un compte **Outlook.com / Hotmail / Office 365 / Exchange** (Microsoft Graph) :

1. **Portail Azure** (entra.microsoft.com → *Inscriptions d'applications* → *Nouvelle inscription*) : créer une application (type **Application web**) → ajouter l'URI de redirection `http://127.0.0.1:8788/callback` → créer un **secret client** → ajouter les permissions déléguées **API Microsoft Graph** `Calendars.Read` et `Mail.Read` (consentement admin non requis pour un compte personnel).
2. Copier l'**Application (client) ID** et le **secret client** dans `.env` : `MICROSOFT_CLIENT_ID` et `MICROSOFT_CLIENT_SECRET` (voir `.env.example`), puis relancer `npm start`.
3. Dans l'app : ⚙️ → **« 🔗 Autoriser Outlook sur cet appareil »** → ouvrir l'URL dans le navigateur **du même appareil que le serveur** (callback loopback `127.0.0.1:8788`) → se connecter avec le compte Microsoft → autoriser → l'app affiche « Outlook connecté ». Depuis un autre appareil, colle le `?code=…` dans le champ prévu (`POST /api/connectors/microsoft/code`).
4. **🔄 Synchroniser** : les vrais événements Outlook Calendar et les vrais mails Outlook alimentent les suggestions.

Les tokens sont stockés dans `data/microsoft-tokens.json` (permissions `0600`, ignoré par git). Routes : `GET /api/connectors/microsoft/auth`, `POST /api/connectors/microsoft/code`.

## Connecteur Mistral — Google Calendar via la gateway Mistral

Alternative sans OAuth local : l'app appelle le **connecteur `google_calendar` de Mistral** à travers la gateway des connecteurs (`POST https://api.mistral.ai/v1/connectors/google_calendar/tools/list_events/call`), authentifiée par une clé API Mistral.

1. **Console Mistral** (console.mistral.ai) : créer une **clé API** (section *API keys*) et connecter le connecteur **`google_calendar`** pour ce compte (Studio → Context → Connectors, puis l'onglet *Credentials* / flux OAuth du calendrier Google cible).
2. Saisir la clé **dans l'app** : ⚙️ → « Google Calendar (connecteur Mistral) — clé API Mistral » → champ + **Enregistrer** (route `PUT /api/connectors/mistral/key`). La clé est stockée uniquement sur le serveur dans `data/mistral-key.json` (permissions `0600`, ignoré par git). Alternative : `MISTRAL_API_KEY=...` dans `.env` (voir `.env.example`), prioritaire sur la clé saisie dans l'app ; `DELETE /api/connectors/mistral/key` pour la supprimer.
3. ⚙️ le panneau affiche alors **« Google Calendar (connecteur Mistral) — connecté »** et 🔃 la synchro agrège cette source (`sources.calendar` peut valoir `mistral`, ou `google+mistral`, etc.).

Variables optionnelles : `MISTRAL_API_BASE_URL` (défaut `https://api.mistral.ai`), `MISTRAL_CALENDAR_CONNECTOR` (défaut `google_calendar`), `MISTRAL_GMAIL_CONNECTOR` (défaut `gmail`), `MISTRAL_OUTLOOK_CONNECTOR` (défaut `outlook`). Aucune donnée d'identification Google n'est stockée localement par ce fournisseur : l'autorisation vit dans Mistral. Module : `src/connectors/mistral.js` — calendrier : `list_events` (lecture) et `create_event` (pousser une tâche) ; mail : `search_threads` (Gmail, `in:inbox newer_than:60d`) et `search_outlook` (Outlook, dossier `inbox`, 60 derniers jours) alimentent les suggestions 💡 au même titre que Gmail/Outlook en OAuth direct (`sources.mail` : `mistral-gmail+mistral-outlook`).

## API (JSON)

- `GET /api/state` — fenêtres, colonnes, tâches visibles par l'appareil (own + partagées du même réseau), suggestions, réglages, `me` + `devices` du réseau
- `POST /api/tasks` (body `{title, note?, board?, column?, due?, shared?}`) · `PATCH /api/tasks/:id` · `DELETE /api/tasks/:id`
- `GET /api/events` — flux SSE `update` (temps réel, filtré par réseau)
- `PATCH /api/me` — `{name}` (nom de l'appareil)
- `POST /api/sync` — synchronisation connecteurs + génération des suggestions (body optionnel `{device}` : appareil auquel attribuer la synchro, choisi dans ⚙️ « Synchroniser depuis… »)
- `POST /api/tasks/push-shared` — notifie le réseau (SSE) avec les tâches partagées visibles (« Envoyer les tâches partagées 👫 » dans ⚙️) ; réponse `{sent, taskIds, from}`
- `POST /api/suggestions/:key/accept` (body `{board?, shared?}`) · `POST /api/suggestions/:key/dismiss`
- `PATCH /api/settings` — `{enfants, defaultBoard}`
- `GET /api/connectors` · `GET /api/connectors/google/auth` · `POST /api/connectors/google/code {code}` · `GET /api/connectors/microsoft/auth` · `POST /api/connectors/microsoft/code {code}`

Toutes les routes API prennent l'en-tête `x-device-id` (identité appareil) et optionnellement `x-network` (nom du réseau VPN/WiFi ; sinon déduit du sous-réseau IP).

Persistance : `data/db.json` (créé automatiquement, ignoré par git).

## Architecture

```
src/
  server.js            serveur HTTP (API + fichiers statiques), zéro dépendance
  store.js             persistance JSON (tâches, suggestions, réglages)
  engine/
    boards.js          les 4 fenêtres + 4 colonnes Kanban
    classify.js        classement automatique d'un texte dans une fenêtre
    dates.js           utilitaires de dates (jours ouvrés, parsing de dates FR)
    calendar.js        événements calendrier → suggestions classées
    mail.js            mails actionnables → suggestions (avec échéance extraite)
    travel.js          détection de voyage à venir + tâches (repas, activités, check-in…)
    suggestions.js     orchestrateur (dédup par clé, fenêtre temporelle)
  connectors/
    index.js           registre des connecteurs + statut + agrégation multi-fournisseurs
    simulated.js       fournisseurs de démonstration (données fraîches à chaque synchro)
    google.js          OAuth 2.0 (auth URL, échange de code, refresh) + API Calendar/Gmail en lecture
    microsoft.js       OAuth 2.0 Microsoft (auth URL, échange de code, refresh) + Microsoft Graph Calendar/Mail en lecture
    mistral.js         connecteur Mistral google_calendar via la gateway (MISTRAL_API_KEY), tools list_events/create_event
public/                PWA mobile (HTML/CSS/JS vanilla) : Kanban tactile, panneau 💡, réglages
test/                  tests node:test (moteur + API)
```

## Suggestions : connecteurs uniquement

Le panneau 💡 ne reçoit **que** des tâches extraites des connecteurs actifs : événements Google Calendar / calendrier de démo, mails actionnables (Gmail / démo) avec échéance extraite, et voyages détectés dans les mails (tâches repas/activités/check-in…). Aucune suggestion n'est générée sans source réelle (les anciennes échéances fiscales SCI/impôts ont été retirées du flux de suggestions).

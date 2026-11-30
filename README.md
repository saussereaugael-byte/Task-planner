# Task-planner

Application permettant d'organiser ses tâches. Elles consolident mes informations, rendez-vous issus des mails, du calendrier, des notes de l'utilisateur, dans un planification de tâches Kanban.

Application **mobile** (PWA installable sur Android/iOS, utilisable hors-ligne) composée de :

- **4 fenêtres Kanban** : 🏠 **Maisons**, 🧒 **Enfants**, ✈️ **Voyage**, 💼 **Professionnel**, chacune avec 4 colonnes (*À faire → En cours → En attente → Terminé*), glisser-déposer tactile des cartes.
- **Saisie manuelle** des tâches (titre, note, échéance, fenêtre).
- **Connecteur calendrier** : les rendez-vous à venir deviennent des tâches suggérées (ex : *Rdv Dentiste Armand* → fenêtre **Enfants** grâce à la liste des prénoms des enfants).
- **Connecteur mail** : les mails contenant une action (« merci de… », « avant le… », « urgent », « deadline »…) proposent des tâches avec échéance extraite, et la détection d'un **voyage à venir** (vol/hôtel confirmé) génère des tâches voyage : réservation de repas, d'activités, check-in, valise, passeport/visa, billets.
- **Suggestions automatiques SCI** (calendrier fiscal) : arrêté des comptes (30/04), télédéclaration des résultats 2072/2065 (2ᵉ jour ouvré après le 1ᵉʳ mai + 15 j), AG d'approbation (30/06), GMBI (30/06), déclaration CFE 1447-M-SD, acomptes IS 2571-SD (15/03, 15/06, 15/09, 15/12), solde IS 2572-SD (15/05), CFE (15/12), TVA CA3 mensuelle — régime IR ou IS configurable.
- **Suggestions automatiques impôts particuliers** : déclaration de revenus en ligne (date selon la zone du département), acomptes provisionnels IR sur revenus fonciers (15/02, 15/05, 15/09, 15/11), taxe foncière (15/10), IFI (15/11), taxe d'habitation résidence secondaire (15/12).
- **Classement automatique** des tâches dans les 4 fenêtres par règles de mots-clés + prénoms des enfants.

## Démarrage

```bash
npm start          # http://127.0.0.1:4173  (aucune dépendance à installer)
npm test           # 45 tests unitaires + API (node --test)
```

Ouvrir http://127.0.0.1:4173 sur téléphone (même réseau) ou dans le navigateur, puis « Ajouter à l'écran d'accueil » pour installer la PWA. Le serveur écoute par défaut sur `127.0.0.1` uniquement (`HOST`/`PORT` configurables).

## Connecteurs

| Connecteur | Statut par défaut | Activation réelle |
|---|---|---|
| Calendrier (démonstration) | actif | données d'exemple générées à chaque synchro |
| Mail (démonstration) | actif | idem |
| Google Calendar | `GOOGLE_ACCESS_TOKEN` (+ `GOOGLE_CALENDAR_ID`) | OAuth2 token en variable d'environnement |
| Gmail | `GMAIL_ACCESS_TOKEN` (ou `GOOGLE_ACCESS_TOKEN`) | idem |

Les connecteurs de démonstration injectent : *Rdv Dentiste Armand*, réunion client, contrôle technique, réunion de parents, rdv banque, un mail de confirmation de **vol Paris – Rome** (détecté comme voyage à venir), un mail de syndic et un devis client avec échéance.

Bouton **🔄** (ou `POST /api/sync`) : récupère les événements/calendrier et mails, régénère les suggestions fiscales et voyage, et les pousse dans la liste 💡. Une suggestion refusée ne réapparaît pas.

## API (JSON)

- `GET /api/state` — fenêtres, colonnes, tâches, suggestions en attente, réglages, connecteurs
- `POST /api/tasks` · `PATCH /api/tasks/:id` · `DELETE /api/tasks/:id`
- `POST /api/sync` — synchronisation connecteurs + génération des suggestions
- `POST /api/suggestions/:key/accept` (body `{board?}`) · `POST /api/suggestions/:key/dismiss`
- `PATCH /api/settings` — `{departement, enfants, sciRegime}`
- `GET /api/connectors`

Persistance : `data/db.json` (créé automatiquement, ignoré par git).

## Architecture

```
src/
  server.js            serveur HTTP (API + fichiers statiques), zéro dépendance
  store.js             persistance JSON (tâches, suggestions, réglages)
  engine/
    boards.js          les 4 fenêtres + 4 colonnes Kanban
    classify.js        classement automatique d'un texte dans une fenêtre
    dates.js           jours ouvrés (jours fériés FR dont Pâques), 2e jour ouvré après le 1er mai
    sci.js             calendrier fiscal SCI (2065/2072, IS, CFE, TVA, GMBI, AG)
    taxes.js           impôts particuliers (IR par zone de département, TF, TH, IFI, acomptes)
    calendar.js        événements calendrier → suggestions classées
    mail.js            mails actionnables → suggestions (avec échéance extraite)
    travel.js          détection de voyage à venir + tâches (repas, activités, check-in…)
    suggestions.js     orchestrateur (dédup par clé, fenêtre temporelle)
  connectors/
    index.js           registre des connecteurs + statut
    simulated.js       fournisseurs de démonstration (données fraîches à chaque synchro)
    google.js          Google Calendar / Gmail via fetch + token OAuth en env
public/                PWA mobile (HTML/CSS/JS vanilla) : Kanban tactile, panneau 💡, réglages
test/                  tests node:test (moteur + API)
```

## Calendrier fiscal implémenté (exercice clos au 31/12)

| Échéance | Date | Formulaire |
|---|---|---|
| Arrêté des comptes SCI | 30 avril N+1 | bilan, compte de résultat |
| Télédéclaration résultats SCI | 2ᵉ jour ouvré après le 1ᵉʳ mai + 15 j | 2072 (IR) / 2065 + liasse (IS) |
| Solde IS | 15 mai N+1 | 2572-SD |
| Acomptes IS | 15/03, 15/06, 15/09, 15/12 (jours ouvrés) | 2571-SD |
| AG d'approbation des comptes | 30 juin | — |
| GMBI (occupation des biens) | 30 juin | en ligne |
| CFE | déclaration en mai, solde 15/12 | 1447-M-SD |
| TVA CA3 mensuelle | entre le 15 et le 24 du mois suivant | CA3 |
| Déclaration de revenus | 21/05 (zone 1), 28/05 (zone 2), 4/06 (zone 3) — 2026 | 2042 en ligne |
| Taxe foncière | 15/10 (20/10 en ligne) | avis d'imposition |
| IFI | 15/11 (20/11 en ligne) | 2042-C + 2725 |
| Taxe d'habitation (rés. secondaire) | 15/12 (20/12 en ligne) | avis |

> ⚠️ Dates indicatives fondées sur le calendrier fiscal français (vérifié pour 2025–2026) : toujours contrôler les dates officielles publiées chaque année sur impots.gouv.fr. Les jours fériés fixes et mobiles (Pâques, Ascension, Pentecôte) sont pris en compte pour le calcul des jours ouvrés.

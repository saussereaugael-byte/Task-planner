import { DEFAULT_BOARD } from './boards.js';
import { norm } from './dates.js';

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const RULES = [
  {
    board: 'enfants',
    patterns: [
      'enfant', 'fille', 'fils', 'garçon', 'garcon', 'gamin', 'ado',
      'école', 'ecole', 'collège', 'college', 'lycée', 'lycee', 'maîtresse',
      'maitresse', 'instit', 'cantine', 'crèche', 'creche', 'nounou',
      'inscription scolaire', 'bulletin', 'réunion de parents', 'reunion de parents',
      'sortie scolaire', 'centre de loisirs', "garde d'enfants", 'pédagogie',
    ],
  },
  {
    board: 'voyage',
    patterns: [
      'voyage', 'vacances', 'vol ', 'vols', 'avion', "billet d'avion", 'e-billet',
      'ebillet', 'boarding', 'train', 'sncf', 'tgv', 'hotel', 'hôtel',
      'réservation', 'reservation', 'réserver', 'reserver', 'activité', 'activite',
      'hébergement', 'hebergement', 'airbnb',
      'passeport', 'visa', 'check-in', 'checkin', 'valise', 'bagage',
      'excursion', 'séjour', 'sejour', 'location de voiture', 'escale',
      'aéroport', 'aeroport', 'croisière', 'croisiere', 'départ', 'depart pour',
    ],
  },
  {
    board: 'professionnel',
    patterns: [
      'client', 'fournisseur', 'facture', 'devis', 'contrat', 'salaire',
      'fiche de paie', 'patron', 'collègue', 'collegue', 'projet', 'deadline',
      'réunion', 'reunion', 'visio', 'visioconférence', 'visioconference',
      'rapport', 'présentation', 'presentation', 'entretien annuel',
      'candidature', 'linkedin', 'sci', 'impôt sur les sociétés', 'société',
      'entreprise', 'boulot', 'livraison', 'relance', 'tva', 'cfe', 'liasse',
      '2065', '2072', 'comptable', 'assemblée générale', 'assemblee generale',
      'télédéclaration', 'teledeclaration', 'déclaration de résultats',
      'declaration de resultats', 'travail', 'commande', 'chantier client',
      ' is ', ' is,', ' is.', ' is de',
    ],
  },
  {
    board: 'maison',
    patterns: [
      'maison', 'appartement', 'travaux', 'chantier', 'plombier',
      'électricien', 'electricien', 'chauffagiste', 'peinture', 'rénovation',
      'renovation', 'jardin', 'pelouse', 'syndic', 'copropriété', 'copropriete',
      'loyer', 'assurance habitation', 'taxe foncière', 'taxe fonciere',
      "taxe d'habitation", 'déclaration de revenus', 'declaration de revenus',
      'impôt sur le revenu', 'impots', 'impôts', 'ifi', 'courses', 'ménage',
      'menage', 'chaudière', 'chaudiere', 'fuite', 'serrurier',
      'déménagement', 'demenagement', 'edf', 'engie', 'électricité',
      'electricite', 'box internet', 'poubelle', 'encombrants',
      'assurance voiture', 'contrôle technique', 'controle technique', 'vidange',
      'cheminée', 'cheminee', 'ramonage', 'piscine', 'portail', 'volet',
      'fenêtre', 'fenetre', 'toit', 'gouttière', 'gouttiere', 'crédit immo',
      'credit immo', 'banque', 'virement', 'dentiste', 'médecin', 'medecin',
      'pharmacie', 'opticien', 'kiné', 'kine', 'course à faire', 'courses',
    ],
  },
];

export function classify(text, settings = {}) {
  const t = norm(text || '');
  const kids = (settings.enfants || []).map((k) => norm(k)).filter(Boolean);
  for (const k of kids) {
    if (new RegExp(`\\b${escapeRe(k)}\\b`).test(t)) return 'enfants';
  }
  for (const rule of RULES) {
    if (rule.patterns.some((p) => t.includes(p))) return rule.board;
  }
  return settings.defaultBoard || DEFAULT_BOARD;
}

// Tâches perso (ex : relatives à la SCI) : jamais partagées avec les autres
// appareils du réseau, visibles uniquement par leur propriétaire.
const PERSONAL_PATTERNS = [
  /\bsci\b/,
  'societe civile immobiliere',
  'impot sur les societes',
  '2065',
  '2072',
];

export function isPersonal(text) {
  const t = norm(text || '');
  return PERSONAL_PATTERNS.some((p) => (typeof p.test === 'function' ? p.test(t) : t.includes(p)));
}

import { addDays } from '../engine/dates.js';

function frDate(d) {
  const months = [
    'janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet',
    'août', 'septembre', 'octobre', 'novembre', 'décembre',
  ];
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

function at(now, dayOffset, hour, minute = 0) {
  const d = addDays(now, dayOffset);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

export function simulatedEvents(now = new Date()) {
  return [
    {
      id: 'evt-dentiste-armand',
      summary: 'Rdv Dentiste Armand',
      start: at(now, 6, 14, 30),
      location: 'Cabinet du Dr Martin, 12 rue des Lilas',
      description: 'Contrôle annuel.',
      calendar: 'Famille',
    },
    {
      id: 'evt-reunion-acme',
      summary: 'Réunion projet client Acme',
      start: at(now, 2, 10, 0),
      location: 'Visioconférence',
      description: 'Revue d’avancement, livrables S+2.',
      calendar: 'Pro',
    },
    {
      id: 'evt-ct-voiture',
      summary: 'Contrôle technique voiture',
      start: at(now, 10, 9, 0),
      location: 'Centre CT Securitas',
      description: '',
      calendar: 'Maison',
    },
    {
      id: 'evt-reunion-parents',
      summary: 'Réunion de parents — école',
      start: at(now, 4, 18, 0),
      location: 'École Jean Moulin, salle B',
      description: 'Préparer les questions sur la cantine.',
      calendar: 'Famille',
    },
    {
      id: 'evt-banque',
      summary: 'Rdv banque — crédit immo',
      start: at(now, 8, 11, 0),
      location: 'Agence BNP',
      description: 'Apporter les 3 derniers relevés.',
      calendar: 'Maison',
    },
  ];
}

export function simulatedMessages(now = new Date()) {
  const year =
    now > new Date(now.getFullYear(), 11, 29)
      ? now.getFullYear() + 1
      : now.getFullYear();
  const d1 = new Date(year, 11, 24);
  const d2 = new Date(year, 11, 29);
  const dueSyndic = frDate(addDays(now, 5));
  const dueDevis = frDate(addDays(now, 3));

  return [
    {
      id: 'mail-vol-venise',
      from: 'Air France <confirmations@airfrance.fr>',
      subject: `Confirmation de votre vol Paris – Venise du ${d1.getDate()} au ${d2.getDate()} ${frDate(d1).split(' ')[1]} ${d1.getFullYear()}`,
      snippet: `Vol AF1234 Paris CDG → Venise VCE le ${frDate(d1)} à 08h30, retour le ${frDate(d2)} à 19h45. Référence dossier ABC123. Le check-in en ligne ouvre 48h avant le départ.`,
    },
    {
      id: 'mail-syndic',
      from: 'Syndic ImmoPlus <contact@imoplus.fr>',
      subject: 'AG de la copropriété — merci de voter le budget travaux',
      snippet: `Merci de transmettre votre vote sur le budget travaux (ravalement de façade) avant le ${dueSyndic}.`,
    },
    {
      id: 'mail-client-dupont',
      from: 'Client Dupont <dupont@entreprise.fr>',
      subject: `Merci de m'envoyer le devis signé avant le ${dueDevis}`,
      snippet: `Pourriez-vous nous renvoyer le devis n°2026-014 signé avant le ${dueDevis} afin de lancer la production ? Merci d'avance.`,
    },
    {
      id: 'mail-ecole',
      from: 'École Jean Moulin <noreply@ecole.fr>',
      subject: 'Action requise : inscription cantine — pensez à vous inscrire',
      snippet: "N'oubliez pas de vous inscrire à la cantine pour la période de septembre avant le mois prochain.",
    },
    {
      id: 'mail-edf',
      from: 'EDF <noreply@edf.fr>',
      subject: 'Votre facture d’électricité est disponible',
      snippet: 'Retrouvez votre facture dans votre espace client. Le montant sera prélevé le mois prochain.',
    },
    {
      id: 'mail-newsletter',
      from: 'Shop <news@shop.fr>',
      subject: 'Newsletter : nos promotions de la semaine',
      snippet: 'Découvrez nos offres... Pour vous désinscrire, cliquez ici.',
    },
  ];
}

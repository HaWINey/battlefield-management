/**
 * Pont MCP — module Leads (app/(app)/leads/actions.ts). MODÈLE pour les autres modules :
 *  - on appelle l'action EXPORTÉE (contrôle de rôle, effets de bord, audit = ceux de l'interface) ;
 *  - formulaire complet (updateLead remplace TOUS les champs et TOUS les contacts) : on relit la fiche et on fusionne,
 *    sinon une modification partielle effacerait le reste ;
 *  - une action qui PEUT envoyer (confirmation de RDV, avis au client) est coupée en deux entrées : sans envoi
 *    (interne) et avec envoi (sortant → approbation).
 */
import {
  addLeadActivity,
  arreterSuivisLead,
  convertLead,
  createLead,
  creneauxRdvLead,
  deleteLead,
  demarrerSuiviLead,
  moveLeadStage,
  noterAppelSansReponse,
  restoreLead,
  resultatAppel,
  resultatRdv,
  setAttenteLead,
  setLeadResponsable,
  setLeadSuivi,
  updateLead,
  updateLeadRdv,
} from "@/app/(app)/leads/actions";
import { decalerSuivi, envoyerSuiviMaintenant, lirePlanSuivi, modifierTexteSuivi, sauterSuivi } from "@/app/(app)/leads/plan-suivi-actions";
import { ajouterCategorie, changerCategorie, enregistrerCategorie } from "@/app/(app)/leads/categorie-actions";
import { categoriesDe } from "@/lib/leads/categorie";
import { apercuDonnerNouvelles, donnerNouvelles } from "@/app/(app)/leads/nouvelles-actions";
import { ICONES_TYPES } from "@/lib/leads/categorie-regles";
import { prismaOrg } from "@/lib/organisation/db";
import { RAISONS_PERTE } from "@/lib/leads/perdu";
import { ISSUES_APPEL, JOURS_MAX_A_RELANCER, type IssueAppel } from "@/lib/leads/appels";
import { texteEssaiAppel, texteRepriseRdv } from "@/lib/leads/modeles-texto";
import type { LeadStage } from "@prisma/client";
import { lireChronometres } from "@/lib/jobs/chronometres";
import { S, booleen, exigerRole, fd, nombre, str, strOu, type ActionMcp } from "../types";

const ETAPES = ["NOUVEAU", "CONTACTE", "APPEL_SANS_REPONSE", "RDV_BOOKE", "SOUMISSION_A_FAIRE", "PROPOSITION_3D", "SOUMISSION", "CORRECTION_SOUMISSION", "EN_ATTENTE", "PAS_SUR", "PLUS_TARD", "A_RELANCER", "GAGNE", "EN_COURS", "FINI", "PERDU"] as const;
/** Étapes permises à la création (L2A-02) : les autres passent par lead_changer_etape, qui applique leurs règles. */
const ETAPES_CREATION = ["NOUVEAU", "CONTACTE"] as const;
const SOURCES = ["REFERENCE", "WEB", "EMAIL", "TELEPHONE", "RESEAU_SOCIAL", "PUBLICITE", "SOUMISSION_RENOVATION", "VISUALISEUR_IA", "AUTRE"] as const;

const CHAMPS_LEAD = {
  title: S.texte("Titre du lead (ex. « Cuisine — Jean Tremblay »)"),
  clientId: S.id("Client existant relié (optionnel)"),
  source: S.choix(SOURCES, "Source"),
  valeurEstimee: S.nombre("Valeur estimée ($)"),
  assignedToId: S.id("Utilisateur responsable"),
  civilite: S.texte("Civilité"),
  address: S.texte("Adresse"),
  city: S.texte("Ville"),
  postalCode: S.texte("Code postal"),
  rdvAt: S.dateHeure("Date du RDV (laisser vide = aucun)"),
  description: S.texte("Description de la demande"),
  contacts: {
    type: "array",
    description: "Contacts (REMPLACE la liste). Chaque contact : { nom, lien: PRINCIPAL|CONJOINT|AUTRE, email?, telephone? }",
    items: { type: "object", properties: { nom: { type: "string" }, lien: { type: "string" }, email: { type: "string" }, telephone: { type: "string" } }, required: ["nom"] },
  },
};

type Contact = { nom: string; lien: string; email: string | null; telephone: string | null };

function formulaireLead(v: Record<string, unknown>, contacts: Contact[]): FormData {
  return fd({
    title: str(v.title),
    clientId: str(v.clientId),
    source: str(v.source),
    valeurEstimee: v.valeurEstimee == null ? "" : String(v.valeurEstimee),
    assignedToId: str(v.assignedToId),
    civilite: str(v.civilite),
    address: str(v.address),
    city: str(v.city),
    postalCode: str(v.postalCode),
    lat: v.lat == null ? "" : String(v.lat),
    lng: v.lng == null ? "" : String(v.lng),
    rdvAt: v.rdvAt instanceof Date ? v.rdvAt.toISOString() : str(v.rdvAt),
    description: str(v.description),
    contactsJson: JSON.stringify(contacts),
  });
}

const contactsDe = (v: unknown): Contact[] =>
  Array.isArray(v)
    ? v
        .map((c: Record<string, unknown>) => ({ nom: str(c.nom), lien: str(c.lien) || "PRINCIPAL", email: strOu(c.email) ?? null, telephone: strOu(c.telephone) ?? null }))
        .filter((c) => c.nom)
    : [];

const NOUVELLES = {
  leadId: S.id("Lead (ou clientId)"),
  clientId: S.id("Client (si pas de lead)"),
  date: S.date("Date promise pour la soumission, AAAA-MM-JJ (facultatif)"),
  mot: S.texte("Mot personnel facultatif, JAMAIS de prix"),
};
const entreeNouvelles = (a: Record<string, unknown>) => ({ leadId: strOu(a.leadId) ?? null, clientId: strOu(a.clientId) ?? null, date: strOu(a.date) ?? null, mot: strOu(a.mot) ?? null });

export const ACTIONS_LEADS: ActionMcp[] = [
  {
    nom: "leads.createLead",
    module: "leads",
    outil: "lead_creer",
    categorie: "interne",
    description: "Crée un lead complet (fiche, contacts, adresse, RDV éventuel). Étape NOUVEAU ou CONTACTE seulement (les autres : lead_changer_etape après la création). Le téléphone du premier contact qui en a un devient le numéro des textos. La demande est structurée par l'IA. Avec rdvAt : un vrai rendez-vous de VISITE est pris comme dans l'interface (horaire, étape « RDV booké », événement Google, rappels ; refusé si la date est passée, avertissement si hors horaire). N'envoie aucun texto.",
    schema: { type: "object", properties: { ...CHAMPS_LEAD, stage: S.choix(ETAPES_CREATION, "Étape à la création (défaut NOUVEAU)") }, required: ["title"] },
    appeler: (a) => {
      const f = formulaireLead(a, contactsDe(a.contacts));
      f.set("stage", str(a.stage) || "NOUVEAU");
      return createLead(f);
    },
  },
  {
    nom: "leads.updateLead",
    module: "leads",
    outil: "lead_modifier",
    categorie: "interne",
    description:
      "Modifie un lead : seuls les champs fournis changent (les autres sont relus et gardés). `contacts`, s'il est fourni, remplace la liste ; le téléphone du premier contact qui en a un devient le numéro des textos. Changer rdvAt déplace le RDV à venir (ou en crée un vrai), rappels replanifiés, événement Google qui garde sa description ; rdvAt vide annule le RDV. Pour l'étape : lead_changer_etape (non modifiable ici).",
    schema: { type: "object", properties: { id: S.id("Lead"), ...CHAMPS_LEAD }, required: ["id"] },
    appeler: async (a) => {
      const id = str(a.id);
      const { db } = await prismaOrg();
      const l = await db.lead.findUnique({ where: { id }, include: { contacts: { orderBy: { ordre: "asc" } } } });
      if (!l) return { ok: false, error: "Lead introuvable." };
      const fusion: Record<string, unknown> = { ...l, valeurEstimee: l.valeurEstimee == null ? null : Number(l.valeurEstimee), lat: l.lat == null ? null : Number(l.lat), lng: l.lng == null ? null : Number(l.lng) };
      for (const k of Object.keys(CHAMPS_LEAD)) if (k !== "contacts" && a[k] !== undefined) fusion[k] = a[k];
      const contacts = a.contacts !== undefined ? contactsDe(a.contacts) : l.contacts.map((c) => ({ nom: c.nom, lien: c.lien, email: c.email, telephone: c.telephone }));
      return updateLead(id, formulaireLead(fusion, contacts));
    },
  },
  {
    nom: "leads.moveLeadStage",
    module: "leads",
    outil: "lead_changer_etape",
    categorie: "interne",
    description: `Change l'étape d'un lead AVEC les effets de l'interface (suivis auto arrêtés pour Pas sûr / Plus tard / À relancer + tâche de rappel, signal « client gagné », journal). PERDU exige perduRaison (${RAISONS_PERTE.join(" | ")}) et perduNote. RDV_BOOKE exige rdvAt (le RDV est mis à l'horaire, sans courriel au client), sauf si le lead a déjà un RDV à venir.`,
    schema: {
      type: "object",
      properties: {
        id: S.id("Lead"),
        stage: S.choix(ETAPES, "Nouvelle étape"),
        rappelLe: S.date("Date de rappel (Pas sûr / Plus tard / À relancer)"),
        perduRaison: S.choix(RAISONS_PERTE, "Obligatoire si PERDU"),
        perduNote: S.texte("Obligatoire si PERDU : pourquoi"),
        rdvAt: S.dateHeure("Obligatoire pour RDV_BOOKE (sauf RDV déjà à venir) : début du RDV, heure de Québec (ex. 2026-11-24T18:30)"),
        rdvType: S.choix(["Appel", "Visite"], "Type de RDV (défaut : Appel)"),
        endroit: S.texte("Endroit du RDV (défaut : adresse du lead)"),
      },
      required: ["id", "stage"],
    },
    appeler: (a) =>
      moveLeadStage(str(a.id), str(a.stage) as LeadStage, {
        rappelLe: strOu(a.rappelLe) ?? null,
        perdu: str(a.stage) === "PERDU" ? { raison: str(a.perduRaison), note: str(a.perduNote) } : null,
        rdv: strOu(a.rdvAt) ? { quand: str(a.rdvAt), type: strOu(a.rdvType) ?? null, endroit: strOu(a.endroit) ?? null, envoyerConfirmation: false } : null,
      }),
  },
  {
    nom: "leads.noterAppelSansReponse",
    module: "leads",
    categorie: "interne",
    description: "Enregistre un appel sans réponse au lead (bouton « Appel sans réponse » de la fiche) : compté sur la fiche et sur la carte du tableau ; un lead à NOUVEAU ou CONTACTE passe à APPEL_SANS_REPONSE. Rien n'est envoyé au client.",
    schema: { type: "object", properties: { id: S.id("Lead"), note: S.texte("Note facultative (ex. boîte vocale laissée)") }, required: ["id"] },
    appeler: (a) => noterAppelSansReponse(str(a.id), strOu(a.note) ?? null),
  },
  {
    nom: "leads.resultatAppel",
    module: "leads",
    categorie: "interne",
    description:
      `Note le résultat d'un appel au lead (fenêtre « Résultat de l'appel » de la fiche) et fait l'étape suivante d'un geste. issue : SANS_REPONSE (compté ; Nouveau / Contacté → « Appelé, pas répondu » ; vocal = message vocal laissé), RDV (rejoint, rdvAt obligatoire et à venir : vrai rendez-vous par la prise de RDV unique, étape « RDV booké », SANS courriel au client), SOUMISSION_A_FAIRE (rejoint, étape « Soumission à faire »), RAPPEL (rejoint, rappelLe obligatoire : « À relancer » si dans ${JOURS_MAX_A_RELANCER} jours ou moins, sinon « Plus tard », tâche de rappel ce jour-là), PERDU (pas intéressé : perduRaison ${RAISONS_PERTE.join(" | ")} + perduNote obligatoires), MAUVAIS_NUMERO (tâche « Trouver le bon numéro », étape inchangée). Un appel rejoint remet à zéro le compteur des appels sans réponse. Rien n'est envoyé au client. Après SANS_REPONSE, propose à l'admin le texto modèle (à envoyer par conversations.sendLeadMessage, jamais après 20 h : sinon conversations.planifierEnvoi à 9 h ; pas si un texto est parti dans les 24 h) : « ${texteEssaiAppel({ prenom: "{prénom}", typeTravaux: "{type}", signature: "Exemple" })} ».`,
    schema: {
      type: "object",
      properties: {
        id: S.id("Lead"),
        issue: S.choix(ISSUES_APPEL, "Résultat de l'appel"),
        note: S.texte("Note de l'appel (300 caractères au plus)"),
        vocal: S.bool("SANS_REPONSE : message vocal laissé"),
        rdvAt: S.dateHeure("RDV : début du rendez-vous, heure de Québec (ex. 2026-12-18T14:00)"),
        rdvType: S.choix(["Appel", "Visite"], "RDV : genre (défaut Appel)"),
        endroit: S.texte("RDV : endroit (défaut : adresse du lead pour une visite)"),
        rappelLe: S.date("RAPPEL : jour du rappel AAAA-MM-JJ"),
        perduRaison: S.choix(RAISONS_PERTE, "PERDU : raison"),
        perduNote: S.texte("PERDU : pourquoi"),
      },
      required: ["id", "issue"],
    },
    appeler: (a) =>
      resultatAppel(str(a.id), str(a.issue) as IssueAppel, {
        note: strOu(a.note) ?? null,
        vocal: booleen(a.vocal),
        rdv: strOu(a.rdvAt) ? { quand: str(a.rdvAt), type: strOu(a.rdvType) ?? "Appel", endroit: strOu(a.endroit) ?? null, envoyerConfirmation: false } : null,
        rappelLe: strOu(a.rappelLe) ?? null,
        perdu: str(a.issue) === "PERDU" ? { raison: str(a.perduRaison), note: str(a.perduNote) } : null,
      }),
  },
  {
    nom: "leads.resultatRdv",
    module: "leads",
    categorie: "interne",
    description:
      `Après l'heure du RDV d'un lead (bandeau de la fiche) : FAIT (rendez-vous noté fait ; suite SOUMISSION_A_FAIRE par défaut = étape « Soumission à faire », ou VISITE pour un RDV d'appel = visite mise à l'horaire à rdvAt, sans courriel), ABSENT (client absent : la date quitte la fiche, rappels annulés, l'étape ne bouge pas ; propose à l'admin un nouveau créneau et le texto de reprise « ${texteRepriseRdv({ prenom: "{prénom}", signature: "Exemple" })} »), REPORTER (le même rendez-vous est déplacé à rdvAt). Rien n'est envoyé au client.`,
    schema: {
      type: "object",
      properties: {
        id: S.id("Lead"),
        issue: S.choix(["FAIT", "ABSENT", "REPORTER"], "Comment ça s'est passé"),
        suite: S.choix(["SOUMISSION_A_FAIRE", "VISITE"], "FAIT : la suite (défaut SOUMISSION_A_FAIRE)"),
        rdvAt: S.dateHeure("REPORTER ou suite VISITE : date et heure, heure de Québec"),
        rdvType: S.choix(["Appel", "Visite"], "REPORTER : changer le genre (vide = inchangé)"),
        endroit: S.texte("Endroit (visite)"),
      },
      required: ["id", "issue"],
    },
    appeler: (a) =>
      resultatRdv(str(a.id), str(a.issue) as "FAIT" | "ABSENT" | "REPORTER", {
        suite: str(a.suite) === "VISITE" ? "VISITE" : "SOUMISSION_A_FAIRE",
        rdv: strOu(a.rdvAt) ? { quand: str(a.rdvAt), type: strOu(a.rdvType) ?? null, endroit: strOu(a.endroit) ?? null, envoyerConfirmation: false } : null,
      }),
  },
  {
    nom: "leads.chronometres",
    module: "leads",
    categorie: "lecture",
    description:
      "Chronomètres des leads (L4-08, L4-09). nouveauxSansAppel = leads « Nouveau » des dernières 24 h jamais appelés : minutes OUVRABLES (8 h – 20 h, heure de Québec, 7 j / 7) depuis l'arrivée, enRetard dès 5 min, alerteEnvoyee (cloche de l'assigné ou du bureau, une seule fois). visitesSansSoumission = leads « Soumission à faire » sans soumission envoyée : fin de la visite, joursDepuisVisite, enRetard au-delà du délai réglé (72 h par défaut, tableau_bord.reglerSeuils SOUMISSION_A_FAIRE), alerteEnvoyee. Exclus : archivés, bidon, désabonnés, porte-à-porte. Alertes INTERNES seulement (cloche, jamais de texto ni de message au client).",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      return lireChronometres();
    },
  },
  {
    nom: "leads.creneauxRdv",
    module: "leads",
    categorie: "lecture",
    description: "Les 6 prochains créneaux libres pour un rendez-vous de ce lead (disponibilités, autres RDV, Google) : quand (heure de Québec) et libellé. Ne prend rien : le RDV se prend ensuite par leads.resultatAppel (issue RDV), lead_changer_etape ou lead_rdv.",
    schema: { type: "object", properties: { id: S.id("Lead"), genre: S.choix(["Appel", "Visite"], "Genre du RDV (défaut Appel)") }, required: ["id"] },
    appeler: (a) => creneauxRdvLead(str(a.id), strOu(a.genre) ?? null),
  },
  {
    nom: "leads.updateLeadRdv",
    module: "leads",
    outil: "lead_rdv",
    categorie: "interne",
    description:
      "Fixe, déplace ou retire (rdvAt vide) le RDV d'un lead, SANS courriel de confirmation au client. Sans RDV à venir : un vrai rendez-vous est créé (horaire, étape « RDV booké » si le lead n'est pas déjà plus avancé, événement Google, rappels aux délais du type) ; avec un RDV à venir : il est déplacé (l'événement Google garde sa description). type vide = celui du RDV existant, sinon Appel. Le résultat donne les avertissements (hors horaire, autre RDV en même temps). Pour envoyer la confirmation : leads.updateLeadRdvAvecConfirmation.",
    schema: { type: "object", properties: { id: S.id("Lead"), rdvAt: S.dateHeure(), type: S.choix(["Appel", "Visite"], "Type de RDV (vide = celui du RDV existant, sinon Appel)"), endroit: S.texte("Endroit (défaut : adresse du lead pour une visite)") }, required: ["id"] },
    appeler: (a) => updateLeadRdv(str(a.id), strOu(a.rdvAt) ? str(a.rdvAt) : null, { type: strOu(a.type) ?? null, endroit: strOu(a.endroit) ?? null, envoyerConfirmation: false }),
  },
  {
    nom: "leads.updateLeadRdvAvecConfirmation",
    module: "leads",
    categorie: "sortant",
    description: "Fixe ou déplace le RDV d'un lead (mêmes effets que leads.updateLeadRdv) ET envoie le courriel de confirmation au client (sans prix).",
    schema: { type: "object", properties: { id: S.id("Lead"), rdvAt: S.dateHeure(), type: S.choix(["Appel", "Visite"], "Type de RDV (vide = celui du RDV existant, sinon Appel)"), endroit: S.texte("Endroit") }, required: ["id", "rdvAt"] },
    appeler: (a) => updateLeadRdv(str(a.id), str(a.rdvAt), { type: strOu(a.type) ?? null, endroit: strOu(a.endroit) ?? null, envoyerConfirmation: true }),
  },
  {
    nom: "leads.demarrerSuiviLead",
    module: "leads",
    categorie: "sortant",
    description: "Démarre la séquence de suivis automatiques (textos / courriels au lead). Refuse avec la raison quand elle ne partirait pas (client qui a déjà répondu, RDV au dossier, client actif sur Messenger, étape sans relance, lead clos ou désabonné).",
    schema: { type: "object", properties: { id: S.id("Lead") }, required: ["id"] },
    appeler: (a) => demarrerSuiviLead(str(a.id)),
  },
  {
    nom: "leads.arreterSuivisLead",
    module: "leads",
    categorie: "interne",
    description: "Arrête les suivis automatiques d'un lead (plus aucun texto / courriel automatique).",
    schema: { type: "object", properties: { id: S.id("Lead") }, required: ["id"] },
    appeler: (a) => arreterSuivisLead(str(a.id)),
  },
  {
    nom: "leads.setAttenteLead",
    module: "leads",
    categorie: "interne",
    description: "Marque le lead « en attente » du CLIENT ou d'un FOURNISSEUR (avec une note), ou retire l'attente (de vide).",
    schema: { type: "object", properties: { id: S.id("Lead"), de: S.choix(["CLIENT", "FOURNISSEUR", ""], "Qui on attend ; vide = plus d'attente"), note: S.texte("Note") }, required: ["id"] },
    appeler: (a) => setAttenteLead(str(a.id), (str(a.de) || null) as "CLIENT" | "FOURNISSEUR" | null, strOu(a.note) ?? null),
  },
  {
    nom: "leads.setLeadResponsable",
    module: "leads",
    categorie: "interne",
    description: "Change le responsable d'un lead (userId vide = aucun).",
    schema: { type: "object", properties: { id: S.id("Lead"), userId: S.id("Utilisateur") }, required: ["id"] },
    appeler: (a) => setLeadResponsable(str(a.id), strOu(a.userId) ?? null),
  },
  {
    nom: "leads.setLeadSuivi",
    module: "leads",
    categorie: "interne",
    description: "Fixe la date de prochain suivi (tâche pour le responsable) avec une note, ou la retire (le vide).",
    schema: { type: "object", properties: { id: S.id("Lead"), le: S.dateHeure("Date du suivi"), note: S.texte("Note") }, required: ["id"] },
    appeler: (a) => setLeadSuivi(str(a.id), strOu(a.le) ?? null, strOu(a.note) ?? null),
  },
  {
    nom: "leads.addLeadActivity",
    module: "leads",
    outil: "lead_note",
    categorie: "interne",
    description: "Ajoute une activité au fil du lead (NOTE, APPEL, COURRIEL, RENCONTRE…). N'envoie rien.",
    schema: { type: "object", properties: { id: S.id("Lead"), contenu: S.texte("Contenu"), type: S.texte("Type (défaut NOTE)") }, required: ["id", "contenu"] },
    appeler: (a) => addLeadActivity(str(a.id), fd({ contenu: str(a.contenu), type: str(a.type) || "NOTE" })),
  },
  {
    nom: "leads.convertLead",
    module: "leads",
    outil: "lead_convertir",
    categorie: "interne",
    description: "Convertit un lead gagné en client + projet (dates du chantier optionnelles), SANS aviser le client. Pour aviser : leads.convertLeadEtAviser.",
    schema: { type: "object", properties: { id: S.id("Lead"), dateDebut: S.date("Début du chantier"), dateFin: S.date("Fin du chantier"), heureArrivee: S.texte("HH:MM (défaut 07:00)") }, required: ["id"] },
    appeler: (a) => convertLead(str(a.id), { dateDebut: strOu(a.dateDebut), dateFin: strOu(a.dateFin), heureArrivee: strOu(a.heureArrivee), aviserClient: false }),
  },
  {
    nom: "leads.convertLeadEtAviser",
    module: "leads",
    categorie: "sortant",
    description: "Convertit un lead en client + projet ET avise le client des dates (texto / courriel).",
    schema: { type: "object", properties: { id: S.id("Lead"), dateDebut: S.date("Début"), dateFin: S.date("Fin"), heureArrivee: S.texte("HH:MM") }, required: ["id", "dateDebut"] },
    appeler: (a) => convertLead(str(a.id), { dateDebut: strOu(a.dateDebut), dateFin: strOu(a.dateFin), heureArrivee: strOu(a.heureArrivee), aviserClient: true }),
  },
  {
    nom: "leads.deleteLead",
    module: "leads",
    categorie: "interne",
    description: "Archive un lead (réversible par leads.restoreLead).",
    schema: { type: "object", properties: { id: S.id("Lead") }, required: ["id"] },
    appeler: (a) => deleteLead(str(a.id)),
  },
  {
    nom: "leads.restoreLead",
    module: "leads",
    categorie: "interne",
    description: "Restaure un lead archivé.",
    schema: { type: "object", properties: { id: S.id("Lead") }, required: ["id"] },
    appeler: (a) => restoreLead(str(a.id)),
  },
  // ── Types de travaux (plan 18 « Porte-à-porte », T1.6 : app/(app)/leads/categorie-actions.ts) ──
  {
    nom: "leads.categories",
    module: "leads",
    categorie: "lecture",
    description: "Types de travaux des leads (Réglages → Types de travaux) : id, code, libellé, couleur, pictogramme, ordre, actif, mots-clés du classement automatique.",
    schema: { type: "object", properties: { actifsSeulement: S.bool("Seulement les types actifs") } },
    appeler: async (a) => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      return { categories: await categoriesDe((await prismaOrg()).orgId, { actifsSeulement: booleen(a.actifsSeulement) }) };
    },
  },
  {
    nom: "leads.changerCategorie",
    module: "leads",
    categorie: "interne",
    description: "Choisit à la main le type de travaux d'un lead (le classement automatique ne le remplacera plus). categorieId vide = « Automatique » : le lead est reclassé (règles, puis IA).",
    schema: { type: "object", properties: { leadId: S.id("Lead"), categorieId: S.id("Type de travaux (leads.categories) ; vide = automatique") }, required: ["leadId"] },
    appeler: (a) => changerCategorie(str(a.leadId), strOu(a.categorieId) ?? null),
  },
  {
    nom: "leads.ajouterCategorie",
    module: "leads",
    categorie: "interne",
    description: `Ajoute un type de travaux (ADMIN ; code tiré du libellé). Pictogrammes : ${ICONES_TYPES.join(", ")}.`,
    schema: {
      type: "object",
      properties: {
        libelle: S.texte("Libellé"),
        couleur: S.texte("Couleur #rrggbb"),
        icone: S.choix(ICONES_TYPES, "Pictogramme"),
        ordre: S.nombre("Ordre (0 à 999)"),
        actif: S.bool("Actif (défaut oui)"),
        motsCles: S.texte("Mots-clés du classement automatique, séparés par des virgules"),
      },
      required: ["libelle", "couleur"],
    },
    appeler: (a) =>
      ajouterCategorie({ libelle: str(a.libelle), couleur: str(a.couleur), icone: strOu(a.icone) ?? null, ordre: nombre(a.ordre) ?? 0, actif: a.actif === undefined ? true : booleen(a.actif), motsCles: str(a.motsCles) }),
  },
  {
    nom: "leads.enregistrerCategorie",
    module: "leads",
    categorie: "interne",
    description: "Modifie un type de travaux (ADMIN) : seuls les champs fournis changent (les autres sont relus). motsCles, s'il est fourni, REMPLACE la liste. On désactive (actif: false), on ne supprime pas.",
    schema: {
      type: "object",
      properties: {
        id: S.id("Type de travaux"),
        libelle: S.texte("Libellé"),
        couleur: S.texte("Couleur #rrggbb"),
        icone: S.choix(ICONES_TYPES, "Pictogramme"),
        ordre: S.nombre("Ordre (0 à 999)"),
        actif: S.bool("Actif"),
        motsCles: S.texte("Mots-clés séparés par des virgules (REMPLACE la liste)"),
      },
      required: ["id"],
    },
    appeler: async (a) => {
      const id = str(a.id);
      const c = (await categoriesDe((await prismaOrg()).orgId)).find((x) => x.id === id);
      if (!c) return { ok: false, error: "Type de travaux introuvable." };
      return enregistrerCategorie(id, {
        libelle: a.libelle !== undefined ? str(a.libelle) : c.libelle,
        couleur: a.couleur !== undefined ? str(a.couleur) : c.couleur,
        icone: a.icone !== undefined ? (strOu(a.icone) ?? null) : c.icone,
        ordre: a.ordre !== undefined ? (nombre(a.ordre) ?? c.ordre) : c.ordre,
        actif: a.actif !== undefined ? booleen(a.actif) : c.actif,
        motsCles: a.motsCles !== undefined ? str(a.motsCles) : c.motsCles.join(", "),
      });
    },
  },
  {
    nom: "leads.apercuNouvelles",
    module: "leads",
    categorie: "lecture",
    description: "Aperçu EXACT du courriel « votre soumission avance » (destinataire, sujet, HTML ; « planifie » si l'envoi partirait à 8 h parce qu'il est passé 20 h ; « refus » si le client est désabonné ou sans courriel). Rien n'est envoyé.",
    schema: { type: "object", properties: NOUVELLES },
    appeler: (a) => apercuDonnerNouvelles(entreeNouvelles(a)),
  },
  {
    nom: "leads.donnerNouvelles",
    module: "leads",
    categorie: "sortant",
    outil: "client_donner_nouvelles",
    description: "Donne des nouvelles au client par courriel : « nous travaillons sur votre soumission, nous attendons les derniers prix de nos partenaires ; vous la recevrez d'ici [date] ». Courriel ordinaire signé de l'entreprise, JAMAIS de prix (refusé sinon). Après 20 h, part à 8 h. Ferme la tâche « Donner des nouvelles » du dossier.",
    schema: { type: "object", properties: NOUVELLES },
    appeler: (a) => donnerNouvelles(entreeNouvelles(a)),
  },
  {
    nom: "leads.lirePlanSuivi",
    module: "leads",
    categorie: "lecture",
    description: "Plan de suivi d'un lead (carte de la fiche) : prochain pas (message auto, tâche, RDV ou « Aucun suivi prévu »), envois récents, envois automatiques prévus avec leur id, date et TEXTE exact, tâches ouvertes et RDV.",
    schema: { type: "object", properties: { id: S.id("Lead") }, required: ["id"] },
    appeler: (a) => lirePlanSuivi(str(a.id)),
  },
  {
    nom: "leads.envoyerSuiviMaintenant",
    module: "leads",
    categorie: "sortant",
    description: "Avance un envoi automatique prévu (id de leads.lirePlanSuivi) à maintenant : il part au prochain passage (1-2 min), ou à la fin des heures de silence après 20 h. Les vérifications habituelles restent (client qui a répondu, désabonné).",
    schema: { type: "object", properties: { jobId: S.id("Envoi prévu (prevus[].id)") }, required: ["jobId"] },
    appeler: (a) => envoyerSuiviMaintenant(str(a.jobId)),
  },
  {
    nom: "leads.decalerSuivi",
    module: "leads",
    categorie: "interne",
    description: "Décale un envoi automatique prévu à un autre jour (10 h, heure de Québec).",
    schema: { type: "object", properties: { jobId: S.id("Envoi prévu (prevus[].id)"), jour: S.date("Nouveau jour AAAA-MM-JJ") }, required: ["jobId", "jour"] },
    appeler: (a) => decalerSuivi(str(a.jobId), str(a.jour)),
  },
  {
    nom: "leads.sauterSuivi",
    module: "leads",
    categorie: "interne",
    description: "Annule UN envoi automatique prévu ; les suivants restent prévus (pour tout arrêter : leads.arreterSuivisLead).",
    schema: { type: "object", properties: { jobId: S.id("Envoi prévu (prevus[].id)") }, required: ["jobId"] },
    appeler: (a) => sauterSuivi(str(a.jobId)),
  },
  {
    nom: "leads.modifierTexteSuivi",
    module: "leads",
    categorie: "interne",
    description: "Remplace le texte d'un envoi automatique prévu (vide = revenir au gabarit). Jamais de prix (refusé). Signé comme les relances.",
    schema: { type: "object", properties: { jobId: S.id("Envoi prévu (prevus[].id)"), texte: S.texte("Nouveau texte ; vide = gabarit") }, required: ["jobId"] },
    appeler: (a) => modifierTexteSuivi(str(a.jobId), str(a.texte)),
  },
];

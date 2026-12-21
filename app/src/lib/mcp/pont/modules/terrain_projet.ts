/**
 * Pont MCP — lot 6 « sur le chantier » (app/(app)/projets/terrain-actions.ts, lib/projects/terrain.ts). Voir modules/leads.ts
 * pour le modèle. Tout est INTERNE : le rapport, les déficiences et les imprévus se publient dans le canal de chat du
 * chantier (équipe) ; passer un avenant à ENVOYE à la main n'envoie rien au client (suivi interne). Envoi au client pour
 * signature en ligne : terrain-projet.avenantEnvoyer (`sortant`, approbation ; son nom sert aussi aux demandes de l'interface). Supprimer une déficience =
 * `suppression` (approbation). Photos : documents déjà téléversés sur le projet (identifiants de documents).
 */
import {
  ajouterDeficienceProjet,
  changerStatutAvenantProjet,
  chiffrerAvenantProjet,
  cocherDeficienceProjet,
  demanderEnvoiAvenant,
  enregistrerRapportJour,
  envoyerAvenantClient,
  presenterAvenantSurPlaceProjet,
  repousserFinAvenant,
  signalerImprevuProjet,
  supprimerDeficienceProjet,
} from "@/app/(app)/projets/terrain-actions";
import { etatTerrain } from "@/lib/projects/terrain";
import { exigerProjetVisible } from "@/lib/securite/acces-projet";
import { can, rolesPour } from "@/lib/securite/permissions";
import { canEditFinance } from "@/lib/session";
import { S, booleen, exigerRole, liste, nombre, str, strOu, type ActionMcp } from "../types";

const STATUTS_AVENANT = ["BROUILLON", "ENVOYE", "ACCEPTE", "REFUSE"] as const;
const ouNul = (v: unknown) => (v === null ? null : nombre(v) ?? null);

export const ACTIONS_TERRAIN_PROJET: ActionMcp[] = [
  {
    nom: "terrain-projet.etat",
    module: "projets",
    outil: "chantier_terrain",
    categorie: "lecture",
    description:
      "Sur le chantier d'un projet : rapports de fin de journée récents (fait, bloqué, heures, météo, nombre de photos), déficiences (retouches avant la remise : à faire / faites, qui) et avenants (numéro, description, impact en jours, statut, envoyé au client le…, signé par… le…, ou refusé avec sa raison ; montant avant taxes pour les rôles des finances seulement).",
    schema: { type: "object", properties: { projectId: S.id("Projet"), rapports: S.nombre("Nombre de rapports récents (défaut 5, max 30)") }, required: ["projectId"] },
    appeler: async (a) => {
      const user = await exigerRole(...rolesPour("projets", "lire"));
      const projectId = str(a.projectId);
      await exigerProjetVisible(user, projectId);
      if (!can(user, "lire", "projets")) return { ok: false, error: "Accès refusé." };
      return etatTerrain(projectId, { avecMontant: canEditFinance(user.role), rapports: nombre(a.rapports) });
    },
  },
  {
    nom: "terrain-projet.rapport",
    module: "projets",
    categorie: "interne",
    description:
      "Rapport de fin de journée sur un projet, au nom de l'utilisateur (un par projet, par personne et par jour : un 2e appel le MODIFIE). Résumé publié dans le canal de chat du chantier ; s'il y a un blocage, « ⚠ Bloqué : … » et alerte texto au bureau. Jamais de prix.",
    schema: {
      type: "object",
      properties: {
        projectId: S.id("Projet"),
        fait: S.texte("Ce qui a été fait aujourd'hui"),
        bloque: S.texte("Ce qui bloque (facultatif)"),
        heures: S.nombre("Heures travaillées (facultatif)"),
        meteo: S.texte("Météo (facultatif)"),
        jour: S.date("Jour du rapport (défaut : aujourd'hui, heure de Québec)"),
        photoIds: S.liste("Documents (photos) déjà téléversés sur le projet à rattacher au rapport"),
      },
      required: ["projectId", "fait"],
    },
    appeler: (a) => enregistrerRapportJour(str(a.projectId), { fait: str(a.fait), bloque: strOu(a.bloque) ?? null, heures: nombre(a.heures) ?? null, meteo: strOu(a.meteo) ?? null, jour: strOu(a.jour), photoIds: liste(a.photoIds) }),
  },
  {
    nom: "terrain-projet.deficienceAjouter",
    module: "projets",
    categorie: "interne",
    description: "Ajoute une déficience (retouche à faire avant la remise) à un projet : description, note, photo (document du projet) et personne assignée facultatives.",
    schema: {
      type: "object",
      properties: { projectId: S.id("Projet"), description: S.texte("Retouche à faire"), note: S.texte("Note (facultatif)"), photoDocumentId: S.id("Photo : document déjà téléversé sur le projet (facultatif)"), assignedToId: S.id("Utilisateur assigné (facultatif)") },
      required: ["projectId", "description"],
    },
    appeler: (a) => ajouterDeficienceProjet(str(a.projectId), { description: str(a.description), note: strOu(a.note) ?? null, photoDocumentId: strOu(a.photoDocumentId) ?? null, assignedToId: strOu(a.assignedToId) ?? null }),
  },
  {
    nom: "terrain-projet.deficienceCocher",
    module: "projets",
    categorie: "interne",
    description: "Coche une déficience comme faite (fait = true) ou la rouvre (fait = false). Quand la dernière est faite : « Toutes les retouches sont faites : prêt pour l'inspection finale » dans le canal du chantier.",
    schema: { type: "object", properties: { id: S.id("Déficience (PunchListItem)"), fait: S.bool("true = faite, false = à refaire") }, required: ["id", "fait"] },
    appeler: (a) => cocherDeficienceProjet(str(a.id), booleen(a.fait)),
  },
  {
    nom: "terrain-projet.deficienceSupprimer",
    module: "projets",
    categorie: "suppression",
    description: "Supprime une déficience (le bureau, ou la personne qui l'a notée). Pour une retouche terminée, la cocher plutôt.",
    schema: { type: "object", properties: { id: S.id("Déficience (PunchListItem)") }, required: ["id"] },
    appeler: (a) => supprimerDeficienceProjet(str(a.id)),
  },
  {
    nom: "terrain-projet.imprevu",
    module: "projets",
    categorie: "interne",
    description:
      "Signale un imprévu sur un projet : crée un avenant BROUILLON (AV-…), une tâche haute priorité au responsable « Chiffrer et faire approuver l'avenant » et un message dans le canal du chantier (sans montant). Le montant avant taxes n'est retenu que pour les rôles des finances. Rien n'est envoyé au client.",
    schema: {
      type: "object",
      properties: { projectId: S.id("Projet"), description: S.texte("Ce qui est imprévu"), impactJours: S.nombre("Jours de plus à l'échéancier (défaut 0)"), montant: S.nombre("Montant AVANT TAXES (facultatif, rôles des finances)"), photoDocumentId: S.id("Photo : document déjà téléversé sur le projet (facultatif)") },
      required: ["projectId", "description"],
    },
    appeler: (a) => signalerImprevuProjet(str(a.projectId), { description: str(a.description), impactJours: nombre(a.impactJours) ?? 0, montant: nombre(a.montant) ?? null, photoDocumentId: strOu(a.photoDocumentId) ?? null }),
  },
  {
    nom: "terrain-projet.avenantStatut",
    module: "projets",
    categorie: "interne",
    description:
      "Change le statut d'un avenant : BROUILLON → ENVOYE → ACCEPTE / REFUSE (retours permis : ENVOYE → BROUILLON, REFUSE → BROUILLON, ACCEPTE → ENVOYE). SUIVI INTERNE : ENVOYE n'envoie rien au client (pour le lui envoyer : terrain-projet.avenantEnvoyer) ; un avenant signé en ligne par le client ne change plus de statut ni de montant. Un avenant ACCEPTE compte dans le revenu du projet. montant (avant taxes) facultatif en même temps. Si l'avenant accepté a un impact en jours, le résultat propose terrain-projet.avenantRepousserFin.",
    schema: { type: "object", properties: { id: S.id("Avenant (ChangeOrder)"), statut: S.choix(STATUTS_AVENANT, "Nouveau statut"), montant: S.nombre("Montant avant taxes (facultatif)") }, required: ["id", "statut"] },
    appeler: (a) => changerStatutAvenantProjet(str(a.id), str(a.statut) as (typeof STATUTS_AVENANT)[number], ouNul(a.montant)),
  },
  {
    nom: "terrain-projet.avenantChiffrer",
    module: "projets",
    categorie: "interne",
    description: "Chiffre un avenant : montant AVANT TAXES (et description corrigée facultative). Interne : rien n'est envoyé au client.",
    schema: { type: "object", properties: { id: S.id("Avenant (ChangeOrder)"), montant: S.nombre("Montant avant taxes"), description: S.texte("Description corrigée (facultatif)") }, required: ["id", "montant"] },
    appeler: (a) => chiffrerAvenantProjet(str(a.id), nombre(a.montant) ?? NaN, strOu(a.description) ?? null),
  },
  {
    nom: "terrain-projet.avenantDemanderEnvoi",
    module: "projets",
    categorie: "interne",
    description: "Crée la demande d'approbation de l'envoi d'un avenant au client pour signature en ligne. Rien ne part : L'admin approuve dans le CRM. Équivaut à terrain-projet.avenantEnvoyer.",
    schema: { type: "object", properties: { id: S.id("Avenant (ChangeOrder)") }, required: ["id"] },
    appeler: (a) => demanderEnvoiAvenant(str(a.id)),
  },
  {
    nom: "terrain-projet.avenantEnvoyer",
    module: "projets",
    categorie: "sortant",
    description:
      "Envoie un avenant CHIFFRÉ au client pour signature en ligne : courriel sans montant avec le lien de sa page de suivi, où il lit la description, le montant (avant taxes, taxes, total) et les jours ajoutés, puis signe ou refuse. L'avenant passe à ENVOYE ; signé par le client → ACCEPTE tout seul (compte dans le revenu et les versements, tâche + texto à l'équipe) ; refusé → REFUSE avec sa raison. Un avenant signé ne se modifie plus. Approbation de l'admin.",
    schema: { type: "object", properties: { id: S.id("Avenant (ChangeOrder)") }, required: ["id"] },
    appeler: (a) => envoyerAvenantClient(str(a.id)),
  },
  {
    nom: "terrain-projet.avenantPresenterSurPlace",
    module: "projets",
    categorie: "interne",
    description:
      "Présente un avenant CHIFFRÉ au client SUR PLACE (signature sur l'appareil de l'équipe, écran /m/avenant/<id>) : l'avenant passe à ENVOYE et devient « à signer » sur la page de suivi du client. RIEN n'est envoyé (ni courriel ni texto). Un avenant à 0 $ exige sansFrais = true. Signé → ACCEPTE comme une signature en ligne.",
    schema: { type: "object", properties: { id: S.id("Avenant (ChangeOrder)"), sansFrais: S.bool("true = l'avenant est sans frais supplémentaires (montant 0 $ voulu)") }, required: ["id"] },
    appeler: (a) => presenterAvenantSurPlaceProjet(str(a.id), booleen(a.sansFrais)),
  },
  {
    nom: "terrain-projet.avenantRepousserFin",
    module: "projets",
    categorie: "interne",
    description: "Repousse la date de fin du projet de l'impact (jours ouvrables) d'un avenant ACCEPTÉ. Une seule fois par avenant.",
    schema: { type: "object", properties: { id: S.id("Avenant (ChangeOrder)") }, required: ["id"] },
    appeler: (a) => repousserFinAvenant(str(a.id)),
  },
];

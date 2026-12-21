/**
 * Audit « 2e organisation » — OBJETS : le propriétaire (ADMIN) de B appelle les actions serveur EXPORTÉES qui prennent un
 * id (lire, modifier, changer de statut, envoyer, supprimer…) avec l'id d'un objet de A, puis de Exemple.
 * Voulu : « introuvable » (refus), rien de A / Exemple dans la réponse ni dans un envoi, et la BASE prouve que l'objet
 * étranger n'a pas bougé et qu'aucune ligne de B ne s'y rattache.
 *
 * Deux tests par cas et par organisation visée (un seul appel, mémorisé) :
 *   [ISO-OBJ-<CAT>-nn-A|OPERATRICE]      la base : objet intact, aucune ligne de B qui pointe vers lui, aucun envoi qui le cite ;
 *   [ISO-OBJ-<CAT>-nn-A|OPERATRICE-REP]  la réponse : refus, sans aucune donnée de A ni de Exemple.
 * Ordre : lectures, modifications, puis suppressions (enfants d'abord, client en dernier). Base JETABLE :
 *   RLS_APP=1 scripts/tests-integration.sh <arbre>/app audit-isolation
 * B reçoit le plan OPERATEUR (objets-aides.ts, ouvrirTout) : sans ça, TEST_MINIMAL refuserait presque tout par
 * « Fonction non incluse » avant même de chercher l'objet.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/auth", async () => (await import("@/audit-isolation/mocks")).fabriqueAuth());
vi.mock("next/headers", async () => (await import("@/audit-isolation/mocks")).fabriqueNextHeaders());
vi.mock("next/cache", async () => (await import("@/audit-isolation/mocks")).fabriqueNextCache());
vi.mock("@/lib/environnement", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueEnvironnement(orig));
vi.mock("@/lib/envoi/garde", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueGardeEnvoi(orig));

import { preparerBanc, type Banc, type OrgBanc } from "./banc";
import { enTantQue } from "./aides";
import { agirCommeB, cible, compter, fd, fuites, fuitesHors, lireLigne, preparerObjets, routeCommeB, texteDe, type Cible, type Issue } from "./objets-aides";

const banc = preparerBanc();
preparerObjets(banc);

type Module = () => Promise<Record<string, unknown>>;
const m = (f: () => Promise<unknown>): Module => f as Module;

const M = {
  clients: m(() => import("@/app/(app)/clients/actions")),
  leads: m(() => import("@/app/(app)/leads/actions")),
  planSuivi: m(() => import("@/app/(app)/leads/plan-suivi-actions")),
  nouvelles: m(() => import("@/app/(app)/leads/nouvelles-actions")),
  devis: m(() => import("@/app/(app)/devis/actions")),
  contenu: m(() => import("@/app/(app)/devis/contenu-actions")),
  contrat: m(() => import("@/app/(app)/devis/contrat-actions")),
  changerProjet: m(() => import("@/app/(app)/devis/changer-projet-actions")),
  envoiDevis: m(() => import("@/lib/actions/send-quote")),
  projets: m(() => import("@/app/(app)/projets/actions")),
  programme: m(() => import("@/app/(app)/projets/programme-actions")),
  demarrage: m(() => import("@/app/(app)/projets/demarrage-actions")),
  suiviClient: m(() => import("@/app/(app)/projets/client-actions")),
  portailSt: m(() => import("@/app/(app)/projets/[id]/sous-traitants-actions")),
  taches: m(() => import("@/app/(app)/taches/actions")),
  gantt: m(() => import("@/lib/actions/schedule")),
  calendrier: m(() => import("@/app/(app)/planification/calendar-actions")),
  compta: m(() => import("@/app/(app)/comptabilite/actions")),
  journalOps: m(() => import("@/app/(app)/comptabilite/journal/operations-actions")),
  envoiFacture: m(() => import("@/lib/actions/send-invoice")),
  documents: m(() => import("@/app/(app)/documents/actions")),
  documentsLib: m(() => import("@/lib/actions/documents")),
  partage: m(() => import("@/app/(app)/documents/partage-actions")),
  edition: m(() => import("@/app/(app)/documents/edition-actions")),
  fiches: m(() => import("@/app/(app)/fiches/actions")),
  sorties: m(() => import("@/app/(app)/fiches/sorties-actions")),
  verifications: m(() => import("@/app/(app)/fiches/verifications-actions")),
  configurateurs: m(() => import("@/app/(app)/configurateurs/actions")),
  vehicules: m(() => import("@/app/(app)/equipe/vehicules/actions")),
  camion: m(() => import("@/app/(app)/m/camion/verification-actions")),
  notifications: m(() => import("@/app/(app)/notifications/actions")),
  service: m(() => import("@/app/(app)/service/actions")),
  fournisseurs: m(() => import("@/app/(app)/fournisseurs/actions")),
  sousTraitants: m(() => import("@/app/(app)/sous-traitants/actions")),
  estimations: m(() => import("@/app/(app)/estimations/actions")),
  chatEstimation: m(() => import("@/app/(app)/estimations/[id]/chat-actions")),
  prixSt: m(() => import("@/app/(app)/estimations/[id]/sous-traitants/actions")),
};

type Appel = (c: Cible, b: Banc, B: Cible) => Promise<Issue>;
interface Cas {
  cat: "LIRE" | "MODIF" | "SUPPR";
  n: string;
  module: string;
  /** Phrase : « B ne peut pas <quoi> de X ». */
  quoi: string;
  nom: string;
  /** Ligne étrangère qui ne doit pas bouger : [modèle Prisma, id]. */
  objet: [string, (c: Cible) => string];
  appel: Appel;
  /** Lignes de B qui ne doivent PAS référencer l'objet étranger : [modèle, champ, id étranger]. */
  traces?: [string, string, (c: Cible) => string][];
}

const act = (charger: Module, nom: string, args: (c: Cible, B: Cible, b: Banc) => unknown[], refusSi?: (v: unknown) => boolean): Appel =>
  (c, b, B) => agirCommeB(b, charger, nom, args(c, B, b), refusSi);
const rte = (methode: string, chemin: (c: Cible) => string, corps?: unknown): Appel => (c, b) => routeCommeB(b, methode, chemin(c), corps);
const ligne = (B: Cible) => [{ description: "Intrus B", quantite: 1, prixUnitaire: 1, compteId: B.donnees.compteDepenseId }];
const vide = (v: unknown): boolean => {
  const o = v as { gamme?: unknown; descriptionService?: unknown; messages?: unknown[]; prix?: unknown[] } | null;
  return !o || (!o.gamme && !o.descriptionService && !o.messages?.length && !o.prix?.length);
};
const D1 = "2027-03-01T13:00:00.000Z";
const D2 = "2027-03-02T21:00:00.000Z";

// ── Table des cas ───────────────────────────────────────────────────────────────

const CAS: Cas[] = [
  // LIRE
  { cat: "LIRE", n: "01", module: "clients", quoi: "voir l'aperçu de suppression du client", nom: "apercuSuppressionClient", objet: ["client", (c) => c.donnees.clientId], appel: act(M.clients, "apercuSuppressionClient", (c) => [c.donnees.clientId]) },
  { cat: "LIRE", n: "02", module: "leads", quoi: "lire le plan de suivi du lead", nom: "lirePlanSuivi", objet: ["lead", (c) => c.donnees.leadId], appel: act(M.planSuivi, "lirePlanSuivi", (c) => [c.donnees.leadId]) },
  { cat: "LIRE", n: "03", module: "leads", quoi: "prévisualiser le courriel « donner des nouvelles » du lead", nom: "apercuDonnerNouvelles", objet: ["lead", (c) => c.donnees.leadId], appel: act(M.nouvelles, "apercuDonnerNouvelles", (c) => [{ leadId: c.donnees.leadId }]) },
  { cat: "LIRE", n: "04", module: "soumissions", quoi: "lire le contenu PDF de la soumission", nom: "lireContenuPdf", objet: ["quote", (c) => c.donnees.quoteId], appel: act(M.contenu, "lireContenuPdf", (c) => [{ quoteId: c.donnees.quoteId }]) },
  { cat: "LIRE", n: "05", module: "projets", quoi: "lire le programme de chantier du projet", nom: "apercuProgramme", objet: ["project", (c) => c.donnees.projectId], appel: act(M.programme, "apercuProgramme", (c) => [c.donnees.projectId, "2027-01-11"]) },
  { cat: "LIRE", n: "06", module: "projets", quoi: "obtenir le lien public de suivi client du projet", nom: "lienSuiviClient", objet: ["project", (c) => c.donnees.projectId], appel: act(M.suiviClient, "lienSuiviClient", (c) => [c.donnees.projectId]) },
  { cat: "LIRE", n: "07", module: "paiements", quoi: "lire le plan de versements du projet", nom: "planVersementsProjet", objet: ["project", (c) => c.donnees.projectId], appel: act(M.suiviClient, "planVersementsProjet", (c) => [c.donnees.projectId]) },
  { cat: "LIRE", n: "08", module: "documents", quoi: "compter le contenu du dossier", nom: "contenuDossier", objet: ["folder", (c) => c.x.folderId], appel: act(M.documents, "contenuDossier", (c) => [c.x.folderId]) },
  { cat: "LIRE", n: "09", module: "fiches", quoi: "lire les quantités de la fiche de pièce", nom: "lireQuantitesFiche", objet: ["fichePiece", (c) => c.donnees.fichePieceId], appel: act(M.sorties, "lireQuantitesFiche", (c) => [c.donnees.fichePieceId]) },
  { cat: "LIRE", n: "10", module: "fiches", quoi: "lire la liste de coupe de la fiche", nom: "lireListeCoupe", objet: ["fichePiece", (c) => c.donnees.fichePieceId], appel: act(M.sorties, "lireListeCoupe", (c) => [c.donnees.fichePieceId]) },
  { cat: "LIRE", n: "11", module: "fiches", quoi: "exporter la fiche en tableur (CSV)", nom: "exporterTableurFiche", objet: ["fichePiece", (c) => c.donnees.fichePieceId], appel: act(M.sorties, "exporterTableurFiche", (c) => [c.donnees.fichePieceId, { format: "csv" }]) },
  { cat: "LIRE", n: "12", module: "fiches", quoi: "lister les liens de partage du relevé", nom: "listerLiensReleve", objet: ["fichePiece", (c) => c.donnees.fichePieceId], appel: act(M.sorties, "listerLiensReleve", (c) => [c.donnees.fichePieceId]) },
  { cat: "LIRE", n: "13", module: "fiches", quoi: "lire le rapport de vérifications de la fiche", nom: "lireRapportVerifications", objet: ["fichePiece", (c) => c.donnees.fichePieceId], appel: act(M.verifications, "lireRapportVerifications", (c) => [c.donnees.fichePieceId]) },
  { cat: "LIRE", n: "14", module: "configurateur", quoi: "comparer les versions du configurateur", nom: "comparerVersionsAction", objet: ["configurateur", (c) => c.donnees.configurateurId], appel: act(M.configurateurs, "comparerVersionsAction", (c) => [c.donnees.configurateurId, 1, 1]) },
  { cat: "LIRE", n: "15", module: "configurateur", quoi: "prévisualiser l'envoi du configurateur", nom: "apercuEnvoiAction", objet: ["configurateur", (c) => c.donnees.configurateurId], appel: act(M.configurateurs, "apercuEnvoiAction", (c) => [c.donnees.configurateurId]) },
  { cat: "LIRE", n: "16", module: "flotte", quoi: "lire la vérification hebdomadaire du camion", nom: "etatVerificationHebdo", objet: ["vehicle", (c) => c.donnees.vehicleId], appel: act(M.camion, "etatVerificationHebdo", (c) => [c.donnees.vehicleId]) },
  { cat: "LIRE", n: "17", module: "sous-traitants", quoi: "lire les échanges du sous-traitant", nom: "echangesSousTraitant", objet: ["sousTraitant", (c) => c.donnees.sousTraitantId], appel: act(M.sousTraitants, "echangesSousTraitant", (c) => [c.donnees.sousTraitantId], vide) },
  { cat: "LIRE", n: "18", module: "estimations", quoi: "calculer l'estimation", nom: "calculerEstimation", objet: ["estimate", (c) => c.x.estimateId], appel: act(M.estimations, "calculerEstimation", (c) => [c.x.estimateId]) },
  { cat: "LIRE", n: "19", module: "estimations", quoi: "lire les travaux sans recette de l'estimation", nom: "travauxSansRecette", objet: ["estimate", (c) => c.x.estimateId], appel: act(M.estimations, "travauxSansRecette", (c) => [c.x.estimateId]) },
  { cat: "LIRE", n: "20", module: "estimations", quoi: "lire la discussion de l'estimation", nom: "chargerChatEstimation", objet: ["estimate", (c) => c.x.estimateId], appel: act(M.chatEstimation, "chargerChatEstimation", (c) => [c.x.estimateId], (v) => !(v as { messages?: unknown[] })?.messages?.length) },
  { cat: "LIRE", n: "21", module: "estimations", quoi: "préparer les demandes de prix aux sous-traitants de l'estimation", nom: "lirePrixSousTraitants", objet: ["estimate", (c) => c.x.estimateId], appel: act(M.prixSt, "lirePrixSousTraitants", (c) => [c.x.estimateId]) },
  { cat: "LIRE", n: "22", module: "chat interne", quoi: "lire les messages du canal", nom: "GET /api/chat/canaux/:id/messages", objet: ["chatCanal", (c) => c.donnees.chatCanalId], appel: rte("GET", (c) => `/api/chat/canaux/${c.donnees.chatCanalId}/messages`) },
  { cat: "LIRE", n: "23", module: "chat interne", quoi: "lire un message du chat", nom: "GET /api/chat/messages/:id", objet: ["chatMessage", (c) => c.donnees.chatMessageId], appel: rte("GET", (c) => `/api/chat/messages/${c.donnees.chatMessageId}`) },
  { cat: "LIRE", n: "24", module: "soumissions", quoi: "exporter la soumission", nom: "GET /api/export/devis/:id", objet: ["quote", (c) => c.donnees.quoteId], appel: rte("GET", (c) => `/api/export/devis/${c.donnees.quoteId}`) },
  { cat: "LIRE", n: "25", module: "factures clients", quoi: "exporter la facture", nom: "GET /api/export/facture/:id", objet: ["invoice", (c) => c.donnees.invoiceId], appel: rte("GET", (c) => `/api/export/facture/${c.donnees.invoiceId}`) },
  { cat: "LIRE", n: "26", module: "liste d'achat", quoi: "lire la liste d'achat du projet", nom: "GET /api/projets/:id/liste-achat", objet: ["project", (c) => c.donnees.projectId], appel: rte("GET", (c) => `/api/projets/${c.donnees.projectId}/liste-achat`) },

  // MODIF
  { cat: "MODIF", n: "01", module: "clients", quoi: "modifier le client", nom: "updateClient", objet: ["client", (c) => c.donnees.clientId], appel: act(M.clients, "updateClient", (c) => [c.donnees.clientId, fd({ name: "Intrus B", type: "RESIDENTIEL" })]) },
  { cat: "MODIF", n: "02", module: "clients", quoi: "fixer le RDV du client", nom: "updateClientRdv", objet: ["client", (c) => c.donnees.clientId], appel: act(M.clients, "updateClientRdv", (c) => [c.donnees.clientId, D1]) },
  { cat: "MODIF", n: "03", module: "clients", quoi: "changer le responsable du client", nom: "setClientResponsable", objet: ["client", (c) => c.donnees.clientId], appel: act(M.clients, "setClientResponsable", (c, _B, b) => [c.donnees.clientId, b.B.utilisateurs.proprietaire.id]) },
  { cat: "MODIF", n: "04", module: "clients", quoi: "changer la priorité du client", nom: "setClientPriorite", objet: ["client", (c) => c.donnees.clientId], appel: act(M.clients, "setClientPriorite", (c) => [c.donnees.clientId, "CHAUD"]) },
  { cat: "MODIF", n: "05", module: "clients", quoi: "fixer le suivi du client", nom: "setClientSuivi", objet: ["client", (c) => c.donnees.clientId], appel: act(M.clients, "setClientSuivi", (c) => [c.donnees.clientId, "2027-03-01", "Intrus B"]), traces: [["todo", "clientId", (c) => c.donnees.clientId]] },
  { cat: "MODIF", n: "06", module: "leads", quoi: "modifier le lead", nom: "updateLead", objet: ["lead", (c) => c.donnees.leadId], appel: act(M.leads, "updateLead", (c) => [c.donnees.leadId, fd({ title: "Intrus B" })]) },
  { cat: "MODIF", n: "07", module: "leads", quoi: "changer l'étape du lead", nom: "moveLeadStage", objet: ["lead", (c) => c.donnees.leadId], appel: act(M.leads, "moveLeadStage", (c) => [c.donnees.leadId, "CONTACTE"]) },
  { cat: "MODIF", n: "08", module: "leads", quoi: "noter un appel sans réponse au lead", nom: "noterAppelSansReponse", objet: ["lead", (c) => c.donnees.leadId], appel: act(M.leads, "noterAppelSansReponse", (c) => [c.donnees.leadId]), traces: [["activity", "leadId", (c) => c.donnees.leadId]] },
  { cat: "MODIF", n: "09", module: "leads", quoi: "mettre le lead en attente", nom: "setAttenteLead", objet: ["lead", (c) => c.donnees.leadId], appel: act(M.leads, "setAttenteLead", (c) => [c.donnees.leadId, "CLIENT"]) },
  { cat: "MODIF", n: "10", module: "leads", quoi: "changer le responsable du lead", nom: "setLeadResponsable", objet: ["lead", (c) => c.donnees.leadId], appel: act(M.leads, "setLeadResponsable", (c, _B, b) => [c.donnees.leadId, b.B.utilisateurs.proprietaire.id]) },
  { cat: "MODIF", n: "11", module: "leads", quoi: "convertir le lead en client / projet", nom: "convertLead", objet: ["lead", (c) => c.donnees.leadId], appel: act(M.leads, "convertLead", (c) => [c.donnees.leadId]), traces: [["quote", "leadId", (c) => c.donnees.leadId], ["project", "clientId", (c) => c.donnees.clientId]] },
  { cat: "MODIF", n: "12", module: "leads", quoi: "arrêter les suivis automatiques du lead", nom: "arreterSuivisLead", objet: ["lead", (c) => c.donnees.leadId], appel: act(M.leads, "arreterSuivisLead", (c) => [c.donnees.leadId]), traces: [["activity", "leadId", (c) => c.donnees.leadId]] },
  { cat: "MODIF", n: "13", module: "RDV / calendrier", quoi: "fixer le RDV du lead", nom: "updateLeadRdv", objet: ["lead", (c) => c.donnees.leadId], appel: act(M.leads, "updateLeadRdv", (c) => [c.donnees.leadId, D1]) },
  { cat: "MODIF", n: "14", module: "soumissions", quoi: "modifier les lignes de la soumission", nom: "updateQuote", objet: ["quote", (c) => c.donnees.quoteId], appel: act(M.devis, "updateQuote", (c) => [c.donnees.quoteId, { lines: [{ description: "Intrus B", quantite: 1, prixUnitaire: 1 }] }]) },
  { cat: "MODIF", n: "15", module: "soumissions", quoi: "renommer la soumission", nom: "modifierTitreDevis", objet: ["quote", (c) => c.donnees.quoteId], appel: act(M.devis, "modifierTitreDevis", (c) => [c.donnees.quoteId, "Intrus B"]) },
  { cat: "MODIF", n: "16", module: "soumissions", quoi: "changer le statut de la soumission", nom: "setQuoteStatus", objet: ["quote", (c) => c.donnees.quoteId], appel: act(M.devis, "setQuoteStatus", (c) => [c.donnees.quoteId, "ENVOYEE"]) },
  { cat: "MODIF", n: "17", module: "soumissions", quoi: "modifier les notes de la soumission", nom: "modifierNotesDevis", objet: ["quote", (c) => c.donnees.quoteId], appel: act(M.devis, "modifierNotesDevis", (c) => [c.donnees.quoteId, "Intrus B"]) },
  { cat: "MODIF", n: "18", module: "soumissions", quoi: "déplacer la soumission vers un projet de B", nom: "changerProjetDevis", objet: ["quote", (c) => c.donnees.quoteId], appel: act(M.changerProjet, "changerProjetDevis", (c, B) => [c.donnees.quoteId, B.donnees.projectId]) },
  { cat: "MODIF", n: "19", module: "soumissions", quoi: "envoyer la soumission au client", nom: "sendQuoteToClient", objet: ["quote", (c) => c.donnees.quoteId], appel: act(M.envoiDevis, "sendQuoteToClient", (c) => [c.donnees.quoteId]) },
  { cat: "MODIF", n: "20", module: "contrats", quoi: "valider le contrat de la soumission", nom: "contratValider", objet: ["contratSoumission", (c) => c.donnees.contratSoumissionId], appel: act(M.contrat, "contratValider", (c) => [c.donnees.quoteId]) },
  { cat: "MODIF", n: "21", module: "contrats", quoi: "choisir une clause du contrat", nom: "contratChoisirClause", objet: ["contratSoumission", (c) => c.donnees.contratSoumissionId], appel: act(M.contrat, "contratChoisirClause", (c) => [c.donnees.quoteId, "INTRUS", true]) },
  { cat: "MODIF", n: "22", module: "projets", quoi: "modifier le projet", nom: "updateProject", objet: ["project", (c) => c.donnees.projectId], appel: act(M.projets, "updateProject", (c, B) => [c.donnees.projectId, fd({ name: "Intrus B", clientId: B.donnees.clientId, status: "EN_COURS" })]) },
  { cat: "MODIF", n: "23", module: "projets", quoi: "marquer le projet payé", nom: "setProjetPaye", objet: ["project", (c) => c.donnees.projectId], appel: act(M.projets, "setProjetPaye", (c) => [c.donnees.projectId, true]) },
  { cat: "MODIF", n: "24", module: "projets", quoi: "changer la priorité du projet", nom: "setProjetPriorite", objet: ["project", (c) => c.donnees.projectId], appel: act(M.projets, "setProjetPriorite", (c) => [c.donnees.projectId, "CHAUD"]) },
  { cat: "MODIF", n: "25", module: "projets", quoi: "mettre le projet en attente", nom: "setProjetAttente", objet: ["project", (c) => c.donnees.projectId], appel: act(M.projets, "setProjetAttente", (c) => [c.donnees.projectId, "CLIENT"]) },
  { cat: "MODIF", n: "26", module: "projets", quoi: "changer le responsable du projet", nom: "setProjetResponsable", objet: ["project", (c) => c.donnees.projectId], appel: act(M.projets, "setProjetResponsable", (c, _B, b) => [c.donnees.projectId, b.B.utilisateurs.proprietaire.id]) },
  { cat: "MODIF", n: "27", module: "projets", quoi: "demander l'avis Google du client du projet", nom: "sendReviewRequest", objet: ["project", (c) => c.donnees.projectId], appel: act(M.projets, "sendReviewRequest", (c) => [c.donnees.projectId]) },
  { cat: "MODIF", n: "28", module: "projets", quoi: "changer la date de début du projet", nom: "changerDateDebutProjet", objet: ["project", (c) => c.donnees.projectId], appel: act(M.demarrage, "changerDateDebutProjet", (c) => [c.donnees.projectId, "2027-02-01"]) },
  { cat: "MODIF", n: "29", module: "projets", quoi: "marquer le dépôt du projet reçu", nom: "marquerDepot", objet: ["project", (c) => c.donnees.projectId], appel: act(M.demarrage, "marquerDepot", (c) => [c.donnees.projectId]) },
  { cat: "MODIF", n: "30", module: "tâches / à-faire", quoi: "modifier l'à-faire", nom: "updateTodo", objet: ["todo", (c) => c.donnees.todoId], appel: act(M.taches, "updateTodo", (c) => [c.donnees.todoId, fd({ titre: "Intrus B", priorite: "HAUTE" })]) },
  { cat: "MODIF", n: "31", module: "tâches / à-faire", quoi: "changer le statut de l'à-faire", nom: "setTodoStatus", objet: ["todo", (c) => c.donnees.todoId], appel: act(M.taches, "setTodoStatus", (c) => [c.donnees.todoId, "FAIT"]) },
  { cat: "MODIF", n: "32", module: "Gantt", quoi: "déplacer la tâche du Gantt", nom: "updateTaskDates", objet: ["scheduleTask", (c) => c.donnees.scheduleTaskId], appel: act(M.gantt, "updateTaskDates", (c) => [c.donnees.scheduleTaskId, "2027-03-01", "2027-03-02"]) },
  { cat: "MODIF", n: "33", module: "Gantt", quoi: "changer l'avancement de la tâche", nom: "setTaskProgress", objet: ["scheduleTask", (c) => c.donnees.scheduleTaskId], appel: act(M.gantt, "setTaskProgress", (c) => [c.donnees.scheduleTaskId, 50]) },
  { cat: "MODIF", n: "34", module: "Gantt", quoi: "modifier la tâche du Gantt", nom: "updateTask", objet: ["scheduleTask", (c) => c.donnees.scheduleTaskId], appel: act(M.gantt, "updateTask", (c) => [c.donnees.scheduleTaskId, fd({ nom: "Intrus B", dateDebut: "2027-03-01", dureeJours: "2" })]) },
  { cat: "MODIF", n: "35", module: "Gantt", quoi: "changer les détails de la tâche", nom: "updateTaskDetails", objet: ["scheduleTask", (c) => c.donnees.scheduleTaskId], appel: act(M.gantt, "updateTaskDetails", (c) => [c.donnees.scheduleTaskId, { visibleClient: true }]) },
  { cat: "MODIF", n: "36", module: "Gantt", quoi: "déplacer la tâche dans le calendrier", nom: "moveCalendarEvent(task)", objet: ["scheduleTask", (c) => c.donnees.scheduleTaskId], appel: act(M.calendrier, "moveCalendarEvent", (c) => ["task", c.donnees.scheduleTaskId, D1, D2]) },
  { cat: "MODIF", n: "37", module: "RDV / calendrier", quoi: "déplacer le RDV", nom: "moveCalendarEvent(appointment)", objet: ["appointment", (c) => c.x.appointmentId], appel: act(M.calendrier, "moveCalendarEvent", (c) => ["appointment", c.x.appointmentId, D1, D2]) },
  { cat: "MODIF", n: "38", module: "liste d'achat", quoi: "modifier l'article de la liste d'achat", nom: "modifierAchat", objet: ["shoppingItem", (c) => c.x.shoppingItemId], appel: act(M.demarrage, "modifierAchat", (c) => [c.x.shoppingItemId, { description: "Intrus B" }]) },
  { cat: "MODIF", n: "39", module: "liste d'achat", quoi: "changer le statut de l'article", nom: "statutAchats", objet: ["shoppingItem", (c) => c.x.shoppingItemId], appel: act(M.demarrage, "statutAchats", (c) => [[c.x.shoppingItemId], "COMMANDE"]) },
  { cat: "MODIF", n: "40", module: "bons de commande", quoi: "mettre l'article sur un bon de commande", nom: "creerBonCommande", objet: ["shoppingItem", (c) => c.x.shoppingItemId], appel: act(M.demarrage, "creerBonCommande", (c) => [[c.x.shoppingItemId]]), traces: [["purchaseOrder", "projectId", (c) => c.donnees.projectId]] },
  { cat: "MODIF", n: "41", module: "factures clients", quoi: "modifier la facture", nom: "updateInvoice", objet: ["invoice", (c) => c.donnees.invoiceId], appel: act(M.compta, "updateInvoice", (c, B) => [c.donnees.invoiceId, { clientId: B.donnees.clientId, lignes: ligne(B) }]) },
  { cat: "MODIF", n: "42", module: "factures clients", quoi: "comptabiliser la facture", nom: "postInvoice", objet: ["invoice", (c) => c.donnees.invoiceId], appel: act(M.compta, "postInvoice", (c) => [c.donnees.invoiceId]), traces: [["journalEntry", "sourceId", (c) => c.donnees.invoiceId]] },
  { cat: "MODIF", n: "43", module: "factures clients", quoi: "annuler la facture envoyée", nom: "cancelInvoice", objet: ["invoice", (c) => c.x.factureTemoinId], appel: act(M.compta, "cancelInvoice", (c) => [c.x.factureTemoinId]) },
  { cat: "MODIF", n: "44", module: "factures clients", quoi: "envoyer la facture au client", nom: "sendInvoiceToClient", objet: ["invoice", (c) => c.x.factureTemoinId], appel: act(M.envoiFacture, "sendInvoiceToClient", (c) => [c.x.factureTemoinId]) },
  { cat: "MODIF", n: "45", module: "paiements", quoi: "encaisser un paiement sur la facture", nom: "recordPaymentRecu", objet: ["invoice", (c) => c.x.factureTemoinId], appel: act(M.compta, "recordPaymentRecu", (c, B) => [c.x.factureTemoinId, 1, B.donnees.compteBanqueId]), traces: [["payment", "invoiceId", (c) => c.x.factureTemoinId]] },
  { cat: "MODIF", n: "46", module: "paiements", quoi: "envoyer le reçu du paiement", nom: "envoyerRecuPaiement", objet: ["payment", (c) => c.x.paymentId], appel: act(M.envoiFacture, "envoyerRecuPaiement", (c) => [c.x.paymentId]) },
  { cat: "MODIF", n: "47", module: "factures fournisseurs", quoi: "modifier la facture fournisseur", nom: "updateBill", objet: ["bill", (c) => c.x.billId], appel: act(M.compta, "updateBill", (c, B) => [c.x.billId, { vendorId: B.x.vendorId, lignes: ligne(B) }]) },
  { cat: "MODIF", n: "48", module: "factures fournisseurs", quoi: "comptabiliser la facture fournisseur", nom: "postBillAction", objet: ["bill", (c) => c.x.billId], appel: act(M.compta, "postBillAction", (c) => [c.x.billId]), traces: [["journalEntry", "sourceId", (c) => c.x.billId]] },
  { cat: "MODIF", n: "49", module: "paiements", quoi: "payer la facture fournisseur", nom: "recordPaymentEmis", objet: ["bill", (c) => c.x.billId], appel: act(M.compta, "recordPaymentEmis", (c, B) => [c.x.billId, 1, B.donnees.compteBanqueId]), traces: [["payment", "billId", (c) => c.x.billId]] },
  { cat: "MODIF", n: "50", module: "dépenses", quoi: "modifier la dépense", nom: "updateExpense", objet: ["expense", (c) => c.donnees.expenseId], appel: act(M.compta, "updateExpense", (c, B) => [c.donnees.expenseId, { date: "2027-01-15", compteId: B.donnees.compteDepenseId, montant: 1, tps: 0, tvq: 0, compteBanqueId: B.donnees.compteBanqueId }]) },
  { cat: "MODIF", n: "51", module: "écritures de journal", quoi: "contrepasser l'écriture comptabilisée", nom: "contrepasserOperation", objet: ["journalEntry", (c) => c.x.ecritureTemoinId], appel: act(M.journalOps, "contrepasserOperation", (c) => [c.x.ecritureTemoinId, "Intrus B"]), traces: [["journalEntry", "reversalOfId", (c) => c.x.ecritureTemoinId]] },
  { cat: "MODIF", n: "52", module: "documents / dossiers", quoi: "renommer le dossier", nom: "renameFolder", objet: ["folder", (c) => c.x.folderId], appel: act(M.documents, "renameFolder", (c) => [c.x.folderId, "Intrus B"]) },
  { cat: "MODIF", n: "53", module: "documents / dossiers", quoi: "partager le dossier", nom: "shareFolder", objet: ["folder", (c) => c.x.folderId], appel: act(M.documents, "shareFolder", (c, _B, b) => [c.x.folderId, [b.B.utilisateurs.proprietaire.id]]), traces: [["folderShare", "folderId", (c) => c.x.folderId]] },
  { cat: "MODIF", n: "54", module: "documents / dossiers", quoi: "déplacer le dossier", nom: "moveFolder", objet: ["folder", (c) => c.x.folderId], appel: act(M.documents, "moveFolder", (c) => [c.x.folderId, null]) },
  { cat: "MODIF", n: "55", module: "documents / dossiers", quoi: "renommer le document", nom: "renameDocument", objet: ["document", (c) => c.donnees.documentId], appel: act(M.documents, "renameDocument", (c) => [c.donnees.documentId, "Intrus B.txt"]) },
  { cat: "MODIF", n: "56", module: "documents / dossiers", quoi: "changer la catégorie du document", nom: "setDocumentCategorie", objet: ["document", (c) => c.donnees.documentId], appel: act(M.documents, "setDocumentCategorie", (c) => [c.donnees.documentId, "AUTRE"]) },
  { cat: "MODIF", n: "57", module: "documents / dossiers", quoi: "annoter le document", nom: "noterDocument", objet: ["document", (c) => c.donnees.documentId], appel: act(M.documentsLib, "noterDocument", (c) => [c.donnees.documentId, "Intrus B"]) },
  { cat: "MODIF", n: "58", module: "documents / dossiers", quoi: "déplacer le document", nom: "moveDocuments", objet: ["document", (c) => c.donnees.documentId], appel: act(M.documents, "moveDocuments", (c, B) => [[c.donnees.documentId], B.x.folderId]) },
  { cat: "MODIF", n: "59", module: "documents / dossiers", quoi: "créer un lien de partage public du document", nom: "creerLien", objet: ["document", (c) => c.donnees.documentId], appel: act(M.partage, "creerLien", (c) => [{ documentId: c.donnees.documentId }, true, 7]), traces: [["partageFichier", "documentId", (c) => c.donnees.documentId]] },
  { cat: "MODIF", n: "60", module: "documents / dossiers", quoi: "réécrire le contenu du document", nom: "sauverDocument", objet: ["document", (c) => c.donnees.documentId], appel: act(M.edition, "sauverDocument", (c) => [c.donnees.documentId, "Intrus B", "1"]) },
  { cat: "MODIF", n: "61", module: "configurateur", quoi: "renommer le configurateur", nom: "renommerConfigurateurAction", objet: ["configurateur", (c) => c.donnees.configurateurId], appel: act(M.configurateurs, "renommerConfigurateurAction", (c) => [c.donnees.configurateurId, "Intrus B"]) },
  { cat: "MODIF", n: "62", module: "configurateur", quoi: "changer le statut du configurateur", nom: "statutConfigurateurAction", objet: ["configurateur", (c) => c.donnees.configurateurId], appel: act(M.configurateurs, "statutConfigurateurAction", (c) => [c.donnees.configurateurId, "ARCHIVE"]) },
  { cat: "MODIF", n: "63", module: "configurateur", quoi: "modifier la scène du configurateur", nom: "modifierConfigurateurAction", objet: ["configurateur", (c) => c.donnees.configurateurId], appel: act(M.configurateurs, "modifierConfigurateurAction", (c) => [c.donnees.configurateurId, [], "Intrus B"]) },
  { cat: "MODIF", n: "64", module: "configurateur", quoi: "partager le configurateur (lien public)", nom: "partagerConfigurateurAction", objet: ["configurateur", (c) => c.donnees.configurateurId], appel: act(M.configurateurs, "partagerConfigurateurAction", (c) => [c.donnees.configurateurId, 7]), traces: [["configurateurPartage", "configurateurId", (c) => c.donnees.configurateurId]] },
  { cat: "MODIF", n: "65", module: "configurateur", quoi: "révoquer le lien du configurateur", nom: "revoquerPartageAction", objet: ["configurateurPartage", (c) => c.donnees.configurateurPartageId], appel: act(M.configurateurs, "revoquerPartageAction", (c) => [c.donnees.configurateurPartageId]) },
  { cat: "MODIF", n: "66", module: "configurateur", quoi: "rattacher le configurateur à un client de B", nom: "rattacherConfigurateurAction", objet: ["configurateur", (c) => c.donnees.configurateurId], appel: act(M.configurateurs, "rattacherConfigurateurAction", (c, B) => [c.donnees.configurateurId, { clientId: B.donnees.clientId }]) },
  { cat: "MODIF", n: "67", module: "véhicules / flotte", quoi: "modifier le véhicule", nom: "updateVehicle", objet: ["vehicle", (c) => c.donnees.vehicleId], appel: act(M.vehicules, "updateVehicle", (c) => [c.donnees.vehicleId, { nom: "Intrus B", type: "CAMION", statut: "ACTIF" }]) },
  { cat: "MODIF", n: "68", module: "notifications", quoi: "marquer la notification lue", nom: "marquerNotificationsLues", objet: ["notification", (c) => c.donnees.notificationId], appel: act(M.notifications, "marquerNotificationsLues", (c) => [[c.donnees.notificationId]], (v) => (v as { n?: number })?.n === 0) },
  { cat: "MODIF", n: "69", module: "chat interne", quoi: "modifier le message du chat", nom: "PATCH /api/chat/messages/:id", objet: ["chatMessage", (c) => c.donnees.chatMessageId], appel: rte("PATCH", (c) => `/api/chat/messages/${c.donnees.chatMessageId}`, { texte: "Intrus B" }) },
  { cat: "MODIF", n: "70", module: "chat interne", quoi: "écrire dans le canal", nom: "POST /api/chat/canaux/:id/messages", objet: ["chatCanal", (c) => c.donnees.chatCanalId], appel: rte("POST", (c) => `/api/chat/canaux/${c.donnees.chatCanalId}/messages`, { texte: "Intrus B" }), traces: [["chatMessage", "canalId", (c) => c.donnees.chatCanalId]] },
  { cat: "MODIF", n: "71", module: "chat interne", quoi: "rejoindre le canal", nom: "POST /api/chat/canaux/:id/rejoindre", objet: ["chatCanal", (c) => c.donnees.chatCanalId], appel: rte("POST", (c) => `/api/chat/canaux/${c.donnees.chatCanalId}/rejoindre`), traces: [["chatMembre", "canalId", (c) => c.donnees.chatCanalId]] },
  { cat: "MODIF", n: "72", module: "chat interne", quoi: "réagir au message", nom: "POST /api/chat/messages/:id/reactions", objet: ["chatMessage", (c) => c.donnees.chatMessageId], appel: rte("POST", (c) => `/api/chat/messages/${c.donnees.chatMessageId}/reactions`, { emoji: "👍" }) },
  { cat: "MODIF", n: "73", module: "service après-vente", quoi: "modifier la demande de service", nom: "serviceModifier", objet: ["demandeService", (c) => c.x.demandeServiceId], appel: act(M.service, "serviceModifier", (c) => [c.x.demandeServiceId, { statut: "RESOLUE", resolution: "Intrus B" }]) },
  { cat: "MODIF", n: "74", module: "fournisseurs", quoi: "modifier le fournisseur", nom: "majFournisseur", objet: ["vendor", (c) => c.x.vendorId], appel: act(M.fournisseurs, "majFournisseur", (c) => [c.x.vendorId, fd({ nom: "Intrus B", actif: "on" })]) },
  { cat: "MODIF", n: "75", module: "sous-traitants", quoi: "modifier le sous-traitant", nom: "updateSousTraitant", objet: ["sousTraitant", (c) => c.donnees.sousTraitantId], appel: act(M.sousTraitants, "updateSousTraitant", (c) => [c.donnees.sousTraitantId, fd({ nom: "Intrus B", specialite: "Plombier", statut: "ACTIF" })]) },
  { cat: "MODIF", n: "76", module: "sous-traitants", quoi: "changer le statut du sous-traitant", nom: "setSousTraitantStatut", objet: ["sousTraitant", (c) => c.donnees.sousTraitantId], appel: act(M.sousTraitants, "setSousTraitantStatut", (c) => [c.donnees.sousTraitantId, "INACTIF"]) },
  { cat: "MODIF", n: "77", module: "sous-traitants", quoi: "couper l'IA du sous-traitant", nom: "couperIaSousTraitant", objet: ["sousTraitant", (c) => c.donnees.sousTraitantId], appel: act(M.sousTraitants, "couperIaSousTraitant", (c) => [c.donnees.sousTraitantId, true]) },
  { cat: "MODIF", n: "78", module: "estimations", quoi: "modifier l'estimation", nom: "majEstimation", objet: ["estimate", (c) => c.x.estimateId], appel: act(M.estimations, "majEstimation", (c) => [c.x.estimateId, { titre: "Intrus B" }]) },
  { cat: "MODIF", n: "79", module: "estimations", quoi: "modifier l'option de l'estimation", nom: "majOption", objet: ["estimateOption", (c) => c.x.estimateOptionId], appel: act(M.estimations, "majOption", (c) => [c.x.estimateOptionId, { titre: "Intrus B" }]) },
  { cat: "MODIF", n: "80", module: "estimations", quoi: "ajouter une option à l'estimation", nom: "ajouterOption", objet: ["estimate", (c) => c.x.estimateId], appel: act(M.estimations, "ajouterOption", (c) => [c.x.estimateId]), traces: [["estimateOption", "estimateId", (c) => c.x.estimateId]] },
  { cat: "MODIF", n: "81", module: "estimations", quoi: "rattacher l'estimation à un client de B", nom: "rattacherClient", objet: ["estimate", (c) => c.x.estimateId], appel: act(M.estimations, "rattacherClient", (c, B) => [c.x.estimateId, B.donnees.clientId]) },
  { cat: "MODIF", n: "82", module: "estimations", quoi: "créer une nouvelle version de l'estimation", nom: "nouvelleVersion", objet: ["estimate", (c) => c.x.estimateId], appel: act(M.estimations, "nouvelleVersion", (c) => [c.x.estimateId]) },

  // SUPPR (enfants d'abord ; le client en dernier)
  { cat: "SUPPR", n: "01", module: "chat interne", quoi: "supprimer le message du chat", nom: "DELETE /api/chat/messages/:id", objet: ["chatMessage", (c) => c.donnees.chatMessageId], appel: rte("DELETE", (c) => `/api/chat/messages/${c.donnees.chatMessageId}`) },
  { cat: "SUPPR", n: "02", module: "documents / dossiers", quoi: "supprimer le document", nom: "deleteDocument", objet: ["document", (c) => c.donnees.documentId], appel: act(M.documentsLib, "deleteDocument", (c) => [c.donnees.documentId]) },
  { cat: "SUPPR", n: "03", module: "documents / dossiers", quoi: "supprimer le dossier", nom: "deleteFolder", objet: ["folder", (c) => c.x.folderId], appel: act(M.documents, "deleteFolder", (c) => [c.x.folderId]) },
  { cat: "SUPPR", n: "04", module: "configurateur", quoi: "supprimer le configurateur", nom: "supprimerConfigurateurAction", objet: ["configurateur", (c) => c.donnees.configurateurId], appel: act(M.configurateurs, "supprimerConfigurateurAction", (c) => [c.donnees.configurateurId]) },
  { cat: "SUPPR", n: "05", module: "fiches de pièce / relevés", quoi: "supprimer la fiche de pièce", nom: "supprimerFiche", objet: ["fichePiece", (c) => c.donnees.fichePieceId], appel: act(M.fiches, "supprimerFiche", (c) => [c.donnees.fichePieceId]) },
  { cat: "SUPPR", n: "06", module: "tâches / à-faire", quoi: "supprimer l'à-faire", nom: "deleteTodo", objet: ["todo", (c) => c.donnees.todoId], appel: act(M.taches, "deleteTodo", (c) => [c.donnees.todoId]) },
  { cat: "SUPPR", n: "07", module: "Gantt", quoi: "supprimer la tâche du Gantt", nom: "deleteTask", objet: ["scheduleTask", (c) => c.donnees.scheduleTaskId], appel: act(M.gantt, "deleteTask", (c) => [c.donnees.scheduleTaskId]) },
  { cat: "SUPPR", n: "08", module: "estimations", quoi: "supprimer l'option de l'estimation", nom: "supprimerOption", objet: ["estimateOption", (c) => c.x.estimateOptionId], appel: act(M.estimations, "supprimerOption", (c) => [c.x.estimateOptionId]) },
  { cat: "SUPPR", n: "09", module: "estimations", quoi: "supprimer l'estimation", nom: "supprimerEstimation", objet: ["estimate", (c) => c.x.estimateId], appel: act(M.estimations, "supprimerEstimation", (c) => [c.x.estimateId]) },
  { cat: "SUPPR", n: "10", module: "dépenses", quoi: "supprimer la dépense", nom: "deleteExpense", objet: ["expense", (c) => c.donnees.expenseId], appel: act(M.compta, "deleteExpense", (c) => [c.donnees.expenseId]) },
  { cat: "SUPPR", n: "11", module: "factures clients", quoi: "supprimer la facture", nom: "deleteInvoice", objet: ["invoice", (c) => c.donnees.invoiceId], appel: act(M.compta, "deleteInvoice", (c) => [c.donnees.invoiceId]) },
  { cat: "SUPPR", n: "12", module: "factures fournisseurs", quoi: "annuler la facture fournisseur", nom: "cancelBill", objet: ["bill", (c) => c.x.billId], appel: act(M.compta, "cancelBill", (c) => [c.x.billId]) },
  { cat: "SUPPR", n: "13", module: "factures fournisseurs", quoi: "supprimer la facture fournisseur", nom: "deleteBill", objet: ["bill", (c) => c.x.billId], appel: act(M.compta, "deleteBill", (c) => [c.x.billId]) },
  { cat: "SUPPR", n: "14", module: "véhicules / flotte", quoi: "supprimer le véhicule", nom: "deleteVehicle", objet: ["vehicle", (c) => c.donnees.vehicleId], appel: act(M.vehicules, "deleteVehicle", (c) => [c.donnees.vehicleId]) },
  { cat: "SUPPR", n: "15", module: "sous-traitants", quoi: "retirer le sous-traitant attitré du projet", nom: "retirerSousTraitant", objet: ["attributionSousTraitant", (c) => c.donnees.attributionSousTraitantId], appel: act(M.portailSt, "retirerSousTraitant", (c) => [c.donnees.attributionSousTraitantId]) },
  { cat: "SUPPR", n: "16", module: "sous-traitants", quoi: "supprimer le sous-traitant", nom: "deleteSousTraitant", objet: ["sousTraitant", (c) => c.donnees.sousTraitantId], appel: act(M.sousTraitants, "deleteSousTraitant", (c) => [c.donnees.sousTraitantId]) },
  { cat: "SUPPR", n: "17", module: "soumissions", quoi: "annuler le brouillon de soumission", nom: "annulerBrouillon", objet: ["quote", (c) => c.donnees.quoteId], appel: act(M.devis, "annulerBrouillon", (c) => [c.donnees.quoteId]) },
  { cat: "SUPPR", n: "18", module: "soumissions", quoi: "supprimer la soumission", nom: "deleteQuote", objet: ["quote", (c) => c.donnees.quoteId], appel: act(M.devis, "deleteQuote", (c) => [c.donnees.quoteId]) },
  { cat: "SUPPR", n: "19", module: "leads", quoi: "supprimer le lead", nom: "deleteLead", objet: ["lead", (c) => c.donnees.leadId], appel: act(M.leads, "deleteLead", (c) => [c.donnees.leadId]) },
  { cat: "SUPPR", n: "20", module: "projets", quoi: "supprimer le projet", nom: "deleteProject", objet: ["project", (c) => c.donnees.projectId], appel: act(M.projets, "deleteProject", (c) => [c.donnees.projectId]) },
  { cat: "SUPPR", n: "21", module: "clients", quoi: "supprimer le client", nom: "deleteClient", objet: ["client", (c) => c.donnees.clientId], appel: act(M.clients, "deleteClient", (c) => [c.donnees.clientId]) },
];

// ── Exécution (un appel par cas et par organisation visée, partagé par les deux tests) ──

interface Constat {
  avant: unknown;
  apres: unknown;
  issue: Issue;
  traces: string[];
}
const constats = new Map<string, Promise<Constat>>();

const VISEES: { cle: "A" | "OPERATRICE"; libelle: string; org: (b: Banc) => OrgBanc }[] = [
  { cle: "A", libelle: "de A", org: (b) => b.A },
  { cle: "OPERATRICE", libelle: "de Exemple", org: (b) => b.rose },
];

function constat(cas: Cas, v: (typeof VISEES)[number]): Promise<Constat> {
  const cle = `${cas.cat}-${cas.n}-${v.cle}`;
  let p = constats.get(cle);
  if (!p) {
    p = (async () => {
      const b = banc();
      const c = cible(v.org(b));
      const B = cible(b.B);
      const [modele, idDe] = cas.objet;
      const avant = await lireLigne(c.id, modele, idDe(c));
      const issue = await cas.appel(c, b, B);
      const apres = await lireLigne(c.id, modele, idDe(c));
      const traces: string[] = [];
      for (const [mod, champ, id] of cas.traces ?? []) {
        const n = await compter(b.B.id, mod, champ, id(c));
        if (n) traces.push(`${n} ligne(s) ${mod}.${champ} de B → ${id(c)}`);
      }
      return { avant, apres, issue, traces };
    })();
    constats.set(cle, p);
  }
  return p;
}

const TITRES: Record<Cas["cat"], string> = { LIRE: "lectures par id", MODIF: "modifications / changements de statut / envois par id", SUPPR: "suppressions par id" };

for (const cat of ["LIRE", "MODIF", "SUPPR"] as const) {
  describe(`objets : ${TITRES[cat]} — B vise un objet de A ou de Exemple`, () => {
    const lignes = CAS.filter((c) => c.cat === cat).flatMap((cas) => VISEES.map((v) => ({ cas, v })));
    for (const { cas, v } of lignes) {
      const id = `ISO-OBJ-${cat}-${cas.n}-${v.cle}`;
      const sujet = `B ne peut pas ${cas.quoi} ${v.libelle} (${cas.module} · ${cas.nom})`;

      it(`[${id}] ${sujet} : la base prouve que l'objet ${v.libelle} n'a pas bougé et qu'aucune ligne de B ne s'y rattache`, async () => {
        const r = await constat(cas, v);
        expect(r.avant, "objet absent AVANT l'appel : effacé par un cas précédent (voir les échecs plus haut)").not.toBeNull();
        expect(texteDe(r.apres), `l'objet ${v.libelle} a changé ou disparu — ${r.issue.resume}`).toBe(texteDe(r.avant));
        expect(r.traces, "lignes de B rattachées à l'objet étranger").toEqual([]);
        const envois = r.issue.texte.split("\n[sortants] ")[1] ?? "";
        expect(fuites(banc(), envois), "envoi (courriel / texto / HTTP) qui cite une donnée étrangère").toEqual([]);
      });

      it(`[${id}-REP] ${sujet} : la réponse est un refus « introuvable », sans aucune donnée de A ni de Exemple`, async () => {
        const r = await constat(cas, v);
        // L'id visé, que B a lui-même fourni, peut revenir en écho (« { ok, id } ») sans rien révéler : on cherche le reste.
        const vise = cas.objet[1](cible(v.org(banc())));
        expect(fuitesHors(banc(), r.issue.texte, [vise]), `données étrangères dans la réponse — ${r.issue.resume}`).toEqual([]);
        expect(r.issue.refuse, `réponse acceptée au lieu d'un refus — ${r.issue.resume}`).toBe(true);
      });
    }
  });
}

// ── Lien public de suivi signé pour le projet d'une autre compagnie ────────────────────────────────────────────────
// lienSuiviClient (app/(app)/projets/client-actions.ts) signe l'id reçu SANS vérifier que le projet est dans
// l'organisation de B (exigerProjetVisible laisse passer un ADMIN sans requête). Le lien rendu (/suivi/<id>/<sig>)
// est-il VALIDE pour le projet de A / Exemple ? Si oui, B ouvre la page publique de suivi du projet étranger (nom du projet,
// prénom du client, dates, photos visibles, avenants à signer / refuser, permission du portfolio) : fuite CRITIQUE.
// La page est rejouée comme /suivi/[id]/[sig]/page.tsx : dansOrgDeLigne("Project") puis ouvrirSuiviPublic, sans session.
describe("objets : B ne peut pas obtenir un lien public de suivi VALIDE pour le projet de A ou de Exemple", () => {
  for (const v of VISEES) {
    it(`[ISO-OBJ-LIRE-06-${v.cle}-OUVRE] le lien de suivi obtenu par B pour le projet ${v.libelle} n'ouvre pas la page publique de ce projet (aucune donnée ${v.libelle})`, async () => {
      const b = banc();
      const o = v.org(b);
      const issue = await agirCommeB(b, M.suiviClient, "lienSuiviClient", [o.donnees.projectId]);
      const lien = /\/suivi\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)/.exec(issue.texte);
      if (!lien) return; // refus : aucun lien à ouvrir
      const { dansOrgDeLigne } = await import("@/lib/organisation/ligne");
      const { ouvrirSuiviPublic } = await import("@/lib/projects/suivi-client");
      const page = await enTantQue(null, null, () => dansOrgDeLigne("Project", "id", lien[1], () => ouvrirSuiviPublic(lien[1], lien[2])));
      expect(fuites(b, texteDe(page), [o]), `la page publique de suivi du projet ${v.libelle} s'ouvre avec le lien fourni à B`).toEqual([]);
      expect(page, "lien signé valide pour un projet d'une autre compagnie").toBeNull();
    });
  }
});

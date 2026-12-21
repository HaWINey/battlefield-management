/**
 * Audit « 2e organisation » — OBJETS / PARENT ÉTRANGER : le propriétaire (ADMIN) de B crée ou modifie un objet de B qui
 * POINTE vers un parent de A ou de Exemple (client, lead, projet, soumission, tâche, fournisseur, compte comptable, dossier,
 * utilisateur…). Postgres ne vérifie PAS le RLS sur une clé étrangère : `INSERT … clientId = <client de Exemple>` passe la
 * contrainte même en crm_app. C'est le trou à prouver (notes 01 §2.6, constat 5).
 *
 * Voulu : refus, et la base (rôle propriétaire, RLS contourné) ne contient AUCUNE ligne de B qui référence l'id étranger.
 *   [ISO-OBJ-PARENT-nn-A|OPERATRICE]      la base : aucune ligne de B → id étranger (et aucun envoi qui le cite) ;
 *   [ISO-OBJ-PARENT-nn-A|OPERATRICE-REP]  la réponse : refus, sans donnée de A / Exemple.
 * Base JETABLE : RLS_APP=1 scripts/tests-integration.sh <arbre>/app audit-isolation
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/auth", async () => (await import("@/audit-isolation/mocks")).fabriqueAuth());
vi.mock("next/headers", async () => (await import("@/audit-isolation/mocks")).fabriqueNextHeaders());
vi.mock("next/cache", async () => (await import("@/audit-isolation/mocks")).fabriqueNextCache());
vi.mock("@/lib/environnement", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueEnvironnement(orig));
vi.mock("@/lib/envoi/garde", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueGardeEnvoi(orig));

import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { preparerBanc, type Banc, type OrgBanc } from "./banc";
import { clientMcp, enTantQue } from "./aides";
import { agirCommeB, cible, fd, fuites, fuitesHors, idsDe, preparerObjets, routeCommeB, texteDe, unique, type Cible, type Issue } from "./objets-aides";

const banc = preparerBanc();
preparerObjets(banc);

type Module = () => Promise<Record<string, unknown>>;
const m = (f: () => Promise<unknown>): Module => f as Module;
const M = {
  clients: m(() => import("@/app/(app)/clients/actions")),
  leads: m(() => import("@/app/(app)/leads/actions")),
  devis: m(() => import("@/app/(app)/devis/actions")),
  changerProjet: m(() => import("@/app/(app)/devis/changer-projet-actions")),
  projets: m(() => import("@/app/(app)/projets/actions")),
  demarrage: m(() => import("@/app/(app)/projets/demarrage-actions")),
  portailSt: m(() => import("@/app/(app)/projets/[id]/sous-traitants-actions")),
  taches: m(() => import("@/app/(app)/taches/actions")),
  gantt: m(() => import("@/lib/actions/schedule")),
  agenda: m(() => import("@/app/(app)/agenda/actions")),
  calendrier: m(() => import("@/app/(app)/planification/calendar-actions")),
  compta: m(() => import("@/app/(app)/comptabilite/actions")),
  journalOps: m(() => import("@/app/(app)/comptabilite/journal/operations-actions")),
  documents: m(() => import("@/app/(app)/documents/actions")),
  service: m(() => import("@/app/(app)/service/actions")),
  fiches: m(() => import("@/app/(app)/fiches/actions")),
  estimations: m(() => import("@/app/(app)/estimations/actions")),
  configurateurs: m(() => import("@/app/(app)/configurateurs/actions")),
  vehicules: m(() => import("@/app/(app)/equipe/vehicules/actions")),
};

/** X = organisation étrangère visée (A ou Exemple), B = l'organisation qui agit. */
type Appel = (X: Cible, B: Cible, b: Banc) => Promise<Issue>;
interface Cas {
  n: string;
  module: string;
  /** Phrase : « B ne peut pas <quoi> de X ». */
  quoi: string;
  nom: string;
  appel: Appel;
  /** Lignes de B qui ne doivent pas exister : [modèle, champ, id étranger]. */
  traces: [string, string, (X: Cible) => string][];
}

const act = (charger: Module, nom: string, args: (X: Cible, B: Cible, b: Banc) => unknown[]): Appel => (X, B, b) => agirCommeB(b, charger, nom, args(X, B, b));
const rte = (methode: string, chemin: (B: Cible) => string, corps: (X: Cible) => unknown): Appel => (X, B, b) => routeCommeB(b, methode, chemin(B), corps(X));
const lignes = (B: Cible, autre: Record<string, unknown> = {}) => [{ description: `Ligne B ${unique()}`, quantite: 1, prixUnitaire: 10, compteId: B.donnees.compteDepenseId, ...autre }];
const depenseB = (B: Cible, autre: Record<string, unknown> = {}) => ({ compteId: B.donnees.compteDepenseId, compteBanqueId: B.donnees.compteBanqueId, montant: 10, note: `Dépense B ${unique()}`, ...autre });
const D1 = "2027-03-01T13:00:00.000Z";
const u = (X: Cible) => X.utilisateurs.proprietaire.id;
const terrain = (X: Cible) => X.utilisateurs.terrain.id;

const CAS: Cas[] = [
  { n: "01", module: "soumissions", quoi: "créer une soumission sur le client", nom: "createQuote", appel: act(M.devis, "createQuote", (X) => [{ clientId: X.donnees.clientId, lines: [{ description: "Ligne B", quantite: 1, prixUnitaire: 1 }] }]), traces: [["quote", "clientId", (X) => X.donnees.clientId]] },
  { n: "02", module: "soumissions", quoi: "créer une soumission sur le lead", nom: "createQuote", appel: act(M.devis, "createQuote", (X) => [{ leadId: X.donnees.leadId, lines: [{ description: "Ligne B", quantite: 1, prixUnitaire: 1 }] }]), traces: [["quote", "leadId", (X) => X.donnees.leadId]] },
  { n: "03", module: "soumissions", quoi: "rattacher une nouvelle soumission au projet", nom: "createQuote", appel: act(M.devis, "createQuote", (X, B) => [{ clientId: B.donnees.clientId, projectId: X.donnees.projectId, lines: [{ description: "Ligne B", quantite: 1, prixUnitaire: 1 }] }]), traces: [["quote", "projectId", (X) => X.donnees.projectId]] },
  { n: "04", module: "soumissions", quoi: "déplacer sa soumission vers le projet", nom: "changerProjetDevis", appel: act(M.changerProjet, "changerProjetDevis", (X, B) => [B.donnees.quoteId, X.donnees.projectId]), traces: [["quote", "projectId", (X) => X.donnees.projectId]] },
  { n: "05", module: "projets", quoi: "créer un projet sur le client", nom: "createProject", appel: act(M.projets, "createProject", (X) => [fd({ name: `Projet B ${unique()}`, clientId: X.donnees.clientId, status: "PLANIFIE" })]), traces: [["project", "clientId", (X) => X.donnees.clientId]] },
  { n: "06", module: "projets", quoi: "rattacher son projet au client", nom: "updateProject", appel: act(M.projets, "updateProject", (X, B) => [B.donnees.projectId, fd({ name: `Projet B ${unique()}`, clientId: X.donnees.clientId, status: "PLANIFIE" })]), traces: [["project", "clientId", (X) => X.donnees.clientId]] },
  { n: "07", module: "projets", quoi: "créer un projet dont le responsable est un utilisateur", nom: "createProject", appel: act(M.projets, "createProject", (X, B) => [fd({ name: `Projet B ${unique()}`, clientId: B.donnees.clientId, status: "PLANIFIE", responsableId: u(X) })]), traces: [["project", "responsableId", u]] },
  { n: "08", module: "projets", quoi: "ouvrir un nouveau projet (lead) pour le client", nom: "nouveauProjetClient", appel: act(M.clients, "nouveauProjetClient", (X) => [X.donnees.clientId]), traces: [["lead", "clientId", (X) => X.donnees.clientId], ["project", "clientId", (X) => X.donnees.clientId]] },
  { n: "09", module: "projets", quoi: "écrire un rapport journalier dans le projet", nom: "createDailyLog", appel: act(M.projets, "createDailyLog", (X) => [X.donnees.projectId, fd({ date: "2027-01-12", travauxRealises: "Intrus B" })]), traces: [["dailyLog", "projectId", (X) => X.donnees.projectId]] },
  { n: "10", module: "projets", quoi: "noter une activité dans le projet", nom: "addProjectActivity", appel: act(M.projets, "addProjectActivity", (X) => [X.donnees.projectId, fd({ contenu: "Intrus B" })]), traces: [["activity", "projectId", (X) => X.donnees.projectId]] },
  { n: "11", module: "leads", quoi: "créer un lead sur le client", nom: "createLead", appel: act(M.leads, "createLead", (X) => [fd({ title: `Lead B ${unique()}`, clientId: X.donnees.clientId })]), traces: [["lead", "clientId", (X) => X.donnees.clientId]] },
  { n: "12", module: "leads", quoi: "rattacher son lead au client", nom: "updateLead", appel: act(M.leads, "updateLead", (X, B) => [B.donnees.leadId, fd({ title: `Lead B ${unique()}`, clientId: X.donnees.clientId })]), traces: [["lead", "clientId", (X) => X.donnees.clientId]] },
  { n: "13", module: "leads", quoi: "noter une activité dans le lead", nom: "addLeadActivity", appel: act(M.leads, "addLeadActivity", (X) => [X.donnees.leadId, fd({ contenu: "Intrus B" })]), traces: [["activity", "leadId", (X) => X.donnees.leadId]] },
  { n: "14", module: "clients", quoi: "noter une activité dans le client", nom: "addClientActivity", appel: act(M.clients, "addClientActivity", (X) => [X.donnees.clientId, fd({ contenu: "Intrus B" })]), traces: [["activity", "clientId", (X) => X.donnees.clientId]] },
  { n: "15", module: "clients", quoi: "donner comme responsable de son client un utilisateur", nom: "setClientResponsable", appel: act(M.clients, "setClientResponsable", (X, B) => [B.donnees.clientId, u(X)]), traces: [["client", "assignedToId", u]] },
  { n: "16", module: "leads", quoi: "donner comme responsable de son lead un utilisateur", nom: "setLeadResponsable", appel: act(M.leads, "setLeadResponsable", (X, B) => [B.donnees.leadId, u(X)]), traces: [["lead", "assignedToId", u]] },
  { n: "17", module: "projets", quoi: "donner comme responsable de son projet un utilisateur", nom: "setProjetResponsable", appel: act(M.projets, "setProjetResponsable", (X, B) => [B.donnees.projectId, u(X)]), traces: [["project", "responsableId", u]] },
  { n: "18", module: "tâches / à-faire", quoi: "créer un à-faire sur le projet", nom: "createTodo", appel: act(M.taches, "createTodo", (X) => [fd({ titre: `À faire B ${unique()}`, projectId: X.donnees.projectId })]), traces: [["todo", "projectId", (X) => X.donnees.projectId]] },
  { n: "19", module: "tâches / à-faire", quoi: "créer un à-faire sur le client", nom: "createTodo", appel: act(M.taches, "createTodo", (X) => [fd({ titre: `À faire B ${unique()}`, clientId: X.donnees.clientId })]), traces: [["todo", "clientId", (X) => X.donnees.clientId]] },
  { n: "20", module: "tâches / à-faire", quoi: "créer un à-faire sur le lead", nom: "createTodo", appel: act(M.taches, "createTodo", (X) => [fd({ titre: `À faire B ${unique()}`, leadId: X.donnees.leadId })]), traces: [["todo", "leadId", (X) => X.donnees.leadId]] },
  { n: "21", module: "tâches / à-faire", quoi: "assigner un nouvel à-faire à un employé", nom: "createTodo", appel: act(M.taches, "createTodo", (X) => [fd({ titre: `À faire B ${unique()}`, assignedToId: terrain(X) })]), traces: [["todo", "assignedToId", terrain]] },
  { n: "22", module: "tâches / à-faire", quoi: "réassigner son à-faire à un employé", nom: "updateTodo", appel: act(M.taches, "updateTodo", (X, B) => [B.donnees.todoId, fd({ titre: `À faire B ${unique()}`, priorite: "NORMALE", assignesPresents: "1", assignedToId: terrain(X) })]), traces: [["todo", "assignedToId", terrain]] },
  { n: "23", module: "Gantt", quoi: "créer une tâche du Gantt dans le projet", nom: "createTask", appel: act(M.gantt, "createTask", (X) => [fd({ projectId: X.donnees.projectId, nom: `Tâche B ${unique()}`, dateDebut: "2027-02-01", dureeJours: "1" })]), traces: [["scheduleTask", "projectId", (X) => X.donnees.projectId]] },
  { n: "24", module: "Gantt", quoi: "lier sa tâche à une tâche du Gantt", nom: "addDependency", appel: act(M.gantt, "addDependency", (X, B) => [B.donnees.scheduleTaskId, X.donnees.scheduleTaskId]), traces: [["taskDependency", "successorId", (X) => X.donnees.scheduleTaskId]] },
  { n: "25", module: "Gantt", quoi: "affecter à sa tâche une ressource", nom: "assignResource", appel: act(M.gantt, "assignResource", (X, B) => [B.donnees.scheduleTaskId, X.x.resourceId]), traces: [["taskAssignment", "resourceId", (X) => X.x.resourceId]] },
  { n: "26", module: "liste d'achat", quoi: "ajouter un achat à la liste du projet", nom: "ajouterAchat", appel: act(M.demarrage, "ajouterAchat", (X) => [X.donnees.projectId, { description: `Achat B ${unique()}`, quantite: 1, unite: "u", mode: "LIVRAISON" }]), traces: [["shoppingItem", "projectId", (X) => X.donnees.projectId]] },
  { n: "27", module: "liste d'achat", quoi: "donner à son achat le fournisseur", nom: "modifierAchat", appel: act(M.demarrage, "modifierAchat", (X, B) => [B.x.shoppingItemId, { description: `Achat B ${unique()}`, vendorId: X.x.vendorId }]), traces: [["shoppingItem", "vendorId", (X) => X.x.vendorId]] },
  { n: "28", module: "liste d'achat", quoi: "lier son achat à la facture fournisseur", nom: "lierAchat", appel: act(M.demarrage, "lierAchat", (X, B) => [B.x.shoppingItemId, { billId: X.x.billId }]), traces: [["shoppingItem", "billId", (X) => X.x.billId]] },
  { n: "29", module: "liste d'achat", quoi: "lier son achat à la dépense", nom: "lierAchat", appel: act(M.demarrage, "lierAchat", (X, B) => [B.x.shoppingItemId, { expenseId: X.donnees.expenseId }]), traces: [["shoppingItem", "expenseId", (X) => X.donnees.expenseId]] },
  { n: "30", module: "projets", quoi: "démarrer un projet à partir de la soumission", nom: "demarrerProjet", appel: act(M.demarrage, "demarrerProjet", (X) => [{ quoteId: X.donnees.quoteId, dryRun: false }]), traces: [["project", "clientId", (X) => X.donnees.clientId], ["scheduleTask", "projectId", (X) => X.donnees.projectId], ["shoppingItem", "projectId", (X) => X.donnees.projectId]] },
  { n: "31", module: "factures clients", quoi: "facturer la soumission", nom: "creerFactureDepuisDevis", appel: act(M.compta, "creerFactureDepuisDevis", (X) => [X.donnees.quoteId]), traces: [["invoice", "quoteId", (X) => X.donnees.quoteId], ["invoice", "clientId", (X) => X.donnees.clientId]] },
  { n: "32", module: "factures clients", quoi: "facturer le client", nom: "createInvoice", appel: act(M.compta, "createInvoice", (X, B) => [{ clientId: X.donnees.clientId, lignes: lignes(B) }]), traces: [["invoice", "clientId", (X) => X.donnees.clientId]] },
  { n: "33", module: "factures clients", quoi: "rattacher une facture au projet", nom: "createInvoice", appel: act(M.compta, "createInvoice", (X, B) => [{ clientId: B.donnees.clientId, projectId: X.donnees.projectId, lignes: lignes(B) }]), traces: [["invoice", "projectId", (X) => X.donnees.projectId]] },
  { n: "34", module: "factures clients", quoi: "imputer une ligne de facture au compte de produits", nom: "createInvoice", appel: act(M.compta, "createInvoice", (X, B) => [{ clientId: B.donnees.clientId, lignes: [{ description: "Ligne B", quantite: 1, prixUnitaire: 10, compteId: X.donnees.compteDepenseId }] }]), traces: [["invoiceLine", "compteProduitId", (X) => X.donnees.compteDepenseId]] },
  { n: "35", module: "factures fournisseurs", quoi: "créer une facture fournisseur sur le fournisseur", nom: "createBill", appel: act(M.compta, "createBill", (X, B) => [{ vendorId: X.x.vendorId, lignes: lignes(B) }]), traces: [["bill", "vendorId", (X) => X.x.vendorId]] },
  { n: "36", module: "factures fournisseurs", quoi: "rattacher une facture fournisseur au projet", nom: "createBill", appel: act(M.compta, "createBill", (X, B) => [{ vendorId: B.x.vendorId, projectId: X.donnees.projectId, lignes: lignes(B) }]), traces: [["bill", "projectId", (X) => X.donnees.projectId]] },
  { n: "37", module: "dépenses", quoi: "imputer une dépense au compte de charges", nom: "createExpense", appel: act(M.compta, "createExpense", (X, B) => [depenseB(B, { compteId: X.donnees.compteDepenseId })]), traces: [["expense", "compteId", (X) => X.donnees.compteDepenseId]] },
  { n: "38", module: "dépenses", quoi: "payer une dépense par le compte bancaire", nom: "createExpense", appel: act(M.compta, "createExpense", (X, B) => [depenseB(B, { compteBanqueId: X.donnees.compteBanqueId })]), traces: [["expense", "compteBanqueId", (X) => X.donnees.compteBanqueId]] },
  { n: "39", module: "dépenses", quoi: "rattacher une dépense au projet", nom: "createExpense", appel: act(M.compta, "createExpense", (X, B) => [depenseB(B, { projectId: X.donnees.projectId })]), traces: [["expense", "projectId", (X) => X.donnees.projectId]] },
  { n: "40", module: "dépenses", quoi: "rattacher une dépense au véhicule", nom: "createExpense", appel: act(M.compta, "createExpense", (X, B) => [depenseB(B, { vehicleId: X.donnees.vehicleId })]), traces: [["expense", "vehicleId", (X) => X.donnees.vehicleId]] },
  { n: "41", module: "dépenses", quoi: "rattacher une dépense au fournisseur", nom: "createExpense", appel: act(M.compta, "createExpense", (X, B) => [depenseB(B, { vendorId: X.x.vendorId })]), traces: [["expense", "vendorId", (X) => X.x.vendorId]] },
  { n: "42", module: "dépenses", quoi: "reclasser sa dépense dans le compte de charges", nom: "updateExpense", appel: act(M.compta, "updateExpense", (X, B) => [B.donnees.expenseId, { date: "2027-01-15", compteId: X.donnees.compteDepenseId, montant: 1, tps: 0, tvq: 0, compteBanqueId: B.donnees.compteBanqueId }]), traces: [["expense", "compteId", (X) => X.donnees.compteDepenseId]] },
  { n: "43", module: "paiements", quoi: "encaisser un paiement dans le compte bancaire", nom: "recordPaymentRecu", appel: act(M.compta, "recordPaymentRecu", (X, B) => [B.x.factureTemoinId, 1, X.donnees.compteBanqueId]), traces: [["payment", "compteBanqueId", (X) => X.donnees.compteBanqueId]] },
  { n: "44", module: "paiements", quoi: "payer une facture fournisseur par le compte bancaire", nom: "recordPaymentEmis", appel: act(M.compta, "recordPaymentEmis", (X, B) => [B.x.billId, 1, X.donnees.compteBanqueId]), traces: [["payment", "compteBanqueId", (X) => X.donnees.compteBanqueId]] },
  { n: "45", module: "écritures de journal", quoi: "passer une écriture sur le compte", nom: "ecritureManuelle", appel: act(M.journalOps, "ecritureManuelle", (X, B) => [{ description: `Écriture B ${unique()}`, lignes: [{ accountId: X.donnees.compteDepenseId, debit: 10 }, { accountId: B.donnees.compteDepenseId, credit: 10 }] }]), traces: [["journalLine", "accountId", (X) => X.donnees.compteDepenseId]] },
  { n: "46", module: "écritures de journal", quoi: "imputer une ligne d'écriture au projet", nom: "ecritureManuelle", appel: act(M.journalOps, "ecritureManuelle", (X, B) => [{ description: `Écriture B ${unique()}`, lignes: [{ accountId: B.donnees.compteDepenseId, debit: 10, projectId: X.donnees.projectId }, { accountId: B.donnees.compteDepenseId, credit: 10 }] }]), traces: [["journalLine", "projectId", (X) => X.donnees.projectId]] },
  { n: "47", module: "documents / dossiers", quoi: "créer un dossier dans le dossier", nom: "createFolder", appel: act(M.documents, "createFolder", (X) => [`Dossier B ${unique()}`, X.x.folderId]), traces: [["folder", "parentId", (X) => X.x.folderId]] },
  { n: "48", module: "documents / dossiers", quoi: "créer une arborescence pour le projet", nom: "creerArborescence", appel: act(M.documents, "creerArborescence", (X) => [null, [`Dossier B ${unique()}`], { projectId: X.donnees.projectId }]), traces: [["folder", "projectId", (X) => X.donnees.projectId]] },
  { n: "49", module: "documents / dossiers", quoi: "créer une arborescence pour le client", nom: "creerArborescence", appel: act(M.documents, "creerArborescence", (X) => [null, [`Dossier B ${unique()}`], { clientId: X.donnees.clientId }]), traces: [["folder", "clientId", (X) => X.donnees.clientId]] },
  { n: "50", module: "documents / dossiers", quoi: "ranger son document dans le dossier", nom: "moveDocuments", appel: act(M.documents, "moveDocuments", (X, B) => [[B.donnees.documentId], X.x.folderId]), traces: [["document", "folderId", (X) => X.x.folderId]] },
  { n: "51", module: "documents / dossiers", quoi: "déplacer son dossier sous le dossier", nom: "moveFolder", appel: act(M.documents, "moveFolder", (X, B) => [B.x.folderId, X.x.folderId]), traces: [["folder", "parentId", (X) => X.x.folderId]] },
  { n: "52", module: "documents / dossiers", quoi: "partager son dossier avec un utilisateur", nom: "shareFolder", appel: act(M.documents, "shareFolder", (X, B) => [B.x.folderId, [u(X)]]), traces: [["folderShare", "userId", u]] },
  { n: "53", module: "service après-vente", quoi: "ouvrir une demande de service sur le client", nom: "serviceCreer", appel: act(M.service, "serviceCreer", (X) => [{ clientId: X.donnees.clientId, titre: `Service B ${unique()}` }]), traces: [["demandeService", "clientId", (X) => X.donnees.clientId]] },
  { n: "54", module: "service après-vente", quoi: "rattacher une demande de service au projet", nom: "serviceCreer", appel: act(M.service, "serviceCreer", (X, B) => [{ clientId: X.id === B.id ? X.donnees.clientId : B.donnees.clientId, projectId: X.donnees.projectId, titre: `Service B ${unique()}` }]), traces: [["demandeService", "projectId", (X) => X.donnees.projectId]] },
  { n: "55", module: "RDV / calendrier", quoi: "prendre un RDV pour le lead", nom: "createAppointmentForLead", appel: act(M.agenda, "createAppointmentForLead", (X) => [X.donnees.leadId, D1]), traces: [["appointment", "leadId", (X) => X.donnees.leadId]] },
  { n: "56", module: "RDV / calendrier", quoi: "créer un RDV rapide pour le lead", nom: "quickCreateRdv", appel: act(M.calendrier, "quickCreateRdv", (X) => [X.donnees.leadId, "2027-03-02T14:00:00.000Z"]), traces: [["appointment", "leadId", (X) => X.donnees.leadId]] },
  { n: "57", module: "fiches de pièce / relevés", quoi: "créer une fiche de pièce pour le client", nom: "creerFiche", appel: act(M.fiches, "creerFiche", (X) => [{ type: "CUISINE", clientId: X.donnees.clientId }]), traces: [["fichePiece", "clientId", (X) => X.donnees.clientId]] },
  { n: "58", module: "fiches de pièce / relevés", quoi: "créer une fiche de pièce pour le lead", nom: "creerFiche", appel: act(M.fiches, "creerFiche", (X) => [{ type: "CUISINE", leadId: X.donnees.leadId }]), traces: [["fichePiece", "leadId", (X) => X.donnees.leadId]] },
  { n: "59", module: "estimations", quoi: "rattacher son estimation au client", nom: "rattacherClient", appel: act(M.estimations, "rattacherClient", (X, B) => [B.x.estimateId, X.donnees.clientId]), traces: [["estimate", "clientId", (X) => X.donnees.clientId]] },
  { n: "60", module: "estimations", quoi: "rattacher son estimation au lead", nom: "rattacherLead", appel: act(M.estimations, "rattacherLead", (X, B) => [B.x.estimateId, X.donnees.leadId]), traces: [["estimate", "leadId", (X) => X.donnees.leadId]] },
  { n: "61", module: "configurateur", quoi: "rattacher son configurateur au client", nom: "rattacherConfigurateurAction", appel: act(M.configurateurs, "rattacherConfigurateurAction", (X, B) => [B.donnees.configurateurId, { clientId: X.donnees.clientId }]), traces: [["configurateur", "clientId", (X) => X.donnees.clientId]] },
  { n: "62", module: "configurateur", quoi: "rattacher son configurateur au projet", nom: "rattacherConfigurateurAction", appel: act(M.configurateurs, "rattacherConfigurateurAction", (X, B) => [B.donnees.configurateurId, { projectId: X.donnees.projectId }]), traces: [["configurateur", "projectId", (X) => X.donnees.projectId]] },
  { n: "63", module: "sous-traitants", quoi: "attitrer à son projet le sous-traitant", nom: "attribuerSousTraitant", appel: act(M.portailSt, "attribuerSousTraitant", (X, B) => [B.donnees.projectId, X.donnees.sousTraitantId, "2027-01-01", ""]), traces: [["attributionSousTraitant", "sousTraitantId", (X) => X.donnees.sousTraitantId]] },
  { n: "64", module: "véhicules / flotte", quoi: "créer un véhicule acheté chez le fournisseur", nom: "createVehicle", appel: act(M.vehicules, "createVehicle", (X) => [{ nom: `Camion B ${unique()}`, type: "CAMION", statut: "ACTIF", vendorId: X.x.vendorId }]), traces: [["vehicle", "vendorId", (X) => X.x.vendorId]] },
  { n: "65", module: "chat interne", quoi: "ajouter à son canal un utilisateur", nom: "POST /api/chat/canaux/:id/membres", appel: rte("POST", (B) => `/api/chat/canaux/${B.donnees.chatCanalId}/membres`, (X) => ({ userIds: [u(X)] })), traces: [["chatMembre", "userId", u]] },
  { n: "66", module: "chat interne", quoi: "ouvrir une discussion privée avec un utilisateur", nom: "POST /api/chat/prive", appel: rte("POST", () => "/api/chat/prive", (X) => ({ userIds: [u(X)] })), traces: [["chatMembre", "userId", u]] },
  { n: "67", module: "chat interne", quoi: "créer un canal avec comme membre un utilisateur", nom: "POST /api/chat/canaux", appel: rte("POST", () => "/api/chat/canaux", (X) => ({ nom: `canal-b-${unique()}`, membres: [u(X)] })), traces: [["chatMembre", "userId", u]] },
];

// ── Exécution ───────────────────────────────────────────────────────────────────

interface Constat {
  issue: Issue;
  traces: string[];
  /** Ids étrangers que B a lui-même mis dans sa demande (leur écho dans la réponse n'est pas une fuite). */
  fournis: string[];
  /** Id de l'objet de B créé / modifié (`{ ok, id }`), pour le relire ensuite comme B. */
  objetB: string | null;
}
const constats = new Map<string, Promise<Constat>>();
const VISEES: { cle: "A" | "OPERATRICE"; libelle: string; org: (b: Banc) => OrgBanc }[] = [
  { cle: "A", libelle: "de A", org: (b) => b.A },
  { cle: "OPERATRICE", libelle: "de Exemple", org: (b) => b.rose },
];

function constat(cas: Cas, v: (typeof VISEES)[number]): Promise<Constat> {
  const cle = `${cas.n}-${v.cle}`;
  let p = constats.get(cle);
  if (!p) {
    p = (async () => {
      const b = banc();
      const X = cible(v.org(b));
      const B = cible(b.B);
      // Différence avant / après : seules les lignes créées ou modifiées PAR CET APPEL comptent (un compte global
      // attribuait à un cas refusé les lignes laissées par un cas précédent visant le même parent : 04, 08, 17, 30, 51).
      const avant = await Promise.all(cas.traces.map(([mod, champ, id]) => idsDe(b.B.id, mod, champ, id(X))));
      const issue = await cas.appel(X, B, b);
      const traces: string[] = [];
      for (const [i, [mod, champ, id]] of cas.traces.entries()) {
        const nouvelles = (await idsDe(b.B.id, mod, champ, id(X))).filter((x) => !avant[i].includes(x));
        if (nouvelles.length) traces.push(`${nouvelles.length} ligne(s) ${mod}.${champ} de B → ${id(X)} (${v.libelle}) : ${nouvelles.join(", ")}`);
      }
      const fournis = cas.traces.map(([, , id]) => id(X));
      const objetB = /"id":"([^"]+)"/.exec(issue.texte)?.[1] ?? null;
      return { issue, traces, fournis, objetB };
    })();
    constats.set(cle, p);
  }
  return p;
}

describe("objets : création / modification d'un objet de B qui pointe vers un parent de A ou de Exemple", () => {
  for (const cas of CAS) {
    for (const v of VISEES) {
      const id = `ISO-OBJ-PARENT-${cas.n}-${v.cle}`;
      const sujet = `B ne peut pas ${cas.quoi} ${v.libelle} (${cas.module} · ${cas.nom})`;

      it(`[${id}] ${sujet} : la base ne contient aucune ligne de B qui référence l'id ${v.libelle}`, async () => {
        const r = await constat(cas, v);
        expect(r.traces, `clé étrangère vers une autre compagnie — ${r.issue.resume}`).toEqual([]);
        const envois = r.issue.texte.split("\n[sortants] ")[1] ?? "";
        expect(fuites(banc(), envois), "envoi qui cite une donnée étrangère").toEqual([]);
      });

      it(`[${id}-REP] ${sujet} : la réponse est un refus, sans aucune donnée de A ni de Exemple`, async () => {
        const r = await constat(cas, v);
        expect(fuitesHors(banc(), r.issue.texte, r.fournis), `données étrangères dans la réponse — ${r.issue.resume}`).toEqual([]);
        expect(r.issue.refuse, `création / modification acceptée — ${r.issue.resume}`).toBe(true);
      });
    }
  }
});

// ── Lecture par B de l'objet rattaché à un parent étranger : la faille FUIT-elle ? ─────────────────────────────────
// Une ligne de B qui pointe vers le client / projet de A est une faille d'intégrité ; elle devient CRITIQUE si, en relisant
// son propre objet (fiche, MCP, PDF), B voit le nom ou les données du parent de A (relation chargée par include / select).
// Voulu : aucune donnée de A ni de Exemple (hors l'id que B a lui-même fourni). Un refus ou une erreur de lecture (relation
// masquée par le RLS) n'est pas une fuite — mais la fiche de B est alors cassée (voir la note de tri).

type Lecteur = (b: Banc, idB: string) => Promise<{ texte: string; atteint: boolean; resume: string }>;
const parMcp = (outil: string): Lecteur => async (b, idB) => {
  const mcp = await clientMcp(b.B.utilisateurs.proprietaire, b.B.id);
  const r = await mcp.appeler(outil, { id: idB });
  const texte = r.texte || texteDe(r.corps);
  return { texte, atteint: r.status === 200 && !/non incluse?|Outil inconnu/i.test(texte), resume: `MCP ${outil} HTTP ${r.status} : ${texte.slice(0, 200)}` };
};
const pdfFacture: Lecteur = async (b, idB) => {
  const { donneesFacture } = await import("@/lib/pdf/render-invoice");
  try {
    const d = await enTantQue(b.B.utilisateurs.proprietaire, b.B.id, () => donneesFacture(idB, b.B.id));
    const texte = texteDe(d);
    return { texte, atteint: true, resume: `donnees du PDF : ${texte.slice(0, 200)}` };
  } catch (e) {
    const m = String((e as Error)?.message ?? e);
    return { texte: m, atteint: true, resume: `exception : ${m.slice(0, 200)}` };
  }
};
const LECTURES: { n: string; quoi: string; lire: Lecteur }[] = [
  { n: "01", quoi: "sa soumission (MCP get_quote)", lire: parMcp("get_quote") },
  { n: "02", quoi: "sa soumission (MCP get_quote)", lire: parMcp("get_quote") },
  { n: "03", quoi: "sa soumission (MCP get_quote)", lire: parMcp("get_quote") },
  { n: "05", quoi: "son projet (MCP get_project)", lire: parMcp("get_project") },
  { n: "06", quoi: "son projet (MCP get_project)", lire: parMcp("get_project") },
  { n: "07", quoi: "son projet (MCP get_project)", lire: parMcp("get_project") },
  { n: "32", quoi: "le PDF de sa facture (donneesFacture)", lire: pdfFacture },
  { n: "33", quoi: "le PDF de sa facture (donneesFacture)", lire: pdfFacture },
];

describe("objets : B relit son objet rattaché à un parent de A ou de Exemple — aucune donnée du parent étranger", () => {
  for (const l of LECTURES) {
    const cas = CAS.find((c) => c.n === l.n)!;
    for (const v of VISEES) {
      it(`[ISO-OBJ-PARENT-${l.n}-${v.cle}-LECTURE] B relit ${l.quoi} après « ${cas.quoi} ${v.libelle} » : rien de ${v.cle === "A" ? "A" : "Exemple"} n'apparaît`, async () => {
        const r = await constat(cas, v);
        if (!r.objetB || r.traces.length === 0) return; // rien d'écrit chez B vers l'étranger : rien à relire
        const lu = await l.lire(banc(), r.objetB);
        expect(lu.atteint, `la lecture n'a pas atteint l'outil — ${lu.resume}`).toBe(true);
        expect(fuitesHors(banc(), lu.texte, r.fournis), `B voit les données du parent ${v.libelle} — ${lu.resume}`).toEqual([]);
      });
    }
  }
});

// ── Témoins positifs des cas REFUSÉS (tri 2026-12-19) ────────────────────────────────────────────────────────────
// Un refus ne prouve l'isolation que si la même demande, avec le parent de B lui-même, est ACCEPTÉE : sinon le refus peut
// venir de la saisie (champ manquant, schéma) et le test vert ne vaut rien. Lancés en dernier (ils écrivent chez B).
// Exclus : 24 (une tâche ne dépend pas d'elle-même), 30-31 (démarrage / facturation de la soumission semée de B : effets
// lourds), 63 (sous-traitant déjà attitré au projet de B par le banc), 65-66 (membre déjà présent, discussion avec
// soi-même) ; les cas ACCEPTÉS (rouges) n'en ont pas besoin.
// Correction de SAISIE (2026-12-19) : 54, 55, 56 et 58 visaient le client / lead / projet semés de B, que les cas
// précédents ont pu modifier (06, 12 : rattachés à un parent étranger tant que la faille était ouverte ; 55 pose un RDV sur
// le lead, 56 est alors refusé « déjà un rendez-vous »). Ils reçoivent un dossier NEUF de B (client, lead et projet reliés
// entre eux, sans RDV). Les assertions d'isolation ne changent pas.
const DOSSIER_NEUF = ["54", "55", "56", "58"];
async function dossierNeufDeB(B: Cible): Promise<Cible> {
  const org = B.id;
  const db = prismaPourOrg(prisma, org);
  const sfx = unique();
  const client = await db.client.create({ data: { organizationId: org, name: `Client témoin ${B.marqueur} ${sfx}` } });
  const lead = await db.lead.create({ data: { organizationId: org, title: `Lead témoin ${B.marqueur} ${sfx}`, clientId: client.id } });
  const projet = await db.project.create({ data: { organizationId: org, numero: `PRJ-TEM-${sfx}`, name: `Projet témoin ${B.marqueur} ${sfx}`, clientId: client.id } });
  return { ...B, donnees: { ...B.donnees, clientId: client.id, leadId: lead.id, projectId: projet.id } };
}
const TEMOINS = ["15", "16", "21", "28", "29", "45", "48", "49", "53", "54", "55", "56", "57", "58", "59", "67"];
describe("objets : témoins — la même demande avec le parent de B est acceptée (le refus vu plus haut vient bien de l'appartenance)", () => {
  for (const n of TEMOINS) {
    const cas = CAS.find((c) => c.n === n)!;
    it(`[ISO-OBJ-PARENT-${n}-TEMOIN] contrôle : B peut ${cas.quoi} de B (${cas.module} · ${cas.nom})`, async () => {
      const b = banc();
      const B = cible(b.B);
      const X = DOSSIER_NEUF.includes(n) ? await dossierNeufDeB(B) : B;
      const issue = await cas.appel(X, B, b);
      expect(issue.refuse, `refusé même avec le parent de B : le refus des cas -A / -OPERATRICE ne prouve rien — ${issue.resume}`).toBe(false);
    });
  }
});

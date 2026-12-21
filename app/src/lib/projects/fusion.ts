/**
 * Fusion de deux projets d'un même client (demande de l'admin, 2026-12-17 ; chantiers/fusion-projets/SPEC.md §3.1).
 * Cas type : une 2e soumission signée pour le même chantier a ouvert un 2e projet (lib/projects/start.ts, assurerProjet).
 *
 * `apercuFusion` (lecture seule) : ce qui sera déplacé PAR TABLE, revenu, coût prévu, dates, à-faire en double, alertes.
 * `fusionnerProjets` : UNE transaction (une erreur = rien ne change) qui déplace TOUT ce qui pointe vers le projet absorbé
 * vers le projet gardé, puis supprime le projet absorbé SEULEMENT si le recompte de toutes les colonnes de
 * COLONNES_PROJET donne zéro (la suppression ne sert jamais à « nettoyer » par cascade).
 *
 * Décisions de l'admin (2026-12-17) : refus si l'absorbé a de la comptabilité (une écriture comptabilisée ne change jamais de
 * projet, déclencheur journal_line_immuable) ; les deux en ont = « intervention comptable » ; le projet absorbé, vidé,
 * est supprimé ; l'aperçu alerte si son lien public de suivi a (peut-être) déjà été envoyé au client.
 * RIEN n'est envoyé au client. Montants signés, PDF et liens de signature : inchangés (ils dépendent de la soumission).
 * Règles pures : fusion-regles.ts. Modèle suivi : lib/doublons/fusion.ts.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { journal } from "@/lib/journal";
import { formatDateQuebec } from "@/lib/utils";
import { combler } from "@/lib/doublons/fusion";
import { calculerRevenu } from "./revenu";
import { soumissionsSigneesParProjet } from "./soumissions-signees";
import { versJour } from "./calendrier";
import {
  aRetenirFusion,
  cleJobReecrite,
  cleSanteReecrite,
  cleVideoReecrite,
  datesFusion,
  dedoublerTodos,
  fusionnerCodes,
  fusionnerPostes,
  nomJalonAjout,
  normaliser,
  refPrefixee,
  refusFusion,
  texteChronologie,
  type TodoFusion,
} from "./fusion-regles";

type Db = PrismaClient | Prisma.TransactionClient;

// ── Colonnes qui portent un id de projet (vérifiées par fusion.test.ts contre le schéma) ─────────────────────────────

export type Traitement = "deplacee" | "a_part" | "ignoree";
export interface ColonneProjet {
  modele: string;
  colonne: string;
  traitement: Traitement;
  /** Pourquoi / comment (traitée à part, ignorée), ou préparation faite avant le déplacement. */
  raison?: string;
}

/**
 * TOUTES les colonnes du schéma qui contiennent un id de Project. « deplacee » = UPDATE … SET col = gardé (après la
 * préparation éventuelle notée dans `raison`) ; « a_part » = traitement propre ; chacune est RECOMPTÉE avant la
 * suppression du projet absorbé (il doit rester zéro ligne).
 */
export const COLONNES_PROJET: ColonneProjet[] = [
  { modele: "Quote", colonne: "projectId", traitement: "deplacee", raison: "montants signés, PDF et lien de signature inchangés" },
  { modele: "Folder", colonne: "projectId", traitement: "deplacee", raison: "dossiers racine du même nom fusionnés avant ; dossier sous-traitants rattaché à celui du gardé" },
  { modele: "Document", colonne: "projectId", traitement: "deplacee" },
  { modele: "Activity", colonne: "projectId", traitement: "deplacee" },
  { modele: "ScheduleTask", colonne: "projectId", traitement: "deplacee", raison: "sourceRef du plan préfixé ajout:<quoteId>: avant ; dépendances et affectations suivent leurs tâches" },
  { modele: "Todo", colonne: "projectId", traitement: "deplacee", raison: "sourceRef du plan préfixé ; doublons d'à-faire génériques et demande d'avis retirés avant" },
  { modele: "Reminder", colonne: "projectId", traitement: "deplacee" },
  { modele: "DailyLog", colonne: "projectId", traitement: "deplacee" },
  { modele: "TimeClockEntry", colonne: "projectId", traitement: "deplacee", raison: "refus si un pointage est comptabilisé (écriture MAIN_OEUVRE)" },
  { modele: "ChangeOrder", colonne: "projectId", traitement: "deplacee" },
  { modele: "CostCode", colonne: "projectId", traitement: "deplacee", raison: "même code des deux côtés : celui du gardé est gardé, celui de l'absorbé supprimé après rebranchement" },
  { modele: "BudgetItem", colonne: "projectId", traitement: "deplacee", raison: "même poste des deux côtés : additionné dans celui du gardé, puis synchroniserBudget" },
  { modele: "PurchaseOrder", colonne: "projectId", traitement: "deplacee" },
  { modele: "PunchListItem", colonne: "projectId", traitement: "deplacee" },
  { modele: "SelectionProjet", colonne: "projectId", traitement: "deplacee", raison: "sélections du client : suivent le projet gardé (tâche et article liés par leur id, déplacés avec)" },
  { modele: "FeuilleEquipe", colonne: "projectId", traitement: "deplacee", raison: "feuilles d'équipe (lignes suivent) ; une feuille du même jour des deux côtés fait échouer la fusion (unicité projet + jour), rien n'est perdu" },
  { modele: "ConditionDebut", colonne: "projectId", traitement: "deplacee", raison: "conditions du début des travaux (Info-Excavation, permis…) : suivent le projet gardé" },
  { modele: "BilletTransport", colonne: "projectId", traitement: "deplacee", raison: "billets de transport / de pesée : suivent le projet gardé (lien à la facture fournisseur inchangé)" },
  { modele: "ReleveCompteur", colonne: "projectId", traitement: "deplacee", raison: "relevés du compteur d'une machine faits sur ce chantier : suivent le projet gardé" },
  { modele: "JournalLine", colonne: "projectId", traitement: "a_part", raison: "jamais touchée : refus de la fusion si l'absorbé en a (décision 1)" },
  { modele: "Invoice", colonne: "projectId", traitement: "deplacee", raison: "brouillons seulement : une facture non brouillon refuse la fusion" },
  { modele: "InvoiceLine", colonne: "projectId", traitement: "deplacee", raison: "lignes de brouillons seulement (refus sinon)" },
  { modele: "Bill", colonne: "projectId", traitement: "a_part", raison: "refus de la fusion si l'absorbé en a (décision 1)" },
  { modele: "BillLine", colonne: "projectId", traitement: "a_part", raison: "refus de la fusion si l'absorbé en a (décision 1)" },
  { modele: "Expense", colonne: "projectId", traitement: "a_part", raison: "refus de la fusion si l'absorbé en a (décision 1)" },
  { modele: "RecurringExpense", colonne: "projectId", traitement: "deplacee", raison: "modèle de dépense, pas une écriture" },
  { modele: "EvenementAgenda", colonne: "projectId", traitement: "deplacee" },
  { modele: "ContentPost", colonne: "projectId", traitement: "deplacee" },
  { modele: "FichePiece", colonne: "projectId", traitement: "deplacee" },
  { modele: "PlancheMateriaux", colonne: "projectId", traitement: "deplacee" },
  { modele: "AttributionSousTraitant", colonne: "projectId", traitement: "deplacee", raison: "les sous-traitants de l'absorbé voient ensuite le dossier du gardé (alerte)" },
  { modele: "SignalementChantier", colonne: "projectId", traitement: "deplacee" },
  { modele: "ShoppingItem", colonne: "projectId", traitement: "deplacee", raison: "sourceRef du plan préfixé avant" },
  { modele: "ProjectEquipmentNeed", colonne: "projectId", traitement: "deplacee", raison: "sourceRef du plan préfixé avant" },
  { modele: "ProjectStart", colonne: "projectId", traitement: "a_part", raison: "plan du gardé gardé, celui de l'absorbé supprimé après report ; repris tel quel si le gardé n'en a pas" },
  { modele: "DemandeService", colonne: "projectId", traitement: "deplacee" },
  { modele: "Configurateur", colonne: "projectId", traitement: "deplacee" },
  { modele: "PlanMaison", colonne: "projectId", traitement: "deplacee" },
  // Colonnes SANS clé étrangère (rien ne les nettoierait : déplacées explicitement).
  { modele: "RegistreSst", colonne: "projectId", traitement: "deplacee", raison: "sans clé étrangère" },
  { modele: "Appointment", colonne: "projectId", traitement: "deplacee", raison: "sans clé étrangère" },
  { modele: "TaskProductivityObservation", colonne: "projectId", traitement: "deplacee", raison: "sans clé étrangère" },
  { modele: "EnvoiVideo", colonne: "projectId", traitement: "deplacee", raison: "sans clé étrangère ; cleAuto projet:<id>:<moment> réécrite avant si pas de doublon" },
  { modele: "ConfigurateurSignature", colonne: "projectId", traitement: "deplacee", raison: "sans clé étrangère" },
  { modele: "RecuScan", colonne: "projetIndiqueId", traitement: "deplacee", raison: "sans clé étrangère (file des reçus)" },
];

/**
 * Champs du modèle Project et ce que la fusion en fait (vérifié contre le schéma par fusion.test.ts). Références hors
 * colonnes traitées aussi : ScheduledJob.payload (projectId, key), AppSetting projets:sante:<id>, EnvoiVideo.cleAuto,
 * Notification.href (/projets/<id>). Laissées telles quelles (historique) : AuditLog.entityId, jobs déjà exécutés.
 */
export const CHAMPS_PROJET: Record<string, string> = {
  id: "gardé ; l'absorbé est supprimé à la fin",
  organizationId: "même entreprise (prismaPourOrg)",
  numero: "celui du gardé",
  name: "celui du gardé",
  clientId: "même client exigé (refus sinon)",
  leadId: "celui du gardé, sinon celui de l'absorbé",
  status: "celui du gardé, jamais changé (aucun certificat, aucun termineLe)",
  secteur: "celui du gardé, sinon celui de l'absorbé",
  typeVideoForce: "celui du gardé, sinon celui de l'absorbé",
  termineLe: "celui du gardé (déclencheur en base)",
  dateDebut: "la plus tôt des deux",
  dateFin: "la plus tard des deux",
  budget: "synchroniserBudget s'il y a un budget interne ; sinon somme des deux",
  address: "celle du gardé, sinon celle de l'absorbé",
  city: "celle du gardé, sinon celle de l'absorbé",
  lat: "celle du gardé, sinon celle de l'absorbé",
  lng: "celle du gardé, sinon celle de l'absorbé",
  geofenceRayonM: "celui du gardé, sinon celui de l'absorbé",
  notifClient: "celui du gardé",
  retenuePct: "celle du gardé (la retenue de l'absorbé n'est pas reprise ; ses factures déjà émises restent telles quelles)",
  heureArrivee: "celle du gardé",
  paye: "payé seulement si les deux l'étaient (alerte sinon)",
  payeAt: "celle du gardé si le projet reste payé",
  rappelsPaiement: "celui du gardé (rappels de l'absorbé annulés, alerte)",
  description: "celle du gardé + celle de l'absorbé si différente",
  responsableId: "celui du gardé, sinon celui de l'absorbé",
  attenteDe: "ceux du gardé, sinon ceux de l'absorbé (en bloc avec attenteNote / attenteDepuis)",
  attenteNote: "avec attenteDe",
  attenteDepuis: "avec attenteDe",
  priorite: "celle du gardé",
  dossierSousTraitantsId: "celui du gardé (celui de l'absorbé devient son sous-dossier), sinon celui de l'absorbé",
  aRetenir: "les deux listes bout à bout",
  chatCanalId: "celui du gardé (canal de l'absorbé archivé avec un dernier message), sinon celui de l'absorbé",
  archivedAt: "refus si l'un des deux est archivé",
  renduFinalId: "celui du gardé, sinon celui de l'absorbé (alerte si les deux)",
  installe: "celle du gardé, sinon celle de l'absorbé (alerte si les deux)",
  portfolio: "celui du gardé, sinon celui de l'absorbé (alerte si les deux)",
  createdAt: "celle du gardé",
  updatedAt: "automatique",
};

const delegue = (modele: string) => modele.charAt(0).toLowerCase() + modele.slice(1);
type Delegue = {
  updateMany: (a: { where: Record<string, unknown>; data: Record<string, unknown> }) => Promise<{ count: number }>;
  count: (a: { where: Record<string, unknown> }) => Promise<number>;
};
const table = (c: Db, modele: string) => (c as unknown as Record<string, Delegue>)[delegue(modele)];

/** Lignes qui pointent vers le projet, par « Modèle.colonne » (toutes les colonnes de COLONNES_PROJET). */
async function compter(c: Db, projectId: string, filtre: (x: ColonneProjet) => boolean = () => true): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const x of COLONNES_PROJET.filter(filtre)) {
    const n = await table(c, x.modele).count({ where: { [x.colonne]: projectId } });
    if (n > 0) out[x.colonne === "projectId" ? x.modele : `${x.modele}.${x.colonne}`] = n;
  }
  return out;
}

// ── Lectures communes à l'aperçu et à la fusion ───────────────────────────────────────────────────────────────────

const SELECT_PROJET = {
  id: true, name: true, clientId: true, leadId: true, status: true, secteur: true, typeVideoForce: true, dateDebut: true, dateFin: true, budget: true,
  address: true, city: true, lat: true, lng: true, geofenceRayonM: true, paye: true, payeAt: true, rappelsPaiement: true, description: true,
  responsableId: true, attenteDe: true, attenteNote: true, attenteDepuis: true, dossierSousTraitantsId: true, aRetenir: true, chatCanalId: true,
  archivedAt: true, renduFinalId: true, installe: true, portfolio: true,
} as const;

const pl = (n: number, s: string, p = `${s}s`) => `${n} ${n > 1 ? p : s}`;

/** Comptabilité d'un projet (décision 1) : ce qui empêche ses lignes de changer de projet. Vide = aucune. */
async function comptabilite(c: Db, projectId: string): Promise<string[]> {
  const [lignes, factures, lignesFacture, factFourn, lignesFourn, depenses, paiements, pointages] = await Promise.all([
    c.journalLine.count({ where: { projectId } }),
    c.invoice.findMany({ where: { projectId, statut: { not: "BROUILLON" } }, select: { numero: true } }),
    c.invoiceLine.count({ where: { projectId, invoice: { statut: { not: "BROUILLON" } } } }),
    c.bill.findMany({ where: { projectId }, select: { numero: true } }),
    c.billLine.count({ where: { projectId } }),
    c.expense.count({ where: { projectId } }),
    c.payment.count({ where: { OR: [{ invoice: { projectId } }, { bill: { projectId } }] } }),
    c.timeClockEntry.findMany({ where: { projectId }, select: { id: true } }),
  ]);
  const mainOeuvre = pointages.length ? await c.journalEntry.count({ where: { sourceType: "MAIN_OEUVRE", sourceId: { in: pointages.map((p) => p.id) } } }) : 0;
  const r: string[] = [];
  if (lignes) r.push(pl(lignes, "ligne d'écriture comptable", "lignes d'écritures comptables"));
  if (factures.length) r.push(`${pl(factures.length, "facture client")} (${factures.map((f) => f.numero).join(", ")})`);
  else if (lignesFacture) r.push(pl(lignesFacture, "ligne de facture client", "lignes de factures clients"));
  if (factFourn.length) r.push(`${pl(factFourn.length, "facture fournisseur", "factures fournisseurs")} (${factFourn.map((f) => f.numero).join(", ")})`);
  else if (lignesFourn) r.push(pl(lignesFourn, "ligne de facture fournisseur", "lignes de factures fournisseurs"));
  if (depenses) r.push(pl(depenses, "dépense"));
  if (paiements) r.push(pl(paiements, "paiement"));
  if (mainOeuvre) r.push(pl(mainOeuvre, "heure pointée comptabilisée", "pointages comptabilisés"));
  return r;
}

/** Le lien public de suivi de l'absorbé a-t-il été envoyé au client ? Certain s'il y a une trace, sinon « possible ». */
async function alerteLienSuivi(c: Db, p: { id: string; name: string }): Promise<string> {
  const { MARQUE_ACTIVITE_AVIS } = await import("./avis");
  const [acts, ps] = await Promise.all([
    c.activity.findMany({
      where: {
        projectId: p.id,
        OR: [
          { contenu: { startsWith: "Lien de suivi envoyé" } },
          { contenu: { startsWith: MARQUE_ACTIVITE_AVIS } },
          { type: "COURRIEL", contenu: { contains: "pour signature" } },
          { contenu: { contains: `/suivi/${p.id}` } },
        ],
      },
      orderBy: { createdAt: "asc" },
      select: { contenu: true, createdAt: true },
    }),
    c.projectStart.findUnique({ where: { projectId: p.id }, select: { courrielConfirmationStatut: true, courrielConfirmationLe: true, courrielConfirmationCopie: true } }),
  ]);
  const traces = acts.map((a) => `${formatDateQuebec(a.createdAt)} : ${a.contenu.slice(0, 80)}`);
  const confirmation = ps?.courrielConfirmationStatut === "ENVOYE";
  if (confirmation && JSON.stringify(ps?.courrielConfirmationCopie ?? "").includes(`/suivi/${p.id}`)) traces.unshift(`courriel de confirmation du ${formatDateQuebec(ps?.courrielConfirmationLe ?? null)}`);
  if (traces.length) return `LIEN DE SUIVI ENVOYÉ : le client a reçu le lien public de « ${p.name} » (${traces.join(" ; ")}). Ce lien ne fonctionnera plus après la fusion : lui envoyer celui du projet gardé.`;
  if (confirmation) return `Lien de suivi POSSIBLEMENT envoyé : le courriel de confirmation de « ${p.name} » est parti (sa copie ne permet pas de le confirmer). Après la fusion, ce lien ne fonctionne plus.`;
  return `Lien de suivi possiblement donné : aucune trace d'envoi pour « ${p.name} », mais le lien a pu être copié depuis la fiche ou le connecteur. Après la fusion, il ne fonctionne plus.`;
}

type DecisionJob = { id: string; type: string; action: "REECRIRE" | "ANNULER"; payload?: Record<string, unknown>; raison: string; envoiClient?: boolean; quand?: Date | null };
const TYPES_A_CLE = ["PROGRAMME_CHANTIER", "NOTIF_CHANTIER"];

/** Jobs dont l'exécution écrit au CLIENT (texto, courriel) : en attente sur le projet absorbé, ils sont TOUJOURS annulés. */
const TYPES_ENVOI_CLIENT = ["NOTIF_CHANTIER", "DEPOT_RAPPEL", "COURRIEL_CONFIRMATION", "RAPPEL_PAIEMENT", "ENVOI_VIDEO", "NOUVELLES_CLIENT"];
const LIBELLE_ENVOI: Record<string, string> = {
  NOTIF_CHANTIER: "texto au client la veille d'une journée de chantier",
  DEPOT_RAPPEL: "rappel de dépôt",
  COURRIEL_CONFIRMATION: "courriel de confirmation de signature",
  RAPPEL_PAIEMENT: "rappel de paiement au client",
  ENVOI_VIDEO: "vidéo planifiée pour le client",
  NOUVELLES_CLIENT: "nouvelles du chantier au client",
};

/**
 * Jobs qui visent le projet absorbé. Décision de l'admin (2026-12-17) : AUCUN envoi au client ne survit à une fusion — tout
 * envoi en attente du projet absorbé est annulé, même quand son plan est repris par le projet gardé (les à-faire restent).
 * Seuls les jobs internes (programme de l'équipe, portfolio) sont réécrits pour le gardé ; l'historique déjà exécuté garde
 * sa clé de jour réécrite (une seule notification par jour et par projet).
 */
async function decisionsJobs(c: Db, g: string, a: string): Promise<DecisionJob[]> {
  const videosPlanifiees = (await c.envoiVideo.findMany({ where: { projectId: a, statut: "PLANIFIE" }, select: { id: true } })).map((v) => v.id);
  const [jobsA, jobsG, jobsVideo] = await Promise.all([
    c.scheduledJob.findMany({ where: { OR: [{ payload: { path: ["projectId"], equals: a } }, { payload: { path: ["key"], string_starts_with: `${a}:` } }] }, select: { id: true, type: true, status: true, payload: true, runAt: true } }),
    c.scheduledJob.findMany({ where: { OR: [{ payload: { path: ["projectId"], equals: g } }, { payload: { path: ["key"], string_starts_with: `${g}:` } }] }, select: { id: true, type: true, status: true, payload: true } }),
    videosPlanifiees.length
      ? c.scheduledJob.findMany({ where: { type: "ENVOI_VIDEO", status: "PENDING", OR: videosPlanifiees.map((id) => ({ payload: { path: ["envoiId"], equals: id } })) }, select: { id: true, type: true, status: true, payload: true, runAt: true } })
      : Promise.resolve([]),
  ]);
  const obj = (p: unknown) => (p && typeof p === "object" && !Array.isArray(p) ? (p as Record<string, unknown>) : {});
  const enAttenteG = (type: string) => jobsG.some((j) => j.type === type && j.status === "PENDING");
  const out: DecisionJob[] = [];
  const vus = new Set<string>();
  for (const j of [...jobsA, ...jobsVideo]) {
    if (vus.has(j.id)) continue;
    vus.add(j.id);
    const p = obj(j.payload);
    const enAttente = j.status === "PENDING";
    const avecProjet = p.projectId === a ? { projectId: g } : {};
    const interne = j.type === "PROGRAMME_CHANTIER" || j.type === "PORTFOLIO_3D";
    if (enAttente && !interne) {
      // Envoi au client (ou type inconnu, traité comme tel par prudence) : annulé, jamais déplacé.
      out.push({ id: j.id, type: j.type, action: "ANNULER", envoiClient: true, quand: j.runAt, raison: TYPES_ENVOI_CLIENT.includes(j.type) ? `${LIBELLE_ENVOI[j.type]} : aucun envoi au client ne survit à une fusion` : "envoi lié au projet absorbé (type inconnu) : annulé par prudence" });
      continue;
    }
    if (TYPES_A_CLE.includes(j.type)) {
      // Clé « <projet>:<jour> » : garde l'idempotence (une seule notification / un seul programme par jour et par projet).
      const cle = cleJobReecrite(p.key, a, g);
      const doublon = !!cle && jobsG.some((x) => x.type === j.type && obj(x.payload).key === cle);
      if (cle && !doublon) out.push({ id: j.id, type: j.type, action: "REECRIRE", payload: { ...p, ...avecProjet, key: cle }, raison: `clé ${cle}` });
      else if (enAttente) out.push({ id: j.id, type: j.type, action: "ANNULER", raison: cle ? "le projet gardé a déjà le sien pour ce jour" : "sans clé de jour" });
      // Déjà exécuté avec un doublon chez le gardé : historique, laissé tel quel.
      continue;
    }
    if (!enAttente) continue; // historique : déjà exécuté, laissé tel quel
    // Reste : PORTFOLIO_3D en attente (préparation interne).
    if (!enAttenteG(j.type)) out.push({ id: j.id, type: j.type, action: "REECRIRE", payload: { ...p, ...avecProjet }, raison: "préparation interne du portfolio" });
    else out.push({ id: j.id, type: j.type, action: "ANNULER", raison: "le projet gardé a déjà le sien" });
  }
  // Vidéos planifiées sans job retrouvé : la ligne elle-même est annulée à la fusion (voir fusionnerProjets).
  return out;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/** Tout ce que la fusion va faire, lu par `c` (client de l'entreprise ou transaction). Rien n'est écrit. */
async function analyser(c: Db, garderId: string, absorberId: string) {
  const [g, a] = await Promise.all([
    garderId ? c.project.findUnique({ where: { id: garderId }, select: SELECT_PROJET }) : null,
    absorberId ? c.project.findUnique({ where: { id: absorberId }, select: SELECT_PROJET }) : null,
  ]);
  const base = { garderId, absorberId, garde: g, absorbe: a, comptaGarde: [] as string[], comptaAbsorbe: [] as string[] };
  const refusSimple = refusFusion(base);
  if (refusSimple || !g || !a) return { refus: refusSimple ?? "Projet introuvable." } as const;
  const [comptaGarde, comptaAbsorbe] = await Promise.all([comptabilite(c, g.id), comptabilite(c, a.id)]);
  const refus = refusFusion({ ...base, comptaGarde, comptaAbsorbe });
  if (refus) return { refus } as const;

  const [psG, psA, todos, signees, factures, avenants, attributions, origine3d] = await Promise.all([
    c.projectStart.findUnique({ where: { projectId: g.id } }),
    c.projectStart.findUnique({ where: { projectId: a.id } }),
    c.todo.findMany({ where: { projectId: { in: [g.id, a.id] } }, select: { id: true, titre: true, sourceRef: true, origine: true, statut: true, echeance: true, projectId: true } }),
    soumissionsSigneesParProjet(c, [g.id, a.id]),
    c.invoice.findMany({ where: { projectId: { in: [g.id, a.id] } }, select: { sousTotal: true, statut: true } }),
    c.changeOrder.findMany({ where: { projectId: { in: [g.id, a.id] } }, select: { montant: true, status: true } }),
    c.attributionSousTraitant.findMany({ where: { projectId: a.id }, select: { sousTraitant: { select: { nom: true } } } }),
    c.shoppingItem.count({ where: { projectId: a.id, origine: "CONFIGURATEUR_3D" } }),
  ]);
  const quoteA = psA ? await c.quote.findUnique({ where: { id: psA.quoteId }, select: { id: true, numero: true } }) : null;
  const planRepris = !!psA && !psG;
  const todosFusion: TodoFusion[] = todos.map((t) => ({ id: t.id, titre: t.titre, sourceRef: t.sourceRef, origine: t.origine, statut: t.statut, echeance: t.echeance, cote: t.projectId === g.id ? "G" : "A" }));
  const doublons = dedoublerTodos(todosFusion);
  const jobs = await decisionsJobs(c, g.id, a.id);
  const dates = datesFusion(g, a);

  const soumissions = [...(signees.get(g.id) ?? []), ...(signees.get(a.id) ?? [])];
  const revenu = calculerRevenu({
    factures: factures.map((f) => ({ sousTotal: Number(f.sousTotal), statut: f.statut })),
    soumissions: soumissions.map((q) => ({ id: q.id, numero: q.numero, status: "ACCEPTE", sousTotal: q.sousTotal, signedAt: q.signedAt, createdAt: q.createdAt })),
    quoteIdDuPlan: psG?.quoteId ?? psA?.quoteId ?? null,
    avenants: avenants.map((x) => ({ montant: Number(x.montant), status: x.status })),
    termine: g.status === "TERMINE",
  });

  const alertes: string[] = [];
  if (psG && psA) alertes.push(`Deux plans de démarrage : celui de « ${g.name} » est gardé ; les tâches, achats, équipement et à-faire du plan de « ${a.name} » sont repris comme un ajout de ${quoteA?.numero ?? "sa soumission"} (préfixe ajout:), dates inchangées.`);
  if (psG && psA && psA.acompteMontant != null) alertes.push(psA.acompteRecuLe ? `Dépôt de ${r2(Number(psA.acompteMontant)).toFixed(2)} $ de « ${a.name} » déjà reçu (noté dans la chronologie).` : `Dépôt de ${r2(Number(psA.acompteMontant)).toFixed(2)} $ de « ${a.name} » PAS encore reçu : son à-faire est gardé, à marquer à la main (le rapprochement automatique ne suit que le dépôt du plan gardé).`);
  alertes.push(await alerteLienSuivi(c, a));
  if (g.chatCanalId && a.chatCanalId && g.chatCanalId !== a.chatCanalId) alertes.push(`Deux canaux de chat : celui de « ${g.name} » est gardé ; celui de « ${a.name} » est archivé avec un dernier message (rien n'est effacé).`);
  if (g.renduFinalId && a.renduFinalId && g.renduFinalId !== a.renduFinalId) alertes.push(`Deux rendus finaux : celui de « ${g.name} » est gardé (l'autre reste dans les fichiers).`);
  if (g.installe != null && a.installe != null) alertes.push("Les deux projets ont une fiche « installé » : celle du gardé est gardée.");
  if (g.portfolio != null && a.portfolio != null) alertes.push("Les deux projets ont un portfolio : celui du gardé est gardé.");
  if (g.paye !== a.paye) alertes.push(`Un seul des deux projets est marqué payé : le projet fusionné sera marqué ${g.paye && a.paye ? "payé" : "NON payé"}.`);
  if (a.rappelsPaiement && !g.rappelsPaiement) alertes.push(`« ${a.name} » avait des rappels de paiement au client : annulés, à réactiver sur le projet gardé si voulu.`);
  if (a.status !== g.status) alertes.push(`Statuts différents (${g.status} gardé, ${a.status} absorbé) : le statut du gardé ne change pas.`);
  const nomsSt = [...new Set(attributions.map((x) => x.sousTraitant.nom))];
  if (nomsSt.length) alertes.push(`Sous-traitants de « ${a.name} » (${nomsSt.join(", ")}) : ils verront le dossier partagé du projet gardé${g.dossierSousTraitantsId ? " (et ceux du gardé verront celui de l'absorbé, rangé dedans)" : ""}.`);
  else if (g.dossierSousTraitantsId && a.dossierSousTraitantsId) alertes.push(`Le dossier partagé avec les sous-traitants de « ${a.name} » devient un sous-dossier de celui du gardé : les sous-traitants du gardé le verront.`);
  if (origine3d) alertes.push(`${pl(origine3d, "article")} de liste d'achat de « ${a.name} » viennent du configurateur 3D : la prochaine synchro 3D du projet gardé peut les modifier.`);
  // Jobs regroupés par type, action et raison (un chantier peut en avoir des dizaines).
  const groupes = new Map<string, number>();
  for (const j of jobs) {
    const k = `Jobs ${j.type} ${j.action === "REECRIRE" ? "réécrits pour le projet gardé" : "annulés"} (${j.raison})`;
    groupes.set(k, (groupes.get(k) ?? 0) + 1);
  }
  for (const [k, n] of groupes) alertes.push(`${k} : ${n}.`);

  return { refus: null, g, a, psG, psA, quoteA, planRepris, doublons, jobs, dates, revenuHT: revenu.montant, alertes } as const;
}

type Analyse = Exclude<Awaited<ReturnType<typeof analyser>>, { refus: string }>;

export type ResultatFusion =
  | { ok: false; error: string }
  | {
      ok: true;
      applique: boolean;
      garde: { id: string; nom: string };
      absorbe: { id: string; nom: string };
      /** Lignes déplacées (ou à déplacer) par table. */
      deplaces: Record<string, number>;
      revenuHT: number;
      coutPrevu: number | null;
      /** Aperçu : somme des coûts prévus des deux projets (le vrai total est recalculé après la fusion). */
      coutPrevuEstime: boolean;
      dateDebut: string | null;
      dateFin: string | null;
      todosRetires: { id: string; titre: string; raison: string }[];
      /** Envois au client en attente sur le projet absorbé : tous annulés par la fusion (aucun ne survit). */
      envoisAnnules: { type: string; libelle: string; prevuLe: string | null }[];
      alertes: string[];
    };

async function coutPrevu(organizationId: string, ids: string[]): Promise<number | null> {
  return avecOrganisation(organizationId, async () => {
    const { lireBudgetProjet } = await import("./budget");
    const vals = (await Promise.all(ids.map((id) => lireBudgetProjet(id)))).map((b) => b?.coutPrevu).filter((x): x is number => typeof x === "number");
    return vals.length ? r2(vals.reduce((s, x) => s + x, 0)) : null;
  });
}

/** Aperçu de la fusion (dryRun) : rien n'est écrit. */
export async function apercuFusion(organizationId: string, garderId: string, absorberId: string): Promise<ResultatFusion> {
  const db = prismaPourOrg(prisma, organizationId);
  const an = await analyser(db, garderId, absorberId);
  if (an.refus !== null) return { ok: false, error: an.refus };
  const deplaces = await compter(db, an.a.id, (x) => x.traitement === "deplacee");
  if (an.psA) deplaces.ProjectStart = 1;
  return {
    ok: true, applique: false, garde: { id: an.g.id, nom: an.g.name }, absorbe: { id: an.a.id, nom: an.a.name }, deplaces,
    revenuHT: an.revenuHT, coutPrevu: await coutPrevu(organizationId, [an.g.id, an.a.id]), coutPrevuEstime: true,
    dateDebut: an.dates.dateDebut ? versJour(an.dates.dateDebut) : null, dateFin: an.dates.dateFin ? versJour(an.dates.dateFin) : null,
    todosRetires: an.doublons.retirer, envoisAnnules: envoisAnnulesDe(an.jobs), alertes: an.alertes,
  };
}

function envoisAnnulesDe(jobs: DecisionJob[]): { type: string; libelle: string; prevuLe: string | null }[] {
  return jobs.filter((j) => j.envoiClient).map((j) => ({ type: j.type, libelle: LIBELLE_ENVOI[j.type] ?? "envoi lié au projet absorbé", prevuLe: j.quand ? j.quand.toISOString() : null }));
}

class ErreurFusion extends Error {}

function erreurLisible(e: unknown): string {
  if (e instanceof ErreurFusion) return `${e.message} Rien n'a été changé.`;
  const m = (e as Error)?.message ?? String(e);
  if (/duplicate key|unique/i.test(m)) return "Fusion impossible : les deux projets ont chacun un élément qui ne peut exister qu'une fois. Rien n'a été changé.";
  return `Fusion impossible : ${m.slice(0, 200)}. Rien n'a été changé.`;
}

/** Dossier d'un lot de portfolio ({ lot: { dossierId } }) : jamais fusionné (le lot le désigne). */
function dossiersDuPortfolio(p: unknown): string[] {
  if (!p || typeof p !== "object") return [];
  return Object.values(p as Record<string, unknown>).flatMap((v) => (v && typeof v === "object" && typeof (v as { dossierId?: unknown }).dossierId === "string" ? [(v as { dossierId: string }).dossierId] : []));
}

/** Options réservées aux tests d'intégration (point d'injection dans la transaction). */
export interface OptionsFusion {
  avantRecompte?: (tx: Prisma.TransactionClient) => Promise<void>;
}

/**
 * Fusion réelle : déplace tout vers `garderId` puis supprime `absorberId`, dans UNE transaction. Aucun envoi au client.
 */
export async function fusionnerProjets(organizationId: string, userId: string | null, garderId: string, absorberId: string, o: OptionsFusion = {}): Promise<ResultatFusion> {
  const db = prismaPourOrg(prisma, organizationId);
  const pre = await analyser(db, garderId, absorberId);
  if (pre.refus !== null) return { ok: false, error: pre.refus };
  const qui = userId ? await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } }) : null;
  const utilisateur = qui?.name ?? qui?.email ?? "le connecteur";
  const maintenant = new Date();

  let resultat: { an: Analyse; deplaces: Record<string, number> };
  try {
    resultat = await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.org_id', ${organizationId}, true)`;
        // Verrou des deux projets, puis tout est RELU dans la transaction (refus revérifiés).
        await tx.$executeRaw`SELECT id FROM "Project" WHERE id = ${garderId} FOR UPDATE`;
        await tx.$executeRaw`SELECT id FROM "Project" WHERE id = ${absorberId} FOR UPDATE`;
        const lu = await analyser(tx, garderId, absorberId);
        if (lu.refus !== null) throw new ErreurFusion(lu.refus);
        const an: Analyse = lu;
        const { g, a } = an;
        const notes: string[] = [];

        // 1. Dossiers — dossier partagé avec les sous-traitants, puis dossiers racine du même nom.
        const dstG = g.dossierSousTraitantsId, dstA = a.dossierSousTraitantsId;
        if (dstA) {
          await tx.project.update({ where: { id: a.id }, data: { dossierSousTraitantsId: null } });
          if (dstG) {
            const f = await tx.folder.findUnique({ where: { id: dstA }, select: { nom: true } });
            await tx.folder.update({ where: { id: dstA }, data: { parentId: dstG, nom: `${f?.nom ?? "Partagé"} (${a.name})`.slice(0, 200) } });
            notes.push("Dossier partagé avec les sous-traitants de l'absorbé rangé dans celui du gardé.");
          }
        }
        const exclus = new Set([dstA, dstG, ...dossiersDuPortfolio(a.portfolio), ...dossiersDuPortfolio(g.portfolio)].filter((x): x is string => !!x));
        const [racinesG, racinesA] = await Promise.all([
          tx.folder.findMany({ where: { projectId: g.id, parentId: null }, select: { id: true, nom: true } }),
          tx.folder.findMany({ where: { projectId: a.id, parentId: null }, select: { id: true, nom: true } }),
        ]);
        const fusionnes: string[] = [];
        for (const ra of racinesA) {
          if (exclus.has(ra.id)) continue;
          const rg = racinesG.find((x) => !exclus.has(x.id) && normaliser(x.nom) === normaliser(ra.nom));
          if (!rg) continue;
          const partages = (await tx.folderShare.count({ where: { folderId: ra.id } })) + (await tx.partageFichier.count({ where: { folderId: ra.id } }));
          if (partages) { notes.push(`Dossier « ${ra.nom} » de l'absorbé gardé à part (partagé).`); continue; }
          await tx.document.updateMany({ where: { folderId: ra.id }, data: { folderId: rg.id } });
          await tx.folder.updateMany({ where: { parentId: ra.id }, data: { parentId: rg.id } });
          await tx.folder.delete({ where: { id: ra.id } });
          fusionnes.push(ra.nom);
        }
        if (fusionnes.length) notes.push(`Dossiers fusionnés : ${fusionnes.join(", ")}.`);

        // 2. Codes de coût puis budget interne (additionné poste par poste).
        const [ccG, ccA] = await Promise.all([
          tx.costCode.findMany({ where: { projectId: g.id }, select: { id: true, code: true } }),
          tx.costCode.findMany({ where: { projectId: a.id }, select: { id: true, code: true } }),
        ]);
        const codes = fusionnerCodes(ccG, ccA);
        for (const [deA, versG] of codes.remplacer) await tx.budgetItem.updateMany({ where: { costCodeId: deA }, data: { costCodeId: versG } });
        if (codes.remplacer.size) await tx.costCode.deleteMany({ where: { id: { in: [...codes.remplacer.keys()] } } });
        const lirePostes = (projectId: string) => tx.budgetItem.findMany({ where: { projectId }, select: { id: true, poste: true, costCodeId: true, montantBudgete: true, quantite: true, depuisListeAchat: true, ajustement: true, note: true } });
        const versPoste = (x: Awaited<ReturnType<typeof lirePostes>>[number]) => ({ ...x, montantBudgete: Number(x.montantBudgete), quantite: x.quantite != null ? Number(x.quantite) : null, ajustement: x.ajustement != null ? Number(x.ajustement) : null });
        const [biG, biA] = await Promise.all([lirePostes(g.id), lirePostes(a.id)]);
        const postes = fusionnerPostes(biG.map(versPoste), biA.map(versPoste));
        for (const m of postes.majGarde) {
          await tx.budgetItem.update({
            where: { id: m.id },
            data: { montantBudgete: new Prisma.Decimal(m.montantBudgete), quantite: m.quantite != null ? new Prisma.Decimal(m.quantite) : null, depuisListeAchat: m.depuisListeAchat, ajustement: m.ajustement != null ? new Prisma.Decimal(m.ajustement) : null, note: m.note, costCodeId: m.costCodeId },
          });
        }
        if (postes.supprimer.length) await tx.budgetItem.deleteMany({ where: { id: { in: postes.supprimer } } });
        if (postes.majGarde.length) notes.push(`Postes du budget additionnés : ${postes.majGarde.map((m) => m.poste).join(", ")}.`);
        notes.push(...postes.alertes);
        const avecBudget = biG.length + biA.length > 0;

        // 3. Plan de démarrage : celui du gardé ; les éléments du plan de l'absorbé deviennent un « ajout » (préfixe).
        const quoteDuPrefixe = an.psG ? an.psA?.quoteId ?? `fusion-${a.id}` : null;
        if (quoteDuPrefixe) {
          const numero = an.quoteA?.numero ?? a.name;
          const taches = await tx.scheduleTask.findMany({ where: { projectId: a.id, sourceRef: { not: null } }, select: { id: true, sourceRef: true, origine: true } });
          for (const t of taches) {
            const ref = refPrefixee(t.sourceRef, t.origine, quoteDuPrefixe);
            if (!ref) continue;
            const nom = nomJalonAjout(t.sourceRef, numero);
            await tx.scheduleTask.update({ where: { id: t.id }, data: { sourceRef: ref, ...(nom ? { nom } : {}) } });
          }
          for (const x of await tx.shoppingItem.findMany({ where: { projectId: a.id, sourceRef: { not: null } }, select: { id: true, sourceRef: true, origine: true } })) {
            const ref = refPrefixee(x.sourceRef, x.origine, quoteDuPrefixe);
            if (ref) await tx.shoppingItem.update({ where: { id: x.id }, data: { sourceRef: ref } });
          }
          for (const x of await tx.projectEquipmentNeed.findMany({ where: { projectId: a.id, sourceRef: { not: null } }, select: { id: true, sourceRef: true, origine: true } })) {
            const ref = refPrefixee(x.sourceRef, x.origine, quoteDuPrefixe);
            if (ref) await tx.projectEquipmentNeed.update({ where: { id: x.id }, data: { sourceRef: ref } });
          }
          for (const x of await tx.todo.findMany({ where: { projectId: a.id, sourceRef: { not: null } }, select: { id: true, sourceRef: true, origine: true } })) {
            const ref = refPrefixee(x.sourceRef, x.origine, quoteDuPrefixe);
            if (ref) await tx.todo.update({ where: { id: x.id }, data: { sourceRef: ref } });
          }
        }
        if (an.psA && an.psG) {
          if (an.psA.acompteMontant != null) {
            const m = `${r2(Number(an.psA.acompteMontant)).toFixed(2)} $`;
            notes.push(an.psA.acompteRecuLe ? `Dépôt de ${m} de l'absorbé reçu le ${formatDateQuebec(an.psA.acompteRecuLe)}.` : `Dépôt de ${m} de l'absorbé pas encore reçu (à-faire gardé).`);
          }
          await tx.projectStart.delete({ where: { id: an.psA.id } });
          if (an.dates.dateFin && (!an.psG.dateFinPrevue || an.psG.dateFinPrevue < an.dates.dateFin)) await tx.projectStart.update({ where: { id: an.psG.id }, data: { dateFinPrevue: an.dates.dateFin } });
          notes.push(`Plan de démarrage de l'absorbé (${an.quoteA?.numero ?? an.psA.quoteId}) repris comme un ajout.`);
        } else if (an.psA) {
          await tx.projectStart.update({ where: { id: an.psA.id }, data: { projectId: g.id } });
          notes.push("Plan de démarrage de l'absorbé repris tel quel.");
        }

        // 4. À-faire en double.
        if (an.doublons.retirer.length) {
          await tx.todo.deleteMany({ where: { id: { in: an.doublons.retirer.map((x) => x.id) } } });
          notes.push(`À-faire retirés : ${an.doublons.retirer.map((x) => `« ${x.titre} » (${x.raison})`).join(", ")}.`);
        }
        if (an.doublons.avis) await tx.todo.update({ where: { id: an.doublons.avis.id }, data: { echeance: an.doublons.avis.echeance } });

        // 5. Références hors colonnes : jobs, réglages de santé, clés des vidéos, liens des notifications.
        for (const j of an.jobs) {
          if (j.action === "ANNULER") await tx.scheduledJob.update({ where: { id: j.id }, data: { status: "CANCELLED" } });
          else await tx.scheduledJob.update({ where: { id: j.id }, data: { payload: j.payload as Prisma.InputJsonValue } });
        }
        // Vidéos planifiées pour le client sur le projet absorbé : la ligne ne partira plus (son job vient d'être annulé).
        const videos = await tx.envoiVideo.updateMany({ where: { projectId: a.id, statut: "PLANIFIE" }, data: { statut: "ECHEC", erreur: "Annulé : projet fusionné (aucun envoi au client ne survit à une fusion)." } });
        if (videos.count) notes.push(`Vidéos planifiées annulées : ${videos.count}.`);
        if (an.jobs.length) notes.push(`Jobs : ${an.jobs.filter((j) => j.action === "REECRIRE").length} réécrit(s), ${an.jobs.filter((j) => j.action === "ANNULER").length} annulé(s).`);
        for (const s of await tx.appSetting.findMany({ where: { key: { startsWith: `projets:sante:${a.id}` } }, select: { key: true, value: true } })) {
          const cle = cleSanteReecrite(s.key, a.id, g.id);
          if (!cle) continue;
          if (!(await tx.appSetting.findFirst({ where: { key: cle }, select: { key: true } }))) await tx.appSetting.create({ data: { organizationId, key: cle, value: s.value } });
          await tx.appSetting.deleteMany({ where: { key: s.key } });
        }
        for (const v of await tx.envoiVideo.findMany({ where: { projectId: a.id, cleAuto: { startsWith: `projet:${a.id}:` } }, select: { id: true, cleAuto: true } })) {
          const cle = cleVideoReecrite(v.cleAuto, a.id, g.id);
          if (cle && !(await tx.envoiVideo.findFirst({ where: { cleAuto: cle }, select: { id: true } }))) await tx.envoiVideo.update({ where: { id: v.id }, data: { cleAuto: cle } });
        }
        for (const n of await tx.notification.findMany({ where: { href: { contains: `/projets/${a.id}` } }, select: { id: true, href: true } })) {
          await tx.notification.update({ where: { id: n.id }, data: { href: n.href!.split(`/projets/${a.id}`).join(`/projets/${g.id}`) } });
        }

        // 6. Canal de chat : celui du gardé ; celui de l'absorbé est archivé avec un dernier message (rien n'est effacé).
        let chatCanalId: string | undefined;
        if (a.chatCanalId && !g.chatCanalId) chatCanalId = a.chatCanalId;
        else if (a.chatCanalId && a.chatCanalId !== g.chatCanalId) {
          const canal = await tx.chatCanal.findUnique({ where: { id: a.chatCanalId }, select: { id: true, archiveLe: true } });
          if (canal) {
            await tx.chatMessage.create({ data: { organizationId, canalId: canal.id, auteurId: null, texte: `Projet fusionné dans « ${g.name} » le ${formatDateQuebec(maintenant)} : la suite se passe dans le canal de ce projet. Cette conversation reste lisible ici.`, createdAt: maintenant } });
            await tx.chatCanal.update({ where: { id: canal.id }, data: { dernierMessageLe: maintenant, ...(canal.archiveLe ? {} : { archiveLe: maintenant }) } });
            notes.push(`Canal de chat de l'absorbé archivé (${canal.id}).`);
          }
        }

        // 7. Projet gardé : dates, « à retenir », champs vides comblés.
        const complement = combler(g as unknown as Record<string, unknown>, a as unknown as Record<string, unknown>, ["leadId", "secteur", "typeVideoForce", "address", "city", "lat", "lng", "geofenceRayonM", "responsableId", "renduFinalId", "installe", "portfolio"]);
        const attente = !g.attenteDe && a.attenteDe ? { attenteDe: a.attenteDe, attenteNote: a.attenteNote, attenteDepuis: a.attenteDepuis } : {};
        const aRetenir = Array.isArray(a.aRetenir) && a.aRetenir.length ? aRetenirFusion(g.aRetenir, a.aRetenir) : null;
        const description = a.description?.trim() && a.description.trim() !== g.description?.trim() ? [g.description?.trim(), `[Fusionné de « ${a.name} »] ${a.description.trim()}`].filter(Boolean).join("\n\n") : undefined;
        const paye = g.paye && a.paye;
        const budget = !avecBudget && (g.budget != null || a.budget != null) ? new Prisma.Decimal(r2(Number(g.budget ?? 0) + Number(a.budget ?? 0))) : undefined;
        await tx.project.update({
          where: { id: g.id },
          data: {
            ...(complement as Prisma.ProjectUncheckedUpdateInput),
            ...attente,
            dateDebut: an.dates.dateDebut,
            dateFin: an.dates.dateFin,
            ...(aRetenir ? { aRetenir: aRetenir as Prisma.InputJsonValue } : {}),
            ...(description ? { description } : {}),
            ...(paye !== g.paye ? { paye, payeAt: paye ? g.payeAt : null } : {}),
            ...(budget ? { budget } : {}),
            ...(chatCanalId ? { chatCanalId } : {}),
            ...(dstA && !dstG ? { dossierSousTraitantsId: dstA } : {}),
          },
        });

        // 8. Déplacement de TOUTES les colonnes « deplacee » (liste explicite, testée contre le schéma).
        const deplaces: Record<string, number> = {};
        for (const x of COLONNES_PROJET.filter((c) => c.traitement === "deplacee")) {
          const r = await table(tx, x.modele).updateMany({ where: { [x.colonne]: a.id }, data: { [x.colonne]: g.id } });
          if (r.count) deplaces[x.colonne === "projectId" ? x.modele : `${x.modele}.${x.colonne}`] = r.count;
        }
        if (an.psA) deplaces.ProjectStart = 1;

        // 9. Recompte : il ne doit RIEN rester qui pointe vers l'absorbé (jamais de nettoyage par cascade).
        if (o.avantRecompte) await o.avantRecompte(tx);
        const reste = await compter(tx, a.id);
        if (Object.keys(reste).length) throw new ErreurFusion(`Fusion annulée : il reste des éléments liés au projet absorbé (${Object.entries(reste).map(([t, n]) => `${t} ${n}`).join(", ")}).`);

        await tx.activity.create({
          data: {
            organizationId, type: "AUTRE", projectId: g.id, clientId: g.clientId, userId,
            contenu: texteChronologie({ nomAbsorbe: a.name, idAbsorbe: a.id, date: formatDateQuebec(maintenant), utilisateur, deplaces, notes }),
          },
        });
        await tx.project.delete({ where: { id: a.id } });
        return { an, deplaces };
      },
      { timeout: 120_000, maxWait: 15_000 },
    );
  } catch (e) {
    if (!(e instanceof ErreurFusion)) journal.error(`[fusion-projets] ${absorberId} → ${garderId}`, e);
    return { ok: false, error: erreurLisible(e) };
  }

  const { an, deplaces } = resultat;
  // Budget interne : Project.budget = total des postes (au mieux, ne lève jamais).
  await avecOrganisation(organizationId, async () => (await import("./budget")).synchroniserBudget(an.g.id));
  const revenu = await avecOrganisation(organizationId, async () => (await import("./revenu")).revenuProjet(an.g.id)).catch(() => null);
  journal.info(`[fusion-projets] projet ${an.a.id} fusionné dans ${an.g.id} : ${Object.entries(deplaces).map(([t, n]) => `${t} ${n}`).join(", ")}`);
  return {
    ok: true, applique: true, garde: { id: an.g.id, nom: an.g.name }, absorbe: { id: an.a.id, nom: an.a.name }, deplaces,
    revenuHT: revenu?.montant ?? an.revenuHT, coutPrevu: await coutPrevu(organizationId, [an.g.id]).catch(() => null), coutPrevuEstime: false,
    dateDebut: an.dates.dateDebut ? versJour(an.dates.dateDebut) : null, dateFin: an.dates.dateFin ? versJour(an.dates.dateFin) : null,
    todosRetires: an.doublons.retirer, envoisAnnules: envoisAnnulesDe(an.jobs), alertes: an.alertes,
  };
}

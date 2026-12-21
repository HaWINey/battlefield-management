/**
 * Module 16 — lectures du démarrage de projet (page du projet, tableau de bord, outils MCP). Par `prismaOrg()`
 * seulement : rien ne sort de l'entreprise active.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { calendrierOrg } from "./start";
import { jourQuebec, plusJours, versDate, versJour } from "./calendrier";
import { jourEcheance } from "@/lib/jour-echeance";

const j = (d: Date | null | undefined) => (d ? versJour(d) : null);
const n = (d: { toString(): string } | null | undefined) => (d == null ? null : Number(d));

export const STATUTS_ACHAT = ["A_ACHETER", "COMMANDE", "RECU", "ANNULE"] as const;
export const MODES_ACHAT = ["LIVRAISON", "RAMASSAGE", "EN_STOCK", "FOURNI_PAR_CLIENT", "SOUS_TRAITANT"] as const;
export const STATUTS_EQUIPEMENT = ["A_RESERVER", "RESERVE", "SUR_CHANTIER", "RETOURNE", "ANNULE"] as const;
export const MODES_EQUIPEMENT = ["POSSEDE", "LOCATION", "PETIT_OUTIL"] as const;

async function nomsFournisseurs(ids: (string | null)[]): Promise<Map<string, string>> {
  const { db } = await prismaOrg();
  const u = [...new Set(ids.filter((x): x is string => !!x))];
  if (!u.length) return new Map();
  return new Map((await db.vendor.findMany({ where: { id: { in: u } }, select: { id: true, nom: true } })).map((v) => [v.id, v.nom]));
}

export interface FiltresAchats { projectId?: string; vendorId?: string; statut?: string; dici?: number }

/** Liste d'achat (un projet, ou tous les projets actifs). `dici` : à commander d'ici X jours (retards compris). */
export async function listeAchats(f: FiltresAchats = {}) {
  const { db } = await prismaOrg();
  const aujourdhui = jourQuebec(new Date());
  const lignes = await db.shoppingItem.findMany({
    where: {
      ...(f.projectId ? { projectId: f.projectId } : { project: { status: { in: ["PLANIFIE", "EN_COURS"] } } }),
      ...(f.vendorId ? { vendorId: f.vendorId } : {}),
      ...(f.statut ? { statut: f.statut } : f.dici != null ? { statut: "A_ACHETER" } : {}),
      ...(f.dici != null ? { dateCommandeAuPlusTard: { lte: versDate(plusJours(aujourdhui, Math.max(0, Math.trunc(f.dici)))) } } : {}),
    },
    orderBy: [{ dateCommandeAuPlusTard: "asc" }, { ordre: "asc" }],
    include: { project: { select: { id: true, name: true } } },
    take: 1000,
  });
  const noms = await nomsFournisseurs(lignes.map((l) => l.vendorId));
  return lignes.map((l) => ({
    id: l.id, projectId: l.projectId, projet: l.project.name, description: l.description, quantite: Number(l.quantite), unite: l.unite,
    vendorId: l.vendorId, fournisseur: l.vendorId ? noms.get(l.vendorId) ?? null : null, prixUnitaireEstime: n(l.prixUnitaireEstime), prixDate: j(l.prixDate), montantEstime: n(l.montantEstime),
    dateRequise: j(l.dateRequise), dateCommandeAuPlusTard: j(l.dateCommandeAuPlusTard), enRetard: l.statut === "A_ACHETER" && !!l.dateCommandeAuPlusTard && versJour(l.dateCommandeAuPlusTard) < aujourdhui,
    mode: l.modeApprovisionnement, statut: l.statut, origine: l.origine, modifieManuellement: l.modifieManuellement, materialId: l.materialId, scheduleTaskId: l.scheduleTaskId,
    purchaseOrderId: l.purchaseOrderId, billId: l.billId, expenseId: l.expenseId, commandeLe: l.commandeLe?.toISOString() ?? null, recuLe: l.recuLe?.toISOString() ?? null, note: l.note, ordre: l.ordre,
  }));
}
export type LigneAchat = Awaited<ReturnType<typeof listeAchats>>[number];

export async function equipementsProjet(projectId: string) {
  const { db } = await prismaOrg();
  const lignes = await db.projectEquipmentNeed.findMany({ where: { projectId }, orderBy: [{ debut: "asc" }, { createdAt: "asc" }] });
  const noms = await nomsFournisseurs(lignes.map((l) => l.loueurVendorId));
  return lignes.map((l) => ({
    id: l.id, description: l.description, debut: j(l.debut)!, fin: j(l.fin)!, mode: l.mode, statut: l.statut, loueurVendorId: l.loueurVendorId, loueur: l.loueurVendorId ? noms.get(l.loueurVendorId) ?? null : null,
    coutEstime: n(l.coutEstime), note: l.note, origine: l.origine, modifieManuellement: l.modifieManuellement, equipmentTypeId: l.equipmentTypeId,
  }));
}
export type LigneEquipement = Awaited<ReturnType<typeof equipementsProjet>>[number];

/** Déroulement montré au client : étapes et dates, sans heures, coûts ni fournisseurs. */
export async function deroulementProjet(projectId: string) {
  const { db } = await prismaOrg();
  const taches = await db.scheduleTask.findMany({ where: { projectId, visibleClient: true, OR: [{ isMilestone: false }, { origine: "AUTO_ESTIMATION" }] }, orderBy: [{ dateDebut: "asc" }, { ordre: "asc" }], select: { id: true, nom: true, libelleClient: true, dateDebut: true, dateFin: true, isMilestone: true, progression: true, termineeLe: true } });
  return taches.map((t) => ({ id: t.id, libelle: t.libelleClient ?? t.nom.replace(/ \(option \d+\)$/, ""), debut: j(t.dateDebut)!, fin: j(t.dateFin)!, jalon: t.isMilestone, progression: t.progression, terminee: !!t.termineeLe || t.progression >= 100 }));
}

/** Plan complet d'un projet : démarrage, tâches, liste d'achat, équipement, tâches administratives, dépôt, courriel. */
export async function lirePlanProjet(projectId: string) {
  const { db } = await prismaOrg();
  const projet = await db.project.findUnique({ where: { id: projectId }, select: { id: true, name: true, status: true, dateDebut: true, dateFin: true, responsable: { select: { id: true, name: true } }, quotes: { where: { status: "ACCEPTE" }, select: { id: true, numero: true }, orderBy: { signedAt: "desc" }, take: 1 } } });
  if (!projet) return null;
  const ps = await db.projectStart.findUnique({ where: { projectId } });
  const { cal } = await calendrierOrg(db);
  const [taches, achats, equipements, todos] = await Promise.all([
    db.scheduleTask.findMany({ where: { projectId }, orderBy: [{ dateDebut: "asc" }, { ordre: "asc" }], select: { id: true, nom: true, dateDebut: true, dateFin: true, dureeJours: true, isMilestone: true, progression: true, termineeLe: true, origine: true, modifieManuellement: true, sourceRef: true, workTaskCode: true, heuresPrevues: true, quantitePrevue: true, unite: true, visibleClient: true, libelleClient: true, sousTraitant: { select: { id: true, nom: true } } } }),
    listeAchats({ projectId }),
    equipementsProjet(projectId),
    db.todo.findMany({ where: { projectId }, orderBy: [{ echeance: "asc" }], select: { id: true, titre: true, description: true, echeance: true, statut: true, priorite: true, origine: true, sourceRef: true, ancrage: true, decalageJoursOuvrables: true, assignedTo: { select: { name: true } } } }),
  ]);
  const signature = ps?.dateSignature ? versJour(ps.dateSignature) : null;
  const actifs = achats.filter((a) => a.statut !== "ANNULE");
  return {
    projet: { id: projet.id, nom: projet.name, statut: projet.status, dateDebut: j(projet.dateDebut), dateFin: j(projet.dateFin), responsable: projet.responsable?.name ?? null },
    soumissionAcceptee: projet.quotes[0] ?? null,
    demarrage: ps
      ? {
          genereLe: ps.genereLe.toISOString(), regenereLe: ps.regenereLe?.toISOString() ?? null, quoteId: ps.quoteId, optionsRetenues: ps.optionsRetenues,
          dateSignature: signature, dateDebutPrevue: j(ps.dateDebutPrevue), dateFinPrevue: j(ps.dateFinPrevue), dateDebutStatut: ps.dateDebutStatut,
          joursOuvrables: ps.dateDebutPrevue && ps.dateFinPrevue ? cal.compter(versJour(ps.dateDebutPrevue), versJour(ps.dateFinPrevue)) : null,
          depot: { montant: n(ps.acompteMontant), recuLe: ps.acompteRecuLe?.toISOString() ?? null, dateLimite: signature && ps.acompteMontant != null ? cal.decaler(cal.prochain(signature), 3) : null },
          courriel: { statut: ps.courrielConfirmationStatut, le: ps.courrielConfirmationLe?.toISOString() ?? null, a: (ps.courrielConfirmationCopie as { a?: string } | null)?.a ?? null },
          resume: ps.resume,
        }
      : null,
    taches: taches.map((t) => ({ id: t.id, nom: t.nom, debut: j(t.dateDebut)!, fin: j(t.dateFin)!, dureeJours: t.dureeJours, jalon: t.isMilestone, progression: t.progression, terminee: !!t.termineeLe, origine: t.origine, modifieManuellement: t.modifieManuellement, sourceRef: t.sourceRef, workTaskCode: t.workTaskCode, heuresPrevues: n(t.heuresPrevues), quantitePrevue: n(t.quantitePrevue), unite: t.unite, visibleClient: t.visibleClient, libelleClient: t.libelleClient, sousTraitant: t.sousTraitant?.nom ?? null })),
    achats,
    totauxAchats: { estime: Math.round(actifs.reduce((s, a) => s + (a.montantEstime ?? 0), 0) * 100) / 100, aAcheter: actifs.filter((a) => a.statut === "A_ACHETER").length, commandes: actifs.filter((a) => a.statut === "COMMANDE").length, recus: actifs.filter((a) => a.statut === "RECU").length, enRetard: actifs.filter((a) => a.enRetard).length },
    equipements,
    todos: todos.map((t) => ({ id: t.id, titre: t.titre, description: t.description, echeance: t.echeance ? jourEcheance(t.echeance) : null, statut: t.statut, priorite: t.priorite, origine: t.origine, sourceRef: t.sourceRef, ancrage: t.ancrage, decalageJoursOuvrables: t.decalageJoursOuvrables, assigne: t.assignedTo?.name ?? null })),
  };
}
export type PlanProjet = NonNullable<Awaited<ReturnType<typeof lirePlanProjet>>>;

/** Total réel des achats du projet : factures fournisseurs et dépenses LIÉES à des lignes de la liste. */
export async function totalReelAchats(projectId: string): Promise<number> {
  const { db } = await prismaOrg();
  const lignes = await db.shoppingItem.findMany({ where: { projectId, OR: [{ billId: { not: null } }, { expenseId: { not: null } }] }, select: { billId: true, expenseId: true } });
  const bills = [...new Set(lignes.map((l) => l.billId).filter((x): x is string => !!x))];
  const deps = [...new Set(lignes.map((l) => l.expenseId).filter((x): x is string => !!x))];
  const [b, e] = await Promise.all([
    bills.length ? db.bill.aggregate({ _sum: { sousTotal: true }, where: { id: { in: bills } } }) : null,
    deps.length ? db.expense.aggregate({ _sum: { montant: true }, where: { id: { in: deps } } }) : null,
  ]);
  return Math.round((Number(b?._sum.sousTotal ?? 0) + Number(e?._sum.montant ?? 0)) * 100) / 100;
}

/** Tableau de bord : à commander cette semaine (tous projets), dépôts attendus, dates à confirmer. */
export async function tableauDemarrage() {
  const { db } = await prismaOrg();
  const [aCommander, enAttente] = await Promise.all([
    listeAchats({ dici: 7 }),
    db.projectStart.findMany({
      where: { project: { status: { in: ["PLANIFIE", "EN_COURS"] } }, OR: [{ acompteRecuLe: null, acompteMontant: { not: null } }, { dateDebutStatut: "A_CONFIRMER" }] },
      select: { projectId: true, acompteMontant: true, acompteRecuLe: true, dateDebutStatut: true, dateDebutPrevue: true, dateSignature: true, project: { select: { name: true } } },
      orderBy: { genereLe: "asc" }, take: 100,
    }),
  ]);
  const { cal } = await calendrierOrg(db);
  return {
    aCommander,
    depotsAttendus: enAttente.filter((p) => !p.acompteRecuLe && p.acompteMontant != null).map((p) => ({ projectId: p.projectId, projet: p.project.name, montant: Number(p.acompteMontant), dateLimite: p.dateSignature ? cal.decaler(cal.prochain(versJour(p.dateSignature)), 3) : null })),
    datesAConfirmer: enAttente.filter((p) => p.dateDebutStatut === "A_CONFIRMER").map((p) => ({ projectId: p.projectId, projet: p.project.name, dateDebutPrevue: j(p.dateDebutPrevue) })),
  };
}

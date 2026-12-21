/**
 * Feuille de temps d'équipe (L9-07, vague 21) — lectures et écritures en base de l'ENTREPRISE courante (prismaOrg).
 * Règles pures : feuille-equipe.ts. Actions serveur : feuille-equipe-actions.ts ; pont MCP : modules/feuille_equipe.ts.
 *
 * Le pointage (TimeClockEntry) est LU seulement : la feuille ne crée ni ne modifie aucun pointage (la paie en dépend).
 * À l'approbation, les quantités et heures par tâche des feuilles approuvées alimentent l'observation de productivité de
 * la tâche (TaskProductivityObservation, lue par lib/estimate/taux-reels-serveur.ts) tant que la tâche n'est pas
 * « Terminée » ; « Terminer » (projets/[id]/productivite-actions.ts) garde le dernier mot et prend les heures des
 * feuilles approuvées quand il y en a. Aucun prix, aucun coût.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { membreActif, premierIntrouvable, type ModeleOrg } from "@/lib/organisation/exiger";
import { AccesRefuse } from "@/lib/securite/permissions";
import { recordAudit } from "@/lib/audit";
import { debutJourQuebec, finJourQuebec } from "@/lib/fuseau-quebec";
import { heuresDuQuart } from "@/lib/planification/jour";
import { multiplicateurRencontre, observation, type FacteurChoix } from "@/lib/estimate/calibration";
import {
  cumulTaches,
  droitFeuille,
  heuresTacheFeuilles,
  jourValide,
  normaliserLignes,
  preremplir,
  refusTransition,
  type LigneFeuille,
  type PointageJour,
  type StatutFeuille,
  type TacheJour,
} from "./feuille-equipe";

type Utilisateur = { id: string; role: string; name?: string | null; email?: string | null };

const versDate = (j: string) => new Date(`${j}T00:00:00.000Z`);
const versJour = (d: Date) => d.toISOString().slice(0, 10);
const num = (v: unknown) => (v == null ? null : Number(v));

export interface PersonneFeuille { cle: string; resourceId: string | null; userId: string | null; nom: string }

export interface VueFeuille {
  projet: { id: string; nom: string; adresse: string | null };
  jour: string;
  feuille: { id: string; statut: StatutFeuille; chefId: string; chefNom: string | null; note: string; soumiseLe: string | null; approuveeLe: string | null; approuveePar: string | null } | null;
  /** Lignes enregistrées, ou proposées (pointage + Gantt) quand la feuille n'existe pas encore. */
  lignes: LigneFeuille[];
  prerempli: boolean;
  taches: (TacheJour & { duJour: boolean })[];
  /** Noms des personnes des lignes et employés actifs (pour en ajouter). */
  personnes: PersonneFeuille[];
  pointages: PointageJour[];
  droits: { lire: boolean; ecrire: boolean; bureau: boolean };
}

const ligneDeBase = (l: { type: string; resourceId: string | null; userId: string | null; scheduleTaskId: string | null; heures: unknown; quantite: unknown; unite: string | null }): LigneFeuille =>
  l.type === "QUANTITE"
    ? { type: "QUANTITE", scheduleTaskId: l.scheduleTaskId, quantite: num(l.quantite), unite: l.unite ?? "" }
    : { type: "HEURES", resourceId: l.resourceId, userId: l.userId, scheduleTaskId: l.scheduleTaskId, heures: num(l.heures) };

const SELECT_LIGNE = { type: true, resourceId: true, userId: true, scheduleTaskId: true, heures: true, quantite: true, unite: true } as const;

/** Le compte est-il affecté (barre assignée ou affectation d'employé du Gantt) à une tâche du projet active ce jour-là ? */
async function estAffecte(db: PrismaClient, userId: string, projectId: string, jour: string): Promise<boolean> {
  const d = versDate(jour);
  const n = await db.scheduleTask.count({
    where: { projectId, isMilestone: false, dateDebut: { lte: d }, dateFin: { gte: d }, OR: [{ assignedToUserId: userId }, { assignments: { some: { resource: { userId } } } }] },
  });
  return n > 0;
}

/** Droits de l'utilisateur sur la feuille (projet + jour). Projet d'une autre entreprise = « introuvable ». */
async function droitsSur(db: PrismaClient, user: Utilisateur, projectId: string, jour: string, chefId: string | null) {
  const projet = await db.project.findFirst({ where: { id: String(projectId) }, select: { id: true, name: true, address: true, city: true, responsableId: true } });
  if (!projet) throw new AccesRefuse("Projet introuvable.");
  const affecte = user.role === "FIELD" ? await estAffecte(db, user.id, projet.id, jour) : false;
  return { projet, droits: droitFeuille({ role: user.role, userId: user.id, responsable: projet.responsableId === user.id, affecte, chefId }) };
}

async function feuilleDuJour(db: PrismaClient, orgId: string, projectId: string, jour: string) {
  return db.feuilleEquipe.findUnique({
    where: { organizationId_projectId_jour: { organizationId: orgId, projectId, jour: versDate(jour) } },
    include: { lignes: { select: SELECT_LIGNE, orderBy: { ordre: "asc" } } },
  });
}

/** Feuille d'un chantier un jour donné, avec ce qu'il faut pour la saisir. Refus = AccesRefuse. */
export async function lireFeuille(user: Utilisateur, projectId: string, jour: string): Promise<VueFeuille> {
  if (!jourValide(jour)) throw new AccesRefuse("Jour invalide (AAAA-MM-JJ).");
  const { db, orgId } = await prismaOrg();
  const f = await feuilleDuJour(db, orgId, String(projectId), jour);
  const { projet, droits } = await droitsSur(db, user, projectId, jour, f?.chefId ?? null);
  if (!droits.lire) throw new AccesRefuse("Cette feuille ne t'est pas accessible : chantier où tu n'es pas affecté ce jour-là.");
  const d = versDate(jour);

  const [tachesJour, quarts, employes] = await Promise.all([
    db.scheduleTask.findMany({
      where: { projectId: projet.id, isMilestone: false, dateDebut: { lte: d }, dateFin: { gte: d } },
      orderBy: [{ dateDebut: "asc" }, { ordre: "asc" }],
      take: 100,
      select: { id: true, nom: true, unite: true, quantitePrevue: true, heuresPrevues: true, assignedToUserId: true, assignments: { select: { resource: { select: { id: true, type: true, actif: true } } } } },
    }),
    db.timeClockEntry.findMany({
      where: { clockIn: { gte: debutJourQuebec(jour), lt: finJourQuebec(jour) }, OR: [{ projectId: projet.id }, { projectId: null }] },
      select: { resourceId: true, projectId: true, heuresTravaillees: true, clockIn: true, clockOut: true, resource: { select: { userId: true } }, breaks: { select: { debut: true, fin: true, paye: true } } },
      take: 500,
    }),
    db.resource.findMany({ where: { type: "EMPLOYE", actif: true }, select: { id: true, nom: true, userId: true }, orderBy: { nom: "asc" }, take: 300 }),
  ]);

  const taches: (TacheJour & { duJour: boolean })[] = tachesJour.map((t) => ({
    id: t.id, nom: t.nom, unite: t.unite, quantitePrevue: num(t.quantitePrevue), heuresPrevues: num(t.heuresPrevues), assigneUserId: t.assignedToUserId,
    employes: t.assignments.filter((a) => a.resource.type === "EMPLOYE" && a.resource.actif).map((a) => a.resource.id), duJour: true,
  }));
  const lignesEnregistrees = f ? f.lignes.map(ligneDeBase) : null;
  // Tâches des lignes qui ne sont plus actives ce jour-là (barre déplacée) : gardées, marquées.
  const autres = [...new Set((lignesEnregistrees ?? []).map((l) => l.scheduleTaskId).filter((x): x is string => !!x && !taches.some((t) => t.id === x)))];
  if (autres.length) {
    const extra = await db.scheduleTask.findMany({ where: { id: { in: autres }, projectId: projet.id }, select: { id: true, nom: true, unite: true, quantitePrevue: true, heuresPrevues: true } });
    for (const t of extra) taches.push({ id: t.id, nom: t.nom, unite: t.unite, quantitePrevue: num(t.quantitePrevue), heuresPrevues: num(t.heuresPrevues), assigneUserId: null, employes: [], duJour: false });
  }

  // Pointages sans chantier : seulement ceux des personnes de l'équipe (Gantt, pointage du chantier, lignes).
  const equipe = new Set<string>([...taches.flatMap((t) => t.employes), ...quarts.filter((q) => q.projectId).map((q) => q.resourceId), ...(lignesEnregistrees ?? []).map((l) => l.resourceId ?? "")]);
  const pointages: PointageJour[] = quarts
    .filter((q) => q.projectId || equipe.has(q.resourceId))
    .map((q) => ({ resourceId: q.resourceId, userId: q.resource.userId, heures: heuresDuQuart({ heuresTravaillees: num(q.heuresTravaillees), clockIn: q.clockIn, clockOut: q.clockOut, pauses: q.breaks }) }));

  const lignes = lignesEnregistrees ?? preremplir(taches, pointages, employes);

  // Noms : employés actifs + ressources et comptes des lignes (même inactifs) + chef et approbateur.
  const resIds = [...new Set(lignes.map((l) => l.resourceId).filter((x): x is string => !!x && !employes.some((e) => e.id === x)))];
  const userIds = [...new Set([...lignes.map((l) => l.userId), f?.chefId, f?.approuveeParId].filter((x): x is string => !!x))];
  const [resExtra, users] = await Promise.all([
    resIds.length ? db.resource.findMany({ where: { id: { in: resIds } }, select: { id: true, nom: true, userId: true } }) : Promise.resolve([]),
    userIds.length ? db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : Promise.resolve([]),
  ]);
  const nomUser = new Map(users.map((u) => [u.id, u.name]));
  const personnes: PersonneFeuille[] = [
    ...[...employes, ...resExtra].map((e) => ({ cle: `emp:${e.id}`, resourceId: e.id, userId: null, nom: e.nom })),
    ...lignes.filter((l) => l.type === "HEURES" && !l.resourceId && l.userId).map((l) => ({ cle: `usr:${l.userId}`, resourceId: null, userId: l.userId!, nom: nomUser.get(l.userId!) ?? "Compte" })),
  ].filter((p, i, t) => t.findIndex((x) => x.cle === p.cle) === i);

  return {
    projet: { id: projet.id, nom: projet.name, adresse: [projet.address, projet.city].filter(Boolean).join(", ") || null },
    jour,
    feuille: f
      ? {
          id: f.id, statut: f.statut as StatutFeuille, chefId: f.chefId, chefNom: nomUser.get(f.chefId) ?? null, note: f.note ?? "",
          soumiseLe: f.soumiseLe?.toISOString() ?? null, approuveeLe: f.approuveeLe?.toISOString() ?? null, approuveePar: f.approuveeParId ? nomUser.get(f.approuveeParId) ?? null : null,
        }
      : null,
    lignes,
    prerempli: !f,
    taches,
    personnes,
    pointages,
    droits,
  };
}

export interface EntreeFeuille {
  projectId: string;
  /** AAAA-MM-JJ, jour de Québec */
  jour: string;
  /** Chef d'équipe (compte) : bureau seulement ; défaut = la personne qui crée la feuille. */
  chefId?: string | null;
  note?: string | null;
  /** Feuille COMPLÈTE : remplace toutes les lignes. */
  lignes: LigneFeuille[];
}

/** Enregistre (crée ou remplace) la feuille d'un chantier pour un jour. Chaque id reçu est vérifié dans l'entreprise. */
export async function enregistrerFeuille(user: Utilisateur, e: EntreeFeuille): Promise<{ ok: boolean; error?: string; id?: string }> {
  if (!jourValide(e?.jour)) return { ok: false, error: "Jour invalide (AAAA-MM-JJ)." };
  const { db, orgId } = await prismaOrg();
  const avant = await feuilleDuJour(db, orgId, String(e.projectId), e.jour);
  const { projet, droits } = await droitsSur(db, user, e.projectId, e.jour, avant?.chefId ?? null);
  if (!droits.ecrire) throw new AccesRefuse(avant ? "Seul le chef d'équipe de cette feuille (ou le bureau) peut la modifier." : "Feuille d'un chantier où tu n'es pas affecté ce jour-là.");
  if (avant?.statut === "APPROUVEE") return { ok: false, error: "Feuille déjà approuvée : elle est verrouillée." };
  const n = normaliserLignes(e.lignes ?? []);
  if (!n.ok) return n;
  const lignes = n.lignes;

  // Chef : le bureau peut le choisir (membre actif) ; sinon celui qui crée la feuille, ou le chef déjà en place.
  let chefId = avant?.chefId ?? user.id;
  if (e.chefId && e.chefId !== chefId) {
    if (!droits.bureau) return { ok: false, error: "Seul le bureau désigne le chef d'équipe." };
    if (!(await membreActif(db, orgId, e.chefId))) return { ok: false, error: "Chef d'équipe introuvable." };
    chefId = e.chefId;
  }

  // Vérification de CHAQUE id reçu dans l'entreprise (audit 2e organisation) : employés, comptes, tâches DE CE projet.
  const resIds = [...new Set(lignes.map((l) => l.resourceId).filter((x): x is string => !!x))];
  const manque = await premierIntrouvable(db, resIds.map((id) => ["resource" as ModeleOrg, id, "Employé"] as const));
  if (manque) return { ok: false, error: manque };
  for (const u of new Set(lignes.map((l) => l.userId).filter((x): x is string => !!x))) {
    if (!(await membreActif(db, orgId, u))) return { ok: false, error: "Compte introuvable." };
  }
  const tacheIds = [...new Set(lignes.map((l) => l.scheduleTaskId).filter((x): x is string => !!x))];
  if (tacheIds.length && (await db.scheduleTask.count({ where: { id: { in: tacheIds }, projectId: projet.id } })) !== tacheIds.length) return { ok: false, error: "Tâche introuvable dans ce projet." };

  const note = typeof e.note === "string" ? e.note.trim().slice(0, 2000) || null : e.note === null ? null : avant?.note ?? null;
  const id = await db.$transaction(async (tx) => {
    const f = await tx.feuilleEquipe.upsert({
      where: { organizationId_projectId_jour: { organizationId: orgId, projectId: projet.id, jour: versDate(e.jour) } },
      create: { organizationId: orgId, projectId: projet.id, jour: versDate(e.jour), chefId, note },
      update: { chefId, note },
      select: { id: true, statut: true },
    });
    // Course avec une approbation : relu DANS la transaction.
    if (f.statut === "APPROUVEE") throw new AccesRefuse("Feuille approuvée entre-temps : elle est verrouillée.");
    await tx.feuilleEquipeLigne.deleteMany({ where: { feuilleId: f.id } });
    if (lignes.length) {
      await tx.feuilleEquipeLigne.createMany({
        data: lignes.map((l, i) => ({
          organizationId: orgId, feuilleId: f.id, type: l.type, ordre: i,
          resourceId: l.resourceId ?? null, userId: l.userId ?? null, scheduleTaskId: l.scheduleTaskId ?? null,
          heures: l.type === "HEURES" ? new Prisma.Decimal(Number(l.heures)) : null,
          quantite: l.type === "QUANTITE" ? new Prisma.Decimal(Number(l.quantite)) : null,
          unite: l.type === "QUANTITE" ? l.unite ?? null : null,
        })),
      });
    }
    return f.id;
  });
  const heures = lignes.reduce((s, l) => s + (l.type === "HEURES" ? Number(l.heures) : 0), 0);
  await recordAudit({ entityType: "PROJECT", entityId: projet.id, action: "UPDATE", user, summary: `Feuille d'équipe du ${e.jour} enregistrée : ${Math.round(heures * 100) / 100} h, ${lignes.filter((l) => l.type === "QUANTITE").length} quantité(s)` });
  return { ok: true, id };
}

async function feuilleParId(db: PrismaClient, feuilleId: string) {
  const f = await db.feuilleEquipe.findFirst({ where: { id: String(feuilleId) }, select: { id: true, projectId: true, jour: true, chefId: true, statut: true, _count: { select: { lignes: true } } } });
  if (!f) throw new AccesRefuse("Feuille introuvable.");
  return f;
}

/** Le chef (ou le bureau) soumet la feuille au bureau. */
export async function soumettreFeuille(user: Utilisateur, feuilleId: string): Promise<{ ok: boolean; error?: string }> {
  const { db } = await prismaOrg();
  const f = await feuilleParId(db, feuilleId);
  const jour = versJour(f.jour);
  const { droits } = await droitsSur(db, user, f.projectId, jour, f.chefId);
  if (!droits.ecrire) throw new AccesRefuse("Seul le chef d'équipe de cette feuille (ou le bureau) peut la soumettre.");
  const refus = refusTransition(f.statut, "SOUMISE", droits.bureau);
  if (refus) return { ok: false, error: refus };
  if (!f._count.lignes) return { ok: false, error: "Feuille vide : inscris au moins des heures ou une quantité." };
  await db.feuilleEquipe.update({ where: { id: f.id }, data: { statut: "SOUMISE", soumiseLe: new Date() } });
  await recordAudit({ entityType: "PROJECT", entityId: f.projectId, action: "UPDATE", user, summary: `Feuille d'équipe du ${jour} soumise au bureau` });
  return { ok: true };
}

/** Le bureau approuve : la feuille est verrouillée et ses quantités alimentent les taux réels. */
export async function approuverFeuille(user: Utilisateur, feuilleId: string): Promise<{ ok: boolean; error?: string; observations?: number }> {
  const { db, orgId } = await prismaOrg();
  const f = await feuilleParId(db, feuilleId);
  const jour = versJour(f.jour);
  const { droits } = await droitsSur(db, user, f.projectId, jour, f.chefId);
  const refus = refusTransition(f.statut, "APPROUVEE", droits.bureau);
  if (refus) return { ok: false, error: refus };
  if (!f._count.lignes) return { ok: false, error: "Feuille vide : rien à approuver." };
  const r = await db.feuilleEquipe.updateMany({ where: { id: f.id, statut: { in: ["BROUILLON", "SOUMISE"] } }, data: { statut: "APPROUVEE", approuveeParId: user.id, approuveeLe: new Date() } });
  if (!r.count) return { ok: false, error: "Feuille déjà approuvée." };
  const taches = await db.feuilleEquipeLigne.findMany({ where: { feuilleId: f.id, type: "QUANTITE", scheduleTaskId: { not: null } }, select: { scheduleTaskId: true } });
  const observations = await alimenterObservations(db, orgId, [...new Set(taches.map((t) => t.scheduleTaskId!))]);
  await recordAudit({ entityType: "PROJECT", entityId: f.projectId, action: "UPDATE", user, summary: `Feuille d'équipe du ${jour} approuvée${observations ? ` (${observations} taux de production mis à jour)` : ""}` });
  return { ok: true, observations };
}

async function feuillesApprouveesDe(db: PrismaClient, scheduleTaskId: string) {
  const fs = await db.feuilleEquipe.findMany({
    where: { statut: "APPROUVEE", lignes: { some: { scheduleTaskId } } },
    select: { jour: true, lignes: { select: SELECT_LIGNE } },
    take: 400,
  });
  return fs.map((f) => ({ jour: versJour(f.jour), lignes: f.lignes.map(ligneDeBase) }));
}

/**
 * Observation de productivité des tâches (issues d'une estimation, pas encore terminées) depuis le CUMUL des feuilles
 * approuvées : quantité ÷ heures attribuées, facteurs rencontrés de la tâche. Une tâche « Terminée » garde l'observation
 * de « Terminer ». Rend le nombre d'observations écrites.
 */
async function alimenterObservations(db: PrismaClient, orgId: string, tacheIds: string[]): Promise<number> {
  if (!tacheIds.length) return 0;
  const taches = await db.scheduleTask.findMany({ where: { id: { in: tacheIds } }, select: { id: true, projectId: true, workTaskCode: true, termineeLe: true, heuresPrevues: true, facteursRencontres: true } });
  const utiles = taches.filter((t) => t.workTaskCode && !t.termineeLe);
  if (!utiles.length) return 0;
  const catalogue = (await db.estimateFactor.findMany({ select: { code: true, categoriesTaches: true, choix: true } })) as unknown as FacteurChoix[];
  let n = 0;
  for (const t of utiles) {
    const c = cumulTaches(await feuillesApprouveesDe(db, t.id)).get(t.id);
    if (!c) continue;
    const wt = await db.workTask.findUnique({ where: { organizationId_code: { organizationId: orgId, code: t.workTaskCode! } }, select: { categorie: true } });
    const obs = observation(c.quantite, c.heures, multiplicateurRencontre(t.facteursRencontres, wt?.categorie ?? "", catalogue));
    if (!obs) continue;
    const data = {
      workTaskCode: t.workTaskCode!, projectId: t.projectId, quantite: new Prisma.Decimal(c.quantite), heuresPersonne: new Prisma.Decimal(c.heures),
      heuresPrevues: t.heuresPrevues, tauxObserve: new Prisma.Decimal(obs.tauxObserve), tauxNormalise: new Prisma.Decimal(obs.tauxNormalise),
      facteurs: t.facteursRencontres, date: versDate(c.dernierJour),
    };
    await db.taskProductivityObservation.upsert({ where: { scheduleTaskId: t.id }, create: { organizationId: orgId, scheduleTaskId: t.id, ...data }, update: data });
    n++;
  }
  return n;
}

/** Heures attribuées à une tâche dans les feuilles APPROUVÉES (0 sans feuille) — calibration de « Terminer ». */
export async function heuresFeuillesApprouvees(scheduleTaskId: string): Promise<number> {
  const { db } = await prismaOrg();
  return heuresTacheFeuilles(await feuillesApprouveesDe(db, scheduleTaskId), scheduleTaskId);
}

export interface ResumeFeuille { id: string; projectId: string; statut: StatutFeuille; heures: number; quantites: number }

/** Résumé des feuilles d'un jour (tableau du jour du bureau), par projet. */
export async function resumesFeuillesJour(jour: string): Promise<Record<string, ResumeFeuille>> {
  if (!jourValide(jour)) return {};
  const { db } = await prismaOrg();
  const fs = await db.feuilleEquipe.findMany({ where: { jour: versDate(jour) }, select: { id: true, projectId: true, statut: true, lignes: { select: { type: true, heures: true } } }, take: 300 });
  return Object.fromEntries(
    fs.map((f) => [f.projectId, {
      id: f.id, projectId: f.projectId, statut: f.statut as StatutFeuille,
      heures: Math.round(f.lignes.reduce((s, l) => s + (l.type === "HEURES" ? Number(l.heures ?? 0) : 0), 0) * 100) / 100,
      quantites: f.lignes.filter((l) => l.type === "QUANTITE").length,
    }]),
  );
}

/** Feuilles d'une période (bureau) : statut, chantier, heures, quantités. Au plus 62 jours. */
export async function listerFeuilles(p: { du: string; au: string; statut?: string | null; projectId?: string | null }) {
  if (!jourValide(p.du) || !jourValide(p.au) || p.au < p.du) return { ok: false as const, error: "Période invalide (du, au : AAAA-MM-JJ)." };
  if ((versDate(p.au).getTime() - versDate(p.du).getTime()) / 86_400_000 > 62) return { ok: false as const, error: "Période de 62 jours au plus." };
  const { db } = await prismaOrg();
  const fs = await db.feuilleEquipe.findMany({
    where: { jour: { gte: versDate(p.du), lte: versDate(p.au) }, ...(p.statut ? { statut: p.statut } : {}), ...(p.projectId ? { projectId: p.projectId } : {}) },
    orderBy: [{ jour: "desc" }],
    take: 300,
    select: { id: true, jour: true, statut: true, chefId: true, soumiseLe: true, approuveeLe: true, project: { select: { id: true, name: true } }, lignes: { select: { type: true, heures: true, quantite: true, unite: true, scheduleTaskId: true } } },
  });
  return {
    ok: true as const,
    feuilles: fs.map((f) => ({
      id: f.id, jour: versJour(f.jour), statut: f.statut, chefId: f.chefId, projet: f.project,
      soumiseLe: f.soumiseLe?.toISOString() ?? null, approuveeLe: f.approuveeLe?.toISOString() ?? null,
      heures: Math.round(f.lignes.reduce((s, l) => s + (l.type === "HEURES" ? Number(l.heures ?? 0) : 0), 0) * 100) / 100,
      quantites: f.lignes.filter((l) => l.type === "QUANTITE").map((l) => ({ scheduleTaskId: l.scheduleTaskId, quantite: Number(l.quantite ?? 0), unite: l.unite })),
    })),
  };
}

/**
 * Chantiers du jour où l'utilisateur peut ouvrir une feuille : terrain = ses affectations du jour ; chargé de projet =
 * ses projets avec une tâche ce jour-là ; bureau = tous les chantiers planifiés ou en cours avec une tâche ce jour-là.
 */
export async function chantiersDuJour(user: Utilisateur, jour: string): Promise<{ projectId: string; nom: string; adresse: string | null; statut: StatutFeuille | null }[]> {
  if (!jourValide(jour)) return [];
  const { db } = await prismaOrg();
  const d = versDate(jour);
  const filtreUser =
    user.role === "FIELD" ? { OR: [{ assignedToUserId: user.id }, { assignments: { some: { resource: { userId: user.id } } } }] } : {};
  const filtreProjet = user.role === "CHARGE_PROJET" ? { responsableId: user.id } : {};
  if (!["SUPERADMIN", "ADMIN", "OFFICE", "CHARGE_PROJET", "FIELD"].includes(user.role)) return [];
  const taches = await db.scheduleTask.findMany({
    where: { isMilestone: false, dateDebut: { lte: d }, dateFin: { gte: d }, ...filtreUser, project: { status: { in: ["PLANIFIE", "EN_COURS"] as ("PLANIFIE" | "EN_COURS")[] }, archivedAt: null, ...filtreProjet } },
    select: { project: { select: { id: true, name: true, address: true, city: true } } },
    take: 500,
  });
  const projets = new Map(taches.map((t) => [t.project.id, t.project]));
  const resumes = await resumesFeuillesJour(jour);
  return [...projets.values()]
    .map((p) => ({ projectId: p.id, nom: p.name, adresse: [p.address, p.city].filter(Boolean).join(", ") || null, statut: resumes[p.id]?.statut ?? null }))
    .sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
}


/**
 * Lot 8 (L8-02, côté bureau) — feuille de sélections : lectures et écritures (règles pures : ./selections.ts).
 * Tout passe par prismaOrg (entreprise courante). Chaque identifiant reçu (projet, tâche du Gantt, article de la liste
 * d'achat, sélection) est relu dans l'entreprise courante ET dans le projet avant d'écrire : sinon « introuvable ».
 * Rien n'est envoyé ni montré au client ici.
 */
import { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { jourQuebec, versDate, versJour, type Jour } from "./calendrier";
import {
  DELAI_COMMANDE_DEFAUT,
  dateLimiteEffective,
  ecartAllocation,
  nettoyerChamps,
  resumeSelections,
  sansMontants,
  urgenceSelection,
  type ChampsNettoyes,
  type ChampsSelection,
  type ResumeSelections,
  type StatutSelection,
} from "./selections";

export interface SelectionVue {
  id: string;
  titre: string;
  piece: string | null;
  statut: string;
  choix: string | null;
  note: string | null;
  ordre: number;
  /** Date limite retenue (saisie ou calculée) et sa source. */
  limite: Jour | null;
  sourceLimite: "manuelle" | "tache" | null;
  dateLimite: Jour | null;
  delaiCommandeJours: number;
  urgence: "retard" | "bientot" | null;
  joursRestants: number | null;
  tache: { id: string; nom: string; debut: Jour } | null;
  article: { id: string; description: string; statut: string } | null;
  /** Montants : null pour les rôles hors finances. */
  allocation: number | null;
  coutReel: number | null;
  ecart: number | null;
}

type Res<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const num = (d: Prisma.Decimal | null) => (d == null ? null : Number(d));
const dec = (n: number | null | undefined) => (n == null ? null : new Prisma.Decimal(n));
const jour = (d: Date | null) => (d ? versJour(d) : null);

/** Feuille d'un projet (montants seulement si `finance`) et son résumé (écart total à 0 hors finances). */
export async function listerSelections(projectId: string, o: { finance: boolean; aujourdhui?: Jour }): Promise<{ selections: SelectionVue[]; resume: ResumeSelections }> {
  const { db } = await prismaOrg();
  const aujourdhui = o.aujourdhui ?? jourQuebec(new Date());
  const lignes = await db.selectionProjet.findMany({ where: { projectId }, orderBy: [{ ordre: "asc" }, { createdAt: "asc" }] });
  const idsTaches = [...new Set(lignes.map((l) => l.scheduleTaskId).filter((x): x is string => !!x))];
  const idsArticles = [...new Set(lignes.map((l) => l.shoppingItemId).filter((x): x is string => !!x))];
  const [taches, articles] = await Promise.all([
    idsTaches.length ? db.scheduleTask.findMany({ where: { id: { in: idsTaches }, projectId }, select: { id: true, nom: true, dateDebut: true } }) : Promise.resolve([]),
    idsArticles.length ? db.shoppingItem.findMany({ where: { id: { in: idsArticles }, projectId }, select: { id: true, description: true, statut: true } }) : Promise.resolve([]),
  ]);
  const tacheDe = new Map(taches.map((t) => [t.id, { id: t.id, nom: t.nom, debut: versJour(t.dateDebut) }]));
  const articleDe = new Map(articles.map((a) => [a.id, a]));

  const vues: SelectionVue[] = lignes.map((l) => {
    const tache = l.scheduleTaskId ? tacheDe.get(l.scheduleTaskId) ?? null : null;
    const donnees = { dateLimite: jour(l.dateLimite), debutTache: tache?.debut ?? null, delaiCommandeJours: l.delaiCommandeJours, statut: l.statut };
    const eff = dateLimiteEffective(donnees);
    const u = urgenceSelection(donnees, aujourdhui);
    const allocation = num(l.allocation);
    const coutReel = num(l.coutReel);
    const vue: SelectionVue = {
      id: l.id, titre: l.titre, piece: l.piece, statut: l.statut, choix: l.choix, note: l.note, ordre: l.ordre,
      limite: eff.jour, sourceLimite: eff.source, dateLimite: donnees.dateLimite, delaiCommandeJours: l.delaiCommandeJours,
      urgence: u.niveau, joursRestants: u.jours, tache,
      article: l.shoppingItemId ? articleDe.get(l.shoppingItemId) ?? null : null,
      allocation, coutReel, ecart: ecartAllocation(allocation, coutReel),
    };
    return o.finance ? vue : sansMontants(vue);
  });
  const resume = resumeSelections(vues.map((v) => ({ dateLimite: v.dateLimite, debutTache: v.tache?.debut ?? null, delaiCommandeJours: v.delaiCommandeJours, statut: v.statut, allocation: v.allocation, coutReel: v.coutReel })), aujourdhui);
  return { selections: vues, resume };
}

/** Projet d'une sélection (pour les contrôles d'accès des actions) ; null si introuvable dans l'entreprise courante. */
export async function projetDeSelection(id: string): Promise<string | null> {
  const { db } = await prismaOrg();
  const s = await db.selectionProjet.findFirst({ where: { id: String(id) }, select: { projectId: true } });
  return s?.projectId ?? null;
}

/** Vérifie que la tâche et l'article appartiennent au projet (dans l'entreprise courante). */
async function verifierLiens(projectId: string, c: { scheduleTaskId?: string | null; shoppingItemId?: string | null }): Promise<string | null> {
  const { db } = await prismaOrg();
  if (c.scheduleTaskId && !(await db.scheduleTask.findFirst({ where: { id: c.scheduleTaskId, projectId }, select: { id: true } }))) return "Tâche du Gantt introuvable sur ce projet.";
  if (c.shoppingItemId && !(await db.shoppingItem.findFirst({ where: { id: c.shoppingItemId, projectId }, select: { id: true } }))) return "Article de la liste d'achat introuvable sur ce projet.";
  return null;
}

const message = (e: unknown) => (e instanceof Error ? e.message : "Champs invalides.");

/**
 * Crée une sélection. Avec `shoppingItemId` (« Proposer depuis la liste d'achat ») : titre, tâche liée et date de
 * commande au plus tard repris de l'article quand ils ne sont pas donnés ; allocation = montant estimé de l'article
 * seulement pour les rôles des finances. Un article ne porte qu'une sélection.
 */
export async function creerSelection(projectId: string, champs: ChampsSelection, o: { finance: boolean }): Promise<Res<{ id: string }>> {
  const { db, orgId } = await prismaOrg();
  if (!(await db.project.findFirst({ where: { id: String(projectId) }, select: { id: true } }))) return { ok: false, error: "Projet introuvable." };
  let c: ChampsNettoyes;
  try {
    c = nettoyerChamps({ statut: "A_CHOISIR", ...champs });
  } catch (e) {
    return { ok: false, error: message(e) };
  }
  if (!o.finance) {
    delete c.allocation;
    delete c.coutReel;
  }
  let titre = c.titre;
  let dateLimite = c.dateLimite ?? null;
  let scheduleTaskId = c.scheduleTaskId ?? null;
  let allocation = c.allocation ?? null;
  if (c.shoppingItemId) {
    const a = await db.shoppingItem.findFirst({ where: { id: c.shoppingItemId, projectId }, select: { id: true, description: true, scheduleTaskId: true, dateCommandeAuPlusTard: true, montantEstime: true } });
    if (!a) return { ok: false, error: "Article de la liste d'achat introuvable sur ce projet." };
    if (await db.selectionProjet.findFirst({ where: { projectId, shoppingItemId: a.id }, select: { id: true } })) return { ok: false, error: "Cet article a déjà sa sélection." };
    titre ??= a.description.slice(0, 200);
    if (!scheduleTaskId && a.scheduleTaskId && (await db.scheduleTask.findFirst({ where: { id: a.scheduleTaskId, projectId }, select: { id: true } }))) scheduleTaskId = a.scheduleTaskId;
    if (!dateLimite && !scheduleTaskId && a.dateCommandeAuPlusTard) dateLimite = versJour(a.dateCommandeAuPlusTard);
    if (o.finance && allocation == null && a.montantEstime != null) allocation = Number(a.montantEstime);
  }
  if (!titre) return { ok: false, error: "Donne un titre à la sélection (ex. : Céramique de la douche)." };
  const lien = await verifierLiens(projectId, { scheduleTaskId });
  if (lien) return { ok: false, error: lien };
  const ordre = c.ordre ?? (await db.selectionProjet.count({ where: { projectId } }));
  const s = await db.selectionProjet.create({
    data: {
      organizationId: orgId, projectId, titre, piece: c.piece ?? null, allocation: dec(allocation), dateLimite: dateLimite ? versDate(dateLimite) : null,
      delaiCommandeJours: c.delaiCommandeJours ?? DELAI_COMMANDE_DEFAUT, statut: c.statut ?? "A_CHOISIR", choix: c.choix ?? null,
      coutReel: dec(c.coutReel), scheduleTaskId, shoppingItemId: c.shoppingItemId ?? null, note: c.note ?? null, ordre,
    },
    select: { id: true },
  });
  return { ok: true, id: s.id };
}

/** Modifie les champs présents d'une sélection (montants : refusés hors finances, vérifié par l'action). */
export async function modifierSelection(id: string, champs: ChampsSelection, o: { finance: boolean }): Promise<Res<{ projectId: string }>> {
  const { db } = await prismaOrg();
  const s = await db.selectionProjet.findFirst({ where: { id: String(id) }, select: { id: true, projectId: true, shoppingItemId: true } });
  if (!s) return { ok: false, error: "Sélection introuvable." };
  let c: ChampsNettoyes;
  try {
    c = nettoyerChamps(champs);
  } catch (e) {
    return { ok: false, error: message(e) };
  }
  if (!o.finance) {
    delete c.allocation;
    delete c.coutReel;
  }
  const lien = await verifierLiens(s.projectId, c);
  if (lien) return { ok: false, error: lien };
  if (c.shoppingItemId && c.shoppingItemId !== s.shoppingItemId && (await db.selectionProjet.findFirst({ where: { projectId: s.projectId, shoppingItemId: c.shoppingItemId, id: { not: s.id } }, select: { id: true } }))) {
    return { ok: false, error: "Cet article a déjà sa sélection." };
  }
  const data: Prisma.SelectionProjetUpdateInput = {};
  if (c.titre !== undefined) data.titre = c.titre;
  if (c.piece !== undefined) data.piece = c.piece;
  if (c.allocation !== undefined) data.allocation = dec(c.allocation);
  if (c.coutReel !== undefined) data.coutReel = dec(c.coutReel);
  if (c.dateLimite !== undefined) data.dateLimite = c.dateLimite ? versDate(c.dateLimite) : null;
  if (c.delaiCommandeJours !== undefined) data.delaiCommandeJours = c.delaiCommandeJours;
  if (c.statut !== undefined) data.statut = c.statut;
  if (c.choix !== undefined) data.choix = c.choix;
  if (c.note !== undefined) data.note = c.note;
  if (c.scheduleTaskId !== undefined) data.scheduleTaskId = c.scheduleTaskId;
  if (c.shoppingItemId !== undefined) data.shoppingItemId = c.shoppingItemId;
  if (c.ordre !== undefined) data.ordre = c.ordre;
  await db.selectionProjet.update({ where: { id: s.id }, data });
  return { ok: true, projectId: s.projectId };
}

/** Change le statut (À choisir → Proposé → Choisi → Commandé, retours permis) ; `choix` noté en même temps si donné. */
export async function changerStatutSelection(id: string, statut: StatutSelection, choix?: string | null): Promise<Res<{ projectId: string }>> {
  return modifierSelection(id, choix === undefined ? { statut } : { statut, choix }, { finance: false });
}

export async function supprimerSelection(id: string): Promise<Res<{ projectId: string }>> {
  const { db } = await prismaOrg();
  const s = await db.selectionProjet.findFirst({ where: { id: String(id) }, select: { id: true, projectId: true } });
  if (!s) return { ok: false, error: "Sélection introuvable." };
  await db.selectionProjet.delete({ where: { id: s.id } });
  return { ok: true, projectId: s.projectId };
}

/** Choix des listes de la feuille : tâches du Gantt et articles de la liste d'achat sans sélection. */
export async function choixFeuilleSelections(projectId: string) {
  const { db } = await prismaOrg();
  const [taches, articles, prises] = await Promise.all([
    db.scheduleTask.findMany({ where: { projectId }, orderBy: [{ dateDebut: "asc" }, { ordre: "asc" }], select: { id: true, nom: true, dateDebut: true } }),
    db.shoppingItem.findMany({ where: { projectId, statut: { not: "ANNULE" } }, orderBy: [{ ordre: "asc" }, { createdAt: "asc" }], select: { id: true, description: true } }),
    db.selectionProjet.findMany({ where: { projectId, shoppingItemId: { not: null } }, select: { shoppingItemId: true } }),
  ]);
  const dejaPris = new Set(prises.map((p) => p.shoppingItemId));
  return {
    taches: taches.map((t) => ({ id: t.id, nom: t.nom, debut: versJour(t.dateDebut) })),
    articles: articles.filter((a) => !dejaPris.has(a.id)).map((a) => ({ id: a.id, description: a.description })),
  };
}

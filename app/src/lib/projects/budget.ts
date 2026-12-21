/**
 * Budget interne d'un projet (BudgetItem, une ligne par poste) : écriture, synchro de Project.budget et lecture
 * complète « interne vs soumission vs réel ». Postes : lib/projects/budget-postes.ts. Carte : lib/prevu-reel.ts.
 *
 * Project.budget = total des postes en dollars dès qu'un budget interne existe (HEURES est une quantité ; des heures
 * sans main-d'œuvre budgétée comptent heures × taux horaire coût). Tenu à jour à chaque écriture, et quand la liste
 * d'achat bouge si les matériaux y sont liés.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { CLES_MONTANT, prevuReelProjet, reelSurPostesBudgetes, type Comparaison, type Postes } from "@/lib/prevu-reel";
import { CLE_DU_POSTE, LIBELLE_POSTE, POSTES_BUDGET, estPosteBudget, type PosteBudget } from "./budget-postes";

type Db = PrismaClient | Prisma.TransactionClient;
const D = (n: number) => new Prisma.Decimal(n);
const r2 = (v: number) => Math.round(v * 100) / 100;

/** Poste à écrire. `null` (ou `retirer`) = retirer le poste : la ligne revient au repli sur la soumission. */
export interface PosteAEcrire {
  poste: PosteBudget;
  montant?: number | null;
  heures?: number | null;
  materiauxDepuisListeAchat?: boolean;
  ajustement?: number | null;
  note?: string | null;
  retirer?: boolean;
}

export interface LigneLecture {
  poste: PosteBudget;
  libelle: string;
  /** budget : poste du budget interne ; soumission : repli (montré, non compté dès qu'un budget interne existe) ; aucune. */
  source: "budget" | "soumission" | "aucune";
  /** Compté dans le coût prévu. */
  compte: boolean;
  /** Valeur retenue (heures pour HEURES, dollars sinon). */
  prevu: number | null;
  interne: number | null;
  soumission: number | null;
  reel: number;
  materiauxDepuisListeAchat?: boolean;
  totalListeAchat?: number | null;
  ajustement?: number | null;
  note?: string | null;
}

export interface BudgetLecture {
  projectId: string;
  projet: string;
  /** « budget interne », « soumission SOU-… », « mixte », « aucun ». */
  source: string;
  soumission: string | null;
  lignes: LigneLecture[];
  coutPrevu: number | null;
  coutPrevuSoumission: number | null;
  coutReel: number;
  /** Coût réel des seuls postes budgétés : à comparer au coût prévu quand un budget interne existe (null sinon). */
  coutReelPostesBudgetes: number | null;
  prixVenteHT: number | null;
  margePrevue: number | null;
  margePrevuePct: number | null;
  margeReellePct: number | null;
}

function versLecture(c: Comparaison, items: { poste: string; montantBudgete: Prisma.Decimal; quantite: Prisma.Decimal | null; depuisListeAchat: boolean; ajustement: Prisma.Decimal | null; note: string | null }[], totalListe: number): BudgetLecture {
  const p = c.prevu;
  const s = c.prevuSoumission?.source === "soumission" ? c.prevuSoumission : null;
  const lignes: LigneLecture[] = POSTES_BUDGET.map((poste) => {
    const k = CLE_DU_POSTE[poste] as keyof Postes;
    const item = items.find((i) => i.poste === poste);
    const budgete = p?.sources?.[k] === "budget";
    const lie = poste === "MATERIAUX" && !!item?.depuisListeAchat;
    return {
      poste, libelle: LIBELLE_POSTE[poste],
      source: budgete ? "budget" : s ? "soumission" : "aucune",
      compte: poste !== "HEURES" && (budgete || (!!p && !p.sources && p.source === "soumission")),
      prevu: p && (budgete || s) ? p[k] : null,
      interne: budgete ? p![k] : null,
      soumission: s ? s[k] : null,
      reel: c.reel[k],
      ...(lie ? { materiauxDepuisListeAchat: true, totalListeAchat: r2(totalListe), ajustement: item?.ajustement != null ? Number(item.ajustement) : 0 } : {}),
      ...(item?.note ? { note: item.note } : {}),
    };
  });
  const source = !p ? "aucun" : p.source === "interne" ? "budget interne" : p.source === "mixte" ? "mixte" : p.source === "soumission" ? `soumission ${p.soumission}` : "budget global du projet";
  return {
    projectId: c.projectId, projet: c.nom, source, soumission: s?.soumission ?? null, lignes,
    coutPrevu: p ? p.coutTotal : null, coutPrevuSoumission: s ? s.coutTotal : null, coutReel: c.reel.coutTotal, coutReelPostesBudgetes: reelSurPostesBudgetes(c),
    prixVenteHT: c.prixVenduHT, margePrevue: c.margePrevue ?? null, margePrevuePct: c.margePrevuePct ?? null, margeReellePct: c.margeReellePct,
  };
}

/** Budget complet du projet : prévu interne vs soumission vs réel par poste, source de chaque ligne, total, marge. */
export async function lireBudgetProjet(projectId: string, comparaison?: Promise<Comparaison | null>): Promise<BudgetLecture | null> {
  const { db } = await prismaOrg();
  // `comparaison` : prévu vs réel déjà lu par l'appelant (fiche du projet, L10-06) — évite de le recalculer.
  const c = await (comparaison ?? prevuReelProjet(projectId));
  if (!c) return null;
  const [items, liste] = await Promise.all([
    db.budgetItem.findMany({ where: { projectId } }),
    db.shoppingItem.aggregate({ _sum: { montantEstime: true }, where: { projectId, statut: { not: "ANNULE" } } }),
  ]);
  return versLecture(c, items, Number(liste._sum.montantEstime ?? 0));
}

/**
 * Remet à jour le montant des matériaux liés à la liste d'achat et Project.budget (total des postes). Sans budget
 * interne : ne touche à rien. À appeler après toute écriture du budget ou de la liste d'achat. Ne lève jamais.
 */
export async function synchroniserBudget(projectId: string): Promise<number | null> {
  try {
    const { db } = await prismaOrg();
    if (!(await db.budgetItem.count({ where: { projectId } }))) return null;
    const mat = await db.budgetItem.findFirst({ where: { projectId, poste: "MATERIAUX", depuisListeAchat: true }, select: { id: true, ajustement: true } });
    if (mat) {
      const liste = await db.shoppingItem.aggregate({ _sum: { montantEstime: true }, where: { projectId, statut: { not: "ANNULE" } } });
      await db.budgetItem.update({ where: { id: mat.id }, data: { montantBudgete: D(r2(Number(liste._sum.montantEstime ?? 0) + Number(mat.ajustement ?? 0))) } });
    }
    const c = await prevuReelProjet(projectId);
    const p = c?.prevu;
    if (!p?.sources) return null;
    const total = r2(CLES_MONTANT.reduce((s, k) => s + (p.sources![k] === "budget" ? p[k] : 0), 0));
    await db.project.update({ where: { id: projectId }, data: { budget: D(total) } });
    return total;
  } catch (e) {
    (await import("@/lib/journal")).journal.error("[budget] synchro", e);
    return null;
  }
}

/** Valide et écrit des postes (fusion par défaut ; `remplacer` efface ceux qui ne sont pas fournis). */
export async function ecrireBudgetProjet(projectId: string, postes: PosteAEcrire[], o: { remplacer?: boolean } = {}): Promise<{ ok: true; resume: string; budget: BudgetLecture } | { ok: false; error: string }> {
  const { db, orgId } = await prismaOrg();
  const projet = await db.project.findUnique({ where: { id: projectId }, select: { id: true } });
  if (!projet) return { ok: false, error: "Projet introuvable." };
  if (!Array.isArray(postes) || (!postes.length && !o.remplacer)) return { ok: false, error: "Aucun poste fourni." };
  const vus = new Set<string>();
  const fmt = (n: number) => `${n.toLocaleString("fr-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
  const ecrits: string[] = [];
  const ops: ((tx: Db) => Promise<unknown>)[] = [];
  for (const x of postes) {
    if (!estPosteBudget(x?.poste)) return { ok: false, error: `Poste inconnu : ${String(x?.poste)}. Postes permis : ${POSTES_BUDGET.join(", ")}.` };
    if (vus.has(x.poste)) return { ok: false, error: `Poste fourni deux fois : ${x.poste}.` };
    vus.add(x.poste);
    const cle = { projectId_poste: { projectId, poste: x.poste } };
    const note = typeof x.note === "string" && x.note.trim() ? x.note.trim().slice(0, 500) : null;
    const lie = x.poste === "MATERIAUX" && x.materiauxDepuisListeAchat === true;
    const valeur = x.poste === "HEURES" ? x.heures : x.montant;
    if (x.retirer || (valeur === null && !lie)) {
      ops.push((tx) => tx.budgetItem.deleteMany({ where: { projectId, poste: x.poste } }));
      ecrits.push(`${LIBELLE_POSTE[x.poste]} retiré`);
      continue;
    }
    if (x.poste === "HEURES") {
      if (typeof x.heures !== "number" || !Number.isFinite(x.heures) || x.heures < 0) return { ok: false, error: "HEURES : « heures » (nombre ≥ 0) est requis ; null pour retirer le poste." };
      const data = { quantite: D(r2(x.heures)), montantBudgete: D(0), depuisListeAchat: false, ajustement: null, note };
      ops.push((tx) => tx.budgetItem.upsert({ where: cle, create: { organizationId: orgId, projectId, poste: x.poste, ...data }, update: data }));
      ecrits.push(`${LIBELLE_POSTE.HEURES} ${r2(x.heures)} h`);
      continue;
    }
    if (lie) {
      const aj = x.ajustement == null ? 0 : x.ajustement;
      if (typeof aj !== "number" || !Number.isFinite(aj)) return { ok: false, error: "MATERIAUX : « ajustement » doit être un nombre." };
      const data = { depuisListeAchat: true, ajustement: D(r2(aj)), montantBudgete: D(0), quantite: null, note };
      ops.push((tx) => tx.budgetItem.upsert({ where: cle, create: { organizationId: orgId, projectId, poste: x.poste, ...data }, update: data }));
      ecrits.push(`${LIBELLE_POSTE.MATERIAUX} = liste d'achat${aj ? ` ${aj > 0 ? "+" : "−"} ${fmt(Math.abs(aj))}` : ""}`);
      continue;
    }
    if (x.materiauxDepuisListeAchat && x.poste !== "MATERIAUX") return { ok: false, error: "« materiauxDepuisListeAchat » ne vaut que pour le poste MATERIAUX." };
    if (typeof x.montant !== "number" || !Number.isFinite(x.montant) || x.montant < 0) return { ok: false, error: `${x.poste} : « montant » (nombre ≥ 0) est requis ; null pour retirer le poste.` };
    const data = { montantBudgete: D(r2(x.montant)), depuisListeAchat: false, ajustement: null, quantite: null, note };
    ops.push((tx) => tx.budgetItem.upsert({ where: cle, create: { organizationId: orgId, projectId, poste: x.poste, ...data }, update: data }));
    ecrits.push(`${LIBELLE_POSTE[x.poste]} ${fmt(r2(x.montant))}`);
  }
  await db.$transaction(async (tx) => {
    if (o.remplacer) await tx.budgetItem.deleteMany({ where: { projectId, poste: { notIn: [...vus] } } });
    for (const op of ops) await op(tx);
  });
  await synchroniserBudget(projectId);
  const budget = await lireBudgetProjet(projectId);
  if (!budget) return { ok: false, error: "Projet introuvable." };
  return { ok: true, resume: `${o.remplacer ? "Budget interne remplacé" : "Budget interne modifié"} : ${ecrits.join(" ; ") || "tous les postes retirés"}${budget.coutPrevu != null ? ` — coût prévu ${fmt(budget.coutPrevu)}` : ""}${budget.margePrevue != null ? `, marge prévue ${fmt(budget.margePrevue)} (${budget.margePrevuePct} %)` : ""}`, budget };
}

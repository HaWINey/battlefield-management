/**
 * Suivi du coût d'un projet AU FIL DES JOURS : heures pointées (× taux horaire coût) et achats (dépenses, factures
 * fournisseurs) cumulés jour après jour, contre le coût prévu et le prix de vente. Sert au graphique et au tableau de
 * l'onglet Argent. Comparaison à postes égaux : ni repas ni frais fixes imputés (ce ne sont pas des sorties d'argent
 * datées) — le coût prévu de référence les exclut aussi. `construireSuivi` est PUR (testé).
 */
import { prismaOrg } from "@/lib/organisation/db";
import { TAUX_HORAIRE } from "@/lib/soumission-pricing";
import { CLES_MONTANT, prevuReelProjet, reelSurPostesBudgetes, type CleMontant, type Comparaison } from "@/lib/prevu-reel";
import { jourQuebec, plusJours, versJour, type Jour } from "./calendrier";
import { etatsProjets } from "./tableau";

const r2 = (v: number) => Math.round(v * 100) / 100;

export interface EvenementCout { jour: Jour; heures?: number; achat?: number }
export interface PointSuivi {
  jour: Jour;
  /** Du jour. */
  heures: number;
  mainOeuvre: number;
  achats: number;
  /** Cumulés depuis le début. */
  heuresCumul: number;
  mainOeuvreCumul: number;
  achatsCumul: number;
  totalCumul: number;
}

export interface SuiviCouts {
  points: PointSuivi[];
  /** Jours où il s'est passé quelque chose (tableau), du plus récent au plus ancien. */
  journal: PointSuivi[];
  tauxHoraire: number;
  coutReel: number;
  /**
   * Coût réel À POSTES ÉGAUX avec le coût prévu (L2B-01) : avec un budget interne, seulement les postes budgétés
   * (le coût prévu ne compte qu'eux) ; sinon = coutReel. C'est lui qui sert au % consommé, aux alertes et à la santé.
   */
  coutReelCompare: number;
  heures: number;
  coutPrevu: number | null;
  heuresPrevues: number | null;
  prixVente: number | null;
  /** D'où vient le coût prévu : « budget interne » ou « soumission SOU-… ». */
  sourcePrevu: string | null;
  /** % du coût prévu déjà dépensé, et avancée des travaux en % : dépensé plus vite qu'on avance = alerte. */
  consommePct: number | null;
  avancee: number | null;
  /** « dates » : avancée estimée d'après les jours écoulés, jamais utilisée pour la projection (L2B-13). */
  avanceeSource: "taches" | "dates" | null;
  alerte: string | null;
  /** Coût final probable si le reste coûte au même rythme (réel ÷ avancée), dès 15 % d'avancée des TÂCHES. */
  projection: number | null;
  /** Même projection, sur le coût réel comparable : c'est elle qu'on compare au coût prévu. */
  projectionCompare: number | null;
  margeProjetee: number | null;
}

/** Postes du budget interne, tels qu'affichés sous la carte. */
const POSTE_COURT: Record<CleMontant, string> = {
  mainOeuvre: "main-d'œuvre", repas: "repas", materiaux: "matériaux", location: "location", sousTraitance: "sous-traitance", autres: "autres frais", fraisFixes: "frais fixes",
};

/**
 * Coût prévu de référence et coût réel comparable, à postes égaux — PUR (L2B-01). Budget interne (complet ou partiel) :
 * prévu = postes budgétés, réel = les mêmes postes seulement ; soumission : prévu sans repas ni frais fixes, réel = le
 * coût réel du suivi. `postes` : postes budgétés comparés (null sans budget interne).
 */
export function referenceCout(c: Pick<Comparaison, "prevu" | "reel"> | null, coutReel: number): { coutPrevu: number | null; coutReelCompare: number; postes: string[] | null } {
  const prevu = c?.prevu ?? null;
  if (!c || !prevu) return { coutPrevu: null, coutReelCompare: coutReel, postes: null };
  if (prevu.source === "interne" || prevu.source === "mixte") {
    const postes = CLES_MONTANT.filter((k) => prevu.sources?.[k] === "budget").map((k) => POSTE_COURT[k]);
    return { coutPrevu: prevu.coutTotal, coutReelCompare: reelSurPostesBudgetes(c) ?? coutReel, postes };
  }
  if (prevu.source === "soumission") return { coutPrevu: r2(prevu.mainOeuvre + prevu.materiaux + prevu.location + prevu.sousTraitance + prevu.autres), coutReelCompare: coutReel, postes: null };
  return { coutPrevu: null, coutReelCompare: coutReel, postes: null };
}

/** Série jour par jour entre `debut` et `fin` (bornes incluses, 200 jours au plus : au-delà, les jours vides sautent). */
export function construireSuivi(evts: EvenementCout[], o: { debut: Jour; fin: Jour; tauxHoraire: number }): PointSuivi[] {
  const parJour = new Map<Jour, { heures: number; achat: number }>();
  for (const e of evts) {
    const c = parJour.get(e.jour) ?? { heures: 0, achat: 0 };
    c.heures += e.heures ?? 0;
    c.achat += e.achat ?? 0;
    parJour.set(e.jour, c);
  }
  const premiers = [...parJour.keys()].sort()[0];
  const debut = premiers && premiers < o.debut ? premiers : o.debut;
  const dernier = [...parJour.keys()].sort().pop();
  const fin = dernier && dernier > o.fin ? dernier : o.fin;
  const jours: Jour[] = [];
  for (let j = debut, n = 0; j <= fin && n < 2000; j = plusJours(j, 1), n++) jours.push(j);
  const garder = jours.length > 200 ? jours.filter((j, i) => parJour.has(j) || i === 0 || i === jours.length - 1) : jours;
  let h = 0, mo = 0, a = 0;
  return garder.map((jour) => {
    const c = parJour.get(jour) ?? { heures: 0, achat: 0 };
    const mainOeuvre = r2(c.heures * o.tauxHoraire);
    h = r2(h + c.heures); mo = r2(mo + mainOeuvre); a = r2(a + c.achat);
    return { jour, heures: r2(c.heures), mainOeuvre, achats: r2(c.achat), heuresCumul: h, mainOeuvreCumul: mo, achatsCumul: a, totalCumul: r2(mo + a) };
  });
}

/** Lecture PURE de la santé : dépensé vs avancé, projection. */
export function lireSante(coutReel: number, coutPrevu: number | null, avancee: number | null, prixVente: number | null): Pick<SuiviCouts, "consommePct" | "alerte" | "projection" | "margeProjetee"> {
  const consommePct = coutPrevu && coutPrevu > 0 ? Math.round((coutReel / coutPrevu) * 100) : null;
  const projection = avancee != null && avancee >= 15 && avancee < 100 && coutReel > 0 ? r2(coutReel / (avancee / 100)) : avancee != null && avancee >= 100 ? coutReel : null;
  let alerte: string | null = null;
  if (coutPrevu && coutReel > coutPrevu) alerte = `Coût prévu dépassé de ${Math.round(((coutReel - coutPrevu) / coutPrevu) * 100)} %.`;
  // Avant 15 % d'avancée, rien à conclure : le matériel s'achète d'un coup au début.
  else if (consommePct != null && avancee != null && avancee >= 15 && avancee < 100 && consommePct > avancee + 10 && coutReel > 0) alerte = `${consommePct} % du coût prévu dépensé pour ${avancee} % d'avancée : ça coûte plus vite que ça avance.`;
  return { consommePct, alerte, projection, margeProjetee: projection != null && prixVente ? r2(prixVente - projection) : null };
}

/** Lignes lues en base pour UN projet (pointages, dépenses, lignes de factures fournisseurs imputées). */
export interface DonneesSuivi {
  pointages: { clockIn: Date; heuresTravaillees: unknown }[];
  depenses: { date: Date; montant: unknown }[];
  lignes: { montant: unknown; bill: { date: Date } }[];
}

/**
 * Assemblage PUR du suivi d'un projet à partir de ses lignes lues : partagé par `suiviCoutsProjet` (un projet) et
 * `suivisCoutsProjets` (liste des projets, lecture groupée, lib/projects/sante-liste.ts) — mêmes chiffres.
 */
export function assemblerSuivi(
  p: { dateDebut: Date | null; dateFin: Date | null; status: string },
  d: DonneesSuivi,
  comparaison: Comparaison | null,
  etat: { avancee: number; avanceeSource: "taches" | "dates" } | null,
  maintenant: Date,
): SuiviCouts {
  const evts: EvenementCout[] = [
    ...d.pointages.map((e) => ({ jour: jourQuebec(e.clockIn), heures: Number(e.heuresTravaillees) })),
    ...d.depenses.map((e) => ({ jour: jourQuebec(e.date), achat: Number(e.montant) })),
    ...d.lignes.map((l) => ({ jour: jourQuebec(l.bill.date), achat: Number(l.montant) })),
  ];
  const aujourdhui = jourQuebec(maintenant);
  const debut = p.dateDebut ? versJour(p.dateDebut) : aujourdhui;
  const finPrevue = p.dateFin ? versJour(p.dateFin) : debut;
  const points = construireSuivi(evts, { debut, fin: p.status === "TERMINE" ? finPrevue : finPrevue > aujourdhui ? finPrevue : aujourdhui, tauxHoraire: TAUX_HORAIRE });
  const dernier = points[points.length - 1];
  const prevu = comparaison?.prevu ?? null;
  const coutReel = dernier?.totalCumul ?? 0;
  // Coût prévu de référence et coût réel comparé, à postes égaux (L2B-01) : budget interne → postes budgétés des deux côtés.
  const { coutPrevu, coutReelCompare, postes } = referenceCout(comparaison, coutReel);
  const avancee = etat?.avancee ?? null;
  // Une avancée d'après les dates n'est qu'une estimation : aucune projection ni alerte de rythme dessus (L2B-13).
  const avanceeTaches = etat?.avanceeSource === "taches" ? avancee : null;
  const prixVente = comparaison?.prixVenduHT ?? null;
  const sante = lireSante(coutReelCompare, coutPrevu, avanceeTaches, null);
  const total = lireSante(coutReel, null, avanceeTaches, prixVente);
  return {
    points, journal: points.filter((x) => x.heures > 0 || x.achats > 0).reverse(), tauxHoraire: TAUX_HORAIRE, coutReel, coutReelCompare, heures: dernier?.heuresCumul ?? 0,
    coutPrevu: coutPrevu && coutPrevu > 0 ? coutPrevu : null, heuresPrevues: prevu && prevu.heures > 0 ? prevu.heures : null, prixVente,
    sourcePrevu: !prevu || !coutPrevu ? null : postes ? `budget interne, comparé sur les postes budgétés : ${postes.join(", ")}` : `soumission ${prevu.soumission ?? ""}, sans repas ni frais fixes`.trim(),
    avancee, avanceeSource: etat?.avanceeSource ?? null,
    consommePct: sante.consommePct, alerte: sante.alerte, projectionCompare: sante.projection,
    projection: total.projection, margeProjetee: total.margeProjetee,
  };
}

/** Statuts des factures fournisseurs qui comptent dans le coût réel. */
export const STATUTS_FACTURE_EXCLUS = ["BROUILLON", "ANNULEE"] as const;

export async function suiviCoutsProjet(projectId: string, maintenant: Date = new Date(), comparaisonLue?: Promise<Comparaison | null>): Promise<SuiviCouts | null> {
  const { db } = await prismaOrg();
  const p = await db.project.findUnique({ where: { id: projectId }, select: { id: true, dateDebut: true, dateFin: true, status: true } });
  if (!p) return null;
  const [pointages, depenses, lignes, comparaison, etats] = await Promise.all([
    db.timeClockEntry.findMany({ where: { projectId, heuresTravaillees: { not: null } }, select: { clockIn: true, heuresTravaillees: true } }),
    db.expense.findMany({ where: { projectId }, select: { date: true, montant: true } }),
    // Lignes de factures fournisseurs imputées au projet (sur la facture du projet ou d'un autre).
    db.billLine.findMany({ where: { bill: { statut: { notIn: [...STATUTS_FACTURE_EXCLUS] } }, OR: [{ projectId }, { projectId: null, bill: { projectId } }] }, select: { montant: true, bill: { select: { date: true } } } }),
    // Prévu vs réel déjà lu par l'appelant (fiche du projet, L10-06) : pas de second calcul.
    (comparaisonLue ?? prevuReelProjet(projectId)).catch(() => null),
    etatsProjets([projectId], maintenant).catch(() => null),
  ]);
  return assemblerSuivi(p, { pointages, depenses, lignes }, comparaison, etats?.get(projectId) ?? null, maintenant);
}

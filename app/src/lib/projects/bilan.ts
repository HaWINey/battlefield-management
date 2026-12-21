/**
 * BILAN DE FIN DE PROJET (lot 10.1) : prévu (soumission), budget interne et réel par poste (lireBudgetProjet), heures
 * vendues / réelles, durée prévue / réelle, marge prévue / réelle, et 3 à 5 CONSTATS en phrases écrites par des RÈGLES
 * (aucune IA). `constatsBilan` et `construireBilan` sont PURES (bilan.test.ts) ; `bilanProjet` charge. Lecture seule ;
 * contient des montants : rôles des finances seulement.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { lireBudgetProjet, type BudgetLecture } from "./budget";
import type { PosteBudget } from "./budget-postes";
import { jourQuebec, versJour, type Calendrier, type Jour } from "./calendrier";

const r2 = (v: number) => Math.round(v * 100) / 100;
const h1 = (v: number) => (Math.round(v * 10) / 10).toLocaleString("fr-CA");

export interface PosteBilan {
  poste: PosteBudget;
  libelle: string;
  /** Prévu de la soumission, budget interne, réel (heures pour HEURES, dollars sinon). */
  soumission: number | null;
  interne: number | null;
  reel: number;
  /** Référence de comparaison : budget interne s'il existe, sinon la soumission. */
  prevu: number | null;
  /** Écart du réel sur la référence, en % (null si pas de référence). */
  ecartPct: number | null;
}

export interface BilanProjet {
  projectId: string;
  projet: string;
  status: string;
  sourcePrevu: string;
  soumission: string | null;
  prixVenteHT: number | null;
  coutPrevuSoumission: number | null;
  coutPrevu: number | null;
  coutReel: number;
  postes: PosteBilan[];
  heures: { vendues: number | null; budget: number | null; reelles: number };
  duree: { debut: Jour | null; fin: Jour | null; prevueJours: number | null; premierPointage: Jour | null; dernierPointage: Jour | null; reelleJours: number | null; joursTravailles: number };
  marge: { prevue: number | null; prevuePct: number | null; reelle: number | null; reellePct: number | null };
  constats: string[];
}

const ecart = (reel: number, prevu: number | null) => (prevu && prevu > 0 ? Math.round((reel / prevu - 1) * 100) : null);
const signe = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0");

/** Fonction PURE : 3 à 5 constats, les plus parlants d'abord. */
export function constatsBilan(b: Omit<BilanProjet, "constats">): string[] {
  const c: string[] = [];
  // 1. Main-d'œuvre : heures réelles contre heures vendues (à défaut, budget interne).
  const refH = b.heures.vendues ?? b.heures.budget;
  const motH = b.heures.vendues != null ? "vendues" : "budgétées";
  if (b.heures.reelles <= 0) c.push("Main-d'œuvre : aucune heure pointée sur ce projet, impossible de mesurer.");
  else if (refH && refH > 0) {
    const e = ecart(b.heures.reelles, refH)!;
    c.push(Math.abs(e) < 5
      ? `Main-d'œuvre : heures conformes (${h1(b.heures.reelles)} h pour ${h1(refH)} h ${motH}).`
      : `Main-d'œuvre : ${signe(e)} % d'heures (${h1(b.heures.reelles)} h pour ${h1(refH)} h ${motH}).`);
  } else c.push(`Main-d'œuvre : ${h1(b.heures.reelles)} h pointées, aucune heure prévue pour comparer.`);
  // 2. Postes d'achats.
  for (const [poste, nom] of [["MATERIAUX", "Matériaux"], ["SOUS_TRAITANCE", "Sous-traitance"], ["LOCATION_CARBURANT", "Location d'équipement"]] as const) {
    const p = b.postes.find((x) => x.poste === poste);
    if (!p || p.prevu == null || p.prevu <= 0) continue;
    const ref = p.interne != null ? "budget" : "prévu";
    if (p.reel <= 0) { if (poste === "MATERIAUX") c.push(`${nom} : aucun achat rattaché au projet (factures ou dépenses à rattacher ?).`); continue; }
    const e = p.ecartPct!;
    if (Math.abs(e) < 5) { if (poste === "MATERIAUX") c.push(`${nom} : dans le ${ref}.`); continue; }
    if (poste !== "MATERIAUX" && Math.abs(e) < 10) continue;
    c.push(e < 0 ? `${nom} : sous le ${ref} de ${Math.abs(e)} %.` : `${nom} : au-dessus du ${ref} de ${e} %.`);
  }
  // 3. Durée.
  const d = b.duree;
  if (d.prevueJours && d.joursTravailles > 0) {
    const diff = d.joursTravailles - d.prevueJours;
    c.push(diff === 0
      ? `Durée : ${d.joursTravailles} jours travaillés, comme prévu.`
      : `Durée : ${d.joursTravailles} jour${d.joursTravailles > 1 ? "s" : ""} travaillé${d.joursTravailles > 1 ? "s" : ""} pour ${d.prevueJours} prévu${d.prevueJours > 1 ? "s" : ""} (${signe(diff)}).`);
  }
  // 4. Marge.
  if (b.marge.reellePct != null && b.marge.prevuePct != null) {
    const diff = Math.round(b.marge.reellePct - b.marge.prevuePct);
    c.push(`Marge : ${Math.round(b.marge.reellePct)} % réelle pour ${Math.round(b.marge.prevuePct)} % prévue${diff ? ` (${signe(diff)} points)` : ""}.`);
  } else if (b.marge.reellePct != null) c.push(`Marge réelle : ${Math.round(b.marge.reellePct)} % du prix de vente.`);
  else if (b.prixVenteHT == null) c.push("Marge : aucune soumission acceptée ni facture, impossible de la calculer.");
  // Au moins 3 : ce qui manque pour un bilan complet.
  if (c.length < 3 && b.coutPrevu == null) c.push("Prévu : aucun budget interne ni soumission détaillée liée au projet.");
  if (c.length < 3 && !d.prevueJours) c.push("Durée : dates de début et de fin prévues absentes.");
  if (c.length < 3) c.push(`Coût réel : ${b.coutPrevu ? `${Math.round((b.coutReel / b.coutPrevu) * 100)} % du coût prévu` : "sans coût prévu pour comparer"}.`);
  return c.slice(0, 5);
}

/** Fonction PURE : assemble le bilan depuis la lecture du budget et les pointages. */
export function construireBilan(
  p: { id: string; name: string; status: string; dateDebut: Jour | null; dateFin: Jour | null },
  budget: BudgetLecture | null,
  joursPointes: Jour[],
  cal: Calendrier,
): BilanProjet {
  const postes: PosteBilan[] = (budget?.lignes ?? []).map((l) => {
    const prevu = l.interne ?? l.soumission;
    return { poste: l.poste, libelle: l.libelle, soumission: l.soumission, interne: l.interne, reel: l.reel, prevu, ecartPct: ecart(l.reel, prevu) };
  });
  const lh = postes.find((x) => x.poste === "HEURES");
  const jours = [...new Set(joursPointes)].sort();
  const premier = jours[0] ?? null;
  const dernier = jours[jours.length - 1] ?? null;
  const prix = budget?.prixVenteHT ?? null;
  const coutReel = budget?.coutReel ?? 0;
  const sansCorps: Omit<BilanProjet, "constats"> = {
    projectId: p.id, projet: p.name, status: p.status, sourcePrevu: budget?.source ?? "aucun", soumission: budget?.soumission ?? null,
    prixVenteHT: prix, coutPrevuSoumission: budget?.coutPrevuSoumission ?? null, coutPrevu: budget?.coutPrevu ?? null, coutReel,
    postes,
    heures: { vendues: lh?.soumission ?? null, budget: lh?.interne ?? null, reelles: lh?.reel ?? 0 },
    duree: {
      debut: p.dateDebut, fin: p.dateFin,
      prevueJours: p.dateDebut && p.dateFin && p.dateFin >= p.dateDebut ? cal.compter(p.dateDebut, p.dateFin) : null,
      premierPointage: premier, dernierPointage: dernier,
      reelleJours: premier && dernier ? Math.max(1, cal.compter(premier, dernier)) : null,
      joursTravailles: jours.length,
    },
    marge: {
      prevue: budget?.margePrevue ?? null, prevuePct: budget?.margePrevuePct ?? null,
      reelle: prix != null && prix > 0 && coutReel > 0 ? r2(prix - coutReel) : null,
      reellePct: prix != null && prix > 0 && coutReel > 0 ? r2(((prix - coutReel) / prix) * 100) : null,
    },
  };
  return { ...sansCorps, constats: constatsBilan(sansCorps) };
}

/** Bilan d'un projet (null s'il n'existe pas). */
export async function bilanProjet(projectId: string): Promise<BilanProjet | null> {
  const { db } = await prismaOrg();
  const p = await db.project.findUnique({ where: { id: projectId }, select: { id: true, name: true, status: true, dateDebut: true, dateFin: true } });
  if (!p) return null;
  const { calendrierOrg } = await import("./start");
  const [budget, pointages, { cal }] = await Promise.all([
    lireBudgetProjet(projectId).catch(() => null),
    db.timeClockEntry.findMany({ where: { projectId, heuresTravaillees: { gt: 0 } }, select: { clockIn: true } }),
    calendrierOrg(db),
  ]);
  return construireBilan(
    { id: p.id, name: p.name, status: p.status, dateDebut: p.dateDebut ? versJour(p.dateDebut) : null, dateFin: p.dateFin ? versJour(p.dateFin) : null },
    budget, pointages.map((x) => jourQuebec(x.clockIn)), cal,
  );
}

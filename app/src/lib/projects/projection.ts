/**
 * COÛT PROJETÉ d'un projet (lot 6, fiche L6-02, première vague) : coût final prévu, coût à terminer et marge finale prévue,
 * poste par poste. Fonction PURE (projection.test.ts) ; la lecture en base est dans projection-donnees.ts.
 *
 * Formules (montants HT ; p = poste du budget interne : main-d'œuvre, repas, matériaux, location, sous-traitance, autres
 * frais, frais fixes) :
 *  - budget B_p  : prévu affiché du poste (budget interne s'il est budgété, sinon la soumission ; lib/prevu-reel.ts) ;
 *  - réel R_p    : réel à date du poste (heures × taux, repas, frais fixes, dépenses et factures fournisseurs) ;
 *  - engagé E_p  : bons de commande émis non facturés, par poste du type du bon (lib/achats/bons-regles.ts, L6-03) ;
 *  - reste RAF_p : max(0, B_p − R_p − E_p) (pas encore de « reste à faire » saisi : il demande une migration) ;
 *  - à terminer  : E_p + RAF_p ; coût final C_p = R_p + E_p + RAF_p ; projet TERMINÉ : C = R (marge réelle) ;
 *  - marge finale prévue M = V − C, M % = M ÷ V, V = contrat révisé (soumissions acceptées + avenants acceptés) ;
 *  - marge prévue de référence M0 % = (V − Σ B_p) ÷ V ; écart = M % − M0 % en points.
 * Le rythme de la main-d'œuvre (R_MO × (1 − a) ÷ a, avancée des TÂCHES entre 20 et 99 %) est montré à côté, hors total.
 * L'alerte d'écart ne contient AUCUN montant (des points seulement).
 */
import { CLES_MONTANT, type CleMontant } from "@/lib/prevu-reel";

const r2 = (v: number) => Math.round(v * 100) / 100;
const r1 = (v: number) => Math.round(v * 10) / 10;

export const LIBELLE_POSTE: Record<CleMontant, string> = {
  mainOeuvre: "Main-d'œuvre", repas: "Repas", materiaux: "Matériaux", location: "Location et carburant", sousTraitance: "Sous-traitance", autres: "Autres frais", fraisFixes: "Frais fixes",
};

/** Seuil d'écart de marge par défaut (points sous la marge prévue) : prudent, réglable par organisation. */
export const SEUIL_ECART_DEFAUT = 5;
export const SEUIL_ECART_MIN = 1;
export const SEUIL_ECART_MAX = 50;

/** Seuil lu d'un réglage (texte) : borné, défaut si illisible. */
export function lireSeuil(v: string | null | undefined): number {
  const n = v == null || v.trim() === "" ? NaN : Number(v);
  if (!Number.isFinite(n)) return SEUIL_ECART_DEFAUT;
  return Math.min(SEUIL_ECART_MAX, Math.max(SEUIL_ECART_MIN, r1(n)));
}

export interface EntreeProjection {
  /** Contrat révisé HT (revenuProjet().vendu) ; null = aucune soumission acceptée. */
  vendu: number | null;
  /** Prévu par poste (null = aucun coût prévu connu). */
  prevu: Partial<Record<CleMontant, number>> | null;
  reel: Partial<Record<CleMontant, number>>;
  /** Engagé non facturé par poste (bons de commande émis) ; absent = 0. */
  engage?: Partial<Record<CleMontant, number>>;
  /** Avancée des TÂCHES en % (null si elle n'est estimée que d'après les dates). */
  avancee: number | null;
  termine: boolean;
  /** Facturé HT à ce jour et encaissé (paiements reçus, taxes comprises). */
  facture: number;
  encaisse: number;
  seuilEcartPoints?: number;
}

export interface PosteProjete {
  cle: CleMontant;
  libelle: string;
  budget: number;
  reel: number;
  engage: number;
  resteAFaire: number;
  coutFinal: number;
  /** coût final − budget (positif = dépassement). */
  ecart: number;
}

export interface AlerteEcart {
  niveau: "jaune" | "rouge";
  /** Sans montant. */
  texte: string;
}

export interface Projection {
  postes: PosteProjete[];
  vendu: number | null;
  coutPrevu: number | null;
  coutReel: number;
  engage: number;
  coutATerminer: number;
  coutProjete: number;
  margeFinale: number | null;
  margeFinalePct: number | null;
  margePrevue: number | null;
  margePrevuePct: number | null;
  /** M % − M0 %, en points (négatif = la marge baisse). */
  ecartPoints: number | null;
  /** Avancement d'après les coûts : min(1, réel ÷ coût final), en %. */
  avancementCoutsPct: number | null;
  /** Reste de main-d'œuvre au rythme actuel (indicatif, hors total) ; null hors 20–99 % d'avancée des tâches. */
  resteMainOeuvreAuRythme: number | null;
  facture: number;
  encaisse: number;
  /** Contrat révisé − facturé (null sans contrat). */
  resteAFacturer: number | null;
  seuilEcartPoints: number;
  alerte: AlerteEcart | null;
  /** Ce qui rend le chiffre moins sûr (affiché tel quel). */
  limites: string[];
}

/** Fonction PURE. */
export function calculerProjection(e: EntreeProjection): Projection {
  const seuil = e.seuilEcartPoints ?? SEUIL_ECART_DEFAUT;
  const postes: PosteProjete[] = CLES_MONTANT.map((cle) => {
    const budget = r2(Math.max(0, e.prevu?.[cle] ?? 0));
    const reel = r2(Math.max(0, e.reel[cle] ?? 0));
    const engage = e.termine ? 0 : r2(Math.max(0, e.engage?.[cle] ?? 0));
    const resteAFaire = e.termine ? 0 : r2(Math.max(0, budget - reel - engage));
    const coutFinal = r2(reel + engage + resteAFaire);
    return { cle, libelle: LIBELLE_POSTE[cle], budget, reel, engage, resteAFaire, coutFinal, ecart: r2(coutFinal - budget) };
  });
  const somme = (f: (p: PosteProjete) => number) => r2(postes.reduce((s, p) => s + f(p), 0));
  const coutPrevu = e.prevu ? somme((p) => p.budget) : null;
  const coutReel = somme((p) => p.reel);
  const engage = somme((p) => p.engage);
  const coutATerminer = somme((p) => p.engage + p.resteAFaire);
  const coutProjete = somme((p) => p.coutFinal);
  const v = e.vendu != null && e.vendu > 0 ? e.vendu : null;
  const margeFinale = v != null ? r2(v - coutProjete) : null;
  const margeFinalePct = v != null && margeFinale != null ? r1((margeFinale / v) * 100) : null;
  const margePrevue = v != null && coutPrevu != null && coutPrevu > 0 ? r2(v - coutPrevu) : null;
  const margePrevuePct = v != null && margePrevue != null ? r1((margePrevue / v) * 100) : null;
  const ecartPoints = margeFinalePct != null && margePrevuePct != null ? r1(margeFinalePct - margePrevuePct) : null;
  const a = e.avancee;
  const resteMainOeuvreAuRythme = !e.termine && a != null && a >= 20 && a <= 99 && (e.reel.mainOeuvre ?? 0) > 0 ? r2(((e.reel.mainOeuvre ?? 0) * (100 - a)) / a) : null;

  let alerte: AlerteEcart | null = null;
  if (ecartPoints != null && ecartPoints <= -seuil / 2) {
    const depasses = postes.filter((p) => p.ecart > 0.005 && p.budget > 0).map((p) => p.libelle.toLowerCase());
    const pts = Math.abs(ecartPoints).toLocaleString("fr-CA");
    alerte = {
      niveau: ecartPoints <= -seuil ? "rouge" : "jaune",
      texte: `Marge finale prévue ${pts} point${Math.abs(ecartPoints) >= 2 ? "s" : ""} sous la marge prévue${depasses.length ? ` (dépassement : ${depasses.join(", ")})` : ""}.`,
    };
  }

  const limites: string[] = [];
  if (v == null) limites.push("aucune soumission acceptée : pas de marge");
  if (!e.prevu || !coutPrevu) limites.push("aucun coût prévu : le coût final = le coût réel à ce jour");
  if (!e.termine) limites.push("reste à faire = budget non dépensé (pas encore saisi par poste)");

  return {
    postes, vendu: v, coutPrevu, coutReel, engage, coutATerminer, coutProjete, margeFinale, margeFinalePct, margePrevue, margePrevuePct, ecartPoints,
    avancementCoutsPct: coutProjete > 0 ? Math.round(Math.min(1, coutReel / coutProjete) * 100) : null,
    resteMainOeuvreAuRythme, facture: r2(e.facture), encaisse: r2(e.encaisse), resteAFacturer: v != null ? r2(v - e.facture) : null,
    seuilEcartPoints: seuil, alerte, limites,
  };
}

export interface FactureEcheance { numero: string; statut: string; total: number; paye: number; dateEcheance: Date | string | null }

/** Prochaine échéance de paiement : la facture envoyée non soldée dont l'échéance arrive le plus tôt (PURE). */
export function prochaineEcheance(factures: FactureEcheance[]): { numero: string; reste: number; le: string } | null {
  const ouvertes = factures
    .filter((f) => (f.statut === "ENVOYEE" || f.statut === "EN_RETARD") && f.dateEcheance && f.total - f.paye > 0.005)
    .map((f) => ({ numero: f.numero, reste: r2(f.total - f.paye), le: (typeof f.dateEcheance === "string" ? f.dateEcheance : f.dateEcheance!.toISOString()).slice(0, 10) }))
    .sort((x, y) => x.le.localeCompare(y.le));
  return ouvertes[0] ?? null;
}

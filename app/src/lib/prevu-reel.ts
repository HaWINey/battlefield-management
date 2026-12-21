/**
 * PRÉVU vs RÉEL d'un projet — la base de l'apprentissage des soumissions.
 *
 * PRÉVU : le BUDGET INTERNE du projet par poste s'il existe (lib/projects/budget.ts) ; sinon, poste par poste, la
 * soumission : estimation de l'estimateur liée à la soumission acceptée (Estimate.resultat des options retenues),
 * à défaut l'ancienne soumission IA (Quote.aiDraft.details), à défaut le prix de vente ÷ markup (coût global).
 * L'APPRENTISSAGE (ratios, chantiers fiables) compare toujours le réel à la SOUMISSION, jamais au budget interne.
 * RÉEL  : heures pointées sur le projet + dépenses et factures fournisseurs rattachées au projet.
 *
 * Main-d'œuvre et repas sont comptés de la MÊME façon des deux côtés (65 $/h, 30 $/jour-personne —
 * lib/soumission-pricing.ts) : leur écart mesure les QUANTITÉS (heures, jours).
 * FRAIS FIXES : prévu = taux écrit dans l'estimation (repli 702 $) ; réel = COÛT RÉEL par jour
 * pointé selon le type du chantier (COUT_REEL_FRAIS_FIXES_PAR_TYPE : 702 $ extérieur, 500 $
 * rénovation). En rénovation, l'écart prévu 350 → réel 500 est VOULU : c'est l'administration
 * qu'Jean absorbe (voir le commentaire de la table). Ne pas l'aligner.
 *
 * Ce module ne fait AUCUNE écriture.
 */
import type { Prisma } from "@prisma/client";
import type { ResultatEstimation, ResultatOption } from "@/lib/estimate/types";
import { optionsSignees } from "@/lib/estimate/acceptation";
import { CLE_DU_POSTE, estPosteBudget, type LigneBudget } from "@/lib/projects/budget-postes";
import { calculerRevenu } from "@/lib/projects/revenu";
import { ordonnerSignees } from "@/lib/projects/soumissions-signees";
import { prismaOrg } from "@/lib/organisation/db";
import {
  FRAIS_FIXES_JOUR, MARKUP, REPAS_JOUR, TAUX_HORAIRE, coutLocation, coutReelFraisFixesPour, type EstimationDetail,
} from "@/lib/soumission-pricing";

const r2 = (v: number) => Math.round(v * 100) / 100;

// ── Catégories de travaux (pour trouver des chantiers comparables) ───────────
export const CATEGORIES_TRAVAUX: { cle: string; libelle: string; motif: RegExp }[] = [
  { cle: "pave", libelle: "Pavé", motif: /pav[ée]|uni-?pierre|dalle/i },
  { cle: "polymere", libelle: "Nettoyage / polymère", motif: /polym[èe]re|techniseal|nettoyage|lavage/i },
  { cle: "remise-niveau", libelle: "Remise à niveau", motif: /remise [àa] niveau|redress|affaiss/i },
  { cle: "marches", libelle: "Marches / escalier", motif: /marche|escalier|palier|perron/i },
  { cle: "muret", libelle: "Muret", motif: /muret|mur de soutènement|couronnement/i },
  { cle: "asphalte", libelle: "Asphalte", motif: /asphalt|bitum/i },
  { cle: "excavation", libelle: "Excavation / drainage", motif: /excavat|drain|fondation|terrassement/i },
  { cle: "paysager", libelle: "Aménagement paysager", motif: /tourbe|gazon|paysag|plate-?bande|plantation|arbuste/i },
  { cle: "patio", libelle: "Patio / terrasse bois", motif: /patio|terrasse|galerie|balcon|deck/i },
  { cle: "cuisine", libelle: "Cuisine", motif: /cuisine|armoire|comptoir|[îi]lot|p[ée]ninsule/i },
  { cle: "sdb", libelle: "Salle de bain", motif: /salle de bain|douche|bain|toilette|vanit[ée]|c[ée]ramique murale/i },
  { cle: "sous-sol", libelle: "Sous-sol / finition", motif: /sous-sol|gypse|finition int|cloison/i },
  { cle: "plancher", libelle: "Plancher", motif: /plancher|c[ée]ramique|vinyle|bois franc/i },
];
const INTERIEUR = new Set(["cuisine", "sdb", "sous-sol", "plancher"]);

export function categoriesTravaux(texte: string): string[] {
  return CATEGORIES_TRAVAUX.filter((c) => c.motif.test(texte)).map((c) => c.cle);
}
export const libelleCategorie = (cle: string) => CATEGORIES_TRAVAUX.find((c) => c.cle === cle)?.libelle ?? cle;
export const estInterieur = (cats: string[]) => cats.some((c) => INTERIEUR.has(c));

/** Ressemblance entre deux chantiers : catégories communes ; même famille (int./ext.) au minimum. */
export function ressemblance(a: string[], b: string[]): number {
  const communes = a.filter((c) => b.includes(c)).length;
  if (communes) return communes;
  if (!a.length || !b.length) return 0;
  return estInterieur(a) === estInterieur(b) ? 0.25 : 0;
}

// ── Prévu ────────────────────────────────────────────────────────────────────
export interface Postes {
  heures: number;
  joursChantier: number;
  joursPersonnes: number;
  mainOeuvre: number;
  repas: number;
  materiaux: number;
  location: number;
  sousTraitance: number;
  autres: number;
  fraisFixes: number;
  coutTotal: number;
}
export type CleMontant = "mainOeuvre" | "repas" | "materiaux" | "location" | "sousTraitance" | "autres" | "fraisFixes";
export const CLES_MONTANT: CleMontant[] = ["mainOeuvre", "repas", "materiaux", "location", "sousTraitance", "autres", "fraisFixes"];
export interface Prevu extends Postes {
  /**
   * soumission : estimation de la soumission ; budget : budget global du projet ÷ markup (ancien repli) ;
   * interne : budget interne par poste ; mixte : budget interne sur certains postes, soumission montrée sur les autres.
   */
  source: "soumission" | "budget" | "interne" | "mixte";
  /** Soumission d'origine (numéro) et options retenues, si le prévu (ou son repli) vient d'une soumission. */
  soumission?: string;
  options?: string[];
  /** D'où vient chaque ligne quand un budget interne existe. */
  sources?: Partial<Record<keyof Postes, "budget" | "soumission">>;
  /**
   * Lignes montrées d'après la soumission mais NON comptées dans le coût prévu : dès qu'un budget interne existe, le
   * coût prévu est le total des postes budgétés (ce que l'entreprise pense réellement dépenser).
   */
  horsTotal?: (keyof Postes)[];
}

const vide = (): Postes => ({
  heures: 0, joursChantier: 0, joursPersonnes: 0, mainOeuvre: 0, repas: 0, materiaux: 0,
  location: 0, sousTraitance: 0, autres: 0, fraisFixes: 0, coutTotal: 0,
});
function total(p: Postes): Postes {
  return { ...p, coutTotal: r2(p.mainOeuvre + p.repas + p.materiaux + p.location + p.sousTraitance + p.autres + p.fraisFixes) };
}

export function prevuDepuisDetails(details: EstimationDetail[]): Postes {
  const p = vide();
  // Taux horaire écrit dans l'option (autre organisation : sa politique) ; sinon calcul d'origine (heures × 65 $).
  let moParTaux = 0;
  let tauxPropre = false;
  for (const d of details) {
    const { employes, jours, heuresParJour } = d.mainOeuvre;
    p.heures += employes * jours * heuresParJour;
    p.joursChantier += jours;
    p.joursPersonnes += employes * jours;
    p.repas += employes * jours * (d.repasParJour ?? REPAS_JOUR);
    moParTaux += employes * jours * heuresParJour * (d.tauxHoraire ?? TAUX_HORAIRE);
    if (d.tauxHoraire !== undefined) tauxPropre = true;
    p.location += d.equipement.reduce((s, e) => s + coutLocation(e.nom, e.jours), 0);
    for (const m of d.materiaux) {
      const c = m.quantite * m.prixUnitaire;
      if (/^sous-traitance/i.test(m.nom)) p.sousTraitance += c; else p.materiaux += c;
    }
    p.fraisFixes += jours * (d.fraisFixesParJour ?? FRAIS_FIXES_JOUR);
  }
  p.mainOeuvre = tauxPropre ? moParTaux : p.heures * TAUX_HORAIRE;
  for (const k of Object.keys(p) as (keyof Postes)[]) p[k] = r2(p[k]);
  return total(p);
}

/**
 * Prévu tiré d'une estimation de l'estimateur (Estimate.resultat) : coûts des options retenues. Livraisons avec les
 * matériaux ; forfaits, mobilisation, trajet et contingence dans « autres ».
 */
export function prevuDepuisEstimation(options: Pick<ResultatOption, "couts" | "planification">[]): Postes {
  const p = vide();
  for (const o of options) {
    const c = o.couts;
    const pl = o.planification;
    p.heures += pl?.heuresPersonne ?? 0;
    p.joursChantier += pl?.jours ?? 0;
    p.joursPersonnes += (pl?.jours ?? 0) * (pl?.equipe ?? 0);
    p.mainOeuvre += c.mainOeuvre ?? 0;
    p.repas += c.repas ?? 0;
    p.materiaux += (c.materiaux ?? 0) + (c.livraisons ?? 0);
    p.location += c.equipement ?? 0;
    p.sousTraitance += c.sousTraitance ?? 0;
    p.autres += (c.forfaits ?? 0) + (c.mobilisation ?? 0) + (c.trajet ?? 0) + (c.contingence ?? 0);
    p.fraisFixes += c.fraisFixes ?? 0;
  }
  for (const k of Object.keys(p) as (keyof Postes)[]) p[k] = r2(p[k]);
  return total(p);
}

/**
 * Budget interne par-dessus le prévu de la soumission. Poste budgété → budget interne ; sinon la ligne montre la
 * soumission (repli). Heures budgétées sans main-d'œuvre budgétée → heures × taux horaire coût. Dès qu'un poste est
 * budgété, le COÛT PRÉVU est le total des postes budgétés : les lignes en repli restent affichées, hors total.
 */
export function fusionnerPrevu(base: Prevu | null, lignes: LigneBudget[], tauxHoraireCout: number = TAUX_HORAIRE): Prevu | null {
  if (!lignes.length) return base;
  const detail = base && base.source === "soumission" ? base : null;
  const p: Prevu = detail ? { ...detail } : { ...vide(), source: "interne" };
  const sources: NonNullable<Prevu["sources"]> = {};
  const horsTotal: (keyof Postes)[] = [];
  const parCle = new Map(lignes.map((l) => [CLE_DU_POSTE[l.poste] as keyof Postes, l]));
  const h = parCle.get("heures");
  if (h?.heures != null) { p.heures = r2(h.heures); sources.heures = "budget"; }
  else if (detail) sources.heures = "soumission";
  let budgete = false;
  for (const k of CLES_MONTANT) {
    const l = parCle.get(k);
    if (l?.montant != null) { p[k] = r2(l.montant); sources[k] = "budget"; budgete = true; }
    else if (k === "mainOeuvre" && h?.heures != null) { p[k] = r2(h.heures * tauxHoraireCout); sources[k] = "budget"; budgete = true; }
    else if (detail) { sources[k] = "soumission"; if (detail[k] > 0) horsTotal.push(k); }
    else p[k] = 0;
  }
  if (!budgete && sources.heures !== "budget") return base;
  p.coutTotal = budgete ? r2(CLES_MONTANT.reduce((s, k) => s + (sources[k] === "budget" ? p[k] : 0), 0)) : detail?.coutTotal ?? 0;
  if (!budgete) horsTotal.length = 0;
  p.source = !detail ? "interne" : CLES_MONTANT.every((k) => sources[k] === "budget") && sources.heures === "budget" ? "interne" : "mixte";
  p.sources = sources;
  p.horsTotal = horsTotal;
  return p;
}

/**
 * Coût réel limité aux postes du budget interne : la comparaison « à postes égaux » du coût prévu (qui ne compte que
 * les postes budgétés). null sans budget interne.
 */
export function reelSurPostesBudgetes(c: Pick<Comparaison, "prevu" | "reel">): number | null {
  const sources = c.prevu?.sources;
  if (!sources) return null;
  return r2(CLES_MONTANT.reduce((s, k) => s + (sources[k] === "budget" ? c.reel[k] : 0), 0));
}

interface OptionDraft { numero?: number; titre?: string; ht?: number }
/**
 * Options de la soumission réellement retenues :
 * 1) celles signées par le client (« Option N — … ») ; 2) l'unique option ;
 * 3) l'option dont le prix est à ±10 % du budget du projet ; 4) toutes, si leur somme l'est.
 * Sinon null : on ne sait pas laquelle a été faite → pas de prévu détaillé.
 */
export function optionsRetenues(options: OptionDraft[], signees: unknown, budgetHT: number | null): number[] | null {
  if (!options.length) return null;
  if (Array.isArray(signees) && signees.length) {
    const nums = signees
      .map((s) => /option\s*(\d+)/i.exec(String((s as { description?: unknown })?.description ?? ""))?.[1])
      .filter((n): n is string => !!n)
      .map(Number);
    const idx = options.map((o, i) => (nums.includes(Number(o.numero ?? i + 1)) ? i : -1)).filter((i) => i >= 0);
    if (idx.length) return idx;
  }
  if (options.length === 1) return [0];
  if (budgetHT && budgetHT > 0) {
    const proche = (v: number) => Math.abs(v - budgetHT) / budgetHT <= 0.1;
    const ecarts = options.map((o, i) => ({ i, e: Math.abs(Number(o.ht ?? 0) - budgetHT) }));
    const meilleur = ecarts.sort((a, b) => a.e - b.e)[0];
    if (meilleur && proche(Number(options[meilleur.i].ht ?? 0))) return [meilleur.i];
    if (proche(options.reduce((s, o) => s + Number(o.ht ?? 0), 0))) return options.map((_, i) => i);
  }
  return null;
}

export function prevuDepuisBudget(budgetHT: number, markup = MARKUP): Postes {
  const p = vide();
  p.coutTotal = r2(budgetHT / markup);
  return p;
}

// ── Réel ─────────────────────────────────────────────────────────────────────
export interface Pointage { resourceId: string; clockIn: Date; heures: number }
export interface Achat { montant: number; compte: string }

const jourQuebec = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(d);

/** Poste d'un compte de charges (plan comptable de Exemple). */
export function posteDuCompte(numero: string): "materiaux" | "location" | "sousTraitance" | "mainOeuvre" | "autres" {
  if (/^(5000|5350)/.test(numero)) return "materiaux";
  if (/^(5150|5200)/.test(numero)) return "location";
  if (/^5100/.test(numero)) return "sousTraitance";
  if (/^(5050|5060)/.test(numero)) return "mainOeuvre";
  return "autres";
}

/**
 * Type du chantier pour le coût réel des frais fixes : celui de la soumission IA retenue
 * (Quote.typeSoumission) ; à défaut, la famille déduite des mots du projet (même règle que
 * l'apprentissage, estInterieur) ; à défaut, extérieur. Un projet n'a PAS de type propre en base.
 */
export function typeDuChantier(typeSoumission: string | null | undefined, texte: string): { type: "EXTERIEUR" | "RENOVATION_INTERIEURE"; source: "soumission" | "mots du projet" | "défaut" } {
  if (typeSoumission === "RENOVATION_INTERIEURE" || typeSoumission === "EXTERIEUR") return { type: typeSoumission, source: "soumission" };
  const cats = categoriesTravaux(texte);
  if (cats.length) return { type: estInterieur(cats) ? "RENOVATION_INTERIEURE" : "EXTERIEUR", source: "mots du projet" };
  return { type: "EXTERIEUR", source: "défaut" };
}

export function reelDepuis(pointages: Pointage[], achats: Achat[], coutFraisFixesParJour: number = FRAIS_FIXES_JOUR): Postes {
  const p = vide();
  const jours = new Set<string>();
  const joursPers = new Set<string>();
  for (const e of pointages) {
    if (!(e.heures > 0)) continue;
    p.heures += e.heures;
    const j = jourQuebec(e.clockIn);
    jours.add(j);
    joursPers.add(`${e.resourceId}|${j}`);
  }
  p.joursChantier = jours.size;
  p.joursPersonnes = joursPers.size;
  p.mainOeuvre = p.heures * TAUX_HORAIRE;
  p.repas = p.joursPersonnes * REPAS_JOUR;
  p.fraisFixes = p.joursChantier * coutFraisFixesParJour;
  for (const a of achats) p[posteDuCompte(a.compte)] += a.montant;
  for (const k of Object.keys(p) as (keyof Postes)[]) p[k] = r2(p[k]);
  return total(p);
}

// ── Comparaison ──────────────────────────────────────────────────────────────
export interface Comparaison {
  projectId: string;
  nom: string;
  client: string;
  statut: string;
  fin: string | null;
  categories: string[];
  prixVenduHT: number | null;
  prevu: Prevu | null;
  /** Prévu d'après la soumission seule (sans budget interne) : c'est lui qui sert à l'apprentissage des soumissions. */
  prevuSoumission?: Prevu | null;
  /** Prix de vente avant taxes − coût prévu (budget interne s'il existe), et son % du prix. */
  margePrevue?: number | null;
  margePrevuePct?: number | null;
  reel: Postes;
  /** réel ÷ prévu DE LA SOUMISSION (null si non mesurable). */
  ratioHeures: number | null;
  ratioAchats: number | null;
  ratioCout: number | null;
  margeReellePct: number | null;
  /** Ce qui manque pour que la comparaison serve à l'apprentissage. */
  manques: string[];
  /** Utilisable pour ajuster les prochaines estimations. */
  fiable: boolean;
  /** Type retenu pour le coût réel des frais fixes, et d'où il vient. */
  typeChantier?: { type: "EXTERIEUR" | "RENOVATION_INTERIEURE"; source: string; coutReelParJour: number };
}

const ratio = (r: number, p: number) => (p > 0 && r > 0 ? r2(r / p) : null);

export function comparer(base: {
  projectId: string; nom: string; client: string; statut: string; fin: Date | null; texte: string; prixVenduHT: number | null;
  prevu: Prevu | null; reel: Postes; nbAchats: number;
  typeChantier?: Comparaison["typeChantier"];
  /** Prévu affiché (budget interne fusionné) ; absent = celui de la soumission. Les ratios restent sur la soumission. */
  affiche?: Prevu | null;
}): Comparaison {
  const { prevu, reel } = base;
  const affiche = base.affiche === undefined ? prevu : base.affiche;
  const margePrevue = base.prixVenduHT != null && base.prixVenduHT > 0 && affiche && affiche.coutTotal > 0 ? r2(base.prixVenduHT - affiche.coutTotal) : null;
  const manques: string[] = [];
  if (!prevu) manques.push("aucune soumission IA liée ni budget");
  else if (prevu.source === "budget") manques.push("pas de soumission IA détaillée liée au projet (comparaison globale seulement)");
  if (reel.heures < 8) manques.push("aucune heure pointée sur ce projet");
  if (!base.nbAchats) manques.push("aucune dépense ni facture fournisseur rattachée au projet");
  const achatsPrevus = prevu ? prevu.materiaux + prevu.location + prevu.sousTraitance : 0;
  const achatsReels = reel.materiaux + reel.location + reel.sousTraitance + reel.autres;
  const detaille = prevu?.source === "soumission";
  return {
    projectId: base.projectId,
    nom: base.nom,
    client: base.client,
    statut: base.statut,
    fin: base.fin ? base.fin.toISOString() : null,
    categories: categoriesTravaux(base.texte),
    prixVenduHT: base.prixVenduHT,
    prevu: affiche,
    prevuSoumission: prevu,
    margePrevue,
    margePrevuePct: margePrevue != null ? r2((margePrevue / base.prixVenduHT!) * 100) : null,
    reel,
    ratioHeures: detaille && reel.heures >= 8 ? ratio(reel.heures, prevu!.heures) : null,
    ratioAchats: detaille && base.nbAchats ? ratio(achatsReels, achatsPrevus) : null,
    ratioCout: prevu && reel.heures >= 8 ? ratio(reel.coutTotal, prevu.coutTotal) : null,
    margeReellePct: base.prixVenduHT && reel.heures >= 8 ? r2(((base.prixVenduHT - reel.coutTotal) / base.prixVenduHT) * 100) : null,
    manques,
    fiable: base.statut === "TERMINE" && detaille && reel.heures >= 8,
    ...(base.typeChantier ? { typeChantier: base.typeChantier } : {}),
  };
}

/** Médiane bornée des ratios d'heures des chantiers fiables (≥ 2), sinon 1. */
export function facteurTempsDepuis(cs: Comparaison[]): { facteur: number; n: number } {
  const rs = cs.filter((c) => c.fiable && c.ratioHeures != null).map((c) => c.ratioHeures!).sort((a, b) => a - b);
  if (rs.length < 2) return { facteur: 1, n: rs.length };
  const m = rs.length % 2 ? rs[(rs.length - 1) / 2] : (rs[rs.length / 2 - 1] + rs[rs.length / 2]) / 2;
  return { facteur: Math.min(1.35, Math.max(0.85, r2(m))), n: rs.length };
}

/** Les chantiers fiables les plus semblables à la description (5 max, plus récents d'abord à égalité). */
export function comparables(description: string, cs: Comparaison[], max = 5): Comparaison[] {
  const cats = categoriesTravaux(description);
  return cs
    .filter((c) => c.fiable)
    .map((c) => ({ c, s: ressemblance(cats, c.categories) }))
    .filter((x) => x.s >= 1)
    .sort((a, b) => b.s - a.s || (b.c.fin ?? "").localeCompare(a.c.fin ?? ""))
    .slice(0, max)
    .map((x) => x.c);
}

const fmt$ = (v: number) => `${Math.round(v).toLocaleString("fr-CA")} $`;
/** Bloc de consigne pour l'IA d'estimation : repères réels de chantiers comparables. */
/** `entreprise` : nom d'une organisation autre que Exemple (absent : texte d'origine, au nom de Exemple). */
export function reperesPourIa(cs: Comparaison[], entreprise?: string): string {
  if (!cs.length) return "";
  const lignes = cs.map((c) => {
    const p = (c.prevuSoumission ?? c.prevu)!;
    const morceaux = [
      `heures-personnes prévues ${Math.round(p.heures)} → réelles ${Math.round(c.reel.heures)}${c.ratioHeures ? ` (×${c.ratioHeures})` : ""}`,
      `jours de chantier prévus ${p.joursChantier} → réels ${c.reel.joursChantier}`,
    ];
    if (c.ratioAchats != null) {
      morceaux.push(`achats prévus ${fmt$(p.materiaux + p.location + p.sousTraitance)} → réels ${fmt$(c.reel.materiaux + c.reel.location + c.reel.sousTraitance + c.reel.autres)} (×${c.ratioAchats})`);
    }
    return `- « ${c.nom} » (${c.categories.map(libelleCategorie).join(", ") || "divers"}) : ${morceaux.join(" ; ")}`;
  });
  const DE = entreprise ? `DE ${entreprise.toLocaleUpperCase("fr-CA")}` : "DE OPERATRICE";
  const qui = entreprise ? "l'entreprise" : "Exemple";
  return `CHANTIERS RÉELS COMPARABLES ${DE} (estimation de la soumission vs réalité mesurée — heures pointées, dépenses et factures du projet) :
${lignes.join("\n")}
Utilise ces écarts pour calibrer TES quantités (jours, employés, matériaux) sur un projet semblable : si ${qui} prend systématiquement plus (ou moins) de temps ou d'achats que prévu sur ce type de travaux, corrige dans le même sens, proportionnellement. Ne copie pas les chiffres : le projet actuel a ses propres dimensions. Mentionne dans "hypotheses" la correction appliquée (ex. « +20 % de temps d'après 3 chantiers de pavé comparables »).`;
}

// ── Chargement depuis la base ────────────────────────────────────────────────
type DraftJson = { draft?: { options?: OptionDraft[] }; details?: EstimationDetail[]; markup?: number };

async function chargerProjets(where: Prisma.ProjectWhereInput) {
  const { db } = await prismaOrg();
  return db.project.findMany({
    where,
    select: {
      id: true, name: true, description: true, status: true, budget: true, dateFin: true, updatedAt: true,
      client: { select: { name: true } },
      quotes: {
        select: { id: true, numero: true, status: true, aiDraft: true, signedOptions: true, sousTotal: true, createdAt: true, signedAt: true, typeSoumission: true, _count: { select: { lignes: true } } },
        orderBy: { createdAt: "desc" },
      },
      invoices: { select: { sousTotal: true, statut: true } },
      changeOrders: { select: { montant: true, status: true } },
      budgetItems: { select: { poste: true, montantBudgete: true, quantite: true, depuisListeAchat: true, ajustement: true, note: true } },
      shoppingItems: { where: { statut: { not: "ANNULE" } }, select: { montantEstime: true } },
      demarrage: { select: { optionsRetenues: true, quoteId: true } },
      timeClockEntries: {
        where: { heuresTravaillees: { not: null } },
        select: { resourceId: true, clockIn: true, heuresTravaillees: true },
      },
      expenses: { select: { montant: true, compte: { select: { numero: true } } } },
      bills: {
        where: { statut: { notIn: ["BROUILLON", "ANNULEE"] } },
        select: { lignes: { select: { montant: true, projectId: true, compte: { select: { numero: true } } } } },
      },
      // Lignes imputées à CE projet sur une facture fournisseur rattachée à un autre (ou à aucun) projet.
      billLines: {
        where: { bill: { statut: { notIn: ["BROUILLON", "ANNULEE"] } } },
        select: { montant: true, compte: { select: { numero: true } }, bill: { select: { projectId: true } } },
      },
    },
    orderBy: { updatedAt: "desc" },
  });
}
type ProjetCharge = Awaited<ReturnType<typeof chargerProjets>>[number];

/** Estimations de l'estimateur liées aux soumissions des projets, et taux horaire coût par type de soumission. */
interface Complements {
  estimations: Map<string, { resultat: ResultatEstimation; typeSoumission: string }>;
  tauxHoraire: Map<string, number>;
}
async function chargerComplements(ps: ProjetCharge[]): Promise<Complements> {
  const { db } = await prismaOrg();
  const ids = ps.flatMap((p) => p.quotes.map((q) => q.id));
  const [estimations, politiques] = await Promise.all([
    ids.length ? db.estimate.findMany({ where: { quoteId: { in: ids } }, select: { quoteId: true, resultat: true, typeSoumission: true } }) : Promise.resolve([]),
    ps.some((p) => p.budgetItems.length) ? db.pricingPolicy.findMany({ select: { typeSoumission: true, tauxHoraireCout: true }, orderBy: { id: "asc" } }) : Promise.resolve([]),
  ]);
  const tauxHoraire = new Map<string, number>();
  for (const x of politiques) if (!tauxHoraire.has(x.typeSoumission)) tauxHoraire.set(x.typeSoumission, Number(x.tauxHoraireCout));
  return {
    estimations: new Map(estimations.filter((e) => e.quoteId && (e.resultat as unknown as ResultatEstimation | null)?.options?.length).map((e) => [e.quoteId!, { resultat: e.resultat as unknown as ResultatEstimation, typeSoumission: e.typeSoumission }])),
    tauxHoraire,
  };
}

/** Lignes du budget interne d'un projet, montants résolus (matériaux = liste d'achat non annulée + ajustement). */
export function lignesBudget(items: { poste: string; montantBudgete: unknown; quantite: unknown; depuisListeAchat: boolean; ajustement: unknown; note: string | null }[], totalListeAchat: number): LigneBudget[] {
  return items.flatMap((b) => {
    if (!estPosteBudget(b.poste)) return [];
    const ajustement = b.ajustement != null ? Number(b.ajustement) : null;
    const lie = b.poste === "MATERIAUX" && b.depuisListeAchat;
    return [{
      poste: b.poste,
      montant: b.poste === "HEURES" ? null : lie ? r2(totalListeAchat + (ajustement ?? 0)) : Number(b.montantBudgete),
      heures: b.poste === "HEURES" && b.quantite != null ? Number(b.quantite) : null,
      depuisListeAchat: lie, totalListeAchat: lie ? r2(totalListeAchat) : null, ajustement: lie ? ajustement : null, note: b.note,
    }];
  });
}

/** Options de l'estimation retenues par le client : signées, sinon celles de la génération du plan, sinon l'unique option. */
function optionsDeLEstimation(r: ResultatEstimation, q: { signedOptions: unknown; _count: { lignes: number } }, generees: number[] | undefined): ResultatOption[] | null {
  const par = (nums: number[]) => r.options.filter((o) => nums.includes(o.numero));
  const signees = Array.isArray(q.signedOptions) ? optionsSignees((q.signedOptions as { description?: unknown }[]).map((x) => String(x.description ?? ""))) : [];
  if (par(signees).length) return par(signees);
  if (generees?.length && par(generees).length) return par(generees);
  if (r.options.length === 1) return r.options;
  if (r.forfait?.options?.length && !Array.isArray(q.signedOptions)) return par(r.forfait.options);
  if (Array.isArray(q.signedOptions) && q.signedOptions.length === q._count.lignes && q._count.lignes === r.options.length && !r.options.some((o) => o.groupeGamme)) return r.options;
  return null;
}

function analyser(p: ProjetCharge, c: Complements): Comparaison {
  const budgetInterne = lignesBudget(p.budgetItems, p.shoppingItems.reduce((s, x) => s + Number(x.montantEstime ?? 0), 0));
  // Soumissions acceptées du projet, celle du plan d'abord (lib/projects/soumissions-signees.ts) : toutes comptent.
  const acceptees = ordonnerSignees(p.quotes.filter((x) => x.status === "ACCEPTE"), p.demarrage?.quoteId);
  const acceptee = acceptees[0];
  // Prix de vente = revenu du projet (factures clients, sinon soumissions acceptées + avenants). JAMAIS Project.budget :
  // il vaut le coût prévu dès qu'un budget interne existe (lib/projects/revenu.ts).
  const revenu = calculerRevenu({
    factures: p.invoices.map((f) => ({ sousTotal: Number(f.sousTotal), statut: f.statut })),
    soumissions: p.quotes.map((x) => ({ id: x.id, numero: x.numero, status: x.status, sousTotal: Number(x.sousTotal), signedAt: x.signedAt, createdAt: x.createdAt })),
    quoteIdDuPlan: p.demarrage?.quoteId ?? null,
    avenants: p.changeOrders.map((a) => ({ montant: Number(a.montant), status: a.status })),
    termine: p.status === "TERMINE",
  });
  const prixVenduHT = revenu.montant > 0 ? revenu.montant : null;
  let prevu: Prevu | null = null;
  let texte = `${p.name} ${p.description ?? ""}`;
  let q: ProjetCharge["quotes"][number] | undefined;

  // 1) Estimations de l'estimateur liées aux soumissions ACCEPTÉES (Quote → Estimate.quoteId), même sans plan généré :
  //    les options retenues de chacune s'additionnent (2e soumission ajoutée au plan du projet).
  const est = acceptee ? c.estimations.get(acceptee.id) : undefined;
  const retenues: { numero: string; options: ResultatOption[] }[] = [];
  for (const a of acceptees) {
    const e = c.estimations.get(a.id);
    const options = e ? optionsDeLEstimation(e.resultat, a, a.id === p.demarrage?.quoteId || acceptees.length === 1 ? p.demarrage?.optionsRetenues : undefined) : null;
    if (options?.length) retenues.push({ numero: a.numero, options });
  }
  if (retenues.length) {
    q = acceptees.find((a) => a.numero === retenues[0].numero);
    const options = retenues.flatMap((r) => r.options);
    prevu = { ...prevuDepuisEstimation(options), source: "soumission", soumission: retenues.map((r) => r.numero).join(" + "), options: options.map((o) => o.titre) };
    texte += " " + prevu.options!.join(" ");
  }
  // 2) Soumission IA d'avant l'estimateur : l'acceptée d'abord, sinon la plus récente qui a un détail d'estimation.
  if (!prevu) {
    const avecDetail = p.quotes.filter((x) => { const d = (x.aiDraft as DraftJson | null)?.details; return Array.isArray(d) && d.length > 0; });
    q = avecDetail.find((x) => x.status === "ACCEPTE") ?? avecDetail[0];
    if (q) {
      const ai = q.aiDraft as DraftJson;
      const options = ai.draft?.options ?? [];
      const idx = optionsRetenues(options, q.signedOptions, prixVenduHT ?? Number(q.sousTotal));
      if (idx) {
        const details = idx.map((i) => ai.details![i]).filter(Boolean);
        if (details.length) {
          prevu = { ...prevuDepuisDetails(details), source: "soumission", soumission: q.numero, options: idx.map((i) => options[i]?.titre ?? `Option ${i + 1}`) };
          texte += " " + prevu.options!.join(" ");
        }
      }
    }
  }
  // 3) Repli global : prix de vente ÷ markup (aucune estimation détaillée liée au projet).
  if (!prevu && !budgetInterne.length && prixVenduHT) prevu = { ...prevuDepuisBudget(prixVenduHT), source: "budget" };

  const achats: Achat[] = p.expenses.map((e) => ({ montant: Number(e.montant), compte: e.compte.numero }));
  for (const b of p.bills) {
    for (const l of b.lignes) {
      if (l.projectId && l.projectId !== p.id) continue;
      achats.push({ montant: Number(l.montant), compte: l.compte.numero });
    }
  }
  for (const l of p.billLines) {
    if (l.bill.projectId === p.id) continue; // déjà comptée ci-dessus
    achats.push({ montant: Number(l.montant), compte: l.compte.numero });
  }
  // Coût RÉEL des frais fixes selon le type du chantier (500 $ en rénovation, 702 $ à l'extérieur).
  const typeQuote = est?.typeSoumission ?? q?.typeSoumission ?? acceptee?.typeSoumission ?? p.quotes.find((x) => x.typeSoumission)?.typeSoumission ?? null;
  const tc = typeDuChantier(typeQuote, texte);
  const coutReelParJour = coutReelFraisFixesPour(tc.type).total;
  const reel = reelDepuis(
    p.timeClockEntries.map((e) => ({ resourceId: e.resourceId, clockIn: e.clockIn, heures: Number(e.heuresTravaillees) })),
    achats,
    coutReelParJour,
  );
  return comparer({
    projectId: p.id, nom: p.name, client: p.client.name, statut: p.status, fin: p.dateFin ?? (p.status === "TERMINE" ? p.updatedAt : null),
    texte, prixVenduHT, prevu, reel, nbAchats: achats.length,
    typeChantier: { ...tc, coutReelParJour },
    affiche: fusionnerPrevu(prevu, budgetInterne, c.tauxHoraire.get(tc.type) ?? TAUX_HORAIRE),
  });
}

export async function prevuReelProjet(projectId: string): Promise<Comparaison | null> {
  const ps = await chargerProjets({ id: projectId });
  return ps[0] ? analyser(ps[0], await chargerComplements(ps)) : null;
}

/**
 * Plusieurs projets d'un coup (liste des projets, santé) : mêmes lectures et même analyse que `prevuReelProjet`, mais
 * une requête par table pour tous (lib/projects/sante-liste.ts). Absents de la carte = projets introuvables.
 */
export async function prevuReelProjets(ids: string[]): Promise<Map<string, Comparaison>> {
  if (!ids.length) return new Map();
  const ps = await chargerProjets({ id: { in: ids } });
  const c = await chargerComplements(ps);
  return new Map(ps.map((p) => [p.id, analyser(p, c)]));
}

/** Projets terminés (et en cours, pour suivi) — les 12 derniers mois. */
export async function historiquePrevuReel(): Promise<Comparaison[]> {
  const depuis = new Date(Date.now() - 365 * 86400000);
  const ps = await chargerProjets({ status: { in: ["TERMINE", "EN_COURS"] }, updatedAt: { gte: depuis } });
  const c = await chargerComplements(ps);
  return ps.map((p) => analyser(p, c));
}

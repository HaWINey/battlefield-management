/**
 * Proposition d'estimateur d'après l'historique validé (lot H4, « Précision de l'admin ») — module PUR.
 *
 * À partir de TOUT l'historique validé d'UNE organisation, produit les valeurs proposées pour SON estimateur :
 *   - catalogue vide → CONSTRUIRE : assemblages (postes types, un par poste vendu), matériaux, tâches, politique ;
 *   - catalogue existant → ADAPTER : écarts poste par poste avec l'estimateur actuel, nouveaux prix, nouveaux taux.
 * Rien n'est écrit ici : les valeurs deviennent des PropositionHistorique (estimateur-donnees.ts) que l'entreprise accepte
 * en bloc ou une par une. Le moteur (engine.ts) n'est pas modifié : il sert tel quel au RECALCUL d'anciennes soumissions.
 *
 * Coûts (le moteur calcule coût × markup ; on ne met jamais un prix vendu dans un coût) :
 *   - FACTURE : coût réel tiré des factures fournisseurs (et listes de prix) du même poste, en dollars d'aujourd'hui ;
 *   - DEDUITE : coût = prix vendu ÷ marge estimée de l'entreprise (markup matériaux proposé, sinon l'actuel), confiance
 *     plus basse et affichée. La marge estimée vient des postes qui ont À LA FOIS des ventes et des factures (prix vendu
 *     médian ÷ coût médian) ; sans aucune paire, c'est le markup actuel de l'entreprise (hypothèse, signalée).
 * Validation : chaque soumission récente est recalculée par le VRAI moteur avec l'estimateur proposé, construit SANS ses
 * propres lignes (validation croisée « une de côté »), et comparée au prix réellement soumis (objectif ±10 %).
 */
import { estimer } from "@/lib/estimate/engine";
import type { AssemblageCatalogue, Catalogue, LigneEstimation, Politique, TypeSoumission } from "@/lib/estimate/types";
import { FENETRE_PARAMETRES_MOIS, facteurInflation, moisEntre, poidsRecence, type IndiceMensuel } from "./inflation";
import {
  motsCles, prixUnitaireDe, quantilePondere, similariteTexte, statistiquesPoste, type GroupePoste, type LignePoste, type StatistiquesPoste,
} from "./postes";
import { normaliserUnite } from "./unites";

export const OBJECTIF_VALIDATION_PCT = 10;
/** Au moins 3 sources pour qu'une valeur soit acceptable EN BLOC (sinon « indicative », une par une seulement). */
export const SOURCES_MIN_BLOC = 3;
export const MAX_SOUMISSIONS_VALIDATION = 30;
const SIMILARITE_CATALOGUE = 0.45;
const MARKUP_MIN = 1, MARKUP_MAX = 3;
const TYPES: TypeSoumission[] = ["EXTERIEUR", "RENOVATION_INTERIEURE"];

const r2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;
const r4 = (x: number) => Math.round(x * 10000) / 10000;
const jour = (d: Date) => d.toISOString().slice(0, 10);

export const LIBELLE_UNITE: Record<string, string> = {
  pi2: "pi²", m2: "m²", pi_lin: "pi lin.", m_lin: "m lin.", vg3: "vg³", m3: "m³", tonne: "tonne", heure: "h", jour: "jour",
  unite: "unité", forfait: "forfait", sac: "sac", gallon: "gallon", litre: "L", feuille: "feuille", rouleau: "rouleau", boite: "boîte",
};
export const libelleUnite = (u: string | null) => (u ? LIBELLE_UNITE[u] ?? u : "forfait");

/** Code stable d'une valeur créée depuis un poste (« HIST-… ») : même poste → même code d'une analyse à l'autre. */
export function codeHistorique(cle: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < cle.length; i++) { h ^= cle.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `HIST-${h.toString(36).toUpperCase().padStart(7, "0")}`;
}

const INTERIEUR = new Set(["GYPSE", "PEINTURE", "CERAMIQUE", "ARMOIRES", "PLOMBERIE", "ELECTRICITE", "CHARPENTE"]);
/** Type de soumission d'une pièce : celui écrit, sinon déduit de la catégorie dominante des lignes. */
export function typeDePiece(typeSoumission: string | null, categories: (string | null)[]): TypeSoumission {
  if (typeSoumission === "EXTERIEUR" || typeSoumission === "RENOVATION_INTERIEURE") return typeSoumission;
  const n = categories.filter((c) => c && INTERIEUR.has(c)).length;
  return n > categories.filter((c) => c && !INTERIEUR.has(c)).length ? "RENOVATION_INTERIEURE" : "EXTERIEUR";
}

// ─── Entrées / sorties ───────────────────────────────────────────────────────

export interface PieceProposition {
  documentId: string;
  nom: string;
  date: Date | null;
  typeDocument: "SOUMISSION" | "FACTURE_FOURNISSEUR" | "RAPPORT" | "LISTE_PRIX" | "INCONNU" | "HORS_SUJET";
  typeSoumission: TypeSoumission;
  sousTotal: number | null;
  total: number | null;
  acompte: number | null;
  issue: "INCONNUE" | "GAGNEE" | "PERDUE";
  lignes: LignePoste[];
}

export interface ObservationProposition {
  id: string;
  documentId: string | null;
  tache: string;
  quantite: number | null;
  unite: string | null;
  heuresPersonne: number | null;
  date: Date | null;
}

export type Section = "POLITIQUE" | "MATERIAU" | "TACHE" | "ASSEMBLAGE" | "ECART" | "GABARIT";
export type CibleType = "PricingPolicy" | "Material" | "WorkTask" | "Assembly" | "Ecart" | "GabaritSoumission";
export type OrigineValeur = "FACTURE" | "DEDUITE" | "SOUMISSION" | "RAPPORT";

export interface ValeurProposee {
  /** Unique dans la proposition (« politique:EXTERIEUR:tauxHoraireVendu », « materiau:HIST-… »). */
  cle: string;
  section: Section;
  cibleType: CibleType;
  /** Code (matériau, tâche, assemblage) ou id de politique visé ; null = création. */
  cibleId: string | null;
  champ: string | null;
  titre: string;
  valeurActuelle: unknown;
  valeurProposee: Record<string, unknown>;
  origine: OrigineValeur;
  confiance: number;
  nbSources: number;
  periodeDebut: string | null;
  periodeFin: string | null;
  explication: string;
  posteCle: string | null;
  sources: { lignes: string[]; documents: string[] };
  /** Moins de 3 sources : acceptable seulement une par une. */
  indicative: boolean;
  /** Valeurs créées dont celle-ci dépend (assemblage → ses matériaux) : acceptées avec elle. */
  dependances?: string[];
}

export interface ValidationPiece {
  documentId: string;
  nom: string;
  date: string | null;
  typeSoumission: TypeSoumission;
  /** Prix réellement soumis des lignes couvertes (avant taxes). */
  soumis: number;
  estime: number;
  ecartPct: number;
  /** Part du montant soumis couverte par l'estimateur proposé (lignes reliées à un poste qui a d'autres sources). */
  couverturePct: number;
  lignesCouvertes: number;
  lignesTotal: number;
}

export interface Validation {
  methode: string;
  objectifPct: number;
  n: number;
  ecartMoyenPct: number | null;
  ecartMedianPct: number | null;
  dansObjectif: number;
  couvertureMoyennePct: number | null;
  pieces: ValidationPiece[];
}

export interface PosteResume {
  cle: string;
  libelle: string;
  unite: string | null;
  nature: string;
  categorie: string | null;
  stats: StatistiquesPoste;
  /** Lien proposé vers le catalogue : existant (ADAPTER) ou à créer (CONSTRUIRE). */
  lien: { type: "Assembly" | "Material"; code: string; existant: boolean; nom: string } | null;
  /** ADAPTER : écart entre votre prix vendu médian et votre estimateur actuel (+12 = vous vendez 12 % plus cher). */
  ecartEstimateurPct: number | null;
}

export interface Proposition {
  mode: "CONSTRUIRE" | "ADAPTER";
  valeurs: ValeurProposee[];
  postes: PosteResume[];
  resume: {
    soumissions: number; factures: number; rapports: number; postes: number; observations: number;
    typesTravaux: { categorie: string; postes: number }[];
    markupEstime: Partial<Record<TypeSoumission, { valeur: number; origine: "FACTURE" | "ACTUEL"; paires: number }>>;
    indiceParDefaut: boolean;
  };
}

export interface EntreeProposition {
  postes: GroupePoste[];
  pieces: PieceProposition[];
  observations: ObservationProposition[];
  /** Catalogue actuel de l'organisation, par type (chargé avant ; politique générique si aucune). */
  base: Record<TypeSoumission, Catalogue>;
  maintenant: Date;
  indices: IndiceMensuel[];
  exclureDocument?: string;
}

// ─── Catalogue existant ──────────────────────────────────────────────────────

/** Le catalogue est-il « vide » (nouvelle entreprise) : aucun assemblage, matériau ni tâche ? */
export function catalogueVide(base: Record<TypeSoumission, Catalogue>): boolean {
  return TYPES.every((t) => !Object.keys(base[t].assemblages).length) && !Object.keys(base.EXTERIEUR.materiaux).length && !Object.keys(base.EXTERIEUR.taches).length;
}

function meilleur<T>(liste: T[], nom: (x: T) => string, cible: string, accepte: (x: T) => boolean): { x: T; s: number } | null {
  let m: { x: T; s: number } | null = null;
  for (const x of liste) {
    if (!accepte(x)) continue;
    const s = similariteTexte(nom(x), cible);
    if (s >= SIMILARITE_CATALOGUE && (!m || s > m.s)) m = { x, s };
  }
  return m;
}

/** Assemblage existant équivalent à un poste vendu (code HIST exact, sinon nom semblable et même unité). */
export function assemblageEquivalent(base: Catalogue, p: GroupePoste): AssemblageCatalogue | null {
  const code = codeHistorique(p.cle);
  if (base.assemblages[code]) return base.assemblages[code];
  return meilleur(Object.values(base.assemblages), (a) => a.nom, p.libelle, (a) => !p.unite || normaliserUnite(a.uniteMesure) === p.unite)?.x ?? null;
}

const premierNombre = (a: AssemblageCatalogue) => a.parametres.find((x) => x.type === "nombre")?.cle ?? null;

/** Prix vendu par unité d'un assemblage existant, calculé par le moteur pour une quantité (ADAPTER : écart). */
export function prixUnitaireEstimateur(base: Catalogue, a: AssemblageCatalogue, quantite: number, maintenant: Date): number | null {
  const cle = premierNombre(a);
  if (!cle || !(quantite > 0)) return null;
  const r = estimer(base, { options: [{ numero: 1, titre: "Recalcul", inclusDansForfait: false, lignes: [{ assemblyCode: a.code, mesures: { [cle]: quantite } }] }], facteurs: {}, maintenant: maintenant.toISOString() });
  const prix = r.options[0]?.prix.avantTaxes ?? 0;
  return prix > 0 ? prix / quantite : null;
}

// ─── Construction de la proposition ──────────────────────────────────────────

function sourcesDe(lignes: LignePoste[]) {
  return { lignes: lignes.slice(0, 200).map((l) => l.id), documents: [...new Set(lignes.map((l) => l.documentId))].slice(0, 200) };
}
const confianceSoumission = (docs: number) => Math.min(0.9, 0.4 + 0.1 * docs);
const confianceFacture = (docs: number) => Math.min(0.95, 0.55 + 0.1 * docs);
const confianceDeduite = (docs: number, markupFacture: boolean) => Math.min(markupFacture ? 0.7 : 0.5, 0.25 + 0.05 * docs);

/** Lignes d'un poste hors du document mis de côté (validation croisée). */
const lignesHors = (p: GroupePoste, exclure?: string) => (exclure ? p.lignes.filter((l) => l.documentId !== exclure) : p.lignes);

/** Markup matériaux estimé par type : médiane des rapports « prix vendu ÷ coût » des postes qui ont les deux. */
function markupEstime(postes: { p: GroupePoste; s: StatistiquesPoste }[], base: Record<TypeSoumission, Catalogue>, pieces: Map<string, PieceProposition>) {
  const res: Proposition["resume"]["markupEstime"] = {};
  for (const t of TYPES) {
    const rapports: { valeur: number; poids: number }[] = [];
    for (const { p, s } of postes) {
      if (!s.vendu || !s.cout || s.cout.mediane <= 0) continue;
      const types = p.lignes.filter((l) => l.origine === "SOUMISSION").map((l) => pieces.get(l.documentId)?.typeSoumission);
      if (!types.includes(t)) continue;
      const r = s.vendu.mediane / s.cout.mediane;
      if (r >= MARKUP_MIN && r <= MARKUP_MAX) rapports.push({ valeur: r, poids: Math.min(s.vendu.documents, s.cout.documents) });
    }
    const m = quantilePondere(rapports, 0.5);
    res[t] = m !== null ? { valeur: r4(m), origine: "FACTURE", paires: rapports.length } : { valeur: base[t].politique.markupMateriaux, origine: "ACTUEL", paires: 0 };
  }
  return res;
}

/** Prix d'un poste vendu pour un type (médiane des ventes de CE type si elles existent, sinon toutes). */
function typeDominant(p: GroupePoste, pieces: Map<string, PieceProposition>, exclure?: string): TypeSoumission {
  const n = { EXTERIEUR: 0, RENOVATION_INTERIEURE: 0 };
  for (const l of lignesHors(p, exclure)) if (l.origine === "SOUMISSION") { const t = pieces.get(l.documentId)?.typeSoumission; if (t) n[t]++; }
  return n.RENOVATION_INTERIEURE > n.EXTERIEUR ? "RENOVATION_INTERIEURE" : "EXTERIEUR";
}

function memesLignes(a: AssemblageCatalogue["lignes"], b: AssemblageCatalogue["lignes"]): boolean {
  if (a.length !== b.length) return false;
  const tri = (x: AssemblageCatalogue["lignes"]) => [...x].sort((m, n) => m.ordre - n.ordre);
  return tri(a).every((l, i) => {
    const o = tri(b)[i];
    const ma = l.montantUnitaire ?? 0, mb = o.montantUnitaire ?? 0;
    return l.type === o.type && l.ref === o.ref && Math.abs(ma - mb) <= Math.max(0.005 * Math.abs(mb), 0.0001);
  });
}

const MOBILISATION = /mobilis|demobilis|transport|deplacement|livraison de l.equipement/;
const sansAccents = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

export function construireProposition(e: EntreeProposition): Proposition {
  const { base, maintenant, indices, exclureDocument: ex } = e;
  const pieces = new Map(e.pieces.map((p) => [p.documentId, p]));
  const piecesHors = e.pieces.filter((p) => p.documentId !== ex);
  const mode = catalogueVide(base) ? "CONSTRUIRE" : "ADAPTER";
  const valeurs: ValeurProposee[] = [];
  const stats = e.postes.map((p) => ({ p, s: statistiquesPoste(p, maintenant, indices, ex) }));
  const markups = markupEstime(stats, base, pieces);
  const periode = (ls: LignePoste[]) => {
    const d = ls.map((l) => l.date).filter((x): x is Date => !!x).sort((a, b) => a.getTime() - b.getTime());
    return { periodeDebut: d.length ? jour(d[0]) : null, periodeFin: d.length ? jour(d[d.length - 1]) : null };
  };
  const indiceParDefaut = stats.some(({ s }) => s.vendu?.indiceParDefaut || s.cout?.indiceParDefaut);

  // 1. Politique par type de soumission : taux horaire vendu, markup matériaux, mobilisation, minimum, acompte.
  for (const t of TYPES) {
    const P = base[t].politique;
    const ps = piecesHors.filter((p) => p.typeDocument === "SOUMISSION" && p.typeSoumission === t);
    if (!ps.length) continue;
    const recentes = ps.filter((p) => !p.date || moisEntre(p.date, maintenant) <= FENETRE_PARAMETRES_MOIS);
    const politique = (champ: keyof Politique, titre: string, valeur: number, origine: OrigineValeur, ls: LignePoste[], docs: string[], explication: string, confiance: number) => {
      const actuel = P[champ] as number | null;
      if (actuel !== null && Math.abs(Number(actuel) - valeur) < 0.005) return;
      valeurs.push({
        cle: `politique:${t}:${champ}`, section: "POLITIQUE", cibleType: "PricingPolicy", cibleId: P.id === "GENERIQUE" ? null : P.id, champ, titre,
        valeurActuelle: actuel, valeurProposee: { typeSoumission: t, valeur }, origine, confiance, nbSources: docs.length, ...periode(ls),
        explication, posteCle: null, sources: { lignes: ls.slice(0, 200).map((l) => l.id), documents: docs.slice(0, 200) }, indicative: docs.length < SOURCES_MIN_BLOC,
      });
    };
    // Taux horaire vendu : lignes de main-d'œuvre (taux écrit, prix à l'heure, ou montant ÷ heures), 24 derniers mois.
    const mo: { l: LignePoste; v: number; poids: number }[] = [];
    for (const p of recentes) for (const l of p.lignes) {
      if (l.nature !== "MAIN_OEUVRE") continue;
      const v = l.taux ?? (l.unite === "heure" ? prixUnitaireDe(l) : l.heures && l.heures > 0 && l.montant ? l.montant / l.heures : null);
      if (!v || v <= 0) continue;
      mo.push({ l, v: v * facteurInflation(l.date, maintenant, indices).facteur, poids: poidsRecence(l.date, maintenant) });
    }
    const taux = quantilePondere(mo.map((x) => ({ valeur: x.v, poids: x.poids })), 0.5);
    if (taux !== null) {
      const docs = [...new Set(mo.map((x) => x.l.documentId))];
      politique("tauxHoraireVendu", "Taux horaire vendu", r2(taux), "SOUMISSION", mo.map((x) => x.l), docs,
        `Médiane de ${mo.length} ligne(s) de main-d'œuvre de ${docs.length} soumission(s) des 24 derniers mois, en dollars d'aujourd'hui.`, confianceSoumission(docs.length));
    }
    const m = markups[t]!;
    if (m.origine === "FACTURE") {
      const paires = stats.filter(({ s }) => s.vendu && s.cout);
      const ls = paires.flatMap(({ p }) => lignesHors(p, ex));
      const docs = [...new Set(ls.map((l) => l.documentId))];
      politique("markupMateriaux", "Markup matériaux (prix vendu ÷ coût)", m.valeur, "FACTURE", ls, docs,
        `Médiane de ${m.paires} poste(s) qui ont à la fois des ventes et des factures fournisseurs : prix vendu médian ÷ coût médian.`, Math.min(0.85, 0.4 + 0.1 * m.paires));
    }
    // Mobilisation : somme des lignes de mobilisation / transport par soumission, vendue avec le markup de main-d'œuvre.
    const mob: { v: number; poids: number; ls: LignePoste[]; doc: string }[] = [];
    for (const p of recentes) {
      const ls = p.lignes.filter((l) => (l.nature === "FRAIS" || l.nature === "FORFAIT" || l.nature === "INCONNUE") && MOBILISATION.test(sansAccents(l.description)));
      const total = ls.reduce((s, l) => s + (l.montant ?? prixUnitaireDe(l) ?? 0), 0);
      if (total > 0) mob.push({ v: total * facteurInflation(p.date, maintenant, indices).facteur, poids: poidsRecence(p.date, maintenant), ls, doc: p.documentId });
    }
    const mv = quantilePondere(mob.map((x) => ({ valeur: x.v, poids: x.poids })), 0.5);
    if (mv !== null) {
      const m2 = P.fraisFixesAvecMarkup ? P.markupMainOeuvre : 1;
      politique("mobilisationForfait", "Frais de mobilisation (coût)", r2(mv / m2), "DEDUITE", mob.flatMap((x) => x.ls), mob.map((x) => x.doc),
        `Vous facturez ${r2(mv)} $ de mobilisation en médiane (${mob.length} soumission(s)) ; coût = prix vendu ÷ markup de main-d'œuvre (${m2}).`, confianceDeduite(mob.length, false));
    }
    // Prix minimum de projet : un PLANCHER contre les très petits travaux, pas un prix cible. La moitié du plus petit
    // sous-total vendu (gagné de préférence), au moins 5 soumissions récentes : ne touche aucun projet déjà vendu.
    const montants = recentes.filter((p) => p.sousTotal && p.sousTotal > 0);
    if (montants.length >= 5) {
      const gagnees = montants.filter((p) => p.issue === "GAGNEE");
      const ref = gagnees.length >= 3 ? gagnees : montants;
      const min = Math.min(...ref.map((p) => p.sousTotal! * facteurInflation(p.date, maintenant, indices).facteur));
      const v = Math.floor(min / 2 / 50) * 50;
      if (v > 0 && v > P.prixMinimumProjet) {
        politique("prixMinimumProjet", "Prix minimum de projet", v, "SOUMISSION", [], ref.map((p) => p.documentId),
          `Plancher : la moitié de votre plus petit sous-total ${gagnees.length >= 3 ? "gagné" : "soumis"} des 24 derniers mois (${r2(min)} $, ${ref.length} soumission(s)), arrondie à 50 $ près.`, confianceSoumission(ref.length));
      }
    }
    // Acompte habituel : acompte ÷ total.
    const ac = ps.filter((p) => p.acompte && p.total && p.total > 0 && p.acompte < p.total);
    if (ac.length) {
      const v = quantilePondere(ac.map((p) => ({ valeur: (p.acompte! / p.total!) * 100, poids: 1 })), 0.5)!;
      politique("acomptePct", "Acompte demandé (%)", Math.round(v), "SOUMISSION", [], ac.map((p) => p.documentId),
        `Médiane de l'acompte demandé sur ${ac.length} soumission(s).`, confianceSoumission(ac.length));
    }
  }

  // 2. Postes : matériaux (coûts) et assemblages (postes types vendus) ; ADAPTER : écarts avec l'estimateur actuel.
  const postesResume: PosteResume[] = [];
  const materiauxExistants = Object.values(base.EXTERIEUR.materiaux);
  for (const { p, s } of stats) {
    const ls = lignesHors(p, ex);
    const ventes = ls.filter((l) => l.origine === "SOUMISSION"), achats = ls.filter((l) => l.origine !== "SOUMISSION");
    const t = typeDominant(p, pieces, ex);
    const m = markups[t]!;
    const resume: PosteResume = { cle: p.cle, libelle: p.libelle, unite: p.unite, nature: p.nature, categorie: p.categorie, stats: s, lien: null, ecartEstimateurPct: null };
    postesResume.push(resume);
    if (!s.vendu && !s.cout) continue;
    const code = codeHistorique(p.cle);
    const unite = libelleUnite(p.unite);

    // Matériau : coût FACTURE (achats du poste) ou DÉDUIT (ventes d'un poste de nature matériau).
    let materiau: { code: string; cout: number; nouveau: boolean } | null = null;
    const mat = (p.nature === "MATERIAU" || achats.length) ? (base.EXTERIEUR.materiaux[code] ?? meilleur(materiauxExistants, (x) => x.nom, p.libelle, (x) => !p.unite || normaliserUnite(x.unite) === p.unite)?.x ?? null) : null;
    if (s.cout || (p.nature === "MATERIAU" && s.vendu)) {
      const facture = !!s.cout;
      const cout = facture ? s.cout!.mediane : s.vendu!.mediane / m.valeur;
      const docs = facture ? s.cout!.documents : s.vendu!.documents;
      const sources = facture ? achats : ventes;
      const cible = mat?.id ?? null;
      const actuel = mat ? Math.min(...mat.prix.map((x) => x.prixUnitaire), Infinity) : null;
      // Matériau existant qui a déjà un prix : un coût seulement DÉDUIT ne le remplace pas (on garde son vrai prix).
      const garderActuel = !facture && actuel !== null && Number.isFinite(actuel);
      materiau = { code: cible ?? code, cout: r4(garderActuel ? actuel! : cout), nouveau: !cible };
      if (!garderActuel && !(actuel !== null && Number.isFinite(actuel) && Math.abs(actuel - cout) / Math.max(cout, 0.01) < 0.005)) {
        valeurs.push({
          cle: `materiau:${cible ?? code}`, section: "MATERIAU", cibleType: "Material", cibleId: cible, champ: "prixUnitaire",
          titre: cible ? `Prix coûtant : ${mat!.nom}` : `Nouveau matériau : ${p.libelle}`,
          valeurActuelle: actuel !== null && Number.isFinite(actuel) ? actuel : null,
          valeurProposee: { code: cible ?? code, nom: cible ? mat!.nom : p.libelle.slice(0, 120), categorie: p.categorie ?? "AUTRE", unite: cible ? mat!.unite : unite, prixUnitaire: r4(cout), source: facture ? "FACTURE" : "DEDUITE" },
          origine: facture ? "FACTURE" : "DEDUITE",
          confiance: facture ? confianceFacture(docs) : confianceDeduite(docs, m.origine === "FACTURE"),
          nbSources: docs, ...periode(sources),
          explication: facture
            ? `Coût médian de ${s.cout!.n} ligne(s) de ${docs} facture(s) fournisseur(s), en dollars d'aujourd'hui (fourchette ${r2(s.cout!.p25)} à ${r2(s.cout!.p75)} $).`
            : `Coût DÉDUIT : prix vendu médian ${r2(s.vendu!.mediane)} $ ÷ marge estimée ${m.valeur} (${m.origine === "FACTURE" ? "tirée de vos factures" : "votre markup actuel, hypothèse"}). Aucune facture pour ce poste.`,
          posteCle: p.cle, sources: sourcesDe(sources), indicative: docs < SOURCES_MIN_BLOC,
        });
      }
      if (!s.vendu) resume.lien = { type: "Material", code: cible ?? code, existant: !!cible, nom: cible ? mat!.nom : p.libelle };
    }
    if (!s.vendu) continue;

    // Assemblage : existant (ADAPTER → écart) ou poste type à créer.
    const existant = assemblageEquivalent(base[t], p);
    if (existant && existant.code !== code) {
      resume.lien = { type: "Assembly", code: existant.code, existant: true, nom: existant.nom };
      const pu = prixUnitaireEstimateur(base[t], existant, s.quantiteMediane ?? 1, maintenant);
      if (pu) {
        const ecart = r2(((s.vendu.mediane - pu) / pu) * 100);
        resume.ecartEstimateurPct = ecart;
        valeurs.push({
          cle: `ecart:${existant.code}`, section: "ECART", cibleType: "Ecart", cibleId: existant.code, champ: null,
          titre: `${existant.nom} : vous vendez ce poste ${Math.abs(ecart)} % ${ecart >= 0 ? "plus cher" : "moins cher"} que votre estimateur`,
          valeurActuelle: r2(pu), valeurProposee: { prixVenduMedian: r2(s.vendu.mediane), p25: r2(s.vendu.p25), p75: r2(s.vendu.p75), unite: existant.uniteMesure, ecartPct: ecart },
          origine: "SOUMISSION", confiance: confianceSoumission(s.vendu.documents), nbSources: s.vendu.documents, ...periode(ventes),
          explication: `D'après ${s.vendu.documents} de vos soumissions (${s.vendu.n} ligne(s)) : ${r2(s.vendu.p25)} à ${r2(s.vendu.p75)} $/${existant.uniteMesure}, médiane ${r2(s.vendu.mediane)} $ ; votre estimateur calcule ${r2(pu)} $/${existant.uniteMesure} pour ${s.quantiteMediane ?? 1} ${existant.uniteMesure}. Repère seulement : corrigez les coûts, taux ou marges plutôt que le prix.`,
          posteCle: p.cle, sources: sourcesDe(ventes), indicative: true,
        });
      }
      continue;
    }
    // Poste type : prix unitaire reproduit par le moteur. Coût du matériau (s'il y en a un) + forfait déduit pour le reste.
    const venteCout = s.vendu.mediane / m.valeur;
    const lignes: AssemblageCatalogue["lignes"] = [];
    const dependances: string[] = [];
    if (materiau) {
      lignes.push({ type: "MATERIAU", ref: materiau.code, quantiteFormule: "quantite", ordre: 1 });
      if (materiau.nouveau) dependances.push(`materiau:${materiau.code}`);
      const reste = r4(venteCout - materiau.cout);
      if (reste > 0.0001) lignes.push({ type: "FORFAIT", ref: "POSE", libelle: "Pose et frais (déduit de vos prix)", quantiteFormule: "quantite", montantUnitaire: reste, ordre: 2 });
    } else {
      lignes.push({ type: "FORFAIT", ref: "POSTE", libelle: p.libelle.slice(0, 120), quantiteFormule: "quantite", montantUnitaire: r4(venteCout), ordre: 1 });
    }
    resume.lien = { type: "Assembly", code, existant: !!base[t].assemblages[code], nom: p.libelle };
    // Poste type déjà accepté et inchangé (mêmes lignes, montants à 0,5 % près) : rien à reproposer.
    const deja = base[t].assemblages[code];
    if (deja && memesLignes(deja.lignes, lignes)) continue;
    valeurs.push({
      cle: `assemblage:${code}`, section: "ASSEMBLAGE", cibleType: "Assembly", cibleId: base[t].assemblages[code] ? code : null, champ: null,
      titre: `${base[t].assemblages[code] ? "Poste type à mettre à jour" : "Nouveau poste type"} : ${p.libelle}`,
      valeurActuelle: null,
      valeurProposee: {
        code, nom: p.libelle.slice(0, 120), typeSoumission: t, uniteMesure: unite,
        parametres: [{ cle: "quantite", type: "nombre", libelle: "Quantité", unite, requis: true }],
        lignes, prixVenduUnitaire: r2(s.vendu.mediane), p25: r2(s.vendu.p25), p75: r2(s.vendu.p75), markup: m.valeur,
      },
      origine: materiau && s.cout ? "FACTURE" : "DEDUITE",
      confiance: r2(confianceSoumission(s.vendu.documents) * (m.origine === "FACTURE" ? 1 : 0.8)),
      nbSources: s.vendu.documents, ...periode(ventes),
      explication: `D'après ${s.vendu.documents} de vos soumissions : ${r2(s.vendu.p25)} à ${r2(s.vendu.p75)} $/${unite}, médiane ${r2(s.vendu.mediane)} $ (en dollars d'aujourd'hui). `
        + `Coût par ${unite} = ${materiau ? `matériau ${r2(materiau.cout)} $ (${s.cout ? "facture" : "déduit"})${lignes.length > 1 ? " + pose et frais déduits" : ""}` : `prix vendu ÷ ${m.valeur}`} ; le moteur revend au markup matériaux.`,
      posteCle: p.cle, sources: sourcesDe(ventes), indicative: s.vendu.documents < SOURCES_MIN_BLOC, dependances,
    });
  }

  // 3. Taux de production : observations des rapports (quantité ÷ heures-personne), sans valeurs aberrantes.
  const obs = e.observations.filter((o) => o.documentId !== ex && o.quantite && o.quantite > 0 && o.heuresPersonne && o.heuresPersonne > 0 && (!o.date || moisEntre(o.date, maintenant) <= 36));
  const parTache = new Map<string, ObservationProposition[]>();
  for (const o of obs) {
    const k = `${motsCles(o.tache).join(" ")}|${normaliserUnite(o.unite) ?? o.unite ?? "?"}`;
    parTache.set(k, [...(parTache.get(k) ?? []), o]);
  }
  const taches = Object.values(base.EXTERIEUR.taches);
  for (const [k, liste] of parTache) {
    const unite = k.split("|")[1];
    const taux = liste.map((o) => ({ o, v: o.quantite! / o.heuresPersonne! }));
    const tries = taux.map((x) => x.v).sort((a, b) => a - b);
    let retenus = taux;
    if (tries.length >= 4) {
      const q1 = quantilePondere(tries.map((v) => ({ valeur: v, poids: 1 })), 0.25)!, q3 = quantilePondere(tries.map((v) => ({ valeur: v, poids: 1 })), 0.75)!;
      retenus = taux.filter((x) => x.v >= q1 - 1.5 * (q3 - q1) && x.v <= q3 + 1.5 * (q3 - q1));
    }
    const heures = retenus.reduce((s, x) => s + x.o.heuresPersonne!, 0);
    const v = r4(retenus.reduce((s, x) => s + x.v * x.o.heuresPersonne!, 0) / heures);
    const nom = liste[0].tache.trim().slice(0, 120);
    const ex2 = meilleur(taches, (x) => x.nom, nom, (x) => normaliserUnite(x.unite) === unite || x.unite === unite);
    const code = ex2?.x.code ?? codeHistorique(`tache|${k}`);
    if (ex2 && Math.abs(ex2.x.tauxProduction - v) / v < 0.005) continue;
    const docs = [...new Set(retenus.map((x) => x.o.documentId).filter((d): d is string => !!d))];
    const d = retenus.map((x) => x.o.date).filter((x): x is Date => !!x).sort((a, b) => a.getTime() - b.getTime());
    valeurs.push({
      cle: `tache:${code}`, section: "TACHE", cibleType: "WorkTask", cibleId: ex2?.x.code ?? null, champ: "tauxProduction",
      titre: ex2 ? `Taux de production : ${ex2.x.nom}` : `Nouvelle tâche : ${nom}`,
      valeurActuelle: ex2?.x.tauxProduction ?? null,
      valeurProposee: { code, nom: ex2?.x.nom ?? nom, unite: ex2?.x.unite ?? libelleUnite(unite === "?" ? null : unite), tauxProduction: v, echantillons: retenus.length },
      origine: "RAPPORT", confiance: Math.min(0.9, 0.35 + 0.1 * retenus.length), nbSources: docs.length || retenus.length,
      periodeDebut: d.length ? jour(d[0]) : null, periodeFin: d.length ? jour(d[d.length - 1]) : null,
      explication: `${retenus.length} observation(s) de vos rapports (${taux.length - retenus.length} valeur(s) aberrante(s) écartée(s)) : ${v} ${libelleUnite(unite === "?" ? null : unite)} par heure-personne, moyenne pondérée par les heures.`,
      posteCle: null, sources: { lignes: retenus.map((x) => x.o.id).slice(0, 200), documents: docs.slice(0, 200) }, indicative: retenus.length < SOURCES_MIN_BLOC,
    });
  }

  const typesTravaux = new Map<string, number>();
  for (const p of e.postes) typesTravaux.set(p.categorie ?? "AUTRE", (typesTravaux.get(p.categorie ?? "AUTRE") ?? 0) + 1);
  return {
    mode, valeurs, postes: postesResume,
    resume: {
      soumissions: piecesHors.filter((p) => p.typeDocument === "SOUMISSION").length,
      factures: piecesHors.filter((p) => p.typeDocument === "FACTURE_FOURNISSEUR" || p.typeDocument === "LISTE_PRIX").length,
      rapports: new Set(obs.map((o) => o.documentId)).size, postes: e.postes.length, observations: obs.length,
      typesTravaux: [...typesTravaux.entries()].map(([categorie, postes]) => ({ categorie, postes })).sort((a, b) => b.postes - a.postes),
      markupEstime: markups, indiceParDefaut,
    },
  };
}

// ─── Catalogue virtuel (estimateur proposé) ──────────────────────────────────

/**
 * Catalogue de l'estimateur PROPOSÉ pour un type : le catalogue actuel + les valeurs proposées (copie, rien n'est écrit).
 * `retenues` : clés des valeurs à appliquer (défaut : toutes, sauf les écarts qui ne sont que des repères).
 */
export function catalogueVirtuel(base: Catalogue, type: TypeSoumission, valeurs: ValeurProposee[], maintenant: Date, retenues?: Set<string>): Catalogue {
  const cat: Catalogue = { ...base, politique: { ...base.politique }, materiaux: { ...base.materiaux }, taches: { ...base.taches }, assemblages: { ...base.assemblages } };
  const aujourdhui = jour(maintenant);
  for (const v of valeurs) {
    if (retenues && !retenues.has(v.cle)) continue;
    const p = v.valeurProposee;
    if (v.cibleType === "PricingPolicy" && p.typeSoumission === type && v.champ) {
      (cat.politique as unknown as Record<string, number>)[v.champ] = Number(p.valeur);
    } else if (v.cibleType === "Material") {
      const code = String(p.code);
      const ancien = cat.materiaux[code];
      cat.materiaux[code] = {
        id: code, nom: ancien?.nom ?? String(p.nom), categorie: ancien?.categorie ?? String(p.categorie), unite: ancien?.unite ?? String(p.unite),
        uniteAchat: ancien?.uniteAchat ?? String(p.unite), incrementAchat: ancien?.incrementAchat ?? 0.01, poidsKgParUnite: ancien?.poidsKgParUnite ?? null,
        prix: [{ vendorId: "HISTORIQUE", vendorNom: "Historique", prixUnitaire: Number(p.prixUnitaire), date: aujourdhui, rangSource: p.source === "FACTURE" ? 1 : 5, source: p.source === "FACTURE" ? "FACTURE" : "MANUEL" }],
      };
    } else if (v.cibleType === "WorkTask" && cat.taches[String(p.code)]) {
      cat.taches[String(p.code)] = { ...cat.taches[String(p.code)], tauxProduction: Number(p.tauxProduction), tauxSource: "CALIBRE" };
    } else if (v.cibleType === "Assembly") {
      // Le moteur ne filtre pas par type : un poste type proposé sert aussi aux soumissions de l'autre type.
      cat.assemblages[String(p.code)] = {
        code: String(p.code), version: 1, nom: String(p.nom), typeSoumission: (p.typeSoumission as TypeSoumission) ?? type, uniteMesure: String(p.uniteMesure),
        parametres: p.parametres as AssemblageCatalogue["parametres"], lignes: p.lignes as AssemblageCatalogue["lignes"], etapesClient: [], description: null,
      };
    }
  }
  return cat;
}

// ─── Recalcul d'anciennes soumissions (validation) ───────────────────────────

/** Assemblage et mesures d'une ligne vendue dans le catalogue proposé (null : ligne non couverte). */
function ligneEstimation(cat: Catalogue, posteDe: Map<string, GroupePoste>, l: LignePoste): LigneEstimation | null {
  const p = posteDe.get(l.id);
  if (!p) return null;
  const q = l.quantite && l.quantite > 0 ? l.quantite : 1;
  const code = codeHistorique(p.cle);
  if (cat.assemblages[code]) return { assemblyCode: code, mesures: { quantite: q } };
  const a = assemblageEquivalent(cat, p);
  const cle = a ? premierNombre(a) : null;
  return a && cle ? { assemblyCode: a.code, mesures: { [cle]: q } } : null;
}

/**
 * Recalcule les soumissions validées les plus récentes avec l'estimateur proposé construit SANS elles (validation
 * croisée) et compare au prix soumis des lignes couvertes. Le prix minimum de projet et l'arrondi du moteur s'appliquent.
 */
export function validerProposition(e: EntreeProposition, max = MAX_SOUMISSIONS_VALIDATION): Validation {
  const posteDe = new Map<string, GroupePoste>();
  for (const p of e.postes) for (const l of p.lignes) posteDe.set(l.id, p);
  const soumissions = e.pieces
    .filter((p) => p.typeDocument === "SOUMISSION" && p.lignes.some((l) => posteDe.has(l.id)))
    .sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0))
    .slice(0, max);
  const resultats: ValidationPiece[] = [];
  for (const piece of soumissions) {
    const sans = construireProposition({ ...e, exclureDocument: piece.documentId });
    const cat = catalogueVirtuel(e.base[piece.typeSoumission], piece.typeSoumission, sans.valeurs.filter((v) => v.section !== "ECART"), e.maintenant);
    const vendues = piece.lignes.filter((l) => !["TAXE", "ESCOMPTE"].includes(l.nature) && (l.montant ?? prixUnitaireDe(l) ?? 0) > 0);
    const lignes: LigneEstimation[] = [];
    let soumis = 0, totalVendu = 0;
    for (const l of vendues) {
      const montant = l.montant ?? (prixUnitaireDe(l)! * (l.quantite && l.quantite > 0 ? l.quantite : 1));
      totalVendu += montant;
      const le = ligneEstimation(cat, posteDe, l);
      if (!le) continue;
      lignes.push(le);
      // Le prix soumis est ramené en dollars d'aujourd'hui, comme l'estimateur proposé.
      soumis += montant * facteurInflation(piece.date, e.maintenant, e.indices).facteur;
    }
    if (!lignes.length || soumis <= 0) continue;
    const r = estimer(cat, { options: [{ numero: 1, titre: piece.nom, inclusDansForfait: false, lignes }], facteurs: {}, maintenant: e.maintenant.toISOString() });
    const estime = r.options[0]?.prix.avantTaxes ?? 0;
    resultats.push({
      documentId: piece.documentId, nom: piece.nom, date: piece.date ? jour(piece.date) : null, typeSoumission: piece.typeSoumission,
      soumis: r2(soumis), estime: r2(estime), ecartPct: r2(((estime - soumis) / soumis) * 100),
      couverturePct: totalVendu > 0 ? Math.round((soumis / facteurInflation(piece.date, e.maintenant, e.indices).facteur / totalVendu) * 100) : 0,
      lignesCouvertes: lignes.length, lignesTotal: vendues.length,
    });
  }
  const abs = resultats.map((x) => Math.abs(x.ecartPct));
  return {
    methode: "Chaque soumission est recalculée par le moteur de l'estimateur avec l'estimateur proposé construit SANS ses propres lignes (validation croisée), puis comparée au prix soumis des lignes couvertes, en dollars d'aujourd'hui.",
    objectifPct: OBJECTIF_VALIDATION_PCT,
    n: resultats.length,
    ecartMoyenPct: abs.length ? r2(abs.reduce((s, x) => s + x, 0) / abs.length) : null,
    ecartMedianPct: abs.length ? r2(quantilePondere(abs.map((v) => ({ valeur: v, poids: 1 })), 0.5)!) : null,
    dansObjectif: abs.filter((x) => x <= OBJECTIF_VALIDATION_PCT).length,
    couvertureMoyennePct: resultats.length ? Math.round(resultats.reduce((s, x) => s + x.couverturePct, 0) / resultats.length) : null,
    pieces: resultats,
  };
}


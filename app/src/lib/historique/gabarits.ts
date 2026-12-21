/**
 * Gabarits de soumission d'après l'historique (« construire l'estimateur », précision de l'admin) — module PUR, sans IA.
 *
 * À partir des soumissions VALIDÉES d'une organisation (texte lu en code, sans IA) : textes habituels de ses sections
 * Inclusions, Exclusions et Hypothèses / À noter, titres d'options habituels, validité et garantie de 2 ans. Une ligne
 * n'est proposée que si elle revient dans plusieurs soumissions (au moins 2, et 30 % des soumissions lues du type).
 *
 * Confidentialité (comme H2) : chaque ligne passe par le masquage en code (courriels, téléphones, adresses, noms) ;
 * une ligne qui contenait une donnée personnelle, un montant ou un mot de coût interne est écartée (jamais proposée).
 * Les valeurs deviennent des PropositionHistorique (cibleType « GabaritSoumission ») : rien n'entre sans acceptation.
 */
import { masquerDonneesPersonnelles } from "./masquage";
import { MAX_LIGNES_LISTE, verifierListeClient } from "@/lib/soumission-types";
import type { TypeSoumission } from "@/lib/estimate/types";
import type { ValeurProposee } from "./estimateur-propose";

export const PART_MIN_GABARIT = 0.3;
export const DOCS_MIN_GABARIT = 2;
export const MAX_LIGNES_GABARIT = 12;
const LONGUEUR_MAX = 300;

export type ChampListe = "inclusionsParDefaut" | "exclusionsParDefaut" | "hypothesesParDefaut";
export type ChampGabarit = ChampListe | "sectionsTypes" | "validite" | "garantie2ans";

export const LIBELLE_CHAMP_GABARIT: Record<ChampGabarit, string> = {
  inclusionsParDefaut: "Inclusions habituelles",
  exclusionsParDefaut: "Exclusions habituelles",
  hypothesesParDefaut: "Hypothèses et points à noter habituels",
  sectionsTypes: "Titres d'options habituels",
  validite: "Validité habituelle",
  garantie2ans: "Garantie de 2 ans habituelle",
};

const sansAccents = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** Clé de comparaison d'une ligne : sans accents, sans ponctuation ni puces, espaces réduits. */
export const cleLigne = (s: string) => sansAccents(s).replace(/[^a-z0-9]+/g, " ").trim();

const TITRES: { champ: ChampListe; rx: RegExp }[] = [
  { champ: "exclusionsParDefaut", rx: /^(exclusions?|non inclus|non compris|ne comprend pas|travaux exclus|ce qui n est pas inclus|n est pas inclus)\b/ },
  { champ: "inclusionsParDefaut", rx: /^(inclusions?|inclus dans chaque option|inclus|comprend|ce qui est inclus|travaux inclus)\b/ },
  { champ: "hypothesesParDefaut", rx: /^(hypotheses?|a noter|conditions du chantier|notes? importantes?|precisions?)\b/ },
];
/** Fin d'une section : totaux, taxes, signature, prix… (ce qui suit n'est plus un texte type). */
const FIN = /^(sous total|total|tps|tvq|taxes?|signature|acceptation|accepte|date|prix|montant|option \d|validite|garantie|modalites|paiement|merci)\b/;
const PUCE = /^\s*(?:[-–—•▪◦·*●○■□✓✔]|\d{1,2}[.)])\s*/;
const DONNEE_MASQUEE = /\[(client|adresse|courriel|téléphone|nom)\]/;
const MONTANT = /\$|\d[\d\s]*[,.]\d{2}\b/;

/** Nettoie une ligne candidate ; null si elle ne doit jamais être proposée (vide, trop longue, donnée perso, montant). */
export function ligneProposable(brute: string): string | null {
  const t = brute.replace(PUCE, "").replace(/\s+/g, " ").replace(/[;,]\s*$/, "").trim();
  if (t.length < 4 || t.length > LONGUEUR_MAX) return null;
  const m = masquerDonneesPersonnelles(t).texte;
  if (m !== t || DONNEE_MASQUEE.test(m)) return null;
  if (MONTANT.test(t)) return null;
  if (verifierListeClient("Ligne", [t]).erreur) return null;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export interface SectionsLues {
  inclusionsParDefaut: string[];
  exclusionsParDefaut: string[];
  hypothesesParDefaut: string[];
  validiteJours: number | null;
  garantie2ans: boolean;
}

/**
 * Lit les sections d'une soumission (texte lu en code). Un titre de section ouvre la liste ; le texte après « : » sur la
 * même ligne compte (séparé par « ; », ou par « , » pour une ligne d'inclusions) ; une ligne vide après au moins un
 * élément, un autre titre ou une fin (totaux, signature) la ferme. 20 éléments au plus par section.
 */
export function lireSections(texte: string): SectionsLues {
  const out: SectionsLues = { inclusionsParDefaut: [], exclusionsParDefaut: [], hypothesesParDefaut: [], validiteJours: null, garantie2ans: false };
  const brut = texte.replace(/\r/g, "").slice(0, 60_000);
  const n = cleLigne(brut);
  const v = /valides?\s+(?:pour\s+|pendant\s+)?(\d{1,3})\s*jours/.exec(n) ?? /validite\s+(?:de\s+)?(\d{1,3})\s*jours/.exec(n);
  if (v && Number(v[1]) > 0 && Number(v[1]) <= 365) out.validiteJours = Number(v[1]);
  out.garantie2ans = /garantie\s+(?:de\s+)?(?:2|deux)\s+ans/.test(n);
  const lignes = brut.split("\n").flatMap((l) => l.split(/\s+[•▪◦●]\s+/));
  let courant: ChampListe | null = null;
  let vides = 0;
  const ajouter = (champ: ChampListe, x: string) => {
    if (out[champ].length >= MAX_LIGNES_LISTE) return;
    const p = ligneProposable(x);
    if (p) out[champ].push(p);
  };
  for (const ligne of lignes) {
    const c = cleLigne(ligne);
    if (!c) { if (courant && out[courant].length) vides++; if (vides >= 1) courant = null; continue; }
    vides = 0;
    const titre = TITRES.find((t) => t.rx.test(c));
    // Un titre est court (« Exclusions : ») ou porte son contenu après « : ».
    if (titre && (c.length <= 40 || ligne.includes(":"))) {
      courant = titre.champ;
      const apres = ligne.includes(":") ? ligne.slice(ligne.indexOf(":") + 1).trim() : "";
      if (apres) for (const x of apres.split(courant === "inclusionsParDefaut" && !apres.includes(";") ? /,|;/ : /;/)) ajouter(courant, x);
      continue;
    }
    if (!courant) continue;
    if (FIN.test(c)) { courant = null; continue; }
    ajouter(courant, ligne);
  }
  return out;
}

export interface SoumissionGabarit {
  documentId: string;
  typeSoumission: TypeSoumission;
  /** Texte lu en code (null : document numérisé, rien à lire). */
  texte: string | null;
  /** Titres d'options (groupes des lignes). */
  options: string[];
}

/** Titre d'option sans numéro ni « Option 2 : » (« Option 1 : entrée de pavé » → « Entrée de pavé »). */
export function titreOption(t: string): string | null {
  const x = t.replace(/^\s*(option|gamme|choix|section)\s*[a-z0-9]{0,3}\s*[:.–-]\s*/i, "").replace(/^\s*\d{1,2}\s*[.)–-]\s*/, "").trim();
  return ligneProposable(x);
}

/** Lignes fréquentes : celles présentes dans au moins `seuil` documents, des plus fréquentes aux moins fréquentes. */
function frequentes(parDoc: { documentId: string; lignes: string[] }[], seuil: number): { lignes: string[]; docs: string[]; part: number } {
  const compte = new Map<string, { texte: string; docs: Set<string>; rang: number }>();
  let rang = 0;
  for (const d of parDoc) for (const l of d.lignes) {
    const k = cleLigne(l);
    const x = compte.get(k) ?? { texte: l, docs: new Set<string>(), rang: rang++ };
    x.docs.add(d.documentId);
    compte.set(k, x);
  }
  const retenues = [...compte.values()].filter((x) => x.docs.size >= seuil).sort((a, b) => b.docs.size - a.docs.size || a.rang - b.rang).slice(0, MAX_LIGNES_GABARIT);
  const docs = [...new Set(retenues.flatMap((x) => [...x.docs]))];
  const part = retenues.length && parDoc.length ? retenues.reduce((s, x) => s + x.docs.size, 0) / (retenues.length * parDoc.length) : 0;
  return { lignes: retenues.map((x) => x.texte), docs, part };
}

export interface GabaritActuel {
  id: string | null;
  hypothesesParDefaut: string[];
  exclusionsParDefaut: string[];
  inclusionsParDefaut: string[];
  sectionsTypes: string[];
  validite: string | null;
  garantie2ans: boolean | null;
}

const egales = (a: string[], b: string[]) => a.length === b.length && a.map(cleLigne).sort().join("\n") === b.map(cleLigne).sort().join("\n");

/**
 * Valeurs de gabarit proposées, par type de soumission. `actuels` : gabarit déjà propre à l'organisation (une valeur
 * identique n'est pas reproposée). Moins de 3 soumissions à l'appui : indicative (acceptable une par une seulement).
 */
export function proposerGabarits(soumissions: SoumissionGabarit[], actuels: Partial<Record<TypeSoumission, GabaritActuel>> = {}): ValeurProposee[] {
  const valeurs: ValeurProposee[] = [];
  for (const t of ["EXTERIEUR", "RENOVATION_INTERIEURE"] as TypeSoumission[]) {
    const ss = soumissions.filter((s) => s.typeSoumission === t);
    if (!ss.length) continue;
    const actuel = actuels[t] ?? null;
    const lues = ss.filter((s) => s.texte).map((s) => ({ s, l: lireSections(s.texte!) }));
    const seuil = (n: number) => Math.max(DOCS_MIN_GABARIT, Math.ceil(n * PART_MIN_GABARIT));
    const pousser = (champ: ChampGabarit, valeurProposee: Record<string, unknown>, docs: string[], confiance: number, explication: string, valeurActuelle: unknown) => {
      valeurs.push({
        cle: `gabarit:${t}:${champ}`, section: "GABARIT", cibleType: "GabaritSoumission", cibleId: actuel?.id ?? null, champ,
        titre: `${LIBELLE_CHAMP_GABARIT[champ]} (${t === "EXTERIEUR" ? "travaux extérieurs" : "rénovation intérieure"})`,
        valeurActuelle, valeurProposee: { typeSoumission: t, champ, ...valeurProposee }, origine: "SOUMISSION",
        confiance: Math.round(Math.min(1, confiance) * 100) / 100, nbSources: docs.length, periodeDebut: null, periodeFin: null,
        explication, posteCle: null, sources: { lignes: [], documents: docs.slice(0, 200) }, indicative: docs.length < 3,
      });
    };
    for (const champ of ["inclusionsParDefaut", "exclusionsParDefaut", "hypothesesParDefaut"] as ChampListe[]) {
      const avec = lues.filter((x) => x.l[champ].length).map((x) => ({ documentId: x.s.documentId, lignes: x.l[champ] }));
      if (!avec.length) continue;
      const f = frequentes(avec, seuil(lues.length));
      if (!f.lignes.length || (actuel && egales(actuel[champ], f.lignes))) continue;
      pousser(champ, { lignes: f.lignes }, f.docs, f.part,
        `Lignes qui reviennent dans au moins ${seuil(lues.length)} de vos ${lues.length} soumission(s) lues (texte masqué : aucune donnée de client). Elles remplaceront les textes par défaut de ce type.`,
        actuel?.[champ]?.length ? actuel[champ] : null);
    }
    const opts = ss.map((s) => ({ documentId: s.documentId, lignes: [...new Set(s.options.map(titreOption).filter((x): x is string => !!x))] })).filter((x) => x.lignes.length);
    if (opts.length) {
      const f = frequentes(opts, seuil(ss.length));
      if (f.lignes.length && !(actuel && egales(actuel.sectionsTypes, f.lignes))) {
        pousser("sectionsTypes", { lignes: f.lignes }, f.docs, f.part, `Titres d'options qui reviennent dans vos soumissions : guident la rédaction (l'IA et vous), jamais imposés.`, actuel?.sectionsTypes?.length ? actuel.sectionsTypes : null);
      }
    }
    const jours = lues.map((x) => ({ d: x.s.documentId, j: x.l.validiteJours })).filter((x): x is { d: string; j: number } => x.j !== null);
    if (jours.length >= DOCS_MIN_GABARIT) {
      const parJ = new Map<number, string[]>();
      for (const x of jours) parJ.set(x.j, [...(parJ.get(x.j) ?? []), x.d]);
      const [j, docs] = [...parJ.entries()].sort((a, b) => b[1].length - a[1].length)[0];
      const valeur = `${j} jours`;
      if (docs.length >= DOCS_MIN_GABARIT && actuel?.validite !== valeur) {
        pousser("validite", { valeur }, docs, docs.length / jours.length, `Validité écrite dans ${docs.length} de vos soumissions.`, actuel?.validite ?? "30 jours");
      }
    }
    if (lues.length >= DOCS_MIN_GABARIT) {
      const docs = lues.filter((x) => x.l.garantie2ans).map((x) => x.s.documentId);
      if (docs.length >= Math.max(DOCS_MIN_GABARIT, Math.ceil(lues.length / 2)) && actuel?.garantie2ans !== true) {
        pousser("garantie2ans", { valeur: true }, docs, docs.length / lues.length, `Une garantie de 2 ans est mentionnée dans ${docs.length} de vos ${lues.length} soumissions lues : la phrase de garantie sera cochée par défaut.`, actuel?.garantie2ans ?? false);
      }
    }
  }
  return valeurs;
}

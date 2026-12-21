/**
 * Sortie de l'IA d'extraction (plan §2.3) : schéma STRICT (zod, une clé inconnue = rejet), puis vérification EN CODE
 * qu'aucun nombre n'est inventé : chaque montant, prix, quantité, heure ou taux extrait doit figurer dans le texte envoyé
 * à l'IA (après masquage) ; sinon il est retiré (null) et une alerte de révision est ajoutée. Module PUR (testé).
 *
 * L'IA ne donne que ce qui est écrit. Elle ne calcule rien : les totaux manquants restent manquants, les contrôles
 * arithmétiques (controles.ts) sont faits en code.
 */
import { z } from "zod";
import type { IssueSoumissionHistorique, NatureLigneHistorique, TypeDocumentHistorique } from "@prisma/client";
import type { Alerte } from "./controles";

export const CATEGORIES_TRAVAUX = [
  "EXCAVATION", "FONDATION", "PAVAGE", "MACONNERIE", "GAZON", "DEMOLITION", "CHARPENTE", "GYPSE", "PEINTURE", "CERAMIQUE",
  "ARMOIRES", "PLOMBERIE", "ELECTRICITE", "NETTOYAGE", "AUTRE",
] as const;
export const NATURES = ["MATERIAU", "MAIN_OEUVRE", "EQUIPEMENT", "SOUS_TRAITANCE", "FORFAIT", "FRAIS", "ESCOMPTE", "TAXE", "INCONNUE"] as const;
export const TYPES_IA = ["SOUMISSION", "FACTURE_FOURNISSEUR", "RAPPORT", "LISTE_PRIX", "HORS_SUJET", "INCONNU"] as const;

const nb = z.number().finite().nullable();
const texteCourt = (max: number) => z.string().trim().max(max).nullable();

const ligneSchema = z.object({
  description: z.string().trim().min(1).max(500),
  quantite: nb,
  unite: texteCourt(30),
  prixUnitaire: nb,
  montant: nb,
  // Valeur hors liste (ex. « EXCAVATION » comme nature) : ramenée à « inconnue », sans rejeter le document. Une CLÉ
  // inconnue, elle, rejette tout (.strict()).
  nature: z.enum(NATURES).catch("INCONNUE"),
  categorie: z.enum(CATEGORIES_TRAVAUX).nullable().catch(null),
  /** Option ou gamme d'appartenance (soumission à options). */
  groupe: texteCourt(120),
  heures: nb,
  taux: nb,
  sku: texteCourt(60),
  confiance: z.enum(["haute", "moyenne", "basse"]).catch("basse"),
}).strict();

const observationSchema = z.object({
  tache: z.string().trim().min(1).max(300),
  quantite: nb,
  unite: texteCourt(30),
  /** Nombre de travailleurs, heures par travailleur, heures-personne : tels qu'écrits (le produit est fait en code). */
  personnes: nb,
  heuresChacun: nb,
  heuresTotal: nb,
  date: texteCourt(10),
  conditions: z.array(z.string().trim().max(80)).max(10),
}).strict();

const pieceSchema = z.object({
  typeDocument: z.enum(TYPES_IA),
  date: texteCourt(10),
  numero: texteCourt(60),
  ville: texteCourt(80),
  region: texteCourt(3),
  typeSoumission: z.enum(["EXTERIEUR", "RENOVATION_INTERIEURE", "AUTRE"]).nullable().catch(null),
  categorie: z.enum(CATEGORIES_TRAVAUX).nullable().catch(null),
  sousTotal: nb,
  tps: nb,
  tvq: nb,
  total: nb,
  acompte: nb,
  issue: z.enum(["GAGNEE", "PERDUE", "INCONNUE"]).catch("INCONNUE"),
  fournisseur: texteCourt(120),
  groupe: texteCourt(120),
  lignes: z.array(ligneSchema).max(400),
  observations: z.array(observationSchema).max(200),
}).strict();

export const sortieExtractionSchema = z.object({ pieces: z.array(pieceSchema).max(20) }).strict();
export type SortieExtraction = z.infer<typeof sortieExtractionSchema>;
export type PieceIa = z.infer<typeof pieceSchema>;

/** Tableur aux colonnes inconnues : l'IA donne seulement la correspondance des colonnes (index), jamais les données. */
const colonne = z.number().int().min(0).max(200).nullable();
export const sortieCorrespondanceSchema = z.object({
  feuilles: z.array(z.object({
    nom: z.string().max(200),
    typeDocument: z.enum(TYPES_IA),
    ligneTitre: z.number().int().min(0).max(39).nullable(),
    description: colonne, quantite: colonne, unite: colonne, prixUnitaire: colonne, montant: colonne,
  }).strict()).max(50),
}).strict();

/** Analyse le texte renvoyé par l'IA (JSON, éventuellement entouré de ```), puis valide le schéma. */
export function analyserJson<S extends z.ZodTypeAny>(contenu: string, schema: S): { ok: true; valeur: z.output<S> } | { ok: false; erreur: string } {
  const brut = contenu.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  let json: unknown;
  try {
    json = JSON.parse(brut);
  } catch {
    const debut = brut.indexOf("{");
    const fin = brut.lastIndexOf("}");
    try {
      json = debut >= 0 && fin > debut ? JSON.parse(brut.slice(debut, fin + 1)) : undefined;
    } catch {
      json = undefined;
    }
    if (json === undefined) return { ok: false, erreur: "Réponse de l'IA illisible (JSON invalide ou tronqué)." };
  }
  const r = schema.safeParse(json);
  if (!r.success) {
    const i = r.error.issues[0];
    return { ok: false, erreur: `Réponse de l'IA hors schéma (${i?.path.join(".") || "racine"} : ${i?.message ?? "invalide"}).` };
  }
  return { ok: true, valeur: r.data };
}

// ─── Aucun nombre inventé ─────────────────────────────────────────────────────

const arrondi = (n: number) => Math.round(n * 10000) / 10000;

/**
 * Ensemble des valeurs numériques écrites dans le texte (à 4 décimales), avec les lectures possibles de chaque nombre :
 * « 1 234,56 », « 1,234.56 », « 1234.5 », « 12,5 », « 5 000 ». Une lecture de trop n'élargit que l'acceptation.
 */
export function nombresDuTexte(texte: string): Set<number> {
  const vus = new Set<number>();
  const ajouter = (s: string) => {
    const n = Number(s);
    if (Number.isFinite(n)) vus.add(arrondi(n));
  };
  const t = texte.replace(/[   ]/g, " ");
  for (const m of t.matchAll(/\d{1,3}(?:[ ,.]\d{3})+(?:[.,]\d{1,4})?|\d+(?:[.,]\d{1,4})?/g)) {
    const s = m[0];
    // Groupes de milliers (espace, virgule ou point) puis décimales éventuelles.
    const g = /^(\d{1,3}(?:([ ,.])\d{3})+)(?:([.,])(\d{1,4}))?$/.exec(s);
    if (g) {
      const entier = g[1].replace(/[ ,.]/g, "");
      ajouter(g[4] && g[3] !== g[2] ? `${entier}.${g[4]}` : entier);
      // Lecture décimale du dernier séparateur (« 1.234 » = 1,234 en anglais, « 12,500 » ambigu).
      const dernier = Math.max(s.lastIndexOf(","), s.lastIndexOf("."));
      ajouter(s.slice(0, dernier).replace(/[ ,.]/g, "") + "." + s.slice(dernier + 1));
      // Nombres séparés par une espace lus un à un (« 2 500 » peut être « 2 » et « 500 »).
      for (const p of s.split(" ")) ajouter(p.replace(",", "."));
      continue;
    }
    ajouter(s.replace(",", "."));
  }
  return vus;
}

const sansAccents = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Vrai si la valeur figure dans le texte (à 4 décimales ; signe ignoré : « (50,00) », « -50 », « escompte 50 »). */
export function nombrePresent(v: number, nombres: Set<number>): boolean {
  return nombres.has(arrondi(Math.abs(v)));
}

/** Heures-personne d'une observation : écrites telles quelles, sinon personnes × heures chacun (produit fait en code). */
export function heuresPersonne(o: { personnes: number | null; heuresChacun: number | null; heuresTotal: number | null }): number | null {
  if (o.heuresTotal !== null) return o.heuresTotal;
  if (o.heuresChacun === null) return null;
  return Math.round((o.personnes ?? 1) * o.heuresChacun * 100) / 100;
}

/**
 * Retire de la sortie tout nombre absent du texte envoyé à l'IA (ainsi qu'une ville ou une région non écrite). Rien n'est inventé : une valeur retirée reste vide
 * (le réviseur la saisit). Une ligne dont il ne reste ni montant ni prix unitaire est gardée (description utile au
 * découpage) mais signalée.
 */
export function retirerNombresInventes(sortie: SortieExtraction, texte: string): { sortie: SortieExtraction; alertes: Alerte[][] } {
  const nombres = nombresDuTexte(texte);
  const verifier = (v: number | null, quoi: string, alertes: Alerte[]): number | null => {
    if (v === null || nombrePresent(v, nombres)) return v;
    alertes.push({ code: "NOMBRE_ABSENT", message: `${quoi} (${v}) introuvable dans le document : retiré, à saisir à la révision.` });
    return null;
  };
  const alertes: Alerte[][] = [];
  const pieces = sortie.pieces.map((p) => {
    const a: Alerte[] = [];
    const lignes = p.lignes.map((l, i) => {
      // Une quantité de 1 implicite (« forfait ») est courante et sans risque : acceptée même si « 1 » n'est pas écrit.
      const quantite = l.quantite === 1 ? 1 : verifier(l.quantite, `Ligne ${i + 1} : quantité`, a);
      return {
        ...l,
        quantite,
        prixUnitaire: verifier(l.prixUnitaire, `Ligne ${i + 1} : prix unitaire`, a),
        montant: verifier(l.montant, `Ligne ${i + 1} : montant`, a),
        heures: verifier(l.heures, `Ligne ${i + 1} : heures`, a),
        taux: verifier(l.taux, `Ligne ${i + 1} : taux`, a),
      };
    });
    const observations = p.observations.map((o, i) => ({
      ...o,
      quantite: verifier(o.quantite, `Observation ${i + 1} : quantité`, a),
      personnes: verifier(o.personnes, `Observation ${i + 1} : personnes`, a),
      heuresChacun: verifier(o.heuresChacun, `Observation ${i + 1} : heures`, a),
      // Heures-personne calculées par l'IA (personnes × heures écrites) : retirées sans alerte, le code refait le produit.
      heuresTotal: o.heuresTotal !== null && !nombrePresent(o.heuresTotal, nombres) && o.personnes !== null && o.heuresChacun !== null
        && Math.abs(o.personnes * o.heuresChacun - o.heuresTotal) < 0.01
        ? null
        : verifier(o.heuresTotal, `Observation ${i + 1} : heures-personne`, a),
    }));
    // Ville et région : seulement si elles sont écrites (l'IA a tendance à déduire un code postal de la ville).
    const brut = sansAccents(texte);
    const ville = p.ville && brut.includes(sansAccents(p.ville)) ? p.ville : null;
    const region = p.region && new RegExp(`\\b${p.region.replace(/[^A-Za-z0-9]/g, "")}\\b`, "i").test(texte) ? p.region : null;
    alertes.push(a);
    return {
      ...p,
      ville,
      region,
      sousTotal: verifier(p.sousTotal, "Sous-total", a),
      tps: verifier(p.tps, "TPS", a),
      tvq: verifier(p.tvq, "TVQ", a),
      total: verifier(p.total, "Total", a),
      acompte: verifier(p.acompte, "Acompte", a),
      lignes,
      observations,
    };
  });
  return { sortie: { pieces }, alertes };
}

// ─── Normalisation vers les tables d'historique ─────────────────────────────────

/** Date « AAAA-MM-JJ » valide → Date UTC ; sinon null. */
export function dateIa(s: string | null): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? "");
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? d : null;
}

/** Région = 3 premiers caractères d'un code postal canadien (RTA) seulement ; tout le reste est rejeté. */
export function regionIa(s: string | null): string | null {
  const r = (s ?? "").replace(/\s/g, "").toUpperCase().slice(0, 3);
  return /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]$/.test(r) ? r : null;
}

/** Ville : un nom de municipalité, jamais une adresse (un chiffre ou une étiquette de masquage = rejet). */
export function villeIa(s: string | null): string | null {
  const v = (s ?? "").trim();
  if (!v || /\d|\[|@/.test(v) || v.length > 60) return null;
  return v;
}

const CONFIANCE = { haute: 0.9, moyenne: 0.6, basse: 0.3 } as const;
export const confianceIa = (c: keyof typeof CONFIANCE) => CONFIANCE[c];

export function natureIa(n: (typeof NATURES)[number]): NatureLigneHistorique {
  return n as NatureLigneHistorique;
}
export function issueIa(i: PieceIa["issue"]): IssueSoumissionHistorique {
  return i === "INCONNUE" ? "INCONNUE" : i;
}
export function typeIa(t: PieceIa["typeDocument"]): TypeDocumentHistorique {
  return t as TypeDocumentHistorique;
}

/**
 * PDF de soumission DÉTAILLÉ (format « détaillé », plan docs/plan/25-pdf-detaille.md) : contenu saisi par Claude ou l'admin,
 * sans HTML. Module NEUTRE (aucun accès à la base) : types, validation, fusion, rôles déduits des parents, rabais.
 *
 * Où vit le contenu :
 *  - soumission tirée d'une estimation : `Estimate.contenuPdf` (niveau soumission) et `EstimateOption.contenuPdf` (par
 *    option) = SOURCE ; recopié dans le brouillon du devis (`aiDraft.draft.contenu`) à chaque génération / régénération,
 *    copié par la nouvelle version de l'estimation (`contenuPourCopie`) ;
 *  - soumission sans estimation : `aiDraft.draft.contenu` seulement (la régénération clone le brouillon).
 * Une régénération depuis l'estimation garde aussi le contenu (et les rôles) du brouillon précédent quand l'estimation
 * n'en a pas : `contenuApresRegeneration`.
 *
 * Parties et ajouts (décision de l'admin, 2026-12-10) :
 *  - une PARTIE = une option sans `parent` ; un AJOUT = une option avec `parent` (numéro de sa partie), qui la requiert ;
 *  - le rabais « si on fait tout dans le même chantier » (`rabaisEnsemble`, avant taxes) s'applique quand TOUTES les
 *    parties sont retenues, peu importe les ajouts ;
 *  - une soumission n'a jamais à la fois un forfait (ancien modèle) et un `rabaisEnsemble`.
 */
import type { RoleOptionDevis } from "@/lib/soumission-choix";

export const SOURCES_IMAGE = ["configurateur", "rendu", "fichier"] as const;
export type SourceImage = (typeof SOURCES_IMAGE)[number];

/**
 * Image du PDF : `configurateur` = vue enregistrée du configurateur 3D lié (ref = id de la vue, ex. « ensemble »,
 * capture sans étiquettes ni menu) ; `rendu` = rendu IA du dossier (ref = id du Document) ; `fichier` = photo ou image
 * du dossier (ref = id du Document).
 */
export interface ImagePdf {
  source: SourceImage;
  ref: string;
  legende?: string | null;
  /** `configurateur` : lequel (le lead en a souvent plusieurs : cuisine, salle de bain…) ; absent = le plus récent lié. */
  configurateurId?: string | null;
}

export interface SectionPdf {
  titre: string;
  puces: string[];
  /** Colonne de la page de l'option (1 = gauche, 2 = droite) ; absente = répartition automatique. */
  colonne?: 1 | 2;
}

export interface SurfacePdf {
  piece: string;
  pi2: number;
}

/** Contenu d'UNE option (clé = son numéro). Tout est facultatif : sans contenu, le PDF retombe sur l'affichage simple. */
export interface ContenuOption {
  /** Rôle explicite ; sans rôle : AJOUT si `parent`, sinon le rôle en vigueur (posé par devis.optionsConfigurer ou déduit). */
  role?: RoleOptionDevis | null;
  /** CHOIX : groupe d'options exclusives. */
  groupe?: string | null;
  /** AJOUT : numéro de la partie à laquelle il s'ajoute (il la requiert ; groupement de la page « Pour aller plus loin »). */
  parent?: number | null;
  /** Pré-cochée sur la page de signature. */
  parDefaut?: boolean | null;
  /** « La cuisine » */
  titrePdf?: string | null;
  /** « Cuisine » (encadrés, tableaux) */
  nomCourt?: string | null;
  /** 1-2 lignes sous le titre */
  intro?: string | null;
  /** Sous le nom dans le tableau des prix */
  descCourte?: string | null;
  /** « Environ 6 jours de travaux » */
  dureeJours?: number | null;
  sections?: SectionPdf[];
  /** Puces de « Fait par vous » */
  faitParClient?: string[];
  /** 2 au plus */
  images?: ImagePdf[];
  /** Tableau de surfaces (pièce, pi²) à la place des images */
  surfaces?: SurfacePdf[];
  /** Bloc de la bibliothèque Matériaux inséré après cette option */
  materiauxId?: string | null;
  /** Petite note grise sous les images ou le tableau de surfaces */
  note?: string | null;
}

/** Contenu de la soumission entière. */
export interface ContenuSoumission {
  /** Titre de la couverture (« Cuisine et salles de bain ») ; repris dans l'en-tête des pages avec le nom de famille. */
  titre?: string | null;
  /** Sur-titre rose de la couverture : « Rénovation de cuisine et de salles de bain » */
  sousTitre?: string | null;
  introCouverture?: string | null;
  imageCouverture?: ImagePdf | null;
  /** Rabais avant taxes quand toutes les parties sont prises dans le même chantier. */
  rabaisEnsemble?: number | null;
  /** Ligne grise sous le rabais : « Une seule mobilisation, moins de jours de chantier » */
  rabaisNote?: string | null;
  /** Intro de la page « Prochaines étapes » (défaut généré). */
  introEtapes?: string | null;
  /** Les 3 cartes numérotées de « Prochaines étapes » (défaut généré). */
  etapes?: { titre: string; texte: string }[];
  /** Annexe « Photos des pièces actuelles » (photos du dossier, 8 au plus) ; absente = photos du lead. */
  photosAvant?: ImagePdf[];
  lireCesPrix?: string[];
  nonInclus?: string[];
  /** S'ajoutent aux conditions générées (validité, finis, mesures, versements, garantie). */
  conditionsExtra?: string[];
}

export interface ContenuPdf {
  soumission?: ContenuSoumission;
  /** Par numéro d'option (« 1 », « 2 »…). */
  options?: Record<string, ContenuOption>;
}

/** Libellé de la ligne du rabais : PDF, page de signature, contrat signé, facture. */
export const LIBELLE_RABAIS_ENSEMBLE = "Rabais si on fait tout dans le même chantier";
/** Id de la ligne du rabais dans les options signées (Quote.signedOptions). */
export const ID_RABAIS_ENSEMBLE = "rabais-ensemble";

/** « 1 595,00 $ » (sans dépendre du navigateur). */
export function argentFr(n: number): string {
  const [e, c] = (Math.round(Math.abs(n) * 100) / 100).toFixed(2).split(".");
  return `${n < 0 ? "−" : ""}${e.replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0")},${c}\u00a0$`;
}

export const LIMITES = { texte: 600, titre: 120, puces: 30, sections: 14, images: 2, surfaces: 30, liste: 20, photos: 8 } as const;

const r2 = (v: number) => Math.round(v * 100) / 100;

// ── Validation (saisie de Claude ou de l'écran) ──────────────────────────────────────────────────────────────────
// `null` efface un champ ; un champ absent n'est pas touché (fusion). Retour : valeur normalisée ou message clair.

type Ok<T> = { ok: true; valeur: T } | { ok: false; erreur: string };

const estObjet = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function texte(v: unknown, nom: string, max: number = LIMITES.texte): Ok<string | null> {
  if (v === null) return { ok: true, valeur: null };
  if (typeof v !== "string") return { ok: false, erreur: `${nom} : texte attendu.` };
  const t = v.trim();
  if (t.length > max) return { ok: false, erreur: `${nom} : ${t.length} caractères, ${max} au plus.` };
  return { ok: true, valeur: t || null };
}

function listeTextes(v: unknown, nom: string, max: number = LIMITES.liste): Ok<string[]> {
  if (v === null) return { ok: true, valeur: [] };
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) return { ok: false, erreur: `${nom} : liste de textes attendue.` };
  const l = (v as string[]).map((x) => x.trim()).filter(Boolean);
  if (l.length > max) return { ok: false, erreur: `${nom} : ${l.length} éléments, ${max} au plus.` };
  const long = l.find((x) => x.length > LIMITES.texte);
  if (long) return { ok: false, erreur: `${nom} : « ${long.slice(0, 40)}… » dépasse ${LIMITES.texte} caractères.` };
  return { ok: true, valeur: l };
}

export function validerImage(v: unknown, nom: string): Ok<ImagePdf> {
  if (!estObjet(v)) return { ok: false, erreur: `${nom} : { source, ref, legende? } attendu.` };
  if (!SOURCES_IMAGE.includes(v.source as SourceImage)) return { ok: false, erreur: `${nom}.source : « configurateur », « rendu » ou « fichier ».` };
  const ref = typeof v.ref === "string" ? v.ref.trim() : "";
  if (!ref || ref.length > 120) return { ok: false, erreur: `${nom}.ref : identifiant attendu (vue du configurateur, ou id du Document).` };
  const l = v.legende === undefined ? { ok: true as const, valeur: null } : texte(v.legende, `${nom}.legende`, 200);
  if (!l.ok) return l;
  const cid = typeof v.configurateurId === "string" ? v.configurateurId.trim() : "";
  if (cid && v.source !== "configurateur") return { ok: false, erreur: `${nom}.configurateurId : seulement pour source « configurateur ».` };
  return { ok: true, valeur: { source: v.source as SourceImage, ref, ...(l.valeur ? { legende: l.valeur } : {}), ...(cid ? { configurateurId: cid } : {}) } };
}

const CHAMPS_OPTION = new Set(["numero", "role", "groupe", "parent", "parDefaut", "titrePdf", "nomCourt", "intro", "descCourte", "dureeJours", "sections", "faitParClient", "images", "surfaces", "materiauxId", "note"]);
const CHAMPS_SOUMISSION = new Set(["titre", "rabaisNote", "introEtapes", "etapes", "photosAvant", "sousTitre", "introCouverture", "imageCouverture", "rabaisEnsemble", "lireCesPrix", "nonInclus", "conditionsExtra"]);

/** Patch d'une option (sans `numero`) : champs présents seulement ; null = effacer. */
export function validerOption(v: unknown, nom: string): Ok<Partial<Record<keyof ContenuOption, unknown>>> {
  if (!estObjet(v)) return { ok: false, erreur: `${nom} : objet attendu.` };
  const inconnu = Object.keys(v).find((k) => !CHAMPS_OPTION.has(k));
  if (inconnu) return { ok: false, erreur: `${nom} : champ « ${inconnu} » inconnu (permis : ${[...CHAMPS_OPTION].join(", ")}).` };
  const p: Partial<Record<keyof ContenuOption, unknown>> = {};
  if ("role" in v) {
    if (v.role !== null && !["BASE", "CHOIX", "AJOUT"].includes(v.role as string)) return { ok: false, erreur: `${nom}.role : BASE, CHOIX ou AJOUT.` };
    p.role = v.role;
  }
  for (const k of ["titrePdf", "nomCourt", "groupe", "materiauxId"] as const) if (k in v) {
    const t = texte(v[k], `${nom}.${k}`, LIMITES.titre);
    if (!t.ok) return t;
    p[k] = t.valeur;
  }
  for (const k of ["intro", "descCourte", "note"] as const) if (k in v) {
    const t = texte(v[k], `${nom}.${k}`);
    if (!t.ok) return t;
    p[k] = t.valeur;
  }
  if ("parent" in v) {
    if (v.parent !== null && !(Number.isInteger(v.parent) && (v.parent as number) > 0)) return { ok: false, erreur: `${nom}.parent : numéro de l'option (partie) à laquelle l'ajout se rattache, ou null.` };
    p.parent = v.parent;
  }
  if ("parDefaut" in v) {
    if (v.parDefaut !== null && typeof v.parDefaut !== "boolean") return { ok: false, erreur: `${nom}.parDefaut : true ou false.` };
    p.parDefaut = v.parDefaut;
  }
  if ("dureeJours" in v) {
    if (v.dureeJours !== null && !(typeof v.dureeJours === "number" && v.dureeJours > 0 && v.dureeJours <= 365)) return { ok: false, erreur: `${nom}.dureeJours : nombre de jours (0,5 à 365) ou null.` };
    p.dureeJours = v.dureeJours === null ? null : Math.round((v.dureeJours as number) * 2) / 2;
  }
  if ("sections" in v) {
    if (v.sections === null) p.sections = [];
    else {
      if (!Array.isArray(v.sections)) return { ok: false, erreur: `${nom}.sections : [{ titre, puces[], colonne? }] attendu.` };
      if (v.sections.length > LIMITES.sections) return { ok: false, erreur: `${nom}.sections : ${LIMITES.sections} au plus.` };
      const sections: SectionPdf[] = [];
      for (const [i, s] of v.sections.entries()) {
        if (!estObjet(s)) return { ok: false, erreur: `${nom}.sections[${i}] : { titre, puces[], colonne? } attendu.` };
        const t = texte(s.titre, `${nom}.sections[${i}].titre`, LIMITES.titre);
        if (!t.ok) return t;
        if (!t.valeur) return { ok: false, erreur: `${nom}.sections[${i}].titre : obligatoire.` };
        const pu = listeTextes(s.puces ?? [], `${nom}.sections[${i}].puces`, LIMITES.puces);
        if (!pu.ok) return pu;
        if (s.colonne !== undefined && s.colonne !== 1 && s.colonne !== 2) return { ok: false, erreur: `${nom}.sections[${i}].colonne : 1 ou 2.` };
        sections.push({ titre: t.valeur, puces: pu.valeur, ...(s.colonne ? { colonne: s.colonne as 1 | 2 } : {}) });
      }
      p.sections = sections;
    }
  }
  if ("faitParClient" in v) {
    const l = listeTextes(v.faitParClient, `${nom}.faitParClient`, LIMITES.puces);
    if (!l.ok) return l;
    p.faitParClient = l.valeur;
  }
  if ("images" in v) {
    if (v.images === null) p.images = [];
    else {
      if (!Array.isArray(v.images)) return { ok: false, erreur: `${nom}.images : liste attendue.` };
      if (v.images.length > LIMITES.images) return { ok: false, erreur: `${nom}.images : ${LIMITES.images} au plus.` };
      const images: ImagePdf[] = [];
      for (const [i, im] of v.images.entries()) {
        const r = validerImage(im, `${nom}.images[${i}]`);
        if (!r.ok) return r;
        images.push(r.valeur);
      }
      p.images = images;
    }
  }
  if ("surfaces" in v) {
    if (v.surfaces === null) p.surfaces = [];
    else {
      if (!Array.isArray(v.surfaces) || v.surfaces.length > LIMITES.surfaces) return { ok: false, erreur: `${nom}.surfaces : [{ piece, pi2 }] (${LIMITES.surfaces} au plus).` };
      const surfaces: SurfacePdf[] = [];
      for (const [i, s] of v.surfaces.entries()) {
        if (!estObjet(s)) return { ok: false, erreur: `${nom}.surfaces[${i}] : { piece, pi2 } attendu.` };
        const t = texte(s.piece, `${nom}.surfaces[${i}].piece`, LIMITES.titre);
        if (!t.ok) return t;
        if (!t.valeur || !(typeof s.pi2 === "number" && s.pi2 > 0 && s.pi2 < 100_000)) return { ok: false, erreur: `${nom}.surfaces[${i}] : pièce et pi² (> 0) obligatoires.` };
        surfaces.push({ piece: t.valeur, pi2: r2(s.pi2) });
      }
      p.surfaces = surfaces;
    }
  }
  return { ok: true, valeur: p };
}

/** Patch de la soumission : champs présents seulement ; null = effacer. */
export function validerSoumission(v: unknown): Ok<Partial<Record<keyof ContenuSoumission, unknown>>> {
  if (!estObjet(v)) return { ok: false, erreur: "soumission : objet attendu." };
  const inconnu = Object.keys(v).find((k) => !CHAMPS_SOUMISSION.has(k));
  if (inconnu) return { ok: false, erreur: `soumission : champ « ${inconnu} » inconnu (permis : ${[...CHAMPS_SOUMISSION].join(", ")}).` };
  const p: Partial<Record<keyof ContenuSoumission, unknown>> = {};
  for (const k of ["titre", "sousTitre", "rabaisNote"] as const) if (k in v) {
    const t = texte(v[k], `soumission.${k}`, LIMITES.titre);
    if (!t.ok) return t;
    p[k] = t.valeur;
  }
  for (const k of ["introCouverture", "introEtapes"] as const) if (k in v) {
    const t = texte(v[k], `soumission.${k}`);
    if (!t.ok) return t;
    p[k] = t.valeur;
  }
  if ("etapes" in v) {
    if (v.etapes === null) p.etapes = [];
    else {
      if (!Array.isArray(v.etapes) || v.etapes.length !== 3) return { ok: false, erreur: "soumission.etapes : exactement 3 cartes [{ titre, texte }] (ou null pour le texte généré)." };
      const etapes: { titre: string; texte: string }[] = [];
      for (const [i, e] of v.etapes.entries()) {
        const t = estObjet(e) ? texte(e.titre, `soumission.etapes[${i}].titre`, 60) : null;
        const x = estObjet(e) ? texte(e.texte, `soumission.etapes[${i}].texte`, 300) : null;
        if (!t?.ok || !x?.ok || !t.valeur || !x.valeur) return { ok: false, erreur: `soumission.etapes[${i}] : { titre (60), texte (300) } obligatoires.` };
        etapes.push({ titre: t.valeur, texte: x.valeur });
      }
      p.etapes = etapes;
    }
  }
  if ("photosAvant" in v) {
    if (v.photosAvant === null) p.photosAvant = [];
    else {
      if (!Array.isArray(v.photosAvant) || v.photosAvant.length > LIMITES.photos) return { ok: false, erreur: `soumission.photosAvant : ${LIMITES.photos} photos au plus [{ source: "fichier", ref, legende }].` };
      const photos: ImagePdf[] = [];
      for (const [i, im] of v.photosAvant.entries()) {
        const r = validerImage(im, `soumission.photosAvant[${i}]`);
        if (!r.ok) return r;
        photos.push(r.valeur);
      }
      p.photosAvant = photos;
    }
  }
  if ("imageCouverture" in v) {
    if (v.imageCouverture === null) p.imageCouverture = null;
    else {
      const r = validerImage(v.imageCouverture, "soumission.imageCouverture");
      if (!r.ok) return r;
      p.imageCouverture = r.valeur;
    }
  }
  if ("rabaisEnsemble" in v) {
    if (v.rabaisEnsemble !== null && !(typeof v.rabaisEnsemble === "number" && v.rabaisEnsemble >= 0 && v.rabaisEnsemble < 10_000_000)) return { ok: false, erreur: "soumission.rabaisEnsemble : montant AVANT taxes (> 0), ou null pour l'enlever." };
    p.rabaisEnsemble = v.rabaisEnsemble === null || v.rabaisEnsemble === 0 ? null : r2(v.rabaisEnsemble as number);
  }
  for (const k of ["lireCesPrix", "nonInclus", "conditionsExtra"] as const) if (k in v) {
    const l = listeTextes(v[k], `soumission.${k}`);
    if (!l.ok) return l;
    p[k] = l.valeur;
  }
  return { ok: true, valeur: p };
}

/** Applique un patch : `null` ou liste vide efface le champ, le reste remplace. */
function appliquer<T extends object>(ancien: T | null | undefined, patch: Partial<Record<keyof T, unknown>>): T {
  const r: Record<string, unknown> = { ...(ancien ?? {}) };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined || (Array.isArray(v) && !v.length)) delete r[k];
    else r[k] = v;
  }
  return r as T;
}

export const appliquerSoumission = (a: ContenuSoumission | null | undefined, p: Partial<Record<keyof ContenuSoumission, unknown>>) => appliquer<ContenuSoumission>(a, p);
export const appliquerOption = (a: ContenuOption | null | undefined, p: Partial<Record<keyof ContenuOption, unknown>>) => appliquer<ContenuOption>(a, p);

/** Contenu vide (rien à imprimer de plus) ? */
export function contenuVide(c: ContenuPdf | null | undefined): boolean {
  return !c || ((!c.soumission || !Object.keys(c.soumission).length) && (!c.options || !Object.values(c.options).some((o) => o && Object.keys(o).length)));
}

/** Lecture tolérante d'un JSON de la base (Estimate.contenuPdf, aiDraft.draft.contenu…). */
export function lireContenu(v: unknown): ContenuPdf | null {
  if (!estObjet(v)) return null;
  const soumission = estObjet(v.soumission) ? (v.soumission as ContenuSoumission) : undefined;
  const options = estObjet(v.options) ? Object.fromEntries(Object.entries(v.options).filter(([k, o]) => /^\d+$/.test(k) && estObjet(o))) as Record<string, ContenuOption> : undefined;
  const c: ContenuPdf = { ...(soumission ? { soumission } : {}), ...(options && Object.keys(options).length ? { options } : {}) };
  return contenuVide(c) ? null : c;
}

// ── Parties, ajouts, rôles ───────────────────────────────────────────────────────────────────────────────────────

interface OptionBrouillon {
  numero: number;
  ht: number;
  role?: RoleOptionDevis | null;
  groupe?: string | null;
  requiert?: number[] | null;
  parDefaut?: boolean | null;
}

/** Numéros des ajouts (options avec `parent`). */
export function numerosAjouts(c: ContenuPdf | null | undefined): Set<number> {
  return new Set(Object.entries(c?.options ?? {}).filter(([, o]) => o?.parent != null).map(([k]) => Number(k)));
}

/** Parties = options du brouillon sans `parent`, dans l'ordre. */
export function numerosParties(options: { numero: number }[], c: ContenuPdf | null | undefined): number[] {
  const ajouts = numerosAjouts(c);
  return options.map((o) => o.numero).filter((n) => !ajouts.has(n));
}

/**
 * Rôles des options d'après le contenu : un ajout (parent) devient AJOUT qui requiert sa partie ; un rôle explicite
 * l'emporte ; `parDefaut` du contenu remplace celui en vigueur. Options sans contenu : inchangées. Rend une COPIE.
 */
export function rolesDepuisContenu<T extends OptionBrouillon>(options: T[], c: ContenuPdf | null | undefined): T[] {
  if (!c?.options) return options;
  return options.map((o) => {
    const x = c.options![String(o.numero)];
    if (!x) return o;
    const n: T = { ...o };
    if (x.parent != null) Object.assign(n, { role: "AJOUT", groupe: null, requiert: [x.parent] });
    else if (x.role) Object.assign(n, { role: x.role, groupe: x.role === "CHOIX" ? (x.groupe ?? o.groupe ?? "choix") : null, requiert: x.role === "AJOUT" ? (o.role === "AJOUT" ? o.requiert ?? [] : []) : [] });
    if (typeof x.parDefaut === "boolean") n.parDefaut = x.parDefaut;
    return n;
  });
}

/** Rabais « ensemble » applicable : montant avant taxes et parties qui doivent toutes être retenues. */
export interface RabaisEnsemble {
  ht: number;
  parties: number[];
}

export function rabaisDuContenu(options: { numero: number }[], c: ContenuPdf | null | undefined): RabaisEnsemble | null {
  const ht = c?.soumission?.rabaisEnsemble;
  if (typeof ht !== "number" || !(ht > 0)) return null;
  const parties = numerosParties(options, c);
  return parties.length >= 2 ? { ht: r2(ht), parties } : null;
}

/**
 * Erreur bloquante du contenu pour CE brouillon (génération, régénération, enregistrement) ; null = correct.
 * Règles : parent = une autre option existante, qui n'est pas elle-même un ajout ; rabais = au moins deux parties,
 * aucune partie au choix exclusif (CHOIX), inférieur à leur somme, jamais avec un forfait.
 */
export function erreurContenu(d: { options: OptionBrouillon[]; forfait?: unknown; contenu?: ContenuPdf | null }): string | null {
  const c = d.contenu;
  if (!c) return null;
  const numeros = new Set(d.options.map((o) => o.numero));
  const ajouts = numerosAjouts(c);
  for (const [k, o] of Object.entries(c.options ?? {})) {
    const n = Number(k);
    if (!numeros.has(n)) return `Contenu du PDF : l'option ${n} n'existe pas dans la soumission.`;
    if (o?.parent == null) continue;
    if (o.parent === n) return `Option ${n} : elle ne peut pas être son propre parent.`;
    if (!numeros.has(o.parent)) return `Option ${n} : la partie ${o.parent} n'existe pas.`;
    if (ajouts.has(o.parent)) return `Option ${n} : son parent (${o.parent}) est lui-même un ajout ; rattachez-la à une partie.`;
  }
  const rabais = c.soumission?.rabaisEnsemble;
  if (typeof rabais === "number" && rabais > 0) {
    if (d.forfait) return "Une soumission ne peut pas avoir à la fois un forfait et un rabais « si on fait tout » : enlevez le forfait (ancien modèle) ou le rabaisEnsemble.";
    const avecRoles = rolesDepuisContenu(d.options, c);
    const parties = numerosParties(d.options, c);
    if (parties.length < 2) return "rabaisEnsemble : il faut au moins deux parties (options sans parent).";
    const auChoix = avecRoles.filter((o) => parties.includes(o.numero) && o.role === "CHOIX");
    if (auChoix.length) return `rabaisEnsemble : impossible avec des parties au choix exclusif (option ${auChoix.map((o) => o.numero).join(", ")}) — le client ne peut pas toutes les prendre.`;
    const somme = d.options.filter((o) => parties.includes(o.numero)).reduce((s, o) => s + o.ht, 0);
    if (rabais >= somme) return `rabaisEnsemble (${rabais} $) : doit être plus petit que la somme des parties (${r2(somme)} $ avant taxes).`;
  }
  return null;
}

// ── Suivre le contenu partout ────────────────────────────────────────────────────────────────────────────────────

/** Contenu d'une estimation (niveau soumission + options) au format du brouillon. */
export function contenuDeLEstimation(e: { contenuPdf?: unknown; options: { numero: number; contenuPdf?: unknown }[] }): ContenuPdf | null {
  const soumission = lireContenu({ soumission: e.contenuPdf })?.soumission;
  const options: Record<string, ContenuOption> = {};
  for (const o of e.options) {
    const x = lireContenu({ options: { [String(o.numero)]: o.contenuPdf } })?.options?.[String(o.numero)];
    if (x) options[String(o.numero)] = x;
  }
  return lireContenu({ soumission, options });
}

/**
 * Contenu du brouillon REFAIT depuis l'estimation : celui de l'estimation s'il existe ; sinon celui du brouillon
 * précédent (contenu saisi avant que la soumission soit rattachée, ou estimation sans contenu), limité aux options
 * encore présentes. Les rôles posés sur le brouillon précédent (devis.optionsConfigurer) sont gardés de la même façon.
 */
export function contenuApresRegeneration<T extends OptionBrouillon>(
  nouveau: { options: T[] },
  deLEstimation: ContenuPdf | null,
  ancien: { options?: OptionBrouillon[]; contenu?: ContenuPdf | null } | null,
): { contenu: ContenuPdf | null; options: T[] } {
  const presents = new Set(nouveau.options.map((o) => String(o.numero)));
  const source = deLEstimation ?? lireContenu(ancien?.contenu ?? null);
  const contenu = source ? lireContenu({ ...source, options: Object.fromEntries(Object.entries(source.options ?? {}).filter(([k]) => presents.has(k))) }) : null;
  // Rôles du brouillon précédent (même numéro), quand le brouillon refait n'en a pas.
  const rolesAnciens = new Map((ancien?.options ?? []).filter((o) => o.role).map((o) => [o.numero, o]));
  const options = nouveau.options.map((o) => {
    const a = rolesAnciens.get(o.numero);
    return !o.role && a ? { ...o, role: a.role, groupe: a.groupe ?? null, requiert: a.requiert ?? [], parDefaut: !!a.parDefaut } : o;
  });
  return { contenu, options: rolesDepuisContenu(options, contenu) };
}

/** Copie pour une nouvelle version / un double de l'estimation (JSON indépendant). */
export function contenuPourCopie(v: unknown): unknown {
  return v == null ? undefined : structuredClone(v);
}

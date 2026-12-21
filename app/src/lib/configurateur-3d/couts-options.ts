/**
 * Coûts des options en direct (G4 du plan « la suite ») — code PUR, pour l'ÉQUIPE seulement : JAMAIS sur la page client,
 * dans un texto ni dans un courriel. Les prix arrivent dans `liens` (produit du catalogue relié à chaque fini, prix
 * interne dans l'unité du matériau : serveur/chantier.ts → liensAchat), seulement sur la page de l'éditeur et par le MCP.
 *
 * Coût d'une sélection = somme, ligne par ligne du métré, de la quantité à commander (pertes comprises, convertie dans
 * l'unité du matériau comme la liste d'achat) × le prix du produit relié. Écart d'une option = coût de la sélection
 * courante avec CETTE valeur − coût de la sélection courante avec la valeur PAR DÉFAUT de la scène pour le même choix
 * (le reste ne bouge pas). « prix inconnu » dès qu'une ligne qui change n'a pas de prix (fini sans produit relié,
 * produit sans prix, conversion d'unité impossible n'empêche pas le calcul : la quantité est alors celle du métré).
 */

import type { FiniCatalogueEntree } from "./materials/catalogue";
import { FAMILLE_DU_ROLE } from "./materials/catalogue";
import { calculerMetre, type Pertes } from "./metre";
import { achatsPrevus3d, type LienAchat } from "./chantier-3d";
import { mursClient, rolesClient, stylesClient, zonesClient } from "./scene/client";
import { choixParDefaut, completerChoix, type Choix, type ConfigScene, type RoleFini } from "./scene/schema";
import type { CleStyle } from "./scene/styles";

/** Produit relié à chaque fini : « famille/clé » → lien (null = aucun produit). */
export type LiensPrix = Record<string, LienAchat | null>;

export interface CoutLigne {
  /** Clé de la ligne du métré (dosseret, armoires:bas, peinture:murs:…). */
  cle: string;
  description: string;
  quantite: number;
  unite: string;
  /** Prix unitaire interne (null = inconnu). */
  prix: number | null;
  /** Quantité × prix, arrondi au cent (null = prix inconnu). */
  cout: number | null;
  /** Repère de comparaison : même produit et même quantité = même coût. */
  signature: string;
}

export interface CoutSelection {
  /** Somme des lignes dont le prix est connu. */
  total: number;
  lignes: CoutLigne[];
  /** Lignes sans prix (description). */
  inconnues: string[];
  /** Métré impossible (scène invalide pour ces choix). */
  erreur?: string;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

const familleDuRole = (scene: ConfigScene) => (role: string) =>
  scene.finis[role as RoleFini]?.catalogue ?? FAMILLE_DU_ROLE[role as RoleFini] ?? null;

/** Coût estimé d'une sélection (choix complétés par les défauts de la scène). */
export function coutSelection(scene: ConfigScene, choix: Partial<Choix> | null | undefined, catalogue: FiniCatalogueEntree[], pertes: Partial<Pertes> | null | undefined, liens: LiensPrix): CoutSelection {
  let metre;
  try {
    metre = calculerMetre(scene, choix, catalogue, pertes);
  } catch (e) {
    return { total: 0, lignes: [], inconnues: [], erreur: (e as Error).message };
  }
  const prevus = achatsPrevus3d(metre, new Map(Object.entries(liens)), familleDuRole(scene), 0);
  const lignes: CoutLigne[] = prevus.map((p) => {
    const prix = !p.aPreciser && p.prixUnitaireEstime != null && Number.isFinite(p.prixUnitaireEstime) ? p.prixUnitaireEstime : null;
    return {
      cle: p.sourceRef.replace(/^3d:/, ""), description: p.description, quantite: p.quantite, unite: p.unite, prix,
      cout: prix == null ? null : r2(p.quantite * prix),
      signature: `${p.materialId ?? p.description}|${p.quantite}|${p.unite}|${prix ?? "?"}`,
    };
  });
  return { total: r2(lignes.reduce((s, l) => s + (l.cout ?? 0), 0)), lignes, inconnues: lignes.filter((l) => l.cout == null).map((l) => l.description) };
}

/**
 * Écart de coût de `b` par rapport à `a` (b − a), ligne par ligne. null = une ligne qui change n'a pas de prix (ou un
 * des deux métrés est impossible).
 */
export function ecartEntre(a: CoutSelection, b: CoutSelection): number | null {
  if (a.erreur || b.erreur) return null;
  const ia = new Map(a.lignes.map((l) => [l.cle, l]));
  const ib = new Map(b.lignes.map((l) => [l.cle, l]));
  let d = 0;
  for (const cle of new Set([...ia.keys(), ...ib.keys()])) {
    const la = ia.get(cle), lb = ib.get(cle);
    if (la && lb && la.signature === lb.signature) continue;
    if ((la && la.cout == null) || (lb && lb.cout == null)) return null;
    d += (lb?.cout ?? 0) - (la?.cout ?? 0);
  }
  return r2(d);
}

/** Un choix offert dans l'éditeur : variante d'une zone, fini d'un rôle, valeur d'un style, couleur d'un mur. */
export type CibleOption =
  | { genre: "variante"; cle: string; valeur: string }
  | { genre: "fini"; cle: RoleFini; valeur: string }
  | { genre: "style"; cle: CleStyle; valeur: string }
  | { genre: "mur"; cle: string; valeur: string };

/** Clé d'un écart : « fini:comptoir:quartz-blanc ». */
export const cleCible = (c: { genre: string; cle: string; valeur: string }) => `${c.genre}:${c.cle}:${c.valeur}`;
const cleCase = (c: { genre: string; cle: string }) => `${c.genre}:${c.cle}`;

/** La sélection avec une valeur posée sur un choix. */
export function avecValeur(choix: Choix, c: Omit<CibleOption, "valeur"> & { valeur: string | undefined }): Choix {
  const out: Choix = { variantes: { ...choix.variantes }, finis: { ...choix.finis }, murs: { ...(choix.murs ?? {}) }, styles: { ...(choix.styles ?? {}) } };
  if (c.valeur === undefined) {
    if (c.genre === "mur") delete out.murs![c.cle];
    return out;
  }
  if (c.genre === "variante") out.variantes[c.cle] = c.valeur;
  else if (c.genre === "fini") out.finis[c.cle as RoleFini] = c.valeur;
  else if (c.genre === "style") out.styles![c.cle as CleStyle] = c.valeur;
  else out.murs![c.cle] = c.valeur;
  return out;
}

/** Valeur par défaut d'un choix dans la scène (mur : sa couleur de départ ; undefined = aucune). */
export function valeurParDefaut(scene: ConfigScene, catalogue: FiniCatalogueEntree[], c: Omit<CibleOption, "valeur">): string | undefined {
  const d = choixParDefaut(scene);
  if (c.genre === "variante") return d.variantes[c.cle];
  if (c.genre === "fini") return d.finis[c.cle as RoleFini];
  if (c.genre === "style") return d.styles?.[c.cle as CleStyle];
  return mursClient(scene, catalogue).find((m) => m.id === c.cle)?.defaut;
}

/** Tous les choix montrés dans le panneau des options (zones, finis, styles, murs). */
export function ciblesOffertes(scene: ConfigScene, catalogue: FiniCatalogueEntree[]): CibleOption[] {
  const out: CibleOption[] = [];
  for (const z of zonesClient(scene)) for (const v of z.variantes ?? []) out.push({ genre: "variante", cle: z.id, valeur: v.id });
  for (const r of rolesClient(scene, catalogue)) for (const f of r.finis) out.push({ genre: "fini", cle: r.role, valeur: f.cle });
  for (const st of stylesClient(scene)) for (const v of st.valeurs) out.push({ genre: "style", cle: st.cle, valeur: v.cle });
  for (const m of mursClient(scene, catalogue)) for (const f of m.finis) out.push({ genre: "mur", cle: m.id, valeur: f.cle });
  return out;
}

export interface CoutsOptions {
  /** Coût estimé de la sélection courante. */
  selection: CoutSelection;
  /** Écart de la sélection courante par rapport aux choix par défaut de la scène (null = prix inconnu). */
  ecartSelection: number | null;
  /** Écart de chaque option par rapport au défaut de SON choix, le reste de la sélection inchangé. */
  ecarts: Record<string, number | null>;
}

/**
 * Coûts de toutes les options offertes pour la sélection courante. Un métré par valeur (plus un par choix pour sa
 * valeur par défaut) ; `cibles` restreint le calcul (MCP : un seul rôle, par exemple).
 */
export function coutsOptions(scene: ConfigScene, choixPartiel: Partial<Choix> | null | undefined, catalogue: FiniCatalogueEntree[], pertes: Partial<Pertes> | null | undefined, liens: LiensPrix, cibles?: CibleOption[]): CoutsOptions {
  const choix = completerChoix(scene, choixPartiel);
  const cout = (c: Choix) => coutSelection(scene, c, catalogue, pertes, liens);
  const selection = cout(choix);
  const ecartSelection = ecartEntre(cout(choixParDefaut(scene)), selection);
  const bases = new Map<string, CoutSelection>();
  const courant = new Map<string, CoutSelection>();
  const ecarts: Record<string, number | null> = {};
  for (const c of cibles ?? ciblesOffertes(scene, catalogue)) {
    const k = cleCase(c);
    let base = bases.get(k);
    if (!base) { base = cout(avecValeur(choix, { ...c, valeur: valeurParDefaut(scene, catalogue, c) })); bases.set(k, base); }
    const avec = avecValeur(choix, c);
    const sig = JSON.stringify(avec);
    let ce = courant.get(sig);
    if (!ce) { ce = cout(avec); courant.set(sig, ce); }
    ecarts[cleCible(c)] = ecartEntre(base, ce);
  }
  return { selection, ecartSelection, ecarts };
}

const fmt = (n: number) => Math.round(Math.abs(n)).toLocaleString("fr-CA").replace(/\u202f|\u00a0/g, " ");

/** « + 1 240 $ coût », « − 300 $ coût », « même coût », « prix inconnu ». */
export function texteEcartCout(n: number | null | undefined): string {
  if (n == null) return "prix inconnu";
  if (Math.abs(n) < 0.5) return "même coût";
  return `${n > 0 ? "+" : "−"} ${fmt(n)} $ coût`;
}

/** « 12 340 $ » */
export const texteMontant = (n: number) => `${fmt(n)} $`;

/**
 * Image de marque résolue (module 13 §7) — module PUR. Le BrandKit d'une organisation (ou son absence) devient une
 * `Marque` : couleurs validées, texte sur primaire (R20), couleur des liens, polices, ton et signature, logos, et les
 * palettes des gabarits (PDF, courriels, pages publiques).
 *
 * Exemple (organisation opératrice) : son BrandKit porte ses valeurs ACTUELLES (migration 20261117120000_brand_kit,
 * `BRANDKIT_OPERATEUR` ci-dessous) ; les palettes dérivées de ces valeurs (+ `nuances`, teintes historiques imposées)
 * redonnent EXACTEMENT les constantes d'avant (test marque.test.ts). Logos de Exemple : fichiers livrés avec le code
 * (`logosIntegres`) tant qu'aucun logo n'est déposé.
 */
import { assombrir, diagnostiquerContraste, eclaircir, melanger, normaliserHex, texteSur, variantePourTexte } from "./couleurs";

/** Champs du BrandKit lus par la résolution (sous-ensemble du modèle Prisma). */
export interface DonneesBrandKit {
  couleurPrimaire: string;
  couleurSecondaire: string | null;
  couleurAccent: string | null;
  couleurTexteSurPrimaire: string;
  policeTitres: string | null;
  policeTexte: string | null;
  rayonBordure: string | null;
  tonCommunication: string | null;
  signatureCourriel: string | null;
  logoDocumentId: string | null;
  logoSombreDocumentId: string | null;
  iconeDocumentId: string | null;
  nuances: unknown;
}

export interface Marque {
  /** Organisation de la marque (null : inconnue — tests, identité construite à la main). */
  organisationId: string | null;
  /** Organisation opératrice (Exemple) : thème de l'app = globals.css, logos intégrés. */
  operatrice: boolean;
  primaire: string;
  secondaire: string;
  accent: string;
  texteSurPrimaire: string;
  /** Liens et texte coloré sur fond blanc (primaire, ou variante assombrie — R20). */
  lien: string;
  policeTitres: string | null;
  policeTexte: string | null;
  rayon: string | null;
  /** Consigne de ton pour l'IA (null : aucune consigne ajoutée — Exemple, prompts inchangés). */
  ton: string | null;
  /** Signature des communications (null : celle des paramètres de l'entreprise). */
  signature: string | null;
  logos: { principal: string | null; sombre: string | null; icone: string | null };
  /** Opératrice sans logo déposé : logos de Exemple livrés avec le code (PDF, page de signature). */
  logosIntegres: boolean;
  nuances: Record<string, string>;
}

/** Couleur de la plateforme quand une organisation n'a ni BrandKit ni couleur dans ses paramètres. */
export const COULEUR_PLATEFORME = "#334155";

/**
 * Valeurs ACTUELLES de Exemple (insérées par la migration 20261117120000_brand_kit — même contenu, test de la
 * migration). `tonCommunication` null : les consignes de Exemple sont déjà dans les prompts, rien n'y est ajouté.
 */
export const BRANDKIT_OPERATEUR = {
  couleurPrimaire: "#d04c6c",
  couleurSecondaire: "#b23a58",
  couleurAccent: "#e0346f",
  couleurTexteSurPrimaire: "#ffffff",
  policeTitres: "Montserrat",
  policeTexte: "Outfit",
  rayonBordure: "0.75rem",
  tonCommunication: null,
  signatureCourriel: "Exemple",
  logoDocumentId: null,
  logoSombreDocumentId: null,
  iconeDocumentId: null,
  nuances: {
    lavis: "#f8edf0",
    "infolettre.clair": "#f294aa",
    "infolettre.vif": "#fc4167",
    "documents.accent": "#db2777",
    "dossier.rose": "#E91E63",
    "dossier.fonce": "#BE185D",
    "dossier.profond": "#9B1B3F",
    "dossier.pale": "#FCE4EC",
    "dossier.tresPale": "#FDF2F5",
    "dossier.filet": "#E5D4DB",
  },
} satisfies DonneesBrandKit;

/** Clés de `nuances` reconnues (les autres sont ignorées). */
export const CLES_NUANCES = Object.keys(BRANDKIT_OPERATEUR.nuances);

function lireNuances(v: unknown): Record<string, string> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const r: Record<string, string> = {};
  for (const [k, c] of Object.entries(v as Record<string, unknown>)) {
    if (CLES_NUANCES.includes(k) && typeof c === "string" && normaliserHex(c)) r[k] = c;
  }
  return r;
}

const RAYON = /^(0|\d{1,2}(\.\d{1,3})?(rem|px))$/;

/**
 * BrandKit (ou null) → Marque. Sans BrandKit : couleur des paramètres de l'entreprise (ou de la plateforme), aucun
 * logo, aucune police imposée.
 */
export function marqueDepuis(
  kit: DonneesBrandKit | null,
  opts: { operatrice: boolean; couleurParametres?: string | null; organisationId?: string | null },
): Marque {
  const primaire = normaliserHex(kit?.couleurPrimaire) ?? normaliserHex(opts.couleurParametres) ?? COULEUR_PLATEFORME;
  const secondaire = normaliserHex(kit?.couleurSecondaire) ?? assombrir(primaire, 0.15);
  const accent = normaliserHex(kit?.couleurAccent) ?? primaire;
  const texteSurPrimaire = normaliserHex(kit?.couleurTexteSurPrimaire) ?? texteSur(primaire);
  const logos = { principal: kit?.logoDocumentId ?? null, sombre: kit?.logoSombreDocumentId ?? null, icone: kit?.iconeDocumentId ?? null };
  return {
    organisationId: opts.organisationId ?? null,
    operatrice: opts.operatrice,
    primaire,
    secondaire,
    accent,
    texteSurPrimaire,
    lien: diagnostiquerContraste(primaire).lien,
    policeTitres: kit?.policeTitres ?? null,
    policeTexte: kit?.policeTexte ?? null,
    rayon: kit?.rayonBordure && RAYON.test(kit.rayonBordure) ? kit.rayonBordure : null,
    ton: kit?.tonCommunication?.trim() || null,
    signature: kit?.signatureCourriel?.trim() || null,
    logos,
    logosIntegres: opts.operatrice && !logos.principal,
    nuances: lireNuances(kit?.nuances),
  };
}

/** Fichiers publics de la marque (route /api/marque/[org]/[fichier]). */
export type FichierPublicMarque = "logo" | "logo-sombre" | "icone";
/** Chemin public d'un logo déposé (`?v=` : un nouveau dépôt contourne les caches), ou null. */
export function cheminFichierMarque(m: Marque, f: FichierPublicMarque): string | null {
  const doc = f === "logo" ? m.logos.principal : f === "logo-sombre" ? m.logos.sombre : m.logos.icone;
  return doc && m.organisationId ? `/api/marque/${m.organisationId}/${f}?v=${doc}` : null;
}

/**
 * Consigne de ton ajoutée aux prompts des textes destinés aux clients (module 13 R21). Aucun ton (Exemple) : chaîne vide,
 * prompt inchangé.
 */
export const consigneTon = (m: Pick<Marque, "ton"> | null | undefined): string =>
  m?.ton ? `\n\nTon de l'entreprise, à respecter dans tout texte destiné aux clients : ${m.ton.replace(/\s+/g, " ").slice(0, 600)}` : "";

// ─── Palettes des gabarits ──────────────────────────────────────────────────────────────────────

/** Soumission (PDF, DOCX, courriel d'envoi). Exemple : #d04c6c / #b23a58 / #fbeef1 (identique à avant). */
export function paletteSoumission(m: Marque) {
  return {
    /** Bandeau, filet de l'encadré, bordure du forfait */
    rose: m.primaire,
    /** Titres de section, libellé FORFAIT, économie */
    roseFonce: variantePourTexte(m.secondaire),
    /** Fond de l'encadré et de la rangée du forfait (primaire à 9,5 %) */
    rosePale: eclaircir(m.primaire, 0.905),
    /** Encre : texte courant, prix */
    encre: "#1f1c24",
    /** Libellés, petits textes gris, pied de page */
    gris: "#5a5563",
    /** Filets */
    filet: "#e3dee6",
  };
}
export type PaletteSoumission = ReturnType<typeof paletteSoumission>;

/** Infolettre. Exemple : rose #d04c6c, deep #b23a58, wash #f8edf0, bright #f294aa, vif #fc4167. */
export function paletteInfolettre(m: Marque) {
  const deep = variantePourTexte(m.secondaire);
  return {
    rose: m.primaire,
    deep,
    texteSurDeep: texteSur(deep),
    wash: m.nuances.lavis ?? eclaircir(m.primaire, 0.9),
    bright: m.nuances["infolettre.clair"] ?? eclaircir(m.primaire, 0.4),
    vif: m.nuances["infolettre.vif"] ?? m.primaire,
  };
}

/** Lavis des pages publiques (bandeau de titre de la page de signature). Exemple : #f8edf0. */
export const lavis = (m: Marque) => m.nuances.lavis ?? eclaircir(m.primaire, 0.9);

/** Couleur d'accent des PDF simples (facture, devis simple). Exemple : #db2777. */
export const accentDocuments = (m: Marque) => m.nuances["documents.accent"] ?? variantePourTexte(m.primaire);

/** Dossier de plans et grilles (lib/pdf/identite-operatrice.ts). Exemple : palette d'origine. */
export function paletteDossier(m: Marque) {
  const n = m.nuances;
  const fonce = n["dossier.fonce"] ?? variantePourTexte(m.secondaire);
  return {
    rose: n["dossier.rose"] ?? m.primaire,
    roseDark: fonce,
    roseDeep: n["dossier.profond"] ?? assombrir(fonce, 0.2),
    lightPink: n["dossier.pale"] ?? eclaircir(m.primaire, 0.88),
    blushPink: n["dossier.tresPale"] ?? eclaircir(m.primaire, 0.94),
    cream: "#FDF6EF",
    charcoal: "#2B2B2B",
    graySoft: "#6B6B6B",
    grayLine: n["dossier.filet"] ?? melanger("#e5e5e5", m.primaire, 0.08),
  };
}

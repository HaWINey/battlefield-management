/**
 * Types de travaux d'un lead : règles PURES (plan 18 « Porte-à-porte », section 5 et ticket T1.6).
 *
 * Module sans accès à la base ni à l'IA : importable par les composants client, le script de reclassement et les tests.
 * La partie serveur (semis, classement d'un lead, IA) est dans `categorie.ts`.
 *
 * Couleurs : hex lisibles sur fond clair ET foncé (la pastille éclaircit le texte en mode sombre) ; un pictogramme lucide
 * double toujours la couleur (daltonisme). Rien de rose : ce ne sont pas des couleurs de marque.
 */

export interface CategorieDepart {
  code: string;
  libelle: string;
  /** Couleur #rrggbb. */
  couleur: string;
  /** Nom de pictogramme lucide (voir ICONES_TYPES). */
  icone: string;
  ordre: number;
  /** Minuscules, sans accents (normalisés par `normaliser`). */
  motsCles: string[];
}

/** Pictogrammes permis dans le réglage des types (le composant client les traduit en icônes lucide). */
export const ICONES_TYPES = [
  "shovel", "trees", "cooking-pot", "chef-hat", "bath", "shower-head", "paint-roller", "sofa", "hammer", "wrench", "house", "tag",
] as const;
export type IconeType = (typeof ICONES_TYPES)[number];

export const CATEGORIES_DEPART: CategorieDepart[] = [
  {
    code: "TERRASSEMENT",
    libelle: "Terrassement",
    couleur: "#15803d",
    icone: "shovel",
    ordre: 1,
    // Comprend l'aménagement paysager, le pavé et le muret, le PAVAGE et l'asphalte, l'excavation, le drain, le gazon et
    // l'aménagement de piscine (décision M3 de l'admin).
    motsCles: [
      "terrassement", "amenagement paysager", "amenagement exterieur", "paysagement", "paysagiste", "paysager",
      "pave", "pave uni", "uni pierre", "unipierre", "interlock", "polymere", "bordure", "margelle",
      "asphalte", "asphalt", "pavage", "entree", "entree de garage", "driveway", "stationnement", "allee",
      "muret", "mur de soutenement", "couronnement", "remise a niveau", "redressement", "nivellement", "remblai",
      "excavation", "excaver", "drain", "drain francais", "drainage",
      "gazon", "tourbe", "pelouse", "cour", "cour arriere", "haie", "arbre", "plate bande", "boite a fleurs", "jardin",
      "piscine", "patio", "terrasse", "perron", "deck", "cloture", "marches avant", "marches exterieures", "escalier exterieur",
      "roche", "pierre naturelle",
    ],
  },
  {
    code: "CUISINE",
    libelle: "Cuisine",
    couleur: "#1d4ed8",
    icone: "cooking-pot",
    ordre: 2,
    motsCles: ["cuisine", "armoire", "armoires de cuisine", "comptoir", "ilot", "dosseret", "garde manger", "refacing", "hotte", "cuisiniere", "kitchen"],
  },
  {
    code: "SALLE_DE_BAIN",
    libelle: "Salle de bain",
    couleur: "#0e7490",
    icone: "bath",
    ordre: 3,
    motsCles: ["salle de bain", "salle d eau", "sdb", "bain", "baignoire", "douche", "mur de douche", "vanite", "toilette", "lavabo", "bathroom"],
  },
  {
    code: "AUTRE_INTERIEUR",
    libelle: "Autre intérieur",
    couleur: "#6d28d9",
    icone: "paint-roller",
    ordre: 4,
    motsCles: [
      "sous sol", "plancher", "plancher flottant", "bois franc", "peinture", "peinturer", "repeindre", "repeinturer",
      "gypse", "platre", "plafond", "moulure", "salon", "chambre", "piece de vie", "pieces de vie", "plusieurs pieces",
      "renovation interieure", "renovations interieures", "isolation", "insonorisation", "escalier interieur",
      "porte", "porte d entree", "fenetre", "buanderie",
    ],
  },
];

/** Minuscules, sans accents, ponctuation → espaces (« Pavé-uni, l'entrée » → « pave uni l entree »). */
export function normaliser(texte: string): string {
  return texte
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Mots-clés saisis (virgules ou retours de ligne) → liste normalisée, sans doublon. */
export function lireMotsCles(saisie: string | string[]): string[] {
  const brut = Array.isArray(saisie) ? saisie : saisie.split(/[,;\n]/);
  return [...new Set(brut.map(normaliser).filter((m) => m.length >= 2))];
}

export interface CategoriePourRegles {
  code: string;
  motsCles: string[];
}

export interface ScoreTexte {
  /** Code gagnant (null : aucun mot-clé, ou égalité). */
  code: string | null;
  /** Égalité entre au moins deux types : à remettre à l'IA. */
  ambigu: boolean;
  scores: Record<string, number>;
  /** Mots-clés reconnus, par type (journal, rapport du script). */
  trouves: Record<string, string[]>;
}

/**
 * Note chaque type : 1 point par mot-clé présent (une fois, quel que soit le nombre d'occurrences ; pluriel en s/x accepté).
 * Les expressions les plus longues passent d'abord et « consomment » leur texte : « porte d'entrée » ne compte pas aussi
 * « entrée », « salle de bain » ne compte pas aussi « bain ».
 */
export function scorerTexte(texte: string, categories: CategoriePourRegles[]): ScoreTexte {
  // « porte-à-porte » (source des leads PAP) n'est pas une porte à remplacer.
  let t = ` ${normaliser(texte)} `.split(" porte a porte ").join(" ¤ ");
  const scores: Record<string, number> = {};
  const trouves: Record<string, string[]> = {};
  const mots = categories
    .flatMap((c) => c.motsCles.map((m) => ({ code: c.code, mot: normaliser(m) })))
    .filter((m) => m.mot.length >= 2)
    .sort((a, b) => b.mot.length - a.mot.length);
  for (const { code, mot } of mots) {
    let vu = false;
    for (const forme of [mot, `${mot}s`, `${mot}x`]) {
      const motif = ` ${forme} `;
      if (!t.includes(motif)) continue;
      vu = true;
      t = t.split(motif).join(" ¤ ");
    }
    if (!vu) continue;
    scores[code] = (scores[code] ?? 0) + 1;
    (trouves[code] ??= []).push(mot);
  }
  const classement = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [premier, second] = classement;
  if (!premier) return { code: null, ambigu: false, scores, trouves };
  if (second && second[1] === premier[1]) return { code: null, ambigu: true, scores, trouves };
  return { code: premier[0], ambigu: false, scores, trouves };
}

/** Règles de mots-clés → code du type (null : aucun mot-clé ou égalité). */
export function classerTexte(texte: string, categories: CategoriePourRegles[]): string | null {
  return scorerTexte(texte, categories).code;
}

// ─── Choix fait à la main ─────────────────────────────────────────────────────────────────────────────────────────
// Marqué dans Lead.details (JSON) sans changer le schéma : `categorieManuelle: true`. La structuration de la demande
// (lib/leads/structurer.ts) réécrit details : elle garde ce drapeau par `garderMarqueCategorie`.

export const CLE_CATEGORIE_MANUELLE = "categorieManuelle";

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export function estCategorieManuelle(details: unknown): boolean {
  return objet(details)[CLE_CATEGORIE_MANUELLE] === true;
}

/** details avec (ou sans) la marque « choisi à la main ». */
export function avecMarqueCategorie(details: unknown, manuelle: boolean): Record<string, unknown> {
  const d = { ...objet(details) };
  if (manuelle) d[CLE_CATEGORIE_MANUELLE] = true;
  else delete d[CLE_CATEGORIE_MANUELLE];
  return d;
}

/** Nouveaux details (structuration) : reprend la marque des anciens, s'il y en avait une. */
export function garderMarqueCategorie<T extends object | null>(ancien: unknown, nouveau: T): T | Record<string, unknown> {
  if (!estCategorieManuelle(ancien)) return nouveau;
  return avecMarqueCategorie(nouveau, true);
}

/** Code d'un nouveau type saisi dans les réglages (« Toiture & soffites » → « TOITURE_SOFFITES »). */
export function codeDepuisLibelle(libelle: string): string {
  return normaliser(libelle).toUpperCase().replace(/ +/g, "_").slice(0, 40) || "TYPE";
}

export const COULEUR_VALIDE = /^#[0-9a-f]{6}$/i;

// ─── Texte d'un lead à classer ────────────────────────────────────────────────────────────────────────────────────

export interface SourcesTexteLead {
  /** details.typeTravaux (structuré) : la source la plus sûre. */
  typeTravaux?: string | null;
  title?: string | null;
  description?: string | null;
  qualificationData?: unknown;
  /** Lignes des soumissions du lead (« Option 1 — Remise à niveau du pavé… »). */
  lignesSoumission?: string[];
  /** Premiers messages REÇUS du client (jamais les nôtres). */
  messagesRecus?: string[];
}

/** Clés de qualificationData qui décrivent le projet (les coordonnées et adresses sont ignorées). */
const CLE_PROJET = /projet|travaux|service|piece|besoin|categorie|message|details?$|description/i;

/**
 * Titre retenu seulement s'il décrit quelque chose (« Maison neuve — 760 rue… ») : la plupart des titres sont le nom
 * du client, et un nom comme « Julie Tourbe » ne doit pas classer le lead en terrassement.
 */
export function titreDescriptif(titre: string | null | undefined): string | null {
  const t = (titre ?? "").trim();
  if (!t) return null;
  const mots = t.split(/\s+/).length;
  return mots >= 4 || /\d|—|-\s|:/.test(t) ? t : null;
}

/** Texte assemblé pour les règles et l'IA (sans le type structuré, lu à part). Vide = rien à lire. */
export function texteDuLead(s: SourcesTexteLead): string {
  const q = objet(s.qualificationData);
  const deQualif = Object.entries(q)
    .filter(([k, v]) => typeof v === "string" && CLE_PROJET.test(k) && v.trim())
    .map(([, v]) => String(v).slice(0, 400));
  return [titreDescriptif(s.title), s.description?.slice(0, 3000), ...deQualif, ...(s.lignesSoumission ?? []).slice(0, 15), ...(s.messagesRecus ?? []).map((m) => m.slice(0, 600))]
    .filter((x): x is string => !!x && !!x.trim())
    .join("\n")
    .trim();
}

export interface DecisionRegles {
  code: string | null;
  /** Égalité entre types, ou aucun mot-clé alors qu'il y a du texte : l'IA peut trancher. */
  aTrancher: boolean;
  trouves: Record<string, string[]>;
}

/** Règles : le type structuré d'abord (s'il est net), puis tout le texte du lead. */
export function deciderParRegles(s: SourcesTexteLead, categories: CategoriePourRegles[]): DecisionRegles {
  if (s.typeTravaux) {
    const r = scorerTexte(s.typeTravaux, categories);
    if (r.code) return { code: r.code, aTrancher: false, trouves: r.trouves };
  }
  const texte = [s.typeTravaux, texteDuLead(s)].filter(Boolean).join("\n");
  if (!texte.trim()) return { code: null, aTrancher: false, trouves: {} };
  const r = scorerTexte(texte, categories);
  return { code: r.code, aTrancher: !r.code, trouves: r.trouves };
}

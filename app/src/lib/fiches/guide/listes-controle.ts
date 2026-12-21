/**
 * Relevé guidé (lot D) — LISTES DE CONTRÔLE PAR MÉTIER : impossible d'oublier la cote qui force un deuxième
 * déplacement. Module PUR.
 *
 * Chaque point a soit une RÈGLE pure qui lit la fiche et dit s'il est satisfait (et sinon quoi viser), soit
 * aucune règle : il se coche à la main (ce que la fiche ne peut pas savoir, ex. « panneau électrique vu »).
 * Une règle peut aussi répondre « je ne sais pas » (null) : le point redevient à cocher (ex. « pas de
 * retombée » ne se déduit pas d'une absence).
 *
 * `evaluerListe` donne faits / manquants / à cocher, le pourcentage et la PROCHAINE chose à mesurer, avec
 * une cible que l'écran du croquis sait viser (voir `cleCroquis`).
 */
import type { ChampElement } from "../croquis-elements";
import type { ElementSaisie, FicheSaisie, TypeElementPiece, TypePiece } from "../types";

export type Metier = "CUISINE" | "SALLE_DE_BAIN" | "SOUS_SOL" | "GENERIQUE";
export const LIBELLE_METIER: Record<Metier, string> = { CUISINE: "Cuisine", SALLE_DE_BAIN: "Salle de bain", SOUS_SOL: "Sous-sol", GENERIQUE: "Pièce" };

export function metierDePiece(t: TypePiece | string): Metier {
  if (t === "CUISINE") return "CUISINE";
  if (t === "SALLE_DE_BAIN" || t === "SALLE_DE_LAVAGE") return "SALLE_DE_BAIN";
  if (t === "SOUS_SOL") return "SOUS_SOL";
  return "GENERIQUE";
}

/** Ce que l'écran doit viser pour satisfaire un point. */
export type CibleControle =
  | { sorte: "plafond" }
  | { sorte: "plafondbas" }
  | { sorte: "mur"; murRef: string }
  | { sorte: "hauteurMur"; murRef: string }
  | { sorte: "diagonale" }
  | { sorte: "plancher" }
  /** Un élément existant à compléter (et le champ qui manque, s'il est connu). */
  | { sorte: "element"; ref: string; champ?: ChampElement }
  /** Un élément à ajouter (sur un mur à choisir). `nom` = nom proposé. */
  | { sorte: "nouvelElement"; type: TypeElementPiece; nom?: string }
  | { sorte: "photo" };

/**
 * Clé de cible du croquis (tableau-blanc.tsx) quand elle existe : « plafond », « plafondbas », « sol:ecart »,
 * la référence du mur, « hmur:<ref> ». null = la cible s'ouvre autrement (feuille d'élément, mode diagonale).
 */
export function cleCroquis(c: CibleControle): string | null {
  switch (c.sorte) {
    case "plafond": return "plafond";
    case "plafondbas": return "plafondbas";
    case "plancher": return "sol:ecart";
    case "mur": return c.murRef;
    case "hauteurMur": return `hmur:${c.murRef}`;
    default: return null;
  }
}

export interface Evaluation { ok: boolean; detail?: string; cible?: CibleControle }
export interface PointControle {
  id: string;
  libelle: string;
  aide?: string;
  /** Essentiel = l'oublier force un retour chez le client. */
  importance: "essentiel" | "utile";
  /** Règle pure ; absente = à cocher à la main ; null rendu = la fiche ne permet pas de savoir → à cocher. */
  regle?: (f: FicheSaisie) => Evaluation | null;
}

// ── Aides de règles ─────────────────────────────────────────────────────────────────────────────

const mesure = (m: { mm: number | null } | undefined) => !!m && m.mm !== null;
const de = (f: FicheSaisie, ...types: TypeElementPiece[]) => f.elements.filter((e) => types.includes(e.type));
const nomme = (e: ElementSaisie, motif: RegExp) => motif.test(`${e.nom ?? ""} ${e.note ?? ""}`);
const nomMur = (f: FicheSaisie, ref: string | null) => { const i = f.murs.findIndex((m) => m.ref === ref); return i < 0 ? "mur ?" : f.murs[i].nom?.trim() || `Mur ${i + 1}`; };

/** Premier champ qui manque à un élément, dans l'ordre donné. */
function champManquant(e: ElementSaisie, champs: ChampElement[]): ChampElement | null {
  for (const c of champs) {
    if (c === "distance" ? !mesure(e.position) || !e.murRef : c === "echappee" ? !mesure(e.echappee) : !mesure(e[c])) return c;
  }
  return null;
}

/** Au moins un élément de ces types, posé et complet (champs donnés). */
function elementComplet(types: TypeElementPiece[], champs: ChampElement[], libelle: string, nom?: string, filtre?: (e: ElementSaisie) => boolean) {
  return (f: FicheSaisie): Evaluation => {
    const els = de(f, ...types).filter((e) => !filtre || filtre(e));
    const complet = els.find((e) => champManquant(e, champs) === null);
    if (complet) return { ok: true, detail: `${libelle} : ${nomMur(f, complet.murRef)}` };
    const partiel = els[0];
    if (partiel) return { ok: false, detail: `${libelle} à compléter`, cible: { sorte: "element", ref: partiel.ref, champ: champManquant(partiel, champs) ?? undefined } };
    return { ok: false, detail: `${libelle} pas relevé`, cible: { sorte: "nouvelElement", type: types[0], ...(nom ? { nom } : {}) } };
  };
}

/** Tous les éléments de ces types complets ; aucun = satisfait (rien à relever). */
function tousComplets(types: TypeElementPiece[], champs: ChampElement[], libelle: string, siAucun: Evaluation | null) {
  return (f: FicheSaisie): Evaluation | null => {
    const els = de(f, ...types);
    if (!els.length) return siAucun;
    const manque = els.find((e) => champManquant(e, champs) !== null);
    return manque
      ? { ok: false, detail: `${libelle} : ${els.filter((e) => champManquant(e, champs) === null).length}/${els.length} complètes`, cible: { sorte: "element", ref: manque.ref, champ: champManquant(manque, champs) ?? undefined } }
      : { ok: true, detail: `${els.length} ${libelle.toLowerCase()} complète${els.length > 1 ? "s" : ""}` };
  };
}

const plafond: PointControle = {
  id: "plafond", libelle: "Hauteur du plafond", importance: "essentiel",
  regle: (f) => {
    if (!mesure(f.hauteurPlafond)) return { ok: false, cible: { sorte: "plafond" } };
    if (f.plafond && f.plafond.forme !== "PLAT" && !mesure(f.plafond.bas)) return { ok: false, detail: "Plafond en pente : la hauteur la plus basse manque", cible: { sorte: "plafondbas" } };
    return { ok: true };
  },
};
const murs: PointControle = {
  id: "murs", libelle: "Chaque mur mesuré", importance: "essentiel",
  regle: (f) => {
    if (!f.murs.length) return { ok: false, detail: "Dessinez d'abord la pièce" };
    const manque = f.murs.find((m) => !mesure(m.longueur));
    if (manque) return { ok: false, detail: `${f.murs.filter((m) => mesure(m.longueur)).length}/${f.murs.length} murs mesurés`, cible: { sorte: "mur", murRef: manque.ref } };
    const sansHauteur = f.murs.find((m) => (m.genre === "DEMI" || m.genre === "NAIN") && !mesure(m.hauteur));
    if (sansHauteur) return { ok: false, detail: "Hauteur du demi-mur ou du mur nain", cible: { sorte: "hauteurMur", murRef: sansHauteur.ref } };
    return { ok: true, detail: `${f.murs.length} murs` };
  },
};
const diagonales = (importance: PointControle["importance"]): PointControle => ({
  id: "diagonales", libelle: "Deux diagonales", aide: "Elles vérifient l'équerre et trouvent la mesure fausse.", importance,
  regle: (f) => {
    if (f.murs.length < 4) return { ok: true, detail: "Pièce à 3 murs : pas de diagonale" };
    const n = (f.controles ?? []).filter((c) => mesure(c.longueur)).length;
    return n >= 2 ? { ok: true, detail: `${n} diagonales` } : { ok: false, detail: `${n}/2 diagonales`, cible: { sorte: "diagonale" } };
  },
});
const plancher = (importance: PointControle["importance"]): PointControle => ({
  id: "plancher", libelle: "Plancher hors niveau", aide: "Écart entre le point le plus haut et le plus bas (0 si de niveau).", importance,
  regle: (f) => (f.plancherEcartMm != null ? { ok: true } : { ok: false, cible: { sorte: "plancher" } }),
});
const porteAcces = (importance: PointControle["importance"], pourElectros: boolean): PointControle => ({
  id: "porte-acces", libelle: pourElectros ? "Largeur de la porte d'accès (électros)" : "Largeur de la porte d'accès", importance,
  aide: pourElectros ? "Un réfrigérateur demande au moins 30 po de passage, une cuisinière 32 po avec l'emballage." : undefined,
  regle: (f) => {
    const portes = de(f, "PORTE", "OUVERTURE");
    const mesuree = portes.filter((e) => mesure(e.largeur));
    if (mesuree.length) {
      const large = Math.max(...mesuree.map((e) => e.largeur.mm!));
      return { ok: true, detail: pourElectros && large < 762 ? "Passage étroit pour un réfrigérateur : vérifier le trajet" : undefined };
    }
    return portes.length ? { ok: false, cible: { sorte: "element", ref: portes[0].ref, champ: "largeur" } } : { ok: false, detail: "Aucune porte relevée", cible: { sorte: "nouvelElement", type: "PORTE" } };
  },
});
const fenetresAllege = (id = "fenetres"): PointControle => ({
  id, libelle: "Fenêtres avec leur allège", importance: "essentiel",
  regle: tousComplets(["FENETRE"], ["distance", "largeur", "hauteur", "hauteurSol"], "Fenêtres", { ok: true, detail: "Aucune fenêtre relevée" }),
});
const retombee: PointControle = {
  id: "retombee", libelle: "Retombée / soffite", aide: "Hauteur libre sous la retombée et son avancée ; cochez s'il n'y en a pas.", importance: "essentiel",
  regle: (f) => {
    const r = de(f, "RETOMBEE", "POUTRE");
    if (!r.length) return null;
    const manque = r.find((e) => champManquant(e, ["distance", "largeur", "hauteurSol", "profondeur"]) !== null);
    return manque ? { ok: false, cible: { sorte: "element", ref: manque.ref, champ: champManquant(manque, ["distance", "largeur", "hauteurSol", "profondeur"]) ?? undefined } } : { ok: true };
  },
};
const POINT_SERVICE: ChampElement[] = ["distance", "hauteurSol"];
const nommeToilette = (e: ElementSaisie) => nomme(e, /toilette|\bwc\b/i);

// ── Listes ──────────────────────────────────────────────────────────────────────────────────────

const LISTES: Record<Metier, PointControle[]> = {
  CUISINE: [
    plafond, murs, diagonales("essentiel"),
    { id: "eau", libelle: "Alimentation d'eau : position et hauteur", importance: "essentiel", regle: elementComplet(["PLOMBERIE"], POINT_SERVICE, "Alimentation d'eau") },
    { id: "drain", libelle: "Drain de l'évier : position et hauteur", importance: "essentiel", regle: elementComplet(["DRAIN"], POINT_SERVICE, "Drain") },
    { id: "hotte", libelle: "Sortie de hotte", aide: "Position et hauteur de la sortie (ou de la hotte en place).", importance: "essentiel",
      regle: (f) => {
        const v = elementComplet(["VENTILATION"], POINT_SERVICE, "Sortie de hotte")(f);
        if (v.ok) return v;
        const h = de(f, "HOTTE").find((e) => champManquant(e, ["distance"]) === null);
        return h ? { ok: true, detail: "Hotte en place relevée" } : v;
      } },
    { id: "prise-240", libelle: "Prise 240 V de la cuisinière", importance: "essentiel", regle: elementComplet(["PRISE_240"], POINT_SERVICE, "Prise 240 V") },
    fenetresAllege(),
    retombee,
    plancher("essentiel"),
    porteAcces("essentiel", true),
    { id: "gaz", libelle: "Entrée de gaz (s'il y en a une)", importance: "utile",
      regle: (f) => (de(f, "GAZ").length ? elementComplet(["GAZ"], POINT_SERVICE, "Gaz")(f) : null) },
    { id: "prises-comptoir", libelle: "Prises et interrupteurs du comptoir relevés", importance: "utile" },
    { id: "panneau", libelle: "Panneau électrique vu (espaces libres, ampérage)", importance: "utile" },
    { id: "photos", libelle: "Une photo de chaque mur", importance: "utile" },
  ],
  SALLE_DE_BAIN: [
    plafond, murs, diagonales("utile"),
    { id: "toilette", libelle: "Toilette : position sur le mur", importance: "essentiel", regle: elementComplet(["TOILETTE"], ["distance"], "Toilette") },
    { id: "toilette-drain-mur", libelle: "Drain de la toilette : distance du mur fini au centre", aide: "Habituellement 10, 12 ou 14 po. Écrivez-la dans la note de la toilette.", importance: "essentiel",
      regle: (f) => (de(f, "TOILETTE").some((e) => /\d/.test(e.note ?? "")) || de(f, "DRAIN").some((e) => nommeToilette(e) && mesure(e.position)) ? { ok: true } : null) },
    { id: "drain-douche", libelle: "Position du drain de douche ou de bain", importance: "essentiel",
      regle: elementComplet(["DRAIN"], ["distance"], "Drain de douche ou de bain", "Drain de douche", (e) => !nommeToilette(e)) },
    { id: "eau", libelle: "Alimentation d'eau (lavabo) : position et hauteur", importance: "essentiel", regle: elementComplet(["PLOMBERIE"], POINT_SERVICE, "Alimentation d'eau") },
    { id: "ventilateur", libelle: "Ventilateur (sortie)", importance: "essentiel", regle: elementComplet(["VENTILATION"], ["distance"], "Ventilateur", "Ventilateur") },
    { id: "fenetre-douche", libelle: "Hauteur de la fenêtre dans la douche", importance: "essentiel",
      regle: (f) => {
        const zones = de(f, "DOUCHE", "BAIN").filter((e) => e.murRef);
        const dansDouche = de(f, "FENETRE").filter((w) => zones.some((z) => z.murRef === w.murRef && (
          !mesure(w.position) || !mesure(z.position) || (w.position.mm! < z.position.mm! + (z.largeur.mm ?? 1500) && z.position.mm! < w.position.mm! + (w.largeur.mm ?? 900)))));
        if (!dansDouche.length) return { ok: true, detail: "Pas de fenêtre dans la douche" };
        const manque = dansDouche.find((w) => champManquant(w, ["distance", "largeur", "hauteurSol", "hauteur"]) !== null);
        return manque ? { ok: false, cible: { sorte: "element", ref: manque.ref, champ: champManquant(manque, ["distance", "largeur", "hauteurSol", "hauteur"]) ?? undefined } } : { ok: true };
      } },
    { id: "bain-douche", libelle: "Bain ou douche : position et dimensions", importance: "essentiel", regle: elementComplet(["BAIN", "DOUCHE"], ["distance", "largeur"], "Bain ou douche") },
    { id: "vanite", libelle: "Vanité existante : largeur", importance: "utile", regle: tousComplets(["VANITE"], ["distance", "largeur"], "Vanités", { ok: true, detail: "Pas de vanité" }) },
    plancher("essentiel"),
    porteAcces("utile", false),
    { id: "valve", libelle: "Valve de douche : hauteur et marque", importance: "utile" },
    { id: "acces-dessous", libelle: "Accès aux drains par le dessous (plafond du sous-sol)", importance: "utile" },
    { id: "photos", libelle: "Une photo de chaque mur", importance: "utile" },
  ],
  SOUS_SOL: [
    plafond, murs, diagonales("utile"),
    { id: "poutres", libelle: "Poutres et conduits : hauteur libre dessous", aide: "Cochez s'il n'y en a aucun.", importance: "essentiel",
      regle: (f) => {
        const r = de(f, "POUTRE", "RETOMBEE");
        if (!r.length) return null;
        return tousComplets(["POUTRE", "RETOMBEE"], ["distance", "largeur", "hauteurSol"], "Poutres et retombées", null)(f);
      } },
    { id: "colonnes", libelle: "Colonnes : position", aide: "Cochez s'il n'y en a aucune.", importance: "essentiel",
      regle: (f) => (de(f, "COLONNE").length ? tousComplets(["COLONNE"], ["distance", "largeur", "profondeur"], "Colonnes", null)(f) : null) },
    plancher("essentiel"),
    { id: "fondation", libelle: "Murs de fondation identifiés", importance: "utile",
      regle: (f) => (f.murs.some((m) => m.nature === "FONDATION") ? { ok: true } : null) },
    fenetresAllege(),
    { id: "escalier", libelle: "Escalier : hauteur, longueur et largeur", importance: "utile",
      regle: tousComplets(["ESCALIER"], ["distance", "largeur", "profondeur", "hauteur"], "Escaliers", { ok: true, detail: "Pas d'escalier relevé" }) },
    { id: "drain-plancher", libelle: "Drain de plancher, puisard ou pompe repérés", importance: "utile" },
    { id: "panneau", libelle: "Panneau électrique, chauffe-eau et fournaise repérés", importance: "essentiel" },
    { id: "humidite", libelle: "Humidité, fissures, efflorescence vérifiées", importance: "utile" },
    { id: "photos", libelle: "Une photo de chaque mur", importance: "utile" },
  ],
  GENERIQUE: [
    plafond, murs, diagonales("utile"),
    { id: "ouvertures", libelle: "Portes et ouvertures complètes", importance: "essentiel",
      regle: tousComplets(["PORTE", "OUVERTURE"], ["distance", "largeur", "hauteur"], "Ouvertures", { ok: true, detail: "Aucune ouverture relevée" }) },
    fenetresAllege(),
    plancher("utile"),
    { id: "prises", libelle: "Prises et interrupteurs relevés", importance: "utile" },
    { id: "photos", libelle: "Une photo de chaque mur", importance: "utile" },
  ],
};

export function listeControle(metier: Metier): readonly PointControle[] {
  return LISTES[metier];
}
/** Vrai = ce point existe dans cette liste et se coche à la main (pour valider un envoi au serveur). */
export function pointCochable(metier: Metier, id: string): boolean {
  return LISTES[metier].some((p) => p.id === id);
}

export type StatutPoint = "fait" | "manquant" | "a_cocher" | "coche";
export interface PointEvalue {
  id: string;
  libelle: string;
  aide?: string;
  importance: PointControle["importance"];
  statut: StatutPoint;
  /** Vrai = point vérifié par la fiche (règle), faux = coché ou à cocher à la main. */
  automatique: boolean;
  detail?: string;
  cible?: CibleControle;
}
export interface ResultatListe {
  metier: Metier;
  points: PointEvalue[];
  faits: number;
  manquants: number;
  aCocher: number;
  total: number;
  /** Faits + cochés, sur le total, arrondi à l'entier. */
  pourcentage: number;
  /** Prochaine chose à mesurer : le premier manquant essentiel qui a une cible, sinon le premier manquant, sinon le premier à cocher. */
  prochaine: PointEvalue | null;
}

/**
 * Évalue la liste du métier de la pièce. `coches` = points cochés à la main. Une case cochée sur un point
 * à règle n'a d'effet que si la règle ne sait pas trancher (null) : la fiche a toujours le dernier mot.
 */
export function evaluerListe(f: FicheSaisie, coches: Iterable<string> = [], metier: Metier = metierDePiece(f.type)): ResultatListe {
  const coche = new Set(coches);
  const points: PointEvalue[] = LISTES[metier].map((p) => {
    const r = p.regle ? p.regle(f) : null;
    const base = { id: p.id, libelle: p.libelle, aide: p.aide, importance: p.importance };
    if (r) return { ...base, statut: r.ok ? "fait" : "manquant", automatique: true, detail: r.detail, cible: r.ok ? undefined : r.cible };
    return { ...base, statut: coche.has(p.id) ? "coche" : "a_cocher", automatique: false };
  });
  const faits = points.filter((p) => p.statut === "fait" || p.statut === "coche").length;
  const manquants = points.filter((p) => p.statut === "manquant").length;
  const aCocher = points.filter((p) => p.statut === "a_cocher").length;
  const prochaine =
    points.find((p) => p.statut === "manquant" && p.importance === "essentiel" && p.cible)
    ?? points.find((p) => p.statut === "manquant")
    ?? points.find((p) => p.statut === "a_cocher" && p.importance === "essentiel")
    ?? points.find((p) => p.statut === "a_cocher")
    ?? null;
  return { metier, points, faits, manquants, aCocher, total: points.length, pourcentage: points.length ? Math.round((faits / points.length) * 100) : 100, prochaine };
}

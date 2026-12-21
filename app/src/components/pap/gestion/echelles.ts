/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.3, T5.1b, chantier F) — couleur des épingles AU CHOIX du gestionnaire, et
 * légende correspondante. Module PUR (testé) : aucun accès au DOM ni à la base.
 *
 * Modes : statut de la porte, jours depuis la dernière visite, nombre de tentatives, type de travaux du lead, année de
 * construction, valeur au rôle (totale, terrain, bâtiment). Les seuils sont FIXES (une même porte garde sa couleur quand
 * on déplace la carte) et choisis pour la région de Québec. Donnée absente = gris (« inconnu »).
 */

export type ModeCouleur = "statut" | "anciennete" | "tentatives" | "lead" | "annee" | "valeur" | "valeurTerrain" | "valeurBatiment";

export const MODES_COULEUR: { mode: ModeCouleur; libelle: string }[] = [
  { mode: "statut", libelle: "Statut de la porte" },
  { mode: "anciennete", libelle: "Jours depuis la dernière visite" },
  { mode: "tentatives", libelle: "Nombre de tentatives" },
  { mode: "lead", libelle: "Type de travaux du lead" },
  { mode: "annee", libelle: "Année de construction" },
  { mode: "valeur", libelle: "Valeur totale au rôle" },
  { mode: "valeurTerrain", libelle: "Valeur du terrain" },
  { mode: "valeurBatiment", libelle: "Valeur du bâtiment" },
];

export const GRIS_INCONNU = "#9ca3af";
export const BLANC_NEUTRE = "#ffffff";

/** Champs de PointCarte.donnees utilisés (contrat D → F, lib/pap/portes.ts DonneesPorte). */
export interface DonneesCouleur {
  statutCode?: string | null;
  couleur?: string | null;
  tentatives?: number | null;
  derniereVisite?: string | null;
  categorie?: { code: string; libelle: string; couleur: string } | null;
  anneeConstruction?: number | null;
  valeur?: number | null;
  valeurTerrain?: number | null;
  valeurBatiment?: number | null;
}

export interface ContexteCouleur {
  /** Statuts de l'organisation (code → couleur, libellé). */
  statuts: { code: string; libelle: string; couleur: string }[];
  /** Types de travaux (pour la légende du mode « lead »). */
  categories: { code: string; libelle: string; couleur: string }[];
  maintenant: Date;
}

export interface EntreeLegende {
  couleur: string;
  libelle: string;
}

/** Palette séquentielle (clair → foncé, du jaune au bordeaux) : lisible sur le fond de carte clair. */
export const SEQUENTIELLE = ["#fde68a", "#fbbf24", "#f97316", "#dc2626", "#7f1d1d"] as const;
/** Fraîcheur d'une visite : vert (récent) → rouge (ancien). */
export const FRAICHEUR = ["#16a34a", "#84cc16", "#facc15", "#f97316", "#dc2626"] as const;

interface Echelle {
  /** Bornes supérieures EXCLUSIVES des classes (n bornes → n + 1 classes). */
  bornes: number[];
  couleurs: readonly string[];
  libelles: string[];
}

const k = (n: number) => (n >= 1_000_000 ? `${String(n / 1_000_000).replace(".", ",")} M$` : `${Math.round(n / 1000)} k$`);

function echelleMonetaire(bornes: number[]): Echelle {
  const libelles = [`moins de ${k(bornes[0])}`];
  for (let i = 1; i < bornes.length; i++) libelles.push(`${k(bornes[i - 1])} à ${k(bornes[i])}`);
  libelles.push(`${k(bornes[bornes.length - 1])} et plus`);
  return { bornes, couleurs: SEQUENTIELLE, libelles };
}

/** Seuils (région de Québec, rôle en vigueur) : environ un quintile chacun pour l'unifamilial. */
export const ECHELLES: Record<"valeur" | "valeurTerrain" | "valeurBatiment" | "annee" | "anciennete" | "tentatives", Echelle> = {
  valeur: echelleMonetaire([300_000, 450_000, 650_000, 1_000_000]),
  valeurTerrain: echelleMonetaire([80_000, 150_000, 250_000, 400_000]),
  valeurBatiment: echelleMonetaire([200_000, 350_000, 500_000, 750_000]),
  annee: { bornes: [1960, 1980, 2000, 2015], couleurs: SEQUENTIELLE, libelles: ["avant 1960", "1960 à 1979", "1980 à 1999", "2000 à 2014", "2015 et après"] },
  anciennete: { bornes: [7, 30, 90, 180], couleurs: FRAICHEUR, libelles: ["moins de 7 jours", "7 à 29 jours", "30 à 89 jours", "90 à 179 jours", "180 jours et plus"] },
  tentatives: { bornes: [2, 3, 4, 5], couleurs: SEQUENTIELLE, libelles: ["1 tentative", "2 tentatives", "3 tentatives", "4 tentatives", "5 et plus"] },
};

/** Indice de classe d'une valeur (0 … bornes.length). */
export function classeDe(v: number, bornes: number[]): number {
  let i = 0;
  while (i < bornes.length && v >= bornes[i]) i++;
  return i;
}

export function couleurEchelle(v: number | null | undefined, e: Echelle): string {
  if (v == null || !Number.isFinite(v)) return GRIS_INCONNU;
  return e.couleurs[classeDe(v, e.bornes)];
}

const JOUR_MS = 86_400_000;

/** Jours entiers depuis la dernière visite (null = jamais visitée). */
export function joursDepuis(iso: string | null | undefined, maintenant: Date): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((maintenant.getTime() - t) / JOUR_MS));
}

/** Couleur d'une épingle selon le mode choisi. */
export function couleurPour(mode: ModeCouleur, d: DonneesCouleur, ctx: ContexteCouleur): string {
  switch (mode) {
    case "statut": {
      if (!d.statutCode) return BLANC_NEUTRE;
      return ctx.statuts.find((s) => s.code === d.statutCode)?.couleur ?? d.couleur ?? GRIS_INCONNU;
    }
    case "anciennete": {
      const j = joursDepuis(d.derniereVisite, ctx.maintenant);
      return j == null ? BLANC_NEUTRE : couleurEchelle(j, ECHELLES.anciennete);
    }
    case "tentatives": {
      const n = d.tentatives ?? 0;
      return n <= 0 ? BLANC_NEUTRE : couleurEchelle(n, ECHELLES.tentatives);
    }
    case "lead":
      return d.categorie?.couleur ?? (d.statutCode ? GRIS_INCONNU : BLANC_NEUTRE);
    case "annee":
      return couleurEchelle(d.anneeConstruction, ECHELLES.annee);
    case "valeur":
    case "valeurTerrain":
    case "valeurBatiment":
      return couleurEchelle(d[mode], ECHELLES[mode]);
  }
}

/** Légende du mode (ordre d'affichage). */
export function legendePour(mode: ModeCouleur, ctx: Pick<ContexteCouleur, "statuts" | "categories">): EntreeLegende[] {
  const classes = (e: Echelle) => e.couleurs.map((couleur, i) => ({ couleur, libelle: e.libelles[i] }));
  switch (mode) {
    case "statut":
      return [{ couleur: BLANC_NEUTRE, libelle: "jamais cognée" }, ...ctx.statuts.map((s) => ({ couleur: s.couleur, libelle: s.libelle }))];
    case "anciennete":
      return [{ couleur: BLANC_NEUTRE, libelle: "jamais visitée" }, ...classes(ECHELLES.anciennete)];
    case "tentatives":
      return [{ couleur: BLANC_NEUTRE, libelle: "aucune" }, ...classes(ECHELLES.tentatives)];
    case "lead":
      return [{ couleur: BLANC_NEUTRE, libelle: "jamais cognée" }, { couleur: GRIS_INCONNU, libelle: "cognée, sans lead" }, ...ctx.categories.map((c) => ({ couleur: c.couleur, libelle: c.libelle }))];
    case "annee":
    case "valeur":
    case "valeurTerrain":
    case "valeurBatiment":
      return [...classes(ECHELLES[mode]), { couleur: GRIS_INCONNU, libelle: "donnée absente du rôle" }];
  }
}

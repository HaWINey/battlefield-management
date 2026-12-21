/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T5.1b, chantier F) — panneau de ciblage de la carte de gestion : modèle du
 * formulaire (superficie en pi², comme on en parle au Québec), traduction vers les paramètres de GET /api/pap/portes
 * (lib/pap/portes.ts lireFiltreCible : superficie en m²), filtres enregistrés sous un nom (stockage du navigateur) et
 * préréglages. Module PUR (testé), sauf `lireFiltresEnregistres` / `ecrireFiltresEnregistres` (localStorage, try/catch).
 */
import { pi2VersM2 } from "./unites";

export interface FiltreCarte {
  valeurMin?: number;
  valeurMax?: number;
  valeurTerrainMin?: number;
  valeurTerrainMax?: number;
  valeurBatimentMin?: number;
  valeurBatimentMax?: number;
  /** Superficie du terrain minimale, en PIEDS CARRÉS. */
  aireTerrainMinPi2?: number;
  anneeMin?: number;
  anneeMax?: number;
  /** Achat (inscription du propriétaire) depuis AAAA-MM-JJ. */
  achatDepuis?: string;
}

export const CHAMPS_NUMERIQUES = ["valeurMin", "valeurMax", "valeurTerrainMin", "valeurTerrainMax", "valeurBatimentMin", "valeurBatimentMax", "aireTerrainMinPi2", "anneeMin", "anneeMax"] as const;
type ChampNumerique = (typeof CHAMPS_NUMERIQUES)[number];

/** Garde seulement les bornes valides (nombres ≥ 0, date AAAA-MM-JJ). */
export function nettoyerFiltre(f: Record<string, unknown>): FiltreCarte {
  const o: FiltreCarte = {};
  for (const k of CHAMPS_NUMERIQUES) {
    const v = f[k];
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v.replace(/\s/g, "").replace(",", ".")) : NaN;
    if (Number.isFinite(n) && n >= 0) o[k as ChampNumerique] = n;
  }
  if (typeof f.achatDepuis === "string" && /^\d{4}-\d{2}-\d{2}$/.test(f.achatDepuis)) o.achatDepuis = f.achatDepuis;
  return o;
}

export const filtreActif = (f: FiltreCarte): boolean => Object.keys(nettoyerFiltre(f as Record<string, unknown>)).length > 0;

/** Paramètres d'URL de GET /api/pap/portes (superficie convertie en m², arrondie au m² inférieur : on n'exclut personne). */
export function parametresFiltre(f: FiltreCarte): URLSearchParams {
  const p = new URLSearchParams();
  const n = nettoyerFiltre(f as Record<string, unknown>);
  for (const k of CHAMPS_NUMERIQUES) {
    const v = n[k];
    if (v === undefined) continue;
    if (k === "aireTerrainMinPi2") p.set("aireTerrainMin", String(Math.floor(pi2VersM2(v))));
    else p.set(k, String(Math.round(v)));
  }
  if (n.achatDepuis) p.set("achatDepuis", n.achatDepuis);
  return p;
}

/** Date AAAA-MM-JJ il y a `ans` années (achat récent). */
export function ilYaAns(ans: number, maintenant: Date): string {
  const d = new Date(Date.UTC(maintenant.getUTCFullYear() - ans, maintenant.getUTCMonth(), maintenant.getUTCDate()));
  return d.toISOString().slice(0, 10);
}

export interface FiltreNomme {
  nom: string;
  filtre: FiltreCarte;
  /** Préréglage fourni (non supprimable). */
  prereglage?: boolean;
}

/** Préréglages (demande de l'admin, 2026-11-21 : ciblage terrassement). */
export function prereglages(maintenant: Date): FiltreNomme[] {
  return [
    { nom: "Terrassement haut de gamme", prereglage: true, filtre: { valeurMin: 650_000, valeurTerrainMin: 150_000, aireTerrainMinPi2: 8_000 } },
    { nom: "Maisons neuves (3 ans et moins)", prereglage: true, filtre: { anneeMin: maintenant.getUTCFullYear() - 3 } },
    { nom: "Achat récent (2 ans)", prereglage: true, filtre: { achatDepuis: ilYaAns(2, maintenant) } },
  ];
}

export const CLE_STOCKAGE = "pap:gestion:filtres";

/** Liste enregistrée (JSON) → filtres valides ; tout ce qui est illisible est ignoré. */
export function lireListe(json: string | null): FiltreNomme[] {
  if (!json) return [];
  try {
    const brut = JSON.parse(json) as unknown;
    if (!Array.isArray(brut)) return [];
    return brut
      .filter((x): x is { nom: string; filtre: Record<string, unknown> } => !!x && typeof x === "object" && typeof (x as { nom?: unknown }).nom === "string" && !!(x as { filtre?: unknown }).filtre)
      .map((x) => ({ nom: x.nom.slice(0, 60), filtre: nettoyerFiltre(x.filtre) }))
      .filter((x) => x.nom.trim());
  } catch {
    return [];
  }
}

/** Ajoute ou remplace (même nom, sans tenir compte de la casse) ; au plus 30 filtres. */
export function enregistrerDans(liste: FiltreNomme[], nom: string, filtre: FiltreCarte): FiltreNomme[] {
  const propre = nom.trim().slice(0, 60);
  if (!propre) return liste;
  const autres = liste.filter((x) => x.nom.toLowerCase() !== propre.toLowerCase());
  return [...autres, { nom: propre, filtre: nettoyerFiltre(filtre as Record<string, unknown>) }].slice(-30);
}

export function lireFiltresEnregistres(): FiltreNomme[] {
  try {
    return lireListe(window.localStorage.getItem(CLE_STOCKAGE));
  } catch {
    return [];
  }
}

export function ecrireFiltresEnregistres(liste: FiltreNomme[]): boolean {
  try {
    window.localStorage.setItem(CLE_STOCKAGE, JSON.stringify(liste.filter((x) => !x.prereglage).map(({ nom, filtre }) => ({ nom, filtre }))));
    return true;
  } catch {
    return false;
  }
}

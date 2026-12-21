/**
 * Soumission illustrée (G3) : section « Votre conception » du PDF de soumission et de la page de signature quand la
 * soumission est liée à un configurateur 3D. Vues 3D de la version choisie (avec les choix du client), image réaliste
 * si elle existe, récapitulatif des choix (texteChoix) et, si c'est simple, la correspondance entre les options de la
 * soumission et les combinaisons envoyées par le client. Gardé dans le brouillon de la soumission (aiDraft.draft.conception)
 * avec des COPIES des images au stockage (les captures du configurateur sont remplacées à chaque version).
 * Module PUR.
 */

/** Vues 3D au plus dans la section. */
export const MAX_VUES_CONCEPTION = 3;
/** Lignes du récapitulatif au plus (PDF et page). */
export const MAX_LIGNES_RECAP = 40;

export interface ImageConception { cle: string; legende: string }

export interface ConceptionSoumission {
  configurateurId: string;
  version: number;
  /** Titre du configurateur (« Cuisine »). */
  titre: string;
  /** « client » = choix envoyés par le client ; « defaut » = choix de départ de la version. */
  source: "client" | "defaut";
  vues: ImageConception[];
  realiste: ImageConception | null;
  recap: string[];
  /** Option de la soumission ↔ combinaison envoyée (seulement quand leur nombre est le même, dans l'ordre). */
  correspondances: { option: number; titreOption: string; combinaison: string; lignes: string[] }[];
}

/** Mention sous les images : une maquette n'engage pas plus que la description écrite. */
export function mentionConception(entreprise: string): string {
  return `Maquette d'intention : couleurs et proportions approximatives, le choix final se fait avec les vrais échantillons. Seule la description écrite de la soumission engage ${entreprise}.`;
}

/**
 * Options de la soumission ↔ combinaisons envoyées par le client (« Option A, B, C »), quand c'est simple : même nombre
 * (2 ou plus), associées dans l'ordre. Pour chacune, les lignes qui la distinguent des autres (toutes si aucune ne
 * diffère). Sinon : rien.
 */
export function correspondancesOptions(
  options: { numero: number; titre: string }[],
  combinaisons: { libelle: string | null; recap: string[] }[],
): ConceptionSoumission["correspondances"] {
  if (combinaisons.length < 2 || combinaisons.length !== options.length) return [];
  return combinaisons.map((c, i) => {
    const autres = combinaisons.filter((_, j) => j !== i).map((x) => new Set(x.recap));
    const propres = c.recap.filter((l) => autres.some((a) => !a.has(l)));
    return { option: options[i].numero, titreOption: options[i].titre, combinaison: c.libelle ?? `Combinaison ${i + 1}`, lignes: (propres.length ? propres : c.recap).slice(0, 12) };
  });
}

/** Deux choix identiques (ordre des clés ignoré) : pour réutiliser les captures de départ de la version. */
export function memesChoix(a: unknown, b: unknown): boolean {
  const canon = (v: unknown): string => {
    if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
    if (v && typeof v === "object") return `{${Object.keys(v as object).sort().filter((k) => { const x = (v as Record<string, unknown>)[k]; return x !== undefined && !(x && typeof x === "object" && !Object.keys(x as object).length); }).map((k) => `${k}:${canon((v as Record<string, unknown>)[k])}`).join(",")}}`;
    return JSON.stringify(v ?? null);
  };
  return canon(a) === canon(b);
}

const texte = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const image = (v: unknown): ImageConception | null => {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  return o && typeof o.cle === "string" && o.cle && o.cle.length < 300 ? { cle: o.cle, legende: texte(o.legende, 120) } : null;
};

/** Relit la conception gardée dans un brouillon de soumission (aiDraft.draft.conception) ; null = aucune ou illisible. */
export function lireConception(brut: unknown): ConceptionSoumission | null {
  if (!brut || typeof brut !== "object") return null;
  const o = brut as Record<string, unknown>;
  if (typeof o.configurateurId !== "string" || typeof o.version !== "number") return null;
  const vues = (Array.isArray(o.vues) ? o.vues : []).map(image).filter((x): x is ImageConception => !!x).slice(0, MAX_VUES_CONCEPTION);
  const recap = (Array.isArray(o.recap) ? o.recap : []).filter((l): l is string => typeof l === "string").map((l) => l.slice(0, 300)).slice(0, MAX_LIGNES_RECAP);
  const correspondances = (Array.isArray(o.correspondances) ? o.correspondances : []).flatMap((x) => {
    const c = x && typeof x === "object" ? (x as Record<string, unknown>) : null;
    if (!c || typeof c.option !== "number") return [];
    return [{ option: c.option, titreOption: texte(c.titreOption, 120), combinaison: texte(c.combinaison, 40), lignes: (Array.isArray(c.lignes) ? c.lignes : []).filter((l): l is string => typeof l === "string").map((l) => l.slice(0, 300)).slice(0, 12) }];
  }).slice(0, 4);
  const realiste = image(o.realiste);
  if (!vues.length && !realiste && !recap.length) return null;
  return { configurateurId: o.configurateurId, version: o.version, titre: texte(o.titre, 120), source: o.source === "client" ? "client" : "defaut", vues, realiste, recap, correspondances };
}

/** Clés de stockage d'une conception (copies faites pour la soumission). */
export function clesConception(c: ConceptionSoumission | null | undefined): string[] {
  if (!c) return [];
  return [...c.vues.map((v) => v.cle), ...(c.realiste ? [c.realiste.cle] : [])];
}

/** Images dans l'ordre d'affichage (image réaliste d'abord) : index public 1, 2, 3… de la page de signature. */
export function imagesConception(c: ConceptionSoumission): ImageConception[] {
  return [...(c.realiste ? [c.realiste] : []), ...c.vues];
}

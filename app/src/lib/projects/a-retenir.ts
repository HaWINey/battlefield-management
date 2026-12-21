/**
 * « À retenir / à surveiller » d'un chantier (Project.aRetenir) : les choses importantes que toute l'équipe doit avoir
 * en tête (« chien dans la cour », « tuyau de gaz derrière le mur nord », « cliente allergique à la poussière »).
 * Montré en haut de la fiche du projet, dans le programme de l'équipe et sur « Ma journée ». Module PUR.
 */
export interface PointARetenir {
  id: string;
  texte: string;
  /** Important = danger ou à ne surtout pas oublier : en rouge, toujours en premier. */
  important: boolean;
  /** ISO. */
  creeLe: string;
  par: string | null;
}

export const MAX_POINTS = 30;
export const MAX_TEXTE = 300;

/** Lecture tolérante du JSON de la base : entrées invalides ignorées, importants d'abord puis du plus récent au plus ancien. */
export function lireARetenir(v: unknown): PointARetenir[] {
  if (!Array.isArray(v)) return [];
  const out: PointARetenir[] = [];
  for (const x of v) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const texte = typeof o.texte === "string" ? o.texte.trim().slice(0, MAX_TEXTE) : "";
    if (!texte || typeof o.id !== "string") continue;
    out.push({ id: o.id, texte, important: o.important === true, creeLe: typeof o.creeLe === "string" ? o.creeLe : "", par: typeof o.par === "string" ? o.par : null });
  }
  return out.sort((a, b) => Number(b.important) - Number(a.important) || b.creeLe.localeCompare(a.creeLe)).slice(0, MAX_POINTS);
}

/** Textes à montrer à l'équipe (programme, « Ma journée ») : importants marqués, sans doublon. */
export function textesPourEquipe(points: PointARetenir[]): string[] {
  const vus = new Set<string>();
  return points.filter((p) => !vus.has(p.texte.toLowerCase()) && !!vus.add(p.texte.toLowerCase())).map((p) => (p.important ? `❗ ${p.texte}` : p.texte));
}

/** Onglet Projets des Réglages : validation PURE du seuil d'écart de marge (points). Module neutre, testé à côté. */
export function erreurSeuil(texte: string, min: number, max: number): string | null {
  const n = Number(texte.replace(",", ".").trim());
  if (texte.trim() === "" || !Number.isFinite(n)) return "Entre un nombre de points.";
  if (n < min || n > max) return `Entre ${min} et ${max} points.`;
  return null;
}

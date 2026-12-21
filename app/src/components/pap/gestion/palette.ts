/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.1, chantier F) — couleurs proposées pour les territoires (et les secteurs
 * d'une découpe automatique). Module PUR. Couleurs franches, distinctes deux à deux, lisibles sur le fond de carte.
 */
export const COULEURS_TERRITOIRE = ["#2563eb", "#9333ea", "#0d9488", "#ea580c", "#db2777", "#65a30d", "#0891b2", "#ca8a04", "#4f46e5", "#be123c"] as const;

export const couleurSecteur = (i: number): string => COULEURS_TERRITOIRE[((i % COULEURS_TERRITOIRE.length) + COULEURS_TERRITOIRE.length) % COULEURS_TERRITOIRE.length];

/** Couleur stable d'une personne (pastille d'initiales), d'après son identifiant. */
export function couleurPersonne(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return couleurSecteur(h);
}

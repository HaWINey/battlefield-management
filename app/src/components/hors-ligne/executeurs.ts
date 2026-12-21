/**
 * Lot 5 (L5-01) — registre des exécuteurs de la file du terrain : genre → envoi d'UN élément.
 *
 * VIDE dans la vague 1 (socle seulement). Chaque module qui mettra un envoi en file l'ajoute ICI (et non dans sa
 * page) : la file se vide depuis n'importe quel écran /m/* (bandeau du gabarit), pas seulement depuis celui qui a
 * mis l'envoi en file. Exemple (vague 2) :
 *   pointage: (e) => envoyerJson("/api/terrain/pointage", { gestes: [{ ...(e.charge as object), idClient: e.cle }] }),
 * Toujours une ROUTE API STABLE (jamais une action serveur) et l'idClient = `e.cle` (voir lib/hors-ligne/terrain.ts).
 */
import type { Registre } from "@/lib/hors-ligne/terrain";
import { envoyerGestePointage, GENRE_POINTAGE } from "@/lib/timeclock/gestes";
import { envoyerDeficience, envoyerImprevu, envoyerPhoto, envoyerRapport } from "@/components/terrain/envois-terrain";

export const EXECUTEURS_TERRAIN: Registre = {
  // L5-04 : pointage (entrée, sortie, pause, reprise) → POST /api/terrain/pointage, un geste à la fois.
  [GENRE_POINTAGE]: (e) => envoyerGestePointage(e),
  // L5-03 : rapport, imprévu, déficience → /api/terrain/* ; photo → /api/upload puis /api/terrain/rattacher-photo.
  rapport: (e) => envoyerRapport(e),
  imprevu: (e) => envoyerImprevu(e),
  deficience: (e) => envoyerDeficience(e),
  photo: (e) => envoyerPhoto(e),
};

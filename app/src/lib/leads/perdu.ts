/**
 * Pourquoi un lead est perdu (L'admin, 2026-11-20 : « quand on perd un lead, ajoute un truc qu'il faut remplir
 * pour laisser une note et expliquer pourquoi »). Partagé client/serveur : aucun import serveur ici.
 */

export const RAISONS_PERTE = [
  "Prix trop élevé",
  "A choisi un autre entrepreneur",
  "Projet annulé ou abandonné",
  "Budget insuffisant",
  "Plus de réponse",
  "Délais trop longs",
  "Hors territoire",
  "Service qu'on n'offre pas",
  "Autre",
] as const;

/** Longueur minimale de l'explication : une vraie phrase, pas « . ». */
export const NOTE_PERTE_MIN = 5;
export const NOTE_PERTE_MAX = 1000;

export type InfoPerte = { raison: string; note: string };

/** Valide raison + note ; renvoie l'info nettoyée ou un message d'erreur. */
export function validerPerte(p: Partial<InfoPerte> | null | undefined): { ok: true; info: InfoPerte } | { ok: false; error: string } {
  const raison = (p?.raison ?? "").trim();
  const note = (p?.note ?? "").trim();
  if (!(RAISONS_PERTE as readonly string[]).includes(raison)) return { ok: false, error: "Choisis la raison de la perte" };
  if (note.length < NOTE_PERTE_MIN) return { ok: false, error: "Explique en quelques mots pourquoi le lead est perdu" };
  return { ok: true, info: { raison, note: note.slice(0, NOTE_PERTE_MAX) } };
}

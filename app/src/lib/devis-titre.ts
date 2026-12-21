/**
 * Titre libre d'un devis (Quote.titre) — repère INTERNE à côté du numéro.
 * Module neutre : pages serveur, composants client, action serveur, recherche.
 *
 * Le numéro SOU-AAAA-NNNN ne change jamais. Le titre ne sort JAMAIS du CRM
 * (PDF, DOCX, courriel, texto, page publique de signature) : n'utiliser
 * `libelleDevis` que dans des écrans internes.
 */

export const MAX_TITRE_DEVIS = 80;

/** « SOU-2026-0042 (Option A) » ; sans titre : « SOU-2026-0042 ». */
export function libelleDevis(numero: string, titre?: string | null): string {
  const t = titre?.trim();
  return t ? `${numero} (${t})` : numero;
}

/** Saisie → valeur enregistrée : espaces resserrés, vide → null, trop long → erreur. */
export function normaliserTitre(saisie: unknown): { titre: string | null } | { erreur: string } {
  if (saisie != null && typeof saisie !== "string") return { erreur: "Titre : format invalide." };
  const t = (saisie ?? "").replace(/\s+/g, " ").trim();
  if (t.length > MAX_TITRE_DEVIS) return { erreur: `Titre : ${MAX_TITRE_DEVIS} caractères au maximum (${t.length} saisis).` };
  return { titre: t || null };
}

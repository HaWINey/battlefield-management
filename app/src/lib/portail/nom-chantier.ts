/**
 * Nom NEUTRE d'un chantier pour les sous-traitants (L1-06) : « Chantier 0412 · Lévis ».
 *
 * Le nom d'un projet est le titre du lead (« Prénom Nom », « Lead +1418… ») : il ne sort jamais vers un sous-traitant
 * (portail, texto du programme). Le nom neutre est construit SANS aucune donnée du client : numéro du projet (sinon les
 * 6 derniers caractères de son identifiant) et ville du chantier. L'adresse reste montrée à part (il doit s'y rendre).
 *
 * La MÊME formule est écrite en SQL dans la vue portail.projet (prisma/portail/portail-base.sql) : FORMULE_SQL_NOM_CHANTIER
 * doit s'y retrouver telle quelle (test nom-chantier.test.ts). Module PUR : aucune base, importable par le portail.
 */
import { libelleTypePiece } from "@/lib/fiches/types";

/** Expression SQL de la vue portail.projet (alias « p » = public."Project"). */
export const FORMULE_SQL_NOM_CHANTIER =
  `'Chantier ' || coalesce(nullif(btrim(p.numero), ''), upper(right(p.id, 6))) || coalesce(' · ' || nullif(btrim(p.city), ''), '')`;

const vide = (s: string | null | undefined): string | null => {
  const t = (s ?? "").trim();
  return t ? t : null;
};

/** « Chantier <numéro ou 6 derniers caractères de l'id> · <ville> » (la ville seulement si elle est connue). */
export function nomChantierPublic(p: { id: string; numero?: string | null; city?: string | null }): string {
  const ref = vide(p.numero) ?? p.id.slice(-6).toUpperCase();
  const ville = vide(p.city);
  return `Chantier ${ref}${ville ? ` · ${ville}` : ""}`;
}

/**
 * Libellés des fiches de mesures montrés au sous-traitant : le TYPE de pièce seulement (le nom de la fiche est un texte
 * libre qui peut contenir le nom du client). Deux fiches du même type : « Cuisine 1 », « Cuisine 2 ».
 */
export function libellesFichesPubliques(fiches: { type: string }[]): string[] {
  const total = new Map<string, number>();
  for (const f of fiches) total.set(f.type, (total.get(f.type) ?? 0) + 1);
  const vus = new Map<string, number>();
  return fiches.map((f) => {
    const n = (vus.get(f.type) ?? 0) + 1;
    vus.set(f.type, n);
    return (total.get(f.type) ?? 0) > 1 ? `${libelleTypePiece(f.type)} ${n}` : libelleTypePiece(f.type);
  });
}

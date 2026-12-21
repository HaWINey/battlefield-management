/**
 * Conformité d'un sous-traitant (licence RBQ, attestation CNESST, assurance responsabilité civile).
 * Module PUR (aucun accès à la base) : partagé par la fiche du sous-traitant, l'attribution à un
 * projet et le portail.
 *
 * Seule une pièce VALIDÉE par Exemple compte (une pièce « à vérifier », même envoyée par le
 * sous-traitant, ne change jamais le voyant). Pour chaque type, la pièce validée qui expire le
 * plus tard fait foi.
 */

export type TypeConformite = "RBQ" | "CNESST" | "ASSURANCE";
export const TYPES_CONFORMITE: TypeConformite[] = ["RBQ", "CNESST", "ASSURANCE"];
export const LIBELLE_CONFORMITE: Record<TypeConformite, string> = {
  RBQ: "Licence RBQ",
  CNESST: "Attestation de conformité CNESST",
  ASSURANCE: "Assurance responsabilité civile",
};

export const SEUIL_BIENTOT_JOURS = 30;

export type EtatPiece = "valide" | "bientot" | "expire" | "manquant";
export type Voyant = "conforme" | "bientot" | "non-conforme";

export interface PieceConformite {
  type: TypeConformite;
  statut: "A_VERIFIER" | "VALIDE" | "REFUSE";
  expireLe: Date | null;
}

export interface EtatConformite {
  voyant: Voyant;
  parType: Record<TypeConformite, { etat: EtatPiece; expireLe: Date | null }>;
  /** Phrases prêtes à afficher, ex. « Attestation de conformité CNESST expirée le 2026-10-01 ». */
  raisons: string[];
}

const JOUR = 86_400_000;
const date = (d: Date) => d.toISOString().slice(0, 10);

export function etatConformite(pieces: PieceConformite[], maintenant = new Date()): EtatConformite {
  const parType = {} as EtatConformite["parType"];
  const raisons: string[] = [];
  for (const type of TYPES_CONFORMITE) {
    const valides = pieces.filter((p) => p.type === type && p.statut === "VALIDE" && p.expireLe);
    const derniere = valides.sort((a, b) => b.expireLe!.getTime() - a.expireLe!.getTime())[0];
    if (!derniere) {
      parType[type] = { etat: "manquant", expireLe: null };
      raisons.push(`${LIBELLE_CONFORMITE[type]} : aucune pièce validée`);
      continue;
    }
    const exp = derniere.expireLe!;
    const reste = exp.getTime() - maintenant.getTime();
    if (reste <= 0) {
      parType[type] = { etat: "expire", expireLe: exp };
      raisons.push(`${LIBELLE_CONFORMITE[type]} expirée le ${date(exp)}`);
    } else if (reste <= SEUIL_BIENTOT_JOURS * JOUR) {
      parType[type] = { etat: "bientot", expireLe: exp };
      raisons.push(`${LIBELLE_CONFORMITE[type]} : expire le ${date(exp)} (dans ${Math.ceil(reste / JOUR)} j)`);
    } else {
      parType[type] = { etat: "valide", expireLe: exp };
    }
  }
  const etats = Object.values(parType).map((x) => x.etat);
  const voyant: Voyant = etats.some((e) => e === "manquant" || e === "expire")
    ? "non-conforme"
    : etats.includes("bientot") ? "bientot" : "conforme";
  return { voyant, parType, raisons };
}

export const LIBELLE_VOYANT: Record<Voyant, string> = {
  conforme: "En règle",
  bientot: "Expire bientôt",
  "non-conforme": "Pas en règle",
};

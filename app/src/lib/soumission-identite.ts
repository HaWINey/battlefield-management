/**
 * Identité visuelle du document de soumission (PDF et DOCX) — gabarit du 2026-11-04, passé le 2026-11-10 à
 * l'identité officielle de l'entreprise (logo, Montserrat, palette ci-dessous). Module neutre (aucune dépendance),
 * partagé par les deux générateurs. Nom, téléphone, site, RBQ et raison sociale : `Identite`
 * (lib/organisation/identite.ts) passée par l'appelant ; le téléphone imprimé est `telephoneSoumissions`
 * (ce gabarit, la page publique de signature et le courriel d'accompagnement).
 */
import { telephoneFormate, type Identite } from "@/lib/organisation/identite";
import { signataireSoumission } from "@/lib/organisation/voix";

/**
 * Signataire de l'entreprise imprimé sous la ligne de signature quand la soumission est signée d'avance :
 * opératrice → SIGNATAIRE_SOUMISSIONS (sinon son représentant) ; autre organisation → son représentant, sinon null (aucune ligne).
 */
export const signataireEntreprise = (identite: Identite): string | null => signataireSoumission(identite);

/** Téléphone des soumissions au format « 418 555-0100 ». */
export const telephoneSoumission = (identite: Identite) => telephoneFormate(identite.telephoneSoumissions, " ");

/**
 * Palette d'ORIGINE (Exemple) — référence des tests : depuis le module 13 (T13.9), les gabarits prennent
 * `paletteSoumission(identite.marque)` (lib/marque/marque.ts), qui redonne exactement ces valeurs pour Exemple.
 */
export const PALETTE = {
  /** Bandeau, filet de l'encadré, bordure du forfait */
  rose: "#d04c6c",
  /** Titres de section, libellé FORFAIT, économie */
  roseFonce: "#b23a58",
  /** Fond de l'encadré et de la rangée du forfait */
  rosePale: "#fbeef1",
  /** Encre : texte courant, prix */
  encre: "#1f1c24",
  /** Libellés, petits textes gris, pied de page */
  gris: "#5a5563",
  /** Filets */
  filet: "#e3dee6",
} as const;

/** Ligne de droite du bandeau. */
export const ligneBandeau = (identite: Identite) =>
  [identite.site, telephoneSoumission(identite), identite.rbq].filter(Boolean).join(" · ");

/**
 * « Pourquoi choisir … » — texte seulement (décision de l'admin, 2026-11-10 : pas de photos). Chaque phrase est un
 * engagement pris envers le client : n'y mettre que ce que la soumission ou le dossier confirme (prix détaillé et
 * suppléments approuvés par écrit, contenu du document, nettoyage compris dans les inclusions, licence RBQ et assurance).
 */
export function pourquoiChoisir(identite: Identite): { titre: string; intro: string; points: string[] } {
  return {
    titre: `Pourquoi choisir ${identite.signature.toLocaleUpperCase("fr-CA")}`,
    intro: "Vous nous confiez votre maison : nous la traitons comme la nôtre. Notre façon de travailler tient en quatre engagements.",
    points: [
      "Un prix clair, détaillé d'avance. Tout travail supplémentaire vous est présenté et approuvé par écrit avant d'être fait.",
      "Une soumission complète : les travaux, leur déroulement et les matériaux utilisés sont écrits noir sur blanc.",
      "Un chantier propre et respectueux de votre quotidien : le nettoyage du site est compris.",
      identite.licenceRbq
        ? `Un entrepreneur licencié et assuré (RBQ ${identite.licenceRbq}), pour des travaux faits dans les règles de l'art.`
        : "Un entrepreneur assuré, pour des travaux faits dans les règles de l'art.",
    ],
  };
}

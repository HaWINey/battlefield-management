/**
 * L11-06 : liste des sous-traitants sur le tableau commun. Colonnes, pastilles de statut, valeurs brutes (tri,
 * recherche) et filtre de spécialité ; l'affichage riche (liens, pastilles, menu de statut, boutons) est posé par
 * soustraitants-table.tsx. Module neutre (testé à part, aucun import de composant).
 */
import type { ColonneTableau, FiltreTableau, ValeurBrute } from "@/components/ui/tableau-donnees-logique";
import type { LigneSousTraitant } from "./soustraitants-table";

/** Mêmes colonnes qu'avant la migration ; Tarifs et Dernier contact se replient sur téléphone (toujours dans la carte).
 *  « Actions » n'est ni triable ni affichée comme texte, mais elle porte la ville et les notes pour la recherche
 *  (l'ancienne recherche couvrait nom, personne-ressource, spécialité, ville, tarifs et notes). */
export const COLONNES_SOUS_TRAITANTS: ColonneTableau[] = [
  { cle: "nom", titre: "Nom" },
  { cle: "specialite", titre: "Spécialité" },
  { cle: "contact", titre: "Contact" },
  { cle: "statut", titre: "Statut" },
  { cle: "tarifs", titre: "Tarifs", secondaire: true, largeur: "max-w-[220px]" },
  { cle: "dernierContact", titre: "Dernier contact", type: "date", secondaire: true },
  { cle: "relance", titre: "Relance", type: "date" },
  { cle: "actions", titre: "Actions", align: "droite", triable: false, csv: false },
];

/** Clé de pastille d'un statut (dans l'adresse : `?f=actif,nouveau`). */
export const cleStatutSousTraitant = (s: string) => s.toLowerCase();

/** Une pastille par statut (même groupe : « ou »), dans l'ordre de l'ancien menu déroulant. */
export function filtresStatutSousTraitant(libelles: Record<string, string>): FiltreTableau[] {
  return Object.entries(libelles).map(([s, libelle]) => ({ cle: cleStatutSousTraitant(s), libelle, groupe: "statut" }));
}

/** Relance due : date de rappel passée (ligne surlignée, date en gras avec ⚠️, comme avant). */
export function relanceDue(r: Pick<LigneSousTraitant, "rappelContactAt">, maintenant: number): boolean {
  return !!r.rappelContactAt && new Date(r.rappelContactAt).getTime() <= maintenant;
}

const joindre = (...v: (string | null | undefined)[]) => v.filter((x) => x && x.trim()).join(" ") || null;
const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);

/** Valeurs brutes d'une ligne (tri et recherche). */
export function valeursSousTraitant(r: LigneSousTraitant, libelles: Record<string, string>): Record<string, ValeurBrute> {
  return {
    nom: r.nom,
    specialite: r.specialite,
    contact: joindre(r.contactNom, r.phone, r.email),
    statut: libelles[r.statut] ?? r.statut,
    tarifs: r.tarifs,
    dernierContact: iso(r.dernierContactAt),
    relance: iso(r.rappelContactAt),
    actions: joindre(r.ville, r.notes),
  };
}

/** Spécialités offertes dans le menu : celles de la liste fixe qui ont au moins un sous-traitant. */
export function specialitesPresentes(rows: Pick<LigneSousTraitant, "specialite">[], liste: readonly string[]): string[] {
  return liste.filter((s) => rows.some((r) => r.specialite === s));
}

/** Filtre de spécialité (menu cherchable, gardé hors de l'adresse) ; une spécialité qui n'est plus offerte est ignorée. */
export function filtrerSpecialite<T extends Pick<LigneSousTraitant, "specialite">>(rows: T[], specialite: string, offertes: readonly string[]): T[] {
  return specialite && offertes.includes(specialite) ? rows.filter((r) => r.specialite === specialite) : rows;
}

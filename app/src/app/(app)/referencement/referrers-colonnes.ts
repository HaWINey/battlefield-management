/**
 * L11-07 : liste des partenaires (référencement) sur le tableau commun. Colonnes, pastilles de statut, valeurs brutes
 * (tri, recherche), filtre de type et partenaires admissibles au suivi automatique ; l'affichage riche (menu de statut,
 * boutons, fenêtre des échanges) est posé par referrers-table.tsx. Module neutre (testé à part).
 */
import type { ColonneTableau, FiltreTableau, ValeurBrute } from "@/components/ui/tableau-donnees-logique";
import type { LigneReferrer, SuiviInfo } from "./referrers-table";

/** Mêmes colonnes qu'avant. « Actions » n'est ni triable ni exportée, mais porte ville et notes pour la recherche
 *  (l'ancienne recherche couvrait nom, agence, type, ville, courriel et notes). */
export const COLONNES_PARTENAIRES: ColonneTableau[] = [
  { cle: "nom", titre: "Nom" },
  { cle: "agence", titre: "Agence / type" },
  { cle: "contact", titre: "Contact" },
  { cle: "statut", titre: "Statut" },
  { cle: "references", titre: "Référés", type: "nombre" },
  { cle: "relance", titre: "Relance", type: "date" },
  { cle: "suivi", titre: "Suivi auto" },
  { cle: "actions", titre: "Actions", align: "droite", triable: false, csv: false },
];

export const cleStatutPartenaire = (s: string) => s.toLowerCase();

/** Une pastille par statut (même groupe : « ou »), dans l'ordre de l'ancien menu déroulant. */
export function filtresStatutPartenaire(libelles: Record<string, string>): FiltreTableau[] {
  return Object.entries(libelles).map(([s, libelle]) => ({ cle: cleStatutPartenaire(s), libelle, groupe: "statut" }));
}

/** Filtre de type (menu, hors pastilles) ; un type qui n'existe plus est ignoré. */
export function filtrerType<T extends Pick<LigneReferrer, "type">>(rows: T[], type: string, types: readonly string[]): T[] {
  return type && types.includes(type) ? rows.filter((r) => r.type === type) : rows;
}

/** Relance due : date de rappel passée. */
export function relanceDuePartenaire(r: Pick<LigneReferrer, "rappelContactAt">, maintenant: number): boolean {
  return !!r.rappelContactAt && new Date(r.rappelContactAt).getTime() <= maintenant;
}

/** Admissible au suivi automatique : courriel ou téléphone, non désabonné, sans réponse, Nouveau ou Contacté, sans suivi. */
export function admissibleSuivi(
  r: Pick<LigneReferrer, "id" | "email" | "phone" | "emailOptOut" | "derniereReponseAt" | "statut">,
  suivis: Record<string, SuiviInfo>,
): boolean {
  return !!(r.email || r.phone) && !r.emailOptOut && !r.derniereReponseAt && (r.statut === "NOUVEAU" || r.statut === "CONTACTE") && !suivis[r.id];
}

/** Admissibles parmi les lignes AFFICHÉES (après type, pastilles et recherche) ; `visibles` null = pas encore annoncé. */
export function admissiblesAffiches<T extends Parameters<typeof admissibleSuivi>[0]>(rows: T[], visibles: readonly string[] | null, suivis: Record<string, SuiviInfo>): T[] {
  const on = visibles ? new Set(visibles) : null;
  return rows.filter((r) => (!on || on.has(r.id)) && admissibleSuivi(r, suivis));
}

const joindre = (...v: (string | null | undefined)[]) => v.filter((x) => x && x.trim()).join(" ") || null;
const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);

/** Valeurs brutes d'une ligne (tri, recherche, CSV). `suivi` = texte déjà calculé de la colonne Suivi auto. */
export function valeursPartenaire(r: LigneReferrer, libelles: Record<string, string>, suivi: string | null): Record<string, ValeurBrute> {
  return {
    nom: r.nom,
    agence: joindre(r.agence, r.type),
    contact: joindre(r.phone, r.email, r.website, r.commission),
    statut: libelles[r.statut] ?? r.statut,
    references: r.nbReferences || null,
    relance: iso(r.rappelContactAt),
    suivi,
    actions: joindre(r.ville, r.notes),
  };
}

const jour = (d: Date | string) => new Date(d).toISOString().slice(0, 10);

/** Texte de la colonne « Suivi auto » (mêmes cas, dans le même ordre, que l'affichage). */
export function texteSuivi(
  r: Pick<LigneReferrer, "statut" | "emailOptOut" | "derniereReponseAt" | "interesseAt">,
  suivi: SuiviInfo | undefined,
): string | null {
  if (r.statut === "INACTIF" && !r.emailOptOut) return `Contacté · pas intéressé${r.derniereReponseAt ? ` · ${jour(r.derniereReponseAt)}` : ""}`;
  if (r.derniereReponseAt && !r.emailOptOut) return `A répondu · ${jour(r.derniereReponseAt)}`;
  if (r.interesseAt) return `Intéressé · ${jour(r.interesseAt)}`;
  if (r.emailOptOut) return "Contacté · STOP (désabonné)";
  if (suivi) return `Courriel ${suivi.etape}/${suivi.total} · ${jour(suivi.prochainAt)}`;
  return null;
}

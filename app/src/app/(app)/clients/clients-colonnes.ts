/**
 * L11-03 : clients acquis sur le tableau commun. Colonnes, pastilles de filtre (mêmes 5 filtres qu'avant) et valeurs
 * brutes (tri, recherche) ; l'affichage riche (pastilles de suivi, liens d'appel) est posé par clients-table.tsx.
 * Module neutre (testé à part, aucun import de composant).
 */
import type { ColonneTableau, FiltreTableau, ValeurBrute } from "@/components/ui/tableau-donnees-logique";
import type { ClientRow } from "./clients-table";

/** Mêmes colonnes qu'avant ; Type et Ville se replient sous 768 px (toujours dans la carte du téléphone). */
export const COLONNES_CLIENTS: ColonneTableau[] = [
  { cle: "nom", titre: "Nom" },
  { cle: "type", titre: "Type", secondaire: true },
  { cle: "ville", titre: "Ville", secondaire: true },
  { cle: "contact", titre: "Contact" },
  { cle: "projets", titre: "Projets", type: "nombre", secondaire: true },
  { cle: "devis", titre: "Devis", type: "nombre", secondaire: true },
];

/** Les filtres d'avant (« Tous » = aucune pastille active). Groupes distincts : deux pastilles = les deux à la fois. */
export const FILTRES_CLIENTS: FiltreTableau[] = [
  { cle: "miens", libelle: "Mes clients" },
  { cle: "soumission", libelle: "Soumissions à faire" },
  { cle: "nous", libelle: "En attente de nous" },
  { cle: "retard", libelle: "Suivi à faire" },
  { cle: "chauds", libelle: "🔥 Chauds / haute" },
];

/** Fin de la journée en cours (heure du navigateur, comme avant). */
export function finDuJour(maintenant: Date): number {
  const fin = new Date(maintenant);
  fin.setHours(23, 59, 59, 999);
  return fin.getTime();
}

/** Suivi dû aujourd'hui ou en retard. */
export function suiviDu(iso: string | null, maintenant: Date): boolean {
  return !!iso && new Date(iso).getTime() <= finDuJour(maintenant);
}

/** Clés des pastilles que le client satisfait (mêmes tests que les anciens filtres maison). */
export function filtresClient(c: ClientRow, moi: string | undefined, maintenant: Date): string[] {
  const f: string[] = [];
  if (moi && c.responsableId === moi) f.push("miens");
  if (c.statut === "SOUMISSION_A_FAIRE") f.push("soumission");
  if (c.attenteDe === "NOUS") f.push("nous");
  if (suiviDu(c.prochainSuiviLe, maintenant)) f.push("retard");
  if (c.priorite !== "NORMALE") f.push("chauds");
  return f;
}

const joindre = (...v: (string | null | undefined)[]) => v.filter((x) => x && x.trim()).join(" ") || null;

/** Valeurs brutes d'une ligne. La recherche couvre nom, personne-ressource, ville, téléphone et courriel (comme avant). */
export function valeursClient(c: ClientRow, typeLibelle: string): Record<string, ValeurBrute> {
  return {
    nom: c.name,
    type: typeLibelle,
    ville: c.city,
    contact: joindre(c.contactName, c.phone, c.email),
    projets: c.projets,
    devis: c.devis,
  };
}

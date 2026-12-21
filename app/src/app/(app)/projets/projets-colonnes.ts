/**
 * L11-08 : vue « tableau » de la liste des projets sur le tableau commun. Colonnes, valeurs brutes (cartes du
 * téléphone) et passage du tri de la liste (trierProjets, partagé avec les vues Étapes et Frise, gardé dans les
 * préférences et l'adresse) au tableau. Module neutre (testé à part).
 */
import type { ColonneTableau, SensTri, ValeurBrute } from "@/components/ui/tableau-donnees-logique";
import { CLES_TRI, type CleTri, type Tri } from "@/components/projets-liste/logique";
import type { ProjectRow } from "./projects-table";

/** Mêmes colonnes qu'avant ; « Début / Fin » est séparée en deux colonnes (chacune garde son tri). Le tri reste celui de
 *  la liste : seules les colonnes dont la clé est une clé de tri (CLES_TRI) sont triables. */
export function colonnesProjets(finance: boolean, peutModifier: boolean): ColonneTableau[] {
  return [
    { cle: "nom", titre: "Projet" },
    { cle: "client", titre: "Client", triable: false },
    { cle: "etape", titre: "Où c'est rendu", largeur: "min-w-[11rem]" },
    { cle: "prochaine", titre: "Prochaine action", triable: false, secondaire: true, largeur: "max-w-[16rem]" },
    { cle: "debut", titre: "Début", type: "date", secondaire: true },
    { cle: "fin", titre: "Fin", type: "date", secondaire: true },
    { cle: "paye", titre: "Payé", triable: false },
    ...(finance ? [{ cle: "vente", titre: "Vente / coût prévu", type: "montant", secondaire: true } satisfies ColonneTableau] : []),
    ...(peutModifier ? [{ cle: "actions", titre: "Actions", triable: false, csv: false, align: "droite" } satisfies ColonneTableau] : []),
  ];
}

/** Tri de la liste → en-tête du tableau (« défaut » et « santé » n'ont pas de colonne : aucune flèche). */
export function triPourTableau(tri: Tri): { cle: string | null; sens: SensTri } {
  return { cle: tri.cle === "defaut" || tri.cle === "sante" ? null : tri.cle, sens: tri.sens };
}

/** Clé de colonne → clé de tri de la liste (null = colonne non triable). */
export function cleTriDe(cle: string): CleTri | null {
  return cle !== "defaut" && (CLES_TRI as readonly string[]).includes(cle) ? (cle as CleTri) : null;
}

/** Texte de la colonne Payé (même règle que l'affichage). */
export function textePaye(p: Pick<ProjectRow, "paye" | "status">): string | null {
  return p.paye ? "Payé" : p.status === "TERMINE" ? "À encaisser" : null;
}

/** Valeurs brutes d'un projet (cartes du téléphone ; le tri vient de trierProjets). */
export function valeursProjet(p: ProjectRow): Record<string, ValeurBrute> {
  return {
    nom: p.name,
    client: p.clientName,
    etape: p.libelleEtape,
    prochaine: p.prochaine?.texte ?? null,
    debut: p.dateDebut ? p.dateDebut.slice(0, 10) : null,
    fin: p.dateFin ? p.dateFin.slice(0, 10) : null,
    paye: textePaye(p),
    vente: p.revenuHT,
    actions: null,
  };
}

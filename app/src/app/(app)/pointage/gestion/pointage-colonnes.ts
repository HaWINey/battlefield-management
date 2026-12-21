/**
 * L11-05 : liste des entrées de pointage (onglet Pointage de /equipe) sur le tableau commun. Module neutre (testé à part).
 * Dates et heures en heure de Québec (avant : jour UTC, qui sautait au lendemain pour un pointage du soir).
 */
import type { ColonneTableau, ValeurBrute } from "@/components/ui/tableau-donnees-logique";
import { aujourdhuiQuebec, partiesQuebec } from "@/lib/fuseau-quebec";
import type { ManagedEntry } from "./entries-manager";

export const COLONNES_POINTAGE: ColonneTableau[] = [
  { cle: "employe", titre: "Employé" },
  { cle: "chantier", titre: "Chantier" },
  { cle: "date", titre: "Date", type: "date" },
  { cle: "plage", titre: "Entrée → Sortie" },
  { cle: "heures", titre: "Heures", type: "nombre", suffixe: "h", total: "somme" },
  { cle: "statut", titre: "Statut" },
  { cle: "actions", titre: "Actions", align: "droite", triable: false, csv: false, cherchable: false },
];

/** « 07:05 » à Québec. */
export function heureQuebec(iso: string): string {
  const p = partiesQuebec(new Date(iso));
  return `${String(p.heure).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

/** Valeurs brutes d'une entrée (tri, recherche, CSV, total d'heures). */
export function valeursPointage(e: ManagedEntry): Record<string, ValeurBrute> {
  return {
    employe: e.employeeNom,
    chantier: e.projectName,
    date: aujourdhuiQuebec(new Date(e.clockIn)),
    plage: `${heureQuebec(e.clockIn)} → ${e.clockOut ? heureQuebec(e.clockOut) : "—"}`,
    heures: e.heures,
    statut: e.approved ? "Approuvé" : "À approuver",
    actions: null,
  };
}

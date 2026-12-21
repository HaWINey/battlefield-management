import { requireRole } from "@/lib/session";
import { jourQuebec } from "@/lib/projects/calendrier";
import { camionHabituelDe, camionsChoisissables } from "@/lib/flotte/accident";
import { DONNEES_VIDES, libelleCamion } from "@/lib/flotte/accident-regles";
import { FormulaireAccident } from "../formulaire";

export const dynamic = "force-dynamic";
export const metadata = { title: "Rapport d'accident de véhicule" };

/** Nouveau rapport d'accident de véhicule (téléphone) : date, heure et camion habituel déjà remplis. */
export default async function NouvelAccident() {
  const user = await requireRole("ADMIN", "OFFICE", "FIELD");
  const [camions, habituel] = await Promise.all([camionsChoisissables(), camionHabituelDe(user.id)]);
  const maintenant = new Date();
  const heure = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", hour: "2-digit", minute: "2-digit", hour12: false }).format(maintenant).replace(/^24/, "00");
  return (
    <FormulaireAccident
      id={null}
      donnees={{ ...DONNEES_VIDES, date: jourQuebec(maintenant), heure, vehicleId: habituel, conducteurNom: user.name ?? null }}
      camions={camions.map((c) => ({ id: c.id, libelle: libelleCamion(c) ?? c.nom }))}
      nomUtilisateur={user.name ?? user.email ?? ""}
    />
  );
}

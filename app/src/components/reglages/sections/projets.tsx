// Onglet « Projets » des Réglages (lot 6) : seuil de l'alerte d'écart de marge du coût projeté (cockpit de la fiche
// projet). Même action que le connecteur (projets.seuilEcartMarge, ADMIN / OFFICE). Affichage seulement : rien n'est envoyé.
import { requireRole } from "@/lib/session";
import { lireSeuilEcart } from "@/lib/projects/projection-donnees";
import { SEUIL_ECART_DEFAUT, SEUIL_ECART_MAX, SEUIL_ECART_MIN } from "@/lib/projects/projection";
import { ReglageSeuilEcart } from "./projets-seuil";

export default async function SectionProjets() {
  await requireRole("SUPERADMIN", "ADMIN", "OFFICE");
  const seuil = await lireSeuilEcart();
  return (
    <div className="max-w-2xl space-y-6">
      <ReglageSeuilEcart initial={seuil} min={SEUIL_ECART_MIN} max={SEUIL_ECART_MAX} defaut={SEUIL_ECART_DEFAUT} />
    </div>
  );
}

import { requireRole } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { lireReglagesFlotte } from "@/lib/flotte/reglages";
import { PageHeader } from "@/components/page-header";
import { FormulaireReglagesUrgence } from "./formulaire";

export const dynamic = "force-dynamic";
export const metadata = { title: "Réglages santé-sécurité" };

/**
 * Réglages d'urgence et CNESST (module Camions et santé-sécurité, étape c, 2026-12-11) : contacts d'urgence (avisés par
 * texto à chaque accident de véhicule soumis, affichés sur la page En cas d'urgence), marches à suivre, seuil des dommages
 * matériels importants, liste de suivi et liens CNESST. Administrateurs seulement.
 */
export default async function ReglagesSst() {
  await requireRole("ADMIN");
  const r = await lireReglagesFlotte(await getOrgId());
  return (
    <div className="space-y-6">
      <PageHeader
        title="Réglages santé-sécurité"
        description="Contacts d'urgence, marches à suivre de la page En cas d'urgence et paramètres CNESST de l'entreprise."
      />
      <FormulaireReglagesUrgence
        initial={{
          contactsUrgence: r.contactsUrgence,
          marcheRoute: r.marcheRoute,
          marcheTravail: r.marcheTravail,
          seuilDommagesCnesst: r.seuilDommagesCnesst,
          suiviCnesst: r.suiviCnesst,
          liensCnesst: r.liensCnesst,
        }}
      />
    </div>
  );
}

import { notFound } from "next/navigation";
import localFont from "next/font/local";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { pageIndisponible } from "@/components/organisation/page-indisponible";
import { verifierLien3d } from "@/lib/sous-traitants/liens-prix";
import { chargerConception3dSt } from "@/lib/sous-traitants/conception-3d";
import { marquePageConfigurateur } from "@/lib/configurateur-3d/serveur/marque-page";
import { VisionneuseConfigurateur } from "@/components/configurateur/visionneuse";

const montserrat = localFont({ src: "../../../../soumission/marque/montserrat-var.woff2", weight: "100 900", display: "swap", variable: "--font-marque" });

export const dynamic = "force-dynamic";
export const metadata = { title: "Le projet en 3D", robots: { index: false, follow: false } };

/**
 * Lien 3D d'un sous-traitant (H1) : la pièce en 3D, LECTURE SEULE, sans AUCUNE info du client (titre neutre posé côté
 * serveur, scène vérifiée par infosClientTrouvees). Jeton HMAC propre à la réponse ; expire avec la demande (90 jours),
 * coupé par l'équipe au besoin. Aucune action, aucun suivi, aucune note, aucun envoi de choix.
 */
async function PageOrg({ params }: { params: { id: string; sig: string } }) {
  const c = await chargerConception3dSt(params.id, params.sig);
  if (!c) notFound();
  const { marque, operatrice } = await marquePageConfigurateur();
  return (
    <div className={operatrice ? montserrat.variable : undefined}>
      <VisionneuseConfigurateur scene={c.scene} catalogue={c.catalogue} choix={c.choix} marque={marque} recap={c.recap} titreRecap="Ce qui est prévu"
        mention={`Demande de prix ${c.ref} (${c.specialite.toLowerCase()}). Version ${c.version} de la conception.`} planDabord />
    </div>
  );
}

export default async function PageConceptionSousTraitant(a0: { params: { id: string; sig: string } }) {
  if (!verifierLien3d(a0.params.id, a0.params.sig)) notFound();
  return dansOrgDeLigne("ReponsePrixProjet", "id", a0.params.id, () => PageOrg(a0), pageIndisponible);
}

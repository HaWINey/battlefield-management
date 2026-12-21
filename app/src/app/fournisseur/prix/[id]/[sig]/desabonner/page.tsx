import { notFound } from "next/navigation";
import { PageIndisponible } from "@/components/organisation/page-indisponible";
import { organisationDisponible } from "@/lib/organisation/statut";
import { verifierDemande } from "@/lib/fournisseurs/demande-prix";
import { sousTitreTerritoire, territoireDe } from "@/lib/organisation/identite";
import { CadreSousTraitant } from "@/app/sous-traitant/cadre";
import { BoutonDesabonner } from "./bouton";
import { prismaDeDemande } from "@/lib/fournisseurs/demande-prix-serveur";
import { getIdentite } from "@/lib/organisation/parametres";
import { paletteSoumission } from "@/lib/marque/marque";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false } };

/** Désabonnement (LCAP) : afficher la page ne change rien, le bouton confirme. */
export default async function DesabonnerFournisseurPage({ params }: { params: { id: string; sig: string } }) {
  if (!verifierDemande(params.id, params.sig)) notFound();
  // Organisation de la demande (module 13 R23). Audit 2e organisation (C3) : demande disparue = introuvable (le bouton
  // aurait répondu « Demande introuvable »), plus d'identité de l'opératrice par défaut.
  const ctx = await prismaDeDemande(params.id);
  if (!ctx) notFound();
  if (!(await organisationDisponible(ctx.orgId))) return <PageIndisponible />; // module 13 R15/R17
  const identite = await getIdentite(ctx.orgId);
  return (
    <CadreSousTraitant identite={identite} sousTitre={sousTitreTerritoire("Fournisseurs", territoireDe(identite))}>
      <section className="rounded-xl border bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold tracking-tight">Se désabonner</h1>
        <p className="mt-2 text-sm text-neutral-600">Vous ne recevrez plus nos demandes de prix à cette adresse.</p>
        <div className="mt-6"><BoutonDesabonner id={params.id} sig={params.sig} couleur={paletteSoumission(identite.marque).roseFonce} /></div>
      </section>
    </CadreSousTraitant>
  );
}

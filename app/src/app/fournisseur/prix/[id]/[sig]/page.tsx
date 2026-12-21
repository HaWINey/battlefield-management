import { notFound } from "next/navigation";
import { PageIndisponible } from "@/components/organisation/page-indisponible";
import { organisationDisponible } from "@/lib/organisation/statut";
import { prismaDeDemande } from "@/lib/fournisseurs/demande-prix-serveur";
import { verifierDemande, type ArticleDemande, type ReponseFournisseur } from "@/lib/fournisseurs/demande-prix";
import { sousTitreTerritoire, territoireDe } from "@/lib/organisation/identite";
import { CadreSousTraitant } from "@/app/sous-traitant/cadre";
import { FormulairePrix } from "./formulaire";
import { getIdentite } from "@/lib/organisation/parametres";
import { paletteSoumission } from "@/lib/marque/marque";

export const dynamic = "force-dynamic";
export async function generateMetadata({ params }: { params: { id: string; sig: string } }) {
  // Organisation de la demande (module 13 R23 : jamais le nom d'une autre entreprise) ; lien invalide : titre neutre.
  const ctx = verifierDemande(params.id, params.sig) ? await prismaDeDemande(params.id) : null;
  return { title: ctx ? `Vos prix — ${(await getIdentite(ctx.orgId)).nom}` : "Vos prix", robots: { index: false } };
}

/** R53 — Page publique de réponse à une demande de prix (lien signé, aucun compte). */
export default async function PrixFournisseurPage({ params }: { params: { id: string; sig: string } }) {
  if (!verifierDemande(params.id, params.sig)) notFound();
  // Page publique sans session : l'organisation vient de la demande trouvée (lien signé).
  const ctx = await prismaDeDemande(params.id);
  if (!ctx) notFound();
  if (!(await organisationDisponible(ctx.orgId))) return <PageIndisponible />; // module 13 R15/R17
  // Identité de l'organisation de la demande (module 13 R23 ; avant : celle de l'opératrice).
  const identite = await getIdentite(ctx.orgId);
  const couleur = paletteSoumission(identite.marque).roseFonce;
  const d = await ctx.db.supplierPriceRequest.findUnique({ where: { id: params.id }, include: { vendor: { select: { nom: true } } } });
  if (!d) notFound();
  const articles = d.articles as unknown as ArticleDemande[];
  return (
    <CadreSousTraitant identite={identite} sousTitre={sousTitreTerritoire("Fournisseurs", territoireDe(identite))}>
      <section className="rounded-xl border bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold tracking-tight">Vos prix pour {identite.nom}</h1>
        <p className="mt-1 text-sm" style={{ color: "#6b6466" }}>
          {d.vendor.nom} · demande du {d.envoyeeLe.toLocaleDateString("fr-CA")}
          {d.adresseLivraison ? ` · livraison : ${d.adresseLivraison}` : ""}{d.dateSouhaitee ? ` vers le ${d.dateSouhaitee.toISOString().slice(0, 10)}` : ""}
        </p>
        {d.statut === "ANNULEE" ? (
          <p className="mt-4 text-sm">Cette demande n&apos;est plus active. Merci!</p>
        ) : (
          <FormulairePrix couleur={couleur} id={d.id} sig={params.sig} articles={articles} deja={d.statut === "REPONDUE" ? (d.reponse as unknown as ReponseFournisseur) : null} />
        )}
      </section>
      <p className="text-center text-xs" style={{ color: "#6b6466" }}>
        {[identite.representant, identite.nom].filter(Boolean).join(" · ")}
        {identite.site && identite.siteUrl ? <> · <a href={identite.siteUrl} className="underline">{identite.site}</a></> : null}
      </p>
    </CadreSousTraitant>
  );
}

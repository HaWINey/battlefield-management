import { notFound } from "next/navigation";
import { PageIndisponible } from "@/components/organisation/page-indisponible";
import { organisationDisponible } from "@/lib/organisation/statut";
import { prismaDeLigne } from "@/lib/organisation/ligne";
import { verifierSousTraitant } from "@/lib/sous-traitants/liens-prix";
import { CadreSousTraitant } from "../../../cadre";
import { DesabonnerForm } from "./desabonner-form";
import { getIdentite } from "@/lib/organisation/parametres";

export const dynamic = "force-dynamic";

/** Désabonnement (LCAP) : afficher la page ne change rien, le bouton confirme. */
export default async function SousTraitantDesabonnerPage({ params }: { params: { id: string; sig: string } }) {
  if (!verifierSousTraitant(params.id, params.sig)) notFound();
  // Organisation de la fiche du lien signé ; fiche inconnue : introuvable, sans repli sur une organisation par défaut.
  const ligne = await prismaDeLigne("SousTraitant", "id", params.id);
  if (!ligne) notFound();
  const { db, orgId } = ligne;
  if (!(await organisationDisponible(orgId))) return <PageIndisponible />; // module 13 R15/R17
  // Audit 2e organisation (C3) : identité de la compagnie de la fiche, jamais celle de l'opératrice par défaut.
  const identite = await getIdentite(orgId);
  const st = await db.sousTraitant.findUnique({ where: { id: params.id }, select: { emailOptOut: true } });
  return (
    <CadreSousTraitant identite={identite}>
      <section className="rounded-xl border bg-card p-6 shadow-sm">
        <h1 className="text-xl font-bold tracking-tight">Se désabonner</h1>
        <p className="mt-2 text-sm text-muted-foreground">Vous ne recevrez plus aucun courriel de {identite.nom} à cette adresse.</p>
        <div className="mt-6">
          <DesabonnerForm id={params.id} sig={params.sig} dejaFait={!st || st.emailOptOut} />
        </div>
      </section>
    </CadreSousTraitant>
  );
}

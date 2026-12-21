import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { exigerConsole } from "@/lib/console/garde";
import { ONGLETS_ENTREPRISE, ongletActif } from "@/lib/console/onglets";
import { PageHeader } from "@/components/page-header";
import { cn } from "@/lib/utils";
import { LIBELLE_STATUT } from "../statuts";
import { RENDUS_ONGLETS } from "./onglets";

export const dynamic = "force-dynamic";

/** Fiche entreprise de la console (module 13 §3.3) : onglets du registre lib/console/onglets.ts. */
export default async function FicheEntreprise({ params, searchParams }: { params: { id: string }; searchParams: { onglet?: string } }) {
  const admin = await exigerConsole();
  const org = await prisma.organization.findUnique({ where: { id: params.id }, select: { id: true, nom: true, statut: true, estOperateur: true } });
  if (!org) notFound();
  const onglet = ongletActif(searchParams.onglet);
  const Rendu = RENDUS_ONGLETS[onglet.cle];
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Console de la plateforme" title={org.nom} description={`${LIBELLE_STATUT[org.statut]}${org.estOperateur ? " · organisation opératrice" : ""}`} />
      <nav className="flex flex-wrap gap-1 border-b text-sm" aria-label="Onglets de la fiche">
        {ONGLETS_ENTREPRISE.map((o) => (
          <Link
            key={o.cle}
            href={`/admin/entreprises/${org.id}?onglet=${o.cle}`}
            className={cn("-mb-px border-b-2 px-3 py-2", o.cle === onglet.cle ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {o.libelle}
          </Link>
        ))}
      </nav>
      {onglet.aVenir || !Rendu ? (
        <p className="text-sm text-muted-foreground" data-onglet-a-venir={onglet.cle}>À venir.</p>
      ) : (
        <Rendu organizationId={org.id} admin={admin} />
      )}
    </div>
  );
}

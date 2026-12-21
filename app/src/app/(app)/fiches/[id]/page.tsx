import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireRole } from "@/lib/session";
import { chargerFiche } from "@/lib/fiches/donnees";
import { chargerVariantes } from "@/lib/fiches/variantes-donnees";
import { PageHeader } from "@/components/page-header";
import { ConfirmDeleteButton } from "@/components/confirm-delete-button";
import { formatDateTime } from "@/lib/utils";
import { supprimerFiche } from "../actions";
import { FicheAvecVariantes } from "./fiche-avec-variantes";
import { SuiviBureau } from "./croquis/terrain/suivi-bureau";
import { PanneauSorties } from "./sorties/panneau-sorties";
import { BoutonsDuplicationFiche } from "../maison/boutons-fiche";
import { prismaOrg } from "@/lib/organisation/db";

export const dynamic = "force-dynamic";

export default async function FichePage({ params }: { params: { id: string } }) {
  await requireRole("ADMIN", "OFFICE");
  const f = await chargerFiche(params.id);
  if (!f) notFound();
  const variantes = await chargerVariantes(f.id);
  const etat = await (await prismaOrg()).db.fichePiece.findUnique({ where: { id: f.id }, select: { releveTermineLe: true } });

  const retour = f.leadId ? { href: `/leads/${f.leadId}`, label: f.leadTitre ?? "Lead" } : f.clientId ? { href: `/clients/${f.clientId}`, label: f.clientNom ?? "Client" } : null;

  return (
    <div className="space-y-4">
      <SuiviBureau ficheId={f.id} />
      {retour && (
        <Link href={retour.href} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground print:hidden">
          <ArrowLeft className="h-4 w-4" /> {retour.label}
        </Link>
      )}
      <PageHeader
        className="print:hidden"
        title={`${f.saisie.nom} — fiche de mesures`}
        description={[
          f.clientNom && `Client : ${f.clientNom}`,
          f.leadTitre && `Lead : ${f.leadTitre}`,
          f.mesureLe && `Dernière saisie : ${formatDateTime(f.mesureLe)}${f.mesureParNom ? ` par ${f.mesureParNom}` : ""}`,
        ].filter(Boolean).join(" · ")}
      >
        {/* Masqué sur l'onglet « Comparer », strictement en lecture seule (règle dans globals.css). */}
        <div data-hors-comparer className="flex flex-wrap gap-2">
          <BoutonsDuplicationFiche ficheId={f.id} nom={f.saisie.nom} />
          <ConfirmDeleteButton
            action={supprimerFiche.bind(null, f.id)}
            redirectTo={retour?.href ?? "/dashboard"}
            label="Supprimer la fiche"
            description="La fiche, ses murs et ses éléments seront supprimés définitivement."
          />
        </div>
      </PageHeader>
      <FicheAvecVariantes id={f.id} initiale={f.saisie} enregistreeLe={(f.mesureLe ?? null)?.toISOString() ?? null} variantesInitiales={variantes}
        entete={{ titre: f.saisie.nom, client: f.clientNom ?? f.leadTitre }} />
      <div id="sorties" data-hors-comparer className="print:hidden">
        <PanneauSorties ficheId={f.id} releveTermine={!!etat?.releveTermineLe} aUnLead={!!f.leadId} />
      </div>
    </div>
  );
}

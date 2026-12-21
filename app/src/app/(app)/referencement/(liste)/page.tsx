import { lienReferer } from "@/lib/partenaires/reference";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { ReferrerForm } from "../referrer-form";
import { ReferrersTable } from "../referrers-table";
import { ImportCourtiers } from "../import-courtiers";
import { ETAPES_PARTENAIRE } from "@/lib/partenaires/gabarits";
import { TYPE_JOB_PARTENAIRE, adressePostaleManquante } from "@/lib/actions/partenaire-followup";
import type { SuiviInfo } from "../referrers-table";
import { ChercherGoogle } from "../chercher-google";
import { appelsPlacesDuMois, plafondPlacesMois } from "@/lib/places-quota";
import { lienSignatureEntente } from "@/lib/partenaires/entente";
import type { EntenteInfo } from "../referrers-table";
import { MarquerVu } from "@/components/pastilles";
import { getIdentite } from "@/lib/organisation/parametres";

export default async function ReferencementPage({ searchParams }: { searchParams?: { partenaire?: string | string[] } }) {
  await requireRole("ADMIN", "OFFICE");

  // Vitesse (passe 2) : colonnes du tableau seulement (LigneReferrer) et les 4 lectures en parallèle.
  const { db } = await prismaOrg();
  const [rows, jobs, parReponse, dernieresEntentes] = await Promise.all([
    db.referrer.findMany({
      orderBy: [{ rappelContactAt: { sort: "asc", nulls: "last" } }, { nom: "asc" }],
      select: {
        id: true, nom: true, agence: true, type: true, phone: true, email: true, ville: true, statut: true, commission: true,
        nbReferences: true, notes: true, rappelContactAt: true, emailOptOut: true, interesseAt: true, interesseMessage: true,
        website: true, webVerifieAt: true, derniereReponseAt: true,
      },
    }),
    // Suivi automatique en cours : prochaine étape en attente par partenaire.
    db.scheduledJob.findMany({
      where: { type: TYPE_JOB_PARTENAIRE, status: "PENDING" },
      orderBy: { runAt: "asc" },
      select: { runAt: true, payload: true },
    }),
    db.referrerMessage.groupBy({ by: ["referrerId"], where: { sens: "ENTRANT" }, _count: { _all: true } }),
    // Dernière entente (hors annulées) par partenaire : badge et bouton d'envoi.
    db.ententePartenaire.findMany({
      where: { statut: { not: "ANNULEE" } },
      orderBy: { envoyeeAt: "desc" },
      distinct: ["referrerId"],
      select: { id: true, referrerId: true, statut: true },
    }),
  ]);
  const types = Array.from(new Set(rows.map((r) => r.type).filter(Boolean))).sort();
  const suivis: Record<string, SuiviInfo> = {};
  for (const j of jobs) {
    const p = j.payload as { referrerId?: string; etape?: string };
    if (!p.referrerId || suivis[p.referrerId]) continue;
    const rang = ETAPES_PARTENAIRE.indexOf(p.etape as (typeof ETAPES_PARTENAIRE)[number]) + 1;
    suivis[p.referrerId] = { etape: rang, total: ETAPES_PARTENAIRE.length, prochainAt: j.runAt.toISOString() };
  }
  const reponses: Record<string, number> = Object.fromEntries(parReponse.map((g) => [g.referrerId, g._count._all]));
  const ententes: Record<string, EntenteInfo> = Object.fromEntries(
    dernieresEntentes.map((e) => [
      e.referrerId,
      { statut: e.statut === "SIGNEE" ? "SIGNEE" : "ENVOYEE", lien: e.statut === "SIGNEE" ? lienSignatureEntente(e.id) : undefined, lienReference: e.statut === "SIGNEE" ? lienReferer(e.referrerId) : undefined },
    ]),
  );

  return (
    <div>
      <MarquerVu cle="ventes" />
      <PageHeader
        title="Référencement"
        description="Vos partenaires qui vous réfèrent des clients (courtiers immobiliers, architectes…) — gardez le contact et incluez-les dans vos campagnes."
      >
        <ChercherGoogle
          types={types}
          cleConfiguree={!!process.env.GOOGLE_PLACES_API_KEY?.trim()}
          appelsMois={await appelsPlacesDuMois()}
          plafondMois={plafondPlacesMois()}
        />
        <Button asChild variant="outline">
          <Link href="/referencement/statistiques">📊 Statistiques</Link>
        </Button>
        <ImportCourtiers />
        <ReferrerForm types={types} />
      </PageHeader>
      {/* Passe 17 : ?partenaire=<id> (lien de la boîte Messages) ouvre les échanges de ce partenaire. */}
      <ReferrersTable
        ouvrir={typeof searchParams?.partenaire === "string" ? searchParams.partenaire : null}
        rows={rows} types={types} suivis={suivis} reponses={reponses} ententes={ententes} adresseManquante={adressePostaleManquante()} boiteCourriel={(await getIdentite()).courriel} />
    </div>
  );
}

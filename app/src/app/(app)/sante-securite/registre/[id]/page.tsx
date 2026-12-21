import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { entreeComplete, dateLisible } from "@/lib/sst/lecture";
import { lireSuivi, peutModifier } from "@/lib/sst/regles";
import { lireReglagesFlotte } from "@/lib/flotte/reglages";
import { prismaOrg } from "@/lib/organisation/db";
import { jourQuebec } from "@/lib/projects/calendrier";
import { FicheSst } from "@/app/(app)/m/sst/fiche";
import { NoteCorrection } from "@/app/(app)/m/sst/signature";
import { SuiviCnesst } from "./suivi";

export const dynamic = "force-dynamic";
export const metadata = { title: "Entrée du registre" };

/** Bureau : détail d'une entrée, notes de correction, suivi CNESST, liens, enquêtes. */
export default async function PageEntreeBureau({ params }: { params: { id: string } }) {
  const user = await requireRole("ADMIN", "OFFICE");
  const e = await entreeComplete(user, params.id);
  if (!e) notFound();
  const { orgId } = await prismaOrg();
  const reglages = await lireReglagesFlotte(orgId);
  return (
    <div className="space-y-6">
      <PageHeader title={`Registre, n° ${e.numero}`} description={`${e.travailleurNom} · ${dateLisible(e.date)}`}>
        <Button asChild variant="outline"><Link href="/sante-securite">Registre</Link></Button>
        {peutModifier(e) ? <Button asChild variant="outline"><Link href={`/m/sst/${e.id}/modifier`}>Modifier avant signature</Link></Button> : null}
        <Button asChild><Link href={`/sante-securite/enquetes/nouvelle?registreId=${e.id}`}>Ouvrir une enquête</Link></Button>
      </PageHeader>

      <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        <div className="space-y-6">
          <FicheSst e={e} projet={e.projet} notes={e.notes} noms={e.noms} />
          <section className="space-y-2">
            <h2 className="text-base font-semibold">Ajouter une note de correction</h2>
            <NoteCorrection id={e.id} />
          </section>
        </div>
        <div className="space-y-6">
          <section className="space-y-2">
            <h2 className="text-base font-semibold">Suivi CNESST</h2>
            {reglages.suiviCnesst.length ? (
              <SuiviCnesst id={e.id} points={reglages.suiviCnesst} suivi={lireSuivi(e.suivi)} aujourdhui={jourQuebec(new Date())} />
            ) : (
              <p className="text-sm text-muted-foreground">Aucun point de suivi : à ajouter dans les Réglages.</p>
            )}
            {reglages.liensCnesst.length ? (
              <ul className="space-y-1 pt-2 text-sm">
                {reglages.liensCnesst.map((l) => (
                  <li key={l.url}>
                    <a href={l.url} target="_blank" rel="noopener noreferrer" className="underline">{l.libelle}</a>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
          <section className="space-y-2">
            <h2 className="text-base font-semibold">Enquêtes</h2>
            {e.enquetes.length ? (
              <ul className="space-y-1 text-sm">
                {e.enquetes.map((q) => (
                  <li key={q.id}>
                    <Link href={`/sante-securite/enquetes/${q.id}`} className="underline">Enquête du {dateLisible(q.createdAt)}</Link>
                    <span className="text-muted-foreground">{q.signedAt ? " · signée" : " · en cours"}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Aucune enquête.</p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

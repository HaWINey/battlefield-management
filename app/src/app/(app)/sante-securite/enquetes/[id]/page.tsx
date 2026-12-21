import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { lireEnquete } from "@/lib/sst/enquete";
import { dateHeureLisible, dateLisible, membres } from "@/lib/sst/lecture";
import { SignatureSst } from "@/app/(app)/m/sst/signature";
import { FormulaireEnquete } from "./formulaire";

export const dynamic = "force-dynamic";
export const metadata = { title: "Enquête santé-sécurité" };

/** Enquête interne (responsables) : faits, causes, correctifs (tâches), signature de l'enquêteur. */
export default async function PageEnquete({ params }: { params: { id: string } }) {
  const user = await requireRole("ADMIN", "OFFICE");
  const q = await lireEnquete(user, params.id);
  if (!q) notFound();
  const liste = await membres();
  const sujet = q.registre ? `Registre n° ${q.registre.numero}, ${q.registre.travailleurNom}, ${dateLisible(q.registre.date)}` : q.accidentId ? "Accident de véhicule" : "";
  return (
    <div className="space-y-6">
      <PageHeader title="Enquête" description={sujet}>
        <Button asChild variant="outline"><Link href="/sante-securite/enquetes">Enquêtes</Link></Button>
        {q.registre ? <Button asChild variant="outline"><Link href={`/sante-securite/registre/${q.registre.id}`}>Entrée du registre</Link></Button> : null}
        {q.accidentId ? <Button asChild variant="outline"><Link href={`/sante-securite/accidents/${q.accidentId}`}>Accident de véhicule</Link></Button> : null}
      </PageHeader>
      <div className="max-w-4xl space-y-6">
        <FormulaireEnquete
          id={q.id}
          signee={!!q.signedAt}
          faits={q.faits ?? ""}
          causesTache={q.causesTache ?? ""}
          causesOrganisation={q.causesOrganisation ?? ""}
          correctifs={q.correctifs}
          membres={liste}
        />
        {q.signedAt ? (
          <p className="text-sm text-muted-foreground">Signée par {q.signedName} le {dateHeureLisible(q.signedAt)}. Faits et causes ne se modifient plus.</p>
        ) : (
          <div className="max-w-xl">
            <SignatureSst cible="enquete" id={q.id} nomParDefaut={user.name ?? ""} texte="L'enquêteur signe une fois les faits et les causes complets. Les correctifs restent modifiables ensuite." />
          </div>
        )}
      </div>
    </div>
  );
}

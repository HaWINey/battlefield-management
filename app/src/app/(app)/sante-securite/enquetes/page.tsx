import Link from "next/link";
import { requireRole } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { listerEnquetes } from "@/lib/sst/enquete";
import { dateLisible } from "@/lib/sst/lecture";
import { correctifEnRetard } from "@/lib/sst/regles";
import { jourQuebec } from "@/lib/projects/calendrier";

export const dynamic = "force-dynamic";
export const metadata = { title: "Enquêtes santé-sécurité" };

/** Enquêtes internes (responsables) : entrée ou accident lié, état, correctifs. */
export default async function PageEnquetes() {
  const user = await requireRole("ADMIN", "OFFICE");
  const enquetes = await listerEnquetes(user);
  const aujourdhui = jourQuebec(new Date());
  return (
    <div className="space-y-6">
      <PageHeader title="Enquêtes" description="Enquêtes internes après un événement du registre ou un accident de véhicule. Ouvre une enquête depuis la fiche de l'entrée ou de l'accident.">
        <Button asChild variant="outline"><Link href="/sante-securite">Registre</Link></Button>
      </PageHeader>
      {enquetes.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucune enquête.</p>
      ) : (
        <ul className="divide-y rounded-xl border">
          {enquetes.map((q) => {
            const retard = q.correctifs.filter((c) => correctifEnRetard(c, aujourdhui)).length;
            const ouverts = q.correctifs.filter((c) => !c.faitLe).length;
            return (
              <li key={q.id}>
                <Link href={`/sante-securite/enquetes/${q.id}`} className="flex flex-wrap items-center gap-3 p-3 hover:bg-muted/30">
                  <span className="font-medium">
                    {q.registre ? `Registre n° ${q.registre.numero}` : q.accidentId ? "Accident de véhicule" : "Enquête"}
                  </span>
                  <span className="text-sm text-muted-foreground">ouverte le {dateLisible(q.createdAt)}</span>
                  <span className="ml-auto text-sm">
                    {q.signedAt ? "Signée" : "En cours"} · {ouverts} correctif{ouverts > 1 ? "s" : ""} à faire
                    {retard ? <span className="font-semibold text-destructive"> · {retard} en retard</span> : null}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

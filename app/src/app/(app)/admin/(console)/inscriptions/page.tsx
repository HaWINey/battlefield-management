import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { exigerConsole } from "@/lib/console/garde";
import { PageHeader } from "@/components/page-header";
import { Input } from "@/components/ui/input";
import { FormulaireConsole } from "@/components/console/formulaire";
import { formatDateTime } from "@/lib/utils";
import { approuverInscriptionConsole, refuserInscriptionConsole } from "../actions";

export const dynamic = "force-dynamic";

/** Inscriptions bêta (WaitlistEntry, module 13 §3.5) : approuver = organisation créée + propriétaire invité. */
export default async function ConsoleInscriptions() {
  await exigerConsole();
  const entrees = await prisma.waitlistEntry.findMany({ orderBy: { createdAt: "desc" }, take: 500 });
  const enAttente = entrees.filter((e) => !e.approuveeLe && !e.refuseeLe);
  const traitees = entrees.filter((e) => e.approuveeLe || e.refuseeLe);
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Console de la plateforme" title="Inscriptions bêta" description={`${enAttente.length} en attente`} />
      <ul className="divide-y rounded-md border text-sm">
        {enAttente.length === 0 && <li className="px-4 py-3 text-muted-foreground">Aucune inscription en attente.</li>}
        {enAttente.map((e) => (
          <li key={e.id} className="space-y-2 px-4 py-3" data-inscription={e.id}>
            <div className="flex flex-wrap justify-between gap-2">
              <span className="font-medium">{e.email}</span>
              <span className="text-muted-foreground">{e.source} · {formatDateTime(e.createdAt)}</span>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <FormulaireConsole action={approuverInscriptionConsole.bind(null, e.id)} bouton="Approuver" succes="Entreprise créée, propriétaire invité" className="flex flex-wrap items-end gap-2">
                <Input name="nom" required minLength={2} placeholder="Nom de l'entreprise" className="h-8 w-56" />
                <Input name="nomProprietaire" placeholder="Nom du propriétaire" className="h-8 w-48" />
              </FormulaireConsole>
              <FormulaireConsole action={refuserInscriptionConsole.bind(null, e.id)} bouton="Refuser" variante="outline" succes="Inscription refusée" confirmer={`Refuser l'inscription de ${e.email} ?`} />
            </div>
          </li>
        ))}
      </ul>
      {traitees.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm text-muted-foreground">Traitées ({traitees.length})</summary>
          <ul className="mt-2 divide-y rounded-md border text-sm">
            {traitees.map((e) => (
              <li key={e.id} className="flex flex-wrap justify-between gap-2 px-4 py-2">
                <span>{e.email}</span>
                <span className="text-muted-foreground">
                  {e.approuveeLe ? <>approuvée le {formatDateTime(e.approuveeLe)}{e.orgCreeeId && <> · <Link className="underline" href={`/admin/entreprises/${e.orgCreeeId}`}>entreprise</Link></>}</> : `refusée le ${formatDateTime(e.refuseeLe!)}`}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

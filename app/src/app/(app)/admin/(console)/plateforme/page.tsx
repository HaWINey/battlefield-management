import { prisma } from "@/lib/prisma";
import { exigerConsole } from "@/lib/console/garde";
import { lireJournalPlateforme } from "@/lib/console/journal";
import { etatSauvegardes, jobsEnEchec } from "@/lib/console/tableau";
import { etatSante } from "@/lib/sante";
import { PageHeader } from "@/components/page-header";
import { formatDateTime } from "@/lib/utils";
import { TableJournal } from "../entreprises/[id]/onglets/journal";

export const dynamic = "force-dynamic";

const ACTIONS = ["CONSULTATION", "RECHERCHE", "TELECHARGEMENT", "EXPORT", "MODIFICATION", "CONFORMITE_OUVERTURE", "CONFORMITE_REFUS", "SUPPORT_DEBUT", "SUPPORT_FIN", "SUPPORT_ACTION", "SUPPORT_ACTION_REFUSEE"];

/** Journal de la plateforme (immuable) et santé : file des tâches, échecs, sauvegardes (module 13 §3.7). */
export default async function ConsolePlateforme({ searchParams }: { searchParams: { action?: string } }) {
  await exigerConsole();
  const action = ACTIONS.includes(searchParams.action ?? "") ? searchParams.action : undefined;
  const [lignes, orgs, sante, echecs, sauvegardes] = await Promise.all([
    lireJournalPlateforme({ action, limite: 500 }),
    prisma.organization.findMany({ select: { id: true, nom: true } }),
    etatSante(),
    jobsEnEchec(),
    etatSauvegardes(),
  ]);
  const noms = new Map(orgs.map((o) => [o.id, o.nom]));
  return (
    <div className="space-y-8">
      <PageHeader eyebrow="Console de la plateforme" title="Journal et santé" />
      <section className="grid gap-4 text-sm md:grid-cols-3">
        <div className="space-y-1 rounded-md border p-3">
          <h2 className="font-medium">File des tâches</h2>
          <p>{sante.file?.enRetard ?? 0} en retard{sante.file?.plusVieuxRetardMin ? ` (la plus vieille : ${sante.file.plusVieuxRetardMin} min)` : ""}</p>
          <p>{sante.file?.echoues24h ?? 0} en échec (24 h) · {sante.file?.bloques ?? 0} bloquée(s)</p>
          {(sante.integrations ?? []).filter((i) => i.echecs > 0).map((i) => <p key={i.cle} className="text-destructive">{i.cle} : {i.echecs} échec(s) de suite</p>)}
        </div>
        <div className="space-y-1 rounded-md border p-3">
          <h2 className="font-medium">Sauvegardes (démarrage)</h2>
          {!sauvegardes.disponible ? (
            <p className="text-muted-foreground">Dossier des sauvegardes non monté dans ce conteneur.</p>
          ) : (
            <>
              {sauvegardes.fichiers.map((f) => <p key={f.nom}>{formatDateTime(f.date)} · {(f.taille / 1e6).toFixed(1)} Mo</p>)}
              {sauvegardes.libreGo !== null && <p className="text-muted-foreground">Espace libre : {sauvegardes.libreGo} Go</p>}
            </>
          )}
        </div>
        <div className="space-y-1 rounded-md border p-3">
          <h2 className="font-medium">Problèmes</h2>
          {sante.problemes.length === 0 ? <p className="text-success">Aucun.</p> : sante.problemes.map((p) => <p key={p} className="text-destructive">{p}</p>)}
        </div>
      </section>
      {echecs.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-base font-medium">Tâches en échec</h2>
          <ul className="divide-y rounded-md border text-xs">
            {echecs.map((j) => (
              <li key={j.id} className="flex flex-wrap justify-between gap-2 px-3 py-1.5">
                <span>{j.type} · {noms.get(j.organizationId) ?? j.organizationId}</span>
                <span className="text-muted-foreground">{formatDateTime(j.runAt)}{j.erreur ? ` · ${j.erreur.slice(0, 160)}` : ""}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-medium">Journal de la plateforme (immuable)</h2>
          <form action="/admin/plateforme" className="flex gap-2 text-sm">
            <select name="action" defaultValue={action ?? ""} className="h-8 rounded-md border bg-background px-2">
              <option value="">Toutes les actions</option>
              {ACTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
            <button type="submit" className="rounded-md border px-3">Filtrer</button>
          </form>
        </div>
        <TableJournal lignes={lignes} avecEntreprise noms={noms} />
      </section>
    </div>
  );
}

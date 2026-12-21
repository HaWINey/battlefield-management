import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { exigerConsole } from "@/lib/console/garde";
import { COOKIE_CONFORMITE, ConformiteRefusee, RESSOURCES_CONFORMITE, consulter, estRessource, sessionConformite, type RessourceConformite } from "@/lib/console/conformite";
import { PageHeader } from "@/components/page-header";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

/** Consultation EN LECTURE SEULE d'une ressource d'une entreprise (R5) : chaque affichage est journalisé avant la lecture. */
export default async function ConformiteEntreprise({ params, searchParams }: { params: { org: string }; searchParams: { ressource?: string; q?: string } }) {
  const admin = await exigerConsole();
  const sessionId = cookies().get(COOKIE_CONFORMITE)?.value;
  if (!(await sessionConformite(admin.id, sessionId))) redirect("/admin/conformite");
  const org = await prisma.organization.findUnique({ where: { id: params.org }, select: { id: true, nom: true } });
  if (!org) notFound();
  const ressource: RessourceConformite = estRessource(searchParams.ressource) ? searchParams.ressource : "clients";
  let tableau;
  try {
    tableau = await consulter(admin, sessionId, org.id, ressource, { q: searchParams.q });
  } catch (e) {
    if (e instanceof ConformiteRefusee) redirect("/admin/conformite");
    throw e;
  }
  const base = `/admin/conformite/${org.id}`;
  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Mode Conformité — lecture seule" title={org.nom} description="Chaque consultation, recherche, téléchargement et export est inscrit au journal immuable de la plateforme." />
      <nav className="flex flex-wrap gap-1 border-b text-sm">
        {(Object.keys(RESSOURCES_CONFORMITE) as RessourceConformite[]).map((r) => (
          <Link key={r} href={`${base}?ressource=${r}`} className={cn("-mb-px border-b-2 px-3 py-2", r === ressource ? "border-primary font-medium" : "border-transparent text-muted-foreground")}>
            {RESSOURCES_CONFORMITE[r].libelle}
          </Link>
        ))}
      </nav>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <form action={base} className="flex gap-2">
          <input type="hidden" name="ressource" value={ressource} />
          <Input name="q" defaultValue={searchParams.q ?? ""} placeholder="Filtrer" className="h-8 w-64" />
          <button type="submit" className="rounded-md border px-3 text-sm">Filtrer</button>
        </form>
        <form action="/api/plateforme/conformite/export" method="get" className="flex gap-2">
          <input type="hidden" name="org" value={org.id} />
          <input type="hidden" name="ressource" value={ressource} />
          <Input name="motif" required minLength={5} placeholder="Motif de l'export (obligatoire)" className="h-8 w-64" />
          <button type="submit" className="rounded-md border px-3 text-sm">Exporter (CSV)</button>
        </form>
      </div>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-xs" data-conformite={ressource}>
          <thead className="bg-muted/50 text-left text-muted-foreground">
            <tr>
              {tableau.entetes.map((h) => <th key={h} className="px-3 py-2">{h}</th>)}
              {ressource === "documents" && <th className="px-3 py-2">Téléchargement</th>}
            </tr>
          </thead>
          <tbody className="divide-y">
            {tableau.lignes.length === 0 && (
              <tr><td className="px-3 py-3 text-muted-foreground" colSpan={tableau.entetes.length + 1}>Aucune donnée.</td></tr>
            )}
            {tableau.lignes.map((l) => (
              <tr key={l.id}>
                {l.cellules.map((c, i) => <td key={i} className="max-w-md px-3 py-1.5 align-top">{c}</td>)}
                {l.documentId && (
                  <td className="px-3 py-1.5">
                    <form action={`/api/plateforme/conformite/document/${l.documentId}`} method="get" className="flex gap-1">
                      <input type="hidden" name="org" value={org.id} />
                      <Input name="motif" required minLength={5} placeholder="Motif" className="h-7 w-40 text-xs" />
                      <button type="submit" className="rounded border px-2">Télécharger</button>
                    </form>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

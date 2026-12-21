import { AccidentsOuverts } from "@/components/flotte/accidents-ouverts";
import Link from "next/link";
import { requireRole } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { compteurs, correctifsEnRetard, dateLisible, registre } from "@/lib/sst/lecture";
import { LIBELLE_TYPE_SST, TYPES_SST, estAccidentGrave, type TypeSst } from "@/lib/sst/regles";
import { jourQuebec } from "@/lib/projects/calendrier";

export const dynamic = "force-dynamic";
export const metadata = { title: "Santé-sécurité" };

const JOUR = /^\d{4}-\d{2}-\d{2}$/;

/** Bureau : registre complet de santé-sécurité, filtres, compteurs, correctifs en retard, exports pour un inspecteur. */
export default async function PageSanteSecurite({ searchParams }: { searchParams: { du?: string; au?: string; type?: string } }) {
  const user = await requireRole("ADMIN", "OFFICE");
  const aujourdhui = jourQuebec(new Date());
  const du = searchParams.du && JOUR.test(searchParams.du) ? searchParams.du : `${aujourdhui.slice(0, 4)}-01-01`;
  const au = searchParams.au && JOUR.test(searchParams.au) ? searchParams.au : aujourdhui;
  const type = searchParams.type && (TYPES_SST as readonly string[]).includes(searchParams.type) ? searchParams.type : "";
  const [lignes, retard] = await Promise.all([registre(user, { du, au, type }), correctifsEnRetard()]);
  const c = compteurs(lignes);
  const exporter = (format: string) => `/api/sst/export?du=${du}&au=${au}&format=${format}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Santé-sécurité"
        description="Registre des accidents, incidents et premiers secours. Aucune entrée ne se supprime ; une entrée signée se corrige par une note datée."
        stats={[
          { label: "Entrées", valeur: c.total },
          { label: "Accidents", valeur: c.accidents },
          { label: "Arrêts de travail", valeur: c.arrets },
          { label: "Accidents graves", valeur: c.graves, alerte: c.graves > 0 },
          { label: "Non signées", valeur: c.nonSignees, alerte: c.nonSignees > 0 },
          { label: "Correctifs en retard", valeur: retard.length, alerte: retard.length > 0, href: "/sante-securite/enquetes" },
        ]}
      >
        <Button asChild variant="outline"><Link href="/sante-securite/accidents">Accidents de véhicule</Link></Button>
        <Button asChild variant="outline"><Link href="/sante-securite/enquetes">Enquêtes</Link></Button>
        <Button asChild variant="outline"><Link href="/sante-securite/reglages">Réglages</Link></Button>
        <Button asChild><Link href="/m/sst/nouveau">Inscrire un événement</Link></Button>
      </PageHeader>

      <AccidentsOuverts />

      {retard.length ? (
        <section className="space-y-2 rounded-xl border border-warning/50 p-4">
          <h2 className="text-base font-semibold">Correctifs en retard</h2>
          <ul className="space-y-1 text-sm">
            {retard.map((r) => (
              <li key={`${r.enqueteId}-${r.id}`}>
                <Link href={`/sante-securite/enquetes/${r.enqueteId}`} className="underline">{r.description}</Link>
                <span className="text-muted-foreground"> · échéance {r.echeance}{r.responsable ? ` · ${r.responsable}` : " · sans responsable"}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="space-y-3">
        <form className="flex flex-wrap items-end gap-3" method="get">
          <label className="space-y-1 text-sm">
            <span className="block text-muted-foreground">Du</span>
            <input type="date" name="du" defaultValue={du} className="h-10 rounded-md border bg-background px-2" />
          </label>
          <label className="space-y-1 text-sm">
            <span className="block text-muted-foreground">Au</span>
            <input type="date" name="au" defaultValue={au} className="h-10 rounded-md border bg-background px-2" />
          </label>
          <label className="space-y-1 text-sm">
            <span className="block text-muted-foreground">Type</span>
            <select name="type" defaultValue={type} className="h-10 rounded-md border bg-background px-2">
              <option value="">Tous</option>
              {TYPES_SST.map((t) => (
                <option key={t} value={t}>{LIBELLE_TYPE_SST[t]}</option>
              ))}
            </select>
          </label>
          <Button type="submit" variant="secondary">Filtrer</Button>
          <div className="ml-auto flex gap-2">
            <Button asChild variant="outline"><a href={exporter("pdf")}>Exporter en PDF</a></Button>
            <Button asChild variant="outline"><a href={exporter("csv")}>Exporter en CSV</a></Button>
          </div>
        </form>

        {lignes.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucune entrée pour cette période.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left">
                <tr>
                  <th className="p-2">N°</th>
                  <th className="p-2">Date</th>
                  <th className="p-2">Type</th>
                  <th className="p-2">Travailleur</th>
                  <th className="p-2">Arrêt</th>
                  <th className="p-2">Grave</th>
                  <th className="p-2">Signée</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {lignes.map((e) => (
                  <tr key={e.id} className="hover:bg-muted/30">
                    <td className="p-2"><Link href={`/sante-securite/registre/${e.id}`} className="font-medium underline">{e.numero}</Link></td>
                    <td className="p-2">{dateLisible(e.date)}</td>
                    <td className="p-2">{LIBELLE_TYPE_SST[e.type as TypeSst] ?? e.type}</td>
                    <td className="p-2">{e.travailleurNom}</td>
                    <td className="p-2">{e.arretTravail ? "Oui" : ""}</td>
                    <td className="p-2">{estAccidentGrave(e.casGraves) ? <span className="font-semibold text-destructive">Oui</span> : ""}</td>
                    <td className="p-2">{e.signedAt ? "Oui" : <span className="text-warning">Non</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

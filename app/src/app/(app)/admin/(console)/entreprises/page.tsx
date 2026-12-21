import Link from "next/link";
import { exigerConsole } from "@/lib/console/garde";
import { listeEntreprises } from "@/lib/console/tableau";
import { PageHeader } from "@/components/page-header";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { TableauDonnees } from "@/components/ui/tableau-donnees";
import { formatDateTime } from "@/lib/utils";
import { LIBELLE_STATUT } from "./statuts";

export const dynamic = "force-dynamic";

const TRIS = [
  ["nom", "Nom"],
  ["creation", "Création"],
  ["activite", "Dernière activité"],
  ["cout", "Coût IA"],
  ["utilisateurs", "Utilisateurs"],
] as const;

/** Entreprises de la plateforme (module 13 §3.2) : recherche, filtre de statut, tri. */
export default async function ConsoleEntreprises({ searchParams }: { searchParams: { q?: string; tri?: string; statut?: string } }) {
  await exigerConsole();
  const lignes = await listeEntreprises(searchParams);
  const lien = (p: Record<string, string | undefined>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ q: searchParams.q, statut: searchParams.statut, tri: searchParams.tri, ...p })) if (v) u.set(k, v);
    return `/admin/entreprises?${u.toString()}`;
  };
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Console de la plateforme" title="Entreprises" description={`${lignes.length} entreprise(s)`} />
      <form className="flex flex-wrap items-end gap-2" action="/admin/entreprises">
        <Input name="q" defaultValue={searchParams.q ?? ""} placeholder="Rechercher par nom" className="max-w-xs" />
        <select name="statut" defaultValue={searchParams.statut ?? ""} className="h-9 rounded-md border bg-background px-2 text-sm">
          <option value="">Tous les statuts</option>
          {Object.entries(LIBELLE_STATUT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        {searchParams.tri && <input type="hidden" name="tri" value={searchParams.tri} />}
        <Button type="submit" size="sm" variant="secondary">Filtrer</Button>
      </form>
      <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
        Trier :
        {TRIS.map(([k, v]) => (
          <Link key={k} href={lien({ tri: k })} className={(searchParams.tri ?? "nom") === k ? "font-semibold text-foreground" : "hover:underline"}>{v}</Link>
        ))}
      </div>
      {/* Ordre initial = tri serveur choisi ci-dessus ; les en-têtes retrient sur place. */}
      <TableauDonnees
        data-tableau="entreprises"
        exportCsv="entreprises"
        vide="Aucune entreprise pour ces filtres."
        colonnes={[
          { cle: "nom", titre: "Nom" },
          { cle: "statut", titre: "Statut" },
          { cle: "utilisateurs", titre: "Utilisateurs", type: "nombre", total: "somme" },
          { cle: "coutIa", titre: "Coût IA du mois", type: "nombre", suffixe: "$ US", total: "somme" },
          { cle: "activite", titre: "Dernière activité", type: "dateHeure", secondaire: true },
          { cle: "creee", titre: "Créée le", secondaire: true },
        ]}
        lignes={lignes.map((o) => ({
          id: o.id,
          href: `/admin/entreprises/${o.id}`,
          cellules: {
            nom: {
              v: o.nom,
              aff: <span data-entreprise={o.id}>{o.nom}{o.estOperateur && <span className="ml-2 text-xs font-normal text-muted-foreground">(opératrice)</span>}</span>,
            },
            statut: `${LIBELLE_STATUT[o.statut]}${o.statut === "ESSAI" && o.finEssaiLe ? ` (fin ${formatDateTime(o.finEssaiLe)})` : ""}`,
            utilisateurs: o.utilisateurs,
            coutIa: { v: o.coutIaMois, aff: <span className="whitespace-nowrap tabular-nums">{o.coutIaMois.toFixed(2)} $ US</span> },
            activite: { v: o.derniereActivite ? o.derniereActivite.toISOString() : null, aff: o.derniereActivite ? formatDateTime(o.derniereActivite) : "—" },
            creee: o.createdAt.toISOString().slice(0, 10),
          },
        }))}
      />
    </div>
  );
}

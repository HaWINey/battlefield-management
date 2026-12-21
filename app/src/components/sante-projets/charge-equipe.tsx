import Link from "next/link";
import { chargeEquipe } from "@/lib/projects/charge";
import { cn } from "@/lib/utils";

const entete = (j: string) => {
  const d = new Date(`${j}T12:00:00Z`);
  return { jour: d.toLocaleDateString("fr-CA", { weekday: "short", timeZone: "UTC" }).replace(".", ""), date: d.getUTCDate() };
};

/**
 * Charge de l'équipe des 14 prochains jours : grille personnes × jours (fins de semaine et fériés grisés, conflits en
 * rouge, jours ouvrables libres en pointillé). Composant SERVEUR (à monter sur /planification ou /equipe, ADMIN / OFFICE).
 */
export async function ChargeEquipe({ nbJours = 14 }: { nbJours?: number }) {
  const c = await chargeEquipe({ nbJours }).catch(() => null);
  if (!c) return null;
  return (
    <div className="rounded-lg border bg-card p-4" data-charge-equipe>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold">Charge de l&apos;équipe ({c.jours.length} jours)</p>
        <p className="text-xs text-muted-foreground">
          {c.conflits.length ? <span className="font-medium text-destructive">{c.conflits.length} conflit{c.conflits.length > 1 ? "s" : ""}</span> : "Aucun conflit"}
          {" · "}
          {c.joursVides.length ? `${c.joursVides.length} jour${c.joursVides.length > 1 ? "s" : ""} ouvrable${c.joursVides.length > 1 ? "s" : ""} sans chantier` : "aucun jour ouvrable vide"}
        </p>
      </div>
      {c.personnes.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">Personne d&apos;assigné aux tâches des prochains jours.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr>
                <th className="sticky left-0 bg-card py-1 pr-2 text-left font-normal text-muted-foreground">Personne</th>
                {c.jours.map((j) => {
                  const e = entete(j.jour);
                  return (
                    <th key={j.jour} className={cn("min-w-[4.5rem] px-0.5 py-1 text-center font-normal", !j.ouvrable && "text-muted-foreground/60", c.joursVides.includes(j.jour) && "text-warning")}>
                      <span className="block capitalize">{e.jour}</span>
                      <span className="block font-medium">{e.date}</span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {c.personnes.map((p) => (
                <tr key={p.cle} className="border-t">
                  <td className="sticky left-0 whitespace-nowrap bg-card py-1 pr-2">
                    {p.nom}
                    {p.type === "SOUS_TRAITANT" && <span className="ml-1 text-muted-foreground">(s.-t.)</span>}
                  </td>
                  {p.cases.map((x, i) => {
                    const ouvrable = c.jours[i].ouvrable;
                    return (
                      <td key={x.jour} className={cn("h-9 px-0.5 py-0.5 align-top", !ouvrable && "bg-muted/60")} data-conflit={x.conflit || undefined}>
                        {x.chantiers.length > 0 ? (
                          <div className={cn("flex h-full flex-col gap-0.5 rounded px-1 py-0.5", x.conflit ? "bg-destructive-doux text-destructive ring-1 ring-destructive" : "bg-primary/10")} title={x.chantiers.map((y) => y.projet).join(" + ")}>
                            {x.chantiers.map((y) => (
                              <Link key={y.projectId} href={`/projets/${y.projectId}`} className="truncate hover:underline">{y.projet}</Link>
                            ))}
                          </div>
                        ) : x.indispo ? (
                          <div className="h-full truncate rounded bg-muted px-1 py-0.5 text-muted-foreground" title={x.indispo}>{x.indispo}</div>
                        ) : ouvrable && p.type === "EMPLOYE" ? (
                          <div className="h-full rounded border border-dashed border-muted-foreground/30" title="Libre" />
                        ) : null}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

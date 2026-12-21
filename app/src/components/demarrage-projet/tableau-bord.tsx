import Link from "next/link";
import { CalendarClock, PiggyBank, ShoppingCart } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCAD } from "@/lib/utils";
import type { LigneAchat } from "@/lib/projects/lecture";
import { fmtJour, fmtQuantite } from "./libelles";

/**
 * Module 16 — trois blocs compacts du tableau de bord (données de `tableauDemarrage()`) : à commander cette semaine
 * (tous projets, retards en rouge), dépôts attendus, dates à confirmer. Un bloc vide n'est pas affiché ; montants
 * réservés aux rôles des finances.
 */
export interface DonneesTableauDemarrage {
  aCommander: LigneAchat[];
  depotsAttendus: { projectId: string; projet: string; montant: number; dateLimite: string | null }[];
  datesAConfirmer: { projectId: string; projet: string; dateDebutPrevue: string | null }[];
}

const MAX = 8;

export function BlocsDemarrage({ d, showFinance, aujourdhui }: { d: DonneesTableauDemarrage; showFinance: boolean; aujourdhui: string }) {
  const blocs = [d.aCommander.length > 0, d.depotsAttendus.length > 0, d.datesAConfirmer.length > 0].filter(Boolean).length;
  if (!blocs) return null;

  // À commander : par projet (lien vers sa liste d'achat), retards d'abord.
  const parProjet = new Map<string, { projet: string; lignes: LigneAchat[] }>();
  for (const l of d.aCommander) {
    const g = parProjet.get(l.projectId) ?? { projet: l.projet, lignes: [] };
    g.lignes.push(l);
    parProjet.set(l.projectId, g);
  }
  const projets = [...parProjet.entries()].sort(([, a], [, b]) => Number(b.lignes.some((l) => l.enRetard)) - Number(a.lignes.some((l) => l.enRetard)));

  return (
    <div className={`grid gap-6 ${blocs >= 3 ? "lg:grid-cols-3" : blocs === 2 ? "lg:grid-cols-2" : ""}`} data-blocs-demarrage>
      {d.aCommander.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <ShoppingCart className="h-4 w-4 text-primary" /> À commander cette semaine
              <span className="ml-auto text-xs font-normal text-muted-foreground">{d.aCommander.length} article{d.aCommander.length > 1 ? "s" : ""}</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {projets.slice(0, MAX).map(([id, g]) => (
              <div key={id}>
                <Link href={`/projets/${id}?onglet=achats`} className="text-sm font-medium hover:underline">{g.projet}</Link>
                <ul className="mt-0.5 space-y-0.5">
                  {g.lignes.slice(0, 4).map((l) => (
                    <li key={l.id} className={`flex justify-between gap-2 text-xs ${l.enRetard ? "font-medium text-destructive" : "text-muted-foreground"}`}>
                      <span className="min-w-0 truncate">{l.description} · {fmtQuantite(l.quantite)} {l.unite}{l.fournisseur ? ` · ${l.fournisseur}` : ""}</span>
                      <span className="shrink-0">{l.enRetard ? "en retard · " : ""}{fmtJour(l.dateCommandeAuPlusTard, "jour")}</span>
                    </li>
                  ))}
                  {g.lignes.length > 4 && <li className="text-xs text-muted-foreground">+ {g.lignes.length - 4} autre{g.lignes.length - 4 > 1 ? "s" : ""}</li>}
                </ul>
              </div>
            ))}
            {projets.length > MAX && <p className="text-xs text-muted-foreground">+ {projets.length - MAX} autre(s) projet(s)</p>}
          </CardContent>
        </Card>
      )}

      {d.depotsAttendus.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <PiggyBank className="h-4 w-4 text-primary" /> Dépôts attendus
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {d.depotsAttendus.slice(0, MAX).map((x) => {
                const retard = !!x.dateLimite && x.dateLimite < aujourdhui;
                return (
                  <li key={x.projectId} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                    <Link href={`/projets/${x.projectId}?onglet=demarrage`} className="min-w-0 truncate hover:underline">{x.projet}</Link>
                    <span className={`shrink-0 text-xs ${retard ? "font-medium text-destructive" : "text-muted-foreground"}`}>
                      {showFinance ? `${formatCAD(x.montant)} · ` : ""}{retard ? "en retard depuis le " : "d'ici le "}{fmtJour(x.dateLimite, "jour")}
                    </span>
                  </li>
                );
              })}
            </ul>
            {d.depotsAttendus.length > MAX && <p className="mt-1 text-xs text-muted-foreground">+ {d.depotsAttendus.length - MAX} autre(s)</p>}
          </CardContent>
        </Card>
      )}

      {d.datesAConfirmer.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <CalendarClock className="h-4 w-4 text-primary" /> Dates à confirmer
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {d.datesAConfirmer.slice(0, MAX).map((x) => (
                <li key={x.projectId} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                  <Link href={`/projets/${x.projectId}?onglet=demarrage`} className="min-w-0 truncate hover:underline">{x.projet}</Link>
                  <span className="shrink-0 text-xs text-muted-foreground">prévue le {fmtJour(x.dateDebutPrevue, "jour")}</span>
                </li>
              ))}
            </ul>
            {d.datesAConfirmer.length > MAX && <p className="mt-1 text-xs text-muted-foreground">+ {d.datesAConfirmer.length - MAX} autre(s)</p>}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

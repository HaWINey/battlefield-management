import Link from "next/link";
import { ExternalLink, TriangleAlert } from "lucide-react";
import { listeCampagnes, type CampagneListe } from "@/server/campagnes-pub";
import { getIdentite } from "@/lib/organisation/parametres";
import { Card, CardContent } from "@/components/ui/card";
import { formatDateTime } from "@/lib/utils";
import { COULEUR_PLATEFORME, Delta, MiniCourbe, PastillePlateforme, PastilleStatut, argent, budget, lienDetail, nb, pct } from "./campagnes-ui";

/** Bloc « Campagnes pub » : une ligne par campagne Meta + Google, cliquable vers sa page détail. */
export async function CampagnesPub({ jours }: { jours: number }) {
  const identite = await getIdentite();
  const l = await listeCampagnes(jours, identite.courriel);
  if (l.principales.length === 0 && l.autres.length === 0) {
    return (
      <Card>
        <CardContent className="p-4 text-sm text-muted-foreground" data-campagnes-vide>
          Aucune campagne synchronisée. Connectez Meta / Google Ads dans la page{" "}
          <Link href="/marketing" className="text-primary hover:underline">Marketing</Link>.
        </CardContent>
      </Card>
    );
  }
  return (
    <Card data-campagnes>
      <CardContent className="p-0">
        <div className="hidden grid-cols-[minmax(0,1fr)_7rem_7.5rem_5rem_6rem_6rem_1.5rem] items-center gap-3 border-b px-4 py-2 text-xs text-muted-foreground lg:grid">
          <span>Campagne</span>
          <span className="text-right">Dépense</span>
          <span className="text-right">Budget</span>
          <span className="text-right">Leads</span>
          <span className="text-right">Coût / lead</span>
          <span className="text-right">{l.pas === 1 ? "Par jour" : "Par semaine"}</span>
          <span />
        </div>
        <ul className="divide-y">
          {l.principales.map((c) => (
            <Ligne key={`${c.plateforme}|${c.id}`} c={c} jours={jours} />
          ))}
        </ul>
        {l.autres.length > 0 && (
          <details className="border-t" data-campagnes-autres>
            <summary className="cursor-pointer px-4 py-2.5 text-sm text-muted-foreground hover:text-foreground">
              {l.autres.length} autre{l.autres.length > 1 ? "s" : ""} campagne{l.autres.length > 1 ? "s" : ""} (en pause ou terminée{l.autres.length > 1 ? "s" : ""}, rien dépensé sur la période)
            </summary>
            <ul className="divide-y border-t">
              {l.autres.map((c) => (
                <Ligne key={`${c.plateforme}|${c.id}`} c={c} jours={jours} />
              ))}
            </ul>
          </details>
        )}
        <p className="border-t px-4 py-2 text-xs text-muted-foreground">
          {l.derniereSync ? `Synchronisé le ${formatDateTime(l.derniereSync)} · ` : ""}Meta et Google Ads toutes les 3 heures · cliquez une campagne pour ses variantes
        </p>
      </CardContent>
    </Card>
  );
}

function Ligne({ c, jours }: { c: CampagneListe; jours: number }) {
  const label = c.plateforme === "GOOGLE" ? "conv." : "leads";
  return (
    <li className="group relative" data-campagne={c.id}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-4 py-3 transition-colors group-hover:bg-muted/40 lg:grid-cols-[minmax(0,1fr)_7rem_7.5rem_5rem_6rem_6rem_1.5rem]">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <PastillePlateforme p={c.plateforme} />
            <Link href={lienDetail(c.plateforme, c.id, jours)} className="min-w-0 truncate font-medium after:absolute after:inset-0 hover:underline">
              {c.nom}
            </Link>
          </div>
          <PastilleStatut s={c.statut} className="mt-1" />
          {c.alertes.length > 0 && (
            <p className="mt-1 flex items-start gap-1 text-xs font-medium text-warning" data-alertes>
              <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {c.alertes.join(" · ")}
            </p>
          )}
        </div>
        {/* Mobile : résumé à droite + ligne de chiffres */}
        <div className="text-right lg:hidden">
          <p className="font-semibold tabular-nums">{argent(c.depense)}</p>
          <p className="text-xs text-muted-foreground tabular-nums">{budget(c.budgetJour, c.budgetTotal)}</p>
        </div>
        <div className="col-span-2 flex items-center justify-between gap-3 text-xs text-muted-foreground lg:hidden">
          <span className="tabular-nums">
            {nb(c.leads)} {label} · {argent(c.cpl)} / lead · CTR {pct(c.ctr)}
          </span>
          <MiniCourbe serie={c.serie} couleur={COULEUR_PLATEFORME[c.plateforme]} />
        </div>
        {/* Bureau : colonnes */}
        <div className="hidden text-right lg:block">
          <p className="font-semibold tabular-nums">{argent(c.depense)}</p>
          <Delta actuel={c.depense} precedent={c.precedent.depense} sens="neutre" />
        </div>
        <p className="hidden text-right text-sm tabular-nums text-muted-foreground lg:block">{budget(c.budgetJour, c.budgetTotal)}</p>
        <div className="hidden text-right lg:block">
          <p className="tabular-nums">{nb(c.leads)}</p>
          <Delta actuel={c.leads} precedent={c.precedent.leads} />
        </div>
        <p className="hidden text-right tabular-nums lg:block">{argent(c.cpl)}</p>
        <div className="hidden justify-end lg:flex">
          <MiniCourbe serie={c.serie} couleur={COULEUR_PLATEFORME[c.plateforme]} />
        </div>
        <a
          href={c.lien}
          target="_blank"
          rel="noreferrer"
          title={`Ouvrir dans ${c.plateforme === "META" ? "le Gestionnaire de publicités" : "Google Ads"}`}
          className="relative z-10 hidden justify-end rounded p-0.5 text-muted-foreground hover:text-primary lg:flex"
          data-lien-externe
        >
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>
    </li>
  );
}

export function CampagnesPubChargement() {
  return (
    <Card aria-busy>
      <CardContent className="space-y-3 p-4">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-10 animate-pulse rounded bg-muted" />
        ))}
      </CardContent>
    </Card>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, TriangleAlert } from "lucide-react";
import { requireRole } from "@/lib/session";
import { PERIODES, lirePeriode } from "@/lib/marketing/entonnoir";
import type { Plateforme } from "@/lib/marketing/campagnes";
import { detailCampagne, type DetailCampagne } from "@/server/campagnes-pub";
import { getIdentite } from "@/lib/organisation/parametres";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { cn, formatCAD, formatDateTime } from "@/lib/utils";
import {
  BarresJour,
  COULEUR_PLATEFORME,
  Delta,
  PastillePlateforme,
  PastilleStatut,
  argent,
  budget,
  lienDetail,
  nb,
  pct,
} from "../../../campagnes-ui";

export const dynamic = "force-dynamic";

const PLATEFORMES: Record<string, Plateforme> = { meta: "META", google: "GOOGLE" };
const libellePeriode = (j: number) => (j === 365 ? "12 mois" : `${j} jours`);
const date = (d: Date) => new Intl.DateTimeFormat("fr-CA", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Toronto" }).format(d);

export default async function DetailCampagnePage({ params, searchParams }: { params: { plateforme: string; id: string }; searchParams?: { p?: string } }) {
  await requireRole("ADMIN", "OFFICE");
  const plateforme = PLATEFORMES[params.plateforme];
  if (!plateforme) notFound();
  const id = decodeURIComponent(params.id);
  const jours = lirePeriode(searchParams?.p);
  const identite = await getIdentite();
  const d = await detailCampagne(plateforme, id, jours, identite.courriel);
  if (!d) notFound();
  const nomOutil = plateforme === "META" ? "le Gestionnaire de publicités" : "Google Ads";

  return (
    <div>
      <PageHeader
        eyebrow={`${plateforme === "META" ? "Meta Ads" : "Google Ads"} · campagne`}
        title={d.nom}
        description={
          <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
            <PastillePlateforme p={plateforme} />
            <PastilleStatut s={d.statut} />
            {d.objectif && <span className="text-xs text-muted-foreground">{libelleObjectif(d.objectif)}</span>}
            {d.derniereSync && <span className="text-xs text-muted-foreground">synchronisé le {formatDateTime(d.derniereSync)}</span>}
          </span>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 rounded-lg border bg-background p-1" data-periodes>
            {PERIODES.map((n) => (
              <Link
                key={n}
                href={lienDetail(plateforme, id, n)}
                className={cn(
                  "rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors sm:px-3",
                  n === jours ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
                )}
              >
                {n === 365 ? "12 mois" : `${n} j`}
              </Link>
            ))}
          </div>
          <a
            href={d.lien}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            data-lien-plateforme
          >
            Ouvrir dans {plateforme === "META" ? "Meta" : "Google Ads"} <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </PageHeader>

      <Link href={`/marketing-analyse?p=${jours}#campagnes`} className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Toutes les campagnes
      </Link>

      <div className="space-y-8">
        <OuOnEnEst d={d} />

        <section data-kpis>
          <Titre>
            Les {libellePeriode(jours)}
            <span className="ml-2 font-normal normal-case tracking-normal">(comparé aux {libellePeriode(jours)} précédents)</span>
          </Titre>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            <Kpi nom="Dépense" val={formatCAD(d.courant.depense)} delta={<Delta actuel={d.courant.depense} precedent={d.precedent.depense} sens="neutre" />} />
            <Kpi nom="Impressions" val={nb(d.courant.impressions)} delta={<Delta actuel={d.courant.impressions} precedent={d.precedent.impressions} />} />
            <Kpi nom="Clics" val={nb(d.courant.clics)} delta={<Delta actuel={d.courant.clics} precedent={d.precedent.clics} />} />
            <Kpi nom="Taux de clic" val={pct(d.courant.ctr)} delta={<Delta actuel={d.courant.ctr} precedent={d.precedent.ctr} />} />
            <Kpi nom="Coût par clic" val={argent(d.courant.cpc)} delta={<Delta actuel={d.courant.cpc} precedent={d.precedent.cpc} sens="moins" />} />
            <Kpi nom={plateforme === "GOOGLE" ? "Conversions" : "Leads"} val={nb(d.courant.leads)} delta={<Delta actuel={d.courant.leads} precedent={d.precedent.leads} />} />
            <Kpi nom="Coût par lead" val={argent(d.courant.cpl)} delta={<Delta actuel={d.courant.cpl} precedent={d.precedent.cpl} sens="moins" />} />
          </div>
        </section>

        <section>
          <Titre>Dépense {d.serie.pas === 1 ? "par jour" : "par semaine"}</Titre>
          <Card>
            <CardContent className="pt-6">
              {d.courant.depense === 0 && d.courant.impressions === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">Rien de dépensé sur les {libellePeriode(jours)}.</p>
              ) : (
                <BarresJour depense={d.serie.depense} leads={d.serie.leads} debut={d.serie.debut} pas={d.serie.pas} couleur={COULEUR_PLATEFORME[plateforme]} />
              )}
            </CardContent>
          </Card>
        </section>

        <section data-variantes>
          <Titre>
            Variantes
            <span className="ml-2 font-normal normal-case tracking-normal">
              · {d.libelleEnsembles} et {d.libellePubs}, triés par dépense sur la période
            </span>
          </Titre>
          {d.ensembles.length === 0 ? (
            <Card>
              <CardContent className="p-4 text-sm text-muted-foreground">
                {d.aDetail ? "Aucune variante n'a dépensé sur la période." : "Le détail par variante apparaîtra après la prochaine synchronisation."}
              </CardContent>
            </Card>
          ) : (
            <Variantes d={d} nomOutil={nomOutil} />
          )}
        </section>
      </div>
    </div>
  );
}

function Titre({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">{children}</h2>;
}

function Kpi({ nom, val, delta }: { nom: string; val: string; delta?: React.ReactNode }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs text-muted-foreground">{nom}</p>
        <div className="flex flex-wrap items-baseline gap-x-1.5">
          <p className="text-lg font-bold tabular-nums">{val}</p>
          {delta}
        </div>
      </CardContent>
    </Card>
  );
}

function Barre({ pct, ton = "normal" }: { pct: number; ton?: "normal" | "alerte" }) {
  return (
    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
      <div className={cn("h-full rounded-full", ton === "alerte" ? "bg-warning" : "bg-primary")} style={{ width: `${Math.min(100, Math.max(pct > 0 ? 2 : 0, pct))}%` }} />
    </div>
  );
}

function OuOnEnEst({ d }: { d: DetailCampagne }) {
  const a = d.avancement;
  return (
    <section data-avancement>
      <Titre>Où on en est</Titre>
      <Card>
        <CardContent className="grid grid-cols-1 gap-5 pt-6 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-xs text-muted-foreground">Dépensé depuis le début</p>
            <p className="text-2xl font-bold tabular-nums">{argent(d.depenseTotale)}</p>
            {a.pctBudget !== null && (
              <>
                <Barre pct={a.pctBudget} ton={a.pctBudget >= 90 ? "alerte" : "normal"} />
                <p className="mt-1 text-xs text-muted-foreground">
                  {a.pctBudget} % du budget de {argent(d.budgetTotal)}
                </p>
              </>
            )}
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Budget</p>
            <p className="text-2xl font-bold tabular-nums">{budget(d.budgetJour, d.budgetTotal)}</p>
            {d.budgetJour !== null && d.budgetTotal === null && <p className="mt-1 text-xs text-muted-foreground">≈ {formatCAD(d.budgetJour * 30.4)} par mois au maximum</p>}
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Rythme (7 derniers jours)</p>
            <p className="text-2xl font-bold tabular-nums">{formatCAD(a.moyenne7j)} / jour</p>
            {a.pctRythme !== null && (
              <>
                <Barre pct={a.pctRythme} />
                <p className="mt-1 text-xs text-muted-foreground">
                  {a.pctRythme} % du budget quotidien utilisé
                </p>
              </>
            )}
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Diffusion</p>
            <p className="text-2xl font-bold tabular-nums">{a.joursDiffusion !== null ? `${a.joursDiffusion} jour${a.joursDiffusion > 1 ? "s" : ""}` : "—"}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {d.debutDiffusion ? `depuis le ${date(d.debutDiffusion)}` : ""}
              {d.finDiffusion ? ` · fin le ${date(d.finDiffusion)}` : " · sans date de fin"}
              {a.joursRestants !== null ? ` (${a.joursRestants} j restants)` : ""}
            </p>
          </div>
        </CardContent>
      </Card>
    </section>
  );
}

function Alerte({ texte }: { texte: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded bg-warning/15 px-1.5 py-0.5 text-2xs font-medium text-warning" data-alerte>
      <TriangleAlert className="h-3 w-3" /> {texte}
    </span>
  );
}

type Ens = DetailCampagne["ensembles"][number];
type Pub = Ens["pubs"][number];

function Chiffres({ v, gras = false }: { v: Ens | Pub; gras?: boolean }) {
  return (
    <>
      <td className={cn("py-2 pr-3 text-right tabular-nums", gras && "font-semibold")}>{formatCAD(v.depense)}</td>
      <td className="w-28 py-2 pr-3">
        <div className="flex items-center gap-2">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, v.part)}%` }} />
          </div>
          <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">{pct(v.part)}</span>
        </div>
      </td>
      <td className="py-2 pr-3 text-right tabular-nums">{nb(v.impressions)}</td>
      <td className="py-2 pr-3 text-right tabular-nums">{nb(v.clics)}</td>
      <td className="py-2 pr-3 text-right tabular-nums">{pct(v.ctr)}</td>
      <td className="py-2 pr-3 text-right tabular-nums">{argent(v.cpc)}</td>
      <td className="py-2 pr-3 text-right tabular-nums">{nb(v.leads)}</td>
      <td className="py-2 pr-3 text-right tabular-nums">{argent(v.cpl)}</td>
    </>
  );
}

function LienExterne({ href, nomOutil }: { href: string; nomOutil: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" title={`Ouvrir dans ${nomOutil}`} className="inline-flex rounded p-1 text-muted-foreground hover:bg-muted hover:text-primary">
      <ExternalLink className="h-3.5 w-3.5" />
    </a>
  );
}

function Miniature({ src }: { src: string | null }) {
  if (!src) return <span className="h-10 w-10 shrink-0 rounded bg-muted" />;
  // eslint-disable-next-line @next/next/no-img-element -- visuel servi par le CDN de Meta (adresse signée, change à chaque synchro)
  return <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-10 w-10 shrink-0 rounded object-cover" />;
}

function Variantes({ d, nomOutil }: { d: DetailCampagne; nomOutil: string }) {
  const leads = d.plateforme === "GOOGLE" ? "Conv." : "Leads";
  return (
    <>
      <Card className="hidden md:block">
        <CardContent className="overflow-x-auto pt-4">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-2 pr-3 font-medium">{d.libelleEnsemble} / {d.libellePub.toLowerCase()}</th>
                <th className="py-2 pr-3 text-right font-medium">Dépense</th>
                <th className="py-2 pr-3 font-medium">Part</th>
                <th className="py-2 pr-3 text-right font-medium">Impr.</th>
                <th className="py-2 pr-3 text-right font-medium">Clics</th>
                <th className="py-2 pr-3 text-right font-medium">CTR</th>
                <th className="py-2 pr-3 text-right font-medium">CPC</th>
                <th className="py-2 pr-3 text-right font-medium">{leads}</th>
                <th className="py-2 pr-3 text-right font-medium">Coût / lead</th>
                <th className="py-2" />
              </tr>
            </thead>
            {d.ensembles.map((e) => (
              <tbody key={e.id} className="border-b last:border-0" data-ensemble={e.id}>
                <tr className="bg-muted/30">
                  <td className="py-2 pr-3">
                    <p className="font-semibold">{e.nom}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <PastilleStatut s={e.statut} />
                      {e.alerte && <Alerte texte={e.alerte} />}
                    </div>
                  </td>
                  <Chiffres v={e} gras />
                  <td className="py-2 text-right">
                    <LienExterne href={e.lien} nomOutil={nomOutil} />
                  </td>
                </tr>
                {e.pubs.map((p) => (
                  <tr key={p.id} data-pub={p.id}>
                    <td className="py-2 pl-4 pr-3">
                      <div className="flex items-center gap-3">
                        {d.plateforme === "META" && <Miniature src={p.miniature} />}
                        <div className="min-w-0">
                          <p className="truncate">{p.nom}</p>
                          {p.texte && <p className="max-w-md truncate text-xs text-muted-foreground">{p.texte}</p>}
                          <div className="flex flex-wrap items-center gap-2">
                            <PastilleStatut s={p.statut} />
                            {p.alerte && <Alerte texte={p.alerte} />}
                          </div>
                        </div>
                      </div>
                    </td>
                    <Chiffres v={p} />
                    <td className="py-2 text-right">
                      <LienExterne href={p.lien} nomOutil={nomOutil} />
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </CardContent>
      </Card>

      <div className="space-y-3 md:hidden" data-variantes-mobile>
        {d.ensembles.map((e) => (
          <Card key={e.id}>
            <CardContent className="space-y-3 p-4">
              <FicheVariante v={e} lien={e.lien} nomOutil={nomOutil} leads={leads} gras />
              {e.pubs.map((p) => (
                <div key={p.id} className="border-t pt-3">
                  <div className="flex gap-3">
                    {d.plateforme === "META" && <Miniature src={p.miniature} />}
                    <div className="min-w-0 flex-1">
                      <FicheVariante v={p} lien={p.lien} nomOutil={nomOutil} leads={leads} />
                    </div>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        ))}
      </div>
    </>
  );
}

function FicheVariante({ v, lien, nomOutil, leads, gras = false }: { v: Ens | Pub; lien: string; nomOutil: string; leads: string; gras?: boolean }) {
  return (
    <div>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className={cn("truncate", gras && "font-semibold")}>{v.nom}</p>
          {v.texte && <p className="truncate text-xs text-muted-foreground">{v.texte}</p>}
        </div>
        <LienExterne href={lien} nomOutil={nomOutil} />
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <PastilleStatut s={v.statut} />
        {v.alerte && <Alerte texte={v.alerte} />}
      </div>
      <p className="mt-1.5 text-sm tabular-nums">
        <span className="font-semibold">{formatCAD(v.depense)}</span>
        <span className="text-muted-foreground"> · {pct(v.part)} du budget · {nb(v.clics)} clics · {nb(v.leads)} {leads.toLowerCase()} · {argent(v.cpl)} / lead</span>
      </p>
    </div>
  );
}

function libelleObjectif(o: string): string {
  const noms: Record<string, string> = {
    OUTCOME_LEADS: "Objectif : prospects",
    OUTCOME_TRAFFIC: "Objectif : trafic",
    OUTCOME_AWARENESS: "Objectif : notoriété",
    OUTCOME_ENGAGEMENT: "Objectif : interactions",
    OUTCOME_SALES: "Objectif : ventes",
    SEARCH: "Réseau de Recherche",
    PERFORMANCE_MAX: "Performance Max",
    DISPLAY: "Display",
    VIDEO: "Vidéo",
  };
  return noms[o] ?? o;
}

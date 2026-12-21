import Link from "next/link";
import { cache } from "react";
import { ArrowRight, CalendarClock, ExternalLink, Megaphone, TriangleAlert } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { ecart } from "@/lib/marketing/entonnoir";
import type { Indicateur } from "@/lib/marketing/reseaux";
import { getIdentite } from "@/lib/organisation/parametres";
import { statsReseaux, type CanalSocial, type MetaAdsStats, type TotauxPub } from "@/server/reseaux-sociaux";
import { cn, formatCAD } from "@/lib/utils";

/** Une seule lecture par affichage de page : la section Publicité et la section Réseaux partagent les mêmes données. */
const statsPage = cache(statsReseaux);

const nb = (n: number | null, taux = false) =>
  n === null ? "—" : taux ? `${new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 1 }).format(n * 100)} %` : new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 0 }).format(n);

const COULEURS: Record<string, string> = {
  facebook: "#1877F2",
  instagram: "#E1306C",
  tiktok: "#111111",
  "linkedin-page": "#0A66C2",
  linkedin: "#0A66C2",
};

function Delta({ actuel, precedent }: { actuel: number | null; precedent: number | null }) {
  if (actuel === null || precedent === null) return null;
  const d = ecart(actuel, precedent);
  if (d === null) return null;
  return (
    <span className={cn("text-xs font-medium tabular-nums", d > 0 ? "text-success" : d < 0 ? "text-destructive" : "text-muted-foreground")}>
      {d > 0 ? "+" : ""}
      {d} %
    </span>
  );
}

/** Mini-courbe SVG des points quotidiens (aucune dépendance). */
function Courbe({ points, couleur }: { points: { total: number }[]; couleur: string }) {
  if (points.length < 2) return null;
  const max = Math.max(...points.map((p) => p.total), 1);
  const l = 100, h = 28;
  const pas = l / (points.length - 1);
  const d = points.map((p, i) => `${i ? "L" : "M"}${(i * pas).toFixed(2)},${(h - (p.total / max) * (h - 2) - 1).toFixed(2)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${l} ${h}`} preserveAspectRatio="none" className="mt-2 h-8 w-full" aria-hidden>
      <path d={`${d} L${l},${h} L0,${h} Z`} fill={couleur} opacity={0.12} />
      <path d={d} fill="none" stroke={couleur} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function periodeCanal(c: CanalSocial, jours: number): string {
  if (c.effectif === 0) return "état actuel du compte";
  if (c.borne) return `${c.effectif} derniers jours (maximum de ${c.nomReseau})`;
  return `${jours} jours`;
}

function CarteCanal({ c, jours }: { c: CanalSocial; jours: number }) {
  const couleur = COULEURS[c.reseau] ?? "hsl(var(--primary))";
  const [principal, ...autres] = c.indicateurs as [Indicateur | undefined, ...Indicateur[]];
  const p = c.publications;
  return (
    <Card className="flex flex-col" data-canal={c.reseau}>
      <CardContent className="flex flex-1 flex-col p-4">
        <div className="mb-3 flex items-center gap-2">
          {c.photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={c.photo} alt="" className="h-8 w-8 rounded-full border object-cover" />
          ) : (
            <span className="h-8 w-8 rounded-full" style={{ background: couleur }} />
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold" style={{ color: couleur }}>{c.nomReseau}</p>
            <p className="truncate text-xs text-muted-foreground">{c.compte}</p>
          </div>
        </div>

        {c.erreur && c.indicateurs.length === 0 ? (
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Statistiques indisponibles pour l&apos;instant ({c.erreur}).
          </p>
        ) : (
          <>
            {principal && (
              <div>
                <p className="text-xs text-muted-foreground">{principal.nom}</p>
                <div className="flex items-baseline gap-2">
                  <p className="text-2xl font-bold tabular-nums">{nb(principal.valeur, principal.taux)}</p>
                  <Delta actuel={principal.valeur} precedent={principal.precedent} />
                </div>
                <Courbe points={principal.points} couleur={couleur} />
              </div>
            )}
            <dl className="mt-3 space-y-1 text-sm">
              {autres.map((i) => (
                <div key={i.cle} className="flex items-baseline justify-between gap-2">
                  <dt className="text-muted-foreground">{i.nom}</dt>
                  <dd className="flex items-baseline gap-1.5 tabular-nums">
                    <Delta actuel={i.valeur} precedent={i.precedent} />
                    {nb(i.valeur, i.taux)}
                  </dd>
                </div>
              ))}
            </dl>
          </>
        )}

        <div className="mt-auto pt-3">
          <p className="border-t pt-2 text-xs text-muted-foreground">
            {p.publiees} publiée{p.publiees > 1 ? "s" : ""} via Postiz
            {p.planifiees > 0 && ` · ${p.planifiees} planifiée${p.planifiees > 1 ? "s" : ""}`}
            {p.echecs > 0 && <span className="text-destructive"> · {p.echecs} échec{p.echecs > 1 ? "s" : ""}</span>}
          </p>
          {c.recentes.length > 0 && (
            <ul className="mt-1.5 space-y-1">
              {c.recentes.map((r) => (
                <li key={r.date + r.extrait} className="truncate text-xs">
                  {r.url ? (
                    <a href={r.url} target="_blank" rel="noopener" className="inline-flex items-center gap-1 hover:underline">
                      <ExternalLink className="h-3 w-3 shrink-0" /> {r.extrait || "(sans texte)"}
                    </a>
                  ) : (
                    r.extrait || "(sans texte)"
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-1.5 text-xs text-muted-foreground/80">{periodeCanal(c, jours)}</p>
        </div>
      </CardContent>
    </Card>
  );
}

function LigneMeta({ nom, a, b, format }: { nom: string; a: number; b: number; format: (n: number) => string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{nom}</p>
      <div className="flex items-baseline gap-1.5">
        <p className="text-lg font-bold tabular-nums">{format(a)}</p>
        <Delta actuel={a} precedent={b} />
      </div>
    </div>
  );
}

function CarteMeta({ m, jours, google = false, compteGoogle = null }: { m: MetaAdsStats; jours: number; google?: boolean; compteGoogle?: string | null }) {
  const titre = google ? "Google Ads" : "Meta Ads";
  const couleur = google ? "#34A853" : "#0866FF";
  const c: TotauxPub = m.courant;
  const p: TotauxPub = m.precedent;
  const argent = (n: number) => formatCAD(n);
  const cpl = c.leads > 0 ? c.depense / c.leads : null;
  const vide = c.depense === 0 && c.impressions === 0;
  return (
    <Card data-meta-ads={google ? undefined : true} data-google-ads={google ? true : undefined}>
      <CardContent className="p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-full text-white" style={{ background: couleur }}>
              <Megaphone className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-semibold" style={{ color: couleur }}>{titre}</p>
              <p className="text-xs text-muted-foreground">
                {m.compte} · {m.campagnesActives} campagne{m.campagnesActives > 1 ? "s" : ""} active{m.campagnesActives > 1 ? "s" : ""}
                {!m.actif && !m.erreur && " · compte inactif"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {google && (
              <a href={`https://ads.google.com/aw/overview${compteGoogle ? `?authuser=${compteGoogle}` : ""}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                Ouvrir Google Ads <ExternalLink className="h-3 w-3" />
              </a>
            )}
            <Link href="/marketing" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
              Campagnes et synchro <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
        </div>
        {m.erreur ? (
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {titre} ne répond pas pour l&apos;instant ({m.erreur.slice(0, 120)}).
          </p>
        ) : vide ? (
          <p className="text-sm text-muted-foreground">
            Aucune dépense publicitaire sur les {jours} derniers jours. Cette carte se remplira (dépense, portée, clics, leads, coût par lead) dès la première campagne.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <LigneMeta nom="Dépense" a={c.depense} b={p.depense} format={argent} />
              <LigneMeta nom="Impressions" a={c.impressions} b={p.impressions} format={(n) => nb(n)} />
              {google ? (
                <div>
                  <p className="text-xs text-muted-foreground">Coût par clic</p>
                  <p className="text-lg font-bold tabular-nums">{c.clics > 0 ? argent(c.depense / c.clics) : "—"}</p>
                </div>
              ) : (
                <LigneMeta nom="Portée" a={c.portee} b={p.portee} format={(n) => nb(n)} />
              )}
              <LigneMeta nom="Clics" a={c.clics} b={p.clics} format={(n) => nb(n)} />
              <LigneMeta nom={google ? "Conversions" : "Leads"} a={c.leads} b={p.leads} format={(n) => nb(n)} />
              <div>
                <p className="text-xs text-muted-foreground">Coût par lead</p>
                <p className="text-lg font-bold tabular-nums">{cpl === null ? "—" : argent(cpl)}</p>
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** Totaux Meta Ads + Google Ads, en tête de la section Publicité (au-dessus de la liste des campagnes). */
export async function TotauxPublicite({ jours }: { jours: number }) {
  const [s, identite] = await Promise.all([statsPage(jours), getIdentite()]);
  if (!s.meta && !s.google) return null;
  return (
    <div className="space-y-4" data-totaux-pub>
      {s.meta && <CarteMeta m={s.meta} jours={jours} />}
      {s.google && <CarteMeta m={s.google} jours={jours} google compteGoogle={identite.courriel} />}
    </div>
  );
}

export function TotauxPubliciteChargement() {
  return (
    <Card aria-busy>
      <CardContent className="h-32 animate-pulse p-4">
        <div className="mb-3 h-8 w-32 rounded bg-muted" />
        <div className="h-6 w-full rounded bg-muted" />
      </CardContent>
    </Card>
  );
}

/** Bloc « Réseaux sociaux » (chargé en différé : la page s'affiche sans l'attendre). */
export async function ReseauxSociaux({ jours }: { jours: number }) {
  const s = await statsPage(jours);
  return (
    <div className="space-y-4">
      {s.postizErreur ? (
        <Card>
          <CardContent className="flex items-start gap-1.5 p-4 text-sm text-muted-foreground">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" /> Postiz ne répond pas pour l&apos;instant ({s.postizErreur}) : statistiques des réseaux indisponibles.
          </CardContent>
        </Card>
      ) : s.canaux.length === 0 ? (
        <Card>
          <CardContent className="p-4 text-sm text-muted-foreground">
            Aucun réseau connecté dans Postiz. <Link href="/publier" className="text-primary hover:underline">Connecter un réseau</Link>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {s.canaux.map((c) => (
            <CarteCanal key={c.id} c={c} jours={jours} />
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <CalendarClock className="h-3.5 w-3.5" /> {s.aVenir} publication{s.aVenir > 1 ? "s" : ""} planifiée{s.aVenir > 1 ? "s" : ""} à venir
        </span>
        <span>
          Données Postiz aux 15 min ·{" "}
          <Link href="/publier" className="font-medium text-primary hover:underline">Publier &amp; chatbot →</Link>
        </span>
      </div>
    </div>
  );
}

export function ReseauxSociauxChargement() {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-busy>
      {[0, 1, 2, 3].map((i) => (
        <Card key={i}>
          <CardContent className="h-48 animate-pulse p-4">
            <div className="mb-3 h-8 w-32 rounded bg-muted" />
            <div className="h-6 w-20 rounded bg-muted" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

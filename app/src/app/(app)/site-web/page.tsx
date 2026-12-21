import Link from "next/link";
import {
  Users,
  MousePointerClick,
  FileText,
  Timer,
  ClipboardEdit,
  Phone,
  Target,
  Percent,
  ExternalLink,
} from "lucide-react";
import { requireRole } from "@/lib/session";
import { formatDuree } from "@/lib/site-stats";
import { rapportSite, type RapportSite } from "@/server/site-stats";
import { PageHeader } from "@/components/page-header";
import { getIdentite } from "@/lib/organisation/parametres";
import { Card, CardContent } from "@/components/ui/card";
import { TableauDonnees } from "@/components/ui/tableau-donnees";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const PERIODES = [7, 30, 90] as const;
const NOMS_PAGES: Record<string, string> = {
  "/": "Accueil",
  "/renovation-cuisine-quebec": "Cuisine",
  "/renovation-salle-de-bain-quebec": "Salle de bain",
  "/terrassement-quebec": "Terrassement",
  "/politique-confidentialite": "Politique de confidentialité",
};
const nomPage = (c: string) => NOMS_PAGES[c] ?? c;
const ETAPES: Record<string, string> = {
  NOUVEAU: "Nouveau",
  CONTACTE: "Contacté",
  APPEL_SANS_REPONSE: "Appelé, pas répondu",
  RDV_BOOKE: "RDV",
  SOUMISSION_A_FAIRE: "Soumission à faire",
  PROPOSITION_3D: "Proposition 3D",
  SOUMISSION: "Soumission envoyée",
  CORRECTION_SOUMISSION: "Correction soumission",
  EN_ATTENTE: "En attente",
  PAS_SUR: "Pas sûr",
  PLUS_TARD: "Plus tard",
  A_RELANCER: "À relancer",
  GAGNE: "Gagné",
  EN_COURS: "En cours",
  FINI: "Fini",
  PERDU: "Perdu",
};

const heure = new Intl.DateTimeFormat("fr-CA", {
  timeZone: "America/Toronto",
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
const jourCourt = (iso: string) =>
  new Intl.DateTimeFormat("fr-CA", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(iso + "T12:00:00Z"));

export default async function SiteWebPage({ searchParams }: { searchParams?: { j?: string } }) {
  await requireRole("ADMIN", "OFFICE");
  const jours = PERIODES.find((p) => String(p) === searchParams?.j) ?? 30;
  const r = await rapportSite(jours);
  const { site, siteUrl } = await getIdentite();
  const nomSite = site ?? "le site";
  const t = r.totaux;
  const p = r.precedent;

  return (
    <div>
      <PageHeader
        title="Site web"
        eyebrow={site ?? "Site Web"}
        description="Visites, temps passé, provenance et demandes de soumission. Statistiques anonymes, sans témoin."
      >
        <div className="flex gap-1 rounded-lg border bg-background p-1">
          {PERIODES.map((n) => (
            <Link
              key={n}
              href={`/site-web?j=${n}`}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                n === jours ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
              )}
            >
              {n} jours
            </Link>
          ))}
        </div>
      </PageHeader>

      {t.visites === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Aucune visite enregistrée sur cette période.
            {r.premiereVue
              ? ` Première visite enregistrée : ${heure.format(r.premiereVue)}.`
              : ` La collecte démarre dès la mise en ligne du script sur ${nomSite}.`}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-8">
          <Section titre={`Les ${jours} derniers jours`} sous={`comparé aux ${jours} jours précédents`}>
            <Kpi icon={<Users className="h-4 w-4" />} label="Visiteurs" value={nb(t.visiteurs)} delta={ecart(t.visiteurs, p.visiteurs)} hint="personnes différentes, comptées par jour" />
            <Kpi icon={<MousePointerClick className="h-4 w-4" />} label="Visites" value={nb(t.visites)} delta={ecart(t.visites, p.visites)} hint="une visite = 30 min d'activité max. entre deux pages" />
            <Kpi icon={<FileText className="h-4 w-4" />} label="Pages vues" value={nb(t.pagesVues)} delta={ecart(t.pagesVues, p.pagesVues)} hint={`${t.pagesParVisite} page(s) par visite`} />
            <Kpi icon={<Timer className="h-4 w-4" />} label="Temps moyen par visite" value={formatDuree(t.dureeMoyMs)} delta={ecart(t.dureeMoyMs, p.dureeMoyMs)} hint="temps où la page est réellement à l'écran" />
            <Kpi icon={<ClipboardEdit className="h-4 w-4" />} label="Formulaires commencés" value={nb(t.formulaires)} delta={ecart(t.formulaires, p.formulaires)} hint="au moins un champ touché" />
            <Kpi icon={<Target className="h-4 w-4" />} label="Demandes envoyées" value={nb(t.leads)} delta={ecart(t.leads, p.leads)} hint="formulaire envoyé → lead dans le CRM" />
            <Kpi icon={<Percent className="h-4 w-4" />} label="Conversion" value={`${t.conversionPct} %`} delta={ecart(t.conversionPct, p.conversionPct)} hint="visites qui finissent en demande" />
            <Kpi icon={<Phone className="h-4 w-4" />} label="Clics « Appeler »" value={nb(t.appels)} delta={ecart(t.appels, p.appels)} hint={`${t.rapidesPct} % des visites repartent en moins de 10 s`} />
          </Section>

          <Bloc titre="Visites par jour" note="barres : visites · point rose : jour avec au moins une demande">
            <Graphique parJour={r.parJour} />
          </Bloc>

          <div className="grid gap-6 lg:grid-cols-2">
            <Bloc titre="D'où viennent les visiteurs">
              <TableGroupes lignes={r.sources} total={t.visites} titre="Source" />
            </Bloc>
            <Bloc titre="Appareils">
              <TableGroupes lignes={r.appareils} total={t.visites} titre="Appareil" />
              {r.campagnes.length > 0 && (
                <div className="mt-6">
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Campagnes (utm_campaign)</h3>
                  <TableGroupes lignes={r.campagnes} total={t.visites} titre="Campagne" />
                </div>
              )}
            </Bloc>
          </div>

          <Bloc titre="Pages">
            <TableauDonnees
              data-tableau="site-pages"
              exportCsv="site-web-pages"
              recherche={r.pages.length > 15}
              colonnes={[
                { cle: "page", titre: "Page" },
                { cle: "vues", titre: "Vues", type: "nombre", total: "somme" },
                { cle: "entrees", titre: "Entrées", type: "nombre", total: "somme" },
                // Valeur brute en millisecondes (tri) ; affichage lisible.
                { cle: "temps", titre: "Temps moyen", align: "droite", secondaire: true },
                { cle: "defilement", titre: "Lu jusqu'à", type: "pourcent", secondaire: true },
                { cle: "formulaires", titre: "Formulaires", type: "nombre", total: "somme" },
                { cle: "demandes", titre: "Demandes", type: "nombre", total: "somme" },
              ]}
              lignes={r.pages.map((pg) => ({
                id: pg.chemin,
                cellules: {
                  page: {
                    v: nomPage(pg.chemin),
                    aff: (
                      <a href={`${siteUrl ?? ""}${pg.chemin}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-primary">
                        {nomPage(pg.chemin)} <ExternalLink className="h-3 w-3 opacity-50" />
                      </a>
                    ),
                  },
                  vues: pg.vues,
                  entrees: pg.entrees,
                  temps: { v: pg.dureeMoyMs, aff: <span className="whitespace-nowrap tabular-nums">{formatDuree(pg.dureeMoyMs)}</span> },
                  defilement: pg.defilementMoy,
                  formulaires: pg.formulaires,
                  demandes: { v: pg.leads, aff: <span className="font-medium">{nb(pg.leads)}</span> },
                },
              }))}
            />
          </Bloc>

          <Bloc titre="Demandes venues du site" note="le parcours de chaque personne avant d'envoyer le formulaire">
            {r.leadsDuSite.length === 0 ? (
              <p className="text-sm text-muted-foreground">Aucune demande envoyée par le formulaire sur cette période.</p>
            ) : (
              <ul className="divide-y">
                {r.leadsDuSite.map((s) => (
                  <li key={s.session} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      {s.lead ? (
                        <Link href={`/leads/${s.lead.id}`} className="font-medium hover:text-primary">
                          {s.lead.title}
                        </Link>
                      ) : (
                        <span className="font-medium">Lead introuvable (supprimé ?)</span>
                      )}
                      {s.lead && <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs">{ETAPES[s.lead.stage] ?? s.lead.stage}</span>}
                      <Parcours pages={s.pages} />
                    </div>
                    <div className="shrink-0 text-xs text-muted-foreground sm:text-right">
                      <div>{heure.format(s.debut)}</div>
                      <div>
                        {s.source}
                        {s.campagne ? ` · ${s.campagne}` : ""} · {s.appareil} · {formatDuree(s.dureeMs)}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Bloc>

          <Bloc titre="Visites récentes" note="les 40 dernières">
            <ul className="divide-y">
              {r.recentes.map((s) => (
                <li key={s.session} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <Parcours pages={s.pages} />
                  </div>
                  <div className="shrink-0 text-xs text-muted-foreground sm:text-right">
                    <span>{heure.format(s.debut)}</span>
                    <span className="mx-1">·</span>
                    <span>{s.source}</span>
                    <span className="mx-1">·</span>
                    <span>{s.appareil}</span>
                    <span className="mx-1">·</span>
                    <span className="tabular-nums">{formatDuree(s.dureeMs)}</span>
                    {s.appel && <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-foreground">Appeler</span>}
                    {s.leadId ? (
                      <span className="ml-2 rounded bg-primary/15 px-1.5 py-0.5 font-medium text-primary">Demande</span>
                    ) : s.formulaire ? (
                      <span className="ml-2 rounded bg-warning/15 px-1.5 py-0.5 text-warning">Formulaire abandonné</span>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </Bloc>

          <p className="text-xs text-muted-foreground">
            Comment c'est mesuré : un petit script de {nomSite} envoie un signal anonyme à chaque page (aucun témoin, aucune
            adresse IP conservée, rien vers Google ou Meta). Un visiteur est reconnu seulement pour la journée en cours. Les robots
            et les aperçus de liens sont exclus. Pour ne pas compter vos propres visites, ouvrez une fois{" "}
            <a className="underline" href={`${siteUrl ?? ""}/?notrack=1`} target="_blank" rel="noreferrer">
              {nomSite}/?notrack=1
            </a>{" "}
            sur chaque appareil (annuler : <code>?notrack=0</code>). Données gardées 400 jours.
          </p>
        </div>
      )}
    </div>
  );
}

/* ───────── composants ───────── */

const nb = (n: number) => new Intl.NumberFormat("fr-CA").format(n);

function ecart(actuel: number, avant: number): number | null {
  if (!avant) return null;
  return Math.round(((actuel - avant) / avant) * 100);
}

function Section({ titre, sous, children }: { titre: string; sous?: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        {titre}
        {sous && <span className="ml-2 font-normal normal-case tracking-normal">({sous})</span>}
      </h2>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">{children}</div>
    </section>
  );
}

function Bloc({ titre, note, children }: { titre: string; note?: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        {titre}
        {note && <span className="ml-2 font-normal normal-case tracking-normal">· {note}</span>}
      </h2>
      <Card>
        <CardContent className="pt-6">{children}</CardContent>
      </Card>
    </section>
  );
}

function Kpi({ icon, label, value, hint, delta }: { icon: React.ReactNode; label: string; value: string; hint?: string; delta: number | null }) {
  return (
    <Card className="transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
      <CardContent className="p-4 sm:p-6">
        <div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
          <span className="text-primary/70">{icon}</span>
          {label}
        </div>
        <div className="flex items-baseline gap-2">
          <p className="text-xl font-bold tabular-nums sm:text-2xl">{value}</p>
          {delta !== null && (
            <span className={cn("text-xs font-medium tabular-nums", delta > 0 ? "text-success" : delta < 0 ? "text-destructive" : "text-muted-foreground")}>
              {delta > 0 ? "+" : ""}
              {delta} %
            </span>
          )}
        </div>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

function Graphique({ parJour }: { parJour: RapportSite["parJour"] }) {
  const max = Math.max(1, ...parJour.map((j) => j.visites));
  const pas = parJour.length > 31 ? 14 : parJour.length > 10 ? 7 : 1;
  return (
    <div>
      <div className="flex h-44 items-end gap-[2px]" role="img" aria-label="Visites par jour">
        {parJour.map((j) => (
          <div key={j.jour} className="group relative flex h-full flex-1 flex-col justify-end" title={`${jourCourt(j.jour)} : ${j.visites} visite(s), ${j.pagesVues} page(s) vue(s), ${j.leads} demande(s)`}>
            {j.leads > 0 && <span className="mx-auto mb-1 h-1.5 w-1.5 rounded-full bg-primary" />}
            <div
              className="w-full rounded-t-sm bg-primary/70 transition-colors group-hover:bg-primary"
              style={{ height: `${Math.max(j.visites ? 3 : 0, (j.visites / max) * 100)}%` }}
            />
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-[2px] text-xs text-muted-foreground">
        {parJour.map((j, i) => (
          <div key={j.jour} className="flex-1 overflow-visible whitespace-nowrap">
            {i % pas === 0 ? jourCourt(j.jour) : ""}
          </div>
        ))}
      </div>
      <p className="mt-1 text-right text-xs text-muted-foreground">maximum : {max} visite(s) par jour</p>
    </div>
  );
}

function TableGroupes({ lignes, total, titre }: { lignes: RapportSite["sources"]; total: number; titre: string }) {
  return (
    <TableauDonnees
      data-tableau={`site-groupes-${titre.toLowerCase()}`}
      dense
      colonnes={[
        { cle: "nom", titre },
        { cle: "visites", titre: "Visites", type: "nombre", total: "somme" },
        // Valeur brute en millisecondes (tri) ; affichage lisible.
        { cle: "temps", titre: "Temps", align: "droite" },
        { cle: "demandes", titre: "Demandes", type: "nombre", total: "somme" },
      ]}
      lignes={lignes.map((l) => ({
        id: l.nom,
        cellules: {
          nom: {
            v: l.nom,
            aff: (
              <>
                <div className="first-letter:uppercase">{l.nom}</div>
                <div className="mt-1 h-1 rounded-full bg-muted">
                  <div className="h-1 rounded-full bg-primary/70" style={{ width: `${total ? (l.visites / total) * 100 : 0}%` }} />
                </div>
              </>
            ),
          },
          visites: {
            v: l.visites,
            aff: <>{nb(l.visites)} <span className="hidden text-xs text-muted-foreground sm:inline">({total ? Math.round((l.visites / total) * 100) : 0} %)</span></>,
          },
          temps: { v: l.dureeMoyMs, aff: <span className="whitespace-nowrap tabular-nums">{formatDuree(l.dureeMoyMs)}</span> },
          demandes: {
            v: l.leads,
            aff: <>{nb(l.leads)}{l.leads > 0 && <span className="hidden text-xs text-muted-foreground sm:inline"> ({l.conversionPct} %)</span>}</>,
          },
        },
      }))}
    />
  );
}

function Parcours({ pages }: { pages: { chemin: string; dureeMs: number }[] }) {
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-1 gap-y-0.5 text-sm text-muted-foreground">
      {pages.map((pg, i) => (
        <span key={i} className="inline-flex items-center gap-1">
          {i > 0 && <span aria-hidden>→</span>}
          <span className="text-foreground">{nomPage(pg.chemin)}</span>
          <span className="text-xs tabular-nums">({formatDuree(pg.dureeMs)})</span>
        </span>
      ))}
    </div>
  );
}

import Link from "next/link";
import {
  CalendarClock, CalendarOff,
  HardHat,
  ListChecks,
  Layers,
  Users,
  Bell,
  ArrowRight,
  Wrench,
} from "lucide-react";
import { redirect } from "next/navigation";
import { rappelDemarrage } from "@/lib/demarrage/etat";
import { requireUser, canEditFinance, isOfficeOrAbove } from "@/lib/session";
import { getUsersForSelect } from "@/lib/queries";
import { getDashboardData } from "@/server/dashboard";
import { maJournee, joursAgenda, type EvenementAgenda, type VueJournee } from "@/lib/tableau-bord/journee";
import { CLE_REGLAGE_SEUILS, lireSeuils } from "@/lib/tableau-bord/regles";
import { reglagesDe } from "@/lib/reglages";
import { getOrgId } from "@/lib/organisation/contexte";
import { formatCAD, formatDate, cn } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Encadre } from "@/components/ui/encadre";
import { TodoList } from "@/components/todos/todo-list";
import { TodoQuickAdd } from "@/components/todos/todo-quick-add";
import { WeatherPanel } from "@/components/weather-panel";
import { demarrageActif } from "@/lib/projects/sans-soumission";
import { tableauDemarrage } from "@/lib/projects/lecture";
import { jourQuebec } from "@/lib/projects/calendrier";
import { BlocsDemarrage } from "@/components/demarrage-projet/tableau-bord";
import { ignorerErreur } from "@/lib/journal";
import { AvisInfo, FichesParEtape, ListeMaintenant, ReglerDelais } from "./journee-client";
import { lireCadences } from "@/lib/leads/cadences";
import { getBilanFunnel } from "@/lib/tableau-bord/bilan";
import { AFaireBloc, Entonnoir, LigneProjetsRouges, LigneRecusAValider, Menage } from "./bilan-client";
import { compterProjetsRouges, ligneProjetsRouges } from "@/lib/projects/sante-liste";
import { compterRecusLusPourTableau } from "@/lib/scan/avis";
import { ligneRecusAValider, ROLES_FINANCE_RECUS } from "@/lib/scan/avis-regles";
import { mesurer } from "@/lib/perf/mesure";
import { VerificationsManquantes } from "@/components/flotte/verifications-manquantes";

/**
 * Tableau de bord « Ma journée » (refonte du 2026-12-02 : « on l'utilise vraiment pas » ; remise en ordre le 2026-12-11 :
 * « tout est là sans ordre logique »). Ordre : 1. en-tête (date, RDV, fiches) + argent ; 2. À faire en onglets (Urgent,
 * À appeler, Soumissions à faire, À faire signer) avec l'agenda et Mes tâches à côté ; 3. chantiers (seulement s'il y en a) ;
 * 4. suivi (fiches par étape, entonnoir, ménage, avis). Les 4 compteurs et la liste « Maintenant » faisaient doublon avec le
 * bilan : « Maintenant » ne reste que pour les rôles sans bilan.
 * Une seule question : qu'est-ce que je fais maintenant ? Compteurs, liste « Maintenant », fiches par étape (qui traînent),
 * agenda 7 jours, mes tâches. Les blocs de chantier (projets, heures, météo, alertes) n'apparaissent qu'avec un chantier actif.
 * Retirés : clients récents, fil d'activité, revenus par mois (dans /analytique).
 */
export default async function DashboardPage(props: { searchParams: { vue?: string; jours?: string } }) {
  // L10-01 : chargement journalisé s'il est lent (« [perf] page lente », route sans donnée personnelle).
  return mesurer("page", "/dashboard", () => pageTableauBord(props));
}

async function pageTableauBord({ searchParams }: { searchParams: { vue?: string; jours?: string } }) {
  const user = await requireUser();
  const peutAssigner = isOfficeOrAbove(user.role);
  const showFinance = canEditFinance(user.role);
  const estAdmin = user.role === "SUPERADMIN" || user.role === "ADMIN";
  const vue: VueJournee = searchParams.vue === "tout" ? "tout" : "moi";

  // L10-03 : UNE seule vague d'attente (avant : 3 en série — données → journée + bilan → cadences). maJournee reçoit les
  // actions en promesse ; bilan, reçus et cadences ne dépendent de rien. Variante légère de getDashboardData (blocs que
  // la page n'affiche pas sautés). Mêmes chiffres.
  const joursFunnel = [30, 90, 180].includes(Number(searchParams.jours)) ? Number(searchParams.jours) : 90;
  const dataP = getDashboardData(user.id, user.role, { leger: true });
  const [demarrage, data, collegues, demarrageProjets, seuilsBruts, j, bilan, recusLus, cadences, nbRouges] = await Promise.all([
    rappelDemarrage(user).catch(() => null),
    dataP,
    peutAssigner ? getUsersForSelect() : Promise.resolve(undefined),
    demarrageActif().then((a) => (a ? tableauDemarrage() : null)).catch((e) => { ignorerErreur("dashboard.demarrage")(e); return null; }),
    getOrgId().then((o) => reglagesDe(o).lire(CLE_REGLAGE_SEUILS)).catch(() => null),
    maJournee({ userId: user.id, role: user.role, vue, actions: dataP.then((d) => d.actions), finance: showFinance }),
    // Bilan du funnel (même fonction que l'outil MCP bilan_funnel) : équipe de bureau seulement
    peutAssigner
      ? getBilanFunnel({ userId: user.id, vue, jours: joursFunnel, montants: true, finance: showFinance }).catch((e) => { ignorerErreur("dashboard.bilan")(e); return null; })
      : Promise.resolve(null),
    // « N reçus à valider » (scanner) : rôles qui atteignent /scanner seulement ; jamais d'erreur.
    ROLES_FINANCE_RECUS.includes(user.role) ? getOrgId().then((o) => compterRecusLusPourTableau(o, user.role)).catch(() => 0) : Promise.resolve(0),
    estAdmin ? getOrgId().then(lireCadences).catch(() => null) : Promise.resolve(null),
    // « N projets en rouge » (santé des projets, lecture groupée) : rôles des finances seulement ; jamais d'erreur.
    showFinance ? compterProjetsRouges().catch((e) => { ignorerErreur("dashboard.rouges")(e); return 0; }) : Promise.resolve(0),
  ]);
  // Module 13 R14 : premier login du propriétaire d'une nouvelle entreprise → assistant de démarrage (Exemple : jamais).
  if (demarrage?.premiereFois) redirect("/demarrage");
  const recus = ligneRecusAValider(recusLus, ROLES_FINANCE_RECUS.includes(user.role));
  const rouges = ligneProjetsRouges(nbRouges, showFinance);
  const now = new Date();
  const c = j.compteurs;

  return (
    <div className="space-y-6">
      {/* ══════════ 1. EN-TÊTE : la journée en une ligne ══════════ */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">Ma journée</h1>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span className="capitalize">{now.toLocaleDateString("fr-CA", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Toronto" })}</span>
            <Point />
            <Link href="/planification" className="hover:text-foreground">{c.rdvAujourdhui} RDV aujourd&apos;hui · {c.rdvSemaine} cette semaine</Link>
            <Point />
            <span>{j.totalOuvertes} fiches ouvertes{j.totalTraine > 0 && <>, <span className="font-medium text-destructive">{j.totalTraine} traînent</span></>}</span>
            {bilan?.resume.prochainChantier && <><Point /><span>Prochain chantier : {bilan.resume.prochainChantier.client}, {bilan.resume.prochainChantier.date}</span></>}
          </p>
        </div>
        <nav aria-label="Fiches affichées" className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-sm">
          {(["moi", "tout"] as const).map((v) => (
            <Link key={v} href={v === "moi" ? "/dashboard" : "/dashboard?vue=tout"} aria-current={vue === v ? "page" : undefined}
              className={cn("rounded-md px-3 py-1", vue === v ? "bg-card font-medium shadow-sm" : "text-muted-foreground hover:text-foreground")}>
              {v === "moi" ? "Mes fiches" : "Toute l'équipe"}
            </Link>
          ))}
        </nav>
      </header>

      {j.finance && (
        <Link href="/analytique" className="grid grid-cols-3 divide-x rounded-xl border bg-card text-sm transition-colors hover:bg-muted/30">
          <Chiffre libelle="Signé ce mois" valeur={formatCAD(j.finance.signeMois)} detail={`${j.finance.signeMoisNb} soumission${j.finance.signeMoisNb > 1 ? "s" : ""}`} />
          <Chiffre libelle="À encaisser" valeur={formatCAD(j.finance.aEncaisser)} />
          <Chiffre libelle="En retard" valeur={formatCAD(j.finance.enRetard)} alerte={j.finance.enRetardNb > 0}
            detail={j.finance.enRetardNb > 0 ? `${j.finance.enRetardNb} facture${j.finance.enRetardNb > 1 ? "s" : ""}` : "aucune facture"} />
        </Link>
      )}

      {/* ══════════ 2. QUOI FAIRE (gauche) · AGENDA + MES TÂCHES (droite) ══════════ */}
      <div className="grid gap-6 lg:grid-cols-3 [&>*]:min-w-0">
        <div className="lg:col-span-2">
          {bilan ? (
            <AFaireBloc bilan={bilan} recus={recus} rouges={rouges} />
          ) : (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><ListChecks className="h-4 w-4 text-primary" /> À faire</CardTitle>
                <p className="text-xs text-muted-foreground">Le plus urgent d&apos;abord, un seul élément par client. Le point rouge = en retard.</p>
              </CardHeader>
              <CardContent className="space-y-3">
                {recus && <LigneRecusAValider ligne={recus} />}
                {rouges && <LigneProjetsRouges ligne={rouges} />}
                <ListeMaintenant elements={j.maintenant} />
              </CardContent>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-3">
              <CardTitle className="flex items-center gap-2 text-base"><CalendarClock className="h-4 w-4 text-primary" /> 7 prochains jours</CardTitle>
              <Link href="/planification" className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">Agenda <ArrowRight className="h-3 w-3" /></Link>
            </CardHeader>
            <CardContent><Agenda evenements={j.agenda} jours={joursAgenda(now)} /></CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base"><ListChecks className="h-4 w-4 text-primary" /> Mes tâches</CardTitle>
              <p className="text-xs text-muted-foreground">Admin et avant-projet. Les tâches d&apos;un projet restent dans le projet.</p>
            </CardHeader>
            <CardContent className="space-y-3">
              <TodoQuickAdd users={collegues} moiId={user.id} />
              <TodoList todos={data.myTodos} users={collegues} moiId={user.id} />
            </CardContent>
          </Card>
        </div>
      </div>

      {/* ══════════ 3. CHANTIERS : démarrages, puis chantiers actifs ══════════ */}
      {demarrageProjets && <BlocsDemarrage d={demarrageProjets} showFinance={showFinance} aujourdhui={jourQuebec(now)} />}

      {/* ══════════ CHANTIERS : seulement s'il y en a un d'actif ══════════ */}
      {j.chantierActif && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
                <CardTitle className="flex items-center gap-2"><HardHat className="h-4 w-4 text-primary" /> Projets en cours</CardTitle>
                <Link href="/projets" className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">Tous <ArrowRight className="h-3 w-3" /></Link>
              </CardHeader>
              <CardContent>
                {data.projetsEnCoursList.length === 0 ? (
                  <p className="py-4 text-center text-sm text-muted-foreground">Aucun projet en cours (un projet planifié commence bientôt).</p>
                ) : (
                  <ul className="space-y-3">
                    {data.projetsEnCoursList.map((p) => {
                      const pct = showFinance && p.budget != null && p.budget > 0 ? Math.min(100, Math.round((p.couts / p.budget) * 100)) : null;
                      const over = p.budget != null && p.couts > p.budget;
                      return (
                        <li key={p.id} className="rounded-lg border p-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <Link href={`/projets/${p.id}`} className="font-medium hover:underline">{p.name}</Link>
                              <p className="text-xs text-muted-foreground">{p.client}{p.dateFin ? ` · fin prévue ${formatDate(p.dateFin)}` : ""}</p>
                            </div>
                            {showFinance && (
                              <div className="shrink-0 text-right tabular-nums">
                                <p className="text-sm font-medium">{p.budget != null ? formatCAD(p.budget) : "—"}</p>
                                <p className={cn("text-xs", over ? "font-medium text-destructive" : "text-muted-foreground")}>{formatCAD(p.couts)} coûts</p>
                              </div>
                            )}
                          </div>
                          {pct != null && (
                            <div className="mt-2 flex items-center gap-2">
                              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                                <span className={cn("block h-full rounded-full", over ? "bg-destructive" : "bg-primary")} style={{ width: `${pct}%` }} />
                              </span>
                              <span className={cn("w-9 text-right text-xs tabular-nums", over ? "text-destructive" : "text-muted-foreground")}>{pct}%</span>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>

            {showFinance && data.weeklyLabor.length > 0 && (
              <Card>
                <CardHeader><CardTitle className="flex items-center gap-2"><Users className="h-4 w-4 text-primary" /> Heures et coûts cette semaine</CardTitle></CardHeader>
                <CardContent>
                  <ul className="divide-y">
                    {data.weeklyLabor.map((w) => (
                      <li key={w.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                        <Link href={`/equipe/employes/${w.id}`} className="font-medium hover:underline">{w.nom}</Link>
                        <span className="flex items-center gap-3 tabular-nums">
                          <span>{(w.reg + w.supp).toFixed(2)} h{w.supp > 0 && <span className="text-warning"> (dont {w.supp.toFixed(2)} supp)</span>}</span>
                          <span className="font-medium">{formatCAD(w.cost)}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-2 flex items-center justify-between border-t pt-2 font-semibold">
                    <span>Total ({data.weeklyLaborTotal.hours.toFixed(2)} h)</span>
                    <span>{formatCAD(data.weeklyLaborTotal.cost)}</span>
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
          <div className="space-y-6">
            <WeatherPanel />
            {data.alerts.length > 0 && (
              <Card>
                <CardHeader><CardTitle className="flex items-center gap-2"><Bell className="h-4 w-4 text-warning" /> Alertes chantier</CardTitle></CardHeader>
                <CardContent>
                  <ul className="space-y-2">
                    {data.alerts.map((a, i) => (
                      <li key={i}>
                        <Link href={a.href} className="flex items-start gap-2 rounded-md border p-2 text-sm hover:bg-muted/50">
                          <HardHat className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                          <div className="min-w-0">
                            <p className="line-clamp-2">{a.label}</p>
                            {a.date && <p className="text-xs text-muted-foreground">{formatDate(a.date)}</p>}
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      )}

      {/* ══════════ 4. SUIVI : où en sont les fiches, entonnoir, ménage, avis ══════════ */}
      <section aria-labelledby="suivi-titre" className="space-y-4 border-t pt-6">
        <h2 id="suivi-titre" className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Suivi</h2>
        <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 pb-3">
              <div>
                <CardTitle className="flex items-center gap-2 text-base"><Layers className="h-4 w-4 text-primary" /> Fiches par étape</CardTitle>
                <p className="mt-1 text-xs text-muted-foreground">
                  {j.totalOuvertes} ouvertes · <span className={cn(j.totalTraine > 0 && "font-medium text-destructive")}>{j.totalTraine} traînent</span> · clic pour la liste
                </p>
              </div>
              {estAdmin && <ReglerDelais seuils={lireSeuils(seuilsBruts) as Record<string, number>} cadences={cadences ?? undefined} />}
            </CardHeader>
            <CardContent>
              {j.etapes.length ? <FichesParEtape etapes={j.etapes} /> : <p className="py-6 text-center text-sm text-muted-foreground">Aucune fiche ouverte.</p>}
              <Link href="/leads/entonnoir" className="mt-3 flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">Entonnoir des leads <ArrowRight className="h-3 w-3" /></Link>
            </CardContent>
          </Card>
          {bilan && <Entonnoir funnel={bilan.funnel} />}
        </div>
        <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
          {bilan ? <Menage groupes={bilan.menage} /> : j.brouillonsVieux > 0 && (
            <Encadre ton="warning" titre={`${j.brouillonsVieux} brouillon${j.brouillonsVieux > 1 ? "s" : ""} de soumission de plus de 14 jours`}>
              À envoyer ou à annuler pour garder des chiffres justes. <Link href="/devis" className="font-medium underline">Voir les soumissions</Link>
            </Encadre>
          )}
          <AvisInfo avis={j.avisInfo} />
          {/* Camions : vérification hebdomadaire manquante (rien si la fonction flotte est inactive ou si tout est fait) */}
          {peutAssigner && <VerificationsManquantes />}
        </div>
      </section>
    </div>
  );
}

function Point() {
  return <span aria-hidden className="text-muted-foreground/50">·</span>;
}

function Chiffre({ libelle, valeur, detail, alerte }: { libelle: string; valeur: string; detail?: string; alerte?: boolean }) {
  return (
    <div className="min-w-0 px-4 py-3">
      <p className="truncate text-xs text-muted-foreground">{libelle}</p>
      <p className={cn("mt-0.5 truncate text-lg font-semibold tabular-nums", alerte && "text-destructive")}>{valeur}</p>
      {detail && <p className={cn("truncate text-xs", alerte ? "text-destructive" : "text-muted-foreground")}>{detail}</p>}
    </div>
  );
}

const ICONE_AGENDA: Record<EvenementAgenda["type"], typeof CalendarClock> = { rdv: CalendarClock, projet: HardHat, service: Wrench, equipe: CalendarOff };

function Agenda({ evenements, jours }: { evenements: EvenementAgenda[]; jours: string[] }) {
  if (!evenements.length) return <p className="py-6 text-center text-sm text-muted-foreground">Rien de prévu cette semaine.</p>;
  const heure = (iso: string) => new Date(iso).toLocaleTimeString("fr-CA", { hour: "2-digit", minute: "2-digit", timeZone: "America/Toronto" });
  const nomJour = (jour: string, i: number) =>
    i === 0 ? "Aujourd'hui" : i === 1 ? "Demain" : new Date(`${jour}T12:00:00Z`).toLocaleDateString("fr-CA", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });
  return (
    <div className="space-y-4">
      {jours.map((jour, i) => {
        const du = evenements.filter((e) => e.jour === jour);
        if (!du.length) return null;
        return (
          <section key={jour}>
            <h3 className={cn("mb-1.5 text-xs font-semibold uppercase tracking-wide", i === 0 ? "text-primary" : "text-muted-foreground")}>{nomJour(jour, i)}</h3>
            <ul className="space-y-1.5">
              {du.map((e) => {
                const Icone = ICONE_AGENDA[e.type];
                return (
                  <li key={e.cle}>
                    <Link href={e.href} className="flex items-start gap-3 rounded-md p-1.5 text-sm hover:bg-muted/50">
                      <span className="w-12 shrink-0 pt-0.5 text-xs tabular-nums text-muted-foreground">{e.avecHeure ? heure(e.quand) : "journée"}</span>
                      <Icone className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{e.titre}</span>
                        {(e.detail || e.adresse) && <span className="block truncate text-xs text-muted-foreground">{[e.detail, e.adresse].filter(Boolean).join(" · ")}</span>}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
